// Where an app's files are: its suite in the app, its output outside it
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { readdir, realpath, stat, statfs } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { exists } from "./util.mjs";

// Where the saved sign-ins are kept (src/signin.mjs). The dot keeps it apart
// from output folders, which are ~/.vibegarden/<name>
export const sessionsRoot = () => (process.env.VIBEGARDEN_SESSIONS ? resolve(process.env.VIBEGARDEN_SESSIONS) : join(homedir(), ".vibegarden", ".sessions"));

// The name a project's output folder, saved sign-ins and sign-in profile go
// by: its folder's name, or for a second project in a folder of the same
// name, that name and 8 hex of its own real path (shop-1a2b3c4d). Which
// project has the plain name is kept in <sessions>/.owners/<name>; the
// first to use a name keeps it, and one whose folder is gone leaves it to
// the next. Looked at once a project in each process, so the three agree.
// Spec: docs/specs/2026-12-17-own-folders-design.md
const homeNames = new Map();
export function homeName(repo) {
  const base = basename(resolve(repo));
  let real;
  try { real = realpathSync(resolve(repo)); } catch { real = resolve(repo); }
  const owners = join(sessionsRoot(), ".owners"), key = `${owners}\0${real}`;
  if (!homeNames.has(key)) homeNames.set(key, nameFor(owners, base, real));
  return homeNames.get(key);
}
function nameFor(owners, base, real) {
  const file = join(owners, base), own = `${base}-${createHash("sha256").update(real).digest("hex").slice(0, 8)}`;
  // Twice: two projects claiming a name at once, one finds the other's
  for (let tries = 0; tries < 2; tries++) {
    let owner = null;
    try { owner = readFileSync(file, "utf8").trim(); } catch (error) { if (error.code !== "ENOENT") return base; }
    if (owner === real) return base;
    if (owner && existsSync(owner)) return own;
    try {
      mkdirSync(owners, { recursive: true, mode: 0o700 });
      writeFileSync(file, `${real}\n`, { flag: owner ? "w" : "wx", mode: 0o600 });
      return base;
    } catch (error) { if (error.code !== "EEXIST") return base; }
  }
  return base;
}

// Whether `vibegarden init` has run for an app on this computer, kept beside
// the sign-ins and never in the app: a first run sets an app up by itself
// (firstUse in src/init.mjs), and one whose person took Vibegarden out again
// must not have it put back. One that says FOUND is of an app that had
// Vibegarden already when this person first ran it, a colleague's repository
// say: they didn't set it up, so what is theirs is asked for first
// (src/allowed.mjs)
export function appMark(folder, dir) {
  let real = resolve(dir);
  try { real = realpathSync(real); } catch {}
  return join(sessionsRoot(), folder, `${basename(real)}-${createHash("sha256").update(real).digest("hex").slice(0, 8)}`);
}
const FOUND = "found\n";
const setUpMark = (dir) => appMark(".set-up", dir);
export const wasSetUp = (dir) => existsSync(setUpMark(dir));
export const wasSetUpByPerson = (dir) => { try { return readFileSync(setUpMark(dir), "utf8") !== FOUND; } catch { return false; } };
export function markSetUp(dir, { found = false } = {}) {
  const file = setUpMark(dir);
  // Found again, it stays what it was: the person may have set it up themselves
  if (found && existsSync(file)) return;
  try {
    mkdirSync(join(file, ".."), { recursive: true, mode: 0o700 });
    writeFileSync(file, found ? FOUND : "", { mode: 0o600 });
  } catch { /* a home that can't be written: init may be offered again */ }
}

// The output folder: named for the project (homeName), and for an app below
// its root after the app's place in it too (shop-apps-web), so two apps in
// one monorepo keep their pictures apart
export const defaultOut = (repo, app = null) => join(homedir(), ".vibegarden", homeName(repo) + (app ? `-${app.split(/[\\/]+/).filter(Boolean).join("-")}` : ""));
// The output folder of the app a folder holds, as the scan picks it (a
// monorepo's root reads its first web workspace): the CLI and every live
// host name it so, whichever folder they start in
export async function outFor(folder, app = null) {
  const { repo } = await appLocation(folder);
  const { findApp } = await import("./routes/detect.mjs");
  const found = await findApp(resolve(folder), app).catch(() => ({ dir: resolve(folder) }));
  const rel = relative(repo, found.dir).split(sep).join("/");
  return defaultOut(repo, rel && !rel.startsWith("..") ? rel : null);
}
// A builder's preview keeps its garden where there is room: a sandbox's home
// can be a small scratch disk (Lovable's root is 16 MB), so below 1 GB free
// the output folder, and the runtime packages with it, go under the system's
// temporary folder instead
export const ROOM_BYTES = 1024 ** 3;
export async function previewOut(folder, { free = freeBytes } = {}) {
  const out = await outFor(folder);
  if ((await free(homedir())) >= ROOM_BYTES) return out;
  const roomy = join(tmpdir(), "vibegarden");
  process.env.VIBEGARDEN_RUNTIME ??= join(roomy, ".runtime");
  return join(roomy, basename(out));
}
const freeBytes = (dir) => statfs(dir).then((s) => s.bavail * s.bsize, () => Infinity);
// The app's own Vibegarden files: the agent's and the user's, whose
// `settings` the garden reads (src/settings.mjs). Both live in the app's
// .vibegarden folder when it has one, so they are reviewed and versioned with
// the app. An app without one falls back to the agent's file in the output
// folder
export const isFile = (path) => stat(path).then((s) => s.isFile(), () => false);
// Suites written under older names keep working: the .flow-tree folder
// when the app has no .vibegarden folder, and the scenario file names when
// the test ones are missing
const OLD_NAMES = { "tests.generated.json": "scenarios.generated.json", "tests.json": "scenarios.json" };
async function suiteFile(dir, name) {
  for (const file of [name, OLD_NAMES[name]]) if (await isFile(join(dir, file))) return join(dir, file);
  return null;
}
const onlyNotes = (dir) => readdir(dir).then((names) => names.includes("changes") && names.every((n) => n === "changes" || n === ".DS_Store"), () => false);
const isDir = (path) => stat(path).then((s) => s.isDirectory(), () => false);
// app: the app's folder in the repository ("apps/web"), whose own
// .vibegarden folder comes first; then the repository's
export async function suitePaths(repo, out, tests = null, app = null) {
  let folder = join(repo, app ?? "", ".vibegarden");
  for (const dir of [...new Set([join(repo, app ?? ""), repo])]) {
    const current = join(dir, ".vibegarden"), old = join(dir, ".flow-tree");
    // One that only holds what agents wrote of their changes (src/change-notes.mjs) has no settings to read
    if (await onlyNotes(current)) continue;
    if (await isDir(current)) { folder = current; break; }
    if (await isDir(old)) { folder = old; break; }
  }
  const generated = await suiteFile(folder, "tests.generated.json");
  return {
    generated: generated ?? (await suiteFile(out, "tests.generated.json")) ?? join(out, "tests.generated.json"), inRepo: !!generated,
    user: tests ? resolve(tests) : await suiteFile(folder, "tests.json"),
  };
}

// The names a Vite config goes by
export const VITE_CONFIGS = ["vite.config.ts", "vite.config.mts", "vite.config.js", "vite.config.mjs"];
// Each package manager's lockfile, in the order init prefers them
export const LOCKFILES = [["pnpm-lock.yaml", "pnpm"], ["yarn.lock", "yarn"], ["bun.lock", "bun"], ["bun.lockb", "bun"], ["package-lock.json", "npm"], ["npm-shrinkwrap.json", "npm"]];

// The repository an app folder is in: the nearest folder above it with
// .git, else the folder itself. The garden reads the app inside it
export async function appLocation(dir) {
  const app = resolve(dir);
  for (let at = app; ; at = dirname(at)) {
    if (await exists(join(at, ".git"))) return { repo: at, app: relative(at, app) || null };
    if (dirname(at) === at) return { repo: app, app: null };
  }
}

// Which app a garden is of, in status.json as `garden`: a fingerprint of the
// repository's folder and the app's place in it, never the path itself. A
// command that finds a garden on its port tells its own app's from another's
// by it (src/cli.mjs)
export async function gardenId(repo, app = null) {
  const at = resolve(repo), real = await realpath(at).catch(() => at);
  return createHash("sha256").update(`${real}\0${app ?? ""}`).digest("hex").slice(0, 16);
}
