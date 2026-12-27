// Vibegarden's own copy of what made the app: the person's prompts to
// Claude Code, each turn's hunks, and the content of every file Claude
// Code's checkpoints backed up, so the history can be built again after
// Claude Code deletes its transcripts. Design:
// docs/specs/2026-12-14-changes-design.md
//
//   <dir>/sessions/<session>.json   prompts and turns, contents by git hash
//   <dir>/blobs/<git hash>          a file's content
//   <dir>/read.json                 how each transcript stood when copied, so
//                                   one that hasn't changed isn't read again
//
// A session's file only grows: a prompt Claude Code no longer has is kept as
// it was copied. A prompt it still has is copied again, since its turn may
// have gone on. Only files inside the app that git doesn't ignore are kept.
// Writes are whole files, renamed into place, and only when they change.
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { access, mkdir, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { pinnedFor } from "./change-asked.mjs";
import { takenIn } from "./inbox.mjs";
import { claudeHomes, readPrompts } from "./transcripts.mjs";
import { byText, writeWhole } from "./util.mjs";

const ARCHIVE_VERSION = 1;
// How the transcripts are read: raised, those Claude Code still has are read
// again, and what it no longer has stays as it was copied
const READ_VERSION = 2;

// A content's name as git names a blob
export function blobHash(bytes) {
  const data = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes, "utf8");
  return createHash("sha1").update(`blob ${data.length}\0`).update(data).digest("hex");
}

// JSON with every object's keys in order: the same data, the same bytes
export function stableJson(value) {
  const sort = (v) => Array.isArray(v) ? v.map(sort)
    : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort(byText).map((k) => [k, sort(v[k])])) : v;
  return `${JSON.stringify(sort(value), null, 1)}\n`;
}

async function writeIfChanged(file, text) {
  const old = await readFile(file, "utf8").catch(() => null);
  if (old === text) return false;
  await writeWhole(file, text);
  return true;
}

// Which of these app paths git ignores (check-ignore refuses
// --literal-pathspecs). Outside git, none
async function ignored(dir, paths) {
  if (!paths.length) return new Set();
  const out = await new Promise((done) => {
    const child = execFile("git", ["-c", "core.quotePath=false", "--no-optional-locks", "-C", dir, "check-ignore", "--stdin", "-z"], { maxBuffer: 32 * 1024 * 1024 }, (error, stdout) => done(stdout ?? ""));
    child.stdin.on("error", () => {});
    child.stdin.end(`${paths.join("\0")}\0`);
  });
  return new Set(out.split("\0").filter(Boolean));
}

async function readSessionFile(dir, session) {
  return JSON.parse(await readFile(join(dir, "sessions", `${session}.json`), "utf8"));
}

// What was read of the transcripts last time, as long as what it was copied
// into is still there
async function lastRead(dir) {
  const data = await readFile(join(dir, "read.json"), "utf8").then(JSON.parse).catch(() => null);
  if (data?.version !== READ_VERSION) return {};
  const held = new Set(await readdir(join(dir, "sessions")).catch(() => []));
  return data.sessions.every((s) => held.has(`${s}.json`)) ? data.files : {};
}

export async function readArchive(dir) {
  const names = (await readdir(join(dir, "sessions")).catch(() => [])).filter((n) => n.endsWith(".json")).sort(byText);
  const sessions = [];
  for (const name of names) {
    const data = await readSessionFile(dir, name.slice(0, -5)).catch(() => null);
    if (data?.version === ARCHIVE_VERSION) sessions.push(data);
  }
  return sessions;
}

export const readBlob = (dir, hash) => readFile(join(dir, "blobs", hash), "utf8");
// The same as bytes: a version is given a file exactly as it was, an image too
export const readBlobBytes = (dir, hash) => readFile(join(dir, "blobs", hash));

export async function archiveBlob(dir, bytes) {
  const hash = blobHash(bytes);
  const folder = join(dir, "blobs"), file = join(folder, hash);
  if (await access(file).then(() => true, () => false)) return { hash, written: false };
  await mkdir(folder, { recursive: true });
  await writeWhole(file, bytes);
  return { hash, written: true };
}

// app: the app's folder; dir: the archive's folder (<out>/changes). Copies
// what Claude Code has now for this app into the archive. Returns how many
// sessions and blobs it wrote. Never throws: a failure copies less
// inbox: where what was sent from the garden is kept (src/inbox.mjs), for the
// edits pinned on pages, which stay with their prompt after it is cleared
export async function syncArchive(app, dir, { home = claudeHomes(), inbox = null } = {}) {
  const written = { sessions: 0, blobs: 0 };
  if (process.env.VIBEGARDEN_PROMPTS === "0") return written;
  try {
    const { prompts, homeOf, read } = await readPrompts(app, { home, read: await lastRead(dir) });
    const first = [home].flat()[0];
    // How the transcripts stood, once all of them read is copied
    const remember = async () => {
      const names = (await readdir(join(dir, "sessions")).catch(() => null))?.filter((n) => n.endsWith(".json"));
      if (names) await writeIfChanged(join(dir, "read.json"), stableJson({ version: READ_VERSION, sessions: names.map((n) => n.slice(0, -5)).sort(byText), files: read }));
    };
    if (!prompts.length) {
      await remember();
      return written;
    }
    await mkdir(join(dir, "sessions"), { recursive: true });
    await mkdir(join(dir, "blobs"), { recursive: true });
    const paths = new Set();
    for (const p of prompts) {
      for (const c of p.changes) paths.add(c.path);
      for (const f of Object.keys(p.snapshot)) paths.add(f);
      for (const f of Object.keys(p.deltas)) paths.add(f);
    }
    const skip = await ignored(app, [...paths].sort(byText));
    const keep = (path) => !skip.has(path);

    const blob = async (bytes) => {
      const saved = await archiveBlob(dir, bytes);
      if (saved.written) written.blobs++;
      return saved.hash;
    };
    // A checkpoint's backup, by its name, as a blob hash; null for a file
    // that wasn't there; undefined when Claude Code no longer has it
    const backup = async (session, name) => {
      if (name == null) return null;
      const bytes = await readFile(join(homeOf.get(session) ?? first, "file-history", session, name)).catch(() => undefined);
      return bytes === undefined ? undefined : blob(bytes);
    };
    const files = async (session, map) => {
      const out = {};
      for (const [path, name] of Object.entries(map)) {
        if (!keep(path)) continue;
        const hash = await backup(session, name);
        if (hash !== undefined) out[path] = hash;
      }
      return out;
    };

    const sent = inbox ? await takenIn(inbox) : [];
    const bySession = new Map();
    for (const p of prompts) (bySession.get(p.session) ?? bySession.set(p.session, []).get(p.session)).push(p);
    for (const [session, list] of [...bySession].sort(([a], [b]) => byText(a, b))) {
      const old = await readSessionFile(dir, session).catch(() => null);
      const kept = new Map((old?.version === ARCHIVE_VERSION ? old.prompts : []).map((p) => [p.id, p]));
      const touched = new Map();
      for (const p of list) touched.set(p.id, await files(session, p.deltas));
      // Copied to one prompt before, and another's as it is read now
      const elsewhere = (id, path, hash) => !(path in touched.get(id)) && [...touched].some(([other, of]) => other !== id && of[path] === hash);
      for (const p of list) {
        const changes = [];
        for (const c of p.changes) {
          if (!keep(c.path)) continue;
          changes.push({ path: c.path, at: c.at, hunks: c.hunks, ...(c.content != null ? { content: await blob(c.content) } : {}) });
        }
        const before = kept.get(p.id);
        const snapshot = { ...(before?.snapshot ?? {}), ...(await files(session, p.snapshot)) };
        const deltas = { ...Object.fromEntries(Object.entries(before?.deltas ?? {}).filter(([path, hash]) => !elsewhere(p.id, path, hash))), ...touched.get(p.id) };
        const pinned = before?.pinned ?? pinnedFor(p, session, sent);
        kept.set(p.id, {
          id: p.id, at: p.at, branch: p.branch, cwd: p.cwd, text: p.text, images: p.images, shell: p.shell,
          edits: p.edits.filter(keep), changes, commands: p.commands, snapshot, deltas, ...(pinned.length ? { pinned } : {}),
        });
      }
      const all = [...kept.values()].sort((a, b) => byText(a.at, b.at) || byText(a.id, b.id));
      if (await writeIfChanged(join(dir, "sessions", `${session}.json`), stableJson({ version: ARCHIVE_VERSION, session, prompts: all }))) written.sessions++;
    }
    await remember();
  } catch {
    // A partial copy is still a copy
  }
  return written;
}
