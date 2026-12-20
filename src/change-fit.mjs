// Whether a version can be opened here, told from its package.json and
// lockfiles alone, before a folder is made or a server started for it. The
// index takes only what can be compared (visual-history.mjs), and most of an old
// history often can't: it ran with other packages.
// Spec: docs/specs/2026-12-16-loaded-only-design.md
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { nearPackages, samePackages } from "./change-packages.mjs";
import { LOCKFILES } from "./suite-paths.mjs";

const exec = promisify(execFile);
// Said to the person, each with what follows from it (docs/words.md)
export const OTHER_PACKAGES = "This version of the app needs other packages than the ones installed now, so the garden can’t run it.";
const CAN = { reason: null, installs: false };
export const NO_DEV = "This version of the app has no dev script that starts Vite or Next, so the garden can’t run it.";
// What its dev command runs: "vite", "next", or undefined
export const devOf = (pkg) => /^\s*(vite|next)(?=\s|$)/.exec(pkg?.scripts?.dev ?? "")?.[1];

// packages: whether a version's own may be installed (change-packages.mjs),
// so that others than those here don't stop it: it then installs them first
export function createFit({ repo, app, out, packages = false }) {
  const folders = [...new Set(["", app ?? ""])], at = (folder, name) => (folder ? `${folder.replace(/\/$/, "")}/${name}` : name);
  const files = folders.flatMap((folder) => ["package.json", ...LOCKFILES.map(([name]) => name)].map((name) => at(folder, name)));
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
  async function judge(has, near) {
    const pkg = await textOf(has.get(at(app ?? "", "package.json")));
    let dev;
    try { dev = devOf(JSON.parse(String(pkg))); } catch {}
    if (!dev) return { reason: NO_DEV, installs: false };
    for (const folder of folders) {
      const then = (name) => textOf(has.get(at(folder, name)));
      // Near enough: it runs on those installed here (change-copy.mjs)
      if (!await samePackages(join(repo, folder), then) && !(near && await nearPackages(join(repo, folder), then))) return { reason: packages ? null : OTHER_PACKAGES, installs: packages };
    }
    return CAN;
  }
  // reason: why it can't be opened, or null: it can, or only trying will tell.
  // installs: whether its own packages are installed for it.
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
