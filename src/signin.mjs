// `vibegarden signin [who]`, and the garden's Sign in button: opens a headed
// Chrome on the running app, waits for the person to sign in, and saves the
// browser state (cookies, storage, IndexedDB) as a journey whose pages the
// garden then pictures too. The file holds session credentials: it is
// written 0600 into ~/.vibegarden/.sessions/<repo>/, outside the output
// folder, and never copied into it. The person signs in; nothing here clicks.
// The window keeps a Chrome profile of its own per app, 0700, in
// ~/.vibegarden/.sessions/.chrome/<repo>/, with the app's own cookies and
// storage cleared each time it opens (signinBrowser).
//
// Signed in means the app's session endpoint (default /api/auth/get-session,
// override with --session-path) answers with a user id, or, for an app that
// keeps its session in the browser's storage (Supabase), that the window is
// back on the app with no password field, holding cookies or storage it
// didn't have, twice in a row. Opened on a page the garden couldn't get
// into, a sign-in counts only once a browser with the saved state opens
// that page. Spec: docs/specs/2026-12-12-ground-design.md
//
// A sign-in can also be this browser's own, handed over by the garden's
// page with no click (src/host/take.mjs): a copy of what the app keeps at
// its address, saved the same way with a mark beside it (<who>.borrowed).
// The person's browser owns that session and renews it; nothing here ever
// does (dropRenewals in src/guard.mjs).
// Spec: docs/specs/2026-12-13-sign-in-tape-design.md
import { createHash } from "node:crypto";
import { chmod, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { optionalImport } from "./optional.mjs";
import { roleLabel } from "./journeys.mjs";
import { snapshot } from "./screen.mjs";
import { dropRenewals, guardWrites } from "./guard.mjs";
import { contextOptions } from "./browser.mjs";
import { loadSettings } from "./settings.mjs";
import { defaultOut, suitePaths } from "./suite-paths.mjs";

const SIGNIN_USAGE = "vibegarden signin [who] [--window] [--url http://localhost:PORT] [--session-path /api/auth/get-session]";
const NAME = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;

// The dot keeps it apart from output folders, which are ~/.vibegarden/<repo>
const sessionsRoot = () => process.env.VIBEGARDEN_SESSIONS ? resolve(process.env.VIBEGARDEN_SESSIONS) : join(homedir(), ".vibegarden", ".sessions");
export const sessionsDir = (repo) => join(sessionsRoot(), basename(resolve(repo)));
// The Chrome window's own profile for this app: beside the saved sign-ins,
// never in the folder the garden reads them from (sessionsPrint in
// src/garden.mjs), so nothing Chrome writes there is taken for a sign-in
export const profileDir = (repo) => join(sessionsRoot(), ".chrome", basename(resolve(repo)));

// Every sign-in saved for this app, as roles: { name, storageState }, and
// borrowed: true for one taken from the person's own browser
export async function savedRoles(repo) {
  const dir = sessionsDir(repo);
  const names = await readdir(dir).catch(() => []);
  return names.filter((file) => file.endsWith(".json") && NAME.test(file.slice(0, -5))).sort()
    .map((file) => ({ name: file.slice(0, -5), storageState: join(dir, file), ...(names.includes(`${file.slice(0, -5)}${BORROWED}`) ? { borrowed: true } : {}) }));
}

// ---- This browser's sign-in ----
const BORROWED = ".borrowed", NO_BORROW = ".no-borrow";
// What the person's browser holds for the app, as a saved sign-in under the
// app's own origin. cookie is the request's Cookie header (HttpOnly ones
// too, without their attributes); seen names those the page's own script
// can read, so the rest are HttpOnly; storage is the origin's localStorage
export function borrowedState({ app, cookie = "", seen = [], storage = {} }) {
  const at = new URL(app), visible = new Set(seen);
  const cookies = [];
  for (const part of String(cookie).split(/;\s*/)) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim(), value = part.slice(eq + 1);
    if (!name || name.startsWith("__vibegarden") || cookies.some((c) => c.name === name)) continue;
    cookies.push({ name, value, domain: at.hostname.replace(/^\[|\]$/g, ""), path: "/", expires: -1, httpOnly: !visible.has(name), secure: /^__(?:Secure|Host)-/.test(name), sameSite: "Lax" });
  }
  const localStorage = Object.entries(storage).filter(([name, value]) => typeof value === "string" && !name.startsWith("vibegarden") && !name.startsWith("__vibegarden")).map(([name, value]) => ({ name, value }));
  return { cookies, origins: localStorage.length ? [{ origin: at.origin, localStorage }] : [] };
}
// The same sign-in, whatever order its parts came in: the app's cookies and
// the app origin's localStorage
export function signinPrint(state, app) {
  const hostname = new URL(app).hostname.replace(/^\[|\]$/g, "");
  const fits = (c) => { const d = String(c.domain ?? "").replace(/^\./, ""); return d === hostname || (LOOPBACK.has(d) && LOOPBACK.has(hostname)); };
  const cookies = (state?.cookies ?? []).filter(fits).map((c) => `${c.name}=${c.value}`).sort();
  const storage = (savedOrigin(state, app)?.localStorage ?? []).map((e) => [e.name, e.value]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return createHash("sha256").update(JSON.stringify([cookies, storage])).digest("hex");
}
export async function savedPrint(repo, who, app) {
  try { return signinPrint(JSON.parse(await readFile(join(sessionsDir(repo), `${who}.json`), "utf8")), app); } catch { return null; }
}
// Written whole, 0600, through a temporary file, with its mark beside it
export async function saveBorrowed(repo, who, state) {
  if (!NAME.test(who) || who === "guest") throw new Error(`${who} can't name a sign-in`);
  const dir = sessionsDir(repo), file = join(dir, `${who}.json`), tmp = `${file}.${process.pid}.tmp`;
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
  await rename(tmp, file);
  await writeFile(join(dir, `${who}${BORROWED}`), `${new Date().toISOString()}\n`, { mode: 0o600 });
  return file;
}
// Only a borrowed one goes: a sign-in the person made in its own window stays
export async function dropBorrowed(repo, who) {
  if (!NAME.test(who)) return false;
  const dir = sessionsDir(repo), mark = join(dir, `${who}${BORROWED}`);
  if (!(await stat(mark).then(() => true, () => false))) return false;
  await rm(join(dir, `${who}.json`), { force: true });
  await rm(mark, { force: true });
  return true;
}
// The journeys the person chose a demo login for (src/demo/): a mark by the
// journey's name and nothing else, since a demo login holds no session
const DEMO = ".demo";
// more: only those they also asked a private copy of the app for, to open
// the pages the demo login couldn't without one
const MORE = "more";
export async function demoRoles(repo, { more = false } = {}) {
  const dir = sessionsDir(repo), names = (await readdir(dir).catch(() => [])).filter((n) => n.endsWith(DEMO) && NAME.test(n.slice(0, -DEMO.length)));
  const asked = more ? await Promise.all(names.map((n) => readFile(join(dir, n), "utf8").then((t) => t === MORE, () => false))) : null;
  return names.filter((_, i) => !asked || asked[i]).map((n) => n.slice(0, -DEMO.length)).sort();
}
export async function setDemo(repo, who, on, { more = false } = {}) {
  if (!NAME.test(who) || who === "guest") throw new Error(`${who} can't name a sign-in`);
  const dir = sessionsDir(repo), file = join(dir, `${who}${DEMO}`);
  if (!on) { await rm(file, { force: true }); return; }
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(file, more ? MORE : "", { mode: 0o600 });
}
// "Don't use it": the garden takes no sign-in from the browser for this app
export const borrowOff = (repo) => stat(join(sessionsDir(repo), NO_BORROW)).then(() => true, () => false);
export async function setBorrowOff(repo, off) {
  const dir = sessionsDir(repo), file = join(dir, NO_BORROW);
  if (!off) { await rm(file, { force: true }); return; }
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(file, "", { mode: 0o600 });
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
  const opt = { who: null, url: null, sessionPath: "/api/auth/get-session", help: false, window: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") opt.help = true;
    else if (arg === "--window") opt.window = true;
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

// The garden at the app's own address, when its page can take this
// journey's sign-in from the browser it is opened in (status.json's
// `signin`): its address there, with the journey to sign in, else null
async function gardenFor(target, who) {
  try {
    const answer = await fetch(new URL("/vibegarden/status.json", target.href), { signal: AbortSignal.timeout(3000) });
    const said = answer.ok ? await answer.json() : null;
    return said?.signin === who ? new URL(`/vibegarden/#signin=${who}`, target.href).href : null;
  } catch { return null; }
}

// open(address) opens the person's default browser; openWindow is the
// Chrome window (openSignin), for tests
export async function signin(argv, { dir = process.cwd(), log = console.log, open = null, openWindow = openSignin } = {}) {
  const opt = parseSigninArgs(argv);
  if (opt.help) { log(SIGNIN_USAGE); return; }
  const { findApp, runningApp } = await import("./host/proxy.mjs");
  const target = opt.url ? await findApp(opt.url, dir) : await runningApp(dir);
  if (!target) throw new Error("Your app isn't running. Start your dev server, or pass --url.");
  // The person's own browser, where they may be signed in already: the
  // garden there takes it with no click, or asks in its sheet. A garden
  // that can't (another account, no garden at the app's address) and
  // --window get the Chrome window
  const garden = opt.window ? null : await gardenFor(target, opt.who);
  if (garden) {
    open ??= (await import("./cli.mjs")).openFile;
    open(garden);
    log("Opened the garden in your browser to sign in.");
    return;
  }
  const { file } = await openWindow({ repo: dir, app: target.href, who: opt.who, sessionPath: opt.sessionPath,
    onWaiting: () => log("Sign in using the opened browser window. Waiting up to five minutes for a local app session.") });
  log(`Signed in: the garden now pictures ${roleLabel({ name: opt.who })} pages too.`);
  log(`Kept privately in ${file}`);
}

export const SIGNIN_WAIT_MS = 5 * 60_000;
export const SIGNIN_NONE = "No signed-in local session was detected within five minutes";
// The person closed the window (or its Chrome) before a sign-in was seen
export const SIGNIN_CLOSED = "The sign-in window was closed before a sign-in.";
// The garden's Cancel closed it: never said, the line is cleared
export const SIGNIN_CANCELLED = "cancelled";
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

// Whether a browser holding the saved state (a file, or the state itself)
// opens one of the addresses: it lands on it, and no sign-in form or gate
// stands there. The first that opens is enough. renewals: false for a
// borrowed sign-in, which this browser must never renew. Like every
// browser that opens the app's pages, it sits behind the writes guard with
// the app's settings, and is pinned as a picture's browser is. kept: every
// page a visitor was stopped at (paths): one that sends a signed-in user on
// to another of them let them in all the same
export async function opensWith(chromium, stateFile, hrefs, { renewals = true, settings = {}, kept = [] } = {}) {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ storageState: stateFile, ...contextOptions(settings) });
    await guardWrites(context, { reads: settings.reads ?? [], writeHosts: settings.writeHosts ?? [] }, { blocked: [] });
    if (!renewals) await dropRenewals(context);
    const page = await context.newPage();
    for (const href of hrefs) {
      const opened = await (async () => {
        await page.goto(href, { waitUntil: "domcontentloaded", timeout: 15000 });
        await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
        const s = await snapshot(page);
        const form = await page.locator("input[type=password]:visible").count().then((n) => n > 0, () => false);
        return (s.path === pathOf(href) || kept.includes(s.path)) && !s.gate && !form;
      })().catch(() => false);
      if (opened) return true;
    }
    return false;
  } finally {
    await browser.close();
  }
}

// The window's browser: Chrome with this app's own profile (profileDir),
// so a sign-in provider remembered there (Google, GitHub) is one click the
// next time. The app's own cookies (every one for its host: a cookie at
// localhost is the same at every port) and its origin's storage are
// cleared before the first page opens, so the sign-in saved is always the
// one the person makes now, never a stale one or another account's. A
// profile in use by another window, or one that can't be cleared, gives
// way to a plain browser of its own, as before. Returns { context, page,
// close, closed }
async function signinBrowser(chromium, { repo, origin, headless }) {
  const options = { viewport: { width: 1280, height: 800 }, ...(headless ? {} : { channel: "chrome", headless: false }) };
  const ended = (context, browser = null) => {
    let gone = false;
    context.on("close", () => { gone = true; });
    browser?.on("disconnected", () => { gone = true; });
    return { context, close: () => (browser ?? context).close(), closed: () => gone };
  };
  let context = null;
  try {
    const dir = profileDir(repo);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await chmod(dir, 0o700);
    context = await chromium.launchPersistentContext(dir, options);
    const host = new URL(origin).hostname.replace(/^\[|\]$/g, "");
    const own = (c) => { const d = String(c.domain ?? "").replace(/^\./, ""); return d === host || (LOOPBACK.has(d) && LOOPBACK.has(host)); };
    const cookies = (await context.cookies()).filter(own);
    for (const domain of new Set(cookies.map((c) => c.domain))) await context.clearCookies({ domain });
    const page = context.pages()[0] ?? await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
    await cdp.detach().catch(() => {});
    if ((await context.cookies()).some(own)) throw new Error("the app's cookies stayed");
    return { ...ended(context), page };
  } catch {
    await context?.close().catch(() => {});
    const { channel, headless: shown, ...rest } = options;
    const browser = await chromium.launch(headless ? {} : { channel, headless: shown });
    const plain = await browser.newContext(rest);
    return { ...ended(plain, browser), page: await plain.newPage() };
  }
}

// Opens a headed Chrome on path at app (an address on this machine), waits
// for the person to sign in, and saves the state as who's sign-in. Returns
// { file, opens }: opens is whether a browser with it opened path, or one
// of also (other pages a visitor is kept out of: a whole journey's sign-in
// has no one page to be judged by, nor one that sends a signed-in user on:
// kept, as opensWith's), null when no path was asked for.
// Throws SIGNIN_NONE when no sign-in came within
// the wait, SIGNIN_CLOSED when the window was closed first, SIGNIN_CANCELLED
// when signal aborted (the garden's Cancel), which closes the window. The
// window comes to the front once it opens. onWaiting() once the window shows;
// onPage(page) hands the window to a test, which signs in for the person
export async function openSignin({ repo, app, who = "member", path = null, also = [], sessionPath = "/api/auth/get-session", waitMs = SIGNIN_WAIT_MS, headless = false, kept = [], onWaiting = () => {}, onPage = null, chromium = null, settings = null, signal = null } = {}) {
  if (!NAME.test(who) || who === "guest") throw new Error(`${who} can't name a sign-in: use lowercase letters, digits and dashes, like member or admin`);
  if (signal?.aborted) throw new Error(SIGNIN_CANCELLED);
  chromium ??= (await optionalImport("playwright")).chromium;
  // The app's own settings, as the pictures use them: a read it names
  // (POST /graphql) gets through the check's writes guard
  settings ??= await suitePaths(repo, defaultOut(repo)).then(loadSettings).then((r) => r.settings, () => ({}));
  const origin = new URL(app).origin;
  const href = new URL(path ?? "/", app).href;
  const hrefs = [href, ...(path ? also : []).map((p) => new URL(p, app).href)];
  const dir = sessionsDir(repo), file = join(dir, `${who}.json`);
  const { context, page, close, closed } = await signinBrowser(chromium, { repo, origin, headless });
  const tmp = `${file}.${process.pid}.check`;
  const gone = () => page.isClosed() || closed();
  // Cancel: the window closes, and the wait ends as a closed window's does
  const cancel = () => { close().catch(() => {}); };
  signal?.addEventListener("abort", cancel, { once: true });
  const ending = (error) => (signal?.aborted ? new Error(SIGNIN_CANCELLED) : error);
  try {
    if (signal?.aborted) throw new Error(SIGNIN_CANCELLED);
    await page.bringToFront().catch(() => {});
    await page.goto(href).catch((error) => { throw gone() ? new Error(SIGNIN_CLOSED) : error; });
    await page.bringToFront().catch(() => {});
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    onWaiting();
    onPage?.(page);
    const first = await windowState(page, context, origin);
    const deadline = Date.now() + waitMs;
    // A sign-in seen and saved, though path didn't open with it: kept, and
    // said, when the wait ends
    let signedIn = false, steady = null, tried = null, sawForm = !!first?.form;
    while (Date.now() < deadline && !gone() && !signal?.aborted) {
      let session = false;
      try {
        session = await page.evaluate(async (p) => {
          const response = await fetch(p, { credentials: "include" });
          if (!response.ok) return false;
          const value = await response.json().catch(() => null);
          return Boolean(value?.user?.id);
        }, sessionPath);
      } catch { /* OAuth has navigated away; retry when it returns */ }
      const now = await windowState(page, context, origin).catch(() => null);
      if (gone()) break;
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
          if (await opensWith(chromium, tmp, hrefs, { settings, kept }).catch(() => false) && !signal?.aborted) {
            await rename(tmp, file);
            await rm(join(dir, `${who}${BORROWED}`), { force: true });
            return { file, opens: true };
          }
        }
      }
      await sleep(POLL_MS);
    }
    // Cancelled: nothing is kept, even a sign-in already seen
    if (signal?.aborted) throw new Error(SIGNIN_CANCELLED);
    if (!signedIn) throw new Error(gone() ? SIGNIN_CLOSED : SIGNIN_NONE);
    await rename(tmp, file);
    // The person's own sign-in now, not this browser's copy
    await rm(join(dir, `${who}${BORROWED}`), { force: true });
    return { file, opens: path ? false : null };
  } catch (error) {
    throw ending(error);
  } finally {
    signal?.removeEventListener("abort", cancel);
    await rm(tmp, { force: true }).catch(() => {});
    await close().catch(() => {});
  }
}
