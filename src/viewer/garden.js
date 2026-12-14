// ---------- The garden: every journey's tree at once --------------------------------------------
// Spec: docs/specs/2026-12-13-garden-design.md
// With more than one journey, every journey's tree stands in a garden seen
// from above at an angle: a grid of square cells, one tree to a cell, each
// user's cells one fenced bed, and between two states of one user a trail
// of stepping stones. The garden view shows it all and a click flies into
// one tree; the tree view is the tree as it always was, its neighbours
// faded round it.
//
// The camera works in the open tree's own coordinates: the journey in
// `role` is the anchor, its foot at (ox, oy) in the garden. So everything
// built for one tree (hit testing, labels, selection, sway, a reshape, the
// ground's cards) goes on working on `model` unchanged. Another tree is
// drawn by putting its model in `model` and moving the camera by the
// difference in places, then putting both back (withTree).
let garden = null;
// Which view of the garden is shown: all of it, or the anchored tree
let gardenView = false;
// The tree a pointer is over, and when the camera's flight out ends
let gardenHot = null, gardenFlight = 0;
let gardenCanvas = null;
const TREE_LABEL = canvas.getAttribute("aria-label");
const GARDEN_LABEL = "Every journey's sitemap, drawn as a tree in a garden: a fenced plot for each user, a stone path between their states";

const gardenTree = (name) => garden?.trees.find((t) => t.role === name) ?? null;
// A point of the garden in the anchored tree's coordinates, and back
const anchorAt = () => { const t = gardenTree(role); return t ? { x: t.ox, y: t.oy } : { x: 0, y: 0 }; };
const relOf = (t) => { const a = anchorAt(); return { x: t.ox - a.x, y: t.oy - a.y }; };
// The garden is drawn on the stage's tree, never docked beside an open page
const gardenShown = () => !!garden && mode === "tree";
// A journey with no pages yet has a cell and a sign over bare ground
const EMPTY_SPAN = { minX: -130, maxX: 130, minY: -46, maxY: 220 };
// The ground is seen from above at an angle: a step along a row goes right
// and back, a step down a column left and forward, the ground's depth half
// its width
const ISO = 0.5;
const isoAt = (u, v) => ({ x: u - v, y: -(u + v) * ISO });
// The four sides of a cell, as row and column steps to its neighbour
const SIDES = { back: [-1, 0], right: [0, 1], front: [1, 0], left: [0, -1] };

// What a journey's tree is built from (buildModel): its own pages and links,
// whether it stands in a garden, and whether a picture pass holds its pots
// back (potNow in model.js). A tree whose key is the same is kept
const treeKey = (name) => JSON.stringify([graph.roles.length > 1, !!liveTaking, graph.nodes.filter((n) => n.role === name && n.type === "page"), (graph.edges ?? []).filter((e) => e.role === name)]);
// Cells and places, from every journey's model. The anchored tree's is
// `model` itself; the others' are kept while their own pages are the same,
// and move into their new shape when they change (reshape.js)
function layoutGarden() {
  if (graph.roles.length < 2) {
    garden = null;
    setGardenView(false);
    renderSigns();
    return;
  }
  const kept = garden?.models ?? new Map(), now = moveStart();
  const models = new Map(), plots = [];
  for (const r of journeyOrder(graph.roles)) {
    const user = journeyUser(r);
    let plot = plots.find((p) => p.user === user);
    if (!plot) plots.push((plot = { user, trees: [], cells: [] }));
    const before = garden?.trees.find((t) => t.role === r.name);
    let m = r.name === role ? model : null, fx = null;
    if (!m) {
      const key = treeKey(r.name), old = kept.get(r.name);
      if (old?.key === key) { m = old; fx = before?.fx ?? null; }
      else {
        m = buildModel(r.name);
        m.key = key;
        // A tree in view that changed moves into its new shape, from the
        // frame on screen if it was already moving
        const from = before?.fx?.last ?? old;
        if (from && !from.empty && !m.empty && RESHAPE_MS) fx = reshapeOf(r.name, from, m, now, before?.fx ?? null);
      }
    }
    models.set(r.name, m);
    plot.trees.push({ role: r.name, user, state: journeyState(r), label: r.label ?? roleLabel(r), blocked: r.status === "blocked", model: m, fx, span: m.empty ? EMPTY_SPAN : m.bounds, plot, alpha: 1, lift: 0, liftV: 0 });
  }
  // One user's trees one after another, laid on the grid back and forth
  // along its rows, so each is next to the one before it: a user's cells
  // always touch
  const trees = plots.flatMap((p) => p.trees);
  const cols = Math.ceil(Math.sqrt(trees.length)), rows = Math.ceil(trees.length / cols);
  const grid = Array.from({ length: rows }, () => Array(cols).fill(null));
  // A cell's side is a little more than the widest tree's half-width
  // either side: a neighbour along a row or a column stands a cell's side
  // across and half of it further back, so crowns meet at most at their
  // rims, the nearer one over the other. And it is more than the tallest
  // tree with what lies round its foot: the tree straight in front of
  // another stands a cell's side down the picture, and its crown stays
  // clear of the other's foot and sign
  const reach = Math.max(...trees.map((t) => Math.max(-t.span.minX, t.span.maxX)));
  const tall = Math.max(...trees.map((t) => t.span.maxY - (t.model.low ?? 0)));
  // The cells only ever grow while the same journeys stand in them, so a
  // tree that shrinks never pulls the whole garden in after it
  const same = garden && garden.trees.length === trees.length && garden.trees.every((t, i) => t.role === trees[i].role);
  const L = Math.max(reach * 1.45 + 60, tall * 1.22, same ? garden.cell : 0), T = L * 0.06;
  trees.forEach((t, i) => {
    const r = Math.floor(i / cols), c = r % 2 ? cols - 1 - (i % cols) : i % cols;
    const cell = { r, c, tree: t, user: t.user };
    grid[r][c] = cell;
    t.cell = cell;
    t.plot.cells.push(cell);
    const foot = isoAt((c + 0.5) * L, (r + 0.5) * L);
    t.ox = foot.x; t.oy = foot.y;
  });
  // The garden is one platform, every tree's cell on it. Each side of a
  // cell: a fence where the next cell is another user's or none, a trail where it
  // is the same user's. Two cells share a side, so a side between two
  // cells is laid once, from the cell behind or to the left of it: one
  // fence between two users, never two
  const fences = [], trails = [];
  for (const row of grid) for (const cell of row) {
    if (!cell) continue;
    const near = (side) => { const [dr, dc] = SIDES[side]; return grid[cell.r + dr]?.[cell.c + dc] ?? null; };
    cell.joined = Object.fromEntries(Object.keys(SIDES).map((s) => [s, near(s)?.user === cell.user]));
    const u0 = cell.c * L, u1 = (cell.c + 1) * L, v0 = cell.r * L, v1 = (cell.r + 1) * L;
    cell.ground = { u0, u1, v0, v1 };
    const ends = { back: [[u0, v0], [u1, v0]], right: [[u1, v0], [u1, v1]], front: [[u1, v1], [u0, v1]], left: [[u0, v1], [u0, v0]] };
    for (const side of Object.keys(SIDES)) {
      const [a, b] = ends[side], depth = (a[0] + b[0] + a[1] + b[1]) / 2 / L;
      const ahead = side === "front" || side === "right";
      if (!ahead && near(side)) continue;
      (cell.joined[side] ? trails : fences).push({ cell, side, a, b, depth });
    }
  }
  const outline = gardenOutline(grid, L);
  // Where the garden reaches, its own ground and every tree's crown and
  // ground with it
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const take = (x, y) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); };
  for (const loop of outline) for (const [u, v] of loop) { const p = isoAt(u, v); take(p.x, p.y - T); }
  for (const t of trees) { take(t.ox + t.span.minX, t.oy + t.span.maxY); take(t.ox + t.span.maxX, t.oy); }
  // Alphas carry over, so a snapshot doesn't flash the trees
  for (const t of trees) { const o = garden?.trees.find((o) => o.role === t.role); t.alpha = o?.alpha ?? 1; t.lift = o?.lift ?? 0; t.liftV = o?.liftV ?? 0; }
  garden = { graph, models, plots, trees, grid, cols, rows, outline, fences, trails, cell: L, thick: T, bounds: { minX, maxX, minY, maxY } };
  if (gardenHot) gardenHot = gardenTree(gardenHot.role);
  renderSigns();
}
// The platform's edge: the cells with a tree and no more, so a grid that
// isn't full leaves no lawn without a tree. Each loop runs round the ground
// the way a cell's sides do (back, right, front, left), one corner where
// the edge turns
function gardenOutline(grid, L) {
  const has = (r, c) => !!grid[r]?.[c], from = new Map();
  grid.forEach((row, r) => row.forEach((cell, c) => {
    if (!cell) return;
    const u0 = c * L, u1 = (c + 1) * L, v0 = r * L, v1 = (r + 1) * L;
    const sides = { back: [[u0, v0], [u1, v0]], right: [[u1, v0], [u1, v1]], front: [[u1, v1], [u0, v1]], left: [[u0, v1], [u0, v0]] };
    for (const [side, [a, b]] of Object.entries(sides)) if (!has(r + SIDES[side][0], c + SIDES[side][1])) from.set(`${a}`, [a, b]);
  }));
  const loops = [];
  while (from.size) {
    const [key, first] = from.entries().next().value, loop = [];
    from.delete(key);
    for (let e = first; e; ) {
      loop.push(e[0]);
      const k = `${e[1]}`;
      e = from.get(k);
      from.delete(k);
    }
    // A corner only where the edge turns
    loops.push(loop.filter((p, i) => {
      const a = loop[(i + loop.length - 1) % loop.length], b = loop[(i + 1) % loop.length];
      return (p[0] - a[0]) * (b[1] - p[1]) !== (p[1] - a[1]) * (b[0] - p[0]);
    }));
  }
  return loops;
}
// A tree is drawn anew when it next comes into the garden (setRole drops
// the one that was open, whose wood still carries the open tree's sway)
const forgetTree = (name) => garden?.models.delete(name);

// The whole garden, in the free area: as fitView does for one tree, with
// no room kept for labels but some under the ground for the plots' names
// What the whole garden's view frames: the garden in the anchored tree's
// units, and the room kept round it in screen pixels
function gardenBox() {
  if (!garden) return model && !model.empty ? treeBox() : null;
  const a = anchorAt(), g = garden.bounds;
  return { b: { minX: g.minX - a.x, maxX: g.maxX - a.x, minY: g.minY - a.y, maxY: g.maxY - a.y }, top: 34, side: free.x1 - free.x0 < 520 ? 8 : 36, bottom: 40 };
}
function gardenFit() {
  if (!garden) return fitView();
  const fw = free.x1 - free.x0, fh = free.y1 - free.y0;
  const { b, top: padTop, side: padSide, bottom: padBottom } = gardenBox();
  const k = clamp(Math.min((fw - padSide * 2) / (b.maxX - b.minX), (fh - padTop - padBottom) / (b.maxY - b.minY)), 0.04, 2.2);
  return centreAt({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 }, (free.x0 + free.x1) / 2, (free.y0 + padTop + free.y1 - padBottom) / 2, k);
}

// The tree under a screen point: the nearest one whose bed or crown is
// there, since it is drawn over the ones behind
function treeAt(sx, sy) {
  if (!gardenShown()) return null;
  const w = toWorld(sx, sy), a = anchorAt(), x = w.x + a.x, y = w.y + a.y;
  // Back to the ground: a point of the picture on the ground is (u, v)
  const u = (x - y / ISO) / 2, v = (-x - y / ISO) / 2;
  for (const t of [...garden.trees].sort((p, q) => (q.cell.r + q.cell.c) - (p.cell.r + p.cell.c))) {
    const g = t.cell.ground;
    if (u >= g.u0 && u <= g.u1 && v >= g.v0 && v <= g.v1) return t;
    if (x >= t.ox + t.span.minX && x <= t.ox + t.span.maxX && y >= t.oy && y <= t.oy + t.span.maxY) return t;
  }
  return null;
}
function setGardenHot(t) {
  if (t === gardenHot) return;
  gardenHot = t;
  stage.classList.toggle("on-tree", !!t);
  for (const b of $("signs").querySelectorAll(".sign.tree")) b.classList.toggle("hot", b.dataset.role === t?.role);
  treeNeedsPaint = true;
}

function setGardenView(on) {
  on = on && !!garden;
  app.dataset.view = on ? "garden" : "tree";
  canvas.setAttribute("aria-label", on ? GARDEN_LABEL : TREE_LABEL);
  if (on === gardenView) return;
  gardenView = on;
  setGardenHot(null);
  if (on) {
    // Nothing on a tree is in hand while the whole garden shows
    setHotSection(null);
    focusSec = null;
    hidePeek();
    if (selected) select(null);
  }
  renderTrail();
  positionTapes();
  noteAddress();
  treeNeedsPaint = true;
}
// Into one tree, flying from where the camera is: a step in the address
function enterTree(name) {
  noteAddress(true);
  keepJourney(name);
  if (name !== role) setRole(name, { keep: true });
  setGardenView(false);
  userMovedCamera = false;
  flyTo(fitView);
}
// Out to the whole garden: a step in the address
function leaveTree() {
  if (!garden) return;
  noteAddress(true);
  setGardenView(true);
  userMovedCamera = false;
  flyTo(gardenFit);
  gardenFlight = performance.now() + (camAnim?.dur ?? 0);
}

// ---------- Drawing ---------------------------------------------------------------------------
// Tree t drawn as if it were the open one: its model in `model`, the camera
// moved by its place. The open tree's own, in the garden view, is the real
// one, or the frame of a reshape under way. At a scale s it is drawn that
// much larger about its own foot, which stays where it stands
function withTree(t, now, fn, s = 1) {
  const m = model, cx = cam.x, cy = cam.y, k = cam.k, host = leafHost;
  const anchored = t.role === role, d = relOf(t);
  model = anchored ? (reshapeFx ? reshapeFrame(now) ?? m : m) : t.fx ? blendFrame(t.fx, now) ?? ((t.fx = null), t.model) : t.model;
  leafHost = anchored ? m : t.model;
  cam.x = (cx - d.x) / s; cam.y = (cy - d.y) / s; cam.k = k * s;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  try { return fn(); } finally { model = m; cam.x = cx; cam.y = cy; cam.k = k; leafHost = host; }
}
// A tree pointed at in the garden view grows a little, on a spring a
// little under critical, so it swells just past its size and settles; and
// back down the same way. Moved on in steps short enough to stay steady
const TREE_LIFT = 0.06;
function liftTree(t, dt) {
  const goal = gardenView && t === gardenHot ? 1 : 0;
  if (reduceMotion) { t.lift = goal; t.liftV = 0; return; }
  for (let left = dt / 1000; left > 0; left -= 0.016) {
    const h = Math.min(left, 0.016);
    t.liftV += (240 * (goal - t.lift) - 21 * t.liftV) * h;
    t.lift += t.liftV * h;
  }
  if (Math.abs(goal - t.lift) > 0.002 || Math.abs(t.liftV) > 0.02) treeNeedsPaint = true;
  else { t.lift = goal; t.liftV = 0; }
}
// How strongly a tree shows: in the garden view all at once, the others a
// little back while one is pointed at; in the tree view the neighbours
// faded, one pointed at a little less
function treeAlphaTarget(t) {
  if (gardenView) return gardenHot && gardenHot !== t ? 0.5 : 1;
  return t === gardenHot ? 0.55 : 0.28;
}
// The ground first, then fences and trees from the back to the front, so a
// nearer one stands over what is behind it. In the tree view the open tree
// is drawn after all of it (draw-tree.js)
function drawGarden(now) {
  const dt = drawGarden.t ? Math.min(now - drawGarden.t, 100) : 16;
  drawGarden.t = now;
  drawGardenGround();
  const items = [
    ...garden.fences.map((f) => ({ depth: f.depth, draw: () => drawFence(f) })),
    ...garden.trees.filter((t) => gardenView || t.role !== role).map((t) => ({ depth: t.cell.r + t.cell.c + 1, draw: () => drawGardenTree(t, now, dt) })),
  ].sort((a, b) => a.depth - b.depth);
  for (const it of items) it.draw();
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
function drawGardenTree(t, now, dt) {
  const goal = treeAlphaTarget(t);
  t.alpha = reduceMotion ? goal : t.alpha + (goal - t.alpha) * Math.min(1, dt / 90);
  if (Math.abs(goal - t.alpha) > 0.004) treeNeedsPaint = true; else t.alpha = goal;
  liftTree(t, dt);
  const shown = t.role === role ? model : t.model;
  if (shown.empty || !treeOnScreen(t)) return;
  const quietTree = () => drawTree(now, { quiet: true, ground: false, roots: false, found: gardenView }), s = 1 + TREE_LIFT * t.lift;
  if (t.alpha >= 0.995) { withTree(t, now, quietTree, s); return; }
  // Faded: drawn whole on a layer, then laid over at its strength, so
  // where its own parts overlap they don't show through each other
  const main = ctx;
  ctx = gardenLayer().getContext("2d");
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, gardenCanvas.width, gardenCanvas.height);
  try { withTree(t, now, quietTree, s); } finally { ctx = main; }
  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = t.alpha;
    ctx.drawImage(gardenCanvas, 0, 0);
  } finally { ctx.restore(); }
}
function gardenLayer() {
  gardenCanvas ??= document.createElement("canvas");
  if (gardenCanvas.width !== canvas.width || gardenCanvas.height !== canvas.height) { gardenCanvas.width = canvas.width; gardenCanvas.height = canvas.height; }
  return gardenCanvas;
}
function treeOnScreen(t) {
  const d = relOf(t), a = toScreen(d.x + t.span.minX, d.y + t.span.maxY), b = toScreen(d.x + t.span.maxX, d.y + t.span.minY);
  return b.x > -40 && a.x < W + 40 && b.y > -40 && a.y < H + 40;
}
