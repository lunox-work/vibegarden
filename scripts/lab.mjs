// npm run lab: work on Vibegarden against a real app-builder app, with its
// git history, from this checkout. Design: docs/specs/2026-12-11-lab-design.md
//
//   npm run lab [-- --no-open]          start: the stand-in backend and the app with this
//                                       checkout's Vibegarden; edits reload by themselves.
//                                       A lab already running is stopped first
//   npm run lab -- --repo <address>     which repository to fetch: the first time, or to replace the
//                                       app (stops a running lab, removes lab/ and the app's output)
//   npm run lab -- reset [--keep]       the app back to the pin, Vibegarden's output for it removed;
//                       [--deps]        also reinstall the app's packages
//                       [--runtime]     also remove the Playwright Vibegarden installed, as on a new machine
//   npm run lab -- at <commit|n|date>   the app at that commit (n: the nth on the first-parent line)
//   npm run lab -- step [n]             n commits forward (negative: back)
//   npm run lab -- play [--from n] [--to n] [--pace 2s]   walk the history forward on a timer
//   npm run lab -- where                where the app is in its history, and its addresses
//   npm run lab -- stop                 stop a running lab
//   npm run lab -- init                 the newcomer setup from this checkout, linked: reset,
//                                       vibegarden init --yes, and the checks npm run try makes
//   npm run lab -- history [--accept]   the history index (scripts/lab/history.mjs) for the pin,
//                                       checked against lab/history/<pin>.expected.json; --accept
//                                       makes this run the expected answer
//   npm run lab -- changes [--accept]   the changes (src/changes.mjs) of the pin and of each recorded
//                                       Claude Code session (lab/sessions/<name>/), rebuilt from
//                                       nothing and checked against lab/changes/<pin>.expected.json
//   npm run lab -- session [name]       the app where a recorded Claude Code session left it (its
//                                       commits, what it left uncommitted), and the session's
//                                       prompts in its garden's Changes; reset or at goes back.
//                                       No name lists them
//
// Everything lives in lab/ (ignored by git): lab.json (the address and the
// pinned commit), upstream.git (a bare mirror), the clone, cached installs.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, watch, watchFile, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { whoMade } from "../src/last-change.mjs";
import { recordingApp, recordingHome, recordingMeta, recordingsIn } from "./lab/recordings.mjs";
import { options } from "./args.mjs";

// Only the person working on Vibegarden runs the lab: its garden always has
// the Dev panel (src/host/dev-tools.mjs), and the processes it starts inherit this
process.env.VIBEGARDEN_DEVTOOLS = "1";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LAB = join(root, "lab");
const CONFIG = join(LAB, "lab.json");
const MIRROR = join(LAB, "upstream.git");
const APP_NAME = "lovable-app";
const APP = join(LAB, APP_NAME);
const INSTALLS = join(LAB, "installs");
const RESTART = join(LAB, "restart"); // any command touches it; a running lab restarts the app
const SUPERVISOR = join(LAB, "supervisor.pid"); // a running npm run lab: the only one that installs
const INSTALLING = join(LAB, "installing.pid");
const SEED = join(LAB, "seed");
// A recorded session put on the app (npm run lab -- session) is a Claude
// home of the lab's own, read beside the person's: their ~/.claude is never
// written. The processes the lab starts inherit this
const CLAUDE = join(LAB, "claude");
process.env.VIBEGARDEN_CLAUDE_HOMES = CLAUDE;
// The lab's app is one its person set up (src/allowed.mjs), unless said otherwise
process.env.VIBEGARDEN_PROMPTS ??= "1";
process.env.VIBEGARDEN_OLD_ENV ??= "1";
// What lab init links: the package and its command (see linkCheckout)
const LINKS = [[join(APP, "node_modules", "vibegarden"), root], [join(APP, "node_modules", ".bin", "vibegarden"), join(root, "bin", "vibegarden.mjs")]];

const argv = process.argv.slice(2);
const verb = argv[0] && !argv[0].startsWith("--") ? argv.shift() : "start";
const { opt, flag } = options(argv);

function stop(message) { console.error(message); process.exit(1); }
function git(args, { cwd = APP, quiet = true } = {}) {
  const out = spawnSync("git", args, { cwd, encoding: "utf8", stdio: quiet ? "pipe" : "inherit" });
  if (out.status !== 0) stop(`git ${args.join(" ")} exited with ${out.status}.${quiet ? `\n${(out.stderr || "").trim()}` : ""}`);
  return (out.stdout ?? "").trim();
}
const listening = (port) => new Promise((done) => {
  const s = connect({ host: "127.0.0.1", port });
  s.once("connect", () => { s.destroy(); done(true); });
  s.once("error", () => done(false));
});
const touchRestart = () => { mkdirSync(LAB, { recursive: true }); writeFileSync(RESTART, `${Date.now()}\n`); };
const alive = (file) => { try { const pid = Number(readFileSync(file, "utf8")); process.kill(pid, 0); return pid !== process.pid; } catch { return false; } };
// With npm run lab running, packages are its business: other commands move
// the clone and touch RESTART, and it swaps or installs before restarting
const supervised = () => alive(SUPERVISOR);
// Where a running lab serves, for its banner, a second npm run lab and where
function addresses({ appPort, backendPort }) {
  const app = `http://127.0.0.1:${appPort}`;
  return { garden: `${app}/vibegarden/`, lines: [`App: ${app}`, `Garden: ${app}/vibegarden/`, `Stand-in backend: http://127.0.0.1:${backendPort} (answers the app's reads; nothing to open)`] };
}
function notWhileInstalling() { if (alive(INSTALLING)) stop("The lab is installing the app's packages for another lockfile. Try again when npm run lab says the app is back."); }

// ---- lab.json, the mirror, the clone, the install

function readConfig() {
  if (existsSync(CONFIG)) return JSON.parse(readFileSync(CONFIG, "utf8"));
  const repo = opt("--repo");
  if (!repo) stop("The lab has no app yet. The first time, name the repository of a Lovable (or other Vite) export:\n  npm run lab -- --repo <git address>");
  return { repo, pin: null, appPort: 5240, backendPort: 5241 };
}
function saveConfig(config) { mkdirSync(LAB, { recursive: true }); writeFileSync(CONFIG, `${JSON.stringify(config, null, 2)}\n`); }

function ensureApp(config, { install = !supervised() } = {}) {
  notWhileInstalling();
  mkdirSync(LAB, { recursive: true });
  if (!existsSync(MIRROR)) {
    console.log(`Fetching ${config.repo} (once)…`);
    git(["clone", "--quiet", "--mirror", config.repo, MIRROR], { cwd: LAB });
  }
  if (!config.pin) { config.pin = git(["rev-parse", "HEAD"], { cwd: MIRROR }); console.log(`Pinned ${config.pin.slice(0, 7)}, the repository's latest commit.`); }
  saveConfig(config);
  if (!existsSync(join(APP, ".git"))) {
    git(["clone", "--quiet", "--no-checkout", MIRROR, APP], { cwd: LAB });
    git(["checkout", "--quiet", "--detach", config.pin]);
  }
  if (install) ensureInstall();
}

// The lockfile and package.json together: a builder installs with bun, so its
// npm lockfile can lag behind package.json, and the install follows both
const lockHash = () => {
  const hash = createHash("sha256");
  for (const file of ["package-lock.json", "package.json"]) { try { hash.update(readFileSync(join(APP, file))); } catch { hash.update("none"); } }
  return hash.digest("hex").slice(0, 12);
};
const installedHash = () => { try { return readFileSync(join(APP, "node_modules", ".lab-lock"), "utf8").trim(); } catch { return null; } };

// One install per lockfile, kept: the clone's node_modules is swapped by
// rename when a checkout brings another lockfile, never reinstalled twice
function ensureInstall() {
  const want = lockHash(), have = installedHash();
  if (want === have) return false;
  mkdirSync(INSTALLS, { recursive: true });
  writeFileSync(INSTALLING, String(process.pid));
  try { return swapInstall(want, have); } finally { rmSync(INSTALLING, { force: true }); }
}
function swapInstall(want, have) {
  const modules = join(APP, "node_modules");
  if (have) renameSync(modules, join(INSTALLS, have));
  else rmSync(modules, { recursive: true, force: true });
  const cached = join(INSTALLS, want);
  if (existsSync(cached)) { renameSync(cached, modules); console.log(`Packages for this lockfile (${want}) were already installed.`); return true; }
  console.log(`Installing the app's packages for lockfile ${want} (no install scripts)…`);
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^npm_/i.test(k)));
  const flags = ["--ignore-scripts", "--legacy-peer-deps", "--no-audit", "--no-fund", "--loglevel=error"];
  let out = spawnSync("npm", ["ci", ...flags], { cwd: APP, env, stdio: ["ignore", "inherit", "pipe"], encoding: "utf8" });
  // A lockfile out of step with package.json (or none): npm install from what
  // it has, writing neither file, so the clone stays clean
  if (out.status !== 0 && /in sync|can only install with an existing/.test(out.stderr)) {
    console.log("The lockfile is out of step with package.json: installing with npm install, nothing saved…");
    // With no lockfile to follow (a pnpm one, say) the peers a package leans on
    // (recharts' react-is) are installed too; --legacy-peer-deps only if that conflicts
    out = spawnSync("npm", ["install", "--no-save", ...flags.filter((f) => f !== "--legacy-peer-deps")], { cwd: APP, env, stdio: "inherit" });
    if (out.status !== 0) out = spawnSync("npm", ["install", "--no-save", ...flags], { cwd: APP, env, stdio: "inherit" });
  } else if (out.stderr) process.stderr.write(out.stderr);
  if (out.status !== 0) stop(`Installing the app's packages exited with ${out.status}.`);
  writeFileSync(join(modules, ".lab-lock"), `${want}\n`);
  return true;
}

// ---- history: the first-parent line of the pinned commit

const line = (config) => git(["rev-list", "--first-parent", "--reverse", config.pin]).split("\n");
function describe(sha) {
  const [author, email, date, subject, ...body] = git(["log", "-1", "--format=%an%n%ae%n%ad%n%s%n%b", "--date=format:%Y-%m-%d %H:%M", sha]).split("\n");
  return { date, subject, who: whoMade({ author, email, body: body.join("\n") }) };
}
function where(config, list = line(config)) {
  const head = git(["rev-parse", "HEAD"]);
  const n = list.indexOf(head) + 1;
  const d = describe(head);
  return `${n ? `${n} of ${list.length}` : "off the first-parent line"} · ${head.slice(0, 7)} · ${d.date} · ${d.who} · ${d.subject}`;
}
function resolveTarget(config, target, list) {
  if (/^\d+$/.test(target) && Number(target) <= list.length) return list[Number(target) - 1];
  if (/^\d{4}-\d{2}-\d{2}$/.test(target)) {
    const sha = git(["rev-list", "-1", "--first-parent", `--before=${target} 23:59:59`, config.pin]);
    if (!sha) stop(`No commit on or before ${target}.`);
    return sha;
  }
  const out = spawnSync("git", ["rev-parse", "--verify", "--quiet", `${target}^{commit}`], { cwd: APP, encoding: "utf8" });
  if (out.status !== 0) stop(`No commit ${target} in the lab app.`);
  return out.stdout.trim();
}
// A checkout leaves the app's own files clean; only what Vibegarden's init or
// an agent wrote is in the way, and moving on would mix it into another commit
function moveTo(sha) {
  const dirty = git(["status", "--porcelain"]);
  if (dirty) stop(`The lab app has changes:\n${dirty}\nRun npm run lab -- reset (or reset --keep to stash them) first.`);
  git(["checkout", "--quiet", "--detach", sha]);
  // A recorded session's prompts belong to where it left the app
  rmSync(CLAUDE, { recursive: true, force: true });
  if (lockHash() === installedHash()) return;
  if (!supervised()) { ensureInstall(); return; }
  touchRestart();
  waitForPackages();
}
// Moving on before the running lab has this lockfile's packages in place
// would change the lockfile under npm ci
function waitForPackages() {
  const want = lockHash(), until = Date.now() + 10 * 60_000, nap = new Int32Array(new SharedArrayBuffer(4));
  if (installedHash() !== want) console.log("This commit has another lockfile: waiting for the running lab to put its packages in place…");
  while (installedHash() !== want) {
    if (Date.now() > until || !supervised()) stop("The packages for this commit aren't in place. Start npm run lab, or run this again.");
    Atomics.wait(nap, 0, 0, 250);
  }
}

// ---- the verbs

function stopLab() {
  if (!supervised()) return false;
  const pid = Number(readFileSync(SUPERVISOR, "utf8"));
  process.kill(pid, "SIGTERM");
  const nap = new Int32Array(new SharedArrayBuffer(4));
  for (let i = 0; i < 40 && alive(SUPERVISOR); i++) Atomics.wait(nap, 0, 0, 250);
  if (alive(SUPERVISOR)) stop(`The lab (process ${pid}) didn't stop within 10 s.`);
  console.log("Stopped the lab.");
  return true;
}

if (verb === "stop") {
  if (!stopLab()) console.log("The lab isn't running.");
  process.exit(0);
}

// --repo names the lab's app, so with a lab already here it starts over: the
// running lab stopped, lab/ and Vibegarden's output for the app removed (saved
// sign-ins stay), then fetched and started as on a first run
if (verb === "start" && opt("--repo") && existsSync(LAB)) {
  stopLab();
  const output = join(homedir(), ".vibegarden", APP_NAME);
  for (const path of [LAB, output]) {
    if (!existsSync(path)) continue;
    console.log(`Removing ${path.startsWith(root) ? relative(root, path) : path.replace(homedir(), "~")}`);
    rmSync(path, { recursive: true, force: true });
  }
}

const config = readConfig();

if (verb === "where") {
  ensureApp(config);
  console.log(where(config));
  console.log(supervised() ? addresses(config).lines.join("\n") : "The lab isn't running. Start it with npm run lab.");
} else if (verb === "at" || verb === "step") {
  ensureApp(config);
  const list = line(config);
  let sha;
  if (verb === "at") {
    if (!argv[0]) stop("Usage: npm run lab -- at <commit | n | YYYY-MM-DD>");
    sha = resolveTarget(config, argv[0], list);
  } else {
    const head = git(["rev-parse", "HEAD"]), i = list.indexOf(head);
    if (i < 0) stop("The app is off the first-parent line: put it on it with npm run lab -- at <n>.");
    const n = Number(argv[0] ?? 1);
    if (!Number.isInteger(n)) stop("Usage: npm run lab -- step [n]");
    sha = list[Math.min(list.length - 1, Math.max(0, i + n))];
  }
  moveTo(sha);
  console.log(where(config, list));
} else if (verb === "play") {
  ensureApp(config);
  const list = line(config);
  const from = Number(opt("--from", "1")), to = Number(opt("--to", String(list.length)));
  const pace = Number(String(opt("--pace", "2s")).replace(/s$/, "")) * 1000;
  if (!(from >= 1 && to <= list.length && from <= to && pace >= 0)) stop(`Usage: npm run lab -- play [--from 1] [--to ${list.length}] [--pace 2s]`);
  for (let n = from; n <= to; n++) {
    moveTo(list[n - 1]);
    console.log(where(config, list));
    if (n < to) await new Promise((r) => setTimeout(r, pace));
  }
} else if (verb === "reset") {
  ensureApp(config);
  reset(config);
  if (!supervised()) touchRestart();
} else if (verb === "history") {
  ensureApp(config, { install: false });
  const short = config.pin.slice(0, 7), dir = join(LAB, "history");
  const now = join(dir, `${short}.json`), expected = join(dir, `${short}.expected.json`);
  const t0 = Date.now();
  console.log(`Reading the history of ${short} (git and source only)…`);
  const out = spawnSync(process.execPath, [join(root, "scripts", "lab", "history.mjs"), "--mirror", MIRROR, "--pin", config.pin, "--tree", join(LAB, "history-tree"), "--out", now], { stdio: "inherit" });
  if (out.status !== 0) stop(`The history index exited with ${out.status}.`);
  const text = readFileSync(now, "utf8"), steps = JSON.parse(text).steps.length;
  console.log(`${steps} steps in ${((Date.now() - t0) / 1000).toFixed(0)} s: ${relative(root, now)}`);
  if (flag("--accept") || !existsSync(expected)) {
    writeFileSync(expected, text);
    console.log(`That is now the expected answer: ${relative(root, expected)}`);
  } else if (readFileSync(expected, "utf8") === text) console.log("Matches the expected answer.");
  else {
    const diff = spawnSync("git", ["diff", "--no-index", "--stat", "--", expected, now], { encoding: "utf8" });
    stop(`Differs from the expected answer:\n${diff.stdout.trim()}\nSee it with: git diff --no-index ${relative(root, expected)} ${relative(root, now)}\nIf the change is right, run npm run lab -- history --accept.`);
  }
} else if (verb === "changes") {
  ensureApp(config, { install: false });
  const short = config.pin.slice(0, 7), dir = join(LAB, "changes");
  const now = join(dir, `${short}.json`), expected = join(dir, `${short}.expected.json`);
  const t0 = Date.now();
  console.log(`Building the changes of ${short} and its recorded sessions (git, transcripts and checkpoints only)…`);
  const out = spawnSync(process.execPath, [join(root, "scripts", "lab", "changes.mjs"), "--mirror", MIRROR, "--pin", config.pin, "--sessions", join(LAB, "sessions"), "--work", join(LAB, "changes-work"), "--out", now], { stdio: "inherit" });
  if (out.status !== 0) stop(`The changes build exited with ${out.status}.`);
  const text = readFileSync(now, "utf8"), recordings = Object.entries(JSON.parse(text).recordings);
  for (const [name, { changes }] of recordings) { const prompts = changes.filter((c) => c.kind === "prompt"); console.log(`  ${name}: ${prompts.length} prompts, ${prompts.filter((c) => c.files.length).length} of them changed the code; ${changes.length - prompts.length} commits for what no prompt made`); }
  console.log(`${recordings.length} recording${recordings.length === 1 ? "" : "s"} in ${((Date.now() - t0) / 1000).toFixed(0)} s: ${relative(root, now)}`);
  if (flag("--accept") || !existsSync(expected)) {
    writeFileSync(expected, text);
    console.log(`That is now the expected answer: ${relative(root, expected)}`);
  } else if (readFileSync(expected, "utf8") === text) console.log("Matches the expected answer.");
  else {
    const diff = spawnSync("git", ["diff", "--no-index", "--stat", "--", expected, now], { encoding: "utf8" });
    stop(`Differs from the expected answer:\n${diff.stdout.trim()}\nSee it with: git diff --no-index ${relative(root, expected)} ${relative(root, now)}\nIf the change is right, run npm run lab -- changes --accept.`);
  }
} else if (verb === "session") {
  ensureApp(config);
  const dir = join(LAB, "sessions"), names = recordingsIn(dir), name = argv[0];
  if (!name) { console.log(names.length ? `Recorded sessions: ${names.join(", ")}` : "No recorded sessions in lab/sessions/."); process.exit(0); }
  if (!names.includes(name)) stop(`No recorded session ${name}. Recorded: ${names.join(", ") || "none"}.`);
  const recording = join(dir, name), meta = recordingMeta(recording);
  if (meta.pin !== config.pin) stop(`${name} was recorded at ${meta.pin.slice(0, 7)}, not the pin ${config.pin.slice(0, 7)}.`);
  const dirty = git(["status", "--porcelain"]);
  if (dirty) stop(`The lab app has changes:\n${dirty}\nRun npm run lab -- reset (or reset --keep to stash them) first.`);
  recordingApp(APP, recording, meta, config.pin, (args, cwd) => git(args, { cwd }));
  recordingHome(CLAUDE, recording, meta, APP);
  if (lockHash() !== installedHash()) { if (!supervised()) ensureInstall(); else { touchRestart(); waitForPackages(); } }
  console.log(`The lab app is where the recorded session ${name} left it: ${where(config)}`);
  const left = git(["status", "--porcelain"]);
  if (left) console.log(`Left uncommitted:\n${left}`);
  console.log(supervised() ? "Its prompts are in the garden's Changes within a few seconds." : "Start the lab (npm run lab) to see its prompts in the garden's Changes.");
} else if (verb === "init") {
  await labInit(config);
} else if (verb === "start") {
  await start(config);
} else {
  stop(`Unknown command ${verb}. See the top of scripts/lab.mjs.`);
}

function reset(config) {
  const home = homedir();
  const outside = [
    [join(home, ".vibegarden", APP_NAME), "Vibegarden's output (pictures, recordings, changes)"],
    [join(home, ".vibegarden", ".sessions", APP_NAME), "Vibegarden's saved sign-ins"],
    [CLAUDE, "the recorded session put on the app"],
  ];
  if (flag("--runtime")) outside.push([process.env.VIBEGARDEN_RUNTIME || join(home, ".vibegarden", ".runtime"), "Playwright and the MCP client Vibegarden installed"]);
  if (flag("--deps")) {
    if (supervised()) stop("Stop npm run lab first: reset --deps reinstalls the packages it runs on.");
    outside.push([join(APP, "node_modules"), "the app's packages, to install again"], [INSTALLS, "every cached install"]);
  }
  const removing = outside.filter(([path]) => existsSync(path));
  const dirty = git(["status", "--porcelain", "--ignored=matching", "--untracked-files=all"]).split("\n").filter((l) => l && !/^!! node_modules\//.test(l));
  console.log(`Resetting the lab app to ${config.pin.slice(0, 7)}`);
  if (dirty.length) {
    if (flag("--keep")) {
      git(["stash", "push", "--include-untracked", "-m", `lab reset ${new Date().toISOString().slice(0, 16)}`]);
      console.log(`- kept ${dirty.length} changed files in a git stash in lab/${APP_NAME}`);
    } else for (const l of dirty) console.log(`- discard ${l.slice(3)}`);
  }
  for (const [path, what] of removing) console.log(`- remove ${what}: ${path.startsWith(LAB) ? relative(root, path) : path.replace(home, "~")}`);
  git(["reset", "--quiet", "--hard"]);
  git(["checkout", "--quiet", "--detach", config.pin]);
  git(["clean", "-fdxq", "-e", "node_modules"]);
  for (const [path] of removing) rmSync(path, { recursive: true, force: true });
  unlinkCheckout();
  if (!supervised()) ensureInstall();
  else { touchRestart(); waitForPackages(); }
  console.log(`Reset: ${where(config)}`);
}

// ---- start: the supervisor

async function start(config) {
  const { appPort, backendPort } = config;
  // A lab already running stops, so this one starts with this checkout's
  // settings (the Dev panel among them); its app and backend let go of their
  // ports a moment after it exits
  if (stopLab()) {
    const busy = async () => (await listening(appPort)) || (await listening(backendPort));
    for (let i = 0; i < 40 && (await busy()); i++) await new Promise((r) => setTimeout(r, 250));
  }
  ensureApp(config, { install: true });
  writeFileSync(SUPERVISOR, String(process.pid));
  for (const port of [appPort, backendPort]) if (await listening(port)) stop(`Port ${port} is busy. Is the lab already running? Change the ports in lab/lab.json otherwise.`);
  const children = new Map();
  const run = (name, args, env = {}) => {
    const child = spawn(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, stdio: ["ignore", "inherit", "inherit"], detached: true });
    children.set(name, child);
    child.once("exit", (code, signal) => { if (children.get(name) === child) { children.delete(name); if (!stopping) console.log(`[lab] ${name} stopped (${signal ?? code}).`); } });
    return child;
  };
  const kill = (name) => new Promise((done) => {
    const child = children.get(name);
    if (!child) return done();
    children.delete(name);
    child.once("exit", () => done());
    try { process.kill(-child.pid, "SIGTERM"); } catch { done(); }
    setTimeout(() => { try { process.kill(-child.pid, "SIGKILL"); } catch {} }, 3000).unref();
  });
  let stopping = false;
  const stopAll = () => {
    stopping = true;
    for (const child of children.values()) { try { process.kill(-child.pid, "SIGTERM"); } catch {} }
    try { if (Number(readFileSync(SUPERVISOR, "utf8")) === process.pid) rmSync(SUPERVISOR); } catch {}
  };
  process.on("SIGINT", () => { stopAll(); process.exit(130); });
  process.on("SIGTERM", () => { stopAll(); process.exit(143); });
  process.on("exit", stopAll);

  const backend = `http://127.0.0.1:${backendPort}`;
  const startBackend = () => run("stand-in backend", ["scripts/lab/backend.mjs", "--port", String(backendPort), "--seed", SEED, "--log", join(LAB, "backend.log")]);
  startBackend();
  const startApp = () => run("app", ["scripts/lab/serve.mjs", "--app", APP, "--port", String(appPort), "--backend", backend], { VIBEGARDEN_DEV: "1" });
  let restarting = Promise.resolve();
  const restartApp = (why) => {
    restarting = restarting.then(async () => {
      const t0 = Date.now();
      console.log(`[lab] ${why}: restarting the app…`);
      await kill("app");
      if (ensureInstall()) console.log("[lab] packages swapped for this commit's lockfile");
      startApp();
      for (let i = 0; i < 200 && !(await listening(appPort)); i++) await new Promise((r) => setTimeout(r, 50));
      console.log(`[lab] app back in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    });
  };
  startApp();
  for (let i = 0; i < 300 && !(await listening(appPort)); i++) await new Promise((r) => setTimeout(r, 50));
  const { garden, lines } = addresses(config);
  console.log(`\n[lab] ${where(config)}\n${lines.map((l) => `[lab] ${l}`).join("\n")}\n[lab] Viewer edits reload the page; engine edits restart the app. Stop with Ctrl-C, or npm run lab -- stop.\n[lab] Dev panel: Dev in the garden's footer, or Shift+D`);
  if (!flag("--no-open") && process.platform === "darwin") spawnSync("open", [garden]);

  // Engine edits: everything in src/ but the viewer, which reloads itself
  const src = join(root, "src");
  let timer = null, changed = new Set();
  watch(src, { recursive: true }, (event, name) => {
    if (!name || !/\.(mjs|js|json)$/.test(name) || name.startsWith(`viewer${sep}`)) return;
    changed.add(name);
    clearTimeout(timer);
    timer = setTimeout(() => { const names = [...changed]; changed = new Set(); restartApp(`src/${names.slice(0, 2).join(", src/")}${names.length > 2 ? ` and ${names.length - 2} more` : ""} changed`); }, 150);
  });
  // An edit to the stand-in restarts it (its seed is read on each request)
  const standIn = join(root, "scripts", "lab", "backend.mjs");
  let backendTimer = null;
  watchFile(standIn, { interval: 250 }, (now, before) => {
    if (now.mtimeMs === before.mtimeMs) return;
    clearTimeout(backendTimer);
    backendTimer = setTimeout(async () => {
      console.log("[lab] scripts/lab/backend.mjs changed: restarting the stand-in backend…");
      await kill("stand-in backend");
      startBackend();
    }, 150);
  });
  // Another lab command moved or reset the app
  if (!existsSync(RESTART)) touchRestart();
  watchFile(RESTART, { interval: 250 }, (now, before) => { if (now.mtimeMs !== before.mtimeMs) restartApp("the lab app was reset or moved to another lockfile"); });
  await new Promise(() => {});
}

// ---- init: the newcomer path, from this checkout

// npm link without the global folder: the package and its command, so the
// app's imports, the hooks and npx all reach this checkout, never npm
function linkCheckout() {
  for (const [at, to] of LINKS) { rmSync(at, { recursive: true, force: true }); mkdirSync(dirname(at), { recursive: true }); symlinkSync(to, at); }
}
function unlinkCheckout() {
  for (const [at] of LINKS) { try { if (lstatSync(at).isSymbolicLink()) rmSync(at); } catch {} }
}

async function labInit(config) {
  ensureApp(config);
  reset(config);
  linkCheckout();
  console.log("\n== vibegarden init --yes, from this checkout");
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^npm_/i.test(k)));
  const out = spawnSync(process.execPath, [join(root, "bin", "vibegarden.mjs"), "init", "--yes", "--no-open"], { cwd: APP, env, stdio: "inherit" });
  if (out.status !== 0) stop(`vibegarden init exited with ${out.status}.`);
  if (supervised()) touchRestart(); // the app's config has the plugin now: the lab stops adding its own

  console.log("\n== Checking what init did");
  const read = (file) => { try { return readFileSync(join(APP, file), "utf8"); } catch { return ""; } };
  const results = [];
  const check = (ok, text, why = "") => { results.push(ok); console.log(`${ok ? "✓" : "✗"} ${text}${ok || !why ? "" : `: ${why}`}`); };
  check(!/"vibegarden":/.test(read("package.json")), "package.json is left alone for a linked copy");
  check(/from\s+["']vibegarden\/vite["']/.test(read("vite.config.ts")), "vite.config.ts has the plugin");
  check(read("AGENTS.md").includes("<!-- vibegarden:changes:start -->") && !read("AGENTS.md").includes("<!-- vibegarden:start -->"), "AGENTS.md asks the coding agent to write down its changes");
  check(/bin\/hook\.mjs\\" turn-end/.test(read(".claude/settings.json")), ".claude/settings.json has the Claude Code hook");
  const npx = spawnSync("npx", ["--no-install", "vibegarden", "--help"], { cwd: APP, env, encoding: "utf8" });
  check(npx.status === 0 && /Vibegarden/.test(npx.stdout), "npx vibegarden runs this checkout", (npx.stderr || "").trim().split("\n").at(-1));

  if (supervised()) {
    // The app restarts with its own config; give it the time a restart takes
    const app = `http://127.0.0.1:${config.appPort}`;
    let up = false;
    for (let i = 0; i < 120 && !up; i++) { await new Promise((r) => setTimeout(r, 250)); try { up = (await fetch(`${app}/vibegarden/status.json`)).ok; } catch {} }
    const get = async (path) => { try { const r = await fetch(app + path); return { status: r.status, text: await r.text() }; } catch (e) { return { status: 0, text: String(e) }; } };
    const garden = await get("/vibegarden/");
    check(garden.status === 200 && /vibegarden/i.test(garden.text), "the garden answers at /vibegarden/", `status ${garden.status}`);
    check((await get("/vibegarden/bubble.js")).status === 200, "the bubble's script is served");
    const page = await get("/");
    check((page.text.match(/\/vibegarden\/bubble\.js/g) ?? []).length === 1, "the app's pages carry the bubble once");
    check((await get("/vibegarden/status.json")).status === 200, "the bubble's status answers");
  } else console.log("(Start npm run lab to check the garden, the bubble and its status too.)");
  const failed = results.filter((ok) => !ok).length;
  console.log(failed ? `\n${failed} of ${results.length} checks failed.` : `\nAll ${results.length} checks passed. The app is set up as a newcomer's would be: its garden is at /vibegarden/ while it runs.`);
  process.exit(failed ? 1 : 0);
}
