// The app signs in by itself: a dev sign-in the person set, one for each
// user, in the app's .vibegarden/tests.json (never the agent's file):
//
//   { "settings": { "devSignin": {
//       "member": { "open": "/dev/sign-in?as=member" },
//       "admin":  { "cookie": "dev_user", "value": "admin@example.test" } } } }
//
// open is a GET of a path on the app's own address, opened in a fresh
// context of the garden's kept browser, which keeps what the app set for
// it; cookie is set on the app's own origin. Never a password, a form
// filled in, or a door found in the code and used without being set. Either
// is then judged as any sign-in is (opensWith and whose in src/signin.mjs),
// by the pages a visitor was stopped at (borrowAim in src/pictures.mjs).
// One that gets in is saved as a sign-in with a mark of its own beside it
// (<who>.dev, holding devPrint of the setting), so its pages are evidence;
// one that doesn't leaves a mark (<who>.dev-no) and isn't tried again until
// its setting changes. The garden calls this before a journey's lane
// (src/garden.mjs). Nothing of a setting's value goes into the log or the
// lunox tab: a path without its query, a cookie's name.
// Specs: docs/specs/2026-12-17-lunox-tab-design.md (5, phase 4),
// docs/specs/2026-12-18-sign-in-that-holds-design.md (D3)
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { contextOptions } from "./browser.mjs";
import { dropRenewals, guardOf, guardWrites } from "./guard.mjs";
import { roleUser } from "./journeys.mjs";
import { optionalImport } from "./optional.mjs";
import { OPENS_LATE, cookieFits, opensWith, savedOrigin, sessionsDir, someoneElse } from "./signin.mjs";
import { firstLine } from "./util.mjs";
import { pageHref } from "./app-base.mjs";

const NAME = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
// A cookie's name and value as RFC 6265 has them: no spaces, quotes,
// commas, semicolons or backslashes
const COOKIE_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]{1,128}$/;
const COOKIE_VALUE = /^[\x21\x23-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]{1,4096}$/;
// What a password would be sent as
const SECRET = /pass(?:word|wd)?$|^pwd$|secret/i;
const EXAMPLE = '{ "member": { "open": "/dev/sign-in?as=member" } }';

// The problem with a devSignin setting, or null. Every word of it is the
// setting's shape or a user's name, never a value
export function devSigninProblem(value) {
  if (!isObj(value) || !Object.keys(value).length) return `devSignin must name each user, like ${EXAMPLE}`;
  for (const [who, how] of Object.entries(value)) {
    if (!NAME.test(who) || who === "guest") return `devSignin must name each user as the garden does (member, admin: lowercase letters, digits and dashes), and never guest, like ${EXAMPLE}`;
    const keys = isObj(how) ? Object.keys(how).sort().join(",") : null;
    if (keys === "open") {
      const open = how.open;
      if (typeof open !== "string" || !/^\/(?![/\\])[\x21-\x7E]{0,2047}$/.test(open)) return `devSignin.${who}.open must be a path on your app, like /dev/sign-in?as=${who}, not a full address`;
      let at;
      try { at = new URL(open, "http://localhost"); } catch { return `devSignin.${who}.open must be a path on your app, like /dev/sign-in?as=${who}`; }
      if (at.origin !== "http://localhost") return `devSignin.${who}.open must be a path on your app, like /dev/sign-in?as=${who}, not a full address`;
      if (/^\/vibegarden(?:\/|$)/.test(at.pathname)) return `devSignin.${who}.open must be a path of your app's own, not the garden's`;
      if ([...at.searchParams.keys()].some((k) => SECRET.test(k))) return `devSignin.${who}.open mustn't carry a password: the app signs in by itself`;
    } else if (keys === "cookie,value") {
      if (typeof how.cookie !== "string" || !COOKIE_NAME.test(how.cookie) || how.cookie.startsWith("__vibegarden")) return `devSignin.${who}.cookie must be a cookie's name, like dev_user`;
      if (SECRET.test(how.cookie)) return `devSignin.${who}.cookie mustn't be a password: the app signs in by itself`;
      if (typeof how.value !== "string" || !COOKIE_VALUE.test(how.value)) return `devSignin.${who}.value must be the cookie's value, with no spaces, quotes, commas or semicolons`;
    } else return `devSignin.${who} must be { "open": "/path" } or { "cookie": "name", "value": "…" }, and nothing else`;
  }
  return null;
}

// The setting for who, as a print: what the marks beside a sign-in hold,
// so a changed setting is tried afresh. Never the value itself
export const devPrint = (who, how) => createHash("sha256").update(JSON.stringify([who, how?.open ?? null, how?.cookie ?? null, how?.value ?? null])).digest("hex").slice(0, 24);
// What may be said of it: the path without its query, or the cookie's name
export const devSaid = (how) => (how?.open ? { way: "open", at: new URL(how.open, "http://localhost").pathname } : how?.cookie ? { way: "cookie", at: how.cookie } : null);

// ---- The marks beside a saved sign-in, in the sign-ins folder (0700)
const DEV = ".dev", DEV_NO = ".dev-no";
const mark = (repo, who, ext) => join(sessionsDir(repo), `${who}${ext}`);
const readMark = (repo, who, ext) => (NAME.test(who) ? readFile(mark(repo, who, ext), "utf8").then((t) => t.trim() || null, () => null) : Promise.resolve(null));
// The print a saved dev sign-in was made from, or null for none
export const devMade = (repo, who) => readMark(repo, who, DEV);
// The print of one that didn't get in, or null
export const devRefused = (repo, who) => readMark(repo, who, DEV_NO);
// Saved as a sign-in is (0600, through a temporary file), with its mark;
// any other mark of the user's goes, since this is its sign-in now
export async function saveDev(repo, who, state, print) {
  if (!NAME.test(who) || who === "guest") throw new Error(`${who} can't name a sign-in`);
  const dir = sessionsDir(repo), file = join(dir, `${who}.json`), tmp = `${file}.${process.pid}.tmp`;
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
  await rename(tmp, file);
  for (const ext of [".borrowed", ".since", DEV_NO]) await rm(mark(repo, who, ext), { force: true });
  await writeFile(mark(repo, who, DEV), `${print}\n`, { mode: 0o600 });
  return file;
}
export async function refuseDev(repo, who, print) {
  if (!NAME.test(who) || who === "guest") return;
  await mkdir(sessionsDir(repo), { recursive: true, mode: 0o700 });
  await writeFile(mark(repo, who, DEV_NO), `${print}\n`, { mode: 0o600 });
}
// A saved dev sign-in let go: its setting changed or went, or it ran out.
// Only one with its mark: a sign-in the person made stays
export async function dropDev(repo, who) {
  if (!NAME.test(who) || !(await devMade(repo, who))) return false;
  await rm(mark(repo, who, ".json"), { force: true });
  await rm(mark(repo, who, DEV), { force: true });
  return true;
}

// What the app keeps for a browser at app, and nothing of another site's
const ownState = (state, app) => {
  const { hostname } = new URL(app), kept = savedOrigin(state, app);
  return { cookies: (state?.cookies ?? []).filter((c) => cookieFits(c, hostname)), origins: kept?.localStorage?.length ? [{ origin: new URL(app).origin, localStorage: kept.localStorage }] : [] };
};

// The state a dev sign-in makes, or { why } where it made none. open: a
// fresh context of browser (the garden's kept one, else launched), behind
// the writes guard with the app's settings, every renewal dropped, and
// every request to another site than the app's refused, opens the path
async function made(how, app, { chromium, browser, settings, signal }) {
  const at = new URL(app);
  if (how.cookie) return { state: { cookies: [{ name: how.cookie, value: how.value, domain: at.hostname.replace(/^\[|\]$/g, ""), path: "/", expires: -1, httpOnly: true, secure: false, sameSite: "Lax" }], origins: [] } };
  const target = new URL(how.open, app), path = target.pathname;
  if (target.origin !== at.origin) return { why: `${path} isn't on your app's address` };
  const given = await Promise.resolve().then(() => (typeof browser === "function" ? browser() : browser)).then((b) => (b?.isConnected?.() ? b : null), () => null);
  const own = given ? null : await chromium.launch();
  let context = null;
  const stop = () => { context?.close().catch(() => {}); };
  signal?.addEventListener("abort", stop, { once: true });
  try {
    context = await (given ?? own).newContext(contextOptions(settings));
    await guardWrites(context, guardOf(settings), { blocked: [] });
    await dropRenewals(context);
    // Registered last, so asked first: the app's own address alone
    await context.route(() => true, (route) => { try { return new URL(route.request().url()).origin === at.origin ? route.fallback() : route.abort("blockedbyclient"); } catch { return route.abort("blockedbyclient"); } });
    const page = await context.newPage();
    const answer = await page.goto(target.href, { waitUntil: "domcontentloaded", timeout: 15000 });
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    const status = answer?.status() ?? 0;
    if (status >= 400) return { why: `${path} answered ${status}` };
    const state = ownState(await context.storageState({ indexedDB: true }), app);
    if (!state.cookies.length && !state.origins.length) return { why: `opening ${path} left nothing for the app` };
    return { state };
  } catch (error) {
    return { why: signal?.aborted ? OPENS_LATE : `${path} didn't open: ${firstLine(error)}` };
  } finally {
    signal?.removeEventListener("abort", stop);
    await context?.close().catch(() => {});
    await own?.close().catch(() => {});
  }
}

// Tries who's dev sign-in (how, from the settings) on the app at app, an
// address on this machine, judged by aim's pages (borrowAim). Returns
// { opened, state, why, tried, is }: opened true (state is the sign-in,
// is another user's name where the app says it is someone else's), false
// with why, or null where nothing is known (it ran out: not held against
// it). tried: each page as it was tried ({ path, why })
export async function tryDevSignin({ who, how, app, aim, settings = {}, roles = [], browser = null, chromium = null, ms = 20_000 }) {
  const tried = [];
  let at;
  try { at = new URL(app); } catch { return { opened: false, why: "no address for the app", tried }; }
  if (!LOOPBACK.has(at.hostname) || !/^https?:$/.test(at.protocol)) return { opened: false, why: "the app isn't on this machine", tried };
  if (!devSaid(how)) return { opened: false, why: "no dev sign-in is set", tried };
  if (!aim?.paths?.length) return { opened: null, why: "no page to judge it by", tried };
  chromium ??= (await optionalImport("playwright")).chromium;
  const signal = AbortSignal.timeout(ms);
  const got = await made(how, app, { chromium, browser, settings, signal });
  if (signal.aborted) return { opened: null, why: OPENS_LATE, tried };
  if (!got.state) return { opened: false, why: got.why, tried };
  const opened = await opensWith(chromium, got.state, aim.paths.map((p) => pageHref(p, app, aim.base)), { renewals: false, settings, kept: aim.kept ?? [], seen: aim.seen ?? {}, locales: aim.locales ?? [], onTry: (t) => tried.push(t), browser, signal, base: aim.base })
    .catch((error) => { tried.push({ path: "the browser", why: firstLine(error) }); return false; });
  if (signal.aborted) return { opened: null, why: OPENS_LATE, tried };
  if (!opened) return { opened: false, why: tried.map((t) => `${t.path}: ${t.why}`).join("; ") || "it opened none of the pages", tried };
  const is = await someoneElse(got.state, app, roles, who).catch(() => null);
  return { opened: true, state: got.state, is, tried };
}

// ---- The lunox tab: each user's dev sign-in, the door the code shows, and
// what to set where none is. Names only: a path without its query, a
// cookie's name, never a value
export const DEV_PROMPT = "Add a sign-in for development only to this app: a GET route, such as /dev/sign-in?as=member, that answers only when the app runs in development and the request comes from this machine, signs in a made-up user of that kind with the app's own session, and then redirects to /. Leave it out of production builds. Then set it for Vibegarden in .vibegarden/tests.json, one entry for each kind of user: { \"settings\": { \"devSignin\": { \"member\": { \"open\": \"/dev/sign-in?as=member\" } } } }.";
export function devSigninReport({ profile = null, settings = {}, graph = null } = {}) {
  const door = profile?.lines?.find((l) => l.id === "door") ?? null;
  const set = isObj(settings.devSignin) ? settings.devSignin : {};
  const users = (graph?.roles ?? []).filter((r) => r.kind !== "context" && r.name !== "guest").map((r) => ({ who: r.name, name: roleUser(r), set: devSaid(set[r.name]) }));
  const unset = users.filter((u) => !u.set).map((u) => u.who);
  const drawn = new Set(users.map((u) => u.who)), stray = Object.keys(set).filter((who) => !drawn.has(who));
  const example = unset.length ? JSON.stringify({ settings: { devSignin: Object.fromEntries(unset.map((who) => [who, door?.value ? { open: "/…" } : { open: `/dev/sign-in?as=${who}` }])) } }) : null;
  return {
    door: door?.value ? { names: door.value, where: door.where } : null,
    users, stray,
    // What to put in tests.json for those with none, and, for an app with no
    // door, what to ask the coding agent for first
    copy: example, prompt: unset.length && !door?.value ? DEV_PROMPT : null,
  };
}
