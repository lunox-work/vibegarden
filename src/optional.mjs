// Packages only some commands need, kept out of vibegarden's dependencies so
// `npx vibegarden` fetches two packages instead of 166: Playwright for the
// browser run and sign-in, the MCP client for Lovable and Replit. Each loads
// from wherever vibegarden resolves its own packages (this repository's
// devDependencies, an app that has it installed), else from
// ~/.vibegarden/.runtime, where the first command that needs it installs it
// with npm, once. The ranges match devDependencies (a test checks).
// Not peerDependencies: npm refuses an install when an app already has an
// older Playwright, even for an optional peer
import { spawn } from "node:child_process";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const OPTIONAL = {
  playwright: { range: "^1.57.0", label: "Playwright", why: "for the browser run" },
  "@modelcontextprotocol/sdk": { range: "^1.32.2", label: "the MCP client", why: "to reach Lovable and Replit" },
};

// The dot keeps it apart from output folders, which are ~/.vibegarden/<repo>
export const runtimeDir = () => process.env.VIBEGARDEN_RUNTIME || join(homedir(), ".vibegarden", ".runtime");

export const packageOf = (specifier) => specifier.split("/").slice(0, specifier.startsWith("@") ? 2 : 1).join("/");
const exists = (path) => stat(path).then(() => true, () => false);
const stderr = (line) => process.stderr.write(`${line}\n`);

// Only the package itself being absent counts; a broken install of it, or a
// package it needs gone missing, is a real error and stays one
export function isMissing(error, name) {
  return ["ERR_MODULE_NOT_FOUND", "MODULE_NOT_FOUND"].includes(error?.code) && String(error.message).includes(`'${name}'`);
}

// A module inside the runtime folder imports for us, so bare names resolve
// from there with the same rules (exports, import conditions) as our own
const LOADER = "export const load = (specifier) => import(specifier);\n";
async function runtimeLoader(dir) {
  await mkdir(dir, { recursive: true });
  const pkg = join(dir, "package.json"), file = join(dir, "load.mjs");
  if (!(await exists(pkg))) await writeFile(pkg, `${JSON.stringify({ name: "vibegarden-runtime", private: true, type: "module" }, null, 2)}\n`);
  if ((await readFile(file, "utf8").catch(() => null)) !== LOADER) await writeFile(file, LOADER);
  return import(pathToFileURL(file).href);
}

// Runs a command and resolves with its exit code and the end of its output
export function runQuietly(command, args, { cwd } = {}) {
  return new Promise((done) => {
    let tail = "";
    const keep = (chunk) => { tail = (tail + chunk).slice(-4000); };
    // Windows finds npm.cmd, pnpm.cmd and the like only through a shell
    const shell = process.platform === "win32" && !/[\\/]/.test(command);
    const child = spawn(command, args, { cwd, stdio: ["ignore", "pipe", "pipe"], shell });
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    child.on("error", (error) => done({ code: null, tail: error.message }));
    child.on("close", (code) => done({ code, tail }));
  });
}

export const lastLines = (text, n = 5) => text.trim().split("\n").slice(-n).map((line) => `  ${line}`).join("\n");

async function npmInstall(dir, spec) {
  return runQuietly("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error", spec], { cwd: dir });
}

const from = new Map(); // package → "own" or the runtime folder it loaded from
const installing = new Map();

export async function optionalImport(specifier, { say = stderr, install = npmInstall, own = (s) => import(s) } = {}) {
  const name = packageOf(specifier);
  const wanted = OPTIONAL[name];
  if (!wanted) throw new Error(`${name} isn't one of vibegarden's optional packages`);
  if (from.get(name) !== runtimeDir()) {
    try {
      const module = await own(specifier);
      from.set(name, "own");
      return module;
    } catch (error) { if (!isMissing(error, name)) throw error; }
  }
  const dir = runtimeDir();
  const loader = await runtimeLoader(dir);
  if (!(await exists(join(dir, "node_modules", name, "package.json")))) {
    if (!installing.has(dir + name)) {
      installing.set(dir + name, (async () => {
        say(`Installing ${wanted.label} ${wanted.why} (once)…`);
        const { code, tail } = await install(dir, `${name}@${wanted.range}`);
        if (code !== 0) {
          const why = code === null ? "npm couldn't start" : `npm exited with ${code}`;
          throw new Error(`Couldn't install ${wanted.label}: ${why}. Install ${name} next to vibegarden and run it again.${tail.trim() ? `\n${lastLines(tail)}` : ""}`);
        }
      })().finally(() => installing.delete(dir + name)));
    }
    await installing.get(dir + name);
  }
  from.set(name, dir);
  return loader.load(specifier);
}

// The folder of the copy optionalImport loaded, for running its own CLI
export function optionalPackageDir(name) {
  const where = from.get(name);
  if (!where) throw new Error(`${name} hasn't been loaded`);
  return where === "own" ? dirname(fileURLToPath(import.meta.resolve(`${name}/package.json`))) : join(where, "node_modules", name);
}
