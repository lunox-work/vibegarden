// Put first in every page of a live frame by src/host/frame.mjs, so it runs
// before the app's own code. It runs in the app, not in the garden.
//   - The journey's saved localStorage (where Supabase keeps its session) is
//     put in place once, the first time this journey's frame opens, and its
//     sign-in library's IndexedDB (where Firebase keeps it) with it. That
//     can't be done before the app's scripts run, so the page is stopped
//     where this script stands, the databases are written, and it is loaded
//     again: the app's code only ever runs with them in place. Its
//     sessionStorage (an app's token kept for the tab alone) is put in
//     place too, once for each tab the frame opens in, with a mark of its
//     own there, since a tab closed takes it and the mark in localStorage
//     stays
//   - A change the app makes to one of those keys (a refreshed session) goes
//     back to the frame proxy, which writes it into the saved sign-in
//   - A sign-in copied from the person's own browser is put in place again
//     whenever the copy changes, sends nothing back, and never renews: a
//     request that would (a refresh grant) fails here as if offline, so the
//     person's own session is never rotated from under them
//   - The garden hears that the app's page started, and each move to
//     another address, through postMessage to its own origin alone
//   - Asked by the garden, it answers with the parts on screen (Edit page)
(() => {
  const me = document.currentScript;
  let config;
  try { config = JSON.parse(me.getAttribute("data-vibegarden")); } catch { return; }
  me.remove();
  // The app's pages carry the Vibegarden bubble; not inside the garden's frame
  window.__vibegardenFrame = true;
  const MARK = "__vibegarden_seeded";
  const store = window.localStorage;
  const keys = new Set((config.storage ?? []).map((e) => e.name));
  // Each database as it was saved: made where it isn't (its stores and
  // indexes), its stores emptied and its records put in. One the app has at
  // a later version keeps its own stores, and gets the records of those it has
  const asked = (r) => new Promise((done, fail) => { r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
  async function putDb({ name, version, stores }) {
    const make = (db, tx) => {
      for (const s of stores) {
        const store = db.objectStoreNames.contains(s.name) ? tx.objectStore(s.name) : db.createObjectStore(s.name, { keyPath: s.keyPathArray ?? s.keyPath ?? null, autoIncrement: !!s.autoIncrement });
        for (const x of s.indexes ?? []) if (!store.indexNames.contains(x.name)) store.createIndex(x.name, x.keyPathArray ?? x.keyPath, { unique: !!x.unique, multiEntry: !!x.multiEntry });
      }
    };
    const open = (v) => { const o = v ? indexedDB.open(name, v) : indexedDB.open(name); o.onupgradeneeded = () => make(o.result, o.transaction); return asked(o); };
    const db = await open(version).catch(() => open());
    try {
      const mine = stores.filter((s) => db.objectStoreNames.contains(s.name));
      if (!mine.length) return;
      const tx = db.transaction(mine.map((s) => s.name), "readwrite");
      for (const s of mine) {
        const store = tx.objectStore(s.name);
        store.clear();
        for (const r of s.records ?? []) store.keyPath === null ? store.put(r.value, r.key) : store.put(r.value);
      }
      await new Promise((done, fail) => { tx.oncomplete = done; tx.onerror = () => fail(tx.error); tx.onabort = () => fail(tx.error); });
    } finally { db.close(); }
  }
  if (config.seed && config.session?.length) {
    try {
      const tab = window.sessionStorage;
      if (tab.getItem(MARK) !== config.seed) {
        for (const { name, value } of config.session) tab.setItem(name, value);
        tab.setItem(MARK, config.seed);
      }
    } catch {}
  }
  if (config.seed) {
    try {
      const had = store.getItem(MARK);
      if (config.seed === "1" ? !had : had !== config.seed) {
        for (const { name, value } of config.storage) store.setItem(name, value);
        if (config.dbs?.length) {
          // Held: nothing after this script is read until it loads again
          window.stop();
          Promise.all(config.dbs.map((d) => putDb(d).catch(() => {}))).finally(() => {
            try { store.setItem(MARK, config.seed); } catch {}
            location.reload();
          });
          return;
        }
        store.setItem(MARK, config.seed);
      }
    } catch {}
  }
  if (config.renew === false) {
    const renewal = (url, body) => /[?&]grant_type=refresh_token\b/.test(String(url)) || (typeof body === "string" && (/(?:^|&)grant_type=refresh_token\b/.test(body) || /"grant_type"\s*:\s*"refresh_token"/.test(body)));
    const fetched = window.fetch;
    window.fetch = function (input, init) {
      const url = typeof input === "string" ? input : input?.url ?? String(input);
      const method = String(init?.method ?? input?.method ?? "GET").toUpperCase();
      if (method === "POST" && renewal(url, init?.body)) return Promise.reject(new TypeError("Failed to fetch"));
      return fetched.apply(this, arguments);
    };
    const xhr = XMLHttpRequest.prototype, open = xhr.open, send = xhr.send, asked = new WeakMap();
    xhr.open = function (method, url) { asked.set(this, { method: String(method).toUpperCase(), url }); return open.apply(this, arguments); };
    xhr.send = function (body) {
      const a = asked.get(this);
      if (a?.method === "POST" && renewal(a.url, body)) { setTimeout(() => this.dispatchEvent(new ProgressEvent("error"))); return undefined; }
      return send.apply(this, arguments);
    };
  }
  if (config.post && keys.size) {
    let pending = new Map(), timer = null;
    const send = () => {
      timer = null;
      const entries = [...pending].map(([name, value]) => ({ name, value }));
      pending = new Map();
      fetch(config.post, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ entries }), keepalive: true }).catch(() => {});
    };
    const note = (name, value) => {
      if (!keys.has(name)) return;
      pending.set(name, value);
      timer ??= setTimeout(send, 300);
    };
    const proto = Storage.prototype, set = proto.setItem, remove = proto.removeItem;
    proto.setItem = function (name, value) { set.call(this, name, value); if (this === store) note(String(name), String(value)); };
    proto.removeItem = function (name) { remove.call(this, name); if (this === store) note(String(name), null); };
  }

  if (window.parent === window) return;
  const tell = (message) => { for (const origin of config.parents ?? []) { try { window.parent.postMessage({ vibegarden: "frame", ...message }, origin); } catch {} } };
  const where = () => location.pathname + location.search + location.hash;
  let last = null;
  const moved = () => { const path = where(); if (path !== last) { last = path; tell({ type: "moved", path }); } };
  for (const name of ["pushState", "replaceState"]) {
    const original = history[name];
    history[name] = function (...args) { const result = original.apply(this, args); moved(); return result; };
  }
  addEventListener("popstate", moved);
  addEventListener("hashchange", moved);
  // Edit page: the garden asks for the parts on screen, and hears them from
  // collectParts (src/elements.mjs), which the proxy puts around this script
  addEventListener("message", (e) => {
    const ask = e.data;
    if (e.source !== window.parent || !(config.parents ?? []).includes(e.origin) || ask?.vibegarden !== "garden" || ask.type !== "parts") return;
    let raw = null;
    try { if (typeof collectParts === "function") raw = collectParts(config.cap); } catch {}
    try { window.parent.postMessage({ vibegarden: "frame", type: "parts", id: ask.id, raw }, e.origin); } catch {}
  });
  // The page is on its way: the garden waits for it a little longer before it
  // shows the page's picture
  tell({ type: "coming" });
  // Started: the page has loaded (its images too), has something on it, in its
  // own fonts, and has stopped changing, so the garden fades it in with
  // neither a blank page nor the app's loading state first. One that never
  // stops, or stays empty, is shown a second after it loaded, and one still
  // loading 2.5 s after its HTML as it is
  let told = false;
  const FULL_MS = 1000, STILL_MS = 60;
  const full = () => { const b = document.body; return !!b && (!!b.innerText.trim() || !!b.querySelector("img,svg,canvas,video,input,button")); };
  const started = (settled = false) => {
    if (told) return;
    told = true;
    const said = () => requestAnimationFrame(() => requestAnimationFrame(() => { last = where(); tell({ type: "started", path: last }); }));
    if (settled !== true) return said();
    const from = performance.now();
    let moved = from;
    const watch = new MutationObserver(() => { moved = performance.now(); });
    watch.observe(document, { childList: true, subtree: true });
    const look = () => {
      const now = performance.now();
      if (now - from < FULL_MS && (now - moved < STILL_MS || document.fonts?.status === "loading" || !full())) { setTimeout(look, 30); return; }
      watch.disconnect();
      said();
    };
    look();
  };
  if (document.readyState === "complete") started(true);
  else {
    addEventListener("load", () => started(true), { once: true });
    const late = () => setTimeout(started, 2500);
    if (document.readyState === "loading") addEventListener("DOMContentLoaded", late, { once: true });
    else late();
  }
})();
