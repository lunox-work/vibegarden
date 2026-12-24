// Small helpers shared by the CLI and its modules
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { createServer } from "node:net";

// The only hosts the CLI will point a browser at, or let a test write to
export const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isLocalUrl(url) {
  try { return LOCAL_HOSTS.has(new URL(url).hostname); } catch { return false; }
}

// An error's first line: Playwright errors carry a call log after it
export const firstLine = (error) => String(error?.message ?? error).split("\n")[0];

export const stderr = (line) => process.stderr.write(`${line}\n`);
// The Node that runs a script: this process's own where it is Node (or Bun),
// else the `node` on PATH. A builder's dev server can run Vite inside a
// program of its own (Lovable's `oj`), whose path takes no `-e` or script
export const nodeBinary = (execPath = process.execPath) => (/^(?:node|nodejs|bun)(?:\d[\d.]*)?(?:\.exe)?$/i.test(basename(execPath)) ? execPath : "node");

// Whether a file or folder is there
export const exists = (path) => stat(path).then(() => true, () => false);
// Whether a file was written with something in it: a screenshot, a clip, a record
export const hasFile = (path) => stat(path).then((s) => s.isFile() && s.size > 0, () => false);

// A path with its links resolved, as far up as it exists (macOS's /var is
// a link to /private/var), so two spellings of one folder compare equal
export async function physicalPath(path) {
  try { return await realpath(path); }
  catch (error) {
    if (error.code !== "ENOENT" || dirname(path) === path) throw error;
    return join(await physicalPath(dirname(path)), basename(path));
  }
}

// When a process began, in milliseconds, or null where it can't be told
// (Windows, a process that has ended, a ps that says nothing of it)
export const startedAt = (pid) => new Promise((done) => {
  if (process.platform === "win32" || !Number.isInteger(pid) || pid <= 0) return done(null);
  execFile("ps", ["-p", String(pid), "-o", "lstart="], { env: { ...process.env, LC_ALL: "C" }, timeout: 5000 }, (error, stdout) => {
    const at = error ? NaN : Date.parse(String(stdout).trim());
    done(Number.isFinite(at) ? at : null);
  });
});
// Whether a file that names a process was written by another: the process of
// that number began after the file was last written, so the one that wrote it
// has ended and its number was given out again. False where it can't be told
export async function writtenByAnother(file, pid) {
  const [written, began] = await Promise.all([stat(file).then((s) => s.mtimeMs, () => null), startedAt(pid)]);
  // ps says the second a process began in: one that began in the second the
  // file was written is the one that wrote it
  return written !== null && began !== null && began > written + 2000;
}

// A short, stable name for a value, for file names
export const shortHash = (value, length = 10) => createHash("sha1").update(value).digest("hex").slice(0, length);

// Whether a process is running (EPERM: running, as another user)
export const alive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === "EPERM"; }
};

// A port nothing listens on, on this computer
// Next 16, and 15.6, which came out only as canaries of 16: Turbopack by
// default, with 16's rules (src/stand-in-next.mjs), and no linked package
// (src/demo/copy.mjs linkedArgs). [major, minor]
export const nextLikeSixteen = ([major = 0, minor = 0] = []) => major >= 16 || (major === 15 && minor >= 6);
export const freePort = () => new Promise((resolve, reject) => {
  const server = createServer();
  server.unref();
  server.on("error", reject);
  server.listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => resolve(port)); });
});

// An ISO time in milliseconds; 0 when missing or not a time
export const timeOf = (iso) => { const t = Date.parse(iso ?? ""); return Number.isNaN(t) ? 0 : t; };

// "a, b, c and 2 more"
export const listed = (items) => `${items.slice(0, 3).join(", ")}${items.length > 3 ? ` and ${items.length - 3} more` : ""}`;

// A file written whole: under a name of its own first, then renamed, so a
// reader finds the old file or the new one and never half of one. The name
// is this process's and random, so two writes at once never share it.
// options go to writeFile (a mode, a flag); the folder must be there
export async function writeWhole(path, data, options) {
  const tmp = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, data, options);
    await rename(tmp, path);
  } catch (error) {
    await rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
}

// Strings in code-unit order, the same in every locale
export const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// A plain object: not null, not an array
export const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
// The line, from 1, that a text's index i is on
export const lineAt = (text, i) => text.slice(0, i).split("\n").length;
// Words with their first letter a capital
export const capital = (words) => words.slice(0, 1).toUpperCase() + words.slice(1);
// Every run of white space one space, none at either end
export const squash = (text) => text.replace(/\s+/g, " ").trim();
// A string to match as it is inside a regular expression
export const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
