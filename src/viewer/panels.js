// ---------- Panels and modes ------------------------------------------------------------------
// The tree itself is the sitemap: every page on it is a button, and search
// finds them. Changes, the app's history, is down the left of the tree
// (changes.js), and of an open page, filtered to that page (page-history.js):
// two panels that look like one list in one place; on a phone each is a sheet
const PANELS = ["changesPanel", "historyPanel"];
const narrow = () => innerWidth <= 680, medium = () => innerWidth <= 1100;
const isOpen = (id) => $(id).classList.contains("open");
function openPanel(id, on = true) {
  if (on && narrow()) for (const other of PANELS) if (other !== id) setPanel(other, false);
  setPanel(id, on);
  measureFree();
  if (mode === "tree" && !userMovedCamera) flyTo(treeView);
}
function setPanel(id, on) {
  const p = $(id);
  p.classList.toggle("open", on);
  p.inert = !on;
  for (const b of document.querySelectorAll(`[data-panel="${id}"]`)) b.setAttribute("aria-expanded", String(on));
}
// The free area is where the tree may be framed, in the coordinates of the
// full-size stage: under the search, over the footer, right of Changes.
function measureFree() {
  const AW = app.clientWidth, AH = app.clientHeight, find = $("find");
  if (narrow()) {
    free = { x0: 0, x1: AW, y0: find.offsetTop + find.offsetHeight + 6, y1: $("summary").offsetTop };
    const open = PANELS.map($).find((p) => p.classList.contains("open"));
    if (open) free.y1 = open.offsetTop;
    // The tip that makes room in a builder's preview (room.js) sits under the search
    const tip = $("roomTip");
    if (!tip.hidden && mode === "tree") free.y0 = Math.max(free.y0, tip.offsetTop + tip.offsetHeight + 6);
  } else {
    // The shell (viewer.css): the tree's pane, under the top bar and right
    // of the column, inside its gutter
    const css = getComputedStyle(app), bar = parseFloat(css.getPropertyValue("--bar")), gut = parseFloat(css.getPropertyValue("--gut"));
    free = { x0: changesWanted() ? $("changesPanel").offsetWidth : gut, x1: AW - gut, y0: bar + 8, y1: AH - gut - (BUILDER === "lovable" ? ROOM_FLOOR : 0) - (app.hasAttribute("data-time-slider") ? 78 : 0) };
    // and right of the tip that makes room in a builder's preview (room.js)
    const tip = $("roomTip");
    if (!tip.hidden && tip.dataset.state === "ask" && mode === "tree") free.x0 = Math.max(free.x0, tip.offsetLeft + tip.offsetWidth + 12);
  }
  stage.style.setProperty("--pb", `${AH - free.y1}px`);
  // The line over the lawn (tape.js) keeps to the room left
  app.style.setProperty("--free-x", `${(free.x0 + free.x1) / 2}px`);
  app.style.setProperty("--free-w", `${free.x1 - free.x0}px`);
  // The tree stands under that line, never behind it
  const line = $("demoBar");
  if (mode === "tree" && line.offsetHeight) free.y0 = Math.max(free.y0, line.offsetTop + line.offsetHeight + 6);
}
// Fit the actual crown and roots inside the button. Measure in layout
// coordinates so the open page's own entrance transform does not skew the fit.
function placeTreeDock() {
  const back = $("back"), replayPanel = $("replay");
  const b = model.bounds, width = b.maxX - b.minX, height = b.maxY - b.minY;
  const k = Math.min((W - 12) / width, (H - 12) / height, 2.2);
  const bw = back.offsetWidth, bh = back.offsetHeight;
  const scale = Math.min((bw - 4) / (width * k), (bh - 4) / (height * k));
  // The button's place in the panel, through whatever it sits in
  let ox = 0, oy = 0;
  for (let e = back; e && e !== replayPanel; e = e.offsetParent) { ox += e.offsetLeft; oy += e.offsetTop; }
  const x = replayPanel.offsetLeft + ox + (bw - W * scale) / 2;
  const y = replayPanel.offsetTop + oy + (bh - H * scale) / 2;
  const clipX = Math.max(0, (W - bw / scale) / 2), clipY = Math.max(0, (H - bh / scale) / 2);
  stage.style.setProperty("--tree-dock", `translate(${x}px,${y}px) scale(${scale})`);
  stage.style.setProperty("--tree-crop", `inset(${clipY}px ${clipX}px)`);
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2, k };
}
let treeMotionEnd = 0;
// The page, held out of sight on arrival, comes in out of focus (setMode)
function landArrival() {
  const r = $("replay");
  clearTimeout(landArrival.timer);
  if (!r.classList.contains("arrive-wait")) return;
  r.classList.remove("arrive-wait");
  void r.offsetWidth;
  r.classList.add("arrive");
  r.addEventListener("animationend", () => r.classList.remove("arrive"), { once: true });
}
function setMode(next) {
  if (next === mode) return;
  clearRouteHover();
  // Arriving by a link or a refresh, the page is simply there: no flight of
  // the tree into its corner, and no transition on what it moves (core.js)
  const instant = arriving && performance.now() - ARRIVED_AT < 8000;
  if (instant) {
    holdArriving(900);
    app.removeAttribute("data-landing");
    // The tree is already in its button: the lawn and the people are gone, not going
    peopleK = next === "tree" ? 1 : 0;
    // The page itself comes in out of focus, not snapping into place. With a
    // live app it waits a moment for the bar's Live mark and sizes, so they
    // come in with the page rather than after it
    if (next === "replay" && !reduceMotion) {
      const r = $("replay");
      r.classList.remove("arrive");
      if (LIVE) {
        r.classList.add("arrive-wait");
        clearTimeout(landArrival.timer);
        landArrival.timer = setTimeout(landArrival, 450);
      } else { r.classList.add("arrive"); r.addEventListener("animationend", () => r.classList.remove("arrive"), { once: true }); }
    }
  }
  const duration = reduceMotion || instant ? 0 : parseFloat(getComputedStyle(stage).getPropertyValue("--tree-motion")) * 1000;
  // The list stands where it stood, and what is in it changes: no panel
  // leaves as another comes in
  if (!narrow() && PANELS.some(isOpen)) {
    app.setAttribute("data-list-stays", "");
    clearTimeout(setMode.after);
    setMode.after = setTimeout(() => app.removeAttribute("data-list-stays"), 80);
  }
  // The page's room is measured with its changes beside it
  if (next === "replay") roomForHistory();
  const dock = next === "replay" ? placeTreeDock() : null;
  mode = next;
  app.dataset.mode = mode;
  renderTrail();
  hidePeek();
  app.toggleAttribute("data-tree-moving", duration > 0);
  if (mode === "replay") search.blur();
  updateSearchMode();
  $("replay").inert = mode !== "replay";
  stage.inert = mode === "replay" || duration > 0;
  // Back on the tree nothing stays chosen: no trail, tag or lit section
  if (mode === "tree") {
    // Written once this step is done (address.js), so a switch of journey
    // on the way to a page never shows an address without it
    noteAddress();
    if (selected) select(null);
  }
  placeHistory();
  renderTimeline();
  // and the live app's frame is let go of: its scripts would run on unseen
  if (mode === "tree") { changedLeave(); liveFrameUnload(); }
  // The list follows: filtered to the open page past a phone, the app's again on the tree
  renderChanges({ fly: false });
  measureFree();
  userMovedCamera = false;
  // A Bézier with x handles at 1/3 and 2/3 is smoothstep, the stage's easing.
  flyTo(dock ?? treeView, duration, (t) => smooth(0, 1, t));
  treeMotionEnd = duration ? camAnim.t0 + duration : 0;
  treeNeedsPaint = true;
  labelPass();
}
