// A version's files read where git keeps them, with nothing checked out: the
// list from its tree, each file's text as it is asked for. A checkout costs
// several git processes, one repository's in turn, and on a busy machine each
// takes seconds; this is one for the list, and one kept for every text.
// Decision: docs/architecture.md (a version's routes are read from git)
import { execFile, spawn } from "node:child_process";
import { relative, resolve, sep } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
// A blob by its own name, or a file as a commit has it ("<commit>:<path>"):
// what either names never changes, so an answer is kept
const NAMED = /^[0-9a-f]{40,64}(?::[^\n\0]+)?$/;
export const isKept = (name) => NAMED.test(name ?? "");
// How much is kept (two versions next to each other share nearly every
// file), and how long the process waits for another question
const KEPT_BYTES = 64e6, IDLE_MS = 3000;

// What git holds under a name, null where it has nothing there: bytes(name),
// or text(name) for its words. One `git cat-file --batch` answers them in the
// order asked; it ends when nothing is asked for a while, and never holds the
// garden's own process open
export function createBlobs(repo, { idleMs = IDLE_MS, kept = KEPT_BYTES } = {}) {
  const had = new Map();
  let held = 0, child = null, waiting = [], chunks = [], size = 0, idle = null;
  const keep = (name, bytes) => {
    const weight = bytes?.length ?? 0;
    if (weight > kept / 4) return;
    had.set(name, bytes);
    held += weight + 100;
    for (const [old, said] of had) { if (held <= kept) break; had.delete(old); held -= (said?.length ?? 0) + 100; }
  };
  const merged = () => { if (chunks.length > 1) chunks = [Buffer.concat(chunks)]; return chunks[0] ?? Buffer.alloc(0); };
  const take = (bytes) => { chunks = [merged().subarray(bytes)]; size -= bytes; };
  function drain() {
    while (waiting.length) {
      const next = waiting[0];
      if (next.bytes === undefined) {
        const end = merged().indexOf(10);
        if (end < 0) return;
        const head = / (\w+) (\d+)$/.exec(chunks[0].toString("utf8", 0, end));
        take(end + 1);
        // "<name> missing": nothing follows it
        if (!head) { waiting.shift().done(null); continue; }
        next.kind = head[1];
        next.bytes = Number(head[2]);
      }
      if (size < next.bytes + 1) return;
      const bytes = next.kind === "blob" ? Buffer.from(merged().subarray(0, next.bytes)) : null;
      take(next.bytes + 1);
      waiting.shift().done(bytes);
    }
  }
  function ended(mine, error) {
    if (child !== mine) return;
    child = null;
    clearTimeout(idle);
    const left = waiting;
    waiting = []; chunks = []; size = 0;
    for (const one of left) one.fail(error ?? new Error("git stopped answering"));
  }
  function start() {
    const mine = child = spawn("git", ["--no-optional-locks", "-C", repo, "cat-file", "--batch"], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    mine.stdout.on("data", (chunk) => { if (child !== mine) return; chunks.push(chunk); size += chunk.length; drain(); });
    mine.on("error", (error) => ended(mine, error));
    mine.on("close", () => ended(mine));
    mine.stdin.on("error", () => {});
  }
  // Held open while an answer is waited for, and no longer: an idle one
  // never keeps the garden's process from ending
  const hold = (mine, on) => { for (const one of [mine, mine.stdout, mine.stdin]) (on ? one.ref : one.unref)?.call(one); };
  function rest() {
    clearTimeout(idle);
    if (waiting.length || !child) return;
    hold(child, false);
    idle = setTimeout(() => { if (!waiting.length) close(); }, idleMs);
    idle.unref?.();
  }
  function close() {
    clearTimeout(idle);
    const mine = child;
    if (!mine) return;
    if (waiting.length) ended(mine, new Error("closed"));
    else child = null;
    mine.stdin.end();
  }
  async function bytes(name) {
    if (!NAMED.test(name ?? "")) return null;
    if (had.has(name)) return had.get(name);
    clearTimeout(idle);
    if (!child) start();
    const mine = child;
    hold(mine, true);
    try {
      const said = await new Promise((done, fail) => {
        waiting.push({ done, fail });
        mine.stdin.write(`${name}\n`);
      });
      keep(name, said);
      return said;
    } finally {
      rest();
    }
  }
  return { bytes, text: (name) => bytes(name).then((said) => (said === null ? null : said.toString("utf8"))), close };
}

// One for a repository, shared by whoever reads its versions
const shared = new Map();
export function blobsOf(repo) {
  if (!shared.has(repo)) shared.set(repo, createBlobs(repo));
  return shared.get(repo);
}

const dirent = (name, dir) => ({ name, isDirectory: () => dir, isFile: () => !dir });
const missing = (path) => Object.assign(new Error(`ENOENT: no such file or directory, ${path}`), { code: "ENOENT" });

// The files of a commit under its app folder, as node:fs/promises gives a
// folder on disk: readFile, readdir (with file types) and stat, under `root`.
// A link is no file, as a walk of the folder finds none in one. failed():
// whether a text couldn't be read, so what was read with it can't be trusted.
// Null where the commit has no such app folder
export async function versionFiles(repo, app, rev, blobs) {
  const { stdout } = await exec("git", ["--no-optional-locks", "-C", repo, "ls-tree", "-r", "-z", rev], { maxBuffer: 512e6, windowsHide: true });
  const prefix = app ? `${app.replace(/\\/g, "/").replace(/^\.?\/+|\/+$/g, "")}/` : "";
  const root = resolve(sep, "version"), folders = new Map([["", new Map()]]), files = new Map();
  let failed = false;
  for (const row of stdout.split("\0")) {
    const tab = row.indexOf("\t"), [mode, type, blob] = row.slice(0, tab).split(" "), path = row.slice(tab + 1);
    if (tab < 0 || type !== "blob" || mode === "120000" || !path.startsWith(prefix)) continue;
    const at = path.slice(prefix.length), parts = at.split("/");
    files.set(at, blob);
    for (let i = 0; i < parts.length; i++) {
      const folder = parts.slice(0, i).join("/"), last = i === parts.length - 1;
      if (!folders.has(folder)) folders.set(folder, new Map());
      folders.get(folder).set(parts[i], !last);
    }
  }
  if (prefix === "" ? false : !files.size) return null;
  const within = (path) => relative(root, resolve(root, path)).split(sep).join("/");
  return {
    root,
    failed: () => failed,
    async readFile(path) {
      const at = within(path);
      if (!files.has(at)) throw missing(path);
      const text = await blobs.text(files.get(at)).catch(() => null);
      if (text === null) { failed = true; throw missing(path); }
      return text;
    },
    async readdir(path) {
      const names = folders.get(within(path));
      if (!names) throw missing(path);
      return [...names].map(([name, dir]) => dirent(name, dir));
    },
    async stat(path) {
      const at = within(path), dir = folders.has(at);
      if (!dir && !files.has(at)) throw missing(path);
      return { isDirectory: () => dir, isFile: () => !dir };
    },
  };
}
