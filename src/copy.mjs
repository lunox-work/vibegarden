// `vibegarden before <test> --at <rev>`: the app as it was at an earlier
// commit, for a change that is already made. A detached git worktree of the
// commit goes under <out>/worktrees/<id>, outside the scanned repository. It
// gets the app's untracked environment files and, when the lockfile is the
// same, the checkout's node_modules by link; otherwise --install runs there.
// --start runs it on a free loopback port in its own process group. Stopping
// always kills that group, removes the worktree and prunes. The checkout's
// HEAD, index, branches and files are never touched. A record beside each
// copy names the process that owns it, so the next change command removes a
// copy whose owner was killed
import { execFile, execFileSync, spawn } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "node:net";
import { rmSync } from "node:fs";
import { copyFile, lstat, mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

const exec = promisify(execFile);
const git = (repo, ...args) => exec("git", ["--no-optional-locks", "-C", repo, ...args], { maxBuffer: 64 * 1024 * 1024 });
export const COPY_WAIT_MS = 60000;
const INSTALL_MS = 10 * 60000;
const LOCKFILES = ["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb"];

// <rev> → its commit, or the sentence saying there is none
export async function resolveCommit(repo, rev) {
  try {
    const { stdout } = await git(repo, "rev-parse", "--verify", "--quiet", `${rev}^{commit}`);
    const sha = stdout.trim();
    if (sha) return { sha, short: (await git(repo, "rev-parse", "--short", sha)).stdout.trim() };
  } catch {}
  throw new Error(`No commit ${rev} in this repository.`);
}

const alive = (pid) => {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === "EPERM"; }
};
const killGroup = (pid, signal) => { try { process.kill(process.platform === "win32" ? pid : -pid, signal); } catch {} };

async function removeCopy(repo, path) {
  if (repo) await git(repo, "worktree", "remove", "--force", path).catch(() => {});
  await rm(path, { recursive: true, force: true });
  if (repo) await git(repo, "worktree", "prune").catch(() => {});
}

// Copies left by a change command that was killed: its server stopped, its
// worktree removed. A copy whose owner still runs is left alone
export async function sweepCopies(out) {
  const dir = join(out, "worktrees");
  let names;
  try { names = await readdir(dir); } catch { return []; }
  const removed = [], owned = new Set();
  for (const name of names.filter((n) => n.endsWith(".json"))) {
    let record = null;
    try { record = JSON.parse(await readFile(join(dir, name), "utf8")); } catch {}
    const id = name.slice(0, -".json".length);
    if (record && alive(record.pid) && record.pid !== process.pid) { owned.add(id); continue; }
    if (record?.server && alive(record.server)) killGroup(record.server, "SIGKILL");
    await removeCopy(record?.repo, join(dir, id));
    await rm(join(dir, name), { force: true });
    removed.push(id);
  }
  // A folder with no record: its command died before writing one
  for (const name of names.filter((n) => !n.endsWith(".json") && !owned.has(n) && !removed.includes(n))) {
    if (names.includes(`${name}.json`)) continue;
    await rm(join(dir, name), { recursive: true, force: true });
    removed.push(name);
  }
  return removed;
}

const freePort = () => new Promise((resolve, reject) => {
  const server = createServer();
  server.unref();
  server.on("error", reject);
  server.listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => resolve(port)); });
});

// The app's environment files that git doesn't track (.env, .env.local, …),
// at the same places in the copy. Never printed
async function copyEnvFiles(repo, path) {
  const list = async (...flags) => (await git(repo, "ls-files", "--others", "--exclude-standard", "--directory", "-z", ...flags)).stdout.split("\0").filter(Boolean);
  const files = [...new Set([...(await list()), ...(await list("--ignored"))])].filter((f) => !f.endsWith("/") && /^\.env(?:\..+)?$/.test(basename(f)));
  for (const file of files) {
    await mkdir(dirname(join(path, file)), { recursive: true });
    await copyFile(join(repo, file), join(path, file));
  }
}

const readOrNull = (file) => readFile(file).catch(() => null);
const exists = (file) => lstat(file).then(() => true, () => false);
// The command's own last lines: npm's notices about itself (a newer npm)
// would otherwise push the app's error out of them
const lines = (output) => { const t = output.trim().split("\n").filter((l) => !/^npm notice\b/.test(l)).slice(-5).join("\n").trim(); return t ? `:\n${t}` : ": (none)"; };

// A command in the copy, with its last lines kept for the sentence when it
// fails. Its own process group, so stopping it stops what the shell started
function launch(command, cwd, env = {}) {
  const child = spawn(command, { cwd, shell: true, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
  const state = { child, output: "", exited: null };
  const keep = (chunk) => { state.output = (state.output + chunk).slice(-4000); };
  child.stdout.on("data", keep);
  child.stderr.on("data", keep);
  child.on("exit", (code, signal) => { state.exited = { code, signal }; });
  child.on("error", (error) => { state.exited = { code: null, signal: null, error }; });
  return state;
}

async function install(command, cwd, short) {
  const run = launch(command, cwd);
  const end = Date.now() + INSTALL_MS;
  while (!run.exited && Date.now() < end) await new Promise((r) => setTimeout(r, 100));
  if (!run.exited) { killGroup(run.child.pid, "SIGKILL"); throw new Error(`--install stopped after ${INSTALL_MS / 1000} s. Its last lines${lines(run.output)}`); }
  if (run.exited.error) throw new Error(`--install couldn't start: ${run.exited.error.message}`);
  if (run.exited.code !== 0) throw new Error(`--install ${run.exited.signal ? `was stopped by ${run.exited.signal}` : `exited with ${run.exited.code}`}. Its last lines${lines(run.output)}`);
}

// Same lockfile: link the checkout's node_modules (in the app's folder and
// at the repository's root, for workspaces). Different: --install, or stop
async function dependencies({ repo, path, appRel, installCommand, short }) {
  const folders = [...new Set([appRel || "", ""])];
  let differ = false;
  for (const folder of folders) for (const lock of LOCKFILES) {
    const [now, then] = await Promise.all([readOrNull(join(repo, folder, lock)), readOrNull(join(path, folder, lock))]);
    if ((now === null) !== (then === null) || (now && !now.equals(then))) differ = true;
  }
  if (differ) {
    if (!installCommand) throw new Error(`The app's dependencies differ at ${short}. Add --install with the command that installs them.`);
    await install(installCommand, join(path, appRel || ""), short);
    return "installed";
  }
  for (const folder of folders) {
    const from = join(repo, folder, "node_modules"), to = join(path, folder, "node_modules");
    if ((await exists(from)) && !(await exists(to))) await symlink(from, to, "dir");
  }
  return "linked";
}

// The app itself, started for one recording when no dev server answers
// (`before` and `after` without --url): its own dev script through its
// package manager, on the port its setup names, else its framework's usual
// one, which nothing answered on. Returns { url, stop, stopNow }, or null
// when there is no dev script or no port to wait on. stop() is safe to call
// more than once; nothing is left running
export async function startApp({ dir, waitMs = COPY_WAIT_MS, say = () => {}, onStop = () => {} }) {
  let pkg;
  try { pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8")); } catch { return null; }
  if (typeof pkg?.scripts?.dev !== "string") return null;
  const { configuredPort } = await import("./host/proxy.mjs");
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const port = (await configuredPort(dir)) ?? (deps.vite ? 5173 : deps.next ? 3000 : null);
  if (!port) return null;
  const { packageManager } = await import("./init.mjs");
  const command = `${await packageManager(dir)} run dev`;
  say(`Your app isn't running, so starting it with ${command}…`);
  // BROWSER=none: a dev server set to open a window doesn't
  const server = launch(command, dir, { BROWSER: "none" });
  let stopped = null;
  const halt = async () => {
    if (server.exited) return;
    killGroup(server.child.pid, "SIGTERM");
    const end = Date.now() + 3000;
    while (!server.exited && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
    if (!server.exited) killGroup(server.child.pid, "SIGKILL");
  };
  const stop = () => (stopped ??= halt().then(() => say("Stopped it again.")));
  const stopNow = () => { if (!server.exited) killGroup(server.child.pid, "SIGKILL"); };
  onStop(stop, stopNow);
  const url = new URL(`http://localhost:${port}/`);
  try {
    const end = Date.now() + waitMs;
    for (;;) {
      if (server.exited) {
        if (server.exited.error) throw new Error(`${command} couldn't start: ${server.exited.error.message}`);
        throw new Error(`${command} stopped before it answered (${server.exited.signal ? `stopped by ${server.exited.signal}` : `exit ${server.exited.code}`}). Its last lines${lines(server.output)}`);
      }
      const answered = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(2000) }).then(() => true, () => false);
      if (answered) break;
      if (Date.now() > end) throw new Error(`${command} didn't answer at :${port} within ${Math.round(waitMs / 1000)} s. Its last lines${lines(server.output)}`);
      await new Promise((r) => setTimeout(r, 200));
    }
  } catch (error) {
    stopped = halt();
    await stopped;
    throw error;
  }
  return { url: url.href, command, stop, stopNow };
}

// Starts the app at <rev> from a copy and waits until it answers. Returns
// { url, short, sha, stop, stopNow }; stop() is safe to call more than once.
// stopNow() does the same without waiting, for a signal handler: other
// handlers (Playwright's) exit the process once their own await settles, so
// anything after an await in ours might never run
export async function startCopy({ repo, appRel = "", out, id, rev, start, installCommand = null, baseUrl, waitMs = COPY_WAIT_MS, say = () => {}, onStop = () => {} }) {
  const { sha, short } = await resolveCommit(repo, rev);
  const dir = join(out, "worktrees"), path = join(dir, id), recordFile = join(dir, `${id}.json`);
  await mkdir(dir, { recursive: true });
  const record = { pid: process.pid, repo, server: null };
  await writeFile(recordFile, JSON.stringify(record));
  let server = null, stopped = null;
  const stop = () => (stopped ??= (async () => {
    if (server && !server.exited) {
      killGroup(server.child.pid, "SIGTERM");
      const end = Date.now() + 3000;
      while (!server.exited && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
      if (!server.exited) killGroup(server.child.pid, "SIGKILL");
    }
    await removeCopy(repo, path);
    await rm(recordFile, { force: true });
  })());
  const stopNow = () => {
    if (server && !server.exited) killGroup(server.child.pid, "SIGKILL");
    const sync = (...args) => { try { execFileSync("git", ["--no-optional-locks", "-C", repo, ...args], { stdio: "ignore" }); } catch {} };
    sync("worktree", "remove", "--force", path);
    rmSync(path, { recursive: true, force: true });
    sync("worktree", "prune");
    rmSync(recordFile, { force: true });
  };
  // Handed out at once, so an interrupt while the copy boots still stops it
  onStop(stop, stopNow);
  try {
    say(`Starting the app at ${short} from a copy…`);
    await git(repo, "worktree", "add", "--detach", path, sha);
    await copyEnvFiles(repo, path);
    await dependencies({ repo, path, appRel, installCommand, short });
    const port = await freePort();
    server = launch(start.replaceAll("{port}", String(port)), join(path, appRel || ""), { PORT: String(port) });
    record.server = server.child.pid;
    await writeFile(recordFile, JSON.stringify(record));
    const url = new URL(baseUrl);
    url.hostname = "127.0.0.1";
    url.port = String(port);
    const end = Date.now() + waitMs;
    for (;;) {
      if (server.exited) {
        if (server.exited.error) throw new Error(`--start couldn't start: ${server.exited.error.message}`);
        throw new Error(`The copy at ${short} stopped before it answered (${server.exited.signal ? `stopped by ${server.exited.signal}` : `exit ${server.exited.code}`}). Its last lines${lines(server.output)}`);
      }
      const answered = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(2000) }).then(() => true, () => false);
      if (answered) break;
      if (Date.now() > end) throw new Error(`The copy at ${short} didn't answer within ${Math.round(waitMs / 1000)} s. Its last lines${lines(server.output)}`);
      await new Promise((r) => setTimeout(r, 200));
    }
    return { url: url.href, short, sha, path, stop, stopNow };
  } catch (error) {
    await stop();
    throw error;
  }
}
