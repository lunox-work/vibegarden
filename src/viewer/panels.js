// ---------- Panels and modes ------------------------------------------------------------------
// Details holds the open page, beside it, or a sheet on a phone. The tree
// itself is the sitemap: every page on it is a button, and search finds them.
// Changes, the app's history, is down the left of the tree (changes.js)
const PANELS = ["detailPanel", "changesPanel"];
const narrow = () => innerWidth <= 680, medium = () => innerWidth <= 1100;
const isOpen = (id) => $(id).classList.contains("open");
function openPanel(id, on = true) {
  if (on && narrow()) for (const other of PANELS) if (other !== id) setPanel(other, false);
  setPanel(id, on);
  measureFree();
  if (mode === "tree" && !userMovedCamera) flyTo(treeView);
}
// Details starts closed beside an open page, so the page gets the room. The
// Details button over the page (or the dock's, on a phone) opens it, and it
// stays open or closed from page to page until it is toggled again
let detailsWanted = false;
function openDetails(on = true) {
  if (mode === "replay") detailsWanted = on;
  openPanel("detailPanel", on);
}
function setPanel(id, on) {
  const p = $(id);
  p.classList.toggle("open", on);
  p.inert = !on;
  for (const b of document.querySelectorAll(`[data-panel="${id}"]`)) b.setAttribute("aria-expanded", String(on));
  // Marked on the app, since a :has() rule doesn't restyle the open page in time
  if (id === "detailPanel") { $("detailsToggle").setAttribute("aria-expanded", String(on)); app.toggleAttribute("data-details", on); }
}
// The free area is where the tree may be framed, in the coordinates of the
// full-size stage: under the search, over the footer, right of Changes and
// left of Details.
function measureFree() {
  const AW = app.clientWidth, AH = app.clientHeight, find = $("find");
  free = { x0: 0, x1: AW, y0: find.offsetTop + find.offsetHeight + 6, y1: $("summary").offsetTop };
  if (narrow()) {
    const open = PANELS.map($).find((p) => p.classList.contains("open"));
    if (open) free.y1 = open.offsetTop;
  } else {
    if (mode === "tree" && isOpen("detailPanel")) free.x1 = $("detailPanel").offsetLeft;
    if (mode === "tree" && isOpen("changesPanel")) { const p = $("changesPanel"); free.x0 = p.offsetLeft + p.offsetWidth; }
  }
  stage.style.setProperty("--pb", `${AH - free.y1}px`);
  // The line over the lawn (tape.js) keeps to the room left
  app.style.setProperty("--free-x", `${(free.x0 + free.x1) / 2}px`);
  app.style.setProperty("--free-w", `${free.x1 - free.x0}px`);
}
// Fit the actual crown and roots inside the button. Measure in layout
// coordinates so the open page's own entrance transform does not skew the fit.
function placeTreeDock() {
  const back = $("back"), replayPanel = $("replay");
  const b = model.bounds, width = b.maxX - b.minX, height = b.maxY - b.minY;
  const k = Math.min((W - 12) / width, (H - 12) / height, 2.2);
  const bw = back.offsetWidth, bh = back.offsetHeight;
  const scale = Math.min((bw - 4) / (width * k), (bh - 4) / (height * k));
  const x = replayPanel.offsetLeft + back.offsetLeft + (bw - W * scale) / 2;
  const y = replayPanel.offsetTop + back.offsetTop + (bh - H * scale) / 2;
  const clipX = Math.max(0, (W - bw / scale) / 2), clipY = Math.max(0, (H - bh / scale) / 2);
  stage.style.setProperty("--tree-dock", `translate(${x}px,${y}px) scale(${scale})`);
  stage.style.setProperty("--tree-crop", `inset(${clipY}px ${clipX}px)`);
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2, k };
}
let treeMotionEnd = 0;
function setMode(next) {
  if (next === mode) return;
  clearRouteHover();
  const duration = reduceMotion ? 0 : parseFloat(getComputedStyle(stage).getPropertyValue("--tree-motion")) * 1000;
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
    setPanel("detailPanel", false);
    if (selected) select(null);
  // Details waits behind its button until asked for; on a phone the open
  // page fills the screen and Details waits in the dock
  } else setPanel("detailPanel", detailsWanted && !narrow());
  showChanges({ fly: false });
  measureFree();
  userMovedCamera = false;
  // A Bézier with x handles at 1/3 and 2/3 is smoothstep, the stage's easing.
  flyTo(dock ?? treeView, duration, (t) => smooth(0, 1, t));
  treeMotionEnd = duration ? camAnim.t0 + duration : 0;
  treeNeedsPaint = true;
  labelPass();
}
