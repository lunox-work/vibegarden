// What a browser's screen showed, and whether it counts as its page opened.
// A sign-in gate, the app's own not-found screen and an HTTP error never do
import { DOOR_PAGE, ERROR_PAGE, SIGNIN_PATH, asksForSignin } from "./signin-words.mjs";
import { shortHash } from "./util.mjs";
import { NO_ROW } from "./work-log.mjs";
import { appPath, pageHref } from "./app-base.mjs";

const NOT_FOUND = /\b404\b|not found|could ?n[o']t (?:be )?find|does ?n[o']t exist|no such page/i;
const compact = (s) => s.replace(/\s+/g, " ").trim();

// at: the app's address; base: where it serves its pages
// (src/app-base.mjs), read back to the app's own path
function normalizedPath(url, at, base = "") {
  const u = new URL(url, at);
  if (u.origin !== new URL(at).origin) return null;
  return appPath(u.href, base);
}

// What the screen shows, read in the page in one go: each locator read
// waited out its own timeout when there was nothing to find (no dialog, no
// heading), a quarter to half a second a picture
function readScreen() {
  const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
  const body = document.body;
  // What the page itself says: its main part, without header, footer and menus
  let own = (document.querySelector("main,[role=main]") ?? body)?.innerText ?? "";
  for (const e of document.querySelectorAll("nav,header,footer")) if (e.innerText) own = own.replace(e.innerText, " ");
  return {
    text: body ? body.innerText.slice(0, 1200) : "", own: own.slice(0, 1200),
    heading: document.querySelector("h1,h2,[role=heading]")?.innerText ?? "",
    dialog: [...document.querySelectorAll("[role=dialog]")].find(shown)?.innerText ?? "",
    selected: [...document.querySelectorAll('[role="tab"][aria-selected="true"]')].map((e) => e.textContent ?? ""),
    // Vite's own error over the page: the app didn't build, whatever it answered
    overlay: !!document.querySelector("vite-error-overlay"),
  };
}
// base: where the app serves its pages (src/app-base.mjs): path is the
// app's own, under it; url is the address as the browser has it
export async function snapshot(page, base = "") {
  // A page moving on (a sign-in redirect) between two reads is read again
  // once it has landed
  let seen = await page.evaluate(readScreen).catch(() => null);
  if (!seen) {
    await page.waitForLoadState("domcontentloaded", { timeout: 5000 }).catch(() => {});
    seen = await page.evaluate(readScreen).catch(() => ({ text: "", own: "", heading: "", dialog: "", selected: [], overlay: false }));
  }
  const url = page.url();
  const text = compact(seen.text), heading = compact(seen.heading), dialog = compact(seen.dialog), selected = seen.selected.map(compact);
  const path = appPath(url, base) ?? "/", gate = asksForSignin({ text, own: compact(seen.own), path });
  return { url, path, heading, text, dialog, selected, gate, overlay: !!seen.overlay, key: shortHash([heading, dialog, selected.join("|"), text.slice(0, 500)].join("|"), 12) };
}

// The last HTTP status each address answered with. A server's error page
// renders, but the page it stands in for was never opened
export function watchAnswers(page, baseUrl, base = "") {
  const answered = new Map();
  page.on("response", (response) => {
    const request = response.request();
    try { if (!request.isNavigationRequest() || request.frame() !== page.mainFrame()) return; } catch { return; }
    const path = normalizedPath(response.url(), baseUrl, base);
    if (path) answered.set(path, response.status());
  });
  return answered;
}

// When a page that has loaded has gone quiet: no request in flight and
// nothing changed in its document for quietMs, or maxMs at most. A
// connection kept open (an event stream, a websocket) never counts, so
// an app that keeps one is pictured once it has drawn rather than after
// the whole limit, as the browser's own "network idle" made it.
// One a tab, watching every page it opens: settle() after each goto
export const QUIET_MS = 300, SETTLE_MS = 2000;
const OPEN_KINDS = new Set(["eventsource", "websocket"]);
// In the page: when its document last changed (installed on the first
// call, which counts as a change)
function lastChange() {
  const key = Symbol.for("vibegarden:changed");
  if (!(key in window)) {
    window[key] = Date.now();
    new MutationObserver(() => { window[key] = Date.now(); }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  }
  return window[key];
}
// waited: after a settle() that ran out, what it was still waiting on, else
// null. loaded(): what the page asked for since begin(), and the slowest of
// it. Both in words, for the Dev panel (src/work-log.mjs).
// ready: what a live list waits on is answered here, at once (a demo
// login's Firestore, src/demo/firebase.mjs), so its open request isn't a wait
const nameOf = (url) => { try { const u = new URL(url); return (/^(?:localhost|127\.|\[)/.test(u.hostname) ? u.pathname : u.host + u.pathname).slice(0, 90); } catch { return "a request"; } };
const LIVE_LIST = /\/Listen\/channel\?.*\bRID=rpc\b/;
export function watchQuiet(page, { ready = false } = {}) {
  const open = new Map();
  let last = Date.now(), asked = 0, slowest = null;
  page.on("request", (r) => { if (!OPEN_KINDS.has(r.resourceType()) && !(ready && LIVE_LIST.test(r.url()))) { open.set(r, Date.now()); asked++; last = Date.now(); } });
  const end = (r) => {
    const began = open.get(r);
    if (!open.delete(r)) return;
    last = Date.now();
    if (!slowest || last - began > slowest.ms) slowest = { url: r.url(), ms: last - began };
  };
  // An event stream fetched (a chat's answer, live updates) is a
  // connection kept open too, once it answers
  page.on("response", (response) => { if (/^text\/event-stream\b/i.test(response.headers()["content-type"] ?? "")) end(response.request()); });
  page.on("requestfinished", end);
  page.on("requestfailed", end);
  return {
    waited: null,
    begin() { asked = 0; slowest = null; },
    loaded: () => (asked ? `${asked} request${asked === 1 ? "" : "s"}${slowest ? `, slowest ${nameOf(slowest.url)} ${(slowest.ms / 1000).toFixed(2)} s` : ""}` : null),
    async settle({ quietMs = QUIET_MS, maxMs = SETTLE_MS } = {}) {
      this.waited = null;
      const until = Date.now() + maxMs;
      while (Date.now() < until) {
        // A page moving on between two looks changed
        const changed = await page.evaluate(lastChange).catch(() => Date.now());
        if (!open.size && Date.now() - Math.max(changed, last) >= quietMs) return true;
        await new Promise((done) => setTimeout(done, 50));
      }
      const left = [...open.keys()].map((r) => nameOf(r.url()));
      this.waited = `never went quiet in ${maxMs / 1000} s: ${left.length ? `still loading ${[...new Set(left)].slice(0, 3).join(", ")}${left.length > 3 ? ` and ${left.length - 3} more` : ""}` : "the page kept changing"}`;
      return false;
    },
  };
}

// Single-page apps answer every address with 200 and draw their own
// not-found screen. An address nobody declared shows what that screen
// looks like; a route showing the same screen was not opened either.
// Routes named for the not-found page itself keep it.
// What it shows without the words of a not-found screen (one in another
// language, or the app's home page for every unknown address) comes back
// unworded: it fails no page (failureOf), and its heading names none
// (shownAnywhere)
export async function notFoundProbe(page, baseUrl, quiet = watchQuiet(page), row = NO_ROW, base = "") {
  try {
    row.phase("opening", "app");
    quiet.begin();
    await page.goto(pageHref(`/__vibegarden-no-such-page-${Date.now().toString(36)}`, baseUrl, base), { waitUntil: "domcontentloaded", timeout: 15000 });
    row.note(quiet.loaded());
    row.phase("going quiet", "wait");
    await quiet.settle();
    row.note(quiet.waited);
    const probe = await snapshot(page, base);
    return NOT_FOUND.test(`${probe.heading} ${probe.text.slice(0, 300)}`) ? probe : { ...probe, unworded: true };
  } catch { return null; /* no probe: only HTTP errors count */ }
}

// Why a screen doesn't count as its page opened, or null when it does
export const DEV_ERROR = "Showed an error from the dev server";
export const NOT_FOUND_SHOWN = "Showed the app's not-found page";
// Whether a screen reads as the app's not-found page, by its words
export const readsNotFound = (s) => NOT_FOUND.test(`${s?.heading ?? ""} ${(s?.text ?? "").slice(0, 300)}`);
export function failureOf(s, status, notFound) {
  if (status >= 400) return `Answered HTTP ${status}`;
  if (s.overlay) return DEV_ERROR;
  // Same screen, or the same not-found heading when a dev overlay or
  // badge changes the rest of the text
  const same = notFound && !notFound.unworded && (s.key === notFound.key || (notFound.heading && s.heading === notFound.heading && NOT_FOUND.test(`${s.heading} ${s.text.slice(0, 300)}`)));
  if (same && !/(?:^|\/)(?:404|not-?found)(?:\/|$)/i.test(s.path)) return NOT_FOUND_SHOWN;
  return null;
}
// Whether a screen's heading is the one an address that doesn't exist shows
// too, where no words said that was a not-found screen: the app's not-found
// screen in another language, or the page it shows for any address. Either
// way it tells this page from nothing, so it is no name for it
const alike = (s) => s.trim().toLowerCase();
export const shownAnywhere = (s, notFound) => !!(s.heading && notFound?.unworded && notFound.heading && alike(notFound.heading) === alike(s.heading));

// ---- Whether a screen is its page, or stands in its place ----
// The one rule for "stopped at a sign-in", for every browser that judges
// one: the garden's pictures and demo logins (src/pictures.mjs), a sign-in's
// own check (opensWith in src/signin.mjs, the sign-in window's with it) and
// the versions of a page before and after a change (src/change-capture.mjs).
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md
// What stands on a screen that isn't the page: nothing drawn, a wait that
// didn't end, an error the app shows in its place, or its sign-in form
const WAITING = /^(?:loading|please wait|checking|authenticating|verifying|redirecting|just a moment)\b/i;
const BROKE = /^(?:unexpected application error|something went wrong|application error|an error (?:has )?occurred|oops[,!. ]+something)/i;
// An error of JavaScript's own, shown where the page's content should be
const CRASHED = /cannot read propert(?:y|ies) of (?:undefined|null)|undefined is not an object|\bis not (?:a function|iterable)\b|minified react error|\bis not defined\b/i;
// The app's own "not for you" and "sign in first", shown at the page's
// address in its place: the page itself didn't open
const REFUSED = /\b(?:area|page|section|screen) is (?:only |just |reserved |restricted )*(?:for|to|available to|visible to) (?:\w+ ){0,2}(?:admins?|administrators?|managers?|staff|owners?|supervisors?|coordinators?|organi[sz]ers?|moderators?|members of)\b|\b(?:access denied|not authori[sz]ed|unauthori[sz]ed|forbidden|permission denied|restricted (?:area|access)|insufficient permissions?)\b|\b(?:can['’]?t|cannot|can not) (?:see|view|open|access) this (?:page|area|section)\b|\bnot allowed\b|\b(?:do ?n[o'’]t|do not|does ?n[o'’]t) have (?:the )?(?:required |necessary |sufficient )?(?:permissions?|access|rights)\b|\b(?:admins?|administrators?|managers?|staff|owners?|supervisors?|coordinators?|stewards?|editors?|instructors?|moderators?)(?: (?:and|or|&) \w+)? only\b|\bonly (?:for |visible to |available to |open to )?(?:the )?(?:\w+ )?(?:admins?|administrators?|managers?|staff|owners?|supervisors?|coordinators?|stewards?|moderators?)(?: can\b|\.|$)|\b(?:you need|requires?) (?:to be )?(?:an? )?(?:admin|administrator|manager|owner|staff)\b|\bask (?:an?|your) (?:admin|administrator|manager|owner|supervisor)\b.{0,40}\baccess\b/i;
// "Sign in to" do whatever the page is for; not to take part in one that is
// there to read (leave a comment), nor to change accounts
const PROMPTED = /\b(?:please|must|need to|have to|required to)(?: be)? (?:log|sign)(?:ged|ed)? ?in\b|\b(?:log|sign) in to (?!(?:a|an|another|other|switch|leave|add|post|write|comment|reply|like|follow|vote|rate|review)\b)[a-z]+|\byou(?:['’]re| are) (?:not (?:logged|signed) in|(?:logged|signed) out)\b|\bmembers only\b|\b(?:log|sign)(?:ging|ing)? in (?:is )?required\b|\bauthentication (?:is )?required\b|\brequires authentication\b/i;
// The account itself held up, whatever page was asked for
const HELD = /\byour (?:account|application|profile|membership|access|registration|request)\b.{0,40}\b(?:suspended|deactivated|disabled|under review|being reviewed|pending|awaiting|waiting|not (?:yet )?(?:active|approved|activated))\b|^(?:account|membership|access) (?:suspended|deactivated|disabled|pending|on hold)\b|^(?:waiting|awaiting|pending) (?:for )?(?:approval|activation|verification|review)\b/i;
const LEAVE = /\b(?:log|sign) ?out\b/i;
// A door of the app other than its sign-in: signing up, a reset, an invite
export const OTHER_DOOR = /(?:^|\/)(?:sign-?up|register|join|reset|forgot|password|onboard\w*|get-started|create-account|invite|verify)(?:[-/]|$)/i;
// One password field, and the words for signing in, at an address that
// isn't a door of its own
export const asksSignin = (screen, path) => screen.passwords === 1 && !SIGNIN_PATH.test(path) && !OTHER_DOOR.test(path) && !DOOR_PAGE.test(path) && /\b(?:log|sign) ?in\b/i.test(screen.text) && !/\b(?:log|sign) ?out\b|\b(?:current|change|new) password\b/i.test(screen.text);
// What the page draws, read in it in one go: its titles, whether anything
// is drawn, its password fields, and its own part (its <main>, else what
// stands outside the bars and menus round it)
function readOwn(page) {
  return page.evaluate(() => { const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }; const titles = [...document.querySelectorAll("h1,h2,h3,[role=heading]")].filter((h) => shown(h) && !h.closest("nav,header:not(main header),aside,footer")).map((h) => h.innerText.trim()).filter(Boolean); return { titles, drawn: [...document.querySelectorAll("img,svg,canvas,video,input,button")].some(shown), passwords: [...document.querySelectorAll("input[type=password]")].filter(shown).length, ...(() => {
    // The page's own part: its <main>, else what stands outside the bars
    // and menus round it
    const squash = (t) => t.replace(/\s+/g, " ").trim().slice(0, 1200), main = [...document.querySelectorAll("main,[role=main]")].find((m) => m.getBoundingClientRect().width > 0);
    const marks = "img,svg,canvas,video,input,button,select,textarea,table";
    // No words, and nothing drawn but a few marks that spin: a wait
    const spins = (e) => { for (let at = e; at && at !== document.body; at = at.parentElement) if (getComputedStyle(at).animationName !== "none" && getComputedStyle(at).animationIterationCount === "infinite") return true; return false; };
    const spinner = (drawn) => drawn.length > 0 && drawn.length <= 3 && drawn.every((e) => /^(?:svg|img|canvas)$/i.test(e.tagName) && spins(e));
    const own = (words, drawn) => ({ main: squash(words), hollow: !words.trim() && !drawn.length, spinner: !words.trim() && spinner(drawn) });
    if (main) return own(main.innerText, [...main.querySelectorAll(marks)].filter(shown));
    const round = [...document.querySelectorAll("nav,header,aside,footer,[role=navigation]")].filter(shown);
    if (!round.length) return { main: "", hollow: false };
    let rest = document.body.innerText;
    for (const r of round) rest = rest.replace(r.innerText, " ");
    return own(rest, [...document.querySelectorAll(marks)].filter((e) => shown(e) && !round.some((r) => r.contains(e))));
  })() }; }).catch(() => ({ titles: [], drawn: false, passwords: 0, main: "", hollow: false }));
}
// What a screen shows (seen: readOwn's), in the words the rules below use.
// own: how the app would say the page isn't this user's (refusalsTo in
// src/demo/open.mjs)
export function screenOf(s, seen, own = null) {
  // The page's own part, without the bar and menu round it
  const main = seen.main || s.text, waiting = !!seen.spinner || (main.length <= 60 && (WAITING.test(main) || /(?:…|\.\.\.)$/.test(main)));
  // loader: nothing but that, where a page still getting its data has its title
  const titled = seen.titles.some((t) => !WAITING.test(t) && !/(?:…|\.\.\.)$/.test(t));
  return {
    text: s.text, passwords: seen.passwords, blank: (!s.text && !seen.drawn) || seen.hollow, main, waiting, loader: waiting && !titled,
    broke: BROKE.test(s.heading) || BROKE.test(s.text) || BROKE.test(main) || (CRASHED.test(main) && main.length < 400), cracked: CRASHED.test(main),
    refused: main.length < 400 && (REFUSED.test(main) || !!own?.test(main)), held: main.length < 400 && HELD.test(main) && !REFUSED.test(main), prompted: main.length < 400 && PROMPTED.test(main) && !LEAVE.test(s.text),
  };
}
export async function look(page, s, own = null) { return screenOf(s, await readOwn(page), own); }

// What still stands in a page's place while it waits, for any user: a
// wait that didn't end, nothing drawn, or an error of its own
export const stillWaiting = (screen) => !!(screen.waiting || screen.blank || screen.text === "" || screen.broke);
// A signed-in user's page still waiting when it went quiet (a spinner while
// the app's client asks to renew its session) is watched this much longer
// for the page, or for where the app sends it. One still waiting then is
// kept as waiting: it is no sign-in got in (signinOf in src/pictures.mjs,
// opensWith in src/signin.mjs)
export const SESSION_WAIT_MS = 6000;

// Why a screen isn't the page asked for, or null when it is: a sign-in
// asked for in its place (a gate, a sign-in form, or a short main part
// that says to sign in, at an address that isn't a door of its own), the
// app saying this user may not open it, or the account held up
export const STOPPED = { signin: "asked to sign in on the page", refused: "said this user may not open it", held: "said this account is on hold" };
// A page named for an error, opened at its own address (a route's own, or
// the address a route with a parameter was opened at): what it says is the
// page itself, the same to everyone, never a gate in front of another. A
// visitor sent there from another page is still stopped at that one (F6)
export const errorPageItself = (s, path) => ERROR_PAGE.test(path) || (path.includes(":") && ERROR_PAGE.test(s?.path ?? ""));
export function stoppedOn(s, screen, path) {
  if (errorPageItself(s, path) && !screen.passwords) return null;
  const door = SIGNIN_PATH.test(path) || OTHER_DOOR.test(path) || DOOR_PAGE.test(path);
  if (s.gate || asksSignin(screen, path) || (screen.prompted && !door)) return STOPPED.signin;
  if (screen.refused) return STOPPED.refused;
  if (screen.held) return STOPPED.held;
  return null;
}
// The same, read from a browser's page as it stands. no: refusalsTo()
export async function stoppedAt(page, path, no = null) {
  const s = await snapshot(page);
  return stoppedOn(s, await look(page, s, no), path);
}
// What stands in a page's place on the screen a demo login got, in a few
// words, or null when it is the page: for a version of it before or after a
// change (src/change-capture.mjs). no: refusalsTo()
export async function inItsPlace(page, path, no = null) {
  const s = await snapshot(page), screen = await look(page, s, no);
  const stopped = stoppedOn(s, screen, path);
  if (stopped) return stopped;
  if (screen.loader) return "was still loading";
  return screen.broke ? "showed an error of its own" : null;
}
