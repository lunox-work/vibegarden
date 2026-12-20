// Packages only some commands need, kept out of vibegarden's dependencies so
// `npx vibegarden` fetches two packages instead of 166: Playwright for the
// browser run and sign-in, the MCP client for Lovable and Replit, the SQL reader
// for a change's database migrations, PGlite for a copy of the app's own
// database (src/demo/database.mjs). Each loads
// from wherever vibegarden resolves its own packages (this repository's
// devDependencies, an app that has it installed), else from
// ~/.vibegarden/.runtime, where the first command that needs it installs it
// with npm, once. The ranges match devDependencies (a test checks).
// Not peerDependencies: npm refuses an install when an app already has an
// older Playwright, even for an optional peer
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { exists, stderr } from "./util.mjs";

export const OPTIONAL = {
  playwright: { range: "^1.57.0", label: "Playwright", why: "for the browser run" },
  "@modelcontextprotocol/sdk": { range: "^1.32.2", label: "the MCP client", why: "to reach Lovable and Replit" },
  "libpg-query": { range: "^18.3.0", label: "the SQL reader", why: "to read database migrations" },
  // Pinned: the socket server asks for this very PGlite, and is loaded first
  "@electric-sql/pglite-socket": { range: "0.3.4", label: "PGlite", why: "for a copy of the app’s database" },
  "@electric-sql/pglite": { range: "0.6.3", label: "PGlite", why: "for a copy of the app’s database" },
};

// The dot keeps it apart from output folders, which are ~/.vibegarden/<repo>
const runtimeDir = () => process.env.VIBEGARDEN_RUNTIME || join(homedir(), ".vibegarden", ".runtime");

export const packageOf = (specifier) => specifier.split("/").slice(0, specifier.startsWith("@") ? 2 : 1).join("/");

// Only the package itself being absent counts; a broken install of it, or a
// package it needs gone missing, is a real error and stays one
export function isMissing(error, name) {
  return ["ERR_MODULE_NOT_FOUND", "MODULE_NOT_FOUND"].includes(error?.code) && String(error.message).includes(`'${name}'`);
}

// A module inside the runtime folder imports for us, so bare names resolve
// from there with the same rules (exports, import conditions) as our own
const LOADER = "export const load = (specifier) => import(specifier);\n";
const loaders = new Map(); // runtime folder → its loader on the way, shared by callers at once
function runtimeLoader(dir) {
  if (!loaders.has(dir)) loaders.set(dir, prepareLoader(dir).finally(() => loaders.delete(dir)));
  return loaders.get(dir);
}
async function prepareLoader(dir) {
  await mkdir(dir, { recursive: true });
  const pkg = join(dir, "package.json"), file = join(dir, "load.mjs");
  if (!(await exists(pkg))) await writeWhole(pkg, `${JSON.stringify({ name: "vibegarden-runtime", private: true, type: "module" }, null, 2)}\n`);
  if ((await readFile(file, "utf8").catch(() => null)) !== LOADER) await writeWhole(file, LOADER);
  return import(pathToFileURL(file).href);
}
// Other vibegarden processes share the folder, and Node keeps a module it read
// half written for good: the file appears whole, under its name, or not at all
async function writeWhole(file, text) {
  const tmp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, text);
    await rename(tmp, file);
  } catch (error) {
    await rm(tmp, { force: true });
    // Windows refuses to replace a file another process has open; that one
    // may have just written the same
    if ((await readFile(file, "utf8").catch(() => null)) !== text) throw error;
  }
}

// How long an install may run before it is stopped, and how often a
// long one says it is still going
export const INSTALL_TIMEOUT_MS = 5 * 60_000;
export const STILL_EVERY_MS = 10_000;
export const stillInstalling = (seconds) => `Still installing… ${seconds} s`;

// Runs a command and resolves with its exit code and the end of its output.
// One still running after timeoutMs is stopped and resolves with timedOut
// (null: never stopped);
// still(seconds) is called every STILL_EVERY_MS while it runs. env: the
// environment it runs with, else this process's
export function runQuietly(command, args, { cwd, env = undefined, timeoutMs = INSTALL_TIMEOUT_MS, still = null, everyMs = STILL_EVERY_MS } = {}) {
  return new Promise((done) => {
    let tail = "", timedOut = false, finished = false;
    const keep = (chunk) => { tail = (tail + chunk).slice(-4000); };
    // Windows finds npm.cmd, pnpm.cmd and the like only through a shell, which
    // reads ^ and other characters as its own: each argument goes in quotes
    const shell = process.platform === "win32" && !/[\\/]/.test(command);
    const child = spawn(command, shell ? args.map(windowsQuote) : args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], shell });
    const started = Date.now();
    const ticking = still ? setInterval(() => still(Math.round((Date.now() - started) / 1000)), everyMs) : null;
    const timer = timeoutMs == null ? null : setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);
    const finish = (result) => {
      if (finished) return;
      finished = true;
      clearInterval(ticking);
      clearTimeout(timer);
      done(timedOut ? { ...result, code: null, timedOut: true } : result);
    };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    child.on("error", (error) => finish({ code: null, tail: error.message }));
    child.on("close", (code) => finish({ code, tail }));
  });
}
// An argument cmd.exe passes on as it is: in double quotes when it holds
// anything but plain letters, digits and - . / : = @ _
export const windowsQuote = (arg) => (/^[\w\-.\/:=@]+$/.test(arg) ? arg : `"${arg.replace(/"/g, '""')}"`);

// What a program says when it never got going: Node couldn't find its own
// file (corepack's pnpm shim looks for bin/pnpm.cjs, where pnpm 12 ships
// bin/pnpm.mjs), or corepack stopped before handing over. Only lines of
// Node's or corepack's own: a package's install script failing the same way
// is printed under its manager's prefix (npm error …)
const WONT_START = /^Error: Cannot find module |^\s*code: '(?:ERR_)?MODULE_NOT_FOUND'|corepack[\\/]dist[\\/]/m;
// Whether a command run with runQuietly stopped before it began its work
export const wontStart = ({ code, timedOut, tail }) => !timedOut && code !== 0 && (code === null || WONT_START.test(tail ?? ""));

// Why a command run with runQuietly didn't finish: "npm exited with 1",
// "npm couldn't start", "npm took longer than 5 minutes"
export function whyStopped(result, name) {
  if (result.timedOut) return `${name} took longer than ${Math.round(INSTALL_TIMEOUT_MS / 60_000)} minutes`;
  return wontStart(result) ? `${name} couldn't start` : `${name} exited with ${result.code}`;
}

// The end of what a command said, indented; Node's stack lines are left out
export const lastLines = (text, n = 5) => text.trim().split("\n").filter((line) => !/^\s+at \S/.test(line)).slice(-n).map((line) => `  ${line}`).join("\n");

async function npmInstall(dir, spec, { still = null } = {}) {
  return runQuietly("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error", spec], { cwd: dir, still });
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
        const result = await install(dir, `${name}@${wanted.range}`, { still: (seconds) => say(stillInstalling(seconds)) });
        const { code, tail = "" } = result;
        if (code !== 0) {
          const why = whyStopped(result, "npm");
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
