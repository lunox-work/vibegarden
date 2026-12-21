// The bubble: Vibegarden's way in from the app's own pages. The Vite plugin
// adds <script src="/vibegarden/bubble.js" defer> to the app's HTML while it
// serves (never in a build). A button, bottom right, opens a small panel
// that says how many pages the garden drew (or what it is doing while it
// grows), read from /vibegarden/status.json, and opens the garden. It draws
// inside a shadow root, so the app's styles and its own can't touch each
// other, and sets every piece of text with textContent. It draws nothing in
// a browser driven by automation (the garden's own pictures, the app's
// Playwright or Cypress tests), so it is never in a picture.
//
// It also hands this browser's sign-in to the garden, with no click and no
// words, as the garden's own page does (src/viewer/borrow.js): the person
// is signed in here, on the app's own pages, often before the garden is
// ever opened. status.json says when a sign-in is wanted and where to hand
// it (src/host/take.mjs), and the host keeps it only when it gets in. Even
// with the bubble hidden in the tab; never in a driven browser, in the
// garden's live frame, or in a frame of any kind.
// Spec: docs/specs/2026-12-14-fewer-clicks-design.md
//
// And it tells the garden which page the person opened, by its path alone
// (never the query or the hash): an address for a pattern page
// (/events/:id) no picture has one for (src/host/seen.mjs). On the same
// terms as the sign-in, and only where status.json says where to tell it
// (never in a builder's preview).
// Spec: docs/specs/2026-12-14-pictures-and-bubble-design.md
// (The changes recorded before and after, the broken tests and the first
// prompt to try are set aside with the rest: stash/README.md)
(() => {
  "use strict";
  const script = document.currentScript;
  if (!script || !window.customElements || customElements.get("vibegarden-bubble")) return;
  const read = (area, key) => { try { return window[area].getItem(key); } catch { return null; } };
  const write = (area, key, value) => { try { window[area].setItem(key, value); } catch {} };
  // Not inside the garden's own live frame of the app (src/frame-seed.js)
  if (window.__vibegardenFrame) return;
  const base = new URL(".", script.src);
  // The app's own router on the garden's address: a builder's page picker
  // (Lovable's preview) moves the app there without loading it, so the app
  // draws its not-found page. Loaded whole, the dev server answers with the
  // garden. Looked at every half second and on Back; at most once in 10 s,
  // so a garden that isn't there never reloads the page over and over
  const gardenPath = base.pathname.replace(/\/$/, "");
  const toGarden = () => {
    const path = location.pathname.replace(/\/$/, "");
    if (path !== gardenPath && !path.startsWith(`${gardenPath}/`)) return;
    if (Date.now() - (Number(read("sessionStorage", "vibegarden:reloaded")) || 0) < 10_000) return;
    write("sessionStorage", "vibegarden:reloaded", String(Date.now()));
    location.reload();
  };
  setInterval(toGarden, 500);
  addEventListener("popstate", toGarden);
  const driven = read("localStorage", "vibegarden:bubble") !== "show" && (navigator.webdriver || window.Cypress);
  if (!driven && window.top === window && !window.__vibegardenHands) { window.__vibegardenHands = true; handOver(base); tellSeen(base); }
  if (driven) return;
  if (read("sessionStorage", "vibegarden:bubble") === "hidden") return;
  customElements.define("vibegarden-bubble", class extends HTMLElement {});
  // The garden's typeface (src/font.mjs): the host puts its data in place of
  // the marker. Added to the page's fonts under a name of the garden's own,
  // so the app's styles never pick it up; a shadow root can't declare one
  const FONT = "__VIBEGARDEN_FONT__";
  if (FONT.startsWith("data:") && window.FontFace && document.fonts) {
    try { document.fonts.add(new FontFace("Vibegarden Overpass", `url(${FONT})`, { weight: "100 900" })); } catch {}
  }
  const host = document.createElement("vibegarden-bubble"), root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>
:host{all:initial;position:fixed;right:18px;bottom:18px;z-index:2147483647;font:13px/1.4 "Vibegarden Overpass",ui-sans-serif,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--ink);--paper:#f4f0e6;--panel:#f6f2e8;--ink:#1f2a23;--muted:#5a645b;--line:#cfc8b6;--green:#3f6d4b;--red:#a8604e;--accent:#4d55a7;--hover:#e8e4d6;--moss:#33402f;--on-ink:#f6f1e4;--shade:#1f2a23;--pending:#e1e6d0}
:host([data-theme=night]){--paper:#161e19;--panel:#19221c;--ink:#e3e8de;--muted:#95a197;--line:#2e3a32;--green:#7fbf8e;--red:#e0866f;--accent:#aab4ff;--hover:#25302a;--moss:#c9d4c0;--on-ink:#131a16;--shade:#000;--pending:#3c4a3f}
*{box-sizing:border-box}
button{font:inherit;cursor:pointer}
.b{position:relative;display:grid;place-items:center;width:44px;height:44px;padding:0;border:1px solid var(--line);border-radius:50%;background:var(--paper);color:var(--moss);box-shadow:0 10px 26px -12px color-mix(in srgb,var(--shade) 60%,transparent);transition:transform .16s cubic-bezier(.23,1,.32,1)}
.b:active{transform:scale(.94)}
.b svg{width:21px;height:21px}
.p{position:absolute;right:0;bottom:56px;width:330px;max-height:min(480px,calc(100vh - 96px));overflow:auto;padding:13px 10px 10px;border:1px solid var(--line);border-radius:12px;background:var(--panel);box-shadow:0 26px 54px -26px color-mix(in srgb,var(--shade) 66%,transparent)}
[hidden]{display:none!important}
h2{margin:0 6px 2px;font-weight:400;font-size:19px;line-height:1.2}
.c{margin:0 6px 6px;color:var(--muted);font-size:12.5px}
.f{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px;padding:10px 6px 0;border-top:1px solid var(--line)}
.go{padding:7px 14px;border-radius:999px;background:var(--moss);color:var(--on-ink);font-size:12.5px;text-decoration:none}
.h{padding:6px;border:0;background:transparent;color:var(--muted);font-size:12.5px}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
@media(hover:hover){.h:hover{background:var(--hover);color:var(--ink)}}
@media(prefers-reduced-motion:reduce){.b{transition:none}}
@media(max-width:480px){:host{right:12px;bottom:12px}.p{position:fixed;left:10px;right:10px;bottom:68px;width:auto}}
</style><div class="p" id="p" role="dialog" aria-label="Vibegarden" hidden></div><button type="button" class="b" aria-controls="p" aria-expanded="false" aria-label="Vibegarden" title="Vibegarden"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 15.5C4.5 8.6 8.8 4.3 15.8 4.2c0 7-4.4 11.3-11.3 11.3z"/><path d="M4.5 15.5 11 9"/></svg></button>`;
  const $ = (s) => root.querySelector(s), button = $(".b"), panel = $(".p");
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // Day or night as the garden was last set in this browser, else the system's
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const theme = () => { const t = read("localStorage", "vibegarden:theme"); host.dataset.theme = t === "night" || t === "day" ? t : dark.matches ? "night" : "day"; };
  theme();
  addEventListener("storage", (e) => { if (e.key === "vibegarden:theme") theme(); });
  dark.addEventListener?.("change", theme);

  const pages = (n) => `${n} page${n === 1 ? "" : "s"}`;

  let data = null, filled = null, open = false;
  function fill() {
    const key = JSON.stringify(data);
    if (key === filled) return;
    filled = key;
    const focused = root.activeElement?.getAttribute("href") ?? root.activeElement?.className;
    panel.textContent = "";
    panel.append(el("h2", null, "Vibegarden"));
    if (data) panel.append(el("p", "c", data.stage ?? pages(data.pages ?? 0)));
    const foot = el("div", "f"), go = el("a", "go", "Open the garden"), hide = el("button", "h", "Hide");
    go.href = base.href;
    hide.type = "button";
    hide.title = "Hide in this tab";
    hide.onclick = () => { write("sessionStorage", "vibegarden:bubble", "hidden"); clearInterval(timer); host.remove(); };
    foot.append(go, hide);
    panel.append(foot);
    // A refresh while the panel is open keeps the focus where it was
    const again = focused && [...panel.querySelectorAll("a,button")].find((e) => (e.getAttribute("href") ?? e.className) === focused);
    if (again) again.focus();
  }
  function setOpen(next, { back = false } = {}) {
    open = next;
    button.setAttribute("aria-expanded", String(open));
    panel.hidden = !open;
    if (open) { filled = null; fill(); panel.querySelector("a,button")?.focus(); refresh(); }
    else if (back) button.focus();
  }
  async function refresh() {
    try {
      const answer = await fetch(new URL("status.json", base), { cache: "no-store" });
      if (!answer.ok) return;
      data = await answer.json();
    } catch { return; } // the dev server restarting: keep what we had
    if (open) fill();
  }

  button.onclick = () => setOpen(!open);
  document.addEventListener("pointerdown", (e) => { if (open && !e.composedPath().includes(host)) setOpen(false); }, true);
  document.addEventListener("keydown", (e) => { if (open && e.key === "Escape") setOpen(false, { back: true }); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refresh(); });
  // While the panel is open, so the count follows the garden as it grows
  const timer = setInterval(() => { if (open && document.visibilityState === "visible") refresh(); }, 2000);
  const mount = () => { document.body.append(host); refresh(); };
  if (document.body) mount();
  else addEventListener("DOMContentLoaded", mount, { once: true });

  // The page the person is on, told to the garden when it opens and when
  // the app moves to another path (looked at every 2 s, and on Back)
  function tellSeen(base) {
    let told = null, where = null;
    async function tell() {
      const path = location.pathname;
      if (path === told || document.visibilityState !== "visible" || path.startsWith(base.pathname)) return;
      told = path;
      if (!where) {
        try {
          const r = await fetch(new URL("status.json", base), { cache: "no-store" });
          where = r.ok ? (await r.json())?.seen ?? null : null;
        } catch {}
        if (!where) { told = null; return; }
      }
      try {
        const r = await fetch(new URL(where.url, location.origin), { method: "POST", headers: { "content-type": "application/json", [where.header]: where.token }, body: JSON.stringify({ path }) });
        // Read to its end, so the request is over for the page too
        await r.arrayBuffer().catch(() => {});
        // A dev server restarted under the tab: a new token next time
        if (r.status === 403) { where = null; told = null; }
      } catch { told = null; }
    }
    setInterval(tell, 2000);
    addEventListener("popstate", () => { tell(); });
    tell();
  }

  // This browser's sign-in, handed to the garden. What a sign-in is made of
  // is read as the garden's page reads it (borrowKept, sessionNamed in
  // borrow.js): this script runs on the app's pages, apart from the viewer.
  // Its three are src/signin-words.mjs's too, held to them by a unit check
  function handOver(base) {
    const SESSION_NAME = /auth|session|token|sign|login|user|account|cred|jwt|sb-|supabase|firebase|clerk|sessid|logged[-_]?in|cookiefallback|bearer|localforage|ionicstorage|ngforage|(?:^|[^a-z])(?:sid|sess)(?:[^a-z]|$)/i;
    const NOT_SESSION = /verifier|nonce|(?:^|[-_.])state$/i;
    const SESSION_VALUE = /(?:^|[^\w-])ey[\w-]{8,}\.[\w-]{8,}\.|\\?"(?:(?:access|refresh|id|auth|session|bearer)_?)?(?:token|jwt)\\?"\s*:\s*\\?"[^"\\]{16,}/i;
    const named = (name, value = "") => !NOT_SESSION.test(name) && (SESSION_NAME.test(name) || SESSION_VALUE.test(value));
    const kept = () => {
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
    };
    // This tab's sessionStorage, where an app keeps its token for the tab
    // alone: only keys whose names or values look like a session's, as
    // borrowSession in borrow.js reads them (50 keys of 64 KB at most,
    // 256 KB in all)
    const tab = () => {
      const session = {};
      let size = 0, n = 0;
      try {
        for (let i = 0; i < sessionStorage.length && n < 50; i++) {
          const name = sessionStorage.key(i), value = sessionStorage.getItem(name);
          if (!name || name.startsWith("vibegarden") || name.startsWith("__vibegarden") || typeof value !== "string" || value.length > 65536 || !named(name, value) || size + name.length + value.length > 256 * 1024) continue;
          session[name] = value;
          size += name.length + value.length;
          n++;
        }
      } catch {}
      return session;
    };
    // The sign-in library's own databases (Firebase's), as borrowDbs in
    // borrow.js reads them: a copy, as the three above are
    const dbs = async () => {
      const asked = (r) => new Promise((done) => { r.onsuccess = () => done(r.result); r.onerror = () => done(null); });
      const out = [];
      let all = [], size = 0;
      try { all = (await indexedDB.databases()) ?? []; } catch { return out; }
      for (const { name } of all) {
        if (out.length >= 4 || !name || !named(name)) continue;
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
          if (size + length <= 512 * 1024 && stores.some((s) => s.records.length)) { out.push(found); size += length; }
        } catch {} finally { db.close(); }
      }
      return out;
    };
    // The part of it a sign-in is made of: when it changes, in this tab or
    // another, the garden hears of it. A renewal changes a cookie's value,
    // never its name, so the values of those a script can read are in it,
    // compared here alone and never sent as they are
    const cookies = () => { try { return document.cookie.split(/;\s*/).filter(Boolean).filter((c) => named(c.split("=")[0])).sort(); } catch { return []; } };
    const print = async () => { const { storage, seen } = kept(), session = Object.entries(tab()).sort(); return JSON.stringify([Object.entries(storage).filter(([k, v]) => named(k, v)).sort(), seen.filter((n) => named(n)).sort(), cookies(), await dbs(), ...(session.length ? [session] : [])]); };
    let busy = false, queued = false, waits = 0, waiting = null, at = 0, last = null, lates = 0, wanted = null;
    print().then((p) => { last ??= p; });
    // Whether this browser held a sign-in at each journey's last offer: one
    // that did and holds none now was signed out here (ended)
    const held = new Map();
    async function offer(take, who) {
      try {
        const found = await dbs(), now = kept(), session = tab(), holds = found.length > 0 || Object.keys(session).length > 0 || Object.entries(now.storage).some(([k, v]) => named(k, v)) || now.seen.some((n) => named(n));
        const ended = held.get(who ?? "") === true && !holds;
        held.set(who ?? "", holds);
        const r = await fetch(new URL(take.url + "take", location.origin), { method: "POST", headers: { "content-type": "application/json", [take.header]: take.token }, body: JSON.stringify({ ...now, ...(Object.keys(session).length ? { session } : {}), ...(found.length ? { indexedDB: found } : {}), ...(who ? { who } : {}), ...(ended ? { ended: true } : {}) }) });
        if (r.status === 409) return "busy";
        // Its check took too long (a slow app, a busy machine) and found
        // out nothing: asked again as a busy one is, a few times at most
        const body = await r.json().catch(() => null);
        return body?.retry && lates++ < 3 ? "busy" : r.ok;
      } catch { return false; }
    }
    // Asks the garden whether it wants a sign-in, and hands this one over.
    // While it has nothing to judge one by yet (still growing, Visitor's
    // pictures not in), it asks again a little later, a while at most
    // changed: the sign-in here changed, which is handed over from a tab in
    // the background too (the app renews its session there as well)
    async function ask({ changed = false } = {}) {
      if (!changed && document.visibilityState !== "visible") return;
      if (busy) { queued = true; return; }
      busy = true;
      at = Date.now();
      clearTimeout(waiting);
      let take = null, busyThere = false;
      try {
        const r = await fetch(new URL("status.json", base), { cache: "no-store" });
        take = r.ok ? (await r.json())?.take ?? null : null;
      } catch {}
      wanted = take;
      if (take) {
        waits = 0;
        for (const who of [null, ...(take.also ?? [])]) if ((await offer(take, who)) === "busy") busyThere = true;
      }
      busy = false;
      if (queued) { queued = false; ask({ changed: true }); }
      else if (busyThere) waiting = setTimeout(ask, 2500);
      else if (!take && waits++ < 30) waiting = setTimeout(ask, 4000);
    }
    // Signed in, out or renewed: here (no event for a tab's own writes,
    // nor for a cookie the app's server renewed, so it is looked at every
    // few seconds, in the background too, where a browser looks less
    // often) or in another tab
    setInterval(async () => {
      const now = await print();
      if (last !== null && now !== last) { last = now; ask({ changed: true }); }
      else last ??= now;
    }, 2000);
    addEventListener("storage", async (e) => {
      if (e.storageArea !== localStorage || (e.key ?? "").startsWith("vibegarden")) return;
      if (e.key !== null && !named(e.key, e.newValue ?? "")) return;
      last = await print();
      clearTimeout(waiting);
      waiting = setTimeout(() => ask({ changed: true }), 400);
    });
    // Back on this tab: a cookie may have changed with nothing to hear
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Date.now() - at > 15000) ask(); });
    // A request of the app's own (a sign-in or sign-out by a fetch, a move
    // of its router) may have set or cleared a cookie no script here can
    // read (HttpOnly): a moment after, while the garden wants a sign-in,
    // the host's heard is asked, which carries this browser's cookies to
    // the garden inside the dev server (src/host/take.mjs). Nothing is sent
    // with it, and nothing comes back
    // At most once a second, however busy the app is
    let pinged = null;
    const ping = () => {
      if (!wanted || pinged) return;
      pinged = setTimeout(() => { pinged = null; if (wanted) fetch(new URL(wanted.url + "heard", location.origin), { headers: { [wanted.header]: wanted.token }, cache: "no-store" }).catch(() => {}); }, 1000);
    };
    try {
      new PerformanceObserver((list) => {
        if (list.getEntries().some((e) => /^(?:fetch|xmlhttprequest|navigation)$/.test(e.initiatorType) && (() => { try { const u = new URL(e.name); return u.origin === location.origin && !u.pathname.startsWith(base.pathname); } catch { return false; } })())) ping();
      }).observe({ type: "resource", buffered: false });
    } catch {}
    ask();
  }
})();
