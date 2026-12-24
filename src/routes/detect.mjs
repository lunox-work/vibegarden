// Which app in the repository, and which frameworks route it, read from
// package.json dependencies. In a monorepo the app is the first workspace,
// in sorted path order, with a framework dependency
import * as disk from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { byCodeUnit } from "./files.mjs";

// Adapter name → the dependencies that mean it applies
const FRAMEWORKS = [
  ["next", ["next"]],
  ["react-router-framework", ["@react-router/dev", "@remix-run/dev"]],
  ["tanstack", ["@tanstack/react-router", "@tanstack/solid-router", "@tanstack/react-start", "@tanstack/solid-start"]],
  ["sveltekit", ["@sveltejs/kit"]],
  ["nuxt", ["nuxt"]],
  ["astro", ["astro"]],
  ["router-code", ["react-router-dom", "react-router", "vue-router"]],
];

async function packageOf(dir, { readFile }) {
  try { return JSON.parse(await readFile(join(dir, "package.json"), "utf8")); } catch { return null; }
}

function frameworksOf(pkg) {
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies, ...pkg?.peerDependencies };
  return FRAMEWORKS.filter(([, names]) => names.some((name) => Object.hasOwn(deps, name))).map(([name]) => name);
}

// Workspace folders named in package.json or pnpm-workspace.yaml, "dir"
// and "dir/*" forms only; apps/* and packages/* when none are named
async function workspaceDirs(repo, pkg, { readFile, readdir }) {
  let patterns = Array.isArray(pkg?.workspaces) ? pkg.workspaces : pkg?.workspaces?.packages ?? [];
  try {
    const yaml = await readFile(join(repo, "pnpm-workspace.yaml"), "utf8");
    patterns = [...patterns, ...[...yaml.matchAll(/^\s*-\s*["']?([^"'\s#]+)["']?/gm)].map((m) => m[1])];
  } catch { /* no pnpm workspace */ }
  if (!patterns.length) patterns = ["apps/*", "packages/*"];
  const dirs = [];
  for (const pattern of patterns) {
    if (pattern.startsWith("!")) continue;
    const base = pattern.replace(/\/\*{1,2}$/, "");
    if (base === pattern) { dirs.push(join(repo, base)); continue; }
    try {
      const entries = (await readdir(join(repo, base), { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort(byCodeUnit);
      for (const name of entries) dirs.push(join(repo, base, name));
    } catch { /* missing folder */ }
  }
  return [...new Set(dirs)].sort(byCodeUnit);
}

// A web app without a router library still has a bundler
const WEB_BUNDLERS = ["vite", "webpack", "parcel", "react-scripts", "@rsbuild/core", "@rspack/core"];
const hasBundler = (pkg) => WEB_BUNDLERS.some((name) => Object.hasOwn({ ...pkg?.dependencies, ...pkg?.devDependencies }, name));

// fs: where the files are read from, the disk unless a version is read from
// git (readFile, readdir and stat as node:fs/promises has them)
export async function findApp(repo, app = null, fs = disk) {
  const { stat } = fs, packageJson = (dir) => packageOf(dir, fs);
  const describe = async (dir) => ({ dir, rel: relative(repo, dir).split(sep).join("/"), frameworks: frameworksOf(await packageJson(dir)) });
  if (app) {
    const dir = resolve(repo, app);
    if (!(await stat(dir).then((s) => s.isDirectory(), () => false))) throw new Error(`--app ${app} is not a folder in the repository`);
    return describe(dir);
  }
  const root = await describe(repo);
  if (root.frameworks.length) return root;
  const workspaces = await workspaceDirs(repo, await packageJson(repo), fs);
  for (const dir of workspaces) {
    const candidate = await describe(dir);
    if (candidate.frameworks.length) return candidate;
  }
  if (hasBundler(await packageJson(repo))) return root;
  for (const dir of workspaces) if (hasBundler(await packageJson(dir))) return describe(dir);
  return root;
}
