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
  if (mode === "replay" && tubeShown && (tubeSvg.clientWidth !== tubeSize.w || tubeSvg.clientHeight !== tubeSize.h)) renderTube();
}
// One pointer pans; two pinch, keeping the world point between the fingers
// under them
let drag = null, pinch = null;
const pointers = new Map();
const local = (e) => { const r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
const pair = () => { const [a, b] = [...pointers.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }; };
stage.addEventListener("pointerdown", (e) => {
  if (mode === "replay" || e.target.closest(".pt,.leaf")) return;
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
    camAnim = null; userMovedCamera = true;
    cam.k = clampZoom((pinch.k0 * d) / pinch.d0);
    cam.x = pinch.anchor.x - (mid.x - W / 2) / cam.k;
    cam.y = pinch.anchor.y + (mid.y - H / 2) / cam.k;
    settleOnFit(pinch.k0);
    positionPoints();
    return;
  }
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 3) return;
  drag.moved = true; stage.classList.add("dragging"); camAnim = null; userMovedCamera = true;
  cam.x = drag.cx - dx / cam.k; cam.y = drag.cy + dy / cam.k;
  positionPoints();
});
const endDrag = (e) => {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
  if (!pointers.size) { drag = null; stage.classList.remove("dragging"); }
};
stage.addEventListener("pointerup", endDrag);
stage.addEventListener("pointercancel", endDrag);
// Zooming out stops where the whole tree fits; zooming in, at 4, or as
// close as a zoomed-in section came
const clampZoom = (k) => { const min = fitView().k; return clamp(k, min, Math.max(4, min, focused ? focusView().k : 0)); };
// On the way out the camera drifts back over the tree, so the last step
// out lands on the fitted view wherever the zoom started: it moves the
// share of the way to the fitted centre that the zoom, in log steps from
// k0, has gone towards the fit zoom
function settleOnFit(k0) {
  const fit = fitView();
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
  camAnim = null; userMovedCamera = true;
  const r = stage.getBoundingClientRect();
  zoomAt(e.clientX - r.left, e.clientY - r.top, cam.k * Math.exp(-e.deltaY * 0.0015));
  positionPoints();
}, { passive: false });
// Back out to the whole tree: off a zoomed-in section if one is open
function fitTree() {
  if (focused) unfocus();
  else { userMovedCamera = false; flyTo(fitView); }
}
stage.addEventListener("dblclick", (e) => { if (mode === "tree" && !e.target.closest(".pt,.leaf") && !sectionHit(local(e).x, local(e).y)) fitTree(); });
// Pages are found on the wood. Hovering a stretch lights it and shows its
// label, as does hovering a shown label or one of its leaves. A press and
// release that moves under 3 px replays the way to the page, as its label
// does; on bare ground it zooms back out of a section. Anything more was a pan.
// Leaves and buttons sit over the wood and take their own clicks.
// Zoomed in, only that section is found: the rest of the tree is ground
const sectionUnder = (e) => {
  if (mode !== "tree") return null;
  const on = e.target.closest(".pt,.leaf");
  if (on) return onlyFocused(sectionsLive() ? model.info.get(on.classList.contains("pt") ? on.dataset.id : on.dataset.page) ?? null : null);
  if (e.target.closest("button")) return null;
  const p = local(e);
  return sectionHit(p.x, p.y);
};
const onlyFocused = (n) => (!focused || n?.page.id === focused ? n : null);
const sectionHit = (x, y) => onlyFocused(sectionAt(x, y, focused ? restSection() : hotSec));
stage.addEventListener("pointermove", (e) => { if (e.pointerType !== "touch") setHotSection(drag?.moved || pinch ? null : sectionUnder(e)); });
stage.addEventListener("pointerleave", () => setHotSection(null));
let press = null;
stage.addEventListener("pointerdown", (e) => { press = pointers.size > 1 ? { cancel: true } : { x: e.clientX, y: e.clientY }; });
stage.addEventListener("pointerup", (e) => {
  const p = press;
  if (!pointers.size) press = null;
  if (mode !== "tree" || !p || p.cancel || Math.hypot(e.clientX - p.x, e.clientY - p.y) >= 3 || e.target.closest("button,.leaf")) return;
  // A click opens what is lit, if a pointer that hovers has lit it
  const r = stage.getBoundingClientRect(), n = sectionHit(e.clientX - r.left, e.clientY - r.top);
  if (n) { setHotSection(null); choose(n.page.id); }
  else if (focused) unfocus();
});
stage.addEventListener("pointercancel", () => { press = null; });
$("back").onclick = $("home").onclick = () => setMode("tree");
$("prev").onclick = () => goStep(replay.i - 1);
$("next").onclick = () => goStep(replay.i + 1);
$("play").onclick = () => setPlaying(!playing());
// The note under the toggles says what each word means, the one pointed at in full
const FILTER_NOTES = {
  works: "Works: the test ran in the browser and passed.",
  failing: "Broken: the test ran, and the app didn't do what it checks.",
  gaps: "Pending: not tested yet. Never written, didn't run, or the browser never reached the page.",
};
const filterNote = $("filterNote"), filterRest = [...filterNote.childNodes];
for (const b of document.querySelectorAll("[data-filter]")) {
  b.onclick = () => toggleFilter(b.dataset.filter);
  const show = () => { filterNote.textContent = FILTER_NOTES[b.dataset.filter]; };
  const rest = () => { if (!b.matches(":focus-visible, :hover")) filterNote.replaceChildren(...filterRest); };
  // A mouse or the keyboard only: a tap would flash it and put it back
  b.onpointerenter = (e) => { if (e.pointerType === "mouse") show(); };
  b.onfocus = () => { if (b.matches(":focus-visible")) show(); };
  b.onpointerleave = b.onblur = rest;
}

const togglePanel = (id, on) => (id === "detailPanel" ? openDetails(on) : openPanel(id, on));
for (const b of document.querySelectorAll("[data-panel]")) b.onclick = () => togglePanel(b.dataset.panel, !isOpen(b.dataset.panel));
for (const b of document.querySelectorAll("[data-close]")) b.onclick = () => togglePanel(b.dataset.close, false);
$("detailsToggle").onclick = () => openDetails(!isOpen("detailPanel"));
// "/" finds, f fits the tree, [ and ] step through a page's leaves; in a
// replay the arrows step and space plays;
// Esc closes a sheet or drawer first, then leaves the replay, then the
// zoomed-in section
addEventListener("keydown", (e) => {
  const t = document.activeElement;
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(t?.tagName);
  if (e.metaKey || e.ctrlKey || e.altKey || typing) return;
  if (e.key === "/") { e.preventDefault(); openSearch(); }
  else if (e.key === "Escape") {
    const sheet = narrow() ? PANELS.find(isOpen) : (medium() || mode === "replay") && isOpen("pagesPanel") ? "pagesPanel" : null;
    if (sheet) openPanel(sheet, false); else if (mode === "replay") setMode("tree"); else unfocus();
  } else if (mode === "tree" && e.key === "f") fitTree();
  else if ((e.key === "[" || e.key === "]") && selectedPage()) {
    // Step through the selected page's leaves
    const leaves = model.info.get(selectedPage().id).leaves;
    if (!leaves.length) return;
    e.preventDefault();
    const i = leaves.findIndex((l) => l.id === selected), d = e.key === "]" ? 1 : -1;
    choose(leaves[i < 0 ? (d > 0 ? 0 : leaves.length - 1) : (i + d + leaves.length) % leaves.length].id);
  }
  else if (mode === "replay" && (e.key === "ArrowLeft" || e.key === "ArrowRight") && !t?.closest?.(".panel-body")) { e.preventDefault(); goStep(replay.i + (e.key === "ArrowRight" ? 1 : -1)); }
  else if (mode === "replay" && e.key === " " && t?.tagName !== "BUTTON") { e.preventDefault(); setPlaying(!playing()); }
});
