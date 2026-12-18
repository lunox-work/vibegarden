// What a browser's screen showed, and whether it counts as its page opened.
// A sign-in gate, the app's own not-found screen and an HTTP error never do
import { asksForSignin } from "./signin-words.mjs";
import { shortHash } from "./util.mjs";
import { NO_ROW } from "./work-log.mjs";

const NOT_FOUND = /\b404\b|not found|could ?n[o']t (?:be )?find|does ?n[o']t exist|no such page/i;
const compact = (s) => s.replace(/\s+/g, " ").trim();

function normalizedPath(url, base) {
  const u = new URL(url, base);
  if (u.origin !== new URL(base).origin) return null;
  return u.pathname.replace(/\/+$/, "") || "/";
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
export async function snapshot(page) {
  // A page moving on (a sign-in redirect) between two reads is read again
  // once it has landed
  let seen = await page.evaluate(readScreen).catch(() => null);
  if (!seen) {
    await page.waitForLoadState("domcontentloaded", { timeout: 5000 }).catch(() => {});
    seen = await page.evaluate(readScreen).catch(() => ({ text: "", own: "", heading: "", dialog: "", selected: [], overlay: false }));
  }
  const url = page.url();
  const text = compact(seen.text), heading = compact(seen.heading), dialog = compact(seen.dialog), selected = seen.selected.map(compact);
  const path = new URL(url).pathname.replace(/\/+$/, "") || "/", gate = asksForSignin({ text, own: compact(seen.own), path });
  return { url, path, heading, text, dialog, selected, gate, overlay: !!seen.overlay, key: shortHash([heading, dialog, selected.join("|"), text.slice(0, 500)].join("|"), 12) };
}

// The last HTTP status each address answered with. A server's error page
// renders, but the page it stands in for was never opened
export function watchAnswers(page, baseUrl) {
  const answered = new Map();
  page.on("response", (response) => {
    const request = response.request();
    try { if (!request.isNavigationRequest() || request.frame() !== page.mainFrame()) return; } catch { return; }
    const path = normalizedPath(response.url(), baseUrl);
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
export async function notFoundProbe(page, baseUrl, quiet = watchQuiet(page), row = NO_ROW) {
  try {
    row.phase("opening", "app");
    quiet.begin();
    await page.goto(new URL(`/__vibegarden-no-such-page-${Date.now().toString(36)}`, baseUrl).href, { waitUntil: "domcontentloaded", timeout: 15000 });
    row.note(quiet.loaded());
    row.phase("going quiet", "wait");
    await quiet.settle();
    row.note(quiet.waited);
    const probe = await snapshot(page);
    return NOT_FOUND.test(`${probe.heading} ${probe.text.slice(0, 300)}`) ? probe : { ...probe, unworded: true };
  } catch { return null; /* no probe: only HTTP errors count */ }
}

// Why a screen doesn't count as its page opened, or null when it does
export const DEV_ERROR = "Showed an error from the dev server";
export function failureOf(s, status, notFound) {
  if (status >= 400) return `Answered HTTP ${status}`;
  if (s.overlay) return DEV_ERROR;
  // Same screen, or the same not-found heading when a dev overlay or
  // badge changes the rest of the text
  const same = notFound && !notFound.unworded && (s.key === notFound.key || (notFound.heading && s.heading === notFound.heading && NOT_FOUND.test(`${s.heading} ${s.text.slice(0, 300)}`)));
  if (same && !/(?:^|\/)(?:404|not-?found)(?:\/|$)/i.test(s.path)) return "Showed the app's not-found page";
  return null;
}
// Whether a screen's heading is the one an address that doesn't exist shows
// too, where no words said that was a not-found screen: the app's not-found
// screen in another language, or the page it shows for any address. Either
// way it tells this page from nothing, so it is no name for it
const alike = (s) => s.trim().toLowerCase();
export const shownAnywhere = (s, notFound) => !!(s.heading && notFound?.unworded && notFound.heading && alike(notFound.heading) === alike(s.heading));
