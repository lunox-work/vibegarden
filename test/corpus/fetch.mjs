// An app of the corpus on disk: a shallow clone at its pin, without blobs
// until they are read, in out/corpus/apps/<id>; and its packages, installed
// once per lockfile with no install scripts, by the package manager its
// lockfile names. Nothing of the app's runs here.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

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

// What installs with no scripts, in each manager. A temporary HOME keeps
// the person's own settings (and any token in them) out of it; the caches
// are the corpus's own, kept between runs
function installCommands(manager, cache) {
  const quiet = ["--ignore-scripts"];
  if (manager === "pnpm") return [["pnpm", ["install", "--frozen-lockfile", ...quiet, "--store-dir", join(cache, "pnpm")]], ["pnpm", ["install", "--no-frozen-lockfile", ...quiet, "--store-dir", join(cache, "pnpm")]]];
  if (manager === "yarn") return [["yarn", ["install", "--frozen-lockfile", ...quiet, "--non-interactive", "--cache-folder", join(cache, "yarn")]], ["yarn", ["install", ...quiet, "--non-interactive", "--cache-folder", join(cache, "yarn")]]];
  const flags = [...quiet, "--no-audit", "--no-fund", "--loglevel=error", "--cache", join(cache, "npm")];
  if (manager === "npm") return [["npm", ["ci", ...flags]], ["npm", ["install", "--no-save", ...flags]], ["npm", ["install", "--no-save", "--legacy-peer-deps", ...flags]]];
  return [["npm", ["install", "--no-save", ...flags]], ["npm", ["install", "--no-save", "--legacy-peer-deps", ...flags]]];
}

// The packages in place for the clone, once per lockfile: { ok, why, ms,
// manager, hash, cached }. Never throws: a failed install is an outcome
export async function installApp(repo, app, root, { log = () => {} } = {}) {
  const t = Date.now(), lock = lockOf(repo, app), hash = await lockHash(lock), mark = join(lock.dir, "node_modules", ".corpus-lock");
  if ((await readFile(mark, "utf8").catch(() => "")).trim() === hash) return { ok: true, ms: Date.now() - t, manager: lock.manager, hash, cached: true };
  const cache = join(root, "cache");
  await mkdir(cache, { recursive: true });
  const home = await mkdtemp(join(cache, "home-"));
  const env = { PATH: process.env.PATH, HOME: home, USERPROFILE: home, LANG: process.env.LANG ?? "en_US.UTF-8", TMPDIR: process.env.TMPDIR ?? "/tmp", CI: "1", COREPACK_ENABLE_DOWNLOAD_PROMPT: "0", COREPACK_DEFAULT_TO_LATEST: "0", COREPACK_HOME: join(cache, "corepack"), npm_config_update_notifier: "false" };
  let why = "no package manager answered";
  try {
    for (const [command, args] of installCommands(lock.manager, cache)) {
      log(`  ${command} ${args[0]} in ${lock.dir.slice(root.length + 1)}`);
      const out = await run(command, args, { cwd: lock.dir, env });
      if (out.code === 0) {
        await mkdir(join(lock.dir, "node_modules"), { recursive: true });
        await writeFile(mark, `${hash}\n`);
        return { ok: true, ms: Date.now() - t, manager: lock.manager, hash, cached: false };
      }
      why = firstLine(out.err.split("\n").filter((l) => /ERR|error|Error/.test(l)).join("\n")) || firstLine(out.err) || firstLine(out.out) || `exited with ${out.code}`;
    }
    return { ok: false, why: why.slice(0, 200), ms: Date.now() - t, manager: lock.manager, hash };
  } finally {
    await rm(home, { recursive: true, force: true }).catch(() => {});
  }
}
