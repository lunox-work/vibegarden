// Start one version of the app from a detached worktree. The browser only
// sees its loopback port, and the worktree is removed after the HTML is taken.
import { execFile, execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { connect } from "node:net";
import { constants, rmSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, open, readFile, readdir, realpath, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { blobHash, readBlobBytes } from "./archive.mjs";
import { NO_DEV, OTHER_PACKAGES, devOf } from "./change-fit.mjs";
import { nearestModules, nearPackages, samePackages, workspaceFolders } from "./change-packages.mjs";
import { blobsOf } from "./change-tree.mjs";
export { nearestModules };
import { linkedArgs } from "./demo/copy.mjs";
import { STARTS_WITHIN_MS, packageManager, pinnedManager, throughNpx } from "./init.mjs";
import { keptProcess } from "./kept-process.mjs";
import { runQuietly, wontStart } from "./optional.mjs";
import { placeAll } from "./place-packages.mjs";
import { configArgs } from "./change-vite.mjs";
import { LOCKFILES } from "./suite-paths.mjs";
import { alive, exists, freePort, nodeBinary } from "./util.mjs";
import { NO_ROW } from "./work-log.mjs";

const exec = promisify(execFile);
// Why a version can't be run, said to the person, each with what follows from
// it (docs/words.md). The first two are told apart by src/logic-history.mjs
export const NO_FILES = "This version’s files couldn’t be checked out, so the garden can’t run it.";
export const NO_APP_FOLDER = "This version doesn’t have the app’s folder, so the garden can’t run it.";
export const NO_VERSIONS = "Neither version of this change was saved, so there is no before and after.";
export const STOPPED = "This version’s dev server stopped before it opened, so the garden can’t show it.";
export const NEVER_STARTED = "This version’s dev server took too long to start, so the garden stopped waiting.";
export const NEVER_BUILT = "This version’s dev server started but took too long to build its first page, so the garden stopped waiting.";
const git = (repo, ...args) => exec("git", ["-C", repo, ...args]);
const hash = /^[a-f\d]{40}(?:[a-f\d]{24})?$/;

// One worktree command at a time for a repository: git fails where one reads
// the entry another is still writing. Another program's may get in between
// all the same, so a version that is there is tried again
const turns = new Map();
function inTurn(repo, work) {
  const next = (turns.get(repo) ?? Promise.resolve()).then(work, work);
  turns.set(repo, next.catch(() => {}));
  return next;
}
// Repositories whose git refuses worktrees: a builder's sandbox (Lovable's
// git allows staging and committing alone, and reading). A version's files
// are written out of the history there instead (git archive), into the
// garden's own folder: nothing in the repository changes either way
const noWorktrees = new Set();
const REFUSED = /not allowed|is not a git command|unknown subcommand/i;
function exportTree(repo, copy, rev, paths = []) {
  return mkdir(copy, { recursive: true }).then(() => new Promise((done, fail) => {
    const archive = spawn("git", ["-C", repo, "archive", "--format=tar", rev, ...(paths.length ? ["--", ...paths] : [])], { stdio: ["ignore", "pipe", "pipe"] });
    const tar = spawn("tar", ["-x", "-f", "-", "-C", copy], { stdio: ["pipe", "ignore", "pipe"] });
    let said = "", ended = 0, failed = null;
    for (const child of [archive, tar]) {
      child.stderr.on("data", (chunk) => { said = (said + chunk).slice(-2000); });
      child.on("error", (error) => { failed ??= error; });
      child.on("close", (code) => {
        if (code && !failed) failed = new Error(said.trim().split("\n")[0] || `exited with ${code}`);
        if (++ended === 2) (failed ? fail(failed) : done());
      });
    }
    archive.stdout.pipe(tar.stdin);
    tar.stdin.on("error", () => {});
  }));
}
// A copy git made (a worktree has its .git file), or one written out
const isWorktree = (copy) => exists(join(copy, ".git"));
async function addWorktree(repo, copy, rev) {
  if (noWorktrees.has(repo)) return exportTree(repo, copy, rev);
  // Forced: a lane's folder is used again, and git may still have it listed
  for (let left = 3; ; left--) {
    try { return await inTurn(repo, () => git(repo, "worktree", "add", "--force", "--detach", copy, rev)); } catch (error) {
      const there = await git(repo, "rev-parse", "--verify", "--quiet", `${rev}^{commit}`).then(() => true, () => false);
      if (!there) throw error;
      // Refused, or failing however often it is tried: written out instead
      if (REFUSED.test(`${error?.stderr ?? ""} ${error?.message ?? ""}`) || left <= 1) {
        if (REFUSED.test(`${error?.stderr ?? ""} ${error?.message ?? ""}`)) noWorktrees.add(repo);
        await rm(copy, { recursive: true, force: true });
        return exportTree(repo, copy, rev);
      }
      await rm(copy, { recursive: true, force: true });
      await delay(100);
    }
  }
}

const packageFile = (path) => PACKAGE_FILES.has(path.split("/").pop()) || path.split("/").includes("patches");
// Whether a file that says what is installed differs between a change's two
// versions. Where it doesn't, each may run on the packages installed here
// where they are near enough (near: linkDependencies, nearPackages)
export async function packagesChanged(repo, before, after) {
  const laid = [...Object.keys(before.files ?? {}), ...Object.keys(after.files ?? {})];
  if (laid.some(packageFile)) return true;
  if (before.rev === after.rev) return false;
  const changed = await git(repo, "diff", "--name-only", "--no-renames", before.rev, after.rev).then(({ stdout }) => stdout.split("\n").filter(Boolean), () => null);
  return !changed || changed.some(packageFile);
}
export async function comparisonVersions(repo, recipe) {
  if (recipe?.commit && hash.test(recipe.commit)) {
    // The history read it with the commit (changes.mjs): no git call for it
    if (typeof recipe.parent === "string" && hash.test(recipe.parent)) return { before: { rev: recipe.parent }, after: { rev: recipe.commit } };
    const parent = await git(repo, "rev-parse", "--verify", `${recipe.commit}^1`).then(({ stdout }) => stdout.trim(), () => null);
    if (parent) return { before: { rev: parent }, after: { rev: recipe.commit } };
    // A shallow copy ends at a commit that has a parent all the same
    const cut = await git(repo, "cat-file", "commit", recipe.commit).then(({ stdout }) => /^parent /m.test(stdout.split("\n\n")[0]), () => true);
    return { before: cut ? { reason: "The commit before it isn’t in this copy of the repository." } : { reason: "There was no earlier commit.", first: true }, after: { rev: recipe.commit } };
  }
  if (recipe?.base && hash.test(recipe.base)) return {
    before: { rev: recipe.base, files: recipe.before }, after: { rev: recipe.base, files: recipe.files },
  };
  const reason = recipe?.cannot ? `${recipe.cannot}.` : NO_VERSIONS;
  return { before: { reason }, after: { reason } };
}

async function overlay(path, files, archive) {
  for (const [file, blob] of Object.entries(files ?? {})) {
    const target = resolve(path, file);
    if (!target.startsWith(path + sep) || file.split(/[\\/]/).includes(".git") || (blob !== null && !hash.test(blob))) {
      throw new Error("A saved file could not be restored.");
    }
    const folder = dirname(target);
    let ancestor = folder;
    while (true) {
      const physical = await realpath(ancestor).catch(() => null);
      if (physical) {
        if (physical !== ancestor) throw new Error("A saved file points outside its original folder.");
        break;
      }
      ancestor = dirname(ancestor);
    }
    await rm(target, { force: true });
    if (blob !== null) {
      const bytes = await readBlobBytes(archive, blob).catch(() => { throw new Error("A saved file is missing."); });
      if (blobHash(bytes) !== blob) throw new Error("A saved file could not be verified.");
      await mkdir(folder, { recursive: true });
      await writeFile(target, bytes);
    }
  }
}

const read = (file) => readFile(file).catch(() => null);
// The packages installed now, or, where this version had others, its own
// (change-packages.mjs) when they may be installed. held: what to release.
// mayNear: a version whose change left its packages alone (packagesChanged)
// runs on those installed here, or on a set installed for another version,
// where they are in every range it asks for (nearPackages, packages.near).
// Gives whether any came from its package.json and not from its lockfile to
// the letter, or are another's in its ranges (loose): the page says so of
// what it shows; and, by folder, where those another's came from (nearAt).
// own: { lift, settle }, the links to the app's own packages (placeAll), for
// a copy that is switched to another version
async function linkDependencies({ repo, copy, app, packages, held, signal, quiet, prepared, mayNear = false }) {
  let loose = false;
  const nearAt = new Map(), placed = [];
  // A workspace installed whole for this version: its apps' packages are in it too
  let whole = null;
  for (const folder of new Set(["", app ?? ""])) {
    let from = await nearestModules(join(repo, folder));
    const same = await samePackages(join(repo, folder), join(copy, folder));
    if (same && whole) from = await nearestModules(join(whole, folder));
    else if (!same && mayNear && await nearPackages(join(repo, folder), join(copy, folder))) { loose = true; nearAt.set(folder, join(repo, folder)); }
    else if (!same) {
      if (!packages) throw new Error(OTHER_PACKAGES);
      const kept = mayNear ? await packages.near?.(join(copy, folder), { signal, quiet }).catch(() => null) : null;
      const taken = kept ?? await packages.take(join(copy, folder), { signal, quiet });
      held.push(taken.release);
      from = taken.modules;
      if (!folder && taken.workspace) whole = taken.dir;
      if (taken.loose) loose = true;
      if (kept) nearAt.set(folder, kept.dir);
    }
    const modules = await realpath(from).catch(() => null);
    if (modules) placed.push([join(copy, folder, "node_modules"), modules, whole ?? repo]);
  }
  const own = await placeAll(placed, { repo, copy });
  for (const [target, modules] of placed) await prepared?.lay(dirname(target), modules);
  return { loose, nearAt, own };
}

// What a dev server prepares at its first start, kept for the next version in
// the same lane with the same packages, and for the next try at this one: the
// packages as Vite prepares them (node_modules/.vite), and what Next has
// compiled (.next/cache, and .next/dev/cache from Next 16). Each goes by the
// folder it runs in as well, so a lane keeps one path; and each looks for
// itself whether what it finds still holds
const BUILT = [["next-cache", ".next", "cache"], ["next-dev-cache", ".next", "dev", "cache"]];
function preparedIn(out, lane) {
  if (lane === null) return null;
  const laid = [];
  const named = async (folder, what) => {
    const locks = [];
    for (const [name] of LOCKFILES) locks.push(blobHash(await read(join(folder, name)) ?? ""));
    return join(out, "prepared", `${process.pid}-${lane}-${blobHash(JSON.stringify([what, locks])).slice(0, 24)}`);
  };
  const put = async (kept, at) => {
    // A folder is made only for one that was kept: an empty one would be the
    // version's own to its dev server
    if (await exists(kept)) await mkdir(dirname(at), { recursive: true }).catch(() => {});
    await rename(kept, at).catch(() => {});
    laid.push([at, kept]);
  };
  return {
    // modules: the packages a folder was given
    async lay(folder, modules) { await put(await named(folder, modules), join(folder, "node_modules", ".vite")); },
    // dir: where a Next dev server is about to run
    async layBuilt(dir) {
      const name = await named(dir, "next");
      for (const [suffix, ...path] of BUILT) await put(`${name}-${suffix}`, join(dir, ...path));
    },
    // The server has ended, however it did: before its worktree goes
    async keep() {
      await mkdir(join(out, "prepared"), { recursive: true, mode: 0o700 });
      for (const [at, kept] of laid) {
        await rm(kept, { recursive: true, force: true });
        await rename(at, kept).catch(() => {});
      }
    },
  };
}
export const clearPrepared = (out) => rm(join(out, "prepared"), { recursive: true, force: true }).catch(() => {});

// The app's environment files git doesn't track (.env, .env.local): linked,
// so no second copy of a key is written. One the version has is its own
// own: whether the person lets a version have them (src/allowed.mjs)
async function linkEnv(repo, copy, app, { databases = true, own = true } = {}) {
  for (const folder of own ? new Set(["", app ?? ""]) : []) {
    for (const entry of await readdir(join(repo, folder), { withFileTypes: true })) {
      if (!/^\.env(?:\..+)?$/.test(entry.name) || entry.isDirectory()) continue;
      await symlink(join(repo, folder, entry.name), join(copy, folder, entry.name), "file")
        .catch((error) => { if (error.code !== "EEXIST") throw new Error("The app's environment files could not be read."); });
    }
  }
  if (databases) await copyDatabases(repo, copy);
}

// What a version's dev server starts with of this process's environment
// (terminalEnv). own: whether it may have the app's .env files. Where it may
// not, nor may it have what they set: a garden inside Next's dev server has
// it all in its own environment, since Next reads the files into it
const SHELL = /^(?:PATH|HOME|USER|LOGNAME|SHELL|LANG|LC_\w+|TMPDIR|TEMP|TMP|TERM|PWD|USERPROFILE|APPDATA|LOCALAPPDATA|SystemRoot|ComSpec|PATHEXT)$/i;
export async function versionEnv(repo, app, own, env = process.env) {
  const started = terminalEnv(env);
  if (own) return started;
  for (const folder of new Set(["", app ?? ""])) for (const name of await readdir(join(repo, folder)).catch(() => [])) {
    if (!/^\.env(?:\..+)?$/.test(name)) continue;
    const text = await readFile(join(repo, folder, name), "utf8").catch(() => "");
    for (const [, key] of text.matchAll(/^\s*(?:export\s+)?([A-Za-z_][\w.-]*)\s*[=:]/gm)) if (!SHELL.test(key)) delete started[key];
  }
  return started;
}

// The settings that name the running app's own address (BETTER_AUTH_URL,
// NEXTAUTH_URL, NEXT_PUBLIC_APP_URL as http://localhost:3000), said again
// with the version's: on a port of its own, its pages would ask the app
// running now who is signed in, and be refused. Only that address, at this
// computer; a setting that names anything else stays. dirs: the folders whose
// .env files the version reads; appAt: the app's address now, or null; url: the
// version's. What its own terminal set comes first, as it does for the app.
// repo, copy: a SQLite file a setting names by its full path in the app
// (DATABASE_URL=file:/home/me/shop/dev.db) is said again as the version's own
// copy (copyDatabases): it would open the person's, and may write to it
const LOADED = [".env", ".env.development", ".env.local", ".env.development.local"];
export async function ownAddress(dirs, appAt, url, env = process.env, { repo = null, copy = null } = {}) {
  let port = null;
  try { const at = new URL(appAt); if (["localhost", "127.0.0.1", "[::1]"].includes(at.hostname)) port = at.port || "80"; } catch { /* not known */ }
  const homes = repo && copy ? [...new Set([await realpath(repo).catch(() => resolve(repo)), resolve(repo)])].sort((a, b) => b.length - a.length) : [];
  if (!port && !homes.length) return {};
  const set = {}, own = new URL(url).origin, names = new RegExp(`\\bhttps?://(?:localhost|127\\.0\\.0\\.1|\\[::1\\]):${port}(?!\\d)`, "g");
  for (const dir of dirs) for (const name of LOADED) {
    const text = await readFile(join(dir, name), "utf8").catch(() => "");
    for (const line of text.split(/\r?\n/)) {
      const [, key, value] = /^\s*(?:export\s+)?([A-Za-z_][\w.]*)\s*=\s*(.*?)\s*$/.exec(line) ?? [];
      if (!key) continue;
      const quoted = /^(["'`])(.*?)\1/.exec(value);
      set[key] = quoted ? quoted[2] : value.replace(/\s+#.*$/, "");
    }
  }
  const said = { ...set, ...env };
  const its = (value) => {
    const now = port ? value.replace(names, own) : value;
    return DATABASE.test(now.replace(/\?.*$/, "")) ? homes.reduce((text, home) => text.replaceAll(`${home}${sep}`, `${copy}${sep}`), now) : now;
  };
  return Object.fromEntries(Object.entries(said).filter(([, value]) => typeof value === "string" && its(value) !== value).map(([key, value]) => [key, its(value)]));
}

// The app's SQLite files git doesn't track (dev.db, data/app.sqlite): a
// version starts with no rows, or no tables, without them, so every page that
// reads one fails. Copied, never linked: a version may write to its own, and
// never to the person's. One the version has is its own. A few folders deep,
// what a build or a package made aside, and none so big that each version
// would wait for it
const DATABASE = /\.(?:db3?|sqlite3?)$/i, NO_DATABASES = /^(?:node_modules|\.git|\.next|\.nuxt|\.output|\.svelte-kit|\.turbo|\.vite|\.cache|\.claude|\.vibegarden|\.venv|venv|dist|build|out|coverage|public)$/;
const DATABASE_DEEP = 4, DATABASE_MAX = 200 * 1024 * 1024;
export async function copyDatabases(repo, copy) {
  const look = async (folder, deep) => {
    for (const entry of await readdir(join(repo, folder), { withFileTypes: true }).catch(() => [])) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) { if (deep < DATABASE_DEEP && !NO_DATABASES.test(entry.name)) await look(path, deep + 1); continue; }
      if (!entry.isFile() || !DATABASE.test(entry.name)) continue;
      const from = join(repo, path), to = join(copy, path);
      if (await stat(to).catch(() => null) || !await isSqlite(from)) continue;
      await mkdir(dirname(to), { recursive: true });
      // What was written and is not yet in the file itself is beside it
      for (const more of ["", "-wal"]) await copyFile(from + more, to + more, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE).catch(() => {});
    }
  };
  await look("", 0);
}
// The SQLite files in a copy that its version (rev) doesn't hold: what another
// version left there, with that one's rows and tables
async function leftDatabases(repo, copy, rev) {
  const found = [];
  const look = async (folder, deep) => {
    for (const entry of await readdir(join(copy, folder), { withFileTypes: true }).catch(() => [])) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) { if (deep < DATABASE_DEEP && !NO_DATABASES.test(entry.name)) await look(path, deep + 1); continue; }
      if (entry.isFile() && DATABASE.test(entry.name) && await isSqlite(join(copy, path))) found.push(path);
    }
  };
  await look("", 0);
  if (!found.length) return found;
  const { stdout } = await git(repo, "ls-tree", "-r", "-z", "--name-only", rev), held = new Set(stdout.split("\0"));
  return found.filter((path) => !held.has(path.split(sep).join("/")));
}
async function isSqlite(file) {
  const handle = await open(file, "r").catch(() => null);
  if (!handle) return false;
  try {
    if ((await handle.stat()).size > DATABASE_MAX) return false;
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(16), 0, 16, 0);
    return bytesRead === 16 && buffer.toString("latin1") === "SQLite format 3\0";
  } catch { return false; } finally { await handle.close(); }
}

// What a version that didn't open may have been missing: the packages
// installed now, whether its own may be installed instead, and the .env
// files, by name, size and time, never by content
// own: whether a version has those files. Without them it says so
export async function setupPrint(repo, app, packages = null, own = true) {
  const said = [packages ? "its own packages" : "the packages here", ...(own ? [] : ["no .env files"])];
  for (const folder of new Set(["", app ?? ""])) {
    for (const name of (await readdir(join(repo, folder)).catch(() => [])).sort()) {
      if (LOCKFILES.some(([file]) => file === name)) said.push([folder, name, blobHash(await read(join(repo, folder, name)) ?? "")]);
      else if (own && /^\.env(?:\..+)?$/.test(name)) said.push([folder, name, await stat(join(repo, folder, name)).then((s) => `${s.size}:${s.mtimeMs}`, () => "")]);
    }
  }
  return blobHash(JSON.stringify(said));
}

// The versions of a garden that ended before it could tidy: their folders
// are named for its process
export async function sweepCopies(repo, out) {
  let swept = false;
  for (const root of [join(out, "worktrees"), join(out, "behavior", "worktrees")]) {
    for (const name of await readdir(root).catch(() => [])) {
      const pid = /^(?:comparison|warm)-(\d+)-/.exec(name)?.[1];
      if (!/^(?:comparison|warm)-/.test(name) || (pid && alive(Number(pid)))) continue;
      await rm(join(root, name), { recursive: true, force: true }).catch(() => {});
      swept = true;
    }
  }
  for (const name of await readdir(join(out, "prepared")).catch(() => [])) {
    if (!alive(Number(name.split("-")[0]))) await rm(join(out, "prepared", name), { recursive: true, force: true }).catch(() => {});
  }
  // At every start: a garden that was stopped as it removed a version leaves
  // git listing a worktree whose folder is gone
  await inTurn(repo, () => git(repo, "worktree", "prune")).catch(() => {});
}

// The versions checked out now. A process that ends while `git worktree
// remove` is still going leaves the worktree behind, so what is left is
// removed as the process exits: there only synchronous code runs. No signal
// is listened for, which would take away Node's own exit on it
const live = new Set();
let onExit = false;
export function removeLiveWorktrees() {
  for (const tree of [...live]) {
    live.delete(tree);
    try { execFileSync("git", ["-C", tree.repo, "worktree", "remove", "--force", tree.copy], { stdio: "ignore", timeout: 10_000 }); } catch {}
    try { rmSync(tree.scratch, { recursive: true, force: true }); } catch {}
    // Where the removal didn't get to it, git forgets a folder that is gone
    try { execFileSync("git", ["-C", tree.repo, "worktree", "prune"], { stdio: "ignore", timeout: 10_000 }); } catch {}
  }
}
function keepLive(tree) {
  live.add(tree);
  if (!onExit) { onExit = true; process.on("exit", removeLiveWorktrees); }
  return tree;
}

// pnpm checks a folder's packages before it runs a script there and puts
// them in again where they look moved: in a copy, under a home of its own,
// they always do, and it would fetch them all. Both spellings: pnpm 11 and
// later read only their own
const AS_PLACED = { npm_config_verify_deps_before_run: "false", pnpm_config_verify_deps_before_run: "false" };
const asPlaced = (manager) => (manager === "pnpm" ? AS_PLACED : {});
// The manager on PATH stopped before it began the dev script (corepack's shim
// can't start pnpm 12): what runs the version the package.json pins, as its
// packages are installed (starting in change-packages.mjs). null where it
// starts after all, the app's own script having failed in the same words, or
// where nothing is pinned
async function pinnedStart(dir, manager, stopped, said) {
  if (!wontStart({ code: stopped.code, tail: said })) return null;
  const pin = await pinnedManager(dir).catch(() => null);
  if (pin?.manager !== manager) return null;
  return wontStart(await runQuietly(manager, ["--version"], { cwd: dir, timeoutMs: STARTS_WITHIN_MS })) ? throughNpx(pin) : null;
}
// Astro's own command takes no strict port, and started from a coding agent's
// shell it goes on in the background and leaves: not with its lock file left out
function devArgs(manager, framework, host, port, more) {
  const flags = framework === "next" ? ["--hostname", host, "--port", String(port), ...more] : [...more, "--host", host, "--port", String(port), ...(framework === "vite" ? ["--strictPort"] : framework === "astro" ? ["--ignore-lock"] : [])];
  return ["run", "dev", ...(manager === "npm" ? ["--"] : []), ...flags];
}

// A version's files alone, nothing started and none of the app's packages
// borrowed: what a logic example runs against (logic-history.mjs)
// lane: which of the index's, each with a folder of its own name
// row: where it says what it is doing (src/work-log.mjs)
export async function withChangeTree({ repo, app, out, version, signal, lane = null, treeRoot = join(out, "worktrees"), row = NO_ROW }, run) {
  row.phase("checking out its files");
  await mkdir(treeRoot, { recursive: true });
  const name = join(await realpath(treeRoot), `comparison-${process.pid}-`);
  let scratch;
  if (lane === null) scratch = await mkdtemp(name);
  else {
    scratch = `${name}lane${lane}`;
    await rm(scratch, { recursive: true, force: true });
    await mkdir(scratch);
  }
  const copy = join(scratch, "app"), tree = keepLive({ repo, copy, scratch });
  try {
    signal.throwIfAborted();
    await addWorktree(repo, copy, version.rev)
      .catch(() => { throw new Error(NO_FILES); });
    signal.throwIfAborted();
    if (Object.keys(version.files ?? {}).length) row.phase("putting back uncommitted files");
    await overlay(copy, version.files, join(out, "changes"));
    const dir = join(copy, app ?? "");
    if (await realpath(dir).catch(() => null) !== dir) throw new Error(NO_APP_FOLDER);
    return await run(dir, copy);
  } finally {
    row.phase("removing its files");
    await inTurn(repo, () => git(repo, "worktree", "remove", "--force", copy)).catch(() => {});
    await rm(scratch, { recursive: true, force: true });
    live.delete(tree);
  }
}

// A garden in a Next app runs inside its dev server, which keeps its own
// choices in the environment (TURBOPACK=auto, and stops a version started
// with --webpack): a version starts as from a terminal, without them
const NEXT_OWN = /^(?:TURBOPACK|IS_TURBOPACK_TEST|NEXT_RUNTIME|NEXT_PRIVATE_\w+|__NEXT_\w+)$/;
export const terminalEnv = (env) => Object.fromEntries(Object.entries(env).filter(([name]) => !NEXT_OWN.test(name)));

// Whether something takes a connection there
const accepts = (host, port) => new Promise((done) => {
  const socket = connect({ host, port });
  const end = (open) => { socket.destroy(); done(open); };
  socket.setTimeout(1000, () => end(false)).once("connect", () => end(true)).once("error", () => end(false));
});

// A dev server that takes connections before the server that makes the app's
// pages is up (Nitro) says 503 until it is. since: when it took the first.
// One that goes on saying so means it, and its pages say what they are
const UP_MS = 15_000;
const stillStarting = (response, since) => response.status === 503 && Date.now() - since < UP_MS;
// An app Vite runs in Cloudflare's own runtime (TanStack Start on its plugin)
// is loaded again there each time Vite finds another package to bundle. A
// request under way as it is leaves work nobody ends, and every page after
// answers 500 for as long as the server runs. What Vite bundled is kept beside
// the copy's packages, so the server is started again, so many times at most,
// and finds fewer each time. Only such an app is asked a second time: its first
// answer may come before the reload that breaks it
const HUNG = /Workers runtime canceled this request because it detected that your Worker's code had hung/i, HUNG_STARTS = 3;
const inWorkers = (pkg) => !!({ ...pkg?.dependencies, ...pkg?.devDependencies })["@cloudflare/vite-plugin"];
async function hung(response, ask) {
  const says = async (one) => {
    if (one?.status >= 500) return HUNG.test(await one.text().catch(() => ""));
    await one?.body?.cancel().catch(() => {});
    return false;
  };
  return await says(response) || await says(await ask());
}

// Astro takes connections before it has read the app's content files, and a page
// asked for until then is made with none of them ("0 articles"). It says when
// it has, since version 4: one before that isn't waited for, and one that
// doesn't say is waited for this long
const CONTENT_READ = /watching for file changes/i, CONTENT_MS = 60_000;
const CONTENT_CONFIG = ["content.config", join("content", "config")].flatMap((name) => ["ts", "mts", "js", "mjs"].map((end) => join("src", `${name}.${end}`)));
const saysRead = async (dir) => readFile(join(dir, "node_modules", "astro", "package.json"), "utf8").then((text) => !(Number.parseInt(JSON.parse(text).version, 10) < 4)).catch(() => true);
const hasContent = async (dir) => (await Promise.all(CONTENT_CONFIG.map((path) => stat(join(dir, path)).then(() => true, () => false)))).some(Boolean);

// What a dev server said as it went wrong: the first line that names an
// error (or its code, EADDRINUSE; "Environments: .env" is no error), the package manager's own report of it last. Without the colours, the
// version's folder, or more than a line of it
const ERROR_LINE = /\b(?:error|cannot|can(?:'|’)t|couldn(?:'|’)t|failed|failure|missing|not found|no such|unexpected|invalid|denied)\b/i, ERROR_CODE = /\bE[A-Z]{4,}\b/;
export function firstError(said, folders = []) {
  const lines = said.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").split(/\r?\n/).map((line) => folders.reduce((text, folder) => text.replaceAll(folder, ""), line).replace(/\s+/g, " ").trim()).filter((line) => ERROR_LINE.test(line) || ERROR_CODE.test(line));
  const line = lines.find((one) => !/^(?:npm|pnpm|yarn|bun)\b|ELIFECYCLE|^error Command failed|^\[?ERR_PNPM/i.test(one)) ?? lines[0];
  if (!line) return null;
  const words = line.replace(/^[^\p{L}\p{N}[(]+/u, "").replaceAll("“", "\"").replaceAll("”", "\"");
  return words.length > 160 ? `${words.slice(0, 159).trimEnd()}…` : words;
}
// What is read of it: its first words hold the error it stopped on
const HEARD = 64_000;

// quiet: in the background, behind everything else the machine is doing.
// furnish: for a demo login an app's own server has to take, what the version
// is run with in place of the app's settings (change-demo.mjs).
// first: the page its server is asked for before anything is opened in it, so
// the wait for a first build is here and not a page's. openMs: how long its
// port may take to accept a connection; firstMs: how long that first page may
// then take, where the signal doesn't end it sooner (a comparison's deadline).
// appAt: the running app's address, which its settings may name (ownAddress).
// run(url, dir, framework, furnished, { loose }): loose, its packages were
// installed from its package.json, its lockfile being out of step with it
export async function withChangeCopy({ repo, app, out, version, signal, quiet = false, packages = null, lane = null, furnish = null, row = NO_ROW, first = "/", appAt = null, ownEnv = true, openMs = 45000, firstMs = 120000 }, run) {
  const held = [], prepared = preparedIn(out, lane);
  try {
    return await withChangeTree({ repo, app, out, version, signal, lane, row }, async (dir, copy) => {
      let server, furnished = null;
      try {
        const pkg = await readFile(join(dir, "package.json"), "utf8").then(JSON.parse, () => null);
        const framework = devOf(pkg);
        if (!framework) throw new Error(NO_DEV);
        row.phase(packages ? "its packages" : "linking the packages");
        const { loose } = await linkDependencies({ repo, copy, app, packages, held, signal, quiet, prepared, mayNear: !!version.near });
        if (framework === "next") await prepared?.layBuilt(dir);
        // A demo login's copy is run without any of the app's databases
        await linkEnv(repo, copy, app, { databases: !furnish, own: ownEnv });
        const started = await versionEnv(repo, app, ownEnv);
        const manager = await packageManager(dir), more = [...await linkedArgs(dir, framework), ...(framework === "vite" ? await configArgs(dir, dirname(copy), pkg.scripts.dev) : [])];
        // Next asks itself at localhost for what a middleware lets through, and
        // at another name sends a page in the language the address leaves out
        // (next-intl's "as-needed") back to itself without end
        const host = framework === "next" ? "localhost" : "127.0.0.1", port = await freePort(), url = new URL(`http://${host}:${port}/`);
        furnished = await furnish?.({ dir, copy, home: dirname(copy), url: url.origin, framework }) ?? null;
        const own = furnished ? {} : await ownAddress(new Set([copy, dir]), appAt, url, started, { repo, copy });
        const asked = new URL(typeof first === "string" && first.startsWith("/") && !first.startsWith("//") ? first : "/", url);
        const reads = framework === "astro" && await saysRead(dir) && await hasContent(dir);
        // Its predev may need what only its maker's machine has (a server key) and
        // stop the dev server before it starts: then once more without it
        const tries = pkg.scripts.predev ? [false, true] : [false];
        starting: for (let i = 0, through = null, again = 0; i < tries.length; i++) {
          const bare = tries[i], [command, ...before] = through ?? [manager];
          row.phase(bare ? "its dev server, without its predev" : "starting its dev server", "app");
          server = keptProcess(command, [...before, ...devArgs(manager, framework, host, port, more)], {
            cwd: dir, quiet, heard: true,
            env: { ...(furnished?.env ?? { ...started, ...own }), BROWSER: "none", PORT: String(port), VIBEGARDEN_HISTORICAL: "1", ...asPlaced(manager), ...(bare ? { npm_config_ignore_scripts: "true", npm_config_enable_pre_post_scripts: "false" } : {}) },
          });
          let said = "";
          const closed = [server.child.stdout, server.child.stderr].map((stream) => new Promise((done) => {
            // Read to its end, or the server would wait to be heard
            stream.setEncoding("utf8").on("data", (text) => { if (said.length < HEARD) said += text; }).once("close", done).once("error", done);
          }));
          // Started is its port taking a connection. What it is asked first it
          // builds first, and on a busy machine that is most of the wait: it
          // gets all the time there is, in one request that is never dropped
          let stopped = null, listening = false, until = Date.now() + openMs;
          while (!stopped && Date.now() < until) {
            stopped = await Promise.race([server.exited, delay(150, null, { signal })]);
            if (stopped) break;
            if (!listening) {
              if (!await accepts(host, port)) continue;
              listening = true;
              if (reads) {
                row.phase("its content files", "app");
                const by = Date.now() + Math.min(CONTENT_MS, firstMs);
                while (!CONTENT_READ.test(said) && Date.now() < by && !(stopped = await Promise.race([server.exited, delay(150, null, { signal })])));
                if (stopped) break;
              }
              until = Date.now() + firstMs;
              row.phase("its first page", "app");
            }
            const ask = () => Promise.race([
              fetch(asked, { redirect: "manual", signal: AbortSignal.any([signal, AbortSignal.timeout(Math.max(1, until - Date.now()))]) }).catch(() => null),
              server.exited.then(() => null),
            ]);
            const response = await ask();
            signal.throwIfAborted();
            if (response) {
              if (again < HUNG_STARTS && inWorkers(pkg) && await hung(response, ask)) {
                signal.throwIfAborted();
                again++; i--;
                server.end();
                await Promise.race([server.exited, delay(5000, undefined, { ref: false })]);
                continue starting;
              }
              await response.body?.cancel().catch(() => {});
              if (stillStarting(response, until - firstMs)) continue;
              return await run(url, dir, framework, furnished, { loose });
            }
          }
          if (!stopped) throw Object.assign(new Error(listening ? NEVER_BUILT : NEVER_STARTED), { why: { retry: true } });
          await Promise.race([Promise.all(closed), delay(500, undefined, { ref: false })]);
          if (!through && (through = await pinnedStart(dir, manager, stopped, said))) { signal.throwIfAborted(); i--; continue; }
          if (bare || !pkg.scripts.predev) {
            const line = firstError(said, [`${dir}/`, `${copy}/`, dir, copy]);
            throw Object.assign(new Error(line ? `${STOPPED} It said: “${line}”` : STOPPED), { why: { retry: true } });
          }
        }
        throw new Error(STOPPED);
      } finally {
        if (server) {
          row.phase("stopping its dev server");
          server.end();
          await Promise.race([server.exited, delay(2000, undefined, { ref: false })]);
          await prepared?.keep().catch(() => {});
        }
        furnished?.close();
      }
    });
  } finally { for (const release of held) await release(); }
}

// ---- Warm copies: versions shown in a dev server that keeps running ----
// A copy of the app with its packages linked and its dev server started once,
// switched from one version to the next in place: git puts the version's
// files there, the dev server's own watcher sees them, and only what changed
// is built again. No checkout, link or start for each version, so a before
// and after takes the time its pages take. A Vite app or a Next one, each told
// in its own way when its server has seen the files; a copy keeps the
// packages it started with, so it takes the versions those packages fit, and
// another is started for others. Anything it can't show is NOT_WARM, and the
// caller starts the version as before (withChangeCopy).
// docs/specs/2026-12-19-warm-copies-design.md
export const NOT_WARM = Symbol("not warm");
// What a dev server reads as it starts, not as it runs: changed, the server
// is started again
const STARTS_WITH = /(?:^|\/)(?:vite\.config\.[cm]?[jt]s|tsconfig[^/]*\.json|postcss\.config\.[cm]?[jt]s|tailwind\.config\.[cm]?[jt]s|\.env(?:\.[^/]*)?|package\.json|index\.html)$/;
// What of a package.json a running dev server doesn't read, its packages
// being those the copy has: its packages are judged apart (suits), and the
// rest only says who made it. A change of these alone, the dev and predev
// scripts the same, doesn't start it again
const UNREAD = new Set(["dependencies", "devDependencies", "peerDependencies", "optionalDependencies", "version", "packageManager", "engines", "name", "description", "license", "author", "repository", "keywords", "homepage", "bugs", "private", "scripts"]);
function readByServer(pkg) {
  const kept = Object.entries(pkg ?? {}).filter(([key]) => !UNREAD.has(key)).sort(([a], [b]) => (a < b ? -1 : 1));
  return JSON.stringify([kept, pkg?.scripts?.dev ?? null, pkg?.scripts?.predev ?? null]);
}
// A source file the dev server serves at its own path, so it can be asked
// whether it has seen the new one yet
const SERVED = /\.(?:[cm]?[jt]sx?|vue|svelte|css|scss|sass|less)$/;
// And one served as a module only where it is asked for as an import: asked
// for plainly, it is read from the disk, whatever the pages are given
const IMPORTED = /\.(?:json|mdx?)$/;
// How long a running dev server has to see the files of the version it was
// switched to, and how long once it has been too slow at it. Past it the
// server is started again: no page is opened while it may serve the version
// before
const SEEN_MS = 8000, SEEN_AGAIN_MS = 1000;
const WARM_IDLE_MS = 5 * 60_000;
// One dev server of Next holds two gigabytes, where Vite's holds a tenth of
// it: only one runs, it goes sooner, and a version waits this long for the
// one before it to be done in it
const NEXT_LANES = 1, NEXT_IDLE_MS = 2 * 60_000, NEXT_WAIT_MS = 10_000;
// What Next reads as it starts beside those above
const NEXT_STARTS_WITH = /(?:^|\/)(?:next\.config\.[cm]?[jt]s|(?:middleware|proxy|instrumentation(?:-client)?)\.[cm]?[jt]sx?|mdx-components\.[jt]sx?)$/;
// A file Next makes a route of by its being there: one that came or went is no
// new text for a file it has, and it is started again
const NEXT_ROUTE = /(?:^|\/)(?:pages\/.+\.[cm]?[jt]sx?|app\/(?:.*\/)?(?:(?:page|layout|template|route|default|loading|error|not-found|global-error|forbidden|unauthorized)\.[cm]?[jt]sx?|(?:icon|apple-icon|opengraph-image|twitter-image|favicon|sitemap|robots|manifest)\d*\.\w+))$/;
// Next serves no source file at its own path, so it is asked by two files of
// the garden's own in the copy: a page, for what it builds for a browser, and
// a route, for what it runs itself. Each holds a mark, written anew after a
// version's files: Next serves the new one once it has built what changed
const SEEN_NAME = "vibegarden-seen", SEEN_FILE = `${SEEN_NAME}.js`;
const SEEN_AT = [`/_next/static/chunks/pages/${SEEN_FILE}`, `/api/${SEEN_NAME}`];
// Its watcher gathers changes this close together into one build, and the
// mark must not come in the build before the files
const SETTLES_MS = 80;
// "vite" ("vite dev", "vite serve"), or that with flags of its own and nothing after them
const VITE_ALONE = /^\s*vite(?:\s+(?:dev|serve))?((?:\s+--?[\w-]+(?:=[\w.-]+)?)*)\s*$/;
// The files a version's packages are installed from (BESIDE in change-packages)
const PACKAGE_FILES = new Set(["package.json", ...LOCKFILES.map(([name]) => name), ".npmrc", ".yarnrc", ".yarnrc.yml", ".yarn", "bunfig.toml", "pnpm-workspace.yaml", "patches"]);
// What a module the dev server serves imports, as it serves it: Vite writes
// every import as an address of its own
const IMPORTS = /(?:\bimport\s*(?:[\w*{}\s,$]+?\s*from\s*)?|\bimport\s*\(\s*|\bexport\s*[\w*{}\s,$]*?\s*from\s*)["'`]([^"'`\s]+)["'`]/g;
const MODULE_SCRIPT = /<script\b[^>]*\btype=["']module["'][^>]*\bsrc=["']([^"']+)["']/g;

// Every module the app's start reaches, its pages loaded later as well, asked
// of a dev server once, a few at a time: Vite builds each the first time it
// is asked, so a page opened after finds it built. At most `most` modules or
// `ms`; true once all were asked
export async function buildAhead(base, signal, { most = 3000, ms = 30_000, at = 8 } = {}) {
  const until = AbortSignal.any([signal, AbortSignal.timeout(ms)]), seen = new Set(), queue = [];
  // Thousands of requests in a large app: each has a signal of its own, ended
  // with the rest, since Node takes so many listeners on one for a leak
  const under = new Set(), end = () => { for (const one of under) one.abort(); };
  until.addEventListener("abort", end, { once: true });
  const add = (spec, from) => {
    let url;
    try { url = new URL(spec, from); } catch { return; }
    if (url.origin !== base.origin || seen.size >= most || seen.has(url.pathname + url.search)) return;
    seen.add(url.pathname + url.search);
    queue.push(url);
  };
  const text = async (url) => {
    const own = new AbortController();
    under.add(own);
    if (until.aborted) own.abort();
    try {
      const response = await fetch(url, { signal: own.signal, redirect: "manual" }).catch(() => null);
      if (!response?.ok) { await response?.body?.cancel().catch(() => {}); return ""; }
      return await response.text().catch(() => "");
    } finally { under.delete(own); }
  };
  const html = await text(base);
  for (const [, src] of html.matchAll(MODULE_SCRIPT)) add(src, base);
  for (const [, spec] of html.matchAll(IMPORTS)) add(spec, base);
  let going = 0;
  await new Promise((done) => {
    const next = () => {
      if (until.aborted || (!queue.length && !going)) { done(); return; }
      while (going < at && queue.length && !until.aborted) {
        const url = queue.shift();
        going++;
        text(url).then((code) => { for (const [, spec] of code.matchAll(IMPORTS)) add(spec, url); }).finally(() => { going--; next(); });
      }
    };
    next();
  });
  until.removeEventListener("abort", end);
  return !until.aborted;
}
export function createWarmCopies({ repo, app = null, out, taken = () => false, packages = null, appAt = async () => null, lanes = 2, idleMs = WARM_IDLE_MS, quiet = false, ownEnv = () => true, openMs = 45000, firstMs = 120000, seenMs = SEEN_MS, askMs = 30_000 }) {
  const all = [];
  // unasked: a Next app that doesn't answer the garden's two files (a base
  // path, a middleware that sends them away) has no warm copy
  let closed = false, made = 0, unasked = false;
  const folders = [...new Set(["", app ?? ""])];
  // A file as a commit has it, null where it has none: asked of the one git
  // process that reads the repository's versions, which keeps its answers,
  // and of a process of its own where that one doesn't answer
  const blobs = blobsOf(repo);
  const ownShow = (rev, path) => git(repo, "show", `${rev}:${path}`).then(({ stdout }) => Buffer.from(stdout), () => null);
  const shown = (rev, path) => (hash.test(rev ?? "") ? blobs.bytes(`${rev}:${path.split(sep).join("/")}`).catch(() => ownShow(rev, path)) : ownShow(rev, path));
  const at = (rev) => (folder) => (name) => shown(rev, join(folder, name));
  // What serves a version in a warm copy: "vite", "next", or null for one that
  // can't be shown in one
  async function servedBy(version) {
    if (closed || !version?.rev || process.env.VIBEGARDEN_WARM === "0") return null;
    const pkg = await shown(version.rev, join(app ?? "", "package.json")).then((bytes) => JSON.parse(String(bytes)), () => null);
    const framework = devOf(pkg);
    return framework === "vite" || (framework === "next" && !unasked) ? framework : null;
  }
  const fits = async (version) => !!await servedBy(version);
  // Whether a copy's packages are the version's own; or, in one running on
  // another's (nearAt: those installed here, or a set installed for another
  // version), whether they are near enough for it too
  async function suits(lane, version) {
    if (!lane.copy) return false;
    for (const folder of folders) {
      const then = at(version.rev)(folder);
      const under = lane.nearAt?.get(folder);
      if (under ? !(under === join(repo, folder) && await samePackages(under, then)) && !(version.near && await nearPackages(under, then)) : !await samePackages(join(lane.copy, folder), then)) return false;
    }
    return true;
  }
  const same = (lane, version) => lane.rev === version.rev && JSON.stringify(lane.files) === JSON.stringify(version.files ?? {});
  // The copy to use: one at this version, else a free one with its packages,
  // else a new one, else the free one used longest ago, ended for a new one,
  // else the next freed
  // long: held for as long as many pictures take, so nobody waits for it
  async function take(version, framework, signal, long) {
    const most = framework === "next" ? Math.min(lanes, NEXT_LANES) : lanes, until = Date.now() + NEXT_WAIT_MS;
    for (;;) {
      if (closed) throw NOT_WARM;
      const free = all.filter((lane) => !lane.busy && !lane.broken && lane.framework === framework);
      let lane = free.find((one) => same(one, version));
      if (!lane) for (const one of free) if (await suits(one, version)) { lane = one; break; }
      if (lane && !lane.busy) { lane.busy = true; lane.long = long; clearTimeout(lane.idle); return lane; }
      if (closed) throw NOT_WARM;
      // Free as it is now, after the looks above
      const idle = all.filter((one) => !one.busy && !one.broken).sort((a, b) => a.used - b.used);
      if (all.length >= most && idle.length) {
        idle[0].busy = true;
        await drop(idle[0]);
      }
      if (all.length < most) {
        const fresh = { id: made++, framework, busy: true, long, broken: false, used: Date.now(), rev: null, files: {}, server: null, copy: null, scratch: null, url: null, dir: null, idle: null, held: [], loose: false, nearAt: null, seenMs };
        all.push(fresh);
        return fresh;
      }
      // Every copy busy: the version starts in a folder of its own, as it
      // would have without them, and never waits for one. Only for Next's, a
      // little: what it would build anew takes longer than the pages before it
      if (framework !== "next" || Date.now() > until || all.some((one) => one.long)) throw NOT_WARM;
      await delay(60, null, { signal });
    }
  }
  const give = (lane) => {
    lane.busy = false;
    lane.used = Date.now();
    if (lane.broken || closed) { drop(lane); return; }
    lane.idle = setTimeout(() => { if (!lane.busy) drop(lane); }, lane.framework === "next" ? Math.min(idleMs, NEXT_IDLE_MS) : idleMs);
    lane.idle.unref?.();
  };
  async function drop(lane) {
    const index = all.indexOf(lane);
    if (index >= 0) all.splice(index, 1);
    clearTimeout(lane.idle);
    if (lane.server) {
      lane.server.end();
      await Promise.race([lane.server.exited, delay(2000, undefined, { ref: false })]);
      lane.server = null;
    }
    if (lane.copy) {
      await inTurn(repo, () => git(repo, "worktree", "remove", "--force", lane.copy)).catch(() => {});
      await rm(lane.scratch, { recursive: true, force: true }).catch(() => {});
      live.delete(lane.tree);
      lane.copy = null;
    }
    for (const release of lane.held.splice(0)) await release().catch(() => {});
  }
  // Its dev server, started and answering its first page
  // through: what runs the version's own package manager, where the one on
  // PATH won't start (pinnedStart); again: how often it was started for a
  // runtime that hung
  async function start(lane, signal, row, first, through = null, again = 0) {
    const next = lane.framework === "next", manager = await packageManager(lane.dir), more = await linkedArgs(lane.dir, lane.framework);
    // As a version's own copy is served (withChangeCopy)
    const port = await freePort(), host = next ? "localhost" : "127.0.0.1";
    if (next) await mark(lane);
    lane.asked = null;
    // switched: it has shown another version since it started; doubted: what it
    // says of this one may be left from that, so it is started again first
    lane.switched = lane.doubted = false;
    lane.url = new URL(`http://${host}:${port}/`);
    row.phase("starting its dev server", "app");
    // A dev script that is Vite alone runs it from its packages, as its
    // package manager would, without the manager's own start (or its
    // download of itself)
    const pkg = JSON.parse(await readFile(join(lane.dir, "package.json"), "utf8"));
    const own = next ? null : VITE_ALONE.exec(pkg.scripts?.dev ?? "");
    const bin = own && !pkg.scripts?.predev ? await realpath(join(lane.dir, "node_modules", "vite", "bin", "vite.js")).catch(() => null) : null;
    const config = next ? [] : await configArgs(lane.dir, lane.scratch, pkg.scripts?.dev);
    const [command, ...args] = bin
      ? [nodeBinary(), bin, ...own[1].split(/\s+/).filter(Boolean), ...config, "--host", "127.0.0.1", "--port", String(port), "--strictPort"]
      : [...(through ?? [manager]), ...devArgs(manager, lane.framework, host, port, [...more, ...config])];
    const started = await versionEnv(repo, app, ownEnv());
    lane.server = keptProcess(command, args, {
      cwd: lane.dir, quiet, heard: true, env: { ...started, ...await ownAddress(new Set([lane.copy, lane.dir]), await appAt(), lane.url.href, started, { repo, copy: lane.copy }), BROWSER: "none", PORT: String(port), VIBEGARDEN_HISTORICAL: "1", ...asPlaced(manager) },
    });
    // Read to its end, or the server would wait to be heard; its first error
    // is told in the Dev panel where it stops
    let said = "";
    const closed = [lane.server.child.stdout, lane.server.child.stderr].map((stream) => new Promise((done) => {
      stream.setEncoding("utf8").on("data", (text) => { if (said.length < HEARD) said += text; }).once("close", done).once("error", done);
    }));
    const stopped = () => { row.note(`a warm copy stopped: ${firstError(said, [`${lane.dir}/`, `${lane.copy}/`]) ?? "no error said"}`); return NOT_WARM; };
    const asked = new URL(typeof first === "string" && first.startsWith("/") && !first.startsWith("//") ? first : "/", lane.url);
    let listening = false, until = Date.now() + openMs;
    while (Date.now() < until) {
      const ended = await Promise.race([lane.server.exited, delay(100, null, { signal })]);
      if (ended) {
        await Promise.race([Promise.all(closed), delay(500, undefined, { ref: false })]);
        const pinned = bin || through ? null : await pinnedStart(lane.dir, manager, ended, said);
        signal.throwIfAborted();
        if (pinned) return start(lane, signal, row, first, pinned, again);
        throw stopped();
      }
      if (!listening) {
        if (!await accepts(host, port)) continue;
        listening = true;
        until = Date.now() + firstMs;
        row.phase("its first page", "app");
      }
      const ask = () => fetch(asked, { redirect: "manual", signal: AbortSignal.any([signal, AbortSignal.timeout(Math.max(1, until - Date.now()))]) }).catch(() => null);
      const response = await ask();
      signal.throwIfAborted();
      if (!response) continue;
      if (again < HUNG_STARTS && inWorkers(pkg) && await hung(response, ask)) {
        signal.throwIfAborted();
        lane.server.end();
        await Promise.race([lane.server.exited, delay(5000, undefined, { ref: false })]);
        return start(lane, signal, row, first, through, again + 1);
      }
      await response.body?.cancel().catch(() => {});
      if (!stillStarting(response, until - firstMs)) {
        // Built while the first pages are opened, so the next version finds them so
        if (next) { lane.asked = seenAt(lane, askMs, { once: true }); lane.asked.catch(() => {}); }
        return;
      }
    }
    throw NOT_WARM;
  }
  // The garden's two files in a copy of a Next app, with a mark of their own
  async function mark(lane) {
    const under = await exists(join(lane.dir, "src", "app")) || await exists(join(lane.dir, "src", "pages")) ? join(lane.dir, "src") : lane.dir;
    lane.mark = `vgseen${randomUUID().replaceAll("-", "")}`;
    await mkdir(join(under, "pages", "api"), { recursive: true });
    await Promise.all([
      writeFile(join(under, "pages", SEEN_FILE), `export default function Seen() { return "${lane.mark}"; }\n`),
      writeFile(join(under, "pages", "api", SEEN_FILE), `export default function handler(request, response) { response.status(200).send("${lane.mark}"); }\n`),
    ]);
  }
  // Whether a Next server serves the mark last written, in both, within ms.
  // once: written before it started, so its first answer says it. An app whose
  // addresses end in a slash sends the route's there first, and nowhere else is followed
  async function seenAt(lane, ms, { signal = null, once = false } = {}) {
    const until = Date.now() + ms, now = lane.mark, { url } = lane;
    const text = async (path, again = true) => {
      const response = await fetch(new URL(path, url), { redirect: "manual", signal: AbortSignal.timeout(Math.max(1, until - Date.now())) });
      const said = await response.text(), to = response.headers.get("location");
      return again && to && new URL(to, url).href === new URL(`${path}/`, url).href ? text(`${path}/`, false) : said;
    };
    let left = SEEN_AT;
    while (left.length && Date.now() < until) {
      signal?.throwIfAborted();
      const got = await Promise.all(left.map((path) => text(path).catch(() => "")));
      left = left.filter((_, i) => !got[i].includes(now));
      if (once) break;
      if (left.length) await delay(40, null, signal ? { signal } : {});
    }
    return !left.length;
  }
  async function raise(lane, version, signal, row, first) {
    row.phase("a warm copy: checking out its files");
    const root = join(out, "worktrees");
    await mkdir(root, { recursive: true });
    lane.scratch = join(await realpath(root), `warm-${process.pid}-${lane.id}`);
    await rm(lane.scratch, { recursive: true, force: true });
    await mkdir(lane.scratch);
    lane.copy = join(lane.scratch, "app");
    lane.tree = keepLive({ repo, copy: lane.copy, scratch: lane.scratch });
    await addWorktree(repo, lane.copy, version.rev);
    await overlay(lane.copy, version.files, join(out, "changes"));
    lane.dir = join(lane.copy, app ?? "");
    if (await realpath(lane.dir).catch(() => null) !== lane.dir) throw NOT_WARM;
    row.phase(packages ? "its packages" : "linking the packages");
    ({ loose: lane.loose, nearAt: lane.nearAt, own: lane.own } = await linkDependencies({ repo, copy: lane.copy, app, packages, held: lane.held, signal, quiet, prepared: null, mayNear: !!version.near }));
    await linkEnv(repo, lane.copy, app, { own: ownEnv() });
    [lane.rev, lane.files] = [version.rev, version.files ?? {}];
    await start(lane, signal, row, first);
  }
  // Whether a switch from one version to another starts the dev server
  // again: a file it reads as it starts has changed. A package.json of the
  // app's own folders, not laid over the version, counts only where what the
  // server reads of it differs (readByServer); the copy's packages suit both
  const own = new Set(folders.map((folder) => join(folder, "package.json").split(sep).join("/")));
  async function restarts(lane, changed, from, to, laid) {
    if (lane.framework === "next") {
      if (changed.some((path) => NEXT_STARTS_WITH.test(path))) return true;
      const routes = changed.filter((path) => NEXT_ROUTE.test(path));
      // Laid over a version, whether it was there before isn't asked
      if (routes.some((path) => Object.hasOwn(laid, path))) return true;
      if (routes.length && (await git(repo, "diff", "--name-only", "--no-renames", "--diff-filter=AD", from, to, "--", ...routes)).stdout) return true;
    }
    for (const path of changed) {
      if (!STARTS_WITH.test(path)) continue;
      if (!own.has(path) || Object.hasOwn(laid, path)) return true;
      const [a, b] = await Promise.all([from, to].map((rev) => shown(rev, path).then((bytes) => (bytes ? JSON.parse(String(bytes)) : null), () => null)));
      if (!a || !b || readByServer(a) !== readByServer(b)) return true;
    }
    return false;
  }
  // What the dev server serves for each of these source files now, by path.
  // Asked under a query of its own, so it is never the page's own request;
  // a file that changes is built again under every query it was asked with.
  // null for one it can't build, undefined where it never answered
  const served = (lane, paths) => Promise.all(paths.map((path) => fetch(new URL(`${path}?${IMPORTED.test(path) ? "import&" : ""}vibegarden-seen`, lane.url), { signal: AbortSignal.timeout(5000) })
    .then(async (r) => (r.ok ? await r.text() : null)).catch(() => undefined)));
  // A copy written out, switched to another version: the files that differ
  // written anew from it, those it doesn't have removed
  async function rewrite(copy, rev, changed) {
    const has = new Set();
    for (let i = 0; i < changed.length; i += 200) {
      const { stdout } = await git(repo, "ls-tree", "-r", "-z", "--name-only", rev, "--", ...changed.slice(i, i + 200));
      for (const path of stdout.split("\0")) if (path) has.add(path);
    }
    for (const path of changed) if (!has.has(path)) await rm(join(copy, ...path.split("/")), { force: true });
    const present = [...has];
    for (let i = 0; i < present.length; i += 200) await exportTree(repo, copy, rev, present.slice(i, i + 200));
  }
  async function switchTo(lane, version, signal, row, first) {
    const files = version.files ?? {};
    let theirs = [];
    const again = async () => {
      row.phase("starting its dev server again", "app");
      lane.server.end();
      await Promise.race([lane.server.exited, delay(2000, undefined, { ref: false })]);
      lane.server = null;
      // Its rows and tables were another version's, which may refuse this one
      for (const path of theirs) for (const more of ["", "-wal", "-shm", "-journal"]) await rm(join(lane.copy, path + more), { force: true });
      await linkEnv(repo, lane.copy, app, { own: ownEnv() });
      await start(lane, signal, row, first);
    };
    if (lane.rev === version.rev && JSON.stringify(lane.files) === JSON.stringify(files)) {
      if (lane.doubted) await again();
      return;
    }
    row.phase("switching its files");
    const { stdout } = await git(repo, "diff", "--name-only", "--no-renames", lane.rev, version.rev);
    const prefix = app ? `${app.split(sep).join("/")}/` : "";
    const changed = [...new Set([...stdout.split("\n").filter(Boolean), ...Object.keys(lane.files), ...Object.keys(files)])];
    const next = lane.framework === "next";
    // Before its files change: whether it answers the garden's two at all
    if (next && !await lane.asked) { unasked = true; throw NOT_WARM; }
    theirs = await leftDatabases(repo, lane.copy, version.rev);
    const restart = !!theirs.length || await restarts(lane, changed, lane.rev, version.rev, { ...lane.files, ...files });
    // Its source files, at the paths the dev server serves them from
    const paths = restart || next ? [] : changed.filter((path) => path.startsWith(prefix) && (SERVED.test(path) || IMPORTED.test(path)) && !path.slice(prefix.length).startsWith("public/")).map((path) => `/${path.slice(prefix.length)}`);
    // And those of the packages it takes in, by their place on the disk
    if (!restart && !next && prefix) paths.push(...changed.filter((path) => !path.startsWith(prefix) && (SERVED.test(path) || IMPORTED.test(path)) && taken(path)).map((path) => `/@fs${encodeURI(join(lane.copy, path).split(sep).join("/")).replace(/^(?!\/)/, "/")}`));
    const was = await served(lane, paths);
    // Tailwind's plugin keeps asking for an icon the version no longer has,
    // and no style is built until the server starts again
    const unmade = !restart && !next && !!(await git(repo, "diff", "--name-only", "--no-renames", "--diff-filter=D", lane.rev, version.rev, "--", "*.svg")).stdout;
    await lane.own?.lift();
    if (await isWorktree(lane.copy)) {
      await git(lane.copy, "checkout", "--force", "--quiet", "--detach", version.rev);
      // What an earlier version's saved files left behind; the links stay
      await git(lane.copy, "clean", "-fdq", ...(next ? ["-e", SEEN_FILE, "-e", ".next"] : []), "-e", "node_modules", "-e", ".env*", "-e", "*.db", "-e", "*.db3", "-e", "*.sqlite", "-e", "*.sqlite3", "-e", "*-wal", "-e", "*-shm").catch(() => {});
    } else await rewrite(lane.copy, version.rev, changed);
    await overlay(lane.copy, files, join(out, "changes"));
    await lane.own?.settle();
    [lane.rev, lane.files] = [version.rev, files];
    if (lane.doubted) { await again(); return; }
    if (restart || unmade) { await again(); return; }
    lane.switched = true;
    if (next) {
      // The checkout put back what a linked copy can't have as it is
      await linkedArgs(lane.dir, "next");
      row.phase("its dev server seeing them", "wait");
      await delay(SETTLES_MS, null, { signal });
      await mark(lane);
      if (await seenAt(lane, lane.seenMs, { signal })) return;
      row.note("its dev server didn’t say it had seen the files: started again");
      await again();
      return;
    }
    if (!paths.length) return;
    // Until the dev server has seen every file that changed: what it serves
    // for each is no longer what it served before. One it couldn't build
    // before says nothing either way, and the others speak for it; nor does
    // one with no code in it (types alone), served as nothing before and after
    row.phase("its dev server seeing them", "wait");
    const until = Date.now() + lane.seenMs;
    let left = paths.map((path, i) => [path, was[i]]).filter(([, before]) => before !== null && before?.trim() !== "");
    const told = left.length > 0 && left.every(([, before]) => before !== undefined);
    while (told && left.length && Date.now() < until) {
      signal.throwIfAborted();
      const now = await served(lane, left.map(([path]) => path));
      left = left.filter(([, before], i) => now[i] === before || now[i] === undefined);
      if (left.length) await delay(40, null, { signal });
    }
    if (told && !left.length) return;
    // It may still serve the version before, as one did for minutes in
    // Lovable's sandbox, where both sides came out the same: started again,
    // it reads the files as they are
    if (told) lane.seenMs = Math.min(lane.seenMs, SEEN_AGAIN_MS);
    row.note(`its dev server didn’t say it had seen ${told ? `${left.slice(0, 3).map(([path]) => path).join(", ")}${left.length > 3 ? ` and ${left.length - 3} more` : ""}` : "the files"}: started again`);
    await again();
  }
  return {
    fits,
    // As withChangeCopy, run(url, dir, framework, furnished, { loose }), or
    // NOT_WARM thrown before run where the version can't be shown here
    // long: run holds it for more than a page or two
    async with({ version, signal, row = NO_ROW, first = "/", long = false }, run) {
      const framework = await servedBy(version);
      if (!framework) throw NOT_WARM;
      const lane = await take(version, framework, signal, long);
      try {
        try {
          if (!lane.server) await raise(lane, version, signal, row, first);
          else await switchTo(lane, version, signal, row, first);
        } catch (error) {
          lane.broken = true;
          signal.throwIfAborted();
          if (error !== NOT_WARM) row.note(`a warm copy couldn’t be used: ${error?.message ?? error}`);
          if (error?.message === OTHER_PACKAGES || error?.why) throw error;
          throw NOT_WARM;
        }
        row.phase("its pages", "rows");
        // doubt(): a page said its server broke. Whether that may be left from a
        // version before, and the page opens on a server started for this one
        return await run(lane.url, lane.dir, lane.framework, null, { loose: lane.loose, doubt: () => (lane.doubted ||= lane.switched) });
      } finally { give(lane); }
    },
    // Started at a version, nothing opened in it: so the first comparison
    // asked for finds it running, and with build, the app's modules built.
    // Whether it is
    async ready(version, signal, { build = false, row = NO_ROW } = {}) {
      try {
        await this.with({ version, signal, row }, async (url) => { if (!build) return; row.phase("building its modules", "app"); await buildAhead(url, signal); });
        return true;
      } catch (error) { if (error !== NOT_WARM) throw error; return false; }
    },
    // Whether a copy running now shows this version with nothing started: one
    // at it, or one whose packages suit it
    // free: and isn't in use
    async running(version, { free = false } = {}) {
      const framework = await servedBy(version);
      if (!framework) return false;
      for (const lane of all) if (!lane.broken && lane.framework === framework && lane.server && !(free && lane.busy) && (same(lane, version) || await suits(lane, version))) return true;
      return false;
    },
    // A version's packages installed ahead, where they aren't those the app
    // has, and kept for the copy that will want them: the manager that
    // installed them, or null where none were needed or none could be.
    // strict: one that couldn't be installed throws, so its caller says why
    async ahead(version, signal, { strict = false } = {}) {
      if (!packages || closed || !version?.rev) return null;
      let manager = null;
      for (const folder of folders) {
        if (await samePackages(join(repo, folder), at(version.rev)(folder)) || (version.near && await nearPackages(join(repo, folder), at(version.rev)(folder)))) continue;
        const root = join(out, "worktrees");
        await mkdir(root, { recursive: true });
        const scratch = await mkdtemp(join(root, `warm-${process.pid}-ahead-`));
        try {
          const prefix = folder ? `${folder.split(sep).join("/")}/` : "";
          const { stdout } = await git(repo, "ls-tree", "--name-only", version.rev, ...(prefix ? ["--", prefix] : []));
          const names = stdout.split("\n").filter((path) => PACKAGE_FILES.has(path.slice(prefix.length)));
          if (!names.includes(`${prefix}package.json`)) continue;
          // A workspace is installed from the package.json of each of its folders
          const then = at(version.rev)(folder), top = await then("package.json").then((bytes) => JSON.parse(String(bytes)), () => null);
          if (top?.workspaces || workspaceFolders(await then("pnpm-workspace.yaml"))) {
            const all = await git(repo, "ls-tree", "-r", "-z", "--name-only", version.rev, ...(prefix ? ["--", prefix] : []));
            for (const path of all.stdout.split("\0")) if (path.endsWith("/package.json") && !names.includes(path)) names.push(path);
          }
          await git(repo, "archive", "-o", join(scratch, "files.tar"), version.rev, "--", ...names);
          await mkdir(join(scratch, "version"));
          await exec("tar", ["-xf", join(scratch, "files.tar"), "-C", join(scratch, "version")]);
          // A set already installed that is near enough for it: nothing to install
          const near = version.near ? await packages.near?.(join(scratch, "version", folder), { signal, quiet: true }).catch(() => null) : null;
          const taken = near ?? await packages.take(join(scratch, "version", folder), { signal, quiet: true });
          manager ??= taken.manager ?? "";
          await taken.release();
        } catch (error) {
          signal?.throwIfAborted();
          if (strict) throw error;
          return null;
        } finally { await rm(scratch, { recursive: true, force: true }).catch(() => {}); }
      }
      return manager;
    },
    get lanes() { return all.length; },
    async close() {
      closed = true;
      await Promise.all([...all].map(drop));
    },
  };
}
