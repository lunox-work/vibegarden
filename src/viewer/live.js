// ---------- Live: a garden that grows while you watch ---------------------------------------------
// In a live page (/vibegarden in the app's dev server) snapshots arrive on
// an event stream, each the whole graph. applyGraph moves the tree on screen
// into the new one (reshape.js): a new page grows out of its parent. What is
// selected stays when it is still there. The camera keeps the whole tree in
// view until the user pans or zooms, moving only when it must (restView in
// camera.js), and then stays where they put it. A saved file has no stream
// and never changes
const graphKey = (g) => JSON.stringify({ ...g, generatedAt: null });
let liveKey = graphKey(graph);

function applyGraph(next) {
  const from = reshapeFx?.last ?? model, camFrom = { ...cam };
  const moved = userMovedCamera;
  // A tree still growing in keeps growing, with the new pages in it
  const growing = !reshapeFx && performance.now() - growStart < GROW_MS, grew = growStart;
  const rolesBefore = JSON.stringify(graph.roles);
  liveKey = graphKey(linkViews(next));
  // A live page starts on a graph with no pages (graph.shell): the first tree
  // takes its place, on the journey to open on (arriveOnTree in address.js,
  // from retryHashOpen below), and Changes takes its place beside it
  const firstTree = !!graph.shell && !next.shell;
  // A live graph says nothing of the changes (they come on their own, ready.js);
  // one that carries them, a saved garden's, has the whole list
  if (next !== graph) changesFromGraph(next);
  graph = shownJourneys(linkViews(next));
  // The tab names the app as its code does now (index.html)
  document.title = `${graph.title ?? graph.name} · Vibegarden`;
  deriveHeadline();
  renderChanges({ place: firstTree });
  promptCtx = promptContext(graph);
  base = baseOf(graph);
  updateSearchMode(document.activeElement === search);
  // The journey on screen gone: start over on another, as a switch would
  if (!graph.roles.some((r) => r.name === role)) setRole(openingJourney());
  else refreshRole({ from, camFrom, moved, growing, grew, rolesChanged: JSON.stringify(graph.roles) !== rolesBefore });
  renderHeadline();
  if (trafficOn) renderTraffic();
  historyMoved();
  retryHashOpen();
  // A journey that needs a sign-in, and this browser may hold it (borrow.js)
  borrowWatch();
}

// The same journey, newer: the tree moves into its new shape while
// everything around it stays as it is. Labels keep their buttons, the
// Sitemap its rows, an open page its frame, and the camera its
// place when the user put it there. Only what changed is redrawn
// A journey's page (pages.mjs) reads its page's own fields through it
const pageKey = (n) => (n ? JSON.stringify([n.id, n.path, n.label, n.lastChange ?? null, n.behind ?? null, n]) : "");
function refreshRole(how) {
  const running = reshapeFx;
  try { refreshTree(how, running); }
  finally {
    // New labels come in once the tree lands (syncPoints), with any that a
    // move cut short was still holding back
    if (running?.then && !reshapeFx) requestAnimationFrame(running.then);
    showFresh();
  }
}
function refreshTree({ from, camFrom, moved, growing, grew, rolesChanged }, running) {
  const old = model, openKey = pageKey(replay?.target), camWas = camAnim;
  // The people are laid out again round the new tree, keeping their places
  model = buildModel(role);
  // A stone open whose saplings are planted on the tree meanwhile, or gone:
  // the whole tree again, at once (nursery.js)
  const wasOpen = bedOpenOn(old), cell = wasOpen ? bedOpen.grid?.L : 0, lost = wasOpen && !bedKeep(model);
  if (plotTurn && !lost) plotTurn.L1 = bedOpen.grid.L;
  if (wasOpen && !lost) bedPose(model, performance.now());
  layoutGarden();
  reshapeFx = null;
  buildSections();
  if (rolesChanged || lost) renderTrail();
  // Nothing drawn before: this tree grows from the ground
  const first = !old || old.empty;
  renderStones();
  if (first) buildPoints(); else syncPoints(old);
  // Hover and focus move to the same pages in the new tree; the trail and
  // a flash belonged to the old one
  const again = (n) => (n ? model.info.get(n.page.id) ?? null : null);
  hotSec = again(hotSec); focusSec = again(focusSec); secFlash = null; selFx = null;
  if (selected && !model.byId.has(selected)) selected = null;
  if (mode === "replay") {
    const page = replay && (replay.target.removed || replay.target.whole ? replay.target : model.byId.get(replay.target.id));
    if (!page) { replay = null; setMode("tree"); }
    else {
      replay = { ...replay, target: page, steps: [{ node: page, page }], i: 0 };
      // Its own picture or words changed: drawn again, in the same frame
      if (pageKey(page) !== openKey) renderSnapshot();
      else markReplayStep();
    }
  }
  if (selected) select(selected);
  applySearch();
  if (mode === "replay") {
    // The tree rests inside the home button: it refits there at once
    camAnim = null;
    Object.assign(cam, placeTreeDock());
    positionPoints();
    treeNeedsPaint = true;
    return;
  }
  const flying = !!camAnim && performance.now() < treeMotionEnd;
  if (first) { growStart = freshStart(); camAnim = null; Object.assign(cam, treeView()); positionPoints(); return; }
  // A stone opening or closing, or open: the camera carries on, and the
  // tree takes its new shape where it lands
  if (wasOpen && !lost && !bedFx && dressOf(old) !== dressOf(model)) startPlotTurn(old, cell);
  if (bedFx || (wasOpen && !lost)) { renderStones(); positionPoints({ decide: false }); treeNeedsPaint = true; return; }
  // Still growing: the camera glides on to fit the bigger tree, if it no
  // longer fits where the camera is going
  if (growing) {
    growStart = grew;
    if (!moved && !flying) {
      const at = camAnim ? camGoal(camAnim) : cam, goal = restView(at);
      if (goal.k !== at.k || goal.x !== at.x || goal.y !== at.y) flyTo(goal, 600);
    }
    positionPoints({ decide: !camAnim });
    return;
  }
  // The same shape (a picture or a status changed): nothing moves, and a
  // move already under way carries on to the same place
  if (sameShape(old, model)) {
    if (running) { reshapeFx = running; running[running.back ? "from" : "to"] = model; }
    positionPoints();
    treeNeedsPaint = true;
    return;
  }
  // A new shape: the tree and the camera move into it together, from
  // where they are on screen now
  if (moved) { camAnim = null; Object.assign(cam, camFrom); }
  else if (!flying) { const at = camWas ? camGoal(camWas) : camFrom; camAnim = null; Object.assign(cam, restView(at)); }
  startReshape(from, camFrom, { running, camWas: moved ? null : camWas });
  // Labels are laid out for where the move lands (draw-tree.js)
  positionPoints({ decide: !camAnim });
}
// Two trees with every page in the same place at the same girth, on the same
// kind of tree
function sameShape(a, b) {
  if (!a || !b || a.empty || b.empty || a.info.size !== b.info.size || a.plum !== b.plum) return false;
  for (const [id, n] of b.info) {
    const m = a.info.get(id);
    if (!m || Math.abs(m.pos.x - n.pos.x) > 0.01 || Math.abs(m.pos.y - n.pos.y) > 0.01 || Math.abs(m.weight - n.weight) > 1e-6) return false;
  }
  return true;
}

// The picture pass under way, from a snapshot: drawn on the tree, where the
// pages being pictured, every journey's and every branch's at once, show
// their leaves in outline; the footer says how far the pass has got. role:
// the journey being pictured, where the host says which
function setTaking(p) {
  if (!p || typeof p !== "object") liveTaking = null;
  else {
    const ids = Array.isArray(p.pages) ? p.pages : [p.page];
    liveTaking = { role: typeof p.role === "string" ? p.role : null, pages: [...new Set(ids.filter((id) => typeof id === "string"))], done: Number(p.done) || 0, total: Number(p.total) || 0 };
  }
  treeNeedsPaint = true;
}

// One snapshot: the stage line always; the tree only when the graph changed
function receive(snapshot) {
  if (LIVE?.dev && snapshot.dev && snapshot.dev !== LIVE.dev) { devReload(); return; }
  // A restarted dev server has new tokens: Sign in, this browser's sign-in
  // and the agent keep working on this page without a reload
  for (const [name, token] of Object.entries(snapshot.tokens ?? {})) if (LIVE?.[name] && typeof token === "string") LIVE[name].token = token;
  devReceive(snapshot);
  // Looking at a past date: the live graph waits to be drawn on the way back (time.js)
  if (timeView && snapshot.graph) { heldGraph = snapshot.graph; snapshot = { ...snapshot, graph: undefined }; }
  // The app's changes, before a graph of the same message is drawn beside them
  if (snapshot.changes) changesReceive(snapshot.changes, !!(snapshot.graph ?? graph)?.shell);
  const stageChanged = (snapshot.stage ?? null) !== liveStage || (snapshot.notice ?? null) !== liveNotice;
  liveStage = snapshot.stage ?? null;
  liveNotice = snapshot.notice ?? null;
  // Whether the app answers, and where (frame.js)
  appReceive(snapshot);
  // Stage-only messages say nothing of the picture pass: it stays as it was
  const passing = !!liveTaking;
  if (Object.hasOwn(snapshot, "picturing")) setTaking(snapshot.picturing);
  // After a reset in the Dev panel (dev.js) the new run's first graph is
  // drawn fresh, growing from the ground
  if (snapshot.graph && devWantsGraph()) devFreshGraph(snapshot.graph);
  // An older graph is read one node per page first, as the one on screen was
  else if (snapshot.graph && graphKey(linkViews(snapshot.graph)) !== liveKey) applyGraph(snapshot.graph);
  // The pass is over: the pages no link leads to grow as saplings, held
  // back while it ran (saplingNow in model.js)
  // (not after a reset: the graph here is the one that went)
  else if (passing && !liveTaking && !devWantsGraph() && !timeView) applyGraph(graph);
  // (and the tape, which stays quiet only while the garden is at work)
  else if (stageChanged) { renderHeadline(); if (graph) renderTapes(); }
  if (Object.hasOwn(snapshot, "traffic") && JSON.stringify(snapshot.traffic) !== JSON.stringify(trafficData)) setTraffic(snapshot.traffic);
  // The sessions that can be sent to, and what was sent (send.js)
  if (snapshot.send) sendReceive(snapshot.send);
  // What the garden may use of the person's own (allow.js)
  if (snapshot.allow) allowReceive(snapshot.allow);
  // A sign-in from a page on the ground (mend.js)
  if (Object.hasOwn(snapshot, "mend")) { mendReceive(snapshot.mend); changedSay(); }
  // Changed pages opened again after a sign-in (visual.js)
  if (Object.hasOwn(snapshot, "visual")) changedReceive(snapshot.visual);
  // Which changes can be opened now (ready.js)
  if (Object.hasOwn(snapshot, "comparisons")) comparedReceive(snapshot.comparisons);
}

// The stream reconnects by itself after a dropped connection. When the
// server refuses it (a dev server restarting), we try again, waiting longer
// each time up to half a minute; the tree on screen stays meanwhile.
// The host says something every few seconds (a beat, src/host/core.mjs). A
// stream with nothing on it for LIVE.waits.silent has gone quiet with no
// error to hear: the footer says so, and the stream is closed and opened
// again, after 1, 2, then 5 seconds. The line goes with the next message
const LOST_WORDS = "Lost touch with the garden. Trying again…";
const LOST_GAPS = [1000, 2000, 5000];
const LOST_REFUSALS = 2;
let liveLost = false;
function connectLive() {
  if (!LIVE?.events || typeof EventSource !== "function") return;
  const silentMs = LIVE.waits?.silent ?? 15000;
  let wait = 1000, stream = null, again = 0, silent = 0, quiet = 0, refused = 0;
  const listen = () => { clearTimeout(silent); silent = setTimeout(lost, silentMs); };
  const sayLost = () => { if (!liveLost) { liveLost = true; liveNotice = LOST_WORDS; renderHeadline(); } };
  function lost() {
    sayLost();
    // One refused is on its way to being opened again already
    if (again) return;
    stream?.close();
    again = setTimeout(open, LOST_GAPS[Math.min(quiet++, LOST_GAPS.length - 1)]);
  }
  function heard() {
    quiet = 0;
    refused = 0;
    listen();
    if (!liveLost) return;
    liveLost = false;
    // The host's own notice, if it has one, comes with the message
    liveNotice = null;
    renderHeadline();
  }
  function open() {
    again = 0;
    const mine = stream = new EventSource(LIVE.events);
    listen();
    mine.onopen = () => { wait = 1000; };
    mine.onmessage = (e) => {
      if (mine !== stream) return;
      heard();
      try { receive(JSON.parse(e.data)); } catch (error) { console.warn(error); }
    };
    mine.onerror = () => {
      if (mine !== stream) return;
      // Refused twice running with nothing heard between: the garden is
      // gone, and saying so doesn't wait out the silence. The browser, or
      // the lines below, go on trying
      if (++refused >= LOST_REFUSALS) sayLost();
      if (mine.readyState !== EventSource.CLOSED || again) return;
      again = setTimeout(open, wait);
      wait = Math.min(wait * 2, 30000);
    };
  }
  open();
}

// Working on Vibegarden itself (VIBEGARDEN_DEV=1, src/host/dev.mjs): a page
// drawn from older viewer code keeps its place in this tab and reloads; the
// reloaded page goes back there. A page without LIVE.dev never does either
const DEV_PLACE = "vibegarden:dev-place";
let devReloading = false;
function devReload() {
  if (devReloading) return;
  devReloading = true;
  const place = { role, selected, replaying: mode === "replay", cam: userMovedCamera ? { x: cam.x, y: cam.y, k: cam.k } : null };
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
  else if (has(place.selected)) select(place.selected);
  if (place.cam) { userMovedCamera = true; camAnim = null; Object.assign(cam, place.cam); positionPoints(); }
}

// A question to the host with a deadline, answered in JSON. What it throws
// says what happened in words for the person; `status` where the host answered
// and refused
const LATE_WORDS = "That took too long. Try again.";
async function askJson(url, options = {}, ms = 20000) {
  try {
    const response = await fetch(url, { ...options, signal: AbortSignal.timeout(ms) });
    if (!response.ok) throw Object.assign(new Error("The garden couldn’t answer that. Try again."), { status: response.status });
    return await response.json();
  } catch (error) {
    if (error?.status) throw error;
    throw new Error(error?.name === "TimeoutError" || error?.name === "AbortError" ? LATE_WORDS : "The garden didn’t answer. Try again.");
  }
}

// A question to the host whose answer may come in parts (src/host/parts.mjs):
// onPart for each, then the whole, { ok, body }. A host that answers at once
// has none. idleMs: how long it may say nothing, neither a part nor its end,
// before the question is let go of; what it throws then has `late`
async function askInParts(url, headers, onPart, signal = null, idleMs = 0) {
  const asking = new AbortController();
  const leave = () => asking.abort();
  if (signal?.aborted) leave(); else signal?.addEventListener("abort", leave, { once: true });
  let late = false, idle = 0;
  const heard = () => { clearTimeout(idle); if (idleMs > 0) idle = setTimeout(() => { late = true; leave(); }, idleMs); };
  heard();
  try {
    const response = await fetch(url, { method: "POST", signal: asking.signal, headers: { ...headers, Accept: "application/x-ndjson, application/json" } });
    if (!/x-ndjson/.test(response.headers.get("content-type") ?? "") || !response.body) return { ok: response.ok, body: await response.json() };
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let pieces = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) throw new Error("The answer stopped before its end.");
      // A page's HTML is one long line in many pieces: joined once it is whole
      const lines = value.split("\n");
      pieces.push(lines[0]);
      for (const next of lines.slice(1)) {
        const said = JSON.parse(pieces.join(""));
        pieces = [next];
        if (!Object.hasOwn(said, "part")) return { ok: said.status === 200, body: said.body };
        heard();
        onPart(said.part);
      }
    }
  } catch (error) {
    if (late) throw Object.assign(new Error(LATE_WORDS), { late: true });
    throw error;
  } finally {
    clearTimeout(idle);
    signal?.removeEventListener("abort", leave);
  }
}
