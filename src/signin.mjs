// `vibegarden signin [who]`: opens a headed Chrome on the running app, waits
// for the person to sign in, and saves the browser state (cookies, storage,
// IndexedDB) as a journey whose pages the garden then pictures too. The file holds session
// credentials: it is written 0600 into ~/.vibegarden/.sessions/<repo>/,
// outside the output folder, and never copied into it.
// Signed in means the app's session endpoint (default /api/auth/get-session,
// override with --session-path) answers with a user id
import { chmod, mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { optionalImport } from "./optional.mjs";
import { roleLabel } from "./journeys.mjs";

const SIGNIN_USAGE = "vibegarden signin [who] [--url http://localhost:PORT] [--session-path /api/auth/get-session]";
const NAME = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;

// The dot keeps it apart from output folders, which are ~/.vibegarden/<repo>
export const sessionsDir = (repo) => process.env.VIBEGARDEN_SESSIONS
  ? join(resolve(process.env.VIBEGARDEN_SESSIONS), basename(resolve(repo)))
  : join(homedir(), ".vibegarden", ".sessions", basename(resolve(repo)));

// Every sign-in saved for this app, as roles: { name, storageState }
export async function savedRoles(repo) {
  const dir = sessionsDir(repo);
  const names = await readdir(dir).catch(() => []);
  return names.filter((file) => file.endsWith(".json") && NAME.test(file.slice(0, -5))).sort()
    .map((file) => ({ name: file.slice(0, -5), storageState: join(dir, file) }));
}

// The saved storage of a sign-in for the app at origin: the entry whose
// origin is that one, else one on another loopback name with the same port
// (a sign-in saved at localhost read by an app at 127.0.0.1)
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
export function savedOrigin(state, origin) {
  const want = new URL(origin);
  const same = (o) => { try { const u = new URL(o.origin); return u.port === want.port && LOOPBACK.has(u.hostname) && LOOPBACK.has(want.hostname); } catch { return false; } };
  return state?.origins?.find((o) => o.origin === want.origin) ?? state?.origins?.find(same) ?? null;
}

// A live frame's sign-in, refreshed in the frame (src/host/frame.mjs), written
// back so the frame and the pictures stay on one session: each entry
// { name, value } sets that key of the app origin's localStorage, a null
// value removes it. Nothing else in the file changes. Written whole, 0600,
// through a temporary file, so a reader never sees half of it
export async function updateSaved(repo, name, origin, entries) {
  if (!NAME.test(name)) throw new Error(`${name} can't name a sign-in`);
  const file = join(sessionsDir(repo), `${name}.json`);
  const state = JSON.parse(await readFile(file, "utf8"));
  const saved = savedOrigin(state, origin);
  if (!saved) return false;
  const storage = saved.localStorage ?? (saved.localStorage = []);
  for (const { name: key, value } of entries) {
    const at = storage.findIndex((e) => e.name === key);
    if (value === null || value === undefined) { if (at >= 0) storage.splice(at, 1); }
    else if (at >= 0) storage[at].value = String(value);
    else storage.push({ name: String(key), value: String(value) });
  }
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
  await rename(tmp, file);
  return true;
}

// The journeys a garden draws: the role config's, then each saved sign-in
// the config doesn't name. A config role laid over a saved sign-in of the
// same name keeps its session unless it names another file, so the config
// can add a user, a label, startPaths and verifyText to a sign-in
export async function journeyRoles(repo, configPath = null) {
  const config = configPath ? JSON.parse(await readFile(resolve(configPath), "utf8")) : {};
  const configured = Array.isArray(config.roles) ? config.roles : [];
  const saved = await savedRoles(repo);
  const merged = configured.map((role) => ({ ...saved.find((s) => s.name === role.name), ...role }));
  return [...merged, ...saved.filter((s) => !configured.some((c) => c.name === s.name))];
}

export function parseSigninArgs(argv) {
  const opt = { who: null, url: null, sessionPath: "/api/auth/get-session", help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") opt.help = true;
    else if (arg === "--url" || arg === "--session-path") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error(`${arg} needs a value`);
      opt[arg === "--url" ? "url" : "sessionPath"] = value;
    } else if (!arg.startsWith("-") && !opt.who) opt.who = arg;
    else throw new Error(`unknown argument ${arg}\nusage: ${SIGNIN_USAGE}`);
  }
  opt.who ??= "member";
  if (!opt.help && (!NAME.test(opt.who) || opt.who === "guest")) throw new Error(`${opt.who} can't name a sign-in: use lowercase letters, digits and dashes, like member or admin`);
  return opt;
}

export async function signin(argv, { dir = process.cwd(), log = console.log } = {}) {
  const opt = parseSigninArgs(argv);
  if (opt.help) { log(SIGNIN_USAGE); return; }
  const { findApp, runningApp } = await import("./host/proxy.mjs");
  const target = opt.url ? await findApp(opt.url, dir) : await runningApp(dir);
  if (!target) throw new Error("Your app isn't running. Start your dev server, or pass --url.");
  const file = join(sessionsDir(dir), `${opt.who}.json`);
  const { chromium } = await optionalImport("playwright");
  const browser = await chromium.launch({ channel: "chrome", headless: false });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  try {
    await page.goto(target.href);
    log("Sign in using the opened browser window. Waiting up to five minutes for a local app session.");
    const deadline = Date.now() + 5 * 60_000;
    let session = false;
    while (Date.now() < deadline && !page.isClosed()) {
      try {
        session = await page.evaluate(async (path) => {
          const response = await fetch(path, { credentials: "include" });
          if (!response.ok) return false;
          const value = await response.json();
          return Boolean(value?.user?.id);
        }, opt.sessionPath);
        if (session) break;
      } catch { /* OAuth has navigated away; retry when it returns */ }
      await new Promise((done) => setTimeout(done, 1000));
    }
    if (!session) throw new Error("No signed-in local session was detected within five minutes");
    await mkdir(sessionsDir(dir), { recursive: true, mode: 0o700 });
    await context.storageState({ path: file, indexedDB: true });
    await chmod(file, 0o600);
    log(`Signed in: the garden now pictures ${roleLabel({ name: opt.who })} pages too.`);
    log(`Kept privately in ${file}`);
  } finally {
    await browser.close();
  }
}
