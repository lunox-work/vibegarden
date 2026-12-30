// What a Claude Code turn changed that a person can look at on the tree, in
// one line with a link, for the Stop hook (bin/hook.mjs): the files as they
// stood when the turn began (src/turn-start.mjs) against now, and what they
// mean by the code that decides what Changes lists (src/turn-meaning.mjs). No model is asked and
// nothing is sent to the agent. Null where there is nothing to look at.
// Spec: docs/specs/2026-12-23-change-hook-design.md
import { execFile } from "node:child_process";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { archiveIn, git, keepBlob, matters, readTurn, repoOf, revive, standing, textNow, turnsIn, writeTurn } from "./turn-start.mjs";
import { sessionSince } from "./transcripts.mjs";
import { physicalPath } from "./util.mjs";

const meaning = () => import("./turn-meaning.mjs");
// ---- What the turn changed ----
// The files commits made during the turn hold, and the newest of them. A
// commit from before it (pulled in, or on a branch switched to) isn't its
async function committed(repo, from, to, since) {
  if (!to || from === to) return { paths: [], sha: null };
  const text = await git(repo, ["log", "--no-merges", "--no-renames", "--name-only", "-z", "--format=%x01%H %ct", from ? `${from}..${to}` : to]).catch(() => "");
  const paths = new Set();
  let sha = null;
  for (const part of text.split("\x01").filter(Boolean)) {
    const [head, ...names] = part.split("\0"), [id, at] = head.trim().split(" ");
    // Git keeps whole seconds
    if (Number(at) * 1000 + 999 < since) continue;
    sha ??= id;
    for (const name of names) if (name.trim()) paths.add(name.replace(/^\n/, ""));
  }
  return { paths: [...paths], sha };
}

// Tools that write nothing but what an edit's own result names. Any other
// (the shell, an MCP server's) may have written anything
const NAMED = new Set(["Edit", "MultiEdit", "Write"]);
const WRITES_NOTHING = new Set(["Read", "Grep", "Glob", "LS", "NotebookRead", "WebFetch", "WebSearch", "TodoWrite", "TodoRead", "Task", "Agent", "TaskCreate", "TaskUpdate", "TaskList", "TaskGet", "TaskOutput", "TaskStop", "BashOutput", "KillShell", "AskUserQuestion", "EnterPlanMode", "ExitPlanMode", "Skill", "ToolSearch", "SendMessage", "ListMcpResourcesTool", "ReadMcpResourceTool"]);
const unseen = (tools) => [...tools].some((name) => !NAMED.has(name) && !WRITES_NOTHING.has(name));

// [{ path, before, after }] of a turn, by path in the repository
async function filesChanged(repo, app, was, now, made) {
  const prefix = app ? `${app}/` : "";
  const paths = [...new Set([...Object.keys(was.files), ...Object.keys(now.files), ...made])].filter((path) => path.startsWith(prefix) && matters(path.slice(prefix.length)));
  const fresh = paths.filter((path) => !Object.hasOwn(was.files, path));
  const inGit = was.head && fresh.length ? await (await meaning()).textsAt(repo, was.head, fresh) : new Map();
  const out = [];
  for (const path of paths) {
    const before = Object.hasOwn(was.files, path) ? was.files[path] : inGit.get(path) ?? null;
    const after = Object.hasOwn(now.files, path) ? now.files[path] : await textNow(repo, path);
    if (before === undefined || after === undefined || before === after) continue;
    out.push({ path, before, after });
  }
  return out;
}

// When the turn began. A Stop after one that ended, with no prompt noted
// between (a prompt sent from the garden comes by a notification), is a turn
// that began at that Stop; after one a background agent kept going, the same turn
const beganAt = (was) => (was.ended && !was.working ? was.at : was.began ?? was.at);

// ---- What the turn changed, kept ----
// Every file the turn changed, whatever it is, its content before and after
// by hash, in the archive (<out>/changes/turns/<session>.json): what the
// history gives a prompt that edited through the shell (src/changes.mjs).
// A file clean before or after is read from the commit HEAD was on then.
// Paths are from the repository's top. A second Stop of the same turn adds
// to it: its start stays the first's. One kept while the turn still runs
// (open, by turnSoFar) is written anew each time, and by the turn's end:
// a file put back meanwhile is no change. stood: every uncommitted file as
// the turn began, by hash, whoever left it so (another session, a hand edit):
// with head, the whole of what it started from. Left out where one is too large
export const HOOK_TURNS_VERSION = 1;
export async function keepTurn({ repo, keep, session, was, now, made, open = false }) {
  if (!was.hashes || !now.hashes || !session) return false;
  const paths = [...new Set([...Object.keys(was.hashes), ...Object.keys(now.hashes), ...made.paths])].sort();
  // What the commits hold of the files that were clean, read in one go
  const fromGit = await keptAt(repo, keep, [
    ...paths.filter((path) => !Object.hasOwn(was.hashes, path)).map((path) => [was.head, path]),
    ...paths.filter((path) => !Object.hasOwn(now.hashes, path)).map((path) => [now.head, path]),
  ]);
  const files = {};
  for (const path of paths) {
    const start = Object.hasOwn(was.hashes, path) ? was.hashes[path] : fromGit.get(`${was.head}:${path}`);
    const end = Object.hasOwn(now.hashes, path) ? now.hashes[path] : fromGit.get(`${now.head}:${path}`);
    // "": a file too large to keep. undefined: one git couldn't give
    if (start === "" || end === "" || start === undefined || end === undefined || start === end) continue;
    files[path] = { start, end };
  }
  const folder = join(keep, "turns"), file = join(folder, `${String(session).replace(/[^\w-]/g, "").slice(0, 80) || "session"}.json`);
  const old = await readFile(file, "utf8").then(JSON.parse, () => null);
  const all = old?.version === HOOK_TURNS_VERSION && Array.isArray(old.turns) ? old.turns : [];
  const began = was.began ?? was.at, list = all.filter((t) => !(t.open && t.at === began)), any = Object.keys(files).length > 0;
  if (!any && list.length === all.length) return false;
  const same = list.find((t) => t.at === began);
  if (same) for (const [path, f] of Object.entries(files)) same.files[path] = { start: Object.hasOwn(same.files, path) ? same.files[path].start : f.start, end: f.end };
  else if (any) {
    const stood = Object.fromEntries(Object.entries(was.hashes).filter(([path]) => !/(?:^|\/)\.(?:vibegarden|claude)\//.test(path)));
    list.push({ at: began, head: was.head, files, ...(Object.values(stood).includes("") ? {} : { stood }), ...(open ? { open } : {}) });
  }
  if (same) { same.end = Date.now(); for (const [path, f] of Object.entries(same.files)) if (f.start === f.end) delete same.files[path]; }
  else if (any) list.at(-1).end = Date.now();
  list.sort((a, b) => a.at - b.at);
  await mkdir(folder, { recursive: true });
  const part = `${file}.${randomUUID().slice(0, 8)}.part`;
  await writeFile(part, `${JSON.stringify({ version: HOOK_TURNS_VERSION, session, turns: list }, null, 1)}\n`);
  await rename(part, file);
  return any;
}
// The turn as far as it has come, kept the same way, so that the history has
// what the shell changed before the turn ends (src/shots.mjs). Nothing where
// the hook noted no start
export async function turnSoFar({ dir, app = null, session }) {
  const repo = session ? await repoOf(dir) : null, kept = repo && await readTurn(turnsIn(repo, app), session);
  if (!kept) return false;
  const keep = archiveIn(repo, app), was = revive(kept), began = beganAt(was), now = await standing(repo, app, keep);
  return keepTurn({ repo, keep, session, was: { ...was, began }, now, made: await committed(repo, was.head, now.head, was.at), open: began === was.at });
}
// Files as commits hold them, kept, by "<commit>:<path>": the hash, null
// where the commit hasn't the file (or there is no commit), "" where it is
// too large to keep, undefined where git couldn't say. One git process
async function keptAt(repo, keep, pairs) {
  const out = new Map(), asked = [];
  for (const [head, path] of pairs) {
    if (!head) out.set(`${head}:${path}`, null);
    else if (!asked.includes(`${head}:${path}`)) asked.push(`${head}:${path}`);
  }
  if (!asked.length) return out;
  const bytes = await new Promise((done) => {
    const child = execFile("git", ["--no-optional-locks", "-C", repo, "cat-file", "--batch"], { encoding: "buffer", maxBuffer: 512 * 1024 * 1024, timeout: 8000 }, (error, stdout) => done(error ? null : stdout));
    child.stdin.on("error", () => {});
    child.stdin.end(`${asked.join("\n")}\n`);
  });
  if (!bytes) return out;
  // "<sha> blob <size>\n<content>\n" each, or "<name> missing\n"
  let at = 0;
  for (const name of asked) {
    const end = bytes.indexOf(10, at);
    if (end < 0) break;
    const head = bytes.subarray(at, end).toString("utf8").split(" ");
    at = end + 1;
    if (head[1] !== "blob") { out.set(name, head[1] === "missing" ? null : undefined); continue; }
    const size = Number(head[2]), content = bytes.subarray(at, at + size);
    at += size + 1;
    out.set(name, size > 2 * 1024 * 1024 ? "" : await keepBlob(keep, content).catch(() => undefined));
  }
  return out;
}

// The line, whole. link: where the garden shows it, or null where none runs
export function lineFor({ words, link, command }) {
  return link ? `Vibegarden: ${words}. See it on the tree: ${link}` : `Vibegarden: ${words}. To see it on the tree, run: ${command}`;
}

// ---- The end of a turn ----
// Rules are the last thing read, and the slowest in a large app
const RULES_MS = Number(process.env.VIBEGARDEN_HOOK_MS) || 6000;
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
// find: where this app's garden answers (src/garden-address.mjs)
export async function turnEnd({ input, dir, app = null, find }) {
  const began = Date.now(), repo = await repoOf(dir);
  if (!repo || !input.session_id) return null;
  const turns = turnsIn(repo, app), kept = await readTurn(turns, input.session_id);
  if (!kept) return null;
  const keep = archiveIn(repo, app), was = revive(kept), now = await standing(repo, app, keep);
  // Told once: a second Stop of the turn starts from here
  const working = (input.background_tasks ?? []).some((t) => t?.status === "running" && /agent/i.test(t.type ?? ""));
  const turnBegan = beganAt(was);
  await writeTurn(turns, input.session_id, { version: 1, at: Date.now(), began: turnBegan, ...now, ended: true, working });
  const made = await committed(repo, was.head, now.head, was.at);
  // Whatever it changed, kept for the history, before anything decides the line
  const keptIt = await keepTurn({ repo, keep, session: input.session_id, was: { ...was, began: turnBegan }, now, made }).catch(() => false);
  let files = await filesChanged(repo, app, was, now, made.paths);
  if (!files.length) return null;
  const roots = [...new Set([repo, await physicalPath(repo)])];
  const read = () => sessionSince(input.transcript_path, was.at - 1000, roots).catch(() => null);
  let session = input.transcript_path ? await read() : null;
  // The transcript may be a moment behind
  if (session && !unseen(session.tools) && files.some((f) => !session.edited.has(f.path))) { await wait(150); session = await read(); }
  const all = !session || unseen(session.tools);
  if (!all) files = files.filter((f) => session.edited.has(f.path));
  if (!files.length) return null;
  const { alike, meaningOf, wordsFor } = await meaning();
  files = files.filter((f) => !alike(f.before, f.after, f.path));
  if (!files.length) return null;
  const finding = find({ repo, app, kept: join(turns, "garden") }).catch(() => ({ origin: null, command: "npx vibegarden" }));
  const means = await meaningOf({ repo, app, head: was.head, files, dirty: was.files, until: began + RULES_MS }), words = means && wordsFor(means);
  if (!words) return null;
  const { origin, command } = await finding;
  // What names the change in the garden: the person's prompt where an edit
  // tool made it, or the shell with the turn kept for the history, else the
  // commit it went into, else a page as it is now
  const byTool = session?.prompt && ((keptIt && session.tools.has("Bash")) || files.some((f) => session.edited.has(f.path))), page = [...means.added, ...means.edited].find((path) => !/[:*]/.test(path)) ?? [...means.added, ...means.edited][0];
  const hash = byTool ? `#change=${session.prompt.slice(0, 8)}` : made.sha ? `#change=${made.sha.slice(0, 8)}` : page ? `#open=${encodeURI(page)}` : "";
  return lineFor({ words, link: origin && `${origin}/vibegarden/${hash}`, command });
}
