// Whether a version can be opened here, told from its package.json and
// lockfiles alone, before a folder is made or a server started for it. The
// index takes only what can be compared (visual-history.mjs), and most of an old
// history often can't: it ran with other packages.
// Spec: docs/specs/2026-12-16-loaded-only-design.md
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { nearPackages, samePackages, workspaceFolders } from "./change-packages.mjs";
import { LOCKFILES } from "./suite-paths.mjs";

const exec = promisify(execFile);
// Said to the person, each with what follows from it (docs/words.md)
export const OTHER_PACKAGES = "This version of the app needs other packages than the ones installed now, so the garden can’t run it.";
const CAN = { reason: null, installs: false };
export const NO_DEV = "This version of the app has no dev script that starts Vite, Next, Astro or Nuxt, so the garden can’t run it.";
// What stands before the command and only sets its environment: PORT=3000,
// cross-env NODE_ENV=x, dotenv -e .env.local --. Not a command run first (a
// migration, say), which an old version must never run here
const SETS = /^\s*(?:(?:cross-env(?:-shell)?|env)\s+(?=\S+=)|dotenv(?:x\s+run)?(?:\s+-[efc]\s+\S+|\s+--?[\w-]+(?:=\S+)?(?=\s))*\s+--\s+|[A-Za-z_]\w*=(?:"[^"`]*"|'[^']*'|[^\s"'`();&|]*)\s+)/;
const COMMAND = /^\s*(?:(next|vite|astro)(?=\s|$)|(?:(nuxt)|nuxi)\s+dev(?=\s|$)|(?:react-router\s+dev|remix\s+vite:dev)(?=\s|$))/;
// What its dev command runs: "vite", "next", "astro", "nuxt", or undefined. React
// Router's own command is Vite with its options
export function devOf(pkg) {
  let script = pkg?.scripts?.dev ?? "";
  if (typeof script !== "string") return undefined;
  if (script.includes("$(")) return undefined;
  for (let rest; (rest = script.replace(SETS, "")) !== script;) script = rest;
  const found = COMMAND.exec(script);
  return found ? found[1] ?? found[2] ?? (/\bnuxi\b/.test(found[0]) ? "nuxt" : "vite") : undefined;
}

// packages: whether a version's own may be installed (change-packages.mjs),
// so that others than those here don't stop it: it then installs them first
export function createFit({ repo, app, out, packages = false }) {
  const folders = [...new Set(["", app ?? ""])], at = (folder, name) => (folder ? `${folder.replace(/\/$/, "")}/${name}` : name);
  const files = folders.flatMap((folder) => ["package.json", "pnpm-workspace.yaml", ...LOCKFILES.map(([name]) => name)].map((name) => at(folder, name)));
  const blobs = new Map(), known = new Map(), texts = new Map();
  // Those files of a version → their blobs, with what is laid over it
  async function blobsOf(version) {
    if (!blobs.has(version.key)) {
      const { stdout } = await exec("git", ["-C", repo, "ls-tree", "-z", version.rev, "--", ...files]);
      const has = new Map(stdout.split("\0").filter(Boolean).map((line) => [line.slice(line.indexOf("\t") + 1), { blob: line.split(/[ \t]/)[2] }]));
      for (const file of files) if (Object.hasOwn(version.files ?? {}, file)) version.files[file] === null ? has.delete(file) : has.set(file, { blob: version.files[file], laid: true });
      blobs.set(version.key, has);
    }
    return blobs.get(version.key);
  }
  function textOf(entry) {
    if (!entry) return null;
    if (!texts.has(entry.blob)) {
      const read = entry.laid ? readFile(join(out, "changes", "blobs", entry.blob)) : exec("git", ["-C", repo, "cat-file", "blob", entry.blob], { encoding: "buffer", maxBuffer: 256e6 }).then(({ stdout }) => stdout);
      texts.set(entry.blob, read);
      read.catch(() => texts.delete(entry.blob));
    }
    return texts.get(entry.blob);
  }
  // A workspace is installed with every app in it, which can be gigabytes.
  // then: a file at the repository's top, where a workspace says it is one
  async function isWorkspace(then) {
    let pkg = null;
    try { pkg = JSON.parse(String(await then("package.json"))); } catch {}
    return !!pkg?.workspaces || workspaceFolders(await then("pnpm-workspace.yaml"));
  }
  async function judge(has, near) {
    const pkg = await textOf(has.get(at(app ?? "", "package.json")));
    let dev;
    try { dev = devOf(JSON.parse(String(pkg))); } catch {}
    if (!dev) return { reason: NO_DEV, installs: false };
    for (const folder of folders) {
      const then = (name) => textOf(has.get(at(folder, name)));
      // Near enough: it runs on those installed here (change-copy.mjs)
      if (!await samePackages(join(repo, folder), then) && !(near && await nearPackages(join(repo, folder), then))) return { reason: packages ? null : OTHER_PACKAGES, installs: packages, ...(packages && await isWorkspace((name) => textOf(has.get(name))) ? { whole: true } : {}) };
    }
    return CAN;
  }
  // reason: why it can't be opened, or null: it can, or only trying will tell.
  // installs: whether its own packages are installed for it. whole: they are a
  // workspace's, so only for a comparison somebody opens (visual-history.mjs).
  // setup: the packages here now (setupPrint). Versions alike in these files
  // are judged once
  return async function fit(version, setup) {
    try {
      const has = await blobsOf(version), key = JSON.stringify([setup, !!version.near, files.map((file) => has.get(file)?.blob ?? null)]);
      if (!known.has(key)) {
        const asked = judge(has, !!version.near);
        known.set(key, asked);
        asked.catch(() => known.delete(key));
      }
      return await known.get(key);
    } catch { return CAN; }
  };
}
