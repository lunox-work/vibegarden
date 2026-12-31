// ---------- The live frame -----------------------------------------------------------------------
// In a live garden whose app answers, an open page shows the running app in
// a frame, signed in as the open journey (src/host/frame.mjs gives each its
// own host name), laid out at the picked screen size. For a moment nothing
// stands in for it (live-hold): the page's picture is at another scale, and
// may be in the app's other theme, so shown first it only flashed. An app that
// takes longer has its picture underneath until its page says it started, and
// one whose page is on its way (coming) gets a little longer. Past 5 s the
// picture is the page again while the frame loads out of sight, as a first
// compile can take; the frame goes when its page came and never said it
// started (an error page, a browser that can't reach *.localhost) or at 60 s.
// A view, not evidence: the frame never changes a status or a count. Edit page
// holds the frame still under a layer and reads the parts on screen from the
// app (frame-seed.js), placed in the code by the host; while it can't, Edit
// page keeps to the picture.
// Spec: docs/specs/2026-12-12-live-frame-design.md,
// docs/specs/2026-12-12-live-edit-page-design.md
const FRAME_WIDTHS = { tablet: 768, phone: 390 };
const FRAME_HOLD_MS = 900, FRAME_COMING_MS = 1500;
const FRAME_WAIT_MS = 5000, FRAME_GIVE_UP_MS = 60000;
const FRAME_ASK_MS = 10000;
const PARTS_WAIT_MS = 3000;
const liveFrame = { info: null, asking: null, at: 0, key: null, wrap: null, iframe: null, origin: null, timer: null, giveUp: null, hold: null, fresh: false, node: null, parts: null, shown: null, view: null, failed: null, asks: 0 };

// The host's last answer in this tab: a refresh lays the bar out and starts the
// app with it, and the host, asked all the same, corrects it
const FRAME_KEY = "vibegarden:frame";
if (LIVE?.frame) try {
  const kept = JSON.parse(sessionStorage.getItem(FRAME_KEY));
  if (kept?.info?.port && kept.url === LIVE.frame) Object.assign(liveFrame, { info: kept.info, at: -Infinity });
} catch {}
// What the host says: the frame proxy's port (null while the app has no
// address) and each journey it can show. Asked again now and then, and
// whenever it said no; an answer that changes redraws the open page
function askFrame() {
  // Not while the app is down: there is nothing of it to show in a frame
  if (!LIVE?.frame || appDown || timeView) return null;
  const recent = liveFrame.info?.port && performance.now() - liveFrame.at < FRAME_ASK_MS;
  if (!recent && !liveFrame.asking) {
    liveFrame.asking = fetch(LIVE.frame, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((info) => {
      const before = JSON.stringify(liveFrame.info);
      Object.assign(liveFrame, { info, asking: null, at: performance.now() });
      try { sessionStorage.setItem(FRAME_KEY, JSON.stringify({ url: LIVE.frame, info })); } catch {}
      if (JSON.stringify(info) !== before && replay && mode === "replay") renderSnapshot();
      else if (!liveFrame.iframe) frameHoldOver($("view").firstElementChild);
    });
  }
  return liveFrame.info;
}
// Where the page is: its own path, under the app's base (underBase), with the
// slash at its end where its picture needed one, or for a pattern page the
// address its picture used; none for a pattern page never opened
function liveAddress(node) {
  if (node?.type !== "page") return null;
  const url = node.evidence?.find((e) => e.kind === "browser" && e.url)?.url;
  if (!/[:*[]/.test(node.path)) {
    const at = underBase(node.path);
    // An app that serves its pages only with a slash at their end: as its picture found it
    try { return at !== "/" && !at.includes("#") && new URL(url, location.href).pathname === `${at}/` ? `${at}/` : at; } catch { return at; }
  }
  if (typeof url !== "string" || !url) return null;
  try { const u = new URL(url, location.href); return u.pathname + u.search + (graph?.base?.endsWith("#") ? u.hash : ""); } catch { return null; }
}
// Whether the open journey can be shown live: { ok } or { why }
function liveJourney() {
  if (appDown) return null;
  const info = askFrame();
  if (!info?.port) return null;
  const j = info.journeys?.find((x) => x.name === role);
  if (!j) return null;
  if (!j.usable) return { why: `${roleUser(graph.roles.find((r) => r.name === role) ?? { name: role })}'s sign-in can't be used in a live frame, so this is its picture.` };
  return { ok: true, port: info.port };
}
const frameKey = (port, address) => `http://${role}.localhost:${port}${address}`;
// A journey whose saved sign-in no longer gets in (it asks for one, or is
// shown with a demo login meanwhile) would show the app's own sign-in form in
// the frame, over the page's picture or its ask, where signing in leads
// nowhere. Only a page a visitor opens too is live for it
const liveShut = (node) => !!node && borrowLacks(graph.roles.find((r) => r.name === role)) && role !== "guest" && !visitorOpens(node.path);
// Not while Edit page is on over a frame that wouldn't give its parts
function liveCan(node) {
  if (liveShut(node)) return false;
  const address = liveAddress(node), journey = address ? liveJourney() : null;
  return !!journey?.ok && !(pointing && liveFrame.failed === frameKey(journey.port, address));
}
// The frame let go of: back on the tree, where nobody sees it and the app's
// own scripts would run on, and when the host says the app stopped
// answering, where it would only ask and fail. The picture under it stays
function liveFrameUnload(after = 0) {
  const { wrap, iframe } = liveFrame;
  clearTimeout(liveFrame.timer);
  clearTimeout(liveFrame.giveUp);
  clearTimeout(liveFrame.hold);
  const go = () => {
    if (iframe) {
      // Emptied first, so what the app left running in it stops now
      try { iframe.src = "about:blank"; } catch {}
      iframe.parentElement?.remove();
    }
    wrap?.classList.remove("live-wait", "live-late", "live-on", "live-hold");
  };
  // Once the page has faded: let go of sooner, its picture would show through
  if (after) setTimeout(() => { if (!wrap?.classList.contains("leaving")) go(); }, after); else go();
  Object.assign(liveFrame, { key: null, wrap: null, iframe: null, origin: null, parts: null, shown: null, view: null, node: null, failed: null, fresh: true });
  markLive();
}
// The host's word on the app, from a snapshot (receive, live.js): its address
// now, and whether it answers. An open page follows both
function appReceive(snapshot) {
  const down = APP_DOWN.test(snapshot.notice ?? ""), at = typeof snapshot.app === "string" && snapshot.app ? snapshot.app : liveApp;
  if (down === appDown && at === liveApp) return;
  const moved = at !== liveApp;
  [appDown, liveApp] = [down, at];
  base = baseOf(graph);
  updateSearchMode(document.activeElement === search);
  if (down) { liveFrameUnload(); if (pointing) { pointing = false; noteOpen = null; } }
  // Asked again once it is back, or somewhere else
  else liveFrame.at = 0;
  if (replay && mode === "replay") {
    renderSnapshot();
    markPageVersion();
    // Its row at the foot of the page's changes says which it is, too
    if ($("historyLive").firstElementChild) { $("historyLive").replaceChildren(liveRow()); markHistory(); }
  }
  else if (moved) treeNeedsPaint = true;
}
// Opening a page again starts its frame from its own address
function liveFrameReset() { liveFrame.fresh = true; liveFrame.failed = null; }
// Edit page turned off: the next turn asks the frame again
function liveFrameRelease() { liveFrame.failed = null; liveFrame.parts = null; }

// The frame over the picture frame f, or f alone (with why the journey
// can't be shown, when that is the reason)
function withLiveFrame(f, node) {
  const address = liveAddress(node), journey = address ? liveJourney() : null;
  if (journey?.why) f.append(el("p", "frame-note", journey.why));
  // Not known yet whether it can be shown live: a moment, for the answer
  if (address && !liveFrame.info && liveFrame.asking && !appDown && !liveShut(node)) frameHold(f);
  if (!journey?.ok || !liveCan(node)) return f;
  const origin = `http://${role}.localhost:${journey.port}`;
  const key = frameKey(journey.port, address);
  liveFrame.node = node;
  // The same page at another size keeps its frame: moving an iframe reloads it
  if (!liveFrame.fresh && liveFrame.key === key && liveFrameUp() && !liveFrame.wrap.classList.contains("live-gone")) {
    sizeLiveFrame();
    return liveFrame.wrap;
  }
  clearTimeout(liveFrame.timer);
  clearTimeout(liveFrame.giveUp);
  liveFrame.fresh = false;
  const layer = el("div", "live");
  const iframe = el("iframe");
  Object.assign(iframe, { title: `${node.label}, live`, src: key });
  iframe.setAttribute("allow", "clipboard-write");
  layer.append(iframe);
  f.append(layer);
  f.classList.add("live-wait");
  Object.assign(liveFrame, { key, wrap: f, iframe, origin, parts: null, shown: null });
  frameHold(f);
  // Not heard from in 5 s: the picture again, the frame loading out of sight
  const waiting = () => liveFrame.iframe === iframe && !f.classList.contains("live-on");
  liveFrame.timer = setTimeout(() => {
    if (!waiting()) return;
    f.classList.remove("live-wait");
    f.classList.add("live-late");
  }, FRAME_WAIT_MS);
  // Never heard from: the frame goes, 5 s after its page came or at 60 s
  const gone = () => {
    if (!waiting()) return;
    clearTimeout(liveFrame.timer);
    frameHoldOver(f);
    layer.remove();
    f.classList.remove("live-wait", "live-late");
    f.classList.add("live-gone");
    markLive();
  };
  liveFrame.giveUp = setTimeout(gone, FRAME_GIVE_UP_MS);
  iframe.addEventListener("load", () => { if (!waiting()) return; clearTimeout(liveFrame.giveUp); liveFrame.giveUp = setTimeout(gone, FRAME_WAIT_MS); });
  new ResizeObserver(sizeLiveFrame).observe(layer);
  requestAnimationFrame(sizeLiveFrame);
  return f;
}
// The frame on the open page, not one leaving under the next (showFrame)
const liveFrameUp = () => !!liveFrame.wrap?.isConnected && !liveFrame.wrap.classList.contains("leaving");
// The moment given to the live app before its picture stands in for it. f.comes
// is when there is something to see, the one or the other
function frameHold(f, ms = FRAME_HOLD_MS) {
  f.classList.add("live-hold");
  f.comes ??= new Promise((done) => { f.landed = done; });
  clearTimeout(liveFrame.hold);
  liveFrame.hold = setTimeout(() => frameHoldOver(f), ms);
}
function frameHoldOver(f) {
  f?.landed?.();
  // Come in over nothing, the app has no picture under it
  if (!f?.classList.contains("live-hold") || f.classList.contains("live-on")) return;
  f.classList.remove("live-hold");
  markLive();
}
// Laid out at the room there is, never wider and never shrunk, so the app's
// own breakpoints decide what a narrow window shows: Desktop fills the frame,
// Tablet and Phone keep their width while it fits and fill the frame when not
function sizeLiveFrame() {
  const { wrap, iframe } = liveFrame;
  if (!iframe || !liveFrameUp()) return;
  const layer = iframe.parentElement, w = layer.clientWidth, h = layer.clientHeight;
  if (!w || !h) return;
  const width = Math.min(FRAME_WIDTHS[screenSize] ?? w, w);
  Object.assign(iframe.style, { width: `${width}px`, height: `${h}px`, transform: "translateX(-50%)" });
  layer.dataset.size = screenSize;
  holdLiveFrame();
}

// Edit page over the live page. The app is held still (no pointer, no
// keys) under a layer, and the parts on screen are asked of the frame
// once for each place, size and address it shows; a frame that doesn't
// answer in time gives way to the picture
function holdLiveFrame() {
  const { wrap, iframe, node } = liveFrame;
  if (!iframe || !liveFrameUp()) return;
  const layer = iframe.parentElement;
  const on = pointing && mode === "replay" && wrap.classList.contains("live-on");
  iframe.inert = on;
  iframe.style.pointerEvents = on ? "none" : "";
  layer.classList.toggle("held", on);
  if (!on) {
    liveFrame.shown = null;
    for (const x of layer.querySelectorAll(".parts, .note-card")) x.remove();
    return;
  }
  const at = `${liveFrame.key}|${$("url").textContent}|${iframe.style.width}|${iframe.style.height}`;
  const p = liveFrame.parts;
  if (p?.at === at) {
    if (!p.map) return;
    // Shown already: it is the view notes.js draws on again, not the
    // picture frame drawn under it a moment ago
    if (liveFrame.shown === p && liveFrame.view?.layer.isConnected) {
      partsView = liveFrame.view;
      drawParts(partsView);
      return;
    }
    liveFrame.shown = p;
    for (const x of layer.querySelectorAll(".parts, .note-card")) x.remove();
    showLiveParts(layer, node, p.map);
    return;
  }
  for (const x of layer.querySelectorAll(".parts, .note-card")) x.remove();
  liveFrame.shown = null;
  // A frame still easing to its size lays the app out at every width on the
  // way: its parts are read once it has come to rest, or they would sit
  // where the app was mid-way
  const easing = iframe.getAnimations?.().filter((a) => a.transitionProperty !== "opacity") ?? [];
  if (easing.length) {
    liveFrame.parts = null;
    Promise.all(easing.map((a) => a.finished.catch(() => {}))).then(() => { if (liveFrame.iframe === iframe) holdLiveFrame(); });
    return;
  }
  const ask = { at, id: ++liveFrame.asks, map: null };
  liveFrame.parts = ask;
  try { iframe.contentWindow.postMessage({ vibegarden: "garden", type: "parts", id: ask.id }, liveFrame.origin); } catch {}
  setTimeout(() => {
    if (liveFrame.parts !== ask || ask.answered || !pointing) return;
    liveFrame.failed = liveFrame.key;
    if (replay && mode === "replay") renderSnapshot();
  }, PARTS_WAIT_MS);
}
// The frame's parts, placed in the code by the host; unplaced when it can't
async function placeLiveParts(ask, raw) {
  ask.answered = true;
  let map = null;
  try {
    const r = await fetch(LIVE.parts, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ raw }) });
    if (r.ok) map = (await r.json()).elements;
  } catch {}
  ask.map = map ?? cleanElements(raw) ?? { viewport: raw?.viewport ?? [1, 1], items: [] };
  if (liveFrame.parts === ask) holdLiveFrame();
}
// The live page's view for notes.js: over the frame as it is laid out
function showLiveParts(layer, node, map) {
  const iframe = liveFrame.iframe;
  liveFrame.view = {
    node, frame: layer, layer: el("div", "parts"), shot: null, live: true, map, why: "", hover: null,
    rect: () => {
      const w = iframe.offsetWidth, h = iframe.offsetHeight;
      return w && h ? { x: (layer.clientWidth - w) / 2, y: 0, w, h } : null;
    },
    vp: () => [iframe.offsetWidth || 1, iframe.offsetHeight || 1],
  };
  mountParts(liveFrame.view);
  requestAnimationFrame(() => liveFrame.view?.layout());
}
// The Live marker in the address bar, while the frame shows
function markLive() {
  // Looking at a past day: its date stands where Live does (time.js)
  // On the way back to the tree the page's bar fades as it stood
  if (timeView || mode === "tree") return;
  // On its way it has its place already, muted, so the address beside it
  // doesn't move as it comes
  const has = (name) => liveFrameUp() && liveFrame.wrap.classList.contains(name), on = has("live-on"), coming = !on && has("live-hold");
  $("liveMark").hidden = !on && !coming;
  $("liveMark").classList.toggle("coming-on", coming);
}
addEventListener("message", (e) => {
  const { iframe, wrap, origin } = liveFrame;
  if (!iframe || e.origin !== origin || e.source !== iframe.contentWindow || e.data?.vibegarden !== "frame") return;
  if (e.data.type === "parts") {
    const ask = liveFrame.parts;
    if (ask && ask.id === e.data.id && !ask.answered) placeLiveParts(ask, e.data.raw ?? null);
    return;
  }
  if (e.data.type === "coming") { if (wrap?.classList.contains("live-hold") && !wrap.classList.contains("live-on")) frameHold(wrap, FRAME_COMING_MS); return; }
  if (typeof e.data.path === "string" && liveFrameUp()) showAddress(e.data.path);
  if (e.data.type === "started" && wrap) {
    clearTimeout(liveFrame.timer);
    clearTimeout(liveFrame.giveUp);
    wrap.classList.remove("live-wait", "live-late");
    wrap.classList.add("live-on");
    clearTimeout(liveFrame.hold);
    wrap.landed?.();
    markLive();
    if (replay && mode === "replay") markPoint(replay.steps[replay.i]);
  }
  holdLiveFrame();
});
