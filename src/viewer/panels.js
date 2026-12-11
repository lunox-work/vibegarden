// ---------- Panels and modes ------------------------------------------------------------------
// The Sitemap is the directory: always there on a wide screen's tree, a
// drawer below that and in every replay, so the replay takes the width.
// Details holds the current replay step. On a phone both are sheets
const PANELS = ["pagesPanel", "detailPanel"];
const narrow = () => innerWidth <= 680, medium = () => innerWidth <= 1100;
const isOpen = (id) => $(id).classList.contains("open");
function openPanel(id, on = true) {
  if (on && narrow()) for (const other of PANELS) if (other !== id) setPanel(other, false);
  setPanel(id, on);
  // Closing Details, or a sheet pushing it shut, leaves the zoomed-in section
  if (focused && !isOpen("detailPanel")) unfocus({ fly: false });
  measureFree();
  if (mode === "tree" && !userMovedCamera) flyTo(treeView);
  if (on && id === "pagesPanel") syncOutline();
}
// Details starts closed in a replay, so the page gets the room. The Details
// button over the replay (or the dock's, on a phone) opens it, and it stays
// open or closed as the replay moves between pages and tests until it is
// toggled again. Beside a zoomed-in section it always opens, since it lists
// that section's tests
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
  // Marked on the app, since a :has() rule doesn't restyle the replay in time
  if (id === "detailPanel") { $("detailsToggle").setAttribute("aria-expanded", String(on)); app.toggleAttribute("data-details", on); }
}
// The free area is where the tree may be framed, in the coordinates of the
// full-size stage: right of the directory, clear of the floating Pages
// button when the directory is a drawer.
function measureFree() {
  const AW = app.clientWidth, AH = app.clientHeight, find = $("find");
  free = { x0: 0, x1: AW, y0: find.offsetTop + find.offsetHeight + 6, y1: $("summary").offsetTop };
  if (narrow()) {
    const open = PANELS.map($).find((p) => p.classList.contains("open"));
    if (open) free.y1 = open.offsetTop;
  } else {
    if (isOpen("pagesPanel")) { const p = $("pagesPanel"); free.x0 = p.offsetLeft + p.offsetWidth; }
    // On the tree, Details is open only beside a zoomed-in section
    if (mode === "tree" && isOpen("detailPanel")) free.x1 = $("detailPanel").offsetLeft;
  }
  stage.style.setProperty("--pb", `${AH - free.y1}px`);
}
// Fit the actual crown and roots inside the button, or, for a replay
// opened from a zoomed-in section, that section of the open page and its
// leaves. Measure in layout coordinates so the replay's own entrance
// transform does not skew the fit.
function placeTreeDock() {
  const back = $("back"), replayPanel = $("replay");
  const sec = backToSection && selectedPage() ? model.info.get(selectedPage().id) : null;
  const s = sec?.wood ? sectionBounds(sec) : null;
  const b = s ? { minX: s.x0, maxX: s.x1, minY: s.y0, maxY: s.y1 } : model.bounds, width = b.maxX - b.minX, height = b.maxY - b.minY;
  const k = Math.min((W - 12) / width, (H - 12) / height, s ? FOCUS_MAX_K : 2.2);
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
  const duration = reduceMotion ? 0 : parseFloat(getComputedStyle(stage).getPropertyValue("--tree-motion")) * 1000;
  const dock = next === "replay" ? placeTreeDock() : null;
  mode = next;
  app.dataset.mode = mode;
  hidePeek();
  app.toggleAttribute("data-tree-moving", duration > 0);
  if (mode === "replay") search.blur();
  updateSearchMode();
  $("replay").inert = mode !== "replay";
  stage.inert = mode === "replay" || duration > 0;
  // Back on the tree nothing stays chosen: no trail, tag or lit section.
  // A replay opened from a zoomed-in section goes back to the section of
  // the page it is on, with Details beside it
  if (mode === "tree") {
    closeClip(); setPlaying(false); clearTube();
    const page = backToSection ? selectedPage() : null;
    backToSection = false;
    if (page) { setFocus(page.id); behaviorOpen = null; replay = buildReplay(page.id); renderSteps(); select(page.id); renderDetail(); setPanel("detailPanel", true); }
    else { setPanel("detailPanel", false); if (selected) select(null); }
    if (!medium()) setPanel("pagesPanel", true);
  // Details waits behind its button until asked for; on a phone the replay
  // fills the screen and Details waits in the dock, even when it was open
  // beside a zoomed-in section
  } else setPanel("detailPanel", detailsWanted && !narrow());
  measureFree();
  userMovedCamera = false;
  // A Bézier with x handles at 1/3 and 2/3 is smoothstep, the stage's easing.
  flyTo(dock ?? treeView, duration, (t) => smooth(0, 1, t));
  treeMotionEnd = duration ? camAnim.t0 + duration : 0;
  treeNeedsPaint = true;
  labelPass();
}
