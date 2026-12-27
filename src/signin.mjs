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
// Signed in means the app's session endpoint (SESSION_PATHS, or the one
// given with --session-path) answers with a user, or, for an app that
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
import { chmod, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { optionalImport } from "./optional.mjs";
import { roleLabel, roleUser } from "./journeys.mjs";
import { SESSION_WAIT_MS, STOPPED, look, readsNotFound, snapshot, stillWaiting, stoppedOn } from "./screen.mjs";
import { appPath, pageHref } from "./app-base.mjs";
import { SESSION_DB_WORDS, SESSION_PATHS, elsewhere, looksLikeSession, readSessionDbs, sessionNamed } from "./signin-words.mjs";
import { MAX_SESSION, MAX_SESSION_KEYS, MAX_SESSION_VALUE, SESSION_MARK, holdSessionStorage, readSessionStorage, withSessionStorage } from "./session-storage.mjs";
import { exists, firstLine, writeWhole } from "./util.mjs";
import { sameUnderLocale } from "./locale.mjs";
import { DUE_MS, copyEnds, peopleIn, withoutRefresh } from "./no-refresh.mjs";
import { dropRenewals, guardOf, guardWrites } from "./guard.mjs";
import { contextOptions } from "./browser.mjs";
import { loadSettings } from "./settings.mjs";
import { defaultOut, homeName, sessionsRoot, suitePaths } from "./suite-paths.mjs";

const SIGNIN_USAGE = "vibegarden signin [who] [--window] [--url http://localhost:PORT] [--session-path /api/auth/session]";
const NAME = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;

// Each project's own folder under sessionsRoot, named as its output folder is (homeName)
export const sessionsDir = (repo) => join(sessionsRoot(), homeName(repo));
// The Chrome window's own profile for this app: beside the saved sign-ins,
// never in the folder the garden reads them from (sessionsPrint in
// src/garden.mjs), so nothing Chrome writes there is taken for a sign-in
export const profileDir = (repo) => join(sessionsRoot(), ".chrome", homeName(repo));

// Every sign-in saved for this app, as roles: { name, storageState }, and
// borrowed: true for one taken from the person's own browser, dev: true for
// one the app made through a dev sign-in the person set (src/dev-signin.mjs)
export async function savedRoles(repo) {
  const dir = sessionsDir(repo);
  const names = await readdir(dir).catch(() => []);
  return names.filter((file) => file.endsWith(".json") && NAME.test(file.slice(0, -5))).sort()
    .map((file) => ({ name: file.slice(0, -5), storageState: join(dir, file), ...(names.includes(`${file.slice(0, -5)}${BORROWED}`) ? { borrowed: true } : names.includes(`${file.slice(0, -5)}${DEV}`) ? { dev: true } : {}) }));
}

// ---- This browser's sign-in ----
const BORROWED = ".borrowed", NO_BORROW = ".no-borrow";
// Beside a sign-in a dev sign-in made (src/dev-signin.mjs): another one
// saved in its place takes its mark away
const DEV = ".dev";
// When a sign-in the person made was saved, beside it: the live frame puts
// each one in place once, and a renewal written into the file isn't a new one
const SINCE = ".since";
export const savedSince = (file) => readFile(file.replace(/\.json$/, SINCE), "utf8").then((t) => t.trim() || null, () => null);
// Every sign-in of this app's, forgotten: the saved ones, "don't use this
// browser's", and the Chrome window's own profile, which may still be signed
// in to a provider. Returns how many sign-ins there were
export async function forgetSignins(repo) {
  // Its own folder alone (homeName), never the one every app's are in
  const name = homeName(repo);
  if (!name || name === ".chrome") throw new Error(`Won't remove the sign-ins of ${repo}`);
  const saved = await savedRoles(repo);
  await Promise.all([sessionsDir(repo), profileDir(repo)].map((dir) => rm(dir, { recursive: true, force: true, maxRetries: 3 })));
  return saved.length;
}
// What the person's browser holds for the app, as a saved sign-in under the
// app's own origin. cookie is the request's Cookie header (HttpOnly ones
// too, without their attributes); seen names those the page's own script
// can read, so the rest are HttpOnly; storage is the origin's localStorage;
// indexedDB its sign-in library's own databases (readSessionDbs in
// src/signin-words.mjs), turned into Playwright's storageState shape (a
// key path is keyPath when a string, keyPathArray when a list, and left out
// when there is none: newContext refuses any other); session the tab's
// sessionStorage, of which only keys whose names or values look like a
// session's are kept (MAX_SESSION at most), carried beside localStorage
// (src/session-storage.mjs). With no
// refresh token anywhere in it (withoutRefresh in src/no-refresh.mjs): the
// copy can only run out, never be renewed but by the person's own browser
export function borrowedState({ app, cookie = "", seen = [], storage = {}, indexedDB = [], session = {} }) {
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
  const dbs = playwrightDbs(indexedDB);
  const sessionStorage = [];
  let size = 0;
  for (const [name, value] of Object.entries(session ?? {})) {
    if (sessionStorage.length >= MAX_SESSION_KEYS || typeof value !== "string" || value.length > MAX_SESSION_VALUE || name.startsWith("vibegarden") || name.startsWith("__vibegarden") || !sessionNamed(name, value) || size + name.length + value.length > MAX_SESSION) continue;
    size += name.length + value.length;
    sessionStorage.push({ name, value });
  }
  const any = localStorage.length || dbs.length || sessionStorage.length;
  return withoutRefresh({ cookies, origins: any ? [{ origin: at.origin, localStorage, ...(dbs.length ? { indexedDB: dbs } : {}), ...(sessionStorage.length ? { sessionStorage } : {}) }] : [] }).state;
}
const keyPathOf = (k) => (typeof k === "string" ? { keyPath: k } : Array.isArray(k) ? { keyPathArray: k } : {});
// Databases as the page reads them (readSessionDbs), in Playwright's shape
function playwrightDbs(dbs = []) {
  return dbs.map((d) => ({ ...d, stores: (d.stores ?? []).map(({ keyPath, keyPathArray, indexes = [], ...s }) => ({ ...s, ...keyPathOf(keyPathArray ?? keyPath), indexes: indexes.map(({ keyPath: k, keyPathArray: ka, ...x }) => ({ ...x, ...keyPathOf(ka ?? k) })) })) }));
}
// The same sign-in, whatever order its parts came in: the app's cookies and
// the app origin's localStorage
export function signinPrint(state, app) {
  const hostname = new URL(app).hostname.replace(/^\[|\]$/g, "");
  const fits = (c) => { const d = String(c.domain ?? "").replace(/^\./, ""); return d === hostname || (LOOPBACK.has(d) && LOOPBACK.has(hostname)); };
  const cookies = (state?.cookies ?? []).filter(fits).map((c) => `${c.name}=${c.value}`).sort();
  const storage = (savedOrigin(state, app)?.localStorage ?? []).map((e) => [e.name, e.value]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  // Its databases and its sessionStorage, where it has any: a print of a
  // state without stays as it was
  const dbs = savedOrigin(state, app)?.indexedDB ?? [];
  const session = (savedOrigin(state, app)?.sessionStorage ?? []).map((e) => [e.name, e.value]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return createHash("sha256").update(JSON.stringify(session.length ? [cookies, storage, dbs, session] : dbs.length ? [cookies, storage, dbs] : [cookies, storage])).digest("hex");
}
// A saved sign-in as it is in its file, or null
export const savedState = (repo, who) => (NAME.test(who) ? readFile(join(sessionsDir(repo), `${who}.json`), "utf8").then(JSON.parse).catch(() => null) : Promise.resolve(null));
export async function savedPrint(repo, who, app) {
  const state = await savedState(repo, who);
  try { return state ? signinPrint(state, app) : null; } catch { return null; }
}
// Written whole, 0600, through a temporary file, with its mark beside it
export async function saveBorrowed(repo, who, state) {
  if (!NAME.test(who) || who === "guest") throw new Error(`${who} can't name a sign-in`);
  const dir = sessionsDir(repo), file = join(dir, `${who}.json`);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeWhole(file, JSON.stringify(state, null, 2), { mode: 0o600 });
  await rm(join(dir, `${who}${SINCE}`), { force: true });
  await rm(join(dir, `${who}${DEV}`), { force: true });
  await writeFile(join(dir, `${who}${BORROWED}`), `${new Date().toISOString()}\n`, { mode: 0o600 });
  return file;
}
// Only a borrowed one goes: a sign-in the person made in its own window stays
export async function dropBorrowed(repo, who) {
  if (!NAME.test(who)) return false;
  const dir = sessionsDir(repo), mark = join(dir, `${who}${BORROWED}`);
  if (!(await exists(mark))) return false;
  await rm(join(dir, `${who}.json`), { force: true });
  await rm(mark, { force: true });
  return true;
}
// The journeys the person chose a demo login for (src/demo/): a mark by the
// journey's name and nothing else, since a demo login holds no session.
// One that opened a page is used without being chosen, unless the person
// stopped using it: then a mark of its own (NO_DEMO) keeps it off
const DEMO = ".demo", NO_DEMO = ".no-demo";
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
  await rm(join(dir, `${who}${NO_DEMO}`), { force: true });
  if (!on) { await rm(file, { force: true }); return; }
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(file, more ? MORE : "", { mode: 0o600 });
}
// The journeys whose demo login the person stopped using
export async function demoStopped(repo) {
  return (await readdir(sessionsDir(repo)).catch(() => [])).filter((n) => n.endsWith(NO_DEMO) && NAME.test(n.slice(0, -NO_DEMO.length))).map((n) => n.slice(0, -NO_DEMO.length)).sort();
}
export async function stopDemo(repo, who) {
  if (!NAME.test(who) || who === "guest") throw new Error(`${who} can't name a sign-in`);
  const dir = sessionsDir(repo);
  await setDemo(repo, who, false);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(join(dir, `${who}${NO_DEMO}`), "", { mode: 0o600 });
}
// Whose this browser's sign-in is, as the person said it on another
// signed-in user's tape (Use this browser's sign-in): while it names one,
// the first signed-in user takes it with no click no more, until the person
// says it is theirs on their own tape. Spec:
// docs/specs/2026-12-18-sign-in-that-holds-design.md, D1
const BROWSER_IS = ".browser-is";
export const browserIs = (repo) => readFile(join(sessionsDir(repo), BROWSER_IS), "utf8").then((t) => (NAME.test(t.trim()) ? t.trim() : null), () => null);
export async function setBrowserIs(repo, who) {
  const dir = sessionsDir(repo), file = join(dir, BROWSER_IS);
  if (!who) { await rm(file, { force: true }); return; }
  if (!NAME.test(who) || who === "guest") throw new Error(`${who} can't name a sign-in`);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(file, `${who}\n`, { mode: 0o600 });
}
// "Don't use it": the garden takes no sign-in from the browser for this app
export const borrowOff = (repo) => exists(join(sessionsDir(repo), NO_BORROW));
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
// A saved cookie that belongs to the app's host name
export const cookieFits = (cookie, hostname) => {
  const bare = (h) => String(h ?? "").replace(/^\.|^\[|\]$/g, ""), domain = bare(cookie.domain), host = bare(hostname);
  const local = (h) => LOOPBACK.has(h) || h === "::1";
  return domain === host || (local(domain) && local(host));
};
export function savedOrigin(state, origin) {
  const want = new URL(origin);
  const same = (o) => { try { const u = new URL(o.origin); return u.port === want.port && LOOPBACK.has(u.hostname) && LOOPBACK.has(want.hostname); } catch { return false; } };
  return state?.origins?.find((o) => o.origin === want.origin) ?? state?.origins?.find(same) ?? null;
}

// The same sign-in for a browser that opens the app at another of this
// machine's names: what was saved at 127.0.0.1 is put at localhost, since a
// browser keeps the two apart and would open the app signed out. One saved at
// the name asked for stays as it is
export function stateAt(state, app) {
  const { origin, hostname } = new URL(app), saved = savedOrigin(state, app);
  const own = (state?.cookies ?? []).some((c) => String(c.domain ?? "").replace(/^\./, "") === hostname);
  return {
    ...state,
    cookies: (state?.cookies ?? []).map((c) => (!own && LOOPBACK.has(hostname) && cookieFits(c, hostname) ? { ...c, domain: hostname } : c)),
    origins: (state?.origins ?? []).map((o) => (o === saved && o.origin !== origin ? { ...o, origin } : o)),
  };
}

// What the app's session endpoint says of a sign-in ({ user, … }), asked with
// the app's own cookies alone, or null
async function sessionOf(state, app) {
  const { hostname } = new URL(app), cookie = (state.cookies ?? []).filter((c) => cookieFits(c, hostname)).map((c) => `${c.name}=${c.value}`).join("; ");
  if (!cookie) return null;
  for (const path of SESSION_PATHS) {
    const said = await fetch(new URL(path, app), { headers: { cookie, accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(3000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (said?.user) return said;
  }
  return null;
}
// A sign-in about to be saved, with whose it is where only the app can say
// (a cookie no one else can read: Auth.js's, Better Auth's), as a print. What
// was seen as one person is never shown as another's (accountIn)
export async function withAccount(state, app) {
  const user = peopleIn(state) ? null : (await sessionOf(state, app))?.user, who = user?.id ?? user?.email;
  return who ? { ...state, account: createHash("sha256").update(String(who)).digest("hex") } : state;
}

// The journey a sign-in is, by what the app compares to tell its people
// apart (src/people.mjs): asked of its session endpoint, else read from the
// session or token the browser keeps. Null when neither says, or only one
// kind of person signs in. Only what the state holds for the app is used: a
// sign-in window's also holds a provider's (Google), which is never sent
export async function whose(state, app, roles) {
  const people = roles.filter((r) => r.fields && Object.keys(r.fields).length);
  if (people.length < 2) return null;
  const kept = [...(savedOrigin(state, app)?.localStorage ?? []), ...(savedOrigin(state, app)?.sessionStorage ?? [])];
  const told = [];
  const said = await sessionOf(state, app);
  if (said) told.push(said);
  for (const { value } of kept) {
    for (const text of [value, ...[...value.matchAll(/eyJ[\w-]+\.(eyJ[\w-]+)\./g)].map((m) => Buffer.from(m[1], "base64url").toString())]) try { const v = JSON.parse(text); if (v && typeof v === "object") told.push(v); } catch { /* no JSON */ }
  }
  const held = {};
  const read = (v, depth = 0) => { if (!v || typeof v !== "object" || depth > 4) return; for (const [k, x] of Object.entries(v)) if (typeof x === "string") (held[k] ??= new Set()).add(x); else read(x, depth + 1); };
  told.forEach((v) => read(v));
  // The one whose every told field is theirs, by the most fields
  const score = (r) => { const known = Object.entries(r.fields).filter(([k]) => held[k]); return known.length && known.every(([k, v], i) => held[k].has(v) || (i > 0 && k === "role")) ? known.filter(([k, v]) => held[k].has(v)).length : 0; };
  const best = people.map((r) => [r, score(r)]).sort((a, b) => b[1] - a[1]);
  return best[0][1] > 0 && best[0][1] > (best[1]?.[1] ?? 0) ? best[0][0].name : null;
}
// The other user a sign-in asked for as who is, or null: theirs, not told, or
// asked for under a name that is no kind of person in the code
export async function someoneElse(state, app, roles, who) {
  if (!roles.some((r) => r.name === who && r.fields)) return null;
  const is = await whose(state, app, roles);
  return is && is !== who ? is : null;
}

// A live frame's sign-in, refreshed in the frame (src/host/frame.mjs), written
// back so the frame and the pictures stay on one session: each entry
// { name, value } sets that key of the app origin's localStorage, a null
// value removes it. cookies, { name, value, expires }, are the app's own
// renewed by its server. Nothing else in the file changes. Written whole, 0600,
// through a temporary file, so a reader never sees half of it
export async function updateSaved(repo, name, origin, entries, cookies = []) {
  if (!NAME.test(name)) throw new Error(`${name} can't name a sign-in`);
  const file = join(sessionsDir(repo), `${name}.json`);
  const state = JSON.parse(await readFile(file, "utf8"));
  const saved = savedOrigin(state, origin);
  // Cookies renewed: one the sign-in already holds, its value and its end
  let changed = !!saved;
  for (const { name: key, value, expires } of cookies) {
    const cookie = state.cookies?.find((c) => c.name === key && cookieFits(c, new URL(origin).hostname));
    if (cookie) { Object.assign(cookie, { value, ...(expires !== undefined ? { expires } : {}) }); changed = true; }
  }
  if (!changed) return false;
  const storage = saved ? saved.localStorage ?? (saved.localStorage = []) : [];
  for (const { name: key, value } of entries) {
    const at = storage.findIndex((e) => e.name === key);
    if (value === null || value === undefined) { if (at >= 0) storage.splice(at, 1); }
    else if (at >= 0) storage[at].value = String(value);
    else storage.push({ name: String(key), value: String(value) });
  }
  await writeWhole(file, JSON.stringify(state, null, 2), { mode: 0o600 });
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
  const opt = { who: null, url: null, sessionPath: null, help: false, window: false };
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
  const { scanRepository } = await import("./scan.mjs");
  const isOther = async (state) => someoneElse(state, target.href, (await scanRepository(dir)).roles, opt.who);
  const { file, is } = await openWindow({ repo: dir, isOther, app: target.href, who: opt.who, sessionPath: opt.sessionPath,
    onWaiting: () => log("Sign in using the opened browser window. Waiting up to five minutes for a local app session.") });
  if (is) {
    log(`Signed in as ${roleUser({ name: is })}, not ${roleUser({ name: opt.who })}: kept for ${roleUser({ name: is })}. Run it again to sign in as ${roleUser({ name: opt.who })}.`);
    log(`Kept privately in ${file}`);
    return;
  }
  log(`Signed in: the garden now pictures ${roleLabel({ name: opt.who })} pages too.`);
  log(`Kept privately in ${file}`);
}

const SIGNIN_WAIT_MS = 5 * 60_000;
// Where an app says who is signed in: Better Auth's endpoint, then Auth.js's,
// whose user often has an email and no id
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
// app origin's localStorage, its sign-in library's own databases in
// IndexedDB, where Firebase keeps its session, and the tab's sessionStorage,
// which is saved beside the rest: session)
async function windowState(page, context, origin) {
  let url;
  try { url = page.url(); } catch { return null; }
  const onApp = (() => { try { return new URL(url).origin === origin; } catch { return false; } })();
  if (!onApp) return { onApp, form: false, kept: null, path: null, session: [] };
  const local = await page.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } return o; }).catch(() => null);
  const form = await page.locator("input[type=password]:visible").count().then((n) => n > 0, () => false);
  const cookies = await context.cookies(origin).catch(() => []);
  const dbs = await page.evaluate(readSessionDbs, SESSION_DB_WORDS).catch(() => []);
  const session = await page.evaluate(readSessionStorage, SESSION_MARK).catch(() => []);
  const kept = JSON.stringify([cookies.map((c) => `${c.name}=${c.value}`).sort(), Object.entries(local ?? {}).sort(), ...(dbs.length || session.length ? [dbs] : []), ...(session.length ? [session.map((e) => [e.name, e.value]).sort()] : [])]);
  return { onApp, form, kept, path: pathOf(url), session };
}

// Whether a browser holding the saved state (a file, or the state itself)
// opens one of the addresses: it lands on it, nothing stands in its place
// by the pictures' own rule (stoppedOn in src/screen.mjs) nor a password
// field, and it shows something a visitor wasn't shown there (seen: the
// key of the screen a visitor was shown, by path, where the pictures kept
// one). The first that opens is enough, unless the next two show the very
// same screen at addresses of their own: an app that says "this account has
// no profile" on every page, in whatever language, let nobody in. One that
// differs, is sent on, or doesn't answer soon says nothing against it, and
// with fewer than two more to try the first stands. renewals: false for a
// borrowed sign-in, which this browser must never renew. Like every
// browser that opens the app's pages, it sits behind the writes guard with
// the app's settings, and is pinned as a picture's browser is. kept: every
// page a visitor was stopped at (paths): one that sends a signed-in user on
// to another of them let them in all the same.
// onTry({ path, why }): each address as it was tried, why null for one that opened.
// browser: a browser to use and leave open (the garden's kept one), or a
// function giving one or a promise of one; only the context made here is
// closed. Without one, or where it can't be had, a browser is launched for
// the check and closed after it. signal: on abort the context closes at
// once and the check ends as one that didn't answer in time (OPENS_LATE).
// base: where the app serves its pages (src/app-base.mjs): hrefs are under
// it, and where the browser ended is read back to the app's own path, as
// kept and seen name them
export const OPENS_LATE = "didn't answer in time", SAME_SCREEN = "shows what a visitor is shown", SAME_EVERYWHERE = "shows the same screen on every page", STILL_WAITING = "was still loading", RAN_OUT = "its session ran out: the app asked to renew it";
export async function opensWith(chromium, stateFile, hrefs, { renewals = true, settings = {}, kept = [], seen = {}, notFound = [], locales = [], onTry = () => {}, browser = null, signal = null, base = "" } = {}) {
  const late = () => !!signal?.aborted, pathOf = (href) => appPath(href, base);
  if (late()) return false;
  const given = await Promise.resolve().then(() => (typeof browser === "function" ? browser() : browser)).then((b) => (b?.isConnected?.() ? b : null), () => null);
  const own = given ? null : await chromium.launch();
  // Closed once, and waited for by whoever asks next: a second close()
  // of a context returns before the first has ended
  let context = null, shutting = null;
  const shut = () => (shutting ??= context ? context.close().catch(() => {}) : null);
  const stop = () => { shut(); };
  // Whether the two addresses after one that opened show its very screen
  const sameEverywhere = async (page, href, all) => {
    const next = all.slice(all.indexOf(href) + 1, all.indexOf(href) + 3);
    if (next.length < 2) return false;
    try {
      const first = await snapshot(page, base);
      if (first.path !== pathOf(href) || !first.text) return false;
      for (const other of next) {
        await page.goto(other, { waitUntil: "domcontentloaded", timeout: 3000 });
        await page.waitForLoadState("networkidle", { timeout: 2000 }).catch(() => {});
        const s = await snapshot(page, base);
        if (s.path !== pathOf(other) || s.key !== first.key) return false;
      }
      return !late();
    } catch { return false; }
  };
  signal?.addEventListener("abort", stop, { once: true });
  try {
    if (late()) return false;
    context = await (given ?? own).newContext({ storageState: stateFile, ...contextOptions(settings) });
    if (late()) return false;
    // Its sessionStorage, which Playwright's state has no place for
    await holdSessionStorage(context, typeof stateFile === "string" ? await readFile(stateFile, "utf8").then(JSON.parse, () => null) : stateFile);
    await guardWrites(context, guardOf(settings), { blocked: [] });
    const dropped = [];
    if (!renewals) await dropRenewals(context, { dropped });
    const page = await context.newPage();
    for (const href of hrefs) {
      if (late()) return false;
      const found = await (async () => {
        await page.goto(href, { waitUntil: "domcontentloaded", timeout: 15000 });
        await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
        let s = await snapshot(page, base), screen = await look(page, s);
        // Still waiting: a while longer, for the page or where it is sent
        for (const end = Date.now() + SESSION_WAIT_MS; stillWaiting(screen) && !elsewhere(s.url, href) && Date.now() < end && !late();) {
          await new Promise((done) => setTimeout(done, 400));
          s = await snapshot(page, base);
          screen = await look(page, s);
        }
        // The not-found page a guard draws while the session is still being
        // read: a moment longer for it to give way to the page
        for (const end = Date.now() + 4000; notFound.includes(pathOf(href)) && readsNotFound(s) && !elsewhere(s.url, href) && Date.now() < end && !late();) {
          await new Promise((done) => setTimeout(done, 400));
          s = await snapshot(page, base);
          screen = await look(page, s);
        }
        const form = await page.locator("input[type=password]:visible").count().then((n) => n > 0, () => false);
        const away = elsewhere(s.url, href);
        // The page itself with a language put in front (/en/dashboard) is
        // no move (src/locale.mjs)
        if (away || (s.path !== pathOf(href) && !kept.includes(s.path) && !sameUnderLocale(s.path, pathOf(href), locales))) return `sent to ${away?.at ?? s.path}`;
        const stopped = stoppedOn(s, screen, s.path) ?? (form ? STOPPED.signin : null);
        if (stopped) return stopped;
        // The app asked to renew the session, which this browser drops:
        // the sign-in ran out, whatever it shows while it makes up its mind.
        // And a wait says nothing of who is in
        if (dropped.length) return RAN_OUT;
        if (stillWaiting(screen)) return STILL_WAITING;
        const visitor = seen && Object.hasOwn(seen, pathOf(href)) ? seen[pathOf(href)] : null;
        // Where the visitor was shown the app's not-found page, so is a
        // browser that reads as one: the guard keeps its page for no one it let in
        if (notFound.includes(pathOf(href)) && readsNotFound(s)) return SAME_SCREEN;
        return visitor && visitor === s.key ? SAME_SCREEN : null;
      })().catch((error) => `didn't load: ${firstLine(error)}`);
      // Stopped while it opened: whatever it showed, it wasn't in time
      const why = late() ? OPENS_LATE : found;
      if (why === null && await sameEverywhere(page, href, hrefs)) { onTry({ path: pathOf(href), why: SAME_EVERYWHERE }); return false; }
      onTry({ path: pathOf(href), why });
      if (why === null) return true;
    }
    return false;
  } catch (error) {
    // Its context closed under it: no answer, not a browser that broke
    if (late()) return false;
    throw error;
  } finally {
    signal?.removeEventListener("abort", stop);
    await shut();
    await own?.close().catch(() => {});
  }
}

// A copy of this browser's sign-in kept from before (<who>.borrowed),
// judged again as a garden starts, by what take judges a new one by
// (src/host/take.mjs): something in it looks like a session, and a browser
// holding it opens one of aim's pages (borrowAim in src/pictures.mjs) and
// shows more there than a visitor was shown. false: it never held a
// sign-in; true: it gets in; null: not known (it couldn't be read, there
// is no page to judge it by, or the check ran out or broke), so nothing
// is held against it. browser: the garden's kept one, as opensWith takes it.
// A copy that is due (it holds no refresh token, src/no-refresh.mjs) ran
// out, which says nothing of whether it held a sign-in: null, and its
// pages say it ran out
export async function judgeBorrowed({ file, aim, app, settings = {}, browser = null, ms = 20_000, chromium = null }) {
  let state;
  try { state = JSON.parse(await readFile(file, "utf8")); } catch { return null; }
  if (!looksLikeSession(state)) return false;
  const ends = copyEnds(state);
  if (ends !== null && ends - DUE_MS <= Date.now()) return null;
  if (!aim?.paths?.length || !app) return null;
  chromium ??= (await optionalImport("playwright")).chromium;
  const signal = AbortSignal.timeout(ms);
  const opened = await opensWith(chromium, state, aim.paths.map((p) => pageHref(p, app, aim.base)), { renewals: false, settings, kept: aim.kept ?? [], seen: aim.seen ?? {}, notFound: aim.notFound ?? [], locales: aim.locales ?? [], browser, signal, base: aim.base }).catch(() => null);
  return signal.aborted ? null : opened;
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
// { file, opens, is }: opens is whether a browser with it opened path, or one
// of also (other pages a visitor is kept out of: a whole journey's sign-in
// has no one page to be judged by, nor one that sends a signed-in user on:
// kept, as opensWith's), null when no path was asked for.
// Throws SIGNIN_NONE when no sign-in came within
// the wait, SIGNIN_CLOSED when the window was closed first, SIGNIN_CANCELLED
// when signal aborted (the garden's Cancel), which closes the window. The
// window comes to the front once it opens. onWaiting() once the window shows;
// onPage(page) hands the window to a test, which signs in for the person.
// isOther(state) says which other user the app takes the person for
// (someoneElse): the sign-in is kept for that one, and returned as is.
// base: where the app serves its pages (src/app-base.mjs): path and also
// are the app's own, opened under it
export async function openSignin({ repo, app, base = "", who = "member", path = null, also = [], sessionPath = null, waitMs = SIGNIN_WAIT_MS, headless = false, kept = [], onWaiting = () => {}, onPage = null, chromium = null, settings = null, signal = null, isOther = async () => null, onTry = () => {} } = {}) {
  if (!NAME.test(who) || who === "guest") throw new Error(`${who} can't name a sign-in: use lowercase letters, digits and dashes, like member or admin`);
  if (signal?.aborted) throw new Error(SIGNIN_CANCELLED);
  chromium ??= (await optionalImport("playwright")).chromium;
  // The app's own settings, as the pictures use them: a read it names
  // (POST /graphql) gets through the check's writes guard
  settings ??= await suitePaths(repo, defaultOut(repo)).then(loadSettings).then((r) => r.settings, () => ({}));
  const origin = new URL(app).origin;
  const href = pageHref(path ?? "/", app, base);
  const hrefs = [href, ...(path ? also : []).map((p) => pageHref(p, app, base))];
  const dir = sessionsDir(repo), file = join(dir, `${who}.json`);
  const { context, page, close, closed } = await signinBrowser(chromium, { repo, origin, headless });
  const tmp = `${file}.${process.pid}.check`;
  const gone = () => page.isClosed() || closed();
  // The person's own sign-in now, not this browser's copy
  const keep = async (name = who) => {
    const at = join(dir, `${name}.json`);
    await rename(tmp, at);
    await rm(join(dir, `${name}${BORROWED}`), { force: true });
    await rm(join(dir, `${name}${DEV}`), { force: true });
    await writeFile(join(dir, `${name}${SINCE}`), `${Date.now().toString(36)}\n`, { mode: 0o600 });
    return at;
  };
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
    // What the browser holds before anyone signs in, so read before the window
    // is handed over: a sign-in made meanwhile would look like nothing new
    const first = await windowState(page, context, origin);
    onWaiting();
    onPage?.(page);
    const deadline = Date.now() + waitMs;
    // A sign-in seen and saved, though path didn't open with it: kept, and
    // said, when the wait ends
    let signedIn = false, steady = null, tried = null, sawForm = !!first?.form;
    while (Date.now() < deadline && !gone() && !signal?.aborted) {
      let session = false;
      try {
        session = await page.evaluate(async (paths) => {
          for (const p of paths) {
            const response = await fetch(p, { credentials: "include", signal: AbortSignal.timeout(5000) }).catch(() => null);
            const value = response?.ok ? await response.json().catch(() => null) : null;
            if (value?.user?.id || value?.user?.email) return true;
          }
          return false;
        }, sessionPath ? [sessionPath] : SESSION_PATHS);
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
        // With the tab's sessionStorage beside the rest, which Playwright's
        // state has no place for (src/session-storage.mjs)
        await writeFile(tmp, JSON.stringify(await withAccount(withSessionStorage(await context.storageState({ indexedDB: true }), origin, now?.session ?? []), origin), null, 2), { mode: 0o600 });
        await chmod(tmp, 0o600);
        // Somebody else's account: a page can say "not for you" and still
        // open, so this is asked before any page is
        const is = tried !== null && tried === now?.kept ? null : await isOther(JSON.parse(await readFile(tmp, "utf8"))).catch(() => null);
        if (is && NAME.test(is) && !signal?.aborted) return { file: await keep(is), opens: false, is };
        // Asked for a page: only one that opens with it counts. The same
        // state isn't checked twice
        if (!path) { signedIn = true; break; }
        if (tried !== now?.kept) {
          tried = now?.kept ?? null;
          signedIn = true;
          if (await opensWith(chromium, tmp, hrefs, { settings, kept, onTry, base }).catch(() => false) && !signal?.aborted) {
            await keep();
            return { file, opens: true };
          }
        }
      }
      await sleep(POLL_MS);
    }
    // Cancelled: nothing is kept, even a sign-in already seen
    if (signal?.aborted) throw new Error(SIGNIN_CANCELLED);
    if (!signedIn) throw new Error(gone() ? SIGNIN_CLOSED : SIGNIN_NONE);
    await keep();
    return { file, opens: path ? false : null };
  } catch (error) {
    throw ending(error);
  } finally {
    signal?.removeEventListener("abort", cancel);
    await rm(tmp, { force: true }).catch(() => {});
    await close().catch(() => {});
  }
}
