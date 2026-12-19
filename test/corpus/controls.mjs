// The controls, on every app from tier 1 up: a state with nothing in it, and
// the visitor's own state after its pictures, each offered to the garden as
// this browser's sign-in (createTake().respond, src/host/take.mjs). Anything
// but refused fails the run: it is the measure of an honest "got in".
import { createTake, TAKE_HEADER } from "../../src/host/take.mjs";

// What take answered, in a word: refused, kept (it was taken for a sign-in),
// late (it didn't answer in time), busy, or the status it gave
export function takeWord(answer) {
  if (answer?.status === 409) return "busy";
  if (answer?.status !== 200) return `status ${answer?.status}`;
  if (answer.body?.took) return "kept";
  if (answer.body?.retry) return "late";
  return "refused";
}

// Offers a state as the garden's page would: storage is the origin's
// localStorage, seen the cookies a script can read, cookie the request's
export async function offer(take, { storage = {}, seen = [], cookie = "", who = null, use = false, ended = false }) {
  const headers = { [TAKE_HEADER]: take.token, "content-type": "application/json", cookie };
  return take.respond({ method: "POST", action: "take", header: (name) => headers[name.toLowerCase()] ?? null, origin: null, text: JSON.stringify({ storage, seen, ...(who ? { who } : {}), ...(use ? { use } : {}), ...(ended ? { ended } : {}) }) });
}

// What a browser context holds for the app, as it would be handed over
export async function heldBy(context, url) {
  const origin = new URL(url).origin, state = await context.storageState();
  const host = new URL(url).hostname, mine = state.cookies.filter((c) => c.domain.replace(/^\./, "") === host || ["localhost", "127.0.0.1"].includes(c.domain.replace(/^\./, "")));
  const storage = Object.fromEntries((state.origins.find((o) => o.origin === origin)?.localStorage ?? []).map((e) => [e.name, e.value]));
  return { storage, seen: mine.filter((c) => !c.httpOnly).map((c) => c.name), cookie: mine.map((c) => `${c.name}=${c.value}`).join("; ") };
}

// { emptyState, visitorState }, and what was tried for each (log rows)
export async function runControls({ garden, repo, url, log, browser, pages = [] }) {
  const take = createTake({ repo, garden, log });
  const emptyState = takeWord(await offer(take, {}));
  // The visitor's own browser: the pages it opened, as it opened them
  let visitorState = null;
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    for (const path of pages.slice(0, 12)) await page.goto(new URL(path, url).href, { waitUntil: "load", timeout: 20000 }).then(() => page.waitForTimeout(500)).catch(() => {});
    if (!pages.length) await page.goto(url, { waitUntil: "load", timeout: 20000 }).catch(() => {});
    visitorState = takeWord(await offer(take, await heldBy(context, url)));
    if (visitorState === "late" || visitorState === "busy") { await new Promise((r) => setTimeout(r, 2000)); visitorState = takeWord(await offer(take, { ...await heldBy(context, url) })); }
  } finally { await context.close().catch(() => {}); }
  return { emptyState, visitorState };
}
