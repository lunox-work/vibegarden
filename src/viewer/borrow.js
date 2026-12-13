// ---------- This browser's own sign-in ----------------------------------------------------------
// In a live garden at the app's own address the page and the app are one
// origin: what the app keeps for its session here (its localStorage, its
// cookies) is this page's to read. With a journey that needs a sign-in, the
// page hands it to the host with no click (src/host/take.mjs), which keeps
// it only when it gets in. The first signed-in user's journey alone, taken
// with no words.
//
// The browser stays the one that renews the session. When the app changes
// what it keeps (signed in, renewed, in any tab of this origin) the new
// copy follows; when the garden's copy ran out with no tab to renew it, the
// app is opened out of sight for a moment so it renews its own.
// Spec: docs/specs/2026-12-13-sign-in-tape-design.md
const TAKE = LIVE?.take ?? null;
const BORROW_WORDS = {
  use: "Use this browser’s sign-in",
  refused: (user) => `This browser’s sign-in doesn’t open ${user}’s pages.`,
};
// The journey this browser's sign-in is for: the first signed-in user
const borrowRole = () => graph.roles.find((r) => r.kind !== "context" && r.name !== "guest") ?? null;
// One with no sign-in, one whose own ran out, or the copy it holds
const borrowWanted = (r) => !!r && (r.signin === "none" || r.signin === "out" || r.borrowed === true);
// What the app keeps here: its localStorage (never the garden's own keys),
// and the names of the cookies a script can read, so the host knows the
// rest are HttpOnly
function borrowKept() {
  const storage = {};
  let seen = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i), value = localStorage.getItem(name);
      if (!name.startsWith("vibegarden") && typeof value === "string" && value.length <= 65536) storage[name] = value;
    }
  } catch {}
  try { seen = [...new Set(document.cookie.split(/;\s*/).map((c) => c.split("=")[0]).filter(Boolean))].slice(0, 200); } catch {}
  return { storage, seen };
}
// What looks like a session: a key named for one, or a token in its value.
// A PKCE verifier, an OAuth state or nonce is written before a sign-in
// is done, so it isn't one
const SESSION_NAME = /auth|session|token|sign|login|user|account|cred|jwt|sb-|supabase|firebase|clerk/i;
const NOT_SESSION = /verifier|nonce|(?:^|[-_.])state$/i;
const SESSION_VALUE = /^ey[\w-]+\.[\w-]+\.|"(?:access|refresh|id)_token"/;
const sessionNamed = (name, value = "") => !NOT_SESSION.test(name) && (SESSION_NAME.test(name) || SESSION_VALUE.test(value));
// The part of what the app keeps here that a sign-in is made of
function sessionKept() {
  const { storage, seen } = borrowKept();
  return JSON.stringify([Object.entries(storage).filter(([k, v]) => sessionNamed(k, v)).sort(), seen.filter((n) => sessionNamed(n)).sort()]);
}
async function takeCall(action, body) {
  if (!TAKE) return { ok: false };
  try {
    const r = await fetch(TAKE.url + action, { method: "POST", headers: { "content-type": "application/json", [TAKE.header]: TAKE.token }, body: JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, ...data };
  } catch { return { ok: false }; }
}
// One at a time; a change meanwhile is handed over after it. use: the
// person asked for it (the tape's second button, the sign-in sheet), so it
// is tried though taking is off; again: though it was refused before
let borrowBusy = false, borrowQueued = null, borrowAt = 0;
// The offer under way, for whoever needs its answer (sheetFromHash)
let borrowAsking = null;
async function borrowOffer({ use = false, again = false } = {}) {
  if (!TAKE) return null;
  if (!use && (graph.borrowing === "off" || !borrowWanted(borrowRole()))) return null;
  // Queued with the strongest ask made meanwhile
  if (borrowBusy) { borrowQueued = { use: use || !!borrowQueued?.use, again: again || !!borrowQueued?.again }; return null; }
  borrowBusy = true;
  borrowAt = Date.now();
  borrowAsking = takeCall("take", { ...borrowKept(), ...(use ? { use: true } : {}), ...(again ? { again: true } : {}) });
  const answer = await borrowAsking;
  borrowAsking = null;
  borrowBusy = false;
  if (borrowQueued || answer.busy) {
    const next = borrowQueued ?? { use, again };
    borrowQueued = null;
    setTimeout(() => borrowOffer(next), answer.busy ? 2500 : 0);
  }
  return answer;
}
// The garden's copy ran out and nothing here changed since: the app, out of
// sight at its own address, renews its own session, and its storage's
// change brings the new copy. Once for each time it runs out
let borrowRenewing = null, borrowRanOut = false;
function borrowRenew() {
  if (borrowRenewing || !TAKE) return;
  const frame = el("iframe");
  frame.hidden = true;
  frame.tabIndex = -1;
  frame.setAttribute("aria-hidden", "true");
  // The app's own code and storage, and nothing that leaves the frame
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
  frame.src = location.origin + "/";
  document.body.append(frame);
  borrowRenewing = setTimeout(() => { frame.remove(); borrowRenewing = null; borrowOffer(); }, 9000);
}
// Whenever the journey's sign-in changes on the graph: handed over when one
// is wanted, renewed when the copy ran out
// The host judges a sign-in by pages a visitor is stopped at, so one
// offered before Visitor's pictures came in (a first run, a reset, a page
// opened as the garden starts) can't be judged yet: it is offered again as
// each such page comes in, until one gets in
let borrowKey = null;
const borrowStops = (r) => (r?.signin === "none" || r?.signin === "out" ? graph.nodes.filter((n) => n.type === "page" && n.role === "guest" && n.status === "blocked").length : 0);
function borrowWatch() {
  if (!TAKE) return;
  const r = borrowRole(), key = JSON.stringify([r?.name, r?.signin, !!r?.borrowed, graph.borrowing ?? null, borrowStops(r)]);
  if (key !== borrowKey) {
    borrowKey = key;
    const out = !!r?.borrowed && r.signin === "out";
    if (out && !borrowRanOut && graph.borrowing !== "off") borrowRenew();
    borrowRanOut = out;
    borrowOffer();
  }
  sheetWatch();
}

if (TAKE) {
  // Another tab of this origin signed in, out, or renewed
  let heard = null;
  // A key that looks like a session's, or holds a token: the app's theme,
  // drafts and counters change nothing a sign-in is made of
  const sessionLike = (e) => e.key === null || sessionNamed(e.key, e.newValue ?? "");
  addEventListener("storage", (e) => {
    if (e.storageArea !== localStorage || (e.key ?? "").startsWith("vibegarden") || !sessionLike(e)) return;
    clearTimeout(heard);
    heard = setTimeout(borrowOffer, 400);
  });
  // Back on this tab: a cookie may have changed with nothing to hear
  const back = () => { if (document.visibilityState === "visible" && Date.now() - borrowAt > 15000) borrowOffer(); };
  document.addEventListener("visibilitychange", back);
  addEventListener("focus", back);
}
