// ---------- A stone of the bed, opened --------------------------------------------------------------
// Saplings stand on a paved bed round the trunk's foot, a stone for each
// kind of page (ground.js). A click on a stone, in a
// view where the tree's pages take clicks (a person's view, or the one tree
// of a single journey), opens it, in one scene:
// - the bed turns the short way round until the stone is in front, and in
//   a garden the lens turns with it, so the lawn and the people go round
//   as one. As the camera flies down onto the stone, the lawn contracts
//   around it and the rest of the garden recedes. The seedlings branch
//   out and come into leaf side by side across the stone's front;
// - then their pages get nodes and labels: each grown sapling is a tree
//   like any other.
// Esc, f, the trail, a wheel out past it or a click off the saplings go
// back the same way round: they shrink as the camera pulls out and the
// bed (and the lens) turns back.
// Spec: docs/specs/2026-12-15-paved-nursery-design.md
// The move in (dir 1) or out (dir -1): { dir, t0, then }
let bedFx = null;
// The stone under the pointer or the keyboard: its group's key
let bedHot = null;
const BED_MOVE_MS = reduceMotion ? 0 : 720;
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
  if (!BED_MOVE_MS) return bedFx.dir > 0 ? 1 : 0;
  const t = clamp((now - bedFx.t0) / BED_MOVE_MS, 0, 1);
  return bedFx.dir > 0 ? t : 1 - t;
}
const bedEase = (p) => smooth(0, 1, p);
// Let the plot start turning before its seedlings grow into the cleared view.
const bedTurnE = (p) => smooth(0, 0.7, p);
const bedGrowth = (p) => clamp((p - 0.125) / 0.875, 0, 1);
const bedGrowE = (p) => bedEase(bedGrowth(p));
// How much the open stone glows.
const bedGlow = (now) => (bedOpenOn(model) ? bedEase(bedProgress(now)) : 0);
// The stone lit by the pointer or the keyboard.
const bedHotKey = () => bedTakes() && !bedFx ? bedHot : null;

// Turn a point on the ground before applying the garden's perspective.
function bedProjection(angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return (x, y) => ({ x: x * c - (y / ISO) * s, y: x * s * ISO + y * c });
}

// Puts the bed and its saplings where the move has them on tree m: the
// bed turned, a garden's lens with it, the open stone's saplings grown.
// Once a frame, for the tree shown and the frame drawn of it
function bedPose(m, now) {
  if (!m || m.empty || !m.bed) return false;
  const open = bedOpenOn(m) ? bedOpen : null, p = open ? bedProgress(now) : 0, grow = bedGrowE(p);
  bedA = open ? open.a * bedTurnE(p) : 0;
  const project = open ? bedProjection(open.a - bedA) : null;
  if (open && garden) lensA = open.lens0 + bedA;
  let moved = false;
  for (const f of m.ground) {
    const bed = f.lie.bed;
    if (!bed || f.lie.kind !== "sapling") continue;
    let foot = bedAt(bed.a, bed.r), k = bed.k;
    const g = open && bed.group === open.key ? open.grown.get(f.page.path) : null;
    if (g && grow > 0) {
      const grown = project(g.foot.x, g.foot.y);
      foot = { x: lerp(foot.x, grown.x, grow), y: lerp(foot.y, grown.y, grow) };
      k = k * (g.k / k) ** grow;
    }
    if (poseSapling(f, foot, k, m)) moved = true;
  }
  if (moved) { m.poseV = (m.poseV ?? 0) + 1; if (m === model) pointsMoved = true; }
  return moved;
}

// Where the open stone's saplings stand grown, by path: in a fenced plot of
// square cells seen from above at an angle, as the garden once laid its
// trees, one young tree to a cell, in the order they stand on the stone,
// back to front. Each is drawn bigger by the same share, so they keep their
// sizes against each other: as big as the biggest can be at its own size,
// no wider in all than the lawn, or the tree, allows. Cells are sized so
// no tree stands over another (below). fence.js draws the plot. Sets
// open.grid
function bedGrown(m, open) {
  const fs = m.ground.filter((f) => f.lie.bed?.group === open.key).sort((a, b) => a.lie.bed.a - b.lie.bed.a);
  const out = new Map();
  open.grid = null;
  if (!fs.length) return out;
  const cols = Math.ceil(Math.sqrt(fs.length)), rows = Math.ceil(fs.length / cols);
  const reach = Math.max(...fs.map((f) => Math.max(-f.lie.tree.bounds.minX, f.lie.tree.bounds.maxX) * f.lie.bed.k));
  const tall = Math.max(...fs.map((f) => f.lie.tree.bounds.maxY * f.lie.bed.k));
  // A tree straight in front of another (a row and a column on) stands a
  // cell's side down the picture, so there a cell is as tall as the
  // tallest tree; beside one, half a side, and wider than the widest is
  // enough. A plot without that pair keeps its cells no deeper than it needs
  const at = (i) => [Math.floor(i / cols), i % cols], n = fs.length;
  const behind = fs.some((_, i) => { const [r, c] = at(i), j = (r + 1) * cols + c + 1; return c + 1 < cols && j < n; });
  const base = Math.max(reach * 2, behind ? tall : 0) * 1.2;
  const most = garden ? garden.lawnR * 1.7 : Math.max(520, (m.bounds.maxX - m.bounds.minX) * 1.1);
  const own = Math.min(...fs.map((f) => 1 / f.lie.bed.k));
  const mu = Math.max(1, Math.min(own, most / ((cols + rows) * base)));
  const grid = (open.grid = { cols, rows, L: base * mu, x: 0, y: -open.r * ISO, cells: [] });
  fs.forEach((f, i) => {
    const [r, c] = at(i);
    grid.cells.push({ r, c, path: f.page.path });
    out.set(f.page.path, { foot: gridAt(grid, (c + 0.5) * grid.L, (r + 0.5) * grid.L), k: f.lie.bed.k * mu });
  });
  return out;
}
// A point of the open plot's ground, u along its rows and v down its
// columns from its back corner, as a point of the tree's ground: a step
// along a row goes right and forward, a step down a column left and
// forward, the plot's middle on (grid.x, grid.y)
function gridAt(grid, u, v) {
  const du = u - (grid.cols * grid.L) / 2, dv = v - (grid.rows * grid.L) / 2;
  return { x: grid.x + du - dv, y: grid.y - (du + dv) * ISO };
}
// The ground round the plot: a round of earth that reaches every corner
// of its cells, and a border of grass round that.
function openedPlotSize(open) {
  if (open.plot) return open.plot;
  const g = open.grid, reach = g.L * Math.hypot(g.cols, g.rows) * Math.SQRT1_2 * 1.04;
  const rx = reach, ry = reach * ISO, border = Math.max(12, g.L * 0.18);
  const turf = { rx: rx + border, ry: ry + border * ISO, thick: Math.max(1.5, Math.min(ry * 0.18, g.L * 0.08)) };
  return (open.plot = { x: g.x, y: g.y, rx, ry, turf });
}

// The camera on the grown saplings and their turf, with room for the labels
// and the caption under them (turf.js)
function bedFit() {
  const o = bedOpen;
  if (!o?.grown?.size) return fitView();
  const plot = openedPlotSize(o), g = o.grid, corners = [[0, 0], [g.cols, 0], [g.cols, g.rows], [0, g.rows]].map(([u, v]) => gridAt(g, u * g.L, v * g.L));
  const edge = g.L * 0.12;
  let x0 = Math.min(...corners.map((p) => p.x)) - edge, x1 = Math.max(...corners.map((p) => p.x)) + edge, y1 = -Infinity;
  for (const f of model.ground) {
    const g = f.lie.bed?.group === o.key ? o.grown.get(f.page.path) : null;
    if (!g) continue;
    const b = f.lie.tree.bounds;
    x0 = Math.min(x0, g.foot.x + b.minX * g.k); x1 = Math.max(x1, g.foot.x + b.maxX * g.k); y1 = Math.max(y1, g.foot.y + b.maxY * g.k);
  }
  // Down to the grass's front edge, so the caption stands clear under it
  const y0 = plot.y - plot.turf.ry - plot.turf.thick;
  const fw = free.x1 - free.x0, fh = free.y1 - free.y0, narrow = fw < 520, side = narrow ? 10 : 106, top = 34, bottom = narrow ? 124 : 104;
  const k = clamp(Math.min((fw - side * 2) / Math.max(1, x1 - x0), (fh - top - bottom) / Math.max(1, y1 - y0)), 0.25, 3);
  const slack = Math.max(0, fh - top - bottom - (y1 - y0) * k);
  return centreAt({ x: (x0 + x1) / 2, y: y0 }, (free.x0 + free.x1) / 2, free.y1 - bottom - slack * 0.4, k);
}

// Start or reverse the flight and the growth together, from their current poses.
function moveBed(dir, progress, then = null) {
  const remaining = dir > 0 ? 1 - progress : progress;
  bedFx = { dir, t0: moveStart() - (1 - remaining) * BED_MOVE_MS, then };
  flyTo(dir > 0 ? bedFit : bedBackCam, remaining * BED_MOVE_MS, bedEase);
}

// Opens the stone of group key on the tree shown
function openBed(key) {
  if (!bedTakes() || reshapeFx) return;
  if (bedOpen) {
    if (bedOpen.key === key) {
      if (bedFx?.dir < 0) moveBed(1, bedProgress(moveStart()));
      return;
    }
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
  hidePointsNow();
  for (const n of m.branches) if (n.el) fillPoint(n);
  userMovedCamera = false;
  moveBed(1, 0);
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
  if (!BED_MOVE_MS) { landBed(then); return; }
  moveBed(-1, bedProgress(moveStart()), then);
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
  bedOpen.plot = null;
  return true;
}

// Once a frame: the labels return when the camera and growth land together.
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
  if (p <= 0) landBed(bedFx.then);
}

// ---------- Finding a stone ------------------------------------------------------------------------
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
    // Measured from the stone's start over a whole turn: a stone may take
    // more than half its ring, which a turn either way of it would cut short
    for (const st of ring.stones) if (st.key && (((a - st.a0) % TAU) + TAU) % TAU <= st.a1 - st.a0 + 1e-6) return st.key;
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
// The tree without what lies on the ground or stands by the trunk: its
// fallen branches and saplings, wood, leaves, lines and nodes. For the
// button beside an open page (draw-tree.js)
function standingTree(m) {
  const key = m.poseV ?? 0;
  if (m.standing?.key === key) return m.standing.part;
  let part = m;
  if (m.ground?.length) {
    // Twigs and leaves worked out on the whole tree, as in treeLayers
    const was = model;
    model = m;
    try { for (const n of m.branches) crownOf(n); } finally { model = was; }
    const keep = (n) => !groundRootOf(n, m.info);
    part = { ...m, branches: m.branches.filter(keep), segments: m.segments.filter((s) => keep(s.node ?? s.owner)), ground: [], crownMerge: null, layers: null, standing: null };
    part.allWood = new Path2D();
    for (const n of part.branches) if (n.secPath) part.allWood.addPath(n.secPath);
  }
  m.standing = { key, part };
  return part;
}
// Saplings fs at rest, a of them showing, each with its earth round its foot
const SPROUT_DELAY_MS = 240, SPROUT_GROW_MS = 720;
function drawSprouts(fs, now, a = 1) {
  if (!fs.length || a <= 0 || mode !== "tree") return;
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
function nurseryTurfPose(bed, px, inGarden, p) {
  const plot = openedPlotSize(bedOpen), target = plot.turf, progress = bedEase(p);
  const radius = inGarden ? garden.lawnR : bed.outer + Math.max(bed.pad, 2 * px) * 1.6;
  return {
    x: plot.x * progress, y: plot.y * progress,
    rx: lerp(radius, target.rx, progress), ry: lerp(radius * ISO, target.ry, progress),
    thick: lerp(inGarden ? garden.thick : 0, target.thick, progress), progress, target,
  };
}

// Keep the selected plot in its own place while the main tree, people,
// and other plots recede into the contracting lawn.
function drawTreeLayers(now, m, inGarden) {
  if (mode !== "tree") {
    model = standingTree(m);
    try { drawTree(now, { ground: false, shadow: false, roots: false, bed: false }); } finally { model = m; }
    return;
  }
  const L = treeLayers(m);
  model = m;
  const open = L.up ? bedOpen.key : null, p = open ? bedProgress(now) : 0, px = 1 / cam.k;
  const turf = open ? nurseryTurfPose(m.bed, px, inGarden, p) : null;
  if (turf) drawNurseryTurf(m.bed, turf, px, inGarden);
  const ground = !inGarden, rest = { ground: false, shadow: false, roots: false, bed: false, marks: false };
  const scale = 1 - smooth(0, 0.76, p);
  if (scale > 0.015) {
    const camera = turf ? { ...cam } : null;
    if (camera) {
      const recede = smooth(0.06, 0.57, p), away = bedOpen.a >= 0 ? -1 : 1;
      const x = turf.x + away * turf.rx * 0.29 * recede;
      const y = turf.y + turf.ry * 0.45 * recede;
      cam.x = (camera.x - x) / scale;
      cam.y = (camera.y - y) / scale;
      cam.k = camera.k * scale;
    }
    try {
      if (inGarden && open) drawGardenBack(now, false);
      if (L.main === m) drawTree(now, { ground: ground && !open, roots: ground });
      else {
        drawTree(now, { ground: ground && !open, roots: ground, omitPlot: open, wood: false, marks: false });
        drawSprouts(L.back, now);
        model = L.main;
        drawTree(now, { ...rest, quiet: !!open });
        model = m;
        drawSprouts(L.front, now);
        if (!open) drawTree(now, { ...rest, wood: false, marks: true });
      }
      if (inGarden && open) drawGardenFront(now);
    } finally {
      if (camera) Object.assign(cam, camera);
      model = m;
    }
  }
  if (!open) return;

  worldTransform();
  ctx.globalAlpha = 1;
  drawBed(m, now, px, { only: open });
  drawPlotGround(m, now, px, "back");
  const phase = bedGrowth(p);
  if (phase <= 0) { drawSprouts(L.growing, now); drawPlotGround(m, now, px, "front"); return; }
  const growth = phase < 1 ? plotGrowth(L.growing, phase) : null;
  try {
    model = L.up;
    drawTree(now, { ...rest, growth, quiet: !!growth, marks: !growth });
  } finally { model = m; }
  worldTransform();
  if (growth) for (const f of L.growing) {
    const stage = growth.get(f);
    if (stage.seedLeaves > 0) drawSprout(f, 1, 1 / cam.k, now, 1 - stage.bark, stage.seedLeaves);
  }
  drawPlotGround(m, now, px, "front");
}
