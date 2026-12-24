// What the app's files were as a Claude Code turn began, kept so that the end
// of the turn can tell what it changed (src/turn-end.mjs). Run by
// bin/hook.mjs before every prompt, so it reads git twice, imports nothing
// heavy and prints nothing: what a UserPromptSubmit hook prints goes to the
// agent. Spec: docs/specs/2026-12-23-change-hook-design.md
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { SOURCE, isSource } from "./source-files.mjs";
import { defaultOut } from "./suite-paths.mjs";

// A dirty file larger than this, or past this many, isn't kept whole: the
// turn then says nothing of it rather than something untrue
const MAX_BYTES = 512 * 1024, MAX_FILES = 1500;
const WEEK_MS = 7 * 24 * 3600_000;
// How long a turn that never ended (stopped by the person, the app closed)
// is still added to the next one
export const OPEN_MS = 12 * 3600_000;

export const git = (repo, args, { max = 64 * 1024 * 1024 } = {}) => new Promise((done, fail) => {
  execFile("git", ["--no-optional-locks", "-C", repo, ...args], { maxBuffer: max, timeout: 5000 }, (error, stdout) => (error ? fail(error) : done(stdout)));
});

// What an app is made of, by name: code, components, styles, SQL and Prisma's
// schema. Never docs, tests, configs' JSON, or a file that may hold secrets
const MADE_OF = /\.(?:vue|svelte|astro|mdx|css|scss|sass|less|styl|pcss|sql|prisma)$/i;
export const matters = (path) => (SOURCE.test(path) ? isSource(path) : MADE_OF.test(path)) && !/(?:^|\/)(?:node_modules|\.claude|\.vibegarden)\//.test(path);

// The repository as it stands: its commit, and every uncommitted file that
// matters with its text (null: removed; undefined: too large to say). With
// keep (the archive's folder, <out>/changes), hashes too: every uncommitted
// file git doesn't ignore, whatever it is, by the git hash of its content,
// kept there (null: removed; "": not kept, too large or too many), so the
// history can rebuild a turn the shell made (src/turn-end.mjs keepTurn)
export async function standing(repo, app = null, keep = null) {
  const prefix = app ? `${app}/` : "";
  const [head, listed] = await Promise.all([
    git(repo, ["rev-parse", "--verify", "-q", "HEAD"]).then((s) => s.trim(), () => null),
    git(repo, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames", "--ignore-submodules=all", "--", app ? `:/${app}` : ":/"]),
  ]);
  const all = [...new Set(listed.split("\0").filter((row) => row.length > 3).map((row) => row.slice(3)).filter((path) => path.startsWith(prefix)))];
  const paths = all.filter((path) => matters(path.slice(prefix.length)));
  if (paths.length > MAX_FILES) throw new Error("too many uncommitted files");
  const files = Object.fromEntries(await Promise.all(paths.map(async (path) => [path, await textNow(repo, path)])));
  if (!keep) return { head, files };
  return { head, files, hashes: await keptAll(repo, all, keep) };
}
// Every one of these files kept by its hash. Read once each; a file kept
// before isn't written again
// so many bytes at most in all, so a folder of generated files never holds up a prompt
const KEEP_BYTES = 2 * 1024 * 1024, KEEP_TOTAL = 48 * 1024 * 1024;
async function keptAll(repo, paths, keep) {
  const hashes = {};
  if (paths.length > MAX_FILES) { for (const path of paths) hashes[path] = ""; return hashes; }
  let total = 0;
  for (const path of paths) {
    const at = join(repo, path), s = await stat(at).catch(() => null);
    if (!s) { hashes[path] = null; continue; }
    if (!s.isFile() || s.size > KEEP_BYTES || (total += s.size) > KEEP_TOTAL) { hashes[path] = ""; continue; }
    const bytes = await readFile(at).catch(() => null);
    hashes[path] = bytes ? await keepBlob(keep, bytes).catch(() => "") : "";
  }
  return hashes;
}
// A content kept in the archive as src/archive.mjs keeps it: named by its git hash
export async function keepBlob(keep, bytes) {
  const hash = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
  const folder = join(keep, "blobs"), file = join(folder, hash);
  if (await stat(file).then(() => true, () => false)) return hash;
  await mkdir(folder, { recursive: true });
  const part = `${file}.${randomUUID().slice(0, 8)}.part`;
  await writeFile(part, bytes);
  await rename(part, file);
  return hash;
}
// The archive's folder beside the turns: <out>/changes
export const archiveIn = (repo, app) => join(defaultOut(repo, app), "changes");
// A file's text now: null where there is none, undefined where it is too large
export async function textNow(repo, path) {
  const at = join(repo, path), s = await stat(at).catch(() => null);
  if (!s?.isFile()) return null;
  return s.size > MAX_BYTES ? undefined : readFile(at, "utf8").catch(() => undefined);
}

// Where the turns are kept: the garden's output folder, as the host names it
export const turnsIn = (repo, app) => join(defaultOut(repo, app), "turns");
const fileOf = (dir, session) => join(dir, `${String(session).replace(/[^\w-]/g, "").slice(0, 80) || "session"}.json`);
export const readTurn = (dir, session) => readFile(fileOf(dir, session), "utf8").then(JSON.parse, () => null);
export async function writeTurn(dir, session, turn) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const file = fileOf(dir, session), part = `${file}.${randomUUID().slice(0, 8)}.part`;
  // undefined is lost in JSON, so a file too large is named beside the rest
  const large = Object.keys(turn.files).filter((path) => turn.files[path] === undefined);
  await writeFile(part, JSON.stringify({ ...turn, large }), { mode: 0o600 });
  await rename(part, file);
}
async function sweep(dir) {
  for (const name of await readdir(dir).catch(() => [])) {
    const s = await stat(join(dir, name)).catch(() => null);
    if (s && Date.now() - s.mtimeMs > WEEK_MS) await rm(join(dir, name), { force: true });
  }
}

// The repository a session's folder is in, or null outside git. Claude Code
// may have moved into a worktree since: the garden isn't of that one, so
// only the folder the session was started in counts
export const repoOf = (dir) => git(dir, ["rev-parse", "--show-toplevel"]).then((s) => s.trim() || null, () => null);

export async function turnStart({ input, dir, app = null }) {
  const repo = await repoOf(dir);
  if (!repo || !input.session_id) return;
  const turns = turnsIn(repo, app), was = await readTurn(turns, input.session_id);
  // A prompt sent while a turn runs, after one that was stopped, or with a
  // background agent still at work: what changed since is still to be told
  if (was && (!was.ended || was.working) && Date.now() - was.at < OPEN_MS) {
    if (was.ended) await writeTurn(turns, input.session_id, { ...revive(was), ended: false });
    return;
  }
  const at = Date.now();
  // began: when the prompt was sent, kept through a second Stop of the turn
  await writeTurn(turns, input.session_id, { version: 1, at, began: at, ...(await standing(repo, app, archiveIn(repo, app))), ended: false });
  await sweep(turns);
}
// A kept turn's files, with the ones too large to keep put back as such
export const revive = ({ large = [], ...turn }) => ({ ...turn, files: { ...turn.files, ...Object.fromEntries(large.map((path) => [path, undefined])) } });
