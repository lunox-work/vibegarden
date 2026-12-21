// ---------- This browser's own sign-in ----------------------------------------------------------
// In a live garden at the app's own address the page and the app are one
// origin: what the app keeps for its session here (its localStorage, its
// cookies) is this page's to read. With a journey that needs a sign-in, the
// page hands it to the host with no click (src/host/take.mjs), which keeps
// it only when it gets in. The first signed-in user's journey, taken with
// no words; another signed-in user's (Admin) when the person asks on its
// tape, after which its copy follows the browser's as the first's does.
// The bubble on the app's own pages hands it over too (bubble.js).
//
// The browser stays the one that renews the session: the garden's copy
// holds no refresh token (src/no-refresh.mjs) and only ever runs out. When
// the app changes what it keeps (signed in, renewed, in any tab of this
// origin, in its storage or in a cookie a script can read) the new copy
// follows, looked at every few seconds as well as on each storage event.
// Before this browser's own session is due, and when the garden's copy ran
// out with no tab to renew it, the app is opened out of sight for a moment
// so it renews its own.
//
// A cookie no script can read (HttpOnly) changes with nothing here to see:
// every few seconds the page asks the host's heard, which carries this
// browser's cookies to the garden inside the dev server, and the host
// offers a change itself (take.mjs heard). Nothing comes back.
// Spec: docs/specs/2026-12-13-sign-in-tape-design.md,
// docs/specs/2026-12-18-sign-in-that-holds-design.md (F2, F3)
const TAKE = LIVE?.take ?? null;
const BORROW_WORDS = {
  use: "Use this browser’s sign-in",
  // A second account's tape, beside it: the Chrome window, with the app's
  // own sign-in cleared
  other: "Sign in as someone else",
  refused: (user) => `This browser’s sign-in doesn’t open ${user}’s pages.`,
};
// The journey this browser's sign-in is for: the first signed-in user
const borrowRole = () => graph.roles.find((r) => r.kind !== "context" && r.name !== "guest") ?? null;
// One with no sign-in, one whose own ran out, one shown with a demo login
// (a real sign-in always takes its place), or the copy it holds
const borrowLacks = (r) => r?.signin === "none" || r?.signin === "out" || r?.signin === "demo";
const borrowWanted = (r) => !!r && (borrowLacks(r) || r.borrowed === true);
// Every journey a change here goes to with no click: the first signed-in
// user's, and each other that holds a copy the person asked for (who)
const borrowTargets = () => {
  const first = borrowRole();
  return [...(borrowWanted(first) ? [null] : []), ...graph.roles.filter((r) => r !== first && r.kind !== "context" && r.name !== "guest" && r.borrowed === true).map((r) => r.name)];
};
function borrowAll() { for (const who of borrowTargets()) borrowOffer({ who }); }
// What the app keeps here: its localStorage (never the garden's own keys),
// the keys of this tab's sessionStorage that look like a session's (an app
// that keeps its token for the tab alone: this page sees it where the person
// came here in the app's own tab, the bubble always), and the names of the
// cookies a script can read, so the host knows the rest are HttpOnly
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
  return { storage, seen, session: borrowSession() };
}
// This tab's sessionStorage, by a name or value that looks like a session's
// (sessionNamed), never the garden's own keys: at most 50 keys of 64 KB
// each, together a quarter of what the host takes in one request
// (MAX_SESSION in src/session-storage.mjs, which the host holds it to)
const BORROW_SESSION_MAX = 256 * 1024;
function borrowSession() {
  const session = {};
  let size = 0, n = 0;
  try {
    for (let i = 0; i < sessionStorage.length && n < 50; i++) {
      const name = sessionStorage.key(i), value = sessionStorage.getItem(name);
      if (!name || name.startsWith("vibegarden") || name.startsWith("__vibegarden") || typeof value !== "string" || value.length > 65536 || !sessionNamed(name, value) || size + name.length + value.length > BORROW_SESSION_MAX) continue;
      session[name] = value;
      size += name.length + value.length;
      n++;
    }
  } catch {}
  return session;
}
// The sign-in library's own databases in IndexedDB (Firebase's
// firebaseLocalStorageDb), by a name that looks like a session's, as
// Playwright's storageState keeps them: a copy of readSessionDbs in
// src/signin-words.mjs. Together kept under half what the host takes in
// one request (TAKE_MAX), so the rest always fits beside them
const BORROW_DB_MAX = 512 * 1024;
async function borrowDbs() {
  const asked = (r) => new Promise((done) => { r.onsuccess = () => done(r.result); r.onerror = () => done(null); });
  const out = [];
  let all = [], size = 0;
  try { all = (await indexedDB.databases()) ?? []; } catch { return out; }
  for (const { name } of all) {
    if (out.length >= 4 || !name || !sessionNamed(name)) continue;
    const db = await new Promise((done) => { try { const o = indexedDB.open(name); o.onupgradeneeded = () => o.transaction.abort(); o.onsuccess = () => done(o.result); o.onerror = () => done(null); o.onblocked = () => done(null); } catch { done(null); } });
    if (!db) continue;
    try {
      const stores = [];
      for (const store of [...db.objectStoreNames].slice(0, 20)) {
        const s = db.transaction(store, "readonly").objectStore(store);
        const [values, keys] = await Promise.all([asked(s.getAll(null, 200)), asked(s.getAllKeys(null, 200))]);
        const plain = (v) => { try { return JSON.stringify(JSON.parse(JSON.stringify(v))) === JSON.stringify(v); } catch { return false; } };
        const records = (values ?? []).map((value, i) => (s.keyPath === null ? { key: keys?.[i], value } : { value })).filter((r) => plain(r.value) && (s.keyPath !== null || ["string", "number"].includes(typeof r.key)));
        const indexes = [...s.indexNames].map((n) => { const x = s.index(n); return { name: n, keyPath: x.keyPath, multiEntry: x.multiEntry, unique: x.unique }; });
        stores.push({ name: store, autoIncrement: s.autoIncrement, keyPath: s.keyPath, records, indexes });
      }
      const found = { name, version: db.version, stores }, length = JSON.stringify(found).length;
      if (size + length <= BORROW_DB_MAX && stores.some((s) => s.records.length)) { out.push(found); size += length; }
    } catch {} finally { db.close(); }
  }
  return out;
}
// What looks like a session: a key named for one, or a token in its value.
// A PKCE verifier, an OAuth state or nonce is written before a sign-in
// is done, so it isn't one. The three are copies of src/signin-words.mjs's,
// held to them by a unit check: change them there too
const SESSION_NAME = /auth|session|token|sign|login|user|account|cred|jwt|sb-|supabase|firebase|clerk|sessid|logged[-_]?in|cookiefallback|bearer|localforage|ionicstorage|ngforage|(?:^|[^a-z])(?:sid|sess)(?:[^a-z]|$)/i;
const NOT_SESSION = /verifier|nonce|(?:^|[-_.])state$/i;
const SESSION_VALUE = /(?:^|[^\w-])ey[\w-]{8,}\.[\w-]{8,}\.|\\?"(?:(?:access|refresh|id|auth|session|bearer)_?)?(?:token|jwt)\\?"\s*:\s*\\?"[^"\\]{16,}/i;
const sessionNamed = (name, value = "") => !NOT_SESSION.test(name) && (SESSION_NAME.test(name) || SESSION_VALUE.test(value));
// The cookies a script can read here, with their values: what a sign-in is
// made of is compared in this page alone, never sent anywhere as it is
function borrowCookies() {
  try { return document.cookie.split(/;\s*/).filter(Boolean).map((c) => { const eq = c.indexOf("="); return eq < 0 ? [c, ""] : [c.slice(0, eq), c.slice(eq + 1)]; }); } catch { return []; }
}
// The part of what the app keeps here that a sign-in is made of. A renewal
// changes a value, never a name, so the values are in it
function sessionKept() {
  const { storage, session } = borrowKept(), tab = Object.entries(session).sort();
  return JSON.stringify([Object.entries(storage).filter(([k, v]) => sessionNamed(k, v)).sort(), borrowCookies().filter(([n]) => sessionNamed(n)).sort(), ...(tab.length ? [tab] : [])]);
}
// When this browser's own session is due: the earliest end a session it
// keeps says it has (Supabase's expires_at, Firebase's expirationTime,
// beside an access token; in its storage, a cookie, base64- prefixed or
// split in .0, .1, or its library's database), in ms, else null. As
// copyEnds in src/no-refresh.mjs reads a copy
function borrowEnds(dbs = []) {
  const ends = [];
  const jwtEnd = (t) => { try { const exp = JSON.parse(atob(String(t).split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).exp; return typeof exp === "number" ? exp * 1000 : null; } catch { return null; } };
  const look = (v, depth = 0) => {
    if (!v || typeof v !== "object" || depth > 6) return;
    if (Array.isArray(v) && typeof v[0] === "string" && /^ey/.test(v[0]) && jwtEnd(v[0])) ends.push(jwtEnd(v[0]));
    const end = v.expires_at ?? v.expirationTime ?? v.expiresAt;
    if ((typeof v.access_token === "string" || typeof v.accessToken === "string") && typeof end === "number" && end > 0) ends.push(end < 1e12 ? end * 1000 : end);
    for (const x of Object.values(v)) if (x && typeof x === "object") look(x, depth + 1);
  };
  const read = (text) => {
    if (typeof text !== "string" || !text) return;
    let plain = text;
    try { if (text.startsWith("base64-")) plain = new TextDecoder().decode(Uint8Array.from(atob(text.slice(7).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))); } catch { return; }
    for (const t of [plain, /%[0-9a-f]{2}/i.test(plain) ? (() => { try { return decodeURIComponent(plain); } catch { return null; } })() : null]) {
      try { const v = JSON.parse(t); if (v && typeof v === "object") { look(v); return; } } catch {}
    }
  };
  const { storage, session } = borrowKept();
  for (const [k, v] of [...Object.entries(storage), ...Object.entries(session)]) if (sessionNamed(k, v)) read(v);
  // A cookie split in pieces (name.0, name.1, …) read whole
  const whole = new Map();
  for (const [n, v] of borrowCookies()) {
    if (!sessionNamed(n)) continue;
    const m = /^(.+)\.(\d+)$/.exec(n);
    if (!m) { read(v); continue; }
    if (!whole.has(m[1])) whole.set(m[1], []);
    whole.get(m[1])[Number(m[2])] = v;
  }
  for (const parts of whole.values()) read(parts.join(""));
  for (const d of dbs) for (const st of d.stores ?? []) for (const r of st.records ?? []) look(r?.value);
  return ends.length ? Math.min(...ends) : null;
}
// One the host doesn't answer in LIVE.waits.take is let go of: its answer
// then is that it took too long, in `reason`, as the host says of a check it
// ended itself (src/host/take.mjs)
async function takeCall(action, body) {
  if (!TAKE) return { ok: false };
  try {
    const r = await fetch(TAKE.url + action, { method: "POST", headers: { "content-type": "application/json", [TAKE.header]: TAKE.token }, body: JSON.stringify(body), signal: AbortSignal.timeout(LIVE.waits?.take ?? 30000) });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, ...data };
  } catch (error) { return error?.name === "TimeoutError" ? { ok: false, late: true, retry: true, reason: LATE_WORDS } : { ok: false }; }
}
// One at a time; a change meanwhile is handed over after it. use: the
// person asked for it (the tape's second button, the sign-in sheet), so it
// is tried though taking is off; again: though it was refused before; who:
// another signed-in user than the first, by name. A host busy with another
// check, or one whose check took too long, is asked again a little later,
// LIVE.waits.busyTries times at most
// (tries: how many it has been): after that the tape keeps its Sign in
let borrowBusy = false, borrowAt = 0;
// Offers still reading what this browser holds (before borrowBusy), and
// those waiting to be asked again: with borrowBusy, borrowQueued and
// borrowHeard, whether anything is yet to be handed over (borrowIdle)
let borrowReading = 0, borrowLater = 0;
// Whether this browser shows anything a sign-in could be made of: a key in
// its storage that looks like a session's, or a cookie a script can read.
// With neither, the one thing it may still hold is a cookie no script sees
// (HttpOnly), which only the host can tell: so an offer nobody asked for is
// made once for each time this page is loaded or come back to, and never for
// each page the garden pictures
function borrowHolds(dbs = []) {
  const { storage, seen, session } = borrowKept();
  return seen.length > 0 || dbs.length > 0 || Object.keys(session).length > 0 || Object.entries(storage).some(([k, v]) => sessionNamed(k, v));
}
// The journeys such an offer has been made for (null: the first signed-in user's)
const borrowBlind = new Set();
const borrowQueued = new Map();
// One asked again of a busy host is the same offer still
const borrowQueuedTry = (tries) => tries > 0;
// The offer under way, for whoever needs its answer (sheetFromHash)
let borrowAsking = null;
// Whether this browser held a sign-in at each journey's last offer
const borrowHeld = new Map();
async function borrowOffer({ use = false, again = false, who = null, tries = 0 } = {}) {
  if (!TAKE) return null;
  const r = who ? graph.roles.find((x) => x.name === who) : borrowRole();
  if (!use && (graph.borrowing === "off" || !borrowWanted(r) || (who && r !== borrowRole() && !r.borrowed))) return null;
  // The person said it is another user's (graph.browserIs): the first
  // takes it only when they say so on its own tape
  if (!use && r === borrowRole() && graph.browserIs && graph.browserIs !== r?.name) return null;
  // Read first: the library's databases can only be read by waiting
  borrowReading++;
  const dbs = await borrowDbs().finally(() => borrowReading--);
  // Nothing here to hand over that the page can see: once, then not again
  // until the person is back on this tab or the app keeps something
  if (!use && !borrowQueuedTry(tries) && !borrowHolds(dbs)) {
    if (borrowBlind.has(who)) return null;
    borrowBlind.add(who);
  }
  // Queued, one for each journey, with the strongest ask made meanwhile
  if (borrowBusy) {
    const q = borrowQueued.get(who);
    borrowQueued.set(who, { use: use || !!q?.use, again: again || !!q?.again, who });
    return null;
  }
  borrowBusy = true;
  borrowAt = Date.now();
  // Held a sign-in when this journey was last offered one, and holds none
  // now: the person signed out here, and the copy goes (ended)
  const held = sessionKept() !== "[[],[]]" || dbs.length > 0, ended = borrowHeld.get(who ?? "") === true && !held;
  borrowHeld.set(who ?? "", held);
  borrowLast = borrowPrint(dbs);
  const { session, ...kept } = borrowKept();
  borrowAsking = takeCall("take", { ...kept, ...(Object.keys(session).length ? { session } : {}), ...(dbs.length ? { indexedDB: dbs } : {}), ...(use ? { use: true } : {}), ...(again ? { again: true } : {}), ...(who && r !== borrowRole() ? { who } : {}), ...(ended ? { ended: true } : {}) });
  const answer = await borrowAsking;
  borrowAsking = null;
  borrowBusy = false;
  // One offered with no click whose check took too long (a slow app, a busy
  // machine) found out nothing: asked again as a busy one is, since nothing
  // else may change to ask it again, once the check that ran out has had
  // time to end (the host is busy until it has). One the person asked for
  // says so
  const late = !!answer.retry && !use, later = answer.busy || late;
  if (later && !borrowQueued.has(who) && tries + 1 < (LIVE.waits?.busyTries ?? 8)) borrowQueued.set(who, { use, again, who, tries: tries + 1 });
  if (borrowQueued.size) {
    const [key, next] = borrowQueued.entries().next().value;
    borrowQueued.delete(key);
    borrowLater++;
    setTimeout(() => { borrowLater--; borrowOffer(next); }, late ? LIVE.waits?.late ?? 10000 : later ? LIVE.waits?.busy ?? 2500 : 0);
  }
  return answer;
}
const borrowIdle = () => !borrowBusy && !borrowReading && !borrowLater && !borrowQueued.size && borrowHeard === null;
// What a sign-in is made of here as it was last offered: a change since
// (the app renewed its session in this tab or another, or its server set a
// new cookie) is handed over by borrowTick
let borrowLast = null;
const borrowPrint = (dbs) => JSON.stringify([sessionKept(), dbs]);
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
  frame.src = location.origin + underBase("/");
  document.body.append(frame);
  borrowRenewing = setTimeout(() => { frame.remove(); borrowRenewing = null; borrowAll(); }, 9000);
}
// Whenever the journey's sign-in changes on the graph: handed over when one
// is wanted, renewed when the copy ran out
// The host judges a sign-in by pages a visitor is stopped at, so one
// offered before Visitor's pictures came in (a first run, a reset, a page
// opened as the garden starts) can't be judged yet: it is offered again when
// the first such page comes in, and once more when Visitor's pictures are all
// in. Not for each page: on a big app that was an offer every second
let borrowKey = null, borrowJudged = false;
const borrowStops = (r) => {
  if (!borrowLacks(r)) return "";
  const any = pagesOf(graph, "guest").some((n) => n.status === "blocked");
  return `${any}${graph.roles.find((x) => x.name === "guest")?.filling?.state === "done"}`;
};
function borrowWatch() {
  if (!TAKE) return;
  const r = borrowRole(), others = graph.roles.filter((x) => x !== r && x.borrowed === true);
  const key = JSON.stringify([r?.name, r?.signin, !!r?.ranOut, !!r?.borrowed, graph.borrowing ?? null, borrowStops(r), others.map((x) => [x.name, x.signin, !!x.ranOut])]);
  if (key !== borrowKey) {
    // The first page that can judge a sign-in is in: one the host couldn't
    // judge before may be offered once more
    if (borrowStops(r).startsWith("true") && !borrowJudged) { borrowJudged = true; borrowBlind.clear(); }
    borrowKey = key;
    // Ran out, shown meanwhile with a demo login (ranOut) as much as taped
    const out = [r, ...others].some((x) => !!x?.borrowed && (x.signin === "out" || !!x.ranOut));
    if (out && !borrowRanOut && graph.borrowing !== "off") borrowRenew();
    borrowRanOut = out;
    borrowAll();
  }
  sheetWatch();
}

// Every few seconds while a journey takes this browser's sign-in: a change
// to it since it was last offered is handed over, and once this browser's
// own session is due (within the margin at which a sign-in library renews
// on load: 88 s, under Supabase's 90) the app is opened out of sight to
// renew it before the garden's copy runs out. Three times at most for each
// end, half a minute apart, so a session the app no longer renews (signed
// out elsewhere) opens nothing more
const BORROW_AHEAD = 88_000;
let borrowDue = { ends: null, tries: 0, at: 0 }, borrowTicking = false, borrowHeard = null;
// A change heard (a storage event) or seen (the tick) is handed over once,
// a moment later, however many times it was noticed: each event waits for
// the next to settle, and the tick for one already waiting
function borrowSoon({ settle = true } = {}) {
  if (borrowHeard !== null && !settle) return;
  clearTimeout(borrowHeard);
  borrowHeard = setTimeout(() => { borrowHeard = null; borrowBlind.clear(); borrowAll(); }, 400);
}
async function borrowTick() {
  if (borrowTicking || graph.borrowing === "off" || !borrowTargets().length) return;
  borrowTicking = true;
  try {
    // What this browser sends the app's origin, HttpOnly cookies too, for
    // the host to hear (take.mjs heard): nothing is sent with it or back
    fetch(TAKE.url + "heard", { headers: { [TAKE.header]: TAKE.token }, cache: "no-store" }).catch(() => {});
    const dbs = await borrowDbs();
    // Not while an offer reads: it hands over what it read, and borrowLast is
    // only its own once it has
    if (borrowLast !== null && borrowPrint(dbs) !== borrowLast && !borrowBusy && !borrowReading) borrowSoon({ settle: false });
    const ends = borrowEnds(dbs), now = Date.now();
    if (ends === null || ends - now > (LIVE.waits?.ahead ?? BORROW_AHEAD)) return;
    if (borrowDue.ends !== ends) borrowDue = { ends, tries: 0, at: 0 };
    if (borrowDue.tries >= 3 || now - borrowDue.at < (LIVE.waits?.aheadAgain ?? 30_000)) return;
    borrowDue.tries++;
    borrowDue.at = now;
    borrowRenew();
  } finally { borrowTicking = false; }
}

if (TAKE) {
  setInterval(borrowTick, LIVE.waits?.tick ?? 3000);
  // Another tab of this origin signed in, out, or renewed
  // A key that looks like a session's, or holds a token: the app's theme,
  // drafts and counters change nothing a sign-in is made of
  const sessionLike = (e) => e.key === null || sessionNamed(e.key, e.newValue ?? "");
  addEventListener("storage", (e) => {
    if (e.storageArea !== localStorage || (e.key ?? "").startsWith("vibegarden") || !sessionLike(e)) return;
    borrowSoon();
  });
  // Back on this tab: a cookie may have changed with nothing to hear
  const back = () => { if (document.visibilityState === "visible" && Date.now() - borrowAt > 15000) { borrowBlind.clear(); borrowAll(); } };
  document.addEventListener("visibilitychange", back);
  addEventListener("focus", back);
}
