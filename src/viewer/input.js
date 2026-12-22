// ---------- Input -----------------------------------------------------------------------------
function resize() {
  // On a wide screen the summary sits in the top bar (the shell, viewer.css)
  app.style.setProperty("--footer-h", `${narrow() ? $("summary").offsetHeight : 0}px`);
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
  // A label, person's plank or app tag takes its own press: captured, its click
  // would land on the canvas behind it
  if (mode === "replay" || e.target.closest(".pt, .sign, .app-tag")) return;
  pointers.set(e.pointerId, local(e));
  stage.setPointerCapture(e.pointerId);
  if (pointers.size === 2) {
    const { d, mid } = pair();
    pinch = { d0: d, k0: cam.k, anchor: toWorld(mid.x, mid.y) };
    drag = null;
  } else if (pointers.size === 1) drag = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, moved: false };
});
stage.addEventListener("pointermove", (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, local(e));
  if (pinch && pointers.size === 2) {
    const { d, mid } = pair();
    // Pinching past an open stone returns to the tree.
    if (bedOpen && !bedFx && (pinch.k0 * d) / pinch.d0 < treeView().k * 0.8) { pinch = null; closeBed(); return; }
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
  if (press) press.cancel = true;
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
// Zooming out stops where the whole tree fits. Zooming in stops at 4.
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
  if (bedFx) return;
  setRouteHover(null);
  // A sideways scroll on a trackpad pans, as a drag does, and its little
  // up and down along the way never zooms; a pinch (ctrl) or an up and
  // down scroll zooms
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? H : 1;
  if (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
    camAnim = null; userMovedCamera = true;
    cam.x += (e.deltaX * unit) / cam.k;
    pointsFollow();
    return;
  }
  // With a history, a scroll goes through its days (time.js) and a pinch or a ⌘ or Ctrl scroll
  // zooms; an open bed is left first
  if (!e.ctrlKey && !e.metaKey && !(bedOpen && e.deltaY > 0) && timeScroll(e.deltaY * unit)) return;
  if (e.deltaY > 0 && cam.k <= treeView().k * 1.001) { if (bedOpen) closeBed(); return; }
  camAnim = null; userMovedCamera = true;
  const r = stage.getBoundingClientRect();
  zoomAt(e.clientX - r.left, e.clientY - r.top, cam.k * Math.exp(-e.deltaY * 0.0015));
  pointsFollow();
}, { passive: false });
// Fit the current tree or open stone.
function fitTree() {
  userMovedCamera = false;
  flyTo(treeView);
}
stage.addEventListener("dblclick", (e) => {
  const { x, y } = local(e);
  if (mode === "tree" && !e.target.closest(".pt, .app-tag") && !sectionHit(x, y) && !routeAt(x, y)) fitTree();
});
// Pages are found by their nodes, the circles at the ends of their stems.
// Hovering a node lights its page and shows its label, as does hovering a
// shown label. A press and release that moves under 3 px opens the page, as
// its label does. Anything more was a pan, wherever it started. Buttons sit
// over the canvas and take their own clicks
const sectionUnder = (e) => {
  if (mode !== "tree") return null;
  const on = e.target.closest(".pt");
  if (on) return sectionsLive() ? model.info.get(on.dataset.id) ?? null : null;
  if (e.target.closest("button")) return null;
  const p = local(e);
  return sectionHit(p.x, p.y);
};
// Behind the tape of a journey that needs a sign-in, no node takes a pointer
// (tape.js), and nothing does while a stone opens or closes. A fallen piece
// takes it anywhere on its wood (turf.js). The seedlings at rest take none:
// their stone does (bedHit, nursery.js)
const sectionHit = (x, y) => (taped(role) || bedFx ? null : nodeAt(x, y, hotSec) ?? fallenHit(x, y));
// Whether a tap on page n only showed its card: on a fallen piece, the first
function tapFirst(n) {
  if (!stuckRoot(n) || hotSec === n) return false;
  setTrunkHot(false);
  setHotSection(n);
  return true;
}
// On the way from a page's label to its card, the card's page stays lit
// (mend.js)
stage.addEventListener("pointermove", (e) => {
  if (e.pointerType === "touch") return;
  const active = mode === "tree" && !drag?.moved && !pinch;
  const n = active ? (mendPath(e.clientX, e.clientY) ? mendOn : sectionUnder(e)) : null;
  setHotSection(n);
  const { x, y } = local(e);
  const edge = active && !n && !e.target.closest("button") ? routeAt(x, y) : null;
  // On the trunk the whole app is in hand, not one page's links: its vein
  // lights no routes, though a click on it still opens the first page
  const trunk = active && !n && (e.target.closest(".app-tag") ? !taped(role) : !e.target.closest("button") && trunkHit(x, y));
  setTrunkHot(trunk);
  stage.classList.toggle("on-trunk", trunk && !!edge);
  setRouteHover(trunk ? null : edge);
});
stage.addEventListener("pointerleave", (e) => {
  // A finger lifted leaves too: what its tap showed stays
  if (e.pointerType === "touch") return;
  setHotSection(null); setRouteHover(null); setTrunkHot(false);
});
// A person shows their plank while the pointer is on them.
stage.addEventListener("pointermove", (e) => {
  if (!peopleShown() || e.pointerType === "touch") return;
  if (e.target.closest(".sign")) return;
  // The trunk in hand: the person whose journey this is shows their plank
  if (trunkHot) { setGardenHot(frontPerson()); return; }
  const p = local(e);
  let t = drag?.moved || pinch ? null : personAt(p.x, p.y);
  if (hotSec || routeHover) t = null;
  setGardenHot(t);
});
stage.addEventListener("pointerleave", () => { if (!trunkHot) setGardenHot(null); });
// The bed's stones light under the pointer where the tree's pages take
// clicks; with a stone open, anywhere off its saplings is the way back
stage.addEventListener("pointermove", (e) => {
  if (e.pointerType === "touch") return;
  const p = local(e), free = !drag?.moved && !pinch && !hotSec && !routeHover && !e.target.closest("button");
  setBedHot(free && !bedOpen ? bedHit(p.x, p.y) : null);
  stage.classList.toggle("on-back", free && !!bedOpen && !bedFx && !onGrown(p.x, p.y) && bedHit(p.x, p.y) !== bedOpen.key);
});
stage.addEventListener("pointerleave", () => { setBedHot(null); stage.classList.remove("on-back"); });
let press = null;
stage.addEventListener("pointerdown", (e) => {
  if (pointers.size > 1) { press = { cancel: true }; return; }
  const { x, y } = local(e);
  const edge = mode === "tree" && e.button === 0 && !e.target.closest("button") && !sectionHit(x, y) ? routeAt(x, y) : null;
  press = { x: e.clientX, y: e.clientY, edge };
});
stage.addEventListener("pointerup", (e) => {
  const p = press;
  if (!pointers.size) press = null;
  if (mode !== "tree" || !p || p.cancel || Math.hypot(e.clientX - p.x, e.clientY - p.y) >= 3 || e.target.closest("button")) return;
  // A click opens what is lit, if a pointer that hovers has lit it
  const { x, y } = local(e), n = sectionHit(x, y);
  if (e.pointerType === "touch") {
    // Nothing hovers on a touch screen: the first tap on a fallen page or
    // on the trunk says what it is (turf.js), the next is a click, and one
    // anywhere else puts it away
    if (n && tapFirst(n)) return;
    const named = trunkHot;
    setHotSection(null);
    setTrunkHot(!n && !named && trunkHit(x, y));
    if (trunkHot) return;
  }
  if (n) { setHotSection(null); choose(n.page.id); return; }
  if (p.edge) {
    const edge = routeAt(x, y);
    if (edge?.wood === p.edge.wood && edge.source === p.edge.source) {
      setRouteHover(null);
      choose(edge.source.page.id);
    }
    return;
  }
  // A stone: open it; with one open, anywhere off its saplings goes back
  const key = bedHit(x, y);
  if (key && key !== bedOpen?.key) { setBedHot(null); openBed(key); return; }
  if (bedOpen && !bedFx && key !== bedOpen.key && !onGrown(x, y)) { stage.classList.remove("on-back"); closeBed(); return; }
  // A click on another person switches journeys or asks for their sign-in.
  const t = personAt(x, y);
  if (t && t !== frontPerson()) choosePerson(t);
});
stage.addEventListener("pointercancel", () => { press = null; });
// The docked tree beside an open page goes back to it, as the trail does
$("back").onclick = toTree;
$("backArrow").onclick = toTree;

const togglePanel = (id, on) => (id === "changesPanel" ? openChanges(on) : id === "historyPanel" ? openHistory(on) : openPanel(id, on));
for (const b of document.querySelectorAll("[data-panel]")) b.onclick = () => togglePanel(b.dataset.panel, !isOpen(b.dataset.panel));
for (const b of document.querySelectorAll("[data-close]")) b.onclick = () => togglePanel(b.dataset.close, false);
// "/" finds, f fits the tree; Esc closes a sheet or drawer first, then
// leaves the open page
addEventListener("keydown", (e) => {
  const t = document.activeElement;
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(t?.tagName);
  if (e.metaKey || e.ctrlKey || e.altKey || typing) return;
  if (e.key === "/") { e.preventDefault(); openSearch(); }
  else if (e.key === "Escape") {
    if (appTagInfo.matches(":popover-open")) return;
    const sheet = narrow() ? PANELS.find(isOpen) : null;
    if (sheet) openPanel(sheet, false);
    else if (mode === "replay") { noteAddress(true); setMode("tree"); }
    else if (bedOpen) closeBed();
  } else if (mode === "tree" && e.key === "f") { if (bedOpen) closeBed(); else fitTree(); }
});
