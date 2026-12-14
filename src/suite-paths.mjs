// Where an app's files are: its suite in the app, its output outside it
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

// The output folder: named after the repository, and for an app below its
// root after the app's place in it too (shop-apps-web), so two apps in one
// monorepo keep their pictures apart
export const defaultOut = (repo, app = null) => join(homedir(), ".vibegarden", basename(resolve(repo)) + (app ? `-${app.split(/[\\/]+/).filter(Boolean).join("-")}` : ""));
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
export const isDir = (path) => stat(path).then((s) => s.isDirectory(), () => false);
// app: the app's folder in the repository ("apps/web"), whose own
// .vibegarden folder comes first; then the repository's
export async function suitePaths(repo, out, tests = null, app = null) {
  let folder = join(repo, app ?? "", ".vibegarden");
  for (const dir of [...new Set([join(repo, app ?? ""), repo])]) {
    const current = join(dir, ".vibegarden"), old = join(dir, ".flow-tree");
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
    if (await stat(join(at, ".git")).then(() => true, () => false)) return { repo: at, app: relative(at, app) || null };
    if (dirname(at) === at) return { repo: app, app: null };
  }
}
