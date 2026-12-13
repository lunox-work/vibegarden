// ---------- This browser's own sign-in ----------------------------------------------------------
// In a live garden at the app's own address the page and the app are one
// origin: what the app keeps for its session here (its localStorage, its
// cookies) is this page's to read. With a journey that needs a sign-in, the
// page hands it to the host with no click (src/host/take.mjs), which keeps
// it only when it gets in. The first signed-in user's journey alone; the
// journey says so once, at the foot of the stage, with a way out.
//
// The browser stays the one that renews the session. When the app changes
// what it keeps (signed in, renewed, in any tab of this origin) the new
// copy follows; when the garden's copy ran out with no tab to renew it, the
// app is opened out of sight for a moment so it renews its own.
// Spec: docs/specs/2026-12-13-sign-in-tape-design.md
const TAKE = LIVE?.take ?? null;
const BORROW_WORDS = {
  using: (user) => `Using this browser’s sign-in for ${user}’s pages.`,
  stop: "Don’t use it",
  use: "Use this browser’s sign-in",
  refused: (user) => `This browser’s sign-in doesn’t open ${user}’s pages.`,
};
// The journey this browser's sign-in is for: the first signed-in user
const borrowRole = () => graph.roles.find((r) => r.kind !== "context" && r.name !== "guest") ?? null;
const borrowWanted = (r) => !!r && (r.signin === "none" || r.borrowed === true);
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
let borrowBusy = false, borrowQueued = false, borrowAt = 0;
// The offer under way, for whoever needs its answer (sheetFromHash)
let borrowAsking = null;
async function borrowOffer({ use = false, again = false } = {}) {
  if (!TAKE) return null;
  if (!use && (graph.borrowing === "off" || !borrowWanted(borrowRole()))) return null;
  if (borrowBusy) { borrowQueued = true; return null; }
  borrowBusy = true;
  borrowAt = Date.now();
  borrowAsking = takeCall("take", { ...borrowKept(), ...(use ? { use: true } : {}), ...(again ? { again: true } : {}) });
  const answer = await borrowAsking;
  borrowAsking = null;
  borrowBusy = false;
  if (borrowQueued || answer.busy) { borrowQueued = false; setTimeout(borrowOffer, answer.busy ? 2500 : 0); }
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
let borrowKey = null;
function borrowWatch() {
  if (!TAKE) return;
  const r = borrowRole(), key = JSON.stringify([r?.name, r?.signin, !!r?.borrowed, graph.borrowing ?? null]);
  if (key !== borrowKey) {
    borrowKey = key;
    const out = !!r?.borrowed && r.signin === "out";
    if (out && !borrowRanOut && graph.borrowing !== "off") borrowRenew();
    borrowRanOut = out;
    borrowOffer();
  }
  sheetWatch();
  renderBorrowed();
}

// ---------- Said once, with a way out ----------------------------------------------------------
// At the foot of the stage while the borrowed journey is in view: the whole
// garden, or its own tree
// (the chip is looked up in each: the frame loop and the layout are parts
// that come before this one)
function renderBorrowed() {
  const borrowedChip = $("borrowed");
  const r = LIVE?.take ? borrowRole() : null;
  const user = r?.borrowed && r.signin === "ok" ? journeyUser(r) : null;
  const on = !!user && mode === "tree" && (gardenView || role === r.name);
  const key = on ? `${r.name} ${user}` : "";
  if (borrowedChip.dataset.key !== key) {
    borrowedChip.dataset.key = key;
    borrowedChip.replaceChildren();
    if (on) {
      const stop = el("button", "copy mend-b borrowed-stop", BORROW_WORDS.stop);
      stop.type = "button";
      stop.addEventListener("click", async () => { stop.disabled = true; const answer = await takeCall("drop", { who: r.name }); if (!answer.ok) stop.disabled = false; });
      borrowedChip.append(el("span", null, BORROW_WORDS.using(user)), stop);
    }
  }
  borrowedChip.classList.toggle("on", on);
  placeBorrowed();
}
function placeBorrowed() {
  const borrowedChip = $("borrowed");
  if (!borrowedChip.classList.contains("on")) return;
  borrowedChip.style.left = `${Math.round((free.x0 + free.x1) / 2)}px`;
  borrowedChip.style.top = `${Math.round(free.y1 - borrowedChip.offsetHeight - 10)}px`;
}
// The room it takes at the foot, for the chip that says what is growing
function borrowedRoom() {
  const borrowedChip = $("borrowed");
  return borrowedChip.classList.contains("on") ? borrowedChip.offsetHeight + 8 : 0;
}

if (TAKE) {
  // Another tab of this origin signed in, out, or renewed
  let heard = null;
  addEventListener("storage", (e) => {
    if (e.storageArea !== localStorage || (e.key ?? "").startsWith("vibegarden")) return;
    clearTimeout(heard);
    heard = setTimeout(borrowOffer, 400);
  });
  // Back on this tab: a cookie may have changed with nothing to hear
  const back = () => { if (document.visibilityState === "visible" && Date.now() - borrowAt > 15000) borrowOffer(); };
  document.addEventListener("visibilitychange", back);
  addEventListener("focus", back);
}
