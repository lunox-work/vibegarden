// The packages an old version of the app ran with, where they aren't those
// installed now: installed from that version's own lockfile, to the letter,
// into the output folder, and kept there for the next garden. Where the
// lockfile is out of step with its package.json they are installed from
// package.json instead, in the kept folder alone (nothing of the app is
// written), and the set says so (loose). It downloads from the app's registry
// (VIBEGARDEN_OLD_PACKAGES=0 turns it off). No package's install script ever
// runs.
// Spec: docs/specs/2026-12-16-old-packages-design.md
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cp, lstat, mkdir, open, readFile, readdir, rename, rm, stat, statfs, utimes, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { borrowBuilt, shareNatives } from "./change-natives.mjs";
import { digest } from "./change-store.mjs";
import { onPath, packageManager, pinOf, throughNpx } from "./init.mjs";
import { keptProcess } from "./kept-process.mjs";
import { wontStart } from "./optional.mjs";
import { LOCKFILES } from "./suite-paths.mjs";
import { writeWhole } from "./util.mjs";

// pnpm's sets take their files from its store as clones or links, so a
// dozen take little more room than one; those of other managers are copies
const KEEP = 3, KEEP_LINKED = 12, FREE = 2e9, LONGEST = 5 * 60_000, AGAIN = 5 * 60_000, DAY = 24 * 60 * 60_000;
// A set nobody used for this long is removed
const UNUSED = 14 * DAY;
// The most the sets' own bytes (ownBytes) take of the output folder: past
// it, those used longest ago go, as for their number. One with copied
// packages takes some 400 MB, so a dozen took 5 GB before
export const ROOM = 2e9;
// A lock file, and the mark of a set in use, are touched this often by the
// garden that holds them, and count as left behind this long after the last
const BEAT = 10_000, LEFT = 60_000;
// What says a set is whole, inside it: { loose, manager }. Its time is its last use
const MARK = ".vibegarden-packages.json";
// What the page says of a version opened with a loose set
export const LOOSE_PACKAGES = "This version’s packages may differ from the ones it ran with.";
const FAILED = "This version’s packages couldn’t be installed.";
const read = (file) => readFile(file).catch(() => null);
const manifest = async (text) => JSON.parse(String(await text ?? "{}"));
const wants = (pkg) => [pkg.dependencies, pkg.devDependencies, pkg.optionalDependencies, pkg.peerDependencies, pkg.overrides, pkg.resolutions, pkg.pnpm]
  .map((part) => Object.entries(part ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)));
// detail: the installer's own last words on it, for the page to show
const no = (reason, retry = false, detail = "") => Object.assign(new Error(reason), { why: detail ? { retry, detail } : { retry } });
const modified = (path) => stat(path).then((s) => s.mtimeMs, () => null);

// A set's own bytes: what removing it gives back to the disk. A file with
// more than one link (pnpm's hard links into its store) is counted nowhere,
// since its blocks stay while the store holds them; a file with one, a
// folder and a symbolic link count the blocks they take. Two links within
// the set itself are missed too, which no manager makes. A clone of a store
// file (pnpm where the disk can clone, as APFS and btrfs can) has one link
// and counts whole, though it shares its blocks until either changes: no
// stat says which blocks are shared, so such a set is counted high
const used = (s) => (Number.isFinite(s.blocks) ? s.blocks * 512 : s.size);
async function ownBytes(dir) {
  let bytes = 0;
  for (let level = [dir]; level.length;) {
    const next = [];
    for (let i = 0; i < level.length; i += 64) {
      await Promise.all(level.slice(i, i + 64).map(async (path) => {
        const s = await lstat(path).catch(() => null);
        if (!s) return;
        if (s.isDirectory()) {
          bytes += used(s);
          for (const name of await readdir(path).catch(() => [])) next.push(join(path, name));
        } else if (s.nlink <= 1) bytes += used(s);
      }));
    }
    level = next;
  }
  return bytes;
}
// name → own bytes of each whole set among names, the sets on disk. A set
// never changes once whole, so each is read once and kept beside the
// packages folder; one no longer among them is left out of it. One not
// whole yet (no mark: being installed, or left half done) counts nothing
const SIZES = "packages-sizes.json";
const isSet = (name) => !name.endsWith(".lock") && !name.includes(".gone-");
async function measured(out, names) {
  const file = join(out, SIZES);
  const known = await readFile(file, "utf8").then(JSON.parse).catch(() => null) ?? {};
  const sizes = {};
  let changed = false;
  for (const name of names) {
    if (Number.isFinite(known[name])) { sizes[name] = known[name]; continue; }
    const dir = join(out, "packages", name);
    if (!await stat(join(dir, MARK)).catch(() => null)) continue;
    sizes[name] = await ownBytes(dir);
    changed = true;
  }
  if (changed || Object.keys(known).some((name) => !(name in sizes))) await writeWhole(file, JSON.stringify(sizes), { mode: 0o600 }).catch(() => {});
  return sizes;
}
// The bytes old versions' package sets take of the output folder, their own
// (ownBytes), or null where there is none
export async function packagesSize(out) {
  const names = (await readdir(join(out, "packages")).catch(() => [])).filter(isSet);
  const sizes = Object.values(await measured(out, names));
  return sizes.length ? sizes.reduce((sum, n) => sum + n, 0) : null;
}

// A file of the folder as HEAD has it, by name, or null where the folder is
// in no repository (or one with no commit yet). What is installed now came
// from the working folder's lockfile, which may be ahead of HEAD by what
// isn't committed yet (`vibegarden init` has just added one dev dependency):
// a version with HEAD's own lockfile runs with what is installed all the same
const heads = new Map();
const git = (dir, args) => new Promise((done) => {
  execFile("git", ["--no-optional-locks", "-C", dir, ...args], { encoding: "buffer", maxBuffer: 256 * 1024 * 1024 }, (error, stdout) => done(error ? null : stdout));
});
async function committed(dir) {
  let head = heads.get(dir);
  if (!head || Date.now() - head.at > 500) {
    const before = head;
    const found = git(dir, ["rev-parse", "HEAD", "--show-prefix"]).then(async (out) => {
      const [sha, prefix = ""] = String(out ?? "").split("\n");
      if (!/^[0-9a-f]{40,64}$/.test(sha)) return null;
      // The same commit as at the last look: what was read of it still holds
      const was = await before?.found;
      return { sha, prefix, files: was?.sha === sha && was.prefix === prefix ? was.files : new Map() };
    });
    head = { at: Date.now(), found };
    heads.delete(dir);
    heads.set(dir, head);
    if (heads.size > 50) heads.delete(heads.keys().next().value);
  }
  const at = await head.found;
  if (!at) return null;
  return (name) => {
    if (!at.files.has(name)) at.files.set(name, git(dir, ["show", `${at.sha}:${at.prefix}${name}`]));
    return at.files.get(name);
  };
}

// A pnpm lockfile without the dev tools no page loads (TOOLING), as each
// folder of a workspace asks for them and as its catalogs list them. Two
// lockfiles alike without them install the same packages for the app's pages:
// one that brings in a package of its own differs further down, and isn't
const pagesLocks = new WeakMap();
export function pagesLock(lock) {
  if (pagesLocks.has(lock)) return pagesLocks.get(lock);
  const kept = [];
  let part = "", group = "", left = null;
  for (const line of String(lock).split(/\r?\n/)) {
    const deep = line.length - line.trimStart().length, name = /^\s*(?:'([^']+)'|([^\s:'][^:]*)):\s*$/.exec(line)?.slice(1).find(Boolean);
    if (line.trim() && deep === 0) part = line.trim();
    if (line.trim() && deep <= 4) group = line.trim();
    // An entry goes with the lines below it
    if (left !== null && line.trim() && deep > left) continue;
    if (line.trim()) left = null;
    const lists = (part === "catalogs:" && deep === 4) || (part === "importers:" && deep === 6 && group === "devDependencies:");
    if (lists && name && TOOLING.test(name)) { left = deep; continue; }
    kept.push(line);
  }
  // A catalog or folder left with nothing in it, and the blank lines between
  const text = kept.filter((line) => line.trim() && !/^ {4}devDependencies:\s*$/.test(line)).join("\n");
  if (typeof lock === "object") pagesLocks.set(lock, text);
  return text;
}

// Whether a folder of an old version can use what is installed there now. The
// lockfile of the manager that installed it has to be the same as HEAD's or
// as the working folder's; another manager's beside it (an app builder keeps
// bun's and npm's) may differ as long as the app asks for the same packages.
// then: its folder, or what reads a file of it by name (change-fit.mjs)
export async function samePackages(now, then) {
  const old = typeof then === "function" ? then : (name) => read(join(then, name));
  const head = await committed(now) ?? (() => null);
  const locks = await Promise.all(LOCKFILES.map(async ([name, manager]) => {
    const [a, c, b] = await Promise.all([read(join(now, name)), head(name), old(name)]);
    const alike = (now) => now && (now.equals(b) || (name === "pnpm-lock.yaml" && pagesLock(now) === pagesLock(b)));
    return { manager, has: !!(a || b || c), same: !!(b && (alike(c) || alike(a))) };
  }));
  const used = locks.filter((l) => l.has);
  if (used.every((l) => l.same)) return true;
  // A version that asks for the same packages as here but the dev tools
  // added since (Vibegarden itself, a builder's own plugins), which its
  // code never loads, runs on the packages installed now. Every version of
  // a Lovable project from before Vibegarden is one, and would otherwise
  // need an install of its own
  if (await fewerWants(old, [head("package.json"), read(join(now, "package.json"))])) return true;
  const by = await packageManager(now), own = used.filter((l) => l.manager === by);
  if (!own.length || !own.every((l) => l.same)) return false;
  const asked = JSON.stringify(wants(await manifest(old("package.json"))));
  for (const mine of [head("package.json"), read(join(now, "package.json"))]) {
    try { if (JSON.stringify(wants(await manifest(mine))) === asked) return true; } catch {}
  }
  return false;
}

// The version's package.json asks for the same packages with the same
// ranges as one here, overrides and resolutions alike, once the dev tools
// its code never loads are left out of both (Vibegarden, at whatever range,
// and a builder's own plugins), and the two differ in such tools alone
const ADDED_TOOL = /^(?:vibegarden|lovable-tagger|@lovable\.dev\/.+)$/;
const ASKS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
const asks = (pkg) => Object.assign({}, ...ASKS.map((part) => pkg[part] ?? {}));
const pins = (pkg) => JSON.stringify([pkg.overrides, pkg.resolutions, pkg.pnpm]);
const untooled = (all) => JSON.stringify(Object.entries(all).filter(([name]) => !ADDED_TOOL.test(name)).sort(([a], [b]) => (a < b ? -1 : 1)));
async function fewerWants(old, mine) {
  let then;
  try { then = await manifest(old("package.json")); } catch { return false; }
  const wanted = asks(then);
  for (const text of mine) {
    try {
      const pkg = await manifest(text), here = asks(pkg);
      if (pins(pkg) === pins(then) && untooled(here) === untooled(wanted) && JSON.stringify(here) !== JSON.stringify(wanted)) return true;
    } catch {}
  }
  return false;
}

// The node_modules a folder's code resolves from: its own, else the nearest
// above it, as Node looks. A builder's sandbox can keep the packages outside
// the project (Lovable: /node_modules above /dev-server), and a copy of a
// version elsewhere would find none. A node_modules with nothing but
// dot-folders (Vite's .vite cache, made in the project all the same) holds
// no packages and is passed over
export async function nearestModules(dir) {
  for (let at = resolve(dir); ; at = dirname(at)) {
    const modules = join(at, "node_modules");
    const entries = await readdir(modules).catch(() => null);
    if (entries?.some((name) => !name.startsWith("."))) return modules;
    if (dirname(at) === at) return join(resolve(dir), "node_modules");
  }
}

// Whether an old version whose lockfile isn't the one installed here may run
// on what is installed here all the same: every package its package.json asks
// for is installed here at a version in the range it asks for, with the same
// overrides and resolutions. Its packages may differ from those it ran with
// (the page says so: LOOSE_PACKAGES), as an install from its package.json
// alone may give. Only for a version whose change didn't change its packages
// (near: change-copy.mjs). A dev dependency that is a test, lint, format or
// type tool (TOOLING) is never loaded by a page, and is passed over. now: the
// folder here, or a set installed for another version (createPackages:
// near); then: as samePackages
const TOOLING = /^(?:playwright(?:-core)?|@playwright\/.+|vitest|@vitest\/.+|jest(?:-.+)?|@jest\/.+|ts-jest|cypress|@testing-library\/.+|happy-dom|jsdom|msw|eslint(?:-.+)?|@eslint\/.+|@eslint-community\/.+|@typescript-eslint\/.+|typescript-eslint|prettier(?:-.+)?|@ianvs\/prettier-.+|stylelint(?:-.+)?|@types\/.+|typescript|knip|husky|lint-staged|commitlint|@commitlint\/.+|cspell|@changesets\/.+|globals|storybook|@storybook\/.+)$/;
export async function nearPackages(now, then) {
  const old = typeof then === "function" ? then : (name) => read(join(then, name));
  let pkg, here;
  try { [pkg, here] = await Promise.all([manifest(old("package.json")), manifest(read(join(now, "package.json")))]); } catch { return false; }
  if (pins(pkg) !== pins(here)) return false;
  const modules = await nearestModules(now);
  const asked = { ...pkg.dependencies, ...Object.fromEntries(Object.entries(pkg.devDependencies ?? {}).filter(([name]) => !TOOLING.test(name))) };
  for (const [name, range] of Object.entries(asked)) {
    if (!/^(?:@[\w.-]+\/)?[\w.-]+$/.test(name)) return false;
    const version = await manifest(read(join(modules, name, "package.json"))).then((p) => p.version, () => null);
    if (typeof version !== "string" || !satisfies(version, range)) return false;
  }
  return true;
}

// Whether a version is in a range as package.json writes one: x-ranges, ^,
// ~, comparisons, hyphens and ||. A prerelease only where named exactly; a
// range of another kind (a tag, a URL, an alias) never
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
export function satisfies(version, range) {
  const v = SEMVER.exec(version);
  if (!v || typeof range !== "string") return false;
  const have = [+v[1], +v[2], +v[3]], pre = v[4] ?? null;
  const order = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  const one = (text) => {
    const m = /^(\^|~|>=|<=|>|<|=)?v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-([0-9A-Za-z.-]+))?$/.exec(text);
    if (!m) return false;
    const op = m[1] ?? "", parts = [m[2], m[3], m[4]].map((p) => (p === undefined || /[xX*]/.test(p) ? null : +p));
    const given = parts.findIndex((p) => p === null), n = given < 0 ? 3 : given;
    if (m[5] || pre) return !!m[5] && !!pre && (op === "" || op === "=") && n === 3 && order(have, parts) === 0 && m[5] === pre;
    const low = parts.map((p) => p ?? 0), up = (i) => [...low.slice(0, i), low[i] + 1, 0, 0].slice(0, 3);
    const between = (from, to) => order(have, from) >= 0 && (!to || order(have, to) < 0);
    if (n === 0) return op === "" || op === "=" || op === ">=" || op === "<=";
    if (op === "^") { const first = low.slice(0, n).findIndex((p) => p > 0); return between(low, up(first < 0 ? n - 1 : first)); }
    if (op === "~") return between(low, up(n >= 2 ? 1 : 0));
    if (op === ">=") return order(have, low) >= 0;
    if (op === ">") return n === 3 ? order(have, low) > 0 : order(have, up(n - 1)) >= 0;
    if (op === "<") return order(have, low) < 0;
    if (op === "<=") return n === 3 ? order(have, low) <= 0 : order(have, up(n - 1)) < 0;
    return n === 3 ? order(have, low) === 0 : between(low, up(n - 1));
  };
  return range.split("||").some((part) => {
    const text = part.trim();
    if (text === "" || text === "latest") return !pre;
    const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(text);
    const all = hyphen ? [`>=${hyphen[1]}`, `<=${hyphen[2]}`] : text.replace(/(>=|<=|>|<|=|\^|~)\s+/g, "$1").split(/\s+/);
    return all.every(one);
  });
}

const INSTALL = {
  npm: ["ci", "--ignore-scripts", "--include=dev", "--no-audit", "--no-fund", "--prefer-offline", "--fetch-retries=1"],
  pnpm: ["install", "--frozen-lockfile", "--ignore-scripts", "--prod=false", "--prefer-offline"],
  yarn: ["install", "--frozen-lockfile", "--ignore-scripts", "--production=false", "--non-interactive", "--prefer-offline"],
  berry: ["install", "--immutable"],
  bun: ["install", "--frozen-lockfile", "--ignore-scripts"],
};
// From package.json, with the lockfile as a hint only, where the two don't
// agree. It runs in the kept folder, so what a manager writes stays there
const LOOSE = {
  npm: ["install", "--no-save", "--ignore-scripts", "--include=dev", "--legacy-peer-deps", "--no-audit", "--no-fund", "--prefer-offline", "--fetch-retries=1"],
  pnpm: ["install", "--no-frozen-lockfile", "--ignore-scripts", "--prod=false", "--prefer-offline"],
  yarn: ["install", "--pure-lockfile", "--ignore-scripts", "--production=false", "--non-interactive", "--prefer-offline"],
  berry: ["install", "--no-immutable"],
  bun: ["install", "--no-save", "--ignore-scripts"],
};
// The lockfile and package.json of one version don't agree, or the lockfile is broken or too old for the manager here
const UNLIKE = /\bEUSAGE\b|package-lock\.json (?:or npm-shrinkwrap\.json )?are in sync|ERR_PNPM_OUTDATED_LOCKFILE|ERR_PNPM_BROKEN_LOCKFILE|ERR_PNPM_LOCKFILE_BREAKING_CHANGE|lockfile needs to be updated|YN0028|lockfile had changes/;
// What a manager reads beside the two
const BESIDE = [".npmrc", ".yarnrc", ".yarnrc.yml", ".yarn/releases", ".yarn/plugins", ".yarn/patches", "bunfig.toml", "pnpm-workspace.yaml", "patches"];

// The last line a manager said that says what went wrong, without the lines
// that only point at a log, colours or a registry's credentials
export function lastWords(said) {
  const lines = String(said ?? "").replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, "").split(/\r?\n|\r/)
    .map((line) => line.replace(/\/\/[^\/\s:@]+:[^\/\s@]+@/g, "//").trim())
    .filter((line) => /[a-z]{3}/i.test(line) && !/complete log of this run|full report see|debug[-.\w]*\.log|^at \S|^(?:npm (?:error|ERR!)|error|ERR!?)\s*:?$/i.test(line));
  const line = lines.findLast((l) => /\berr(?:or)?\b|ERR_|ERR!|\bE[A-Z]{4,}\b|fail|not found|cannot|can[’']t|couldn[’']t|unable|denied|refused|timed? ?out|\bYN\d{4}\b/i.test(l)) ?? lines.at(-1) ?? "";
  return line.length > 300 ? `${line.slice(0, 299)}…` : line;
}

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

// The package.json of every folder of a version, by its path from the top:
// what a workspace is installed from beside its lockfile. Each manager takes
// those its own globs name
export async function manifestsUnder(dir) {
  const found = [];
  const look = async (folder) => {
    for (const entry of await readdir(join(dir, folder), { withFileTypes: true }).catch(() => [])) {
      if (entry.isDirectory() && entry.name !== "node_modules" && entry.name !== ".git") await look(join(folder, entry.name));
      else if (entry.isFile() && entry.name === "package.json" && folder) found.push(join(folder, entry.name));
    }
  };
  await look("");
  return found.sort();
}
const LOCAL = /^(?:file|link|portal|workspace):/, APART = /^(?:file|portal):/;
const asksBy = (pkg, kind) => wants(pkg).slice(0, 4).flat().some(([, v]) => kind.test(v));

// start: what runs a manager (a test gives its own). installed(): the
// node_modules the person installed, for what only a package's own script makes
export function createPackages(out, { installed = async () => null, has = onPath, start = keptProcess, room = ROOM } = {}) {
  const root = join(out, "packages");
  // key → { dir, users, at, ready }: the sets this garden has used. A folder
  // is named for what it was installed from alone, so the next garden, or
  // another on the same output folder, finds it there
  const sets = new Map(), failed = new Map();

  // The installs that can't succeed however often they are tried, kept for a
  // day so the next garden doesn't pay for each again. Beside the packages
  // folder. One that may work next time is never written
  const known = join(out, "packages-failed.json");
  const kept = async () => {
    const all = await readFile(known, "utf8").then(JSON.parse).catch(() => null);
    return Object.entries(all && typeof all === "object" && !Array.isArray(all) ? all : {})
      .filter(([, e]) => typeof e?.reason === "string" && Number.isFinite(e.at) && Date.now() - e.at < DAY);
  };
  const recalled = (async () => {
    for (const [key, { reason, at, detail }] of await kept()) failed.set(key, { error: no(reason, false, typeof detail === "string" ? detail : ""), at });
  })();
  let saving = Promise.resolve();
  const remember = (key, error, at) => (saving = saving.then(async () => {
    // Another garden with the same output folder may have written since
    const all = { ...Object.fromEntries(await kept()), [key]: { reason: error.message, at, ...(error.why.detail ? { detail: error.why.detail } : {}) } };
    await mkdir(dirname(known), { recursive: true });
    await writeWhole(known, JSON.stringify(all), { mode: 0o600 });
  }).catch(() => {}));

  // One garden at a time installs, takes up or removes a set: whoever made
  // <name>.lock beside it, kept fresh while held. One left by a garden that
  // ended is taken over. wait: false gives null where another holds it
  const touch = (file) => { const now = new Date(); return utimes(file, now, now).catch(() => {}); };
  async function guard(name, { signal, wait = true } = {}) {
    const file = join(root, `${name}.lock`);
    await mkdir(root, { recursive: true, mode: 0o700 });
    for (;;) {
      signal?.throwIfAborted();
      const made = await open(file, "wx", 0o600).catch((error) => { if (error.code === "EEXIST") return null; throw error; });
      if (made) {
        await made.close();
        const beat = setInterval(() => touch(file), BEAT);
        beat.unref?.();
        return async () => { clearInterval(beat); await rm(file, { force: true }).catch(() => {}); };
      }
      const at = await modified(file);
      if (at !== null && Date.now() - at > LEFT) { await rm(file, { force: true }).catch(() => {}); continue; }
      if (!wait) return null;
      await new Promise((done) => {
        const timer = setTimeout(done, 250);
        signal?.addEventListener("abort", () => { clearTimeout(timer); done(); }, { once: true });
      });
    }
  }
  // The sets this garden is using say so to the others, by their mark's
  // time. mine: the time this garden gave it, so another's is told from it
  const stamp = (set) => { const now = new Date(); set.mine = now.getTime(); return utimes(join(set.dir, MARK), now, now).catch(() => {}); };
  let beat = null;
  const pulse = () => {
    const busy = [...sets.values()].filter((s) => s.users && s.whole);
    if (!busy.length) { clearInterval(beat); beat = null; return; }
    for (const set of busy) stamp(set);
    beat ??= setInterval(pulse, BEAT);
    beat.unref?.();
  };

  // What is on disk beyond the newest few, or unused for two weeks, or past
  // the room the sets may take (the oldest used first), goes: a set no
  // garden is using, and what a removal or a garden that ended left.
  // It runs when a set is let go of, never when the garden starts: the scan
  // has the disk then
  let tidying = Promise.resolve();
  const tidy = (most = KEEP) => (tidying = tidying.then(() => sweep(most)).catch(() => {}));
  const linked = (manager) => manager === "pnpm";
  async function sweep(most) {
    const now = Date.now(), idle = [], busy = [];
    // In use, and kept, of each kind: linked from a store, or copied
    const held = { true: 0, false: 0 }, kept = { true: 0, false: 0 }, keep = { true: most === KEEP ? KEEP_LINKED : most, false: most };
    for (const set of sets.values()) if (set.users) held[linked(set.manager)]++;
    for (const name of await readdir(root).catch(() => [])) {
      const path = join(root, name);
      if (name.endsWith(".lock")) { if (now - (await modified(path) ?? now) > DAY) await rm(path, { force: true }).catch(() => {}); continue; }
      if (name.includes(".gone-")) { if (now - (await modified(path) ?? now) > LEFT) await rm(path, { recursive: true, force: true }).catch(() => {}); continue; }
      const own = sets.get(name);
      if (own?.users) { busy.push(name); continue; }
      const used = await modified(join(path, MARK)), mine = !!own && used !== null && Math.abs(used - own.mine) < 5;
      const at = mine ? own.at : used ?? await modified(path);
      if (at === null) continue;
      // Another garden's, in use or only just let go of
      const made = await readFile(join(path, MARK), "utf8").then(JSON.parse).catch(() => null);
      const kind = linked(made?.manager);
      if (!mine && now - at < LEFT) { held[kind]++; busy.push(name); continue; }
      idle.push({ name, path, used, at, kind });
    }
    // The sets in use take their room first; once one more doesn't fit,
    // it and every one used before it go
    const sizes = await measured(out, [...busy, ...idle.map((set) => set.name)]);
    let taken = 0, fits = true;
    for (const name of busy) taken += sizes[name] ?? 0;
    idle.sort((a, b) => b.at - a.at);
    for (const { name, path, used, at, kind } of idle) {
      fits &&= taken + (sizes[name] ?? 0) <= room;
      if (fits && kept[kind] < keep[kind] - held[kind] && now - at < UNUSED) { kept[kind]++; taken += sizes[name] ?? 0; continue; }
      const unlock = await guard(name, { wait: false }).catch(() => null);
      if (!unlock) continue;
      try {
        // Taken up while this waited, by another garden or by this one
        if (await modified(join(path, MARK)) !== used || sets.get(name)?.users) continue;
        sets.delete(name);
        const gone = join(root, `${name}.gone-${randomBytes(4).toString("hex")}`);
        await rename(path, gone);
        await touch(gone);
        await rm(gone, { recursive: true, force: true }).catch(() => {});
      } catch {} finally { await unlock(); }
    }
  }

  // command: the manager, or what runs it through npx
  async function run(dir, command, args, { signal, quiet }) {
    const { NODE_ENV: _, ...env } = process.env;
    const { child, exited, end } = start(command[0], [...command.slice(1), ...args], {
      cwd: dir, quiet, heard: true,
      env: { ...env, CI: "1", npm_config_ignore_scripts: "true", YARN_ENABLE_SCRIPTS: "false", YARN_NODE_LINKER: "node-modules" },
    });
    // Its first words and its last: npm says what is wrong at the top, and under
    // it every package the lockfile lacks, hundreds of lines on some
    let first = "", said = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => {
      const text = String(chunk), room = 4000 - first.length;
      first += text.slice(0, room);
      said = (said + text.slice(room)).slice(-20_000);
    });
    const timer = setTimeout(end, LONGEST);
    signal.addEventListener("abort", end, { once: true });
    try {
      const { code } = await exited;
      signal.throwIfAborted();
      return { code, said: first + said };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", end);
    }
  }
  // → whether they were installed from package.json, the lockfile being out
  // of step with it
  async function install(dir, from, { name, manager, lock: text, members = [] }, options) {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const disk = await statfs(dir).catch(() => null);
    if (disk && disk.bavail * disk.bsize < FREE) throw no("There is too little disk space to install this version’s packages.", true);
    for (const file of ["package.json", name, ...BESIDE]) {
      if (await stat(join(from, file)).catch(() => null)) await cp(join(from, file), join(dir, file), { recursive: true });
    }
    // A workspace's other folders, each as its package.json alone
    for (const file of members) { await mkdir(dirname(join(dir, file)), { recursive: true }); await cp(join(from, file), join(dir, file)); }
    const by = manager === "yarn" && /^__metadata:/m.test(String(text)) ? "berry" : manager;
    let command = [manager];
    let done = await run(dir, command, INSTALL[by], options), loose = false;
    if (wontStart({ code: done.code, tail: done.said })) {
      command = await starting(dir, manager, options) ?? command;
      if (command[0] !== manager) done = await run(dir, command, INSTALL[by], options);
    }
    if (done.code !== 0 && UNLIKE.test(done.said)) {
      loose = true;
      done = await run(dir, command, LOOSE[by], options);
    }
    if (done.code !== 0) throw no(FAILED, true, lastWords(done.said));
    if (!await stat(join(dir, "node_modules")).catch(() => null)) throw no(FAILED);
    return loose;
  }
  // The manager on PATH stopped before it began (corepack's shim can't start
  // pnpm 12): null where it does start after all, else the version the
  // package.json pins, run through npx, as init does. Where neither starts,
  // the set fails with what was tried, and never the manager's stack
  async function starting(dir, manager, options) {
    if ((await run(dir, [manager], ["--version"], options)).code === 0) return null;
    const pin = pinOf((await manifest(read(join(dir, "package.json"))).catch(() => ({}))).packageManager);
    const npx = pin?.manager === manager ? throughNpx(pin) : null;
    if (npx && (await run(dir, npx, ["--version"], options)).code === 0) return npx;
    throw no(FAILED, true, `The package manager ${manager} couldn’t start here: ${manager} --version failed${npx ? `, and so did ${[...npx, "--version"].join(" ")}` : ""}.`);
  }
  // The set on disk where it is whole, else installed now: one garden at a
  // time, so a second waits and then finds the first's
  async function ready(set, from, found, options) {
    const unlock = await guard(set.key, options);
    try {
      const mark = join(set.dir, MARK);
      const made = await readFile(mark, "utf8").then(JSON.parse).catch(() => null);
      if (made && typeof made === "object" && await stat(join(set.dir, "node_modules")).catch(() => null)) {
        set.loose = made.loose === true;
        set.workspace = made.workspace === true;
        set.manager = made.manager ?? null;
      } else {
        // Taken up as near enough (near), never installed for
        if (!found) throw new Error("The set is no longer whole.");
        await rm(set.dir, { recursive: true, force: true });
        try {
          set.loose = await install(set.dir, from, found, options);
          set.manager = found.manager;
          set.workspace = !!found.members;
          // macOS checks each new program file as it is first loaded
          if (process.platform === "darwin") await shareNatives(join(set.dir, "node_modules"), join(out, "natives")).catch(() => {});
          await writeFile(mark, JSON.stringify({ loose: set.loose, manager: found.manager, ...(set.workspace ? { workspace: true } : {}) }), { mode: 0o600 });
        } catch (error) {
          await rm(set.dir, { recursive: true, force: true }).catch(() => {});
          throw error;
        }
      }
      const own = await installed();
      if (own) await borrowBuilt(join(set.dir, "node_modules"), own).catch(() => {});
      await stamp(set);
      set.whole = true;
      pulse();
    } finally { await unlock(); }
  }

  // The folder's node_modules as that version had them, until release().
  // loose: they came from its package.json, not its lockfile to the letter
  async function take(from, options) {
    const pkg = await manifest(read(join(from, "package.json")));
    const workspace = workspaceFolders(await read(join(from, "pnpm-workspace.yaml")));
    // A workspace is installed whole, from the package.json of each of its
    // folders: its own packages are links between those, which the version's
    // copy leads to its own code (placeAll). A folder named by its path is
    // copied in by the manager as it installs, code and all, so not that
    const members = pkg.workspaces || workspace ? await manifestsUnder(from) : null;
    const all = members ? [pkg, ...await Promise.all(members.map((file) => manifest(read(join(from, file))).catch(() => ({}))))] : [pkg];
    if (all.some((one) => asksBy(one, members ? APART : LOCAL))) throw no("This version’s packages include folders of its own, which can’t be installed apart from it.");
    const locks = [];
    for (const [name, manager] of LOCKFILES) {
      const lock = await read(join(from, name));
      if (lock) locks.push({ name, manager, lock, ...(members ? { members, asks: all.slice(1).map((one, i) => [members[i], one.name, wants(one)]) } : {}) });
    }
    if (!locks.length) throw no("This version has no lockfile to install its packages from.");
    const here = locks.filter((l) => has(l.manager));
    if (!here.length) throw no(`This version’s packages need ${locks[0].manager}, which isn’t on this computer.`, true);
    const first = await packageManager(from, { has });
    here.sort((a, b) => (b.manager === first) - (a.manager === first));
    let unlike = null;
    for (const lock of here) {
      try { return await one(from, pkg, lock, options); } catch (error) {
        // Another manager's lockfile beside it may be the one that installs
        if (error.why?.retry !== false) throw error;
        unlike ??= error;
      }
    }
    throw unlike;
  }
  async function one(from, pkg, lock, options) {
    const beside = await Promise.all([".npmrc", "pnpm-workspace.yaml"].map((file) => read(join(from, file)).then((b) => String(b ?? ""))));
    // What decides the folder's contents, and nothing of who installs it
    const key = digest(["2", lock.name, digest(lock.lock), wants(pkg), beside, ...(lock.asks ? [lock.asks] : [])]).slice(0, 24);
    await recalled;
    const before = failed.get(key);
    // The index leaves one that failed for a while; a person asking doesn't wait
    if (before && (!before.error.why.retry || (options.quiet && Date.now() - before.at < AGAIN))) throw before.error;
    try { return await hold(key, from, lock, options); } catch (error) {
      if (error.why) {
        const at = Date.now();
        failed.set(key, { error, at });
        if (error.why.retry === false) await remember(key, error, at);
      }
      throw error;
    }
  }
  // A set taken up until release(), installed first where it isn't whole
  // (lock: what from; null, never: it is given up instead)
  async function hold(key, from, lock, options) {
    let set = sets.get(key);
    if (!set) sets.set(key, set = { key, dir: join(root, key), users: 0, at: Date.now(), mine: 0, whole: false, loose: false });
    // One nobody here is using is looked at again: the output folder may have
    // been cleared under it (a reset), or another garden may have removed it
    if (!set.users) { set.whole = false; set.ready = ready(set, from, lock, options); }
    set.users++;
    let held = true;
    const release = async () => {
      if (!held) return;
      held = false;
      set.users--;
      set.at = Date.now();
      if (!set.users) await stamp(set);
      pulse();
      await tidy();
    };
    try { await set.ready; } catch (error) {
      held = false;
      set.users--;
      if (sets.get(key) === set) sets.delete(key);
      throw error;
    }
    return { modules: join(set.dir, "node_modules"), dir: set.dir, loose: set.loose, manager: set.manager, workspace: !!set.workspace, release };
  }
  // A set already installed here, the newest first, whose packages are in
  // every range the folder's package.json asks for (nearPackages): taken up
  // as take() gives one, loose, with nothing installed. null where none is
  // A workspace's says nothing at its top of what its apps ask for: never near
  async function near(from, options = {}) {
    if ((await manifest(read(join(from, "package.json"))).catch(() => ({}))).workspaces || workspaceFolders(await read(join(from, "pnpm-workspace.yaml")))) return null;
    const whole = [];
    for (const key of await readdir(root).catch(() => [])) {
      if (!/^[0-9a-f]{24}$/.test(key)) continue;
      const at = await modified(join(root, key, MARK));
      if (at !== null) whole.push({ key, at });
    }
    for (const { key } of whole.sort((a, b) => b.at - a.at)) {
      if ((await manifest(read(join(root, key, MARK))).catch(() => ({}))).workspace) continue;
      if (!await nearPackages(join(root, key), from)) continue;
      const taken = await hold(key, from, null, options).catch(() => null);
      if (taken) return { ...taken, loose: true };
    }
    return null;
  }
  // clear: what the garden does when it has been idle or ends. The newest few
  // sets stay for the next one. sweep: the same, for a caller to run when it
  // suits (after the tree is out)
  return { take, near, clear: () => tidy(), sweep: () => tidy() };
}
