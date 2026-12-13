// `vibegarden signin [who]`, and the garden's Sign in button: opens a headed
// Chrome on the running app, waits for the person to sign in, and saves the
// browser state (cookies, storage, IndexedDB) as a journey whose pages the
// garden then pictures too. The file holds session credentials: it is
// written 0600 into ~/.vibegarden/.sessions/<repo>/, outside the output
// folder, and never copied into it. The person signs in; nothing here clicks.
//
// Signed in means the app's session endpoint (default /api/auth/get-session,
// override with --session-path) answers with a user id, or, for an app that
// keeps its session in the browser's storage (Supabase), that the window is
// back on the app with no password field, holding cookies or storage it
// didn't have, twice in a row. Opened on a page the garden couldn't get
// into, a sign-in counts only once a browser with the saved state opens
// that page. Spec: docs/specs/2026-12-12-ground-design.md
import { chmod, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { optionalImport } from "./optional.mjs";
import { roleLabel } from "./journeys.mjs";
import { snapshot } from "./screen.mjs";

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
  const { file } = await openSignin({ repo: dir, app: target.href, who: opt.who, sessionPath: opt.sessionPath,
    onWaiting: () => log("Sign in using the opened browser window. Waiting up to five minutes for a local app session.") });
  log(`Signed in: the garden now pictures ${roleLabel({ name: opt.who })} pages too.`);
  log(`Kept privately in ${file}`);
}

export const SIGNIN_WAIT_MS = 5 * 60_000;
export const SIGNIN_NONE = "No signed-in local session was detected within five minutes";
const POLL_MS = 1000;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const pathOf = (url) => { try { const u = new URL(url); return u.pathname.replace(/\/+$/, "") || "/"; } catch { return null; } };

// The window's state: on the app or not, a password field showing, and a
// fingerprint of what the app keeps for it (cookie names and values, the
// app origin's localStorage)
async function windowState(page, context, origin) {
  let url;
  try { url = page.url(); } catch { return null; }
  const onApp = (() => { try { return new URL(url).origin === origin; } catch { return false; } })();
  if (!onApp) return { onApp, form: false, kept: null, path: null };
  const local = await page.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } return o; }).catch(() => null);
  const form = await page.locator("input[type=password]:visible").count().then((n) => n > 0, () => false);
  const cookies = await context.cookies(origin).catch(() => []);
  const kept = JSON.stringify([cookies.map((c) => `${c.name}=${c.value}`).sort(), Object.entries(local ?? {}).sort()]);
  return { onApp, form, kept, path: pathOf(url) };
}

// Whether a browser holding the saved state opens the address: it lands on
// it, and no sign-in form or gate stands there
async function opensWith(chromium, stateFile, href) {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ storageState: stateFile });
    const page = await context.newPage();
    await page.goto(href, { waitUntil: "domcontentloaded", timeout: 15000 });
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    const s = await snapshot(page);
    const form = await page.locator("input[type=password]:visible").count().then((n) => n > 0, () => false);
    return s.path === pathOf(href) && !s.gate && !form;
  } finally {
    await browser.close();
  }
}

// Opens a headed Chrome on path at app (an address on this machine), waits
// for the person to sign in, and saves the state as who's sign-in. Returns
// { file, opens }: opens is whether a browser with it opened path, null
// when no path was asked for. Throws SIGNIN_NONE when no sign-in came within
// the wait or the window was closed first. onWaiting() once the window shows;
// onPage(page) hands the window to a test, which signs in for the person
export async function openSignin({ repo, app, who = "member", path = null, sessionPath = "/api/auth/get-session", waitMs = SIGNIN_WAIT_MS, headless = false, onWaiting = () => {}, onPage = null, chromium = null } = {}) {
  if (!NAME.test(who) || who === "guest") throw new Error(`${who} can't name a sign-in: use lowercase letters, digits and dashes, like member or admin`);
  chromium ??= (await optionalImport("playwright")).chromium;
  const origin = new URL(app).origin;
  const href = new URL(path ?? "/", app).href;
  const dir = sessionsDir(repo), file = join(dir, `${who}.json`);
  const browser = await chromium.launch(headless ? {} : { channel: "chrome", headless: false });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const tmp = `${file}.${process.pid}.check`;
  try {
    await page.goto(href);
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    onWaiting();
    onPage?.(page);
    const first = await windowState(page, context, origin);
    const deadline = Date.now() + waitMs;
    // A sign-in seen and saved, though path didn't open with it: kept, and
    // said, when the wait ends
    let signedIn = false, steady = null, tried = null, sawForm = !!first?.form;
    while (Date.now() < deadline && !page.isClosed()) {
      let session = false;
      try {
        session = await page.evaluate(async (p) => {
          const response = await fetch(p, { credentials: "include" });
          if (!response.ok) return false;
          const value = await response.json().catch(() => null);
          return Boolean(value?.user?.id);
        }, sessionPath);
      } catch { /* OAuth has navigated away; retry when it returns */ }
      const now = await windowState(page, context, origin);
      if (now?.form) sawForm = true;
      // Back on the app, no form, holding something it didn't: the same
      // twice. Without a page to check it by, only after a form was seen
      const looks = !!now?.onApp && !now.form && now.kept !== first?.kept && (!!path || sawForm);
      const settled = looks && steady === now.kept;
      steady = looks ? now.kept : null;
      if (session || settled) {
        await mkdir(dir, { recursive: true, mode: 0o700 });
        await context.storageState({ path: tmp, indexedDB: true });
        await chmod(tmp, 0o600);
        // Asked for a page: only one that opens with it counts. The same
        // state isn't checked twice
        if (!path) { signedIn = true; break; }
        if (tried !== now?.kept) {
          tried = now?.kept ?? null;
          signedIn = true;
          if (await opensWith(chromium, tmp, href).catch(() => false)) {
            await rename(tmp, file);
            return { file, opens: true };
          }
        }
      }
      await sleep(POLL_MS);
    }
    if (!signedIn) throw new Error(SIGNIN_NONE);
    await rename(tmp, file);
    return { file, opens: path ? false : null };
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
    await browser.close().catch(() => {});
  }
}
