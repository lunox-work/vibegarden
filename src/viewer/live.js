// ---------- Live: a garden that grows while you watch ---------------------------------------------
// In a live page (/vibegarden in the app's dev server) snapshots arrive on
// an event stream, each the whole graph. applyGraph moves the tree on screen
// into the new one the way a filter change does (reshape.js): a new page
// grows out of its parent, a new leaf unfolds on its branch. What is
// selected stays when it is still there. The camera keeps fitting the tree
// until the user pans or zooms, and then stays where they put it. A saved
// file has no stream and never changes
const graphKey = (g) => JSON.stringify({ ...g, generatedAt: null });
let liveKey = graphKey(graph);

function applyGraph(next) {
  const from = reshapeFx?.last ?? model, keepFrom = reshapeFx?.last ? reshapeFx.keep : keepOf(filter), camFrom = { ...cam };
  const moved = userMovedCamera, was = selected, replaying = mode === "replay", wasFocused = focused, back = backToSection;
  // A tree still growing in keeps growing, with the new pages in it
  const growing = !reshapeFx && performance.now() - growStart < GROW_MS, grew = growStart;
  graph = next;
  liveKey = graphKey(next);
  deriveHeadline();
  promptCtx = promptContext(graph);
  base = baseOf(graph);
  if (!graph.roles.some((r) => r.name === role)) role = openingJourney();
  setRole(role);
  if (was && model.byId?.has(was)) { if (replaying) { go(was); backToSection = back; } else if (wasFocused) focusSection(wasFocused, { fly: false }); else select(was); }
  if (moved) { userMovedCamera = true; camAnim = null; Object.assign(cam, camFrom); }
  if (growing) growStart = grew;
  else startReshape(from, keepFrom, keepOf(filter), camFrom);
  positionPoints();
  renderHeadline();
  if (trafficOn) renderTraffic();
  retryLinkedChange();
  retryHashOpen();
}

// One snapshot: the stage line always; the tree only when the graph changed
function receive(snapshot) {
  if (LIVE?.dev && snapshot.dev && snapshot.dev !== LIVE.dev) { devReload(); return; }
  devReceive(snapshot);
  const stageChanged = (snapshot.stage ?? null) !== liveStage || (snapshot.notice ?? null) !== liveNotice;
  liveStage = snapshot.stage ?? null;
  liveNotice = snapshot.notice ?? null;
  // After a reset in the Dev panel (dev.js) the new run's first graph is
  // drawn fresh, growing from the ground
  if (snapshot.graph && devWantsGraph()) devFreshGraph(snapshot.graph);
  else if (snapshot.graph && graphKey(snapshot.graph) !== liveKey) applyGraph(snapshot.graph);
  else if (stageChanged) renderHeadline();
  if (Object.hasOwn(snapshot, "traffic") && JSON.stringify(snapshot.traffic) !== JSON.stringify(trafficData)) setTraffic(snapshot.traffic);
}

// The stream reconnects by itself after a dropped connection. When the
// server refuses it (a dev server restarting), we try again, waiting longer
// each time up to half a minute; the tree on screen stays meanwhile
function connectLive() {
  if (!LIVE?.events || typeof EventSource !== "function") return;
  let wait = 1000;
  (function open() {
    const stream = new EventSource(LIVE.events);
    stream.onopen = () => { wait = 1000; };
    stream.onmessage = (e) => { if (LIVE.devTools) devSeen(e.data); try { receive(JSON.parse(e.data)); } catch {} };
    stream.onerror = () => {
      if (stream.readyState !== EventSource.CLOSED) return;
      setTimeout(open, wait);
      wait = Math.min(wait * 2, 30000);
    };
  })();
}

// Working on Vibegarden itself (VIBEGARDEN_DEV=1, src/host/dev.mjs): a page
// drawn from older viewer code keeps its place in this tab and reloads; the
// reloaded page goes back there. A page without LIVE.dev never does either
const DEV_PLACE = "vibegarden:dev-place";
let devReloading = false;
function devReload() {
  if (devReloading) return;
  devReloading = true;
  const place = { role, selected, focused, replaying: mode === "replay", details: isOpen("detailPanel"), cam: userMovedCamera ? { x: cam.x, y: cam.y, k: cam.k } : null };
  try { sessionStorage.setItem(DEV_PLACE, JSON.stringify(place)); } catch {}
  location.reload();
}
function devRestore() {
  if (!LIVE?.dev) return;
  let place = null;
  try { place = JSON.parse(sessionStorage.getItem(DEV_PLACE) ?? "null"); sessionStorage.removeItem(DEV_PLACE); } catch {}
  if (!place) return;
  if (place.role && place.role !== role && graph.roles.some((r) => r.name === place.role)) setRole(place.role);
  const has = (id) => id && model?.byId?.has(id);
  if (place.replaying && has(place.selected)) go(place.selected);
  else if (has(place.focused)) focusSection(place.focused, { fly: false });
  else if (has(place.selected)) select(place.selected);
  if (!place.replaying && !place.focused && place.details) setPanel("detailPanel", true);
  if (place.cam) { userMovedCamera = true; camAnim = null; Object.assign(cam, place.cam); positionPoints(); }
}
