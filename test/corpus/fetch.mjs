// An app of the corpus on disk: a shallow clone at its pin, without blobs
// until they are read, in out/corpus/apps/<id>; and its packages, installed
// once per lockfile with no install scripts, by the package manager its
// lockfile names, at the version its packageManager field names (through
// corepack). Nothing of the app's runs here.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const run = (command, args, { cwd, env = process.env, ms = 600000 } = {}) => new Promise((done) => {
  const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
  let out = "", err = "";
  child.stdout.on("data", (c) => { out = (out + c).slice(-20000); });
  child.stderr.on("data", (c) => { err = (err + c).slice(-20000); });
  const timer = setTimeout(() => child.kill("SIGKILL"), ms);
  child.on("error", (error) => { clearTimeout(timer); done({ code: null, out, err: String(error.message) }); });
  child.on("close", (code) => { clearTimeout(timer); done({ code, out, err }); });
});
const firstLine = (text) => String(text ?? "").split("\n").map((l) => l.trim()).find((l) => l && !/^npm (?:warn|WARN)/.test(l)) ?? "";

// The clone, at entry.pin: its folder. Throws with git's first line
export async function cloneApp(entry, root) {
  const dir = join(root, "apps", entry.id);
  const git = (...args) => run("git", args, { cwd: dir, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  if (existsSync(join(dir, ".git"))) {
    if ((await git("rev-parse", "HEAD")).out.trim() === entry.pin) return dir;
  } else {
    await rm(dir, { recursive: true, force: true });
    await mkdir(join(root, "apps"), { recursive: true });
    const cloned = await run("git", ["clone", "-q", "--depth", "1", "--filter=blob:none", "--no-checkout", entry.repo, dir], { env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
    if (cloned.code !== 0) throw new Error(`didn't clone: ${firstLine(cloned.err)}`);
  }
  const fetched = await git("fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", entry.pin);
  if (fetched.code !== 0) throw new Error(`didn't clone: ${firstLine(fetched.err)}`);
  const out = await git("-c", "advice.detachedHead=false", "checkout", "-q", "--force", entry.pin);
  if (out.code !== 0) throw new Error(`didn't check out: ${firstLine(out.err)}`);
  return dir;
}

const LOCKS = [["package-lock.json", "npm"], ["pnpm-lock.yaml", "pnpm"], ["yarn.lock", "yarn"], ["bun.lock", "bun"], ["bun.lockb", "bun"]];
// The lockfile an app's packages follow: its own folder's, else the
// repository's (a workspace)
export function lockOf(repo, app = null) {
  for (const base of [...new Set([app ? join(repo, app) : repo, repo])]) {
    for (const [file, manager] of LOCKS) if (existsSync(join(base, file))) return { dir: base, file, manager };
  }
  return { dir: app ? join(repo, app) : repo, file: null, manager: "npm" };
}
export async function lockHash(lock) {
  const hash = createHash("sha256");
  for (const file of [lock.file, "package.json"]) hash.update(file ? await readFile(join(lock.dir, file)).catch(() => "none") : "none");
  return hash.digest("hex").slice(0, 12);
}

// The package manager and version the app names in its packageManager
// field (its own folder's, else the repository's): { name, version }, or
// null. Run through corepack, so the version is the one the app was made with
export function namedManager(repo, app = null) {
  for (const base of [...new Set([app ? join(repo, app) : repo, repo])]) {
    let pkg = null;
    try { pkg = JSON.parse(readFileSync(join(base, "package.json"), "utf8")); } catch { continue; }
    const m = /^(npm|pnpm|yarn)@(\d+\.\d+\.\d+[\w.-]*)/.exec(pkg?.packageManager ?? "");
    if (m) return { name: m[1], version: m[2] };
  }
  return null;
}
// How a manager's command is run: itself from PATH, or through corepack at
// the version the app names. [command, first args]
export const managerCommand = (name, named = null) => (named?.name === name ? ["corepack", [`${name}@${named.version}`]] : [name, []]);

// What installs with no scripts, in each manager. A temporary HOME keeps
// the person's own settings (and any token in them) out of it; the caches
// are the corpus's own, kept between runs. named: the app's packageManager
export function installCommands(manager, cache, named = null) {
  const quiet = ["--ignore-scripts"], [command, first] = managerCommand(manager, named);
  const at = (args) => [command, [...first, ...args]];
  // The engine check off on the command too: a workspace's own engineStrict
  // (pnpm-workspace.yaml) wins over the environment's
  if (manager === "pnpm") return [at(["install", "--frozen-lockfile", ...quiet, ENGINE, "--store-dir", join(cache, "pnpm")]), at(["install", "--no-frozen-lockfile", ...quiet, ENGINE, "--store-dir", join(cache, "pnpm")])];
  // Yarn 2 and on (berry) has options of its own, and its settings come from
  // the environment (installEnv)
  if (manager === "yarn" && named?.name === "yarn" && Number.parseInt(named.version, 10) >= 2) return [at(["install", "--mode=skip-build"])];
  if (manager === "yarn") return [at(["install", "--frozen-lockfile", ...quiet, "--non-interactive", "--cache-folder", join(cache, "yarn")]), at(["install", ...quiet, "--non-interactive", "--cache-folder", join(cache, "yarn")])];
  const flags = [...quiet, "--no-audit", "--no-fund", "--loglevel=error", "--cache", join(cache, "npm")];
  if (manager === "npm") return [at(["ci", ...flags]), at(["install", "--no-save", ...flags]), at(["install", "--no-save", "--legacy-peer-deps", ...flags])];
  return [["npm", ["install", "--no-save", ...flags]], ["npm", ["install", "--no-save", "--legacy-peer-deps", ...flags]]];
}
// What is set for an install beyond a program's needs: { env, passed }, the
// checks it turns off in passed. pnpm's engine check is off: an app that
// names a newer Node than this machine's (engineStrict) is still
// installed, and the record says the check was passed over
const ENGINE = "--config.engine-strict=false";
export function installEnv(manager, cache, named = null) {
  const env = {}, passed = [];
  if (manager === "pnpm") { env.npm_config_engine_strict = "false"; passed.push("engine-strict=false"); }
  if (manager === "yarn" && named && Number.parseInt(named.version, 10) >= 2) Object.assign(env, { YARN_ENABLE_IMMUTABLE_INSTALLS: "false", YARN_NODE_LINKER: "node-modules", YARN_ENABLE_GLOBAL_CACHE: "false", YARN_CACHE_FOLDER: join(cache, "yarn-berry"), YARN_ENABLE_TELEMETRY: "0" });
  return { env, passed };
}

// The packages in place for the clone, once per lockfile: { ok, why, ms,
// manager, hash, cached }. Never throws: a failed install is an outcome
export async function installApp(repo, app, root, { log = () => {} } = {}) {
  const t = Date.now(), lock = lockOf(repo, app), hash = await lockHash(lock), mark = join(lock.dir, "node_modules", ".corpus-lock");
  const cache = join(root, "cache"), named = namedManager(repo, app);
  // With no lockfile, the manager the app names
  const manager = lock.file ? lock.manager : named?.name ?? lock.manager, more = installEnv(manager, cache, named);
  // What the record says of the manager: its version where the app names it
  const said = { manager, ...(named?.name === manager ? { version: named.version, corepack: true } : {}), ...(more.passed.length ? { passed: more.passed } : {}) };
  if ((await readFile(mark, "utf8").catch(() => "")).trim() === hash) return { ok: true, ms: Date.now() - t, ...said, hash, cached: true };
  await mkdir(cache, { recursive: true });
  const home = await mkdtemp(join(cache, "home-"));
  const env = { PATH: process.env.PATH, HOME: home, USERPROFILE: home, LANG: process.env.LANG ?? "en_US.UTF-8", TMPDIR: process.env.TMPDIR ?? "/tmp", CI: "1", ...corepackEnv(cache), npm_config_update_notifier: "false", ...more.env };
  let why = "no package manager answered";
  try {
    for (const [command, args] of installCommands(manager, cache, named)) {
      log(`  ${command} ${args.slice(0, command === "corepack" ? 2 : 1).join(" ")} in ${lock.dir.slice(root.length + 1)}`);
      const out = await run(command, args, { cwd: lock.dir, env });
      if (out.code === 0) {
        await mkdir(join(lock.dir, "node_modules"), { recursive: true });
        await writeFile(mark, `${hash}\n`);
        return { ok: true, ms: Date.now() - t, ...said, hash, cached: false };
      }
      why = firstLine(out.err.split("\n").filter((l) => /ERR|error|Error/.test(l)).join("\n")) || firstLine(out.err) || firstLine(out.out) || `exited with ${out.code}`;
    }
    return { ok: false, why: why.slice(0, 200), ms: Date.now() - t, ...said, hash };
  } finally {
    await rm(home, { recursive: true, force: true }).catch(() => {});
  }
}

// Corepack's own settings: no question asked, the version the app names
// (never the latest), its downloads kept in the corpus's cache, and a
// command of another manager than the one named let through
export const corepackEnv = (cache) => ({ COREPACK_ENABLE_DOWNLOAD_PROMPT: "0", COREPACK_DEFAULT_TO_LATEST: "0", COREPACK_ENABLE_STRICT: "0", COREPACK_HOME: join(cache, "corepack") });

// tsx, from the corpus's own cache (installed there once, with no scripts):
// the file URL a script that runs a .ts file with plain node is given as
// --import, for a Node that can't run TypeScript by itself. null when it
// couldn't be installed
const TSX = "4";
export async function tsxLoader(root, { log = () => {} } = {}) {
  const tools = join(root, "cache", "tools"), entry = join(tools, "node_modules", "tsx", "dist", "loader.mjs");
  if (!existsSync(entry)) {
    await mkdir(tools, { recursive: true });
    if (!existsSync(join(tools, "package.json"))) await writeFile(join(tools, "package.json"), '{ "name": "corpus-tools", "private": true }\n');
    log(`  npm install tsx@${TSX} in cache/tools`);
    const out = await run("npm", ["install", `tsx@${TSX}`, "--ignore-scripts", "--no-audit", "--no-fund", "--loglevel=error", "--cache", join(root, "cache", "npm")], { cwd: tools, env: { ...process.env, npm_config_update_notifier: "false" } });
    if (out.code !== 0 || !existsSync(entry)) return null;
  }
  return pathToFileURL(entry).href;
}

// A workspace that turns pnpm's engine check on in its own settings
// (pnpm-workspace.yaml: engineStrict: true), which neither the environment
// nor an option reaches for a pnpm its scripts run in turn (run-p runs
// them through npm_execpath): in the corpus's clone alone, turned off for
// the run, and put back. { passed, undo }
export async function relaxEngine(repo) {
  const file = join(repo, "pnpm-workspace.yaml"), text = await readFile(file, "utf8").catch(() => null);
  if (!text || !/^engineStrict:\s*true\s*$/m.test(text)) return { passed: [], undo: async () => {} };
  await writeFile(file, text.replace(/^engineStrict:\s*true\s*$/m, "engineStrict: false"));
  return { passed: ["engineStrict: false in pnpm-workspace.yaml"], undo: () => writeFile(file, text) };
}

// The clone as it was checked out, once a run is over: what the app's own
// tools wrote as it ran (a tsconfig Next fills in, a file of notes for
// agents) is taken back, so the next run starts from the pin. Packages and
// what git ignores stay
export async function tidyClone(dir) {
  await run("git", ["checkout", "-q", "--force", "--", "."], { cwd: dir });
  await run("git", ["clean", "-fdq"], { cwd: dir });
}
