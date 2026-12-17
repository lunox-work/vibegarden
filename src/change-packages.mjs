// The packages an old version of the app ran with, where they aren't those
// installed now: installed from that version's own lockfile, to the letter,
// into the output folder. It downloads from the app's registry
// (VIBEGARDEN_OLD_PACKAGES=0 turns it off). No package's install script ever
// runs.
// Spec: docs/specs/2026-12-16-old-packages-design.md
import { cp, mkdir, readFile, readdir, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { digest } from "./change-store.mjs";
import { onPath, packageManager } from "./init.mjs";
import { keptProcess } from "./kept-process.mjs";
import { LOCKFILES } from "./suite-paths.mjs";

const KEEP = 3, FREE = 2e9, LONGEST = 5 * 60_000, AGAIN = 5 * 60_000, DAY = 24 * 60 * 60_000;
const read = (file) => readFile(file).catch(() => null);
const manifest = async (text) => JSON.parse(String(await text ?? "{}"));
const wants = (pkg) => [pkg.dependencies, pkg.devDependencies, pkg.optionalDependencies, pkg.peerDependencies, pkg.overrides, pkg.resolutions, pkg.pnpm]
  .map((part) => Object.entries(part ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)));
const no = (reason, retry = false) => Object.assign(new Error(reason), { why: { retry } });

// Whether a folder of an old version can use what is installed there now. The
// lockfile of the manager that installed it has to be the same; another
// manager's beside it (an app builder keeps bun's and npm's) may differ as
// long as the app asks for the same packages. then: its folder, or what reads
// a file of it by name (change-fit.mjs)
export async function samePackages(now, then) {
  const old = typeof then === "function" ? then : (name) => read(join(then, name));
  const locks = await Promise.all(LOCKFILES.map(async ([name, manager]) => {
    const [a, b] = await Promise.all([read(join(now, name)), old(name)]);
    return { manager, has: !!(a || b), same: !!(a && b && a.equals(b)) };
  }));
  const used = locks.filter((l) => l.has);
  if (used.every((l) => l.same)) return true;
  const by = await packageManager(now), own = used.filter((l) => l.manager === by);
  if (!own.length || !own.every((l) => l.same)) return false;
  return JSON.stringify(wants(await manifest(read(join(now, "package.json"))))) === JSON.stringify(wants(await manifest(old("package.json"))));
}

const INSTALL = {
  npm: ["ci", "--ignore-scripts", "--include=dev", "--no-audit", "--no-fund", "--prefer-offline", "--fetch-retries=1"],
  pnpm: ["install", "--frozen-lockfile", "--ignore-scripts", "--prod=false", "--prefer-offline"],
  yarn: ["install", "--frozen-lockfile", "--ignore-scripts", "--production=false", "--non-interactive", "--prefer-offline"],
  berry: ["install", "--immutable"],
  bun: ["install", "--frozen-lockfile", "--ignore-scripts"],
};
// The lockfile and package.json of one version don't agree
const UNLIKE = /\bEUSAGE\b|ERR_PNPM_OUTDATED_LOCKFILE|lockfile needs to be updated|YN0028|lockfile had changes/;
// What a manager reads beside the two
const BESIDE = [".npmrc", ".yarnrc", ".yarnrc.yml", ".yarn/releases", ".yarn/plugins", ".yarn/patches", "bunfig.toml", "pnpm-workspace.yaml", "patches"];

// Whether a pnpm-workspace.yaml names folders of the app's own: `packages:`
// with at least one entry. An empty list (`packages: []`, or nothing under
// it) is an app by itself that only keeps pnpm's settings there
export function workspaceFolders(text) {
  const lines = String(text ?? "").split(/\r?\n/), at = lines.findIndex((line) => /^packages\s*:/.test(line));
  if (at < 0) return false;
  const bare = (line) => line.replace(/\s+#.*$/, "").trim();
  const inline = bare(lines[at].replace(/^packages\s*:/, ""));
  if (inline) return /[^\s[\],]/.test(inline) && !/^(?:null|~)$/.test(inline);
  for (const line of lines.slice(at + 1)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    // The next key of the file ends the list; a list may sit at its key's depth
    if (/^[^\s-]/.test(line)) return false;
    const item = bare(line);
    if (/^-\s*\S/.test(item)) return true;
    // A list in brackets on a line of its own
    if (item !== "-") return /[^\s[\],]/.test(item);
  }
  return false;
}

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === "EPERM"; } };

// start: what runs a manager (a test gives its own)
export function createPackages(out, { has = onPath, start = keptProcess } = {}) {
  const root = join(out, "packages");
  // key → { dir, users, at, ready }: folders are this process's own, so
  // nobody else's garden uses or removes one
  const sets = new Map(), failed = new Map();

  // The installs that can't succeed however often they are tried (a lockfile
  // that doesn't match its package.json), kept for a day so the next garden
  // doesn't pay for each again. Beside the packages folder, where the sweep
  // below would remove it. One that may work next time is never written
  const known = join(out, "packages-failed.json");
  const kept = async () => {
    const all = await readFile(known, "utf8").then(JSON.parse).catch(() => null);
    return Object.entries(all && typeof all === "object" && !Array.isArray(all) ? all : {})
      .filter(([, e]) => typeof e?.reason === "string" && Number.isFinite(e.at) && Date.now() - e.at < DAY);
  };
  const recalled = (async () => {
    for (const [key, { reason, at }] of await kept()) failed.set(key, { error: no(reason), at });
  })();
  let saving = Promise.resolve();
  const remember = (key, error, at) => (saving = saving.then(async () => {
    // Another garden with the same output folder may have written since
    const all = { ...Object.fromEntries(await kept()), [key]: { reason: error.message, at } };
    const part = `${known}.${process.pid}.tmp`;
    await mkdir(dirname(known), { recursive: true });
    await writeFile(part, JSON.stringify(all), { mode: 0o600 });
    await rename(part, known);
  }).catch(() => {}));

  // Those of a garden that has ended
  const swept = (async () => {
    for (const name of await readdir(root).catch(() => [])) {
      if (!alive(Number(name.split("-")[0]))) await rm(join(root, name), { recursive: true, force: true }).catch(() => {});
    }
  })();
  async function trim(most) {
    const idle = [...sets].filter(([, s]) => !s.users).sort(([, a], [, b]) => b.at - a.at);
    for (const [key, set] of idle.slice(Math.max(0, most - (sets.size - idle.length)))) {
      sets.delete(key);
      await rm(set.dir, { recursive: true, force: true }).catch(() => {});
    }
  }

  async function install(dir, from, { name, manager, lock }, { signal, quiet }) {
    await swept;
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const disk = await statfs(dir).catch(() => null);
    if (disk && disk.bavail * disk.bsize < FREE) throw no("There is too little disk space to install this revision’s packages.", true);
    for (const file of ["package.json", name, ...BESIDE]) {
      if (await stat(join(from, file)).catch(() => null)) await cp(join(from, file), join(dir, file), { recursive: true });
    }
    const berry = manager === "yarn" && /^__metadata:/m.test(String(lock));
    const { NODE_ENV: _, ...env } = process.env;
    const { child, exited, end } = start(manager, INSTALL[berry ? "berry" : manager], {
      cwd: dir, quiet, heard: true,
      env: { ...env, CI: "1", npm_config_ignore_scripts: "true", YARN_ENABLE_SCRIPTS: "false", YARN_NODE_LINKER: "node-modules" },
    });
    let said = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { said = (said + chunk).slice(-20_000); });
    const timer = setTimeout(end, LONGEST);
    signal.addEventListener("abort", end, { once: true });
    try {
      const { code } = await exited;
      signal.throwIfAborted();
      if (code !== 0) throw UNLIKE.test(said) ? no("This revision’s lockfile doesn’t match its package.json.") : no("This revision’s packages couldn’t be installed.", true);
      if (!await stat(join(dir, "node_modules")).catch(() => null)) throw no("This revision’s packages couldn’t be installed.");
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", end);
    }
  }

  // The folder's node_modules as that version had them, until release()
  async function take(from, options) {
    const pkg = await manifest(read(join(from, "package.json")));
    const workspace = workspaceFolders(await read(join(from, "pnpm-workspace.yaml")));
    const local = wants(pkg).slice(0, 4).flat().some(([, v]) => /^(?:file|link|portal|workspace):/.test(v));
    if (pkg.workspaces || workspace || local) throw no("This revision’s packages include folders of its own, which can’t be installed apart from it.");
    const locks = [];
    for (const [name, manager] of LOCKFILES) {
      const lock = await read(join(from, name));
      if (lock) locks.push({ name, manager, lock });
    }
    if (!locks.length) throw no("This revision has no lockfile to install its packages from.");
    const here = locks.filter((l) => has(l.manager));
    if (!here.length) throw no(`This revision’s packages need ${locks[0].manager}, which isn’t on this computer.`, true);
    const first = await packageManager(from, { has });
    here.sort((a, b) => (b.manager === first) - (a.manager === first));
    let unlike = null;
    for (const lock of here) {
      try { return await one(from, pkg, lock, options); } catch (error) {
        // Another manager's lockfile beside it may be the one kept in step
        if (error.why?.retry !== false) throw error;
        unlike ??= error;
      }
    }
    throw unlike;
  }
  async function one(from, pkg, lock, options) {
    const beside = await Promise.all([".npmrc", "pnpm-workspace.yaml"].map((file) => read(join(from, file)).then((b) => String(b ?? ""))));
    const key = digest([lock.name, digest(lock.lock), wants(pkg), beside]).slice(0, 24);
    await recalled;
    const before = failed.get(key);
    // The index leaves one that failed for a while; a person asking doesn't wait
    if (before && (!before.error.why.retry || (options.quiet && Date.now() - before.at < AGAIN))) throw before.error;
    let set = sets.get(key);
    // The output folder may have been cleared under it (a reset)
    if (set && !set.users && !await stat(join(set.dir, "node_modules")).catch(() => null)) { sets.delete(key); set = null; }
    set ??= sets.get(key);
    if (!set) {
      const dir = join(root, `${process.pid}-${key}`);
      set = { dir, users: 0, at: Date.now(), ready: install(dir, from, lock, options) };
      sets.set(key, set);
    }
    set.users++;
    let held = true;
    const release = async () => { if (held) { held = false; set.users--; set.at = Date.now(); await trim(KEEP); } };
    try { await set.ready; } catch (error) {
      if (sets.get(key) === set) sets.delete(key);
      if (error.why) {
        const at = Date.now();
        failed.set(key, { error, at });
        if (error.why.retry === false) await remember(key, error, at);
      }
      await rm(set.dir, { recursive: true, force: true }).catch(() => {});
      throw error;
    }
    return { modules: join(set.dir, "node_modules"), release };
  }
  return { take, clear: () => trim(0) };
}
