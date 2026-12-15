// ---------- A stone of the bed, opened --------------------------------------------------------------
// Saplings stand on a paved bed round the trunk's foot, a stone for each
// kind of page (ground.js). A click on a stone, or on a sapling on it, in a
// view where the tree's pages take clicks (a person's view, or the one tree
// of a single journey), opens it, in one scene:
// - the bed turns the short way round until the stone is in front, and in
//   a garden the lens turns with it, so the lawn and the people go round
//   as one; the camera flies down onto the stone as the rest of the garden
//   fades away;
// - then the seedling stems thicken and the young trees branch out and
//   come into leaf, side by side across the stone's front;
// - then their pages get nodes and labels: each grown sapling is a tree
//   like any other.
// Esc, f, the trail, a wheel out past it or a click off the saplings go
// back the same way round: they shrink back into the ground, the camera
// pulls out and the bed (and the lens) turns back.
// Spec: docs/specs/2026-12-15-paved-nursery-design.md
// The move in (dir 1) or out (dir -1): { dir, t0, then, flown }
let bedFx = null;
// The stone under the pointer or the keyboard: its group's key
let bedHot = null;
const BED_TURN_MS = reduceMotion ? 0 : 1000, BED_GROW_MS = reduceMotion ? 0 : 1000, BED_ALL_MS = BED_TURN_MS + BED_GROW_MS;
const bedLabel = (o) => `${o.name}: ${plural(o.pages, "helper page")}: each page is a button`;
const bedWords = (g) => `${g.name} · ${plural(g.pages, "page")}`;

// How many pages group g's saplings hold on tree m
const bedPages = (m, g) => g.ids.reduce((s, id) => s + (m.info.get(id) ? offUnder(m.info.get(id)).length : 0), 0);

// The stone open on tree m: the open journey's
const bedOpenOn = (m) => !!bedOpen && !!m && bedOpen.role === m.role && !m.sapling;
// Whether page n grows on a sapling of the open stone
const inOpenBed = (n) => !!n && bedOpenOn(model) && bedOpen.ids.has(n.page.id);
// The group of the sapling page n grows on, or null
const bedGroupOf = (n) => saplingOf(n)?.lie.bed?.group ?? null;
// Whether the bed's stones take a pointer: where the tree's pages take
// clicks
const bedTakes = () => mode === "tree" && !reshapeFx && !!model?.bed && !model.empty && !taped(role);

// How far the move has come, 0 on the tree to 1 open; and of that the
// turn and the growth, each eased
function bedProgress(now) {
  if (!bedOpen) return 0;
  if (!bedFx) return 1;
  if (!BED_ALL_MS) return bedFx.dir > 0 ? 1 : 0;
  const t = clamp((now - bedFx.t0) / BED_ALL_MS, 0, 1);
  return bedFx.dir > 0 ? t : 1 - t;
}
const bedTurnE = (p) => (BED_TURN_MS ? easeInOutCubic(clamp((p * BED_ALL_MS) / BED_TURN_MS, 0, 1)) : p >= 1 ? 1 : 0);
const bedGrowth = (p) => (BED_GROW_MS ? clamp((p * BED_ALL_MS - BED_TURN_MS) / BED_GROW_MS, 0, 1) : p >= 1 ? 1 : 0);
const bedGrowE = (p) => smooth(0, 1, bedGrowth(p));
// How much the open stone glows and the surrounding garden fades.
const bedGlow = (now) => (bedOpenOn(model) ? bedTurnE(bedProgress(now)) : 0);
// The stone lit now: under the pointer or the keyboard, or under a
// sapling of it that is
function bedHotKey() {
  if (!bedTakes() || bedFx) return null;
  if (bedHot) return bedHot;
  const n = hotSec ?? focusSec;
  return n && !inOpenBed(n) ? bedGroupOf(n) : null;
}

// Puts the bed and its saplings where the move has them on tree m: the
// bed turned, a garden's lens with it, the open stone's saplings grown.
// Once a frame, for the tree shown and the frame drawn of it
function bedPose(m, now) {
  if (!m || m.empty || !m.bed) return false;
  const open = bedOpenOn(m) ? bedOpen : null, p = open ? bedProgress(now) : 0, grow = bedGrowE(p);
  bedA = open ? open.a * bedTurnE(p) : 0;
  if (open && garden) lensA = open.lens0 + bedA;
  let moved = false;
  for (const f of m.ground) {
    const bed = f.lie.bed;
    if (!bed || f.lie.kind !== "sapling") continue;
    let foot = bedAt(bed.a, bed.r), k = bed.k;
    const g = open && bed.group === open.key ? open.grown.get(f.page.path) : null;
    if (g && grow > 0) { foot = { x: lerp(foot.x, g.foot.x, grow), y: lerp(foot.y, g.foot.y, grow) }; k = k * (g.k / k) ** grow; }
    if (poseSapling(f, foot, k, m)) moved = true;
  }
  if (moved) { m.poseV = (m.poseV ?? 0) + 1; if (m === model) pointsMoved = true; }
  return moved;
}

// Where the open stone's saplings stand grown, by path: side by side along
// the stone's front, in the order they stand on it, each its young tree
// drawn bigger by the same share, so they keep their sizes against each
// other: as big as the biggest can be at its own size, no wider in all
// than the lawn, or the tree, allows
function bedGrown(m, open) {
  const fs = m.ground.filter((f) => f.lie.bed?.group === open.key).sort((a, b) => a.lie.bed.a - b.lie.bed.a);
  const out = new Map();
  if (!fs.length) return out;
  const wide = (f) => (f.lie.tree.bounds.maxX - f.lie.tree.bounds.minX) * f.lie.bed.k;
  const most = garden ? garden.lawnR * 1.7 : Math.max(520, (m.bounds.maxX - m.bounds.minX) * 1.1);
  const own = Math.min(...fs.map((f) => 1 / f.lie.bed.k)), sum = fs.reduce((s, f) => s + wide(f), 0);
  const mu = Math.max(1, Math.min(own, most / (sum * 1.12)));
  const gap = (sum * mu * 0.12) / Math.max(1, fs.length - 1) + 6;
  let x = -(sum * mu + gap * (fs.length - 1)) / 2;
  const y = -open.r * ISO;
  for (const f of fs) {
    const b = f.lie.tree.bounds, K = f.lie.bed.k * mu;
    out.set(f.page.path, { foot: { x: x - b.minX * K, y }, k: K });
    x += (b.maxX - b.minX) * K + gap;
  }
  return out;
}
// The camera on the open stone's saplings grown, with room for their labels
// and the caption under them (turf.js)
function bedFit() {
  const o = bedOpen;
  if (!o?.grown?.size) return fitView();
  let x0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const f of model.ground) {
    const g = f.lie.bed?.group === o.key ? o.grown.get(f.page.path) : null;
    if (!g) continue;
    const b = f.lie.tree.bounds;
    x0 = Math.min(x0, g.foot.x + b.minX * g.k); x1 = Math.max(x1, g.foot.x + b.maxX * g.k); y1 = Math.max(y1, g.foot.y + b.maxY * g.k);
  }
  const y0 = -o.r * ISO - o.depth * ISO * 0.6;
  const fw = free.x1 - free.x0, fh = free.y1 - free.y0, narrow = fw < 520, side = narrow ? 10 : 106, top = 34, bottom = narrow ? 124 : 104;
  const k = clamp(Math.min((fw - side * 2) / Math.max(1, x1 - x0), (fh - top - bottom) / Math.max(1, y1 - y0)), 0.25, 3);
  const slack = Math.max(0, fh - top - bottom - (y1 - y0) * k);
  return centreAt({ x: (x0 + x1) / 2, y: y0 }, (free.x0 + free.x1) / 2, free.y1 - bottom - slack * 0.4, k);
}

// Opens the stone of group key on the tree shown
function openBed(key) {
  if (!bedTakes() || reshapeFx) return;
  if (bedOpen) {
    if (bedOpen.key === key) { if (bedFx?.dir < 0) { const p = bedProgress(moveStart()); bedFx = { dir: 1, t0: moveStart() - p * BED_ALL_MS, then: null, flown: true }; flyTo(bedFit, Math.max(1, (1 - bedTurnE(p)) * BED_TURN_MS)); } return; }
    // Another stone while one is open: back first, then to it
    closeBed({ then: () => openBed(key) });
    return;
  }
  const m = model, g = m.bed.groups.find((x) => x.key === key);
  let at = null;
  for (const ring of m.bed.rings) for (const st of ring.stones) if (st.key === key) at = { ring, st };
  if (!g || !at) return;
  // Nothing on the tree stays in hand
  setHotSection(null);
  clearRouteHover();
  setGardenHot(null);
  focusSec = null;
  muteA = 0;
  lit.clear();
  hidePeek();
  hideMend(true);
  if (selected) select(null);
  lensTw = null;
  setTrunkHot(false);
  setBedHot(null);
  const ids = new Set(g.ids.flatMap((id) => (m.info.get(id) ? offUnder(m.info.get(id)).map((n) => n.page.id) : [])));
  bedOpen = { role, key, name: g.name, pages: ids.size, ids, a: wrapAngle((at.st.a0 + at.st.a1) / 2), r: (at.ring.r0 + at.ring.r1) / 2, depth: at.ring.r1 - at.ring.r0, lens0: lensA ?? 0, rest: camAnim ? camGoal(camAnim) : { ...cam }, W, H, grown: null };
  bedOpen.grown = bedGrown(m, bedOpen);
  bedFx = { dir: 1, t0: moveStart(), then: null, flown: true };
  hidePointsNow();
  for (const n of m.branches) if (n.el) fillPoint(n);
  userMovedCamera = false;
  flyTo(bedFit, BED_TURN_MS);
  app.dataset.nursery = "moving";
  canvas.setAttribute("aria-label", bedLabel(bedOpen));
  renderTrail();
  renderStones();
  applySearch();
  noteAddress(true);
  treeNeedsPaint = true;
}
// The labels go at once, for a move
function hidePointsNow() {
  pointsShown = false;
  pointsLayer.classList.remove("shown");
}

// Back to the tree, the way it came: then, once there
function closeBed({ then = null } = {}) {
  if (!bedOpen) { then?.(); return; }
  if (bedFx?.dir < 0) { if (then) bedFx.then = then; return; }
  setHotSection(null);
  clearRouteHover();
  focusSec = null;
  lit.clear();
  hidePeek();
  hideMend(true);
  if (selected) select(null);
  setBedHot(null);
  hidePointsNow();
  const now = moveStart(), p = bedProgress(now);
  if (!BED_ALL_MS) { landBed(then); return; }
  bedFx = { dir: -1, t0: now - (1 - p) * BED_ALL_MS, then, flown: false };
  app.dataset.nursery = "moving";
  noteAddress(true);
  treeNeedsPaint = true;
}
// Where the tree rests to come back to: as it was left, or fitted again
// to a screen that has changed size since
function bedBackCam() {
  const o = bedOpen;
  if (o && o.W === W && o.H === H) return { ...o.rest };
  return treeView();
}
// On the tree again, as it rests
function landBed(then) {
  const back = bedOpen ? bedBackCam() : null, lens0 = bedOpen?.lens0;
  bedOpen = null;
  bedFx = null;
  bedA = 0;
  if (garden && lens0 != null) lensA = lens0;
  bedRest();
  if (back) { camAnim = null; Object.assign(cam, back); }
  then?.();
}
// Back on the tree at once, as it rests (another journey, a page off the
// stone, a sapling of it planted on the tree meanwhile). cam: the camera
// goes back to where the tree rested too. quiet: the caller lays out the
// tree's buttons and trail itself (a live snapshot, live.js)
function dropBed({ cam: back = false, quiet = false } = {}) {
  if (!bedOpen) return;
  const was = back ? bedBackCam() : null, lens0 = bedOpen.lens0;
  bedOpen = null;
  bedFx = null;
  bedA = 0;
  if (garden) lensA = lens0;
  if (quiet) { delete app.dataset.nursery; canvas.setAttribute("aria-label", TREE_LABEL); }
  else bedRest();
  if (was) { camAnim = null; Object.assign(cam, was); }
}
// The tree shown with every sapling back on its stone, and what hangs on
// where they stand made again
function bedRest() {
  delete app.dataset.nursery;
  canvas.setAttribute("aria-label", TREE_LABEL);
  if (!model || model.empty) { renderTrail(); renderStones(); return; }
  bedPose(model, performance.now());
  model.layers = null;
  hotSec = null; focusSec = null; lit.clear();
  buildSections();
  for (const n of model.branches) if (n.el) fillPoint(n);
  renderTrail();
  renderStones();
  applySearch();
  positionPoints();
  treeNeedsPaint = true;
}
// A new tree of the same journey (a live snapshot): the stone stays open
// on it while it still has saplings, none of them planted on the tree
// since; else the tree again, at once. Whether it stays open
function bedKeep(m) {
  if (!bedOpenOn(m)) return false;
  const g = m.bed?.groups.find((x) => x.key === bedOpen.key);
  let at = null;
  for (const ring of m.bed?.rings ?? []) for (const st of ring.stones) if (st.key === bedOpen.key) at = { ring, st };
  const lost = !g || !at || [...bedOpen.ids].some((id) => { const n = m.info.get(id); return n && !saplingOf(n); });
  if (lost) { dropBed({ cam: true, quiet: true }); return false; }
  bedOpen.ids = new Set(g.ids.flatMap((id) => (m.info.get(id) ? offUnder(m.info.get(id)).map((n) => n.page.id) : [])));
  bedOpen.pages = bedOpen.ids.size;
  bedOpen.a = wrapAngle((at.st.a0 + at.st.a1) / 2);
  bedOpen.r = (at.ring.r0 + at.ring.r1) / 2;
  bedOpen.depth = at.ring.r1 - at.ring.r0;
  bedOpen.grown = bedGrown(m, bedOpen);
  return true;
}

// Once a frame: the move's landings. In, the labels come once it lands;
// out, the camera pulls back once the saplings are back in the ground,
// and the tree is itself again once the bed has turned back
function bedTick(now) {
  if (!bedFx) return;
  const p = bedProgress(now);
  if (bedFx.dir > 0) {
    if (p < 1) return;
    bedFx = null;
    app.dataset.nursery = "open";
    bedPose(model, now);
    model.layers = null;
    buildSections();
    positionPoints();
    treeNeedsPaint = true;
    return;
  }
  if (!bedFx.flown && p * BED_ALL_MS <= BED_TURN_MS + 1) {
    bedFx.flown = true;
    flyTo(bedBackCam(), Math.max(1, p * BED_ALL_MS));
  }
  if (p <= 0) landBed(bedFx.then);
}

// ---------- Finding a stone ------------------------------------------------------------------------
// The sapling a pointer is over, on the tree as it is drawn: its young
// tree's box, from its foot to the top of its leaves. Not one grown on the
// open stone, which is a tree like any other
function saplingHit(sx, sy) {
  if (!bedTakes() || bedFx) return null;
  let best = null;
  // One behind the trunk is hidden by it there, and so is a stone (bedHit)
  const trunk = trunkHit(sx, sy);
  for (const f of model.ground ?? []) {
    if (f.lie.kind !== "sapling" || inOpenBed(f) || (trunk && f.lie.foot.y > 0)) continue;
    const b = f.lie.box, lo = toScreen(b.x0, b.y0), hi = toScreen(b.x1, b.y1), pad = 4;
    // The nearest of those there, drawn over those behind it
    if (sx >= lo.x - pad && sx <= hi.x + pad && sy >= hi.y - pad && sy <= lo.y + pad && (!best || f.lie.foot.y < best.lie.foot.y)) best = f;
  }
  return best;
}
// The stone with saplings under a screen point, as the bed lies now: its
// group's key, or null
function bedHit(sx, sy) {
  if (!bedTakes() || bedFx) return null;
  const w = toWorld(sx, sy);
  if (bedOpenOn(model)) {
    const path = model.bed.openPath;
    if (!path) return null;
    ctx.save();
    ctx.resetTransform();
    const hit = ctx.isPointInPath(path, w.x, w.y);
    ctx.restore();
    return hit ? bedOpen.key : null;
  }
  if (trunkHit(sx, sy)) return null;
  const r = Math.hypot(w.x, w.y / ISO), a = Math.atan2(w.x, -w.y / ISO) + bedA;
  for (const ring of model.bed.rings) {
    if (r < ring.r0 || r > ring.r1) continue;
    for (const st of ring.stones) if (st.key && wrapAngle(a - st.a0) >= -1e-6 && wrapAngle(a - st.a0) <= st.a1 - st.a0) return st.key;
  }
  return null;
}
// Whether a screen point is on a sapling grown on the open stone
function onGrown(sx, sy) {
  if (!bedOpen || bedFx) return false;
  return model.ground.some((f) => {
    if (!inOpenBed(f)) return false;
    const b = f.lie.box, lo = toScreen(b.x0, b.y0), hi = toScreen(b.x1, b.y1);
    return sx >= lo.x && sx <= hi.x && sy >= hi.y && sy <= lo.y;
  });
}
function setBedHot(key) {
  if (key === bedHot) return;
  bedHot = key;
  stage.classList.toggle("on-stone", !!key);
  for (const b of $("stones").children) b.classList.toggle("hot", b.dataset.key === key);
  treeNeedsPaint = true;
}

// ---------- The stones' buttons --------------------------------------------------------------------
// Each stone with saplings is a button over the canvas, after the pages in
// tab order: its card shows beside the bed on hover and focus (turf.js).
// The canvas finds the pointer (bedHit); the button carries the keyboard
function renderStones() {
  const box = $("stones"), m = model, show = bedTakes() && !bedOpen;
  const groups = show ? m.bed.groups.map((g) => ({ ...g, pages: bedPages(m, g) })) : [];
  const key = JSON.stringify(groups.map((g) => [g.key, g.name, g.pages]));
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    const focused = box.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    box.replaceChildren();
    for (const g of groups) {
      const b = el("button", "stone");
      b.type = "button";
      b.dataset.key = g.key;
      b.setAttribute("aria-label", `${g.name}, ${plural(g.pages, "helper page")}: see ${g.pages === 1 ? "it" : "them"} up close`);
      b.setAttribute("aria-description", helperWhy(g.key, g.pages === 1));
      b.title = g.pages === 1 ? "See it up close" : "See them up close";
      b.addEventListener("click", (e) => { e.stopPropagation(); openBed(g.key); });
      b.addEventListener("focus", () => { if (b.matches(":focus-visible")) setBedHot(g.key); });
      b.addEventListener("blur", () => { if (bedHot === g.key) setBedHot(null); });
      box.append(b);
      if (focused === g.key) b.focus();
    }
  }
  positionStones();
}
// Each button where its stone's middle is on screen now
function positionStones() {
  const box = $("stones");
  if (!box.children.length) return;
  const m = model;
  box.hidden = !bedTakes() || !!bedOpen || !!bedFx;
  if (box.hidden || !m.bed) return;
  const hot = bedHotKey();
  for (const b of box.children) {
    b.classList.toggle("hot", b.dataset.key === hot);
    let at = null;
    for (const ring of m.bed.rings) for (const st of ring.stones) if (st.key === b.dataset.key) at = bedAt((st.a0 + st.a1) / 2, (ring.r0 + ring.r1) / 2);
    if (!at) continue;
    const q = toScreen(at.x, at.y);
    b.style.transform = `translate(${q.x.toFixed(1)}px,${q.y.toFixed(1)}px)`;
  }
}

// A sapling at rest is drawn as a sapling (drawSprout, ground.js), its
// young tree not at all: that comes only as its stone opens and it grows
const isSprout = (n) => !!n && !!saplingOf(n) && !inOpenBed(n);

// Each plant has its own growth front along the wood. A short stagger lets
// adjacent trees unfold in turn, while every tree lands with the plot.
function plotGrowth(fs, progress) {
  const pages = new Map();
  for (const [i, f] of fs.entries()) {
    const lag = Math.min(i * 0.045, 0.14), t = clamp((progress - lag) / (1 - lag), 0, 1);
    const { made, scale } = f.lie, { nodes, k0 } = made;
    const trunk = f.segment, start = trunk.arc0 + trunk.len * 0.67;
    const end = Math.max(...nodes.map(([n]) => Math.max(n.arc1, n.crown.twigsGrown))) + trunk.len * 0.35;
    const stage = {
      front: lerp(start, end, smooth(0.03, 0.83, t)), arcScale: k0 / scale,
      bark: smooth(0.05, 0.27, t), leaves: smooth(0.24, 0.96, t),
      seedLeaves: 1 - smooth(0.32, 0.66, t),
    };
    for (const [n] of nodes) pages.set(n, stage);
  }
  return pages;
}
// The tree drawn as a few trees of its own, each the same model with its
// own pages, cached on the model until a sapling moves: the tree without
// its saplings, and the open stone's young trees over it; the saplings at
// rest behind the trunk and in front of it, and those growing
function treeLayers(m) {
  const open = bedOpenOn(m) ? bedOpen.key : "";
  const key = `${open}|${m.poseV ?? 0}`;
  if (m.layers?.key === key) return m.layers;
  const rest = new Set(), up = new Set(), back = [], front = [], growing = [];
  for (const f of m.ground ?? []) {
    if (f.lie.kind !== "sapling") continue;
    const opening = !!open && f.lie.bed?.group === open;
    for (const n of offUnder(f)) (opening ? up : rest).add(n);
    (opening ? growing : f.lie.foot.y > 0 ? back : front).push(f);
  }
  if (!rest.size && !up.size) return (m.layers = { key, main: m, up: null, back, front, growing });
  // Every page's twigs and leaves worked out on the whole tree, as they are
  // when it is drawn whole
  const was = model;
  model = m;
  try { for (const n of m.branches) crownOf(n); } finally { model = was; }
  const part = (keep) => ({ ...m, branches: m.branches.filter(keep), segments: m.segments.filter((s) => keep(s.node ?? s.owner)), ground: m.ground.filter(keep), crownMerge: null, layers: null });
  const opened = up.size ? part((n) => up.has(n)) : null;
  if (opened) {
    opened.allWood = new Path2D();
    for (const n of opened.branches) if (n.secPath) opened.allWood.addPath(n.secPath);
  }
  return (m.layers = { key, main: part((n) => !rest.has(n) && !up.has(n)), up: opened, back, front, growing });
}
// Saplings fs at rest, a of them showing, each with its earth round its foot
const SPROUT_DELAY_MS = 240, SPROUT_GROW_MS = 720;
function drawSprouts(fs, now, a = 1) {
  if (!fs.length || a <= 0) return;
  worldTransform();
  const fr = front(now), px = 1 / cam.k, was = ctx.globalAlpha;
  // Give the short saplings time to emerge while the main tree is growing.
  const growth = GROW_MS ? clamp((now - growStart - SPROUT_DELAY_MS) / SPROUT_GROW_MS, 0, 1) : 1;
  for (const f of fs) {
    ctx.globalAlpha = was * a * (f.fade ?? 1);
    drawSaplingFoot(f, growth, px);
  }
  for (const f of fs) {
    // Its pages' leaves move on as the tree's do, though only its own show
    let moving = false;
    for (const n of offUnder(f)) if (stepLeaves(n, now, fr)) moving = true;
    if (moving) treeNeedsPaint = true;
    ctx.globalAlpha = was * a * (f.fade ?? 1);
    drawSprout(f, growth, px, now);
  }
  ctx.globalAlpha = was;
}
const bedLayer = document.createElement("canvas");
// A scratch layer the size of the canvas, cleared, drawn on in place of ctx
function intoLayer(layer) {
  if (layer.width !== canvas.width || layer.height !== canvas.height) { layer.width = canvas.width; layer.height = canvas.height; }
  const g = layer.getContext("2d");
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, layer.width, layer.height);
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  return g;
}
function layDown(layer, a) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = a;
  ctx.drawImage(layer, 0, 0);
  ctx.restore();
}
// Fade the surrounding scene as one layer. The selected plot and its
// growing trees stay visible throughout the move.
function drawTreeLayers(now, m, inGarden) {
  const L = treeLayers(m);
  model = m;
  const open = L.up ? bedOpen.key : null, fade = open ? bedGlow(now) : 0;
  const ground = !inGarden, rest = { ground: false, shadow: false, roots: false, bed: false, marks: false };
  const main = ctx;
  if (fade < 1) {
    if (fade > 0) ctx = intoLayer(bedLayer);
    try {
      if (inGarden && open) drawGardenBack(now);
      if (L.main === m) drawTree(now, { ground, roots: ground });
      else {
        drawTree(now, { ground, roots: ground, omitPlot: open, wood: false, marks: false });
        drawSprouts(L.back, now);
        model = L.main;
        drawTree(now, { ...rest, quiet: !!open });
        model = m;
        drawSprouts(L.front, now);
        if (!open) drawTree(now, { ...rest, wood: false, marks: true });
      }
      if (inGarden && open) drawGardenFront(now);
    } finally { ctx = main; model = m; }
    if (fade > 0) layDown(bedLayer, 1 - fade);
  }
  if (!open) return;

  worldTransform();
  ctx.globalAlpha = 1;
  drawBed(m, now, 1 / cam.k, { only: open });
  const phase = bedGrowth(bedProgress(now));
  if (phase <= 0) { drawSprouts(L.growing, now); return; }
  const growth = phase < 1 ? plotGrowth(L.growing, phase) : null;
  try {
    model = L.up;
    drawTree(now, { ...rest, growth, quiet: !!growth, marks: !growth });
  } finally { model = m; }
  if (growth) for (const f of L.growing) {
    const stage = growth.get(f);
    if (stage.seedLeaves > 0) drawSprout(f, 1, 1 / cam.k, now, 1 - stage.bark, stage.seedLeaves);
  }
}
