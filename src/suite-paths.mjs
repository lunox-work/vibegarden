// Where an app's files are: its suite in the app, its output outside it
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";

export const defaultOut = (repo) => join(homedir(), ".vibegarden", basename(resolve(repo)));
// Output written under the old name: its history moves over once, by copy,
// the first time a run writes to the new folder. Archived clips are named
// relative to the output folder, so the whole history folder goes together
export const oldOut = (repo) => join(homedir(), ".flow-tree", basename(resolve(repo)));

// The suite: the agent's file and the user's. Both live in the app's
// .vibegarden folder when it has one, so they are reviewed and versioned with
// the app; the agent edits them there and the CLI only reads them. An app
// without one falls back to the agent's file in the output folder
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

// What runs a copy of the app on {port}, for `before --at`: Vite's or
// Next's own command, else a placeholder the agent fills in. Here so the
// change commands and the Claude Code hook share it
export const START_PLACEHOLDER = "<the app's dev command, with {port} where the port goes>";
export async function startCommand(app) {
  const names = await readdir(app).catch(() => []);
  if (names.some((n) => /^vite\.config\.[cm]?[jt]s$/.test(n))) return "npx vite --port {port} --strictPort";
  if (names.some((n) => /^next\.config\.[cm]?[jt]s$/.test(n))) return "npx next dev -p {port}";
  return START_PLACEHOLDER;
}

// The repository an app folder is in: the nearest folder above it with
// .git, else the folder itself. The garden reads the app inside it, so a
// monorepo's output is named after the repository, as the CLI's is
export async function appLocation(dir) {
  const app = resolve(dir);
  for (let at = app; ; at = dirname(at)) {
    if (await stat(join(at, ".git")).then(() => true, () => false)) return { repo: at, app: relative(at, app) || null };
    if (dirname(at) === at) return { repo: app, app: null };
  }
}
