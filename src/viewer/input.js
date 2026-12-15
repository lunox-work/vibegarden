// ---------- Input -----------------------------------------------------------------------------
function resize() {
  app.style.setProperty("--footer-h", `${$("summary").offsetHeight}px`);
  DPR = Math.min(devicePixelRatio || 1, 2);
  W = stage.clientWidth; H = stage.clientHeight;
  // Setting a canvas's size clears it: only when it really changed
  const cw = Math.round(W * DPR), ch = Math.round(H * DPR);
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  treeNeedsPaint = true;
  // A phone shows one sheet at a time
  if (narrow()) { const open = PANELS.filter(isOpen); for (const id of open.slice(0, -1)) setPanel(id, false); }
  measureFree();
  if (mode === "replay") {
    const dock = placeTreeDock();
    if (camAnim) camAnim.to = dock;
    else Object.assign(cam, dock);
  } else if (!userMovedCamera && !camAnim) Object.assign(cam, treeView());
  positionPoints();
}
// One pointer pans; two pinch, keeping the world point between the fingers
// under them
let drag = null, pinch = null;
const pointers = new Map();
const local = (e) => { const r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
const pair = () => { const [a, b] = [...pointers.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }; };
stage.addEventListener("pointerdown", (e) => {
  // A label or a person's plank takes its own press: captured, its click
  // would land on the canvas behind it
  if (mode === "replay" || e.target.closest(".pt, .sign")) return;
  pointers.set(e.pointerId, local(e));
  stage.setPointerCapture(e.pointerId);
  if (pointers.size === 2) {
    const { d, mid } = pair();
    // Everyone's view doesn't zoom: a click on someone is the way in
    if (!gardenView) pinch = { d0: d, k0: cam.k, anchor: toWorld(mid.x, mid.y) };
    drag = null;
  } else if (pointers.size === 1) drag = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, moved: false };
});
stage.addEventListener("pointermove", (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, local(e));
  if (pinch && pointers.size === 2) {
    const { d, mid } = pair();
    // Pinched out well past a whole tree: everyone round it, as the wheel;
    // past an open stone's saplings, back to the tree
    if ((garden || bedOpen) && !gardenView && !bedFx && (pinch.k0 * d) / pinch.d0 < treeView().k * 0.8) { pinch = null; leaveView(); return; }
    camAnim = null; userMovedCamera = true;
    cam.k = clampZoom((pinch.k0 * d) / pinch.d0);
    cam.x = pinch.anchor.x - (mid.x - W / 2) / cam.k;
    cam.y = pinch.anchor.y + (mid.y - H / 2) / cam.k;
    settleOnFit(pinch.k0);
    pointsFollow();
    return;
  }
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 3) return;
  drag.moved = true; stage.classList.add("dragging"); camAnim = null; userMovedCamera = true;
  cam.x = drag.cx - dx / cam.k; cam.y = drag.cy + dy / cam.k;
  pointsFollow();
});
const endDrag = (e) => {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
  if (!pointers.size) { drag = null; stage.classList.remove("dragging"); }
};
stage.addEventListener("pointerup", endDrag);
stage.addEventListener("pointercancel", endDrag);
// Zooming out stops where the whole tree fits (the whole garden in its
// view); zooming in, at 4
const clampZoom = (k) => { const min = treeView().k; return clamp(k, min, Math.max(4, min)); };
// On the way out the camera drifts back over the tree, so the last step
// out lands on the fitted view wherever the zoom started: it moves the
// share of the way to the fitted centre that the zoom, in log steps from
// k0, has gone towards the fit zoom
function settleOnFit(k0) {
  const fit = treeView();
  if (cam.k >= k0 || k0 <= fit.k) return;
  const f = clamp(Math.log(k0 / cam.k) / Math.log(k0 / fit.k), 0, 1);
  if (f >= 1) { Object.assign(cam, fit); userMovedCamera = false; return; }
  cam.x += (fit.x - cam.x) * f;
  cam.y += (fit.y - cam.y) * f;
}
// Zoom about a screen point, keeping the world point under it
function zoomAt(sx, sy, k) {
  const before = toWorld(sx, sy), k0 = cam.k;
  cam.k = clampZoom(k);
  const after = toWorld(sx, sy);
  cam.x += before.x - after.x; cam.y += before.y - after.y;
  settleOnFit(k0);
}
stage.addEventListener("wheel", (e) => {
  if (mode === "replay") return;
  e.preventDefault();
  // Everyone's view doesn't zoom either way: a click on someone is the way
  // in. Out past a whole tree is everyone round it; the wheel waits while
  // the camera flies there
  if (gardenView || performance.now() < gardenFlight || bedFx) return;
  if ((garden || bedOpen) && !gardenView && e.deltaY > 0 && cam.k <= treeView().k * 1.001) { leaveView(); return; }
  camAnim = null; userMovedCamera = true;
  const r = stage.getBoundingClientRect();
  zoomAt(e.clientX - r.left, e.clientY - r.top, cam.k * Math.exp(-e.deltaY * 0.0015));
  pointsFollow();
}, { passive: false });
// Out one step: from an open stone back to the tree (nursery.js), from a
// person's view to everyone round it
function leaveView() { if (bedOpen) closeBed(); else leaveTree(); }
// Back out to the whole tree, or the whole garden in its view
function fitTree() {
  userMovedCamera = false;
  flyTo(treeView);
}
stage.addEventListener("dblclick", (e) => { if (mode === "tree" && !e.target.closest(".pt") && !sectionHit(local(e).x, local(e).y)) fitTree(); });
// Pages are found by their nodes, the circles at the ends of their stems.
// Hovering a node lights its page and shows its label, as does hovering a
// shown label. A press and release that moves under 3 px opens the page, as
// its label does. Anything more was a pan, wherever it started. Buttons sit
// over the canvas and take their own clicks
const sectionUnder = (e) => {
  if (mode !== "tree" || gardenView) return null;
  const on = e.target.closest(".pt");
  if (on) return sectionsLive() ? model.info.get(on.dataset.id) ?? null : null;
  if (e.target.closest("button")) return null;
  const p = local(e);
  return sectionHit(p.x, p.y);
};
// Behind the tape of a journey that needs a sign-in, no node takes a pointer
// (tape.js). A sapling takes it anywhere on its young tree: its first page
// lights, and a click opens its stone (nursery.js). Nothing does while a
// stone opens or closes
const sectionHit = (x, y) => (gardenView || taped(role) || bedFx ? null : nodeAt(x, y, hotSec) ?? saplingHit(x, y));
// A page chosen on the tree: open, or, on a sapling on the bed, its stone
function pickPage(n) {
  const f = saplingOf(n);
  if (f && !inOpenBed(n) && f.lie.bed) openBed(f.lie.bed.group); else choose(n.page.id);
}
// On the way from a page's label to its card, the card's page stays lit
// (mend.js)
stage.addEventListener("pointermove", (e) => { if (e.pointerType !== "touch") setHotSection(drag?.moved || pinch ? null : mode === "tree" && mendPath(e.clientX, e.clientY) ? mendOn : sectionUnder(e)); });
stage.addEventListener("pointerleave", () => setHotSection(null));
// Round the one tree a pointer finds people, in everyone's view and in a
// person's, where their plank shows while the pointer is on them (garden.js)
stage.addEventListener("pointermove", (e) => {
  if (!garden || e.pointerType === "touch") return;
  if (e.target.closest(".sign")) return;
  const p = local(e);
  let t = drag?.moved || pinch ? null : personAt(p.x, p.y);
  if (!gardenView && hotSec) t = null;
  setGardenHot(t);
});
stage.addEventListener("pointerleave", () => setGardenHot(null));
// The bed's stones light under the pointer where the tree's pages take
// clicks; with a stone open, anywhere off its saplings is the way back
stage.addEventListener("pointermove", (e) => {
  if (e.pointerType === "touch") return;
  const p = local(e), free = !drag?.moved && !pinch && !hotSec && !e.target.closest("button");
  setBedHot(free && !bedOpen ? bedHit(p.x, p.y) : null);
  stage.classList.toggle("on-back", free && !!bedOpen && !bedFx && !onGrown(p.x, p.y) && bedHit(p.x, p.y) !== bedOpen.key);
});
stage.addEventListener("pointerleave", () => { setBedHot(null); stage.classList.remove("on-back"); });
let press = null;
stage.addEventListener("pointerdown", (e) => { press = pointers.size > 1 ? { cancel: true } : { x: e.clientX, y: e.clientY }; });
stage.addEventListener("pointerup", (e) => {
  const p = press;
  if (!pointers.size) press = null;
  if (mode !== "tree" || !p || p.cancel || Math.hypot(e.clientX - p.x, e.clientY - p.y) >= 3 || e.target.closest("button")) return;
  // A click opens what is lit, if a pointer that hovers has lit it
  const r = stage.getBoundingClientRect(), n = sectionHit(e.clientX - r.left, e.clientY - r.top);
  if (n) { setHotSection(null); pickPage(n); return; }
  // A stone: open it; with one open, anywhere off its saplings goes back
  const key = bedHit(e.clientX - r.left, e.clientY - r.top);
  if (key && key !== bedOpen?.key) { setBedHot(null); openBed(key); return; }
  if (bedOpen && !bedFx && !gardenView && key !== bedOpen.key && !onGrown(e.clientX - r.left, e.clientY - r.top)) { stage.classList.remove("on-back"); closeBed(); return; }
  // Round the one tree, a click on a person goes into their view, or asks
  // for their sign-in; in everyone's view, a click on the tree goes into
  // the view of the person in front
  const x = e.clientX - r.left, y = e.clientY - r.top, t = personAt(x, y);
  if (t && (gardenView || t !== frontPerson())) { choosePerson(t); return; }
  if (garden && gardenView && onTree(x, y)) { const f = frontPerson(); if (f) choosePerson(f); }
});
stage.addEventListener("pointercancel", () => { press = null; });
// The docked tree beside an open page goes back to it, as the trail does
$("back").onclick = toTree;

const togglePanel = (id, on) => (id === "detailPanel" ? openDetails(on) : id === "changesPanel" ? openChanges(on) : openPanel(id, on));
for (const b of document.querySelectorAll("[data-panel]")) b.onclick = () => togglePanel(b.dataset.panel, !isOpen(b.dataset.panel));
for (const b of document.querySelectorAll("[data-close]")) b.onclick = () => togglePanel(b.dataset.close, false);
$("detailsToggle").onclick = () => openDetails(!isOpen("detailPanel"));
// "/" finds, f fits the tree; Esc closes a sheet or drawer first, then
// leaves the open page
addEventListener("keydown", (e) => {
  const t = document.activeElement;
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(t?.tagName);
  if (e.metaKey || e.ctrlKey || e.altKey || typing) return;
  if (e.key === "/") { e.preventDefault(); openSearch(); }
  else if (e.key === "Escape") {
    const sheet = narrow() ? PANELS.find(isOpen) : null;
    if (sheet) openPanel(sheet, false);
    else if (mode === "replay") { noteAddress(true); setMode("tree"); }
    // From an open stone back to the tree; from a person's view out to
    // everyone round it
    else if (bedOpen) closeBed();
    else if (garden && !gardenView) leaveTree();
  } else if (mode === "tree" && e.key === "f") { if (bedOpen) closeBed(); else if (garden) leaveTree(); else fitTree(); }
});
