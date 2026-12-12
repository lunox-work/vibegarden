// ---------- The live frame -----------------------------------------------------------------------
// In a live garden whose app answers, an open page shows the running app in
// a frame, signed in as the open journey (src/host/frame.mjs gives each its
// own host name), laid out at the picked screen size. The page's picture
// stays underneath until the app's page says it started, and stays alone
// when it never does. A view, not evidence: the frame never changes a
// status, a count or Details. Point mode keeps to the picture and its parts.
// Spec: docs/specs/2026-12-12-live-frame-design.md
const FRAME_WIDTHS = { desktop: 1280, tablet: 768, phone: 390 };
const FRAME_WAIT_MS = 5000;
const FRAME_ASK_MS = 10000;
const SAVES_LINE = "This is your app, live: what you do here saves.";
const liveFrame = { info: null, asking: null, at: 0, key: null, wrap: null, iframe: null, origin: null, timer: null, fresh: false };

// What the host says: the frame proxy's port (null while the app has no
// address) and each journey it can show. Asked again now and then, and
// whenever it said no; an answer that changes redraws the open page
function askFrame() {
  if (!LIVE?.frame) return null;
  const recent = liveFrame.info?.port && performance.now() - liveFrame.at < FRAME_ASK_MS;
  if (!recent && !liveFrame.asking) {
    liveFrame.asking = fetch(LIVE.frame, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((info) => {
      const before = JSON.stringify(liveFrame.info);
      Object.assign(liveFrame, { info, asking: null, at: performance.now() });
      if (JSON.stringify(info) !== before && replay && mode === "replay") renderSnapshot();
    });
  }
  return liveFrame.info;
}
// Where the page is: its own path, or for a pattern page the address its
// picture used; none for a pattern page never opened
function liveAddress(node) {
  if (node?.type !== "page") return null;
  if (!/[:*[]/.test(node.path)) return node.path;
  const url = node.evidence?.find((e) => e.kind === "browser" && e.url)?.url;
  try { const u = new URL(url, location.href); return u.pathname + u.search; } catch { return null; }
}
// Whether the open journey can be shown live: { ok } or { why }
function liveJourney() {
  const info = askFrame();
  if (!info?.port) return null;
  const j = info.journeys?.find((x) => x.name === role);
  if (!j) return null;
  if (!j.usable) return { why: `${roleUser(graph.roles.find((r) => r.name === role) ?? { name: role })}'s sign-in can't be used in a live frame, so this is its picture.` };
  return { ok: true, port: info.port };
}
function liveCan(node) { return !pointing && !!liveAddress(node) && !!liveJourney()?.ok; }
// Opening a page again starts its frame from its own address
function liveFrameReset() { liveFrame.fresh = true; }

// The frame over the picture frame f, or f alone (with why the journey
// can't be shown, when that is the reason)
function withLiveFrame(f, node) {
  const address = liveAddress(node), journey = address && !pointing ? liveJourney() : null;
  if (journey?.why) f.append(el("p", "frame-note", journey.why));
  if (!journey?.ok) return f;
  const origin = `http://${role}.localhost:${journey.port}`;
  const key = `${origin}${address}`;
  // The same page at another size keeps its frame: moving an iframe reloads it
  if (!liveFrame.fresh && liveFrame.key === key && liveFrame.wrap?.isConnected && !liveFrame.wrap.classList.contains("live-gone")) {
    sizeLiveFrame();
    return liveFrame.wrap;
  }
  clearTimeout(liveFrame.timer);
  liveFrame.fresh = false;
  const layer = el("div", "live");
  const iframe = el("iframe");
  Object.assign(iframe, { title: `${node.label}, live`, src: key });
  iframe.setAttribute("allow", "clipboard-write");
  layer.append(iframe, el("p", "live-note", SAVES_LINE));
  f.append(layer);
  f.classList.add("live-wait");
  Object.assign(liveFrame, { key, wrap: f, iframe, origin });
  // Never heard from: the picture stays, and the frame goes
  liveFrame.timer = setTimeout(() => {
    if (liveFrame.iframe !== iframe || f.classList.contains("live-on")) return;
    layer.remove();
    f.classList.remove("live-wait");
    f.classList.add("live-gone");
    markLive();
  }, FRAME_WAIT_MS);
  new ResizeObserver(sizeLiveFrame).observe(layer);
  requestAnimationFrame(sizeLiveFrame);
  return f;
}
// Laid out at the size's width, shrunk to fit, as tall as the screen
function sizeLiveFrame() {
  const { wrap, iframe } = liveFrame;
  if (!wrap?.isConnected || !iframe) return;
  const layer = iframe.parentElement, w = layer.clientWidth, h = layer.clientHeight;
  if (!w || !h) return;
  // Desktop fills a screen wider than its own width
  const width = screenSize === "desktop" ? Math.max(FRAME_WIDTHS.desktop, w) : FRAME_WIDTHS[screenSize], scale = Math.min(1, w / width);
  Object.assign(iframe.style, { width: `${width}px`, height: `${h / scale}px`, transform: `translateX(-50%) scale(${scale})` });
  layer.dataset.size = screenSize;
}
// The Live marker in the address bar, while the frame shows
function markLive() {
  const on = !!liveFrame.wrap?.isConnected && liveFrame.wrap.classList.contains("live-on");
  $("liveMark").hidden = !on;
}
addEventListener("message", (e) => {
  const { iframe, wrap, origin } = liveFrame;
  if (!iframe || e.origin !== origin || e.source !== iframe.contentWindow || e.data?.vibegarden !== "frame") return;
  if (e.data.type === "started" && wrap) {
    clearTimeout(liveFrame.timer);
    wrap.classList.remove("live-wait");
    wrap.classList.add("live-on");
    markLive();
  }
  if (typeof e.data.path === "string" && wrap?.isConnected) $("url").textContent = urlOf(e.data.path) || e.data.path;
});
