// npm run try: set Vibegarden up in a fresh copy of the lab's app the way a
// newcomer would, and check that it worked. For release day: day to day,
// npm run lab -- init does the same from this checkout in seconds.
//
//   npm run try                 this checkout, without publishing: packed under a
//                               one-off version and served by a local npm registry
//                               (Verdaccio) for the length of the try
//   npm run try -- --published  what is on npm now, after a release
//   npm run try -- --open       leave the app running at the end and open it
//   npm run try -- --keep       leave it running without opening it, until
//                               stopped: then the copy is removed too. npm run
//                               fresh uses it; a SIGUSR2 starts the dev server
//                               again on the same port, its output kept
//   --dev-log <file>            the dev server's output, VIBEGARDEN_DEBUG lines
//                               among them, written to <file>
// (--agent, one real Claude Code session checked for a change recorded before
// and after, is set aside with that feature: stash/README.md)
//
// Both modes run the same steps on a throwaway clone of the lab's app (npm
// run lab, once, fetches it), outside this folder so no package resolves from
// this checkout: npm ci (npm install where the lockfile is stale), then `npx vibegarden init --yes`, then checks on what
// init wrote, on the dev server, and on the version that was installed. Only
// the registry npx and init's npm install read from differs. The app's own
// dev server runs against the lab's stand-in backend, never its hosted one.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { alive, freePort } from "../src/util.mjs";
import { options } from "./args.mjs";

const VERDACCIO = "verdaccio@6.11.4"; // 7.x needs Node 24
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const argv = process.argv.slice(2);
const { flag, opt } = options(argv);
const known = new Set(["--published", "--open", "--keep", "--help", "-h"]), valued = new Set(["--dev-log"]);
const unknown = argv.filter((a, i) => !known.has(a) && !valued.has(a) && !valued.has(argv[i - 1]));
if (flag("--help") || flag("-h") || unknown.length) {
  console.log("Usage: npm run try [-- --published] [-- --open | --keep] [-- --dev-log <file>]");
  process.exit(unknown.length ? 1 : 0);
}
const published = flag("--published");
const LAB = join(root, "lab");
// A copy named for this process, and so its output folder too
// (~/.vibegarden/lovable-try-<pid>, apart from the lab's own): two tries at
// once, from sessions working side by side, each have their own and neither
// removes the other's. npm run fresh finds its try's by the same name
const tryRoot = join(tmpdir(), "vibegarden-try-app");
const NAME = /^lovable-try-(\d+)$/;
const app = join(tryRoot, `lovable-try-${process.pid}`);
// What a garden keeps for an app of that name: its output, and its sign-ins
const keptFor = (name) => [join(homedir(), ".vibegarden", name), join(homedir(), ".vibegarden", ".sessions", name), join(homedir(), ".vibegarden", ".sessions", ".chrome", name)];
const output = keptFor(basename(app))[0];
const removeTry = (name) => { for (const dir of [join(tryRoot, name), ...keptFor(name)]) rmSync(dir, { recursive: true, force: true }); };
// The copies of tries that ended without tidying (gigabytes of packages
// each): those named for a process that is no longer running
function sweepTries() {
  const names = (dir) => { try { return readdirSync(dir); } catch { return []; } };
  for (const name of new Set([...names(tryRoot), ...names(join(homedir(), ".vibegarden"))])) {
    const pid = Number(NAME.exec(name)?.[1]);
    if (pid && pid !== process.pid && !alive(pid)) removeTry(name);
  }
}

// npm run sets npm_* variables (the project folder among them) that would
// make npm in the app act on this repository: run without them
const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^npm_/i.test(k)));
const children = new Set();
let work = null, registry = null, keepApp = false;
// Here, since stop() clears away what the lines above name
if (!existsSync(join(LAB, "lab.json")) || !existsSync(join(LAB, "upstream.git"))) stop("The try runs on the lab's app: run npm run lab once first, to fetch it.");
const labConfig = JSON.parse(readFileSync(join(LAB, "lab.json"), "utf8"));
const kill = (proc) => { try { process.kill(-proc.child.pid, "SIGTERM"); } catch {} children.delete(proc.child); };
function cleanup() {
  for (const child of children) { try { process.kill(-child.pid, "SIGTERM"); } catch {} }
  children.clear();
  if (work) rmSync(work, { recursive: true, force: true });
  if (!keepApp) removeTry(basename(app));
}
// Ctrl-C, or a kill: the registry, the stand-in and the app's dev server
// are each in a process group of their own, and outlive this one unless
// stopped here
process.on("SIGINT", () => { cleanup(); process.exit(130); });
process.on("SIGTERM", () => { cleanup(); process.exit(143); });
const devLog = opt("--dev-log");

function stop(message) {
  console.error(`\n${message}`);
  cleanup();
  process.exit(1);
}
function step(text) { console.log(`\n== ${text}`); }
function run(cmd, args, { cwd = existsSync(app) ? app : root, env = cleanEnv, quiet = false } = {}) {
  const out = spawnSync(cmd, args, { cwd, env, stdio: quiet ? "pipe" : "inherit", encoding: "utf8" });
  if (out.status !== 0) stop(`${cmd} ${args.join(" ")} exited with ${out.status}.${quiet ? `\n${(out.stderr || out.stdout || "").trim().split("\n").slice(-12).join("\n")}` : ""}`);
  return out.stdout?.trim() ?? "";
}
function background(cmd, args, { cwd, env, log = null }) {
  const child = spawn(cmd, args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  let tail = "";
  const keep = (b) => { tail = (tail + b).slice(-4000); if (log) appendFileSync(log, b); };
  child.stdout.on("data", keep); child.stderr.on("data", keep);
  children.add(child);
  return { child, tail: () => tail };
}
async function waitFor(url, seconds, proc) {
  for (let i = 0; i < seconds * 4; i++) {
    if (proc?.child.exitCode != null) return false;
    try { if ((await fetch(url)).ok) return true; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

// One-off version for an unpublished try: the next patch, marked as a try
function tryVersion(version) {
  const [major, minor, patch] = version.split(/[.-]/).map(Number);
  const d = new Date(), two = (n) => String(n).padStart(2, "0");
  return `${major}.${minor}.${patch + 1}-try.${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
}

// Pack this checkout, give it the try version, and serve it from a local
// registry that proxies every other package to npm
async function localRegistry() {
  work = await mkdtemp(join(tmpdir(), "vibegarden-try-"));
  const version = tryVersion(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version);
  step(`Packing this checkout as vibegarden ${version}`);
  const tgz = run("npm", ["pack", "--silent", "--pack-destination", work], { cwd: root, quiet: true }).split("\n").at(-1);
  await mkdir(join(work, "pkg"));
  run("tar", ["-xzf", join(work, tgz), "-C", join(work, "pkg")], { quiet: true });
  const pkgDir = join(work, "pkg", "package"), pkgFile = join(pkgDir, "package.json");
  const pkg = JSON.parse(await readFile(pkgFile, "utf8"));
  pkg.version = version;
  // It sets up a checkout, with a file the package leaves out, and npm runs it
  // for a folder it publishes whatever it is told
  delete pkg.scripts?.prepare;
  await writeFile(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`);

  const port = await freePort(), url = `http://127.0.0.1:${port}/`;
  await writeFile(join(work, "config.yaml"), [
    `storage: ${join(work, "storage")}`,
    "auth:", "  htpasswd:", `    file: ${join(work, "htpasswd")}`, "    max_users: 5",
    "uplinks:", "  npmjs:", "    url: https://registry.npmjs.org/",
    "packages:",
    "  'vibegarden':", "    access: $all", "    publish: $authenticated", // never proxied: only the try version exists
    "  '**':", "    access: $all", "    proxy: npmjs",
    "log: { type: stdout, format: pretty, level: warn }", "",
  ].join("\n"));
  step(`Starting a local npm registry (${VERDACCIO}) at ${url}`);
  registry = background("npx", ["--yes", VERDACCIO, "--config", join(work, "config.yaml"), "--listen", `127.0.0.1:${port}`], { cwd: work, env: cleanEnv });
  if (!await waitFor(`${url}-/ping`, 90, registry)) stop(`The local registry didn't start. Its last lines:\n${registry.tail()}`);

  const password = Math.random().toString(36).slice(2);
  const res = await fetch(`${url}-/user/org.couchdb.user:try`, {
    method: "PUT", headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "try", password, type: "user", roles: [], date: new Date().toISOString() }),
  });
  const { token } = await res.json().catch(() => ({}));
  if (!token) stop(`The local registry refused a user (${res.status}).`);
  const npmrc = join(work, "npmrc");
  await writeFile(npmrc, `registry=${url}\n//127.0.0.1:${port}/:_authToken=${token}\n`);
  run("npm", ["publish", pkgDir, "--tag", "latest", "--userconfig", npmrc, "--registry", url, "--loglevel=error"], { cwd: work, quiet: true });
  console.log(`Published vibegarden ${version} there only.`);
  // pnpm 11 and later read their own pnpm_config_ names, not npm_config_
  return { version, env: { ...cleanEnv, npm_config_registry: url, pnpm_config_registry: url } };
}

const results = [];
function check(ok, text, why = "") {
  results.push({ ok, text });
  console.log(`${ok ? "✓" : "✗"} ${text}${ok || !why ? "" : `: ${why}`}`);
}
const readText = (file) => { try { return readFileSync(join(app, file), "utf8"); } catch { return ""; } };

// ---- the try
const source = published ? { version: null, env: cleanEnv } : await localRegistry();
if (published) {
  source.version = run("npm", ["view", "vibegarden", "version"], { quiet: true });
  console.log(`Trying vibegarden ${source.version}, the latest on npm.`);
}

step(`A fresh copy of the lab's app at ${labConfig.pin.slice(0, 7)}`);
sweepTries();
removeTry(basename(app));
await mkdir(tryRoot, { recursive: true });
run("git", ["clone", "--quiet", "--no-checkout", join(LAB, "upstream.git"), app], { cwd: root, quiet: true });
run("git", ["checkout", "--quiet", "--detach", labConfig.pin], { quiet: true });
// Builders install with bun, which doesn't hold to peer ranges; the binaries
// the app needs come as optional packages, so no install script runs
// A lockfile out of step with package.json (or none): npm install from what
// it has, saving nothing, as the lab does (scripts/lab.mjs). npm wraps its
// "no lockfile" message across two lines, each starting "npm error"
{
  const flags = ["--ignore-scripts", "--legacy-peer-deps", "--no-audit", "--no-fund", "--loglevel=error"];
  const ci = spawnSync("npm", ["ci", ...flags], { cwd: app, env: cleanEnv, stdio: ["ignore", "inherit", "pipe"], encoding: "utf8" });
  if (ci.status !== 0 && /in sync|package-lock\.json or\s+(npm error\s+)?npm-shrinkwrap/.test(ci.stderr ?? "")) {
    console.log("The lockfile is out of step with package.json: installing with npm install, nothing saved…");
    run("npm", ["install", "--no-save", ...flags]);
  } else {
    if (ci.stderr) process.stderr.write(ci.stderr);
    if (ci.status !== 0) stop(`npm ci exited with ${ci.status}.`);
  }
}
// npx keeps a copy of each version it ran, by its exact version. A one-off
// version's is of no use after init. Only this try's own goes, and those left
// for a day: another try may be running from its copy right now
const npxCache = join(run("npm", ["config", "get", "cache"], { cwd: root, quiet: true }), "_npx");
function dropNpxCopies() {
  for (const dir of existsSync(npxCache) ? readdirSync(npxCache) : []) {
    const file = join(npxCache, dir, "package.json");
    try {
      const version = JSON.parse(readFileSync(file, "utf8")).dependencies?.vibegarden;
      if (!version?.includes("-try.")) continue;
      if (version.endsWith(source.version) || Date.now() - statSync(file).mtimeMs > 864e5) rmSync(join(npxCache, dir), { recursive: true, force: true });
    } catch {}
  }
}

step("npx vibegarden init --yes");
// By its version: a bare name runs the copy installed globally, where there is one
run("npx", ["--yes", `vibegarden@${source.version}`, "init", "--yes", "--no-open"], { env: source.env });
dropNpxCopies();

step("Checking what init did");
const installed = (() => { try { return JSON.parse(readText("node_modules/vibegarden/package.json")).version; } catch { return null; } })();
check(installed === source.version, `installed vibegarden ${source.version}`, installed ? `got ${installed}` : "not installed");
// A range, or the exact version where pnpm 12 holds back one published moments ago
check(Boolean(JSON.parse(readText("package.json")).devDependencies?.vibegarden), "package.json has vibegarden as a devDependency");
check(readText("vite.config.ts").includes("vibegarden"), "vite.config.ts has the plugin");
// A published version from before the notes writes none
if (!published) check(readText("AGENTS.md").includes("<!-- vibegarden:changes:start -->"), "AGENTS.md asks the coding agent to write down its changes");
check(!readText("AGENTS.md").includes("<!-- vibegarden:start -->"), "AGENTS.md has no note of 0.5.0's");
check(/bin\/hook\.mjs\\" turn-start/.test(readText(".claude/settings.json")) && /bin\/hook\.mjs\\" turn-end/.test(readText(".claude/settings.json")), ".claude/settings.json has the Claude Code hook");

step("Starting the app's own dev server, against the lab's stand-in backend");
const [appPort, backendPort] = [await freePort(), await freePort()];
const APP = `http://127.0.0.1:${appPort}`;
background(process.execPath, [join(root, "scripts", "lab", "backend.mjs"), "--port", String(backendPort), "--seed", join(root, "lab", "seed")], { cwd: root, env: cleanEnv });
const standIn = { VITE_SUPABASE_URL: `http://127.0.0.1:${backendPort}`, VITE_SUPABASE_PUBLISHABLE_KEY: "lab-anon-key", VITE_SUPABASE_PROJECT_ID: "lab" };
// The dev script alone: what the app runs before it (a predev that needs the
// builder's own tools, bunx) is left out, as install scripts are
const startDev = () => background("npm", ["run", "--ignore-scripts", "dev", "--", "--host", "127.0.0.1", "--port", String(appPort), "--strictPort"], { cwd: app, env: { ...cleanEnv, ...standIn, BROWSER: "none" }, log: devLog });
let dev = startDev();
const up = await waitFor(APP, 60, dev);
check(up, `the app answers at ${APP}`, `its last lines:\n${dev.tail()}`);
if (up) {
  const get = async (path) => { try { const r = await fetch(APP + path); return { status: r.status, text: await r.text() }; } catch (e) { return { status: 0, text: String(e) }; } };
  const garden = await get("/vibegarden/");
  check(garden.status === 200 && /vibegarden/i.test(garden.text), "the garden answers at /vibegarden/", `status ${garden.status}`);
  const bubble = await get("/vibegarden/bubble.js");
  check(bubble.status === 200, "the bubble's script is served", `status ${bubble.status}`);
  const page = await get("/");
  check(page.text.includes("/vibegarden/bubble.js"), "the app's pages carry the bubble");
  const status = await get("/vibegarden/status.json");
  check(status.status === 200, "the bubble's status answers", `status ${status.status}`);
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${failed ? `${failed} of ${results.length} checks failed` : `All ${results.length} checks passed`} for vibegarden ${source.version}${published ? " from npm" : " from this checkout"}.`);
if ((flag("--open") || flag("--keep")) && up && !failed) {
  console.log(`The app is running at ${APP}: the bubble is in its bottom right corner. Stop with Ctrl-C.`);
  if (registry) kill(registry); // the app no longer needs it
  if (flag("--open")) { keepApp = true; spawnSync("open", [APP]); }
  // The same garden started again on what it kept, as after a person's
  // restart: the dev server alone, on the same port
  process.on("SIGUSR2", async () => {
    kill(dev);
    for (let i = 0; i < 40 && await fetch(APP).then(() => true, () => false); i++) await new Promise((r) => setTimeout(r, 250));
    dev = startDev();
    console.log(await waitFor(APP, 60, dev) ? `The app is running again at ${APP}.` : `The app didn't start again. Its last lines:\n${dev.tail()}`);
  });
  await new Promise(() => {});
}
cleanup();
console.log("Removed the copy. To look around yourself: npm run lab -- init, then npm run lab.");
process.exit(failed ? 1 : 0);
