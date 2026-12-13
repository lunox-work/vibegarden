// What a browser's screen showed, and whether it counts as its page opened.
// A sign-in gate, the app's own not-found screen and an HTTP error never do
import { shortHash } from "./util.mjs";

// A page whose text offers only a provider sign-in is a gate, not content
const SIGN_IN_GATE = /continue with (?:google|github|apple|microsoft)|sign in with (?:your )?(?:google|github|apple|microsoft)(?: account)?/i;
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
  return {
    text: body ? body.innerText.slice(0, 1200) : "",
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
    seen = await page.evaluate(readScreen).catch(() => ({ text: "", heading: "", dialog: "", selected: [], overlay: false }));
  }
  const url = page.url();
  const text = compact(seen.text), heading = compact(seen.heading), dialog = compact(seen.dialog), selected = seen.selected.map(compact);
  const gate = SIGN_IN_GATE.test(text);
  return { url, path: new URL(url).pathname.replace(/\/+$/, "") || "/", heading, text, dialog, selected, gate, overlay: !!seen.overlay, key: shortHash([heading, dialog, selected.join("|"), text.slice(0, 500)].join("|"), 12) };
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

// Single-page apps answer every address with 200 and draw their own
// not-found screen. An address nobody declared shows what that screen
// looks like; a route showing the same screen was not opened either.
// Routes named for the not-found page itself keep it
export async function notFoundProbe(page, baseUrl) {
  try {
    await page.goto(new URL(`/__vibegarden-no-such-page-${Date.now().toString(36)}`, baseUrl).href, { waitUntil: "domcontentloaded", timeout: 15000 });
    await page.waitForLoadState("networkidle", { timeout: 2000 }).catch(() => {});
    const probe = await snapshot(page);
    return NOT_FOUND.test(`${probe.heading} ${probe.text.slice(0, 300)}`) ? probe : null;
  } catch { return null; /* no probe: only HTTP errors count */ }
}

// Why a screen doesn't count as its page opened, or null when it does
export const DEV_ERROR = "Showed an error from the dev server";
export function failureOf(s, status, notFound) {
  if (status >= 400) return `Answered HTTP ${status}`;
  if (s.overlay) return DEV_ERROR;
  // Same screen, or the same not-found heading when a dev overlay or
  // badge changes the rest of the text
  const same = notFound && (s.key === notFound.key || (notFound.heading && s.heading === notFound.heading && NOT_FOUND.test(`${s.heading} ${s.text.slice(0, 300)}`)));
  if (same && !/(?:^|\/)(?:404|not-?found)(?:\/|$)/i.test(s.path)) return "Showed the app's not-found page";
  return null;
}
