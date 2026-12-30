// The files that differ from HEAD, saved into the archive as checkpoints are
// (src/archive.mjs), so the list can show an edit before it is committed and
// compare it from saved files, never from the folder as it changes. Whoever
// made the edit: the shell, a hand edit, another agent, a builder's sync.
//
//   <dir>/working.json   HEAD, each uncommitted file's hash (null: removed),
//                        its lines against HEAD, when that state was first seen
//   <dir>/blobs/<hash>   each file's content, binary files too
//
// Written only when it says something else. Read by src/changes.mjs, which
// lists it as the change "Not committed yet".
// Spec: docs/specs/2026-12-24-uncommitted-changes-design.md
import { execFile } from "node:child_process";
import { lstat, mkdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { archiveBlob, stableJson } from "./archive.mjs";
import { matters } from "./turn-start.mjs";
import { byText, writeWhole } from "./util.mjs";

export const WORKING_VERSION = 1;
// A file larger than this, or past this many, isn't kept: where it is the
// app's own code the change says it can't be rebuilt, else it is left out
export const MAX_BYTES = 2 * 1024 * 1024, MAX_FILES = 1500;
export const WORKING_FILE = "working.json";
const CANNOT_LARGE = "A file not committed yet is too large to keep";
const CANNOT_MANY = "Too many files are not committed yet to keep";

const git = (dir, args, input = null) => new Promise((done, fail) => {
  const child = execFile("git", ["-c", "core.quotePath=false", "--no-optional-locks", "-C", dir, ...args], { maxBuffer: 256 * 1024 * 1024, timeout: 20000 }, (error, stdout) => (error ? fail(error) : done(stdout)));
  if (input !== null) { child.stdin.on("error", () => {}); child.stdin.end(input); }
});

// Each folder's place in its repository, which doesn't move
const prefixes = new Map();
// git status --porcelain=v2 --branch -z: HEAD's commit (null before the
// first) and every path that differs from it, untracked ones too
export function readStatus(text) {
  let head = null;
  const paths = [];
  for (const row of text.split("\0")) {
    if (row.startsWith("# branch.oid ")) { const oid = row.slice(13).trim(); head = /^[0-9a-f]{40,64}$/.test(oid) ? oid : null; continue; }
    // Ordinary: 8 fields before the path; unmerged: 10; untracked: 1
    const fields = row[0] === "1" ? 8 : row[0] === "u" ? 10 : row[0] === "?" ? 1 : -1;
    if (fields < 0) continue;
    let at = 0;
    for (let i = 0; i < fields && at >= 0; i++) at = row.indexOf(" ", at) + 1 || -1;
    if (at > 0 && at < row.length) paths.push(row.slice(at));
  }
  return { head, paths };
}

// What was hashed last, by file: read again only when its size, time or inode moved
const known = new Map();
const MAX_KNOWN = 20000;

export const readWorking = (dir) => readFile(join(dir, WORKING_FILE), "utf8").then(JSON.parse).then((w) => (w?.version === WORKING_VERSION ? w : null), () => null);

// repo: the folder the garden reads (in git); dir: the archive's folder
// (<out>/changes). Returns whether the list may read differently for it: not
// where nothing is uncommitted and nothing was, whatever HEAD is.
// Never throws: outside git, or before the first commit, there is nothing to save
export async function saveWorking(repo, dir) {
  let head, prefix, paths;
  try {
    prefix = prefixes.get(repo) ?? prefixes.set(repo, (await git(repo, ["rev-parse", "--show-prefix"])).trim()).get(repo);
    // HEAD and the files in one read: a save that finds nothing new is one git process
    ({ head, paths } = readStatus(await git(repo, ["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all", "--no-renames", "--ignore-submodules=all", "--", "."])));
    if (!head) return dropWorking(dir);
  } catch {
    return false;
  }
  paths = [...new Set(paths)].filter((path) => path.startsWith(prefix)).map((path) => path.slice(prefix.length)).filter(Boolean).sort(byText);
  const was = await readWorking(dir);
  const files = {}, left = [];
  let cannot = null, newest = 0;
  if (paths.length > MAX_FILES) cannot = CANNOT_MANY;
  else {
    for (const path of paths) {
      const at = join(repo, path), s = await lstat(at).catch(() => null);
      if (!s) { files[path] = null; continue; }
      // A folder (a repository inside) or a link: not a file a version can be given
      if (!s.isFile()) { left.push(path); continue; }
      if (s.size > MAX_BYTES) {
        if (matters(path)) cannot = CANNOT_LARGE;
        left.push(path);
        continue;
      }
      newest = Math.max(newest, s.mtimeMs);
      const hash = await hashOf(dir, at, s);
      if (hash) files[path] = hash;
      else left.push(path);
    }
  }
  if (cannot) { for (const path of Object.keys(files)) delete files[path]; left.length = 0; }
  const same = was && was.head === head && JSON.stringify(was.files) === JSON.stringify(files) && (was.cannot ?? null) === cannot;
  const lines = cannot || !Object.keys(files).length ? {} : same ? was.lines : await linesOf(repo, files);
  const at = same ? was.at : new Date(Math.floor(newest || Date.now())).toISOString();
  const data = { version: WORKING_VERSION, head, files, lines, at, ...(left.length ? { left } : {}), ...(cannot ? { cannot } : {}) };
  const says = (w) => !!w && (!!w.cannot || Object.keys(w.files ?? {}).length > 0);
  return (await writeIfOther(dir, data)) && (says(data) || says(was));
}

// A file's git hash, its content kept in the archive. Null where it can't be read
async function hashOf(dir, at, s) {
  const kept = known.get(at);
  if (kept && kept.size === s.size && kept.mtimeMs === s.mtimeMs && kept.ino === s.ino && kept.dir === dir) return kept.hash;
  const bytes = await readFile(at).catch(() => null);
  if (!bytes) return null;
  const { hash } = await archiveBlob(dir, bytes).catch(() => ({ hash: null }));
  if (!hash) return null;
  if (known.size >= MAX_KNOWN) known.clear();
  known.set(at, { size: s.size, mtimeMs: s.mtimeMs, ino: s.ino, dir, hash });
  return hash;
}

// Each file's lines added and removed against HEAD: git's for a file it
// tracks, every line for a new one, none for a binary file
async function linesOf(repo, files) {
  const lines = {};
  const stat = await git(repo, ["diff", "--numstat", "--no-renames", "--relative", "HEAD", "--", "."]).catch(() => "");
  for (const row of stat.split("\n")) {
    const m = row.match(/^(\d+|-)\t(\d+|-)\t(.+)$/);
    if (m && m[3] in files) lines[m[3]] = { added: m[1] === "-" ? 0 : Number(m[1]), removed: m[2] === "-" ? 0 : Number(m[2]) };
  }
  for (const [path, hash] of Object.entries(files)) {
    if (path in lines) continue;
    if (hash === null) { lines[path] = { added: 0, removed: 0 }; continue; }
    const text = await readFile(join(repo, path)).catch(() => null);
    lines[path] = { added: !text || text.includes(0) ? 0 : text.toString("utf8").split("\n").filter((l, i, a) => i < a.length - 1 || l).length, removed: 0 };
  }
  return lines;
}

async function writeIfOther(dir, data) {
  const text = stableJson(data), file = join(dir, WORKING_FILE);
  if ((await readFile(file, "utf8").catch(() => null)) === text) return false;
  await mkdir(dir, { recursive: true });
  await writeWhole(file, text);
  return true;
}

async function dropWorking(dir) {
  const had = await readFile(join(dir, WORKING_FILE), "utf8").then(() => true, () => false);
  if (had) await rm(join(dir, WORKING_FILE), { force: true });
  return had;
}
