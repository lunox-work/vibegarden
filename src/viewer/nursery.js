// ---------- A stone of the bed, opened --------------------------------------------------------------
// Saplings stand on a paved bed round the trunk's foot, a stone for each
// kind of page (ground.js). A click on a stone, in a
// view where the tree's pages take clicks (a person's view, or the one tree
// of a single journey), opens it, in one scene:
// - the bed turns the short way round until the stone is in front, and in
//   a garden the lens turns with it, so the lawn and the people go round
//   as one. The tree burrows into the ground where it stands, shrinking
//   first into a small tree, soil
//   thrown up round its foot, and the rest of the garden shrinks with it
//   as the camera flies down onto the stone and the lawn contracts round
//   it. The stone's seedlings sink into the soil each in a little burst,
//   and their young trees push up out of the ground in a fenced plot,
//   growing as they come;
// - then their pages get nodes and labels: each grown sapling is a tree
//   like any other.
// Esc, f, the trail, a wheel out past it or a click off the saplings go
// back the same way round: the young trees burrow, the seedlings come
// back up on the bed and the tree pushes up out of the ground as the
// camera pulls out and the bed (and the lens) turns back.
// Spec: docs/specs/2026-12-15-paved-nursery-design.md,
// docs/specs/2026-12-18-burrow-design.md
// The move in (dir 1) or out (dir -1): { dir, t0, then }
let bedFx = null;
// The stone under the pointer or the keyboard: its group's key
let bedHot = null;
const BED_MOVE_MS = reduceMotion ? 0 : 880;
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
// The plot's ground and fence come in the first part of the move, so the
// young trees have somewhere to push up through
const bedGrowth = (p) => clamp((p - 0.12) / 0.5, 0, 1);
// When in the move each thing burrows (the tree, the stone's seedlings) or
// pushes up (the young trees), from and to: see burrowAt
const BURROW = { tree: [0, 0.5], seed: [0.1, 0.34], rise: [0.5, 0.94] };
// The seedlings move to their cells under the ground, between sinking and
// rising
const bedSeat = (p) => smooth(0.34, 0.5, p);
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
  const open = bedOpenOn(m) ? bedOpen : null, p = open ? bedProgress(now) : 0, grow = bedSeat(p);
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
  endPlotTurn();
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
  endPlotTurn();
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
  // In season a plot is its present, or its ingots (festive.js), also where it stands before the trunk
  if (festive) return giftAt(model, w);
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
    // In season on its present
    const gift = festive ? giftsOf(m).find((o) => o.key === b.dataset.key) : null;
    if (gift) at = { x: gift.at.x, y: gift.at.y + giftTall(gift) / 2 };
    if (!at) continue;
    const q = toScreen(at.x, at.y);
    b.style.transform = `translate(${q.x.toFixed(1)}px,${q.y.toFixed(1)}px)`;
  }
}

// A sapling at rest is drawn as a sapling (drawSprout, ground.js), its
// young tree not at all: that comes only as its stone opens and it grows
const isSprout = (n) => !!n && !!saplingOf(n) && !inOpenBed(n);

// How far under the ground something that burrows over [a, b] of the move
// is at progress p, 0 standing to 1 gone (rises: the other way round), and
// how long since it began to move, in progress, whichever way the move
// goes: so soil is thrown up as it starts down and as it breaks the ground
// coming up. At rest it moves no more (age Infinity)
// Going down it gathers speed, as if pulled under; coming up it overshoots
// the ground a little and settles (down a little under 0), and t says how
// far through its part of the move it is
function burrowAt(p, [a, b], rises = false) {
  const t = clamp((p - a) / (b - a), 0, 1), dir = bedFx?.dir ?? 0;
  const down = rises ? 1 - riseEase(t) : t * t * (2.2 - 1.2 * t);
  return { down, t, age: dir > 0 ? p - a : dir < 0 ? b - p : Infinity };
}
const riseEase = (t, c = 1.25) => 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
// The young trees come up one after another, back to front: tree i of n
// in its own part of BURROW.rise
function riseWindow(i, n) {
  const [a, b] = BURROW.rise, lag = n > 1 ? Math.min(0.16, 0.05 * (n - 1)) : 0, at = n > 1 ? (lag * i) / (n - 1) : 0;
  return [a + at, b - lag + at];
}
// Draws what draw() draws k times its size about foot, sunk `down` (in
// world units) into the ground there: moved down and cut off at the
// ground's line through foot (a little above it, unclipped, for a negative
// down), and dx to the side
function sunk(foot, down, draw, dx = 0, k = 1) {
  if (!down && !dx && k === 1) { draw(); return; }
  const { x, y, k: k0 } = cam;
  worldTransform();
  ctx.save();
  if (down > 0) {
    ctx.beginPath();
    ctx.rect(foot.x - 1e5, foot.y, 2e5, 1e5);
    ctx.clip();
  }
  // The foot lands where (foot.x + dx, foot.y - down) is, the tree k
  // times its size about it
  cam.k = k0 * k;
  cam.x = foot.x - (foot.x + dx - x) / k;
  cam.y = foot.y - (foot.y - down - y) / k;
  try { draw(); } finally { cam.x = x; cam.y = y; cam.k = k0; ctx.restore(); worldTransform(); }
}
// A tree t grown g of the way (0 a bare foot, 1 whole), for drawTree's
// growth: its growth front run back down its wood, so it shrinks into its
// foot the way it grew, tips and leaves first, and grows out again the
// same way. Its leaves go as the front passes back under their twigs
function grownTo(t, g) {
  t.arcSpan ??= (() => {
    let lo = Infinity, hi = -Infinity;
    for (const s of t.segments) { lo = Math.min(lo, s.arc0); hi = Math.max(hi, s.arc1); }
    for (const n of t.branches) hi = Math.max(hi, n.crown?.twigsGrown ?? 0);
    return lo < hi ? [lo, hi] : [0, 1];
  })();
  const F = lerp(t.arcSpan[0], t.arcSpan[1], g), stages = new Map(), bare = { front: F, bark: 1, leaves: 1, arcScale: 1 };
  return {
    get(n) {
      if (!n) return bare;
      let st = stages.get(n);
      if (!st) {
        const top = Math.max(n.crown?.twigsGrown ?? 0, n.arc1 + (n.arc1 - n.arc0) * 0.25);
        stages.set(n, (st = { front: F, bark: 1, arcScale: 1, leaves: smooth(n.arc1, top, F) }));
      }
      return st;
    },
  };
}
// A tree as it burrows (t, how far through, 0 whole to 1 gone): first it
// shrinks into a small tree about its foot, its tips and leaves drawing in
// the way they grew (k its size, g its growth), and only then is it pulled
// under, gathering speed (down, of its shrunken height)
const BURROW_K = 0.2;
function burrowShape(t) {
  const k = 1 - (1 - BURROW_K) * smooth(0, 0.62, t), u = clamp((t - 0.48) / 0.52, 0, 1);
  return { k, g: 1 - 0.85 * smooth(0.04, 0.8, t), down: u * u * (2.2 - 1.2 * u) };
}
// A young tree as it pushes up (t, 0 under to 1 whole): a small tree comes
// up through the ground, a little past it and back, and then grows into
// its whole size and crown
function riseShape(t) {
  const back = burrowShape(1 - t);
  return { k: back.k, g: back.g, down: 1 - riseEase(clamp(t / 0.5, 0, 1)) };
}
// A tremble before the tree goes under (t, how far through its burrow),
// dying away as it sinks
const tremble = (t, r) => (reduceMotion ? 0 : Math.sin(t * 38) * r * 0.1 * (1 - smooth(0, 0.22, t)));
// The hole something burrows through, r across at the ground, open while
// it is part way down: dark earth behind, its front lip after (front)
function drawBurrowHole(foot, r, down, front, px) {
  const open = smooth(0, 0.18, down) * (1 - smooth(0.82, 1, down));
  if (open <= 0) return;
  const rx = r * lerp(0.7, 1, open), ry = rx * ISO, was = ctx.globalAlpha;
  ctx.save();
  if (!front) {
    ctx.globalAlpha = was * open;
    ctx.fillStyle = col("soil");
    ctx.beginPath(); ctx.ellipse(foot.x, foot.y, rx * 1.25, ry * 1.25, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = col("plotDark");
    ctx.beginPath(); ctx.ellipse(foot.x, foot.y, rx, ry, 0, 0, TAU); ctx.fill();
  } else {
    // The near half of the rim, in front of the wood going down
    ctx.globalAlpha = was * open;
    ctx.strokeStyle = col("soilLit");
    ctx.lineWidth = Math.max(rx * 0.3, px);
    ctx.lineCap = "round";
    ctx.beginPath(); ctx.ellipse(foot.x, foot.y, rx * 1.1, ry * 1.1, 0, Math.PI * 1.04, Math.PI * 1.96); ctx.stroke();
  }
  ctx.restore();
}
// Soil thrown up from foot by something burrowing: clods flung out and up
// that fall back, and a puff of dust, `size` the height they reach. Each
// clod leaves at its own time in the first `span` of the move and is in
// the air for SPRAY_LIFE of it
const SPRAY_LIFE = 0.3;
function drawSoilSpray(foot, size, age, key, count, span, px) {
  if (!(age >= 0) || age > span + SPRAY_LIFE || reduceMotion) return;
  const was = ctx.globalAlpha, all = span + SPRAY_LIFE, k = age / all;
  ctx.save();
  ctx.globalAlpha = was * 0.22 * (1 - k);
  ctx.fillStyle = col("soilLit");
  const pr = size * lerp(0.35, 1.3, smooth(0, 1, k));
  ctx.beginPath(); ctx.ellipse(foot.x, foot.y + size * 0.12 * k, pr, pr * ISO, 0, 0, TAU); ctx.fill();
  for (let i = 0; i < count; i++) {
    const h = hash(`${key}:${i}`), r1 = (h % 1000) / 1000, r2 = ((h >>> 10) % 1000) / 1000, r3 = ((h >>> 20) % 1000) / 1000, r4 = ((h >>> 5) % 997) / 997;
    const t = (age - r1 * span * 0.7) / SPRAY_LIFE;
    if (t <= 0 || t >= 1) continue;
    const side = r2 * 2 - 1, depth = (r3 - 0.5) * size * 0.9 * ISO;
    const x = foot.x + side * size * 0.85 * t, y = foot.y + depth * t + size * (0.55 + r4 * 0.9) * (2.2 * t - 2.4 * t * t);
    // Each clod swells as it leaves the ground and is thrown less high the
    // later it goes
    const r = Math.max(size * (0.035 + 0.05 * r4), 0.9 * px) * smooth(0, 0.18, t);
    ctx.globalAlpha = was * (1 - smooth(0.72, 0.95, t));
    ctx.fillStyle = col(i % 4 === 3 ? "plotDark" : i % 2 ? "soil" : "plotLit");
    ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.8, r4 * TAU, 0, TAU); ctx.fill();
  }
  ctx.restore();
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
    if (f.lie.kind !== "sapling" || f.segment?.hidden) continue;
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
  const part = (keep) => ({ ...m, branches: m.branches.filter(keep), segments: m.segments.filter((s) => keep(s.node ?? s.owner)), ground: m.ground.filter(keep), crownMerge: null, stillArts: null, layers: null });
  const wooded = (t) => { t.allWood = new Path2D(); for (const n of t.branches) if (n.secPath) t.allWood.addPath(n.secPath); return t; };
  // Of the season they were grown in, which a move changes halfway
  const dress = growing[0] ? { fir: growing[0].lie.tree.fir, plum: growing[0].lie.tree.plum } : null;
  const opened = up.size ? wooded({ ...part((n) => up.has(n)), ...dress }) : null;
  // Each young tree alone too, to push up out of the ground at its own foot
  const each = new Map(growing.map((f) => { const own = new Set(offUnder(f)); return [f, wooded({ ...part((n) => own.has(n)), ...dress })]; }));
  return (m.layers = { key, main: part((n) => !rest.has(n) && !up.has(n)), up: opened, each, back, front, growing });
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
    part = { ...m, branches: m.branches.filter(keep), segments: m.segments.filter((s) => keep(s.node ?? s.owner)), ground: [], crownMerge: null, stillArts: null, layers: null, standing: null };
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
  if (model.season) { ctx.globalAlpha = was * a; drawTurningPlots(fs, now, px); ctx.globalAlpha = was; return; }
  for (const f of fs) {
    ctx.globalAlpha = was * a * (f.fade ?? 1);
    // In season it is a present (festive.js), which stands on no mound
    if (!festive) drawSaplingFoot(f, growth, px);
  }
  for (const f of fs) {
    // Its pages' leaves move on as the tree's do, though only its own show
    let moving = false;
    for (const n of offUnder(f)) if (stepLeaves(n, now, fr)) moving = true;
    if (moving) treeNeedsPaint = true;
    ctx.globalAlpha = was * a * (f.fade ?? 1);
    if (!festive) drawSprout(f, growth, px, now);
  }
  // In season each plot's seedlings are one present (festive.js), drawn
  // with the one of them nearest the front
  if (festive) for (const gift of giftsOf(model)) if (fs.includes(gift.lead)) {
    ctx.globalAlpha = was * a * (gift.lead.fade ?? 1);
    drawPresent(gift, growth, px, now);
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

// The main tree burrows into the lawn where it stands, as the lawn, the
// people and the other plots shrink round it; the open stone's seedlings
// sink into its soil and its young trees push up out of the plot's ground
// (burrowAt). Spec: docs/specs/2026-12-18-burrow-design.md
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
  const scale = 1 - smooth(0.18, 0.52, p);
  if (scale > 0.015) {
    const camera = turf ? { ...cam } : null;
    // The scene shrinks round the trunk's foot, which stays where it
    // stands on the contracting lawn
    if (camera) {
      cam.x = (camera.x - turf.x) / scale;
      cam.y = (camera.y - turf.y) / scale;
      cam.k = camera.k * scale;
    }
    try {
      if (inGarden && open) drawGardenBack(now, false);
      // The tree it is turning from, under it (season-move.js)
      const turning = () => {
        for (const [t, growth] of [[m.twin, m.twin?.foliage], [m.leaving?.tree, m.leaving?.foliage]]) if (t) try { model = treeLayers(t).main; drawTree(now, { ...rest, growth }); } finally { model = m; }
      };
      if (L.main === m && m.foliage) {
        drawTree(now, { ground, roots: ground, wood: false, marks: false });
        turning();
        drawTree(now, { ...rest, marks: true, growth: m.foliage });
      } else if (L.main === m) drawTree(now, { ground: ground && !open, roots: ground });
      else {
        drawTree(now, { ground: ground && !open, roots: ground, omitPlot: open, wood: false, marks: false });
        drawSprouts(L.back, now);
        const R = L.main.root, foot = R.from ?? { x: 0, y: 0 }, b = burrowAt(p, BURROW.tree);
        const tall = Math.max(m.bounds.maxY - foot.y, 1), hole = Math.max(R.r ?? 0, 4) * 2.4;
        worldTransform();
        // It shrinks into a small tree, then is pulled under
        const sh = open ? burrowShape(b.t) : { k: 1, g: 1, down: 0 }, mouth = hole * (0.45 + 0.55 * sh.k);
        if (open) drawBurrowHole(foot, mouth, sh.down, false, 1 / cam.k);
        turning();
        model = L.main;
        if (sh.down < 1) sunk(foot, sh.down * tall * sh.k * 1.06, () => drawTree(now, { ...rest, quiet: !!open, growth: sh.g < 1 ? grownTo(L.main, sh.g) : m.foliage ?? null }), open ? tremble(b.t, hole) : 0, sh.k);
        model = m;
        if (open) {
          drawBurrowHole(foot, mouth, sh.down, true, 1 / cam.k);
          drawSoilSpray(foot, tall * 0.26, b.age, "burrow:tree", 64, BURROW.tree[1] - BURROW.tree[0], 1 / cam.k);
        }
        drawSprouts(L.front, now);
        // The veil a hovered page lays over the rest of the wood is the
        // standing tree's: the saplings' young trees, not drawn at rest,
        // never darken the seedlings over them
        if (!open) {
          const all = m.allWood;
          // Made again with the whole tree's (sections.js), once its
          // pages' wood is known
          if (L.main.woodOf !== all) { L.main.allWood = new Path2D(); for (const n of L.main.branches) if (n.secPath) L.main.allWood.addPath(n.secPath); L.main.woodOf = all; }
          m.allWood = L.main.allWood;
          try { drawTree(now, { ...rest, wood: false, marks: true }); } finally { m.allWood = all; }
        }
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
  const seed = burrowAt(p, BURROW.seed);
  // Back to front, so the nearer stand over the farther
  const plants = [...L.growing].sort((a, b) => b.lie.foot.y - a.lie.foot.y);
  const rises = plants.map((f, i) => ({ f, w: riseWindow(i, plants.length) })).map((o) => ({ ...o, ...burrowAt(p, o.w, true) }));
  // In season their present, unwrapped where it stands (festive.js)
  const gift = festive ? giftsOf(m).find((o) => plants.includes(o.lead)) : null;
  if (gift) drawPresent(gift, 1, px, now, seed.down);
  else if (seed.down < 1) for (const f of plants) {
    // A seedling at rest on its stone, sinking into a little burst of soil,
    // drawing in its leaves as it goes
    const F = f.lie.foot, h = Math.hypot(f.pos.x - F.x, f.pos.y - F.y);
    ctx.save();
    ctx.globalAlpha = 1 - smooth(0.5, 1, seed.down);
    drawSaplingFoot(f, 1, px);
    ctx.restore();
    drawBurrowHole(F, h * 0.24, seed.down, false, px);
    ctx.save();
    ctx.beginPath(); ctx.rect(F.x - 1e5, F.y, 2e5, 1e5); ctx.clip();
    ctx.translate(tremble(seed.t, h * 0.12), -seed.down * h * 1.05);
    drawSprout(f, 1 - 0.3 * seed.down, px, now);
    ctx.restore();
    drawBurrowHole(F, h * 0.24, seed.down, true, px);
    drawSoilSpray(F, h * 0.5, seed.age, `burrow:seed:${f.page.path}`, 12, BURROW.seed[1] - BURROW.seed[0], px);
  }
  if (plotTurn && rises.every((o) => o.t >= 1)) drawPlotTurn(now, () => drawTree(now, { ...rest, marks: true }));
  else if (rises.length && rises.every((o) => o.t >= 1)) {
    try {
      model = L.up;
      drawTree(now, { ...rest, marks: !bedFx, quiet: !!bedFx });
    } finally { model = m; }
    worldTransform();
  } else for (const o of rises) {
    const sh = riseShape(o.t);
    if (sh.down >= 1) continue;
    const f = o.f, F = f.lie.foot, tall = Math.max(f.lie.box.y1 - f.lie.box.y0, 1), hole = Math.max(f.segment.r0 ?? 0, px * 2) * 3 * (0.45 + 0.55 * sh.k);
    worldTransform();
    drawBurrowHole(F, hole, sh.down, false, px);
    model = L.each.get(f);
    // A small tree comes up, then grows to its whole size and crown
    try { sunk(F, sh.down * tall * sh.k * 1.06, () => drawTree(now, { ...rest, quiet: true, growth: sh.g < 1 ? grownTo(model, sh.g) : null }), 0, sh.k); } finally { model = m; }
    drawBurrowHole(F, hole, sh.down, true, px);
    drawSoilSpray(F, tall * 0.26, o.age, `burrow:rise:${f.page.path}`, 28, o.w[1] - o.w[0], px);
  }
  worldTransform();
  drawPlotGround(m, now, px, "front");
}
