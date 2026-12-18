// ---------- The open plot's cells, paths and fence ---------------------------------------------------
// An open stone's saplings grow in a grid of square cells (bedGrown,
// nursery.js), seen from above at an angle as the garden once laid its
// trees: each tree on a square of tilled earth in its own cell, stepping
// stones along the joins between cells, the walk between the trees, and a
// post-and-rail fence round the cells. As the trees grow, the stone's earth
// gives way to the grass, the squares and the stones, and the fence rises.
// The back of the fence is drawn before the trees and its front after them,
// so a tree stands inside it.
// Spec: docs/specs/2026-12-18-fenced-plot-design.md

// The four sides of a cell, as row and column steps to its neighbour
const CELL_SIDES = { back: [-1, 0], right: [0, 1], front: [1, 0], left: [0, -1] };
// How tall the fence stands, its rails' heights, and its posts' spacing, in
// cells; how far in from the cell's edge its earth starts
const PLOT_FENCE = { high: 0.08, rails: [0.74, 0.36], step: 0.125, inset: 0.025 };
const PLOT_SOIL_IN = 0.17;

// The cells' sides: a fence where no cell is next, stones where one is,
// each side once. Worked out once per open plot
function plotSides(grid) {
  if (grid.sides) return grid.sides;
  const L = grid.L, has = (r, c) => grid.cells.some((x) => x.r === r && x.c === c), fences = [], joins = [];
  for (const { r, c } of grid.cells) {
    const u0 = c * L, u1 = (c + 1) * L, v0 = r * L, v1 = (r + 1) * L;
    const ends = { back: [[u0, v0], [u1, v0]], right: [[u1, v0], [u1, v1]], front: [[u1, v1], [u0, v1]], left: [[u0, v1], [u0, v0]] };
    for (const [side, [dr, dc]] of Object.entries(CELL_SIDES)) {
      const near = has(r + dr, c + dc);
      if (!near) fences.push({ r, c, side, a: ends[side][0], b: ends[side][1], front: side === "front" || side === "right" });
      // A join between two cells is laid from the cell behind it or to its left
      else if (side === "front" || side === "right") joins.push({ a: ends[side][0], b: ends[side][1] });
    }
  }
  return (grid.sides = { fences, joins, has });
}

// A fence's posts on the ground (u, v), a little way in from the cells'
// edge, reaching on to meet the next where the edge turns in
function plotPosts(grid, f) {
  if (f.posts) return f.posts;
  const L = grid.L, e = L * PLOT_FENCE.inset, { has } = plotSides(grid);
  const [sr, sc] = CELL_SIDES[f.side], cu = (f.c + 0.5) * L, cv = (f.r + 0.5) * L;
  let [a, b] = [f.a, f.b].map(([u, v]) => {
    const [pr, pc] = CELL_SIDES[sr ? (u < cu ? "left" : "right") : v < cv ? "back" : "front"];
    const on = !has(f.r + pr, f.c + pc) ? -e : has(f.r + sr + pr, f.c + sc + pc) ? e : 0;
    return [u + pc * on - sc * e, v + pr * on - sr * e];
  });
  if (a[0] + a[1] > b[0] + b[1]) [a, b] = [b, a];
  const N = Math.max(3, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / (L * PLOT_FENCE.step)) + 1);
  return (f.posts = Array.from({ length: N }, (_, i) => [lerp(a[0], b[0], i / (N - 1)), lerp(a[1], b[1], i / (N - 1))]));
}

// The stepping stones along a join, a little to either side of it as
// footsteps fall, each its own uneven shape, as points on the ground
function plotStones(grid, j, i) {
  if (j.stones) return j.stones;
  const L = grid.L, rnd = mulberry32(hash(`plot-trail:${i}`)), N = 6, n = 7;
  const [a, b] = [j.a, j.b], du = b[0] - a[0], dv = b[1] - a[1], len = Math.hypot(du, dv) || 1, nu = -dv / len, nv = du / len;
  return (j.stones = Array.from({ length: N }, (_, k) => {
    const f = 0.08 + (0.84 * (k + 0.5 + (rnd() - 0.5) * 0.2)) / N, off = (k % 2 ? 1 : -1) * L * 0.026 + (rnd() - 0.5) * L * 0.014;
    const u = a[0] + du * f + nu * off, v = a[1] + dv * f + nv * off, r = L * (0.036 + rnd() * 0.014), turn = rnd() * TAU;
    return { u, v, r, pts: Array.from({ length: n }, (_, m) => { const th = turn + (m / n) * TAU, rr = r * (0.82 + rnd() * 0.3); return [u + Math.cos(th) * rr, v + Math.sin(th) * rr]; }) };
  }));
}

// How far the plot has come: its ground, and its fence rising after it
const plotShown = (grow) => smooth(0.3, 0.85, grow);
const plotRisen = (grow) => smooth(0.45, 1, grow);

// The open plot of tree m, on the ground: "back" draws the grass's mown
// square, the cells' earth, the stones, the fence's shadow and its back;
// "front" its front. In world coordinates, turned as the bed is (bedA)
function drawPlotGround(m, now, px, pass) {
  const grid = bedOpenOn(m) ? bedOpen.grid : null;
  if (!grid) return;
  const grow = bedGrowE(bedProgress(now)), shown = plotShown(grow);
  if (shown <= 0) return;
  const turn = bedProjection(bedOpen.a - bedA), at = (u, v) => { const p = gridAt(grid, u, v); return turn(p.x, p.y); };
  const sides = plotSides(grid);
  ctx.save();
  ctx.globalAlpha *= shown;
  if (pass === "back") {
    drawPlotLawn(grid, at);
    grid.cells.forEach((cell) => drawPlotSoil(grid, cell, at, px));
    sides.joins.forEach((j, i) => drawPlotStones(grid, j, i, at, px));
    drawPlotFenceShadow(grid, sides.fences, at, plotRisen(grow));
  }
  const rise = plotRisen(grow);
  if (rise > 0) for (const f of sides.fences) if (f.front === (pass === "front")) drawPlotFence(grid, f, at, px, rise);
  ctx.restore();
}

// The cells' ground, a shade lighter than the grass round it, the grass
// trodden there
function drawPlotLawn(grid, at) {
  const p = new Path2D(), L = grid.L;
  for (const { r, c } of grid.cells) {
    const q = [at(c * L, r * L), at((c + 1) * L, r * L), at((c + 1) * L, (r + 1) * L), at(c * L, (r + 1) * L)];
    p.moveTo(q[0].x, q[0].y); for (const s of q.slice(1)) p.lineTo(s.x, s.y); p.closePath();
  }
  ctx.fillStyle = col("lawnLit", 0.32); ctx.fill(p);
}

// A cell's square of tilled earth, a little raised, its side in shade,
// lit from the right, with furrows along it and crumbs of earth
function drawPlotSoil(grid, { r, c }, at, px) {
  const L = grid.L, i = L * PLOT_SOIL_IN, u0 = c * L + i, u1 = (c + 1) * L - i, v0 = r * L + i, v1 = (r + 1) * L - i;
  const q = [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], path = new Path2D();
  path.moveTo(q[0].x, q[0].y); for (const s of q.slice(1)) path.lineTo(s.x, s.y); path.closePath();
  const lip = Math.max(L * 0.012, px * 1.2);
  ctx.save(); ctx.translate(-lip * 0.5, -lip * 1.6); ctx.fillStyle = col("liftShadow", 0.5); ctx.fill(path); ctx.restore();
  ctx.save(); ctx.translate(0, -lip); ctx.fillStyle = col("plotSide"); ctx.fill(path); ctx.restore();
  const xs = q.map((s) => s.x), lo = Math.min(...xs), hi = Math.max(...xs);
  const lit = ctx.createLinearGradient(lo, 0, hi, 0);
  lit.addColorStop(0, col("plot")); lit.addColorStop(0.55, col("plot")); lit.addColorStop(1, col("plotLit"));
  ctx.fillStyle = lit; ctx.fill(path);
  ctx.save();
  ctx.clip(path);
  ctx.lineCap = "round";
  const rows = 4, deep = v1 - v0;
  for (let k = 1; k <= rows; k++) {
    const v = v0 + (deep * k) / (rows + 1), a = at(u0, v), b = at(u1, v);
    ctx.lineWidth = Math.max(deep * 0.04, px * 0.8); ctx.strokeStyle = col("plotDark", 0.5);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.lineWidth = Math.max(deep * 0.022, px * 0.6); ctx.strokeStyle = col("plotLit", 0.4);
    const up = Math.max(deep * 0.03, px * 0.8);
    ctx.beginPath(); ctx.moveTo(a.x, a.y + up); ctx.lineTo(b.x, b.y + up); ctx.stroke();
  }
  const seed = hash(`plot-soil:${r}:${c}`);
  for (let k = 0; k < 16; k++) {
    const h = hash(`${seed}:${k}`), s = at(lerp(u0, u1, (h % 1000) / 1000), lerp(v0, v1, ((h >>> 10) % 1000) / 1000));
    const size = Math.max(deep * (0.01 + ((h >>> 20) % 10) / 600), px * 0.5);
    ctx.fillStyle = col(h & 1 ? "plotLit" : "plotDark", 0.6);
    ctx.beginPath(); ctx.ellipse(s.x, s.y, size, size * 0.7, 0, 0, TAU); ctx.fill();
  }
  ctx.restore();
  ctx.strokeStyle = col("plotEdge"); ctx.lineWidth = px * 0.8; ctx.stroke(path);
}

// Each stone bedded in the grass: shade round it where it sits, its edge
// showing towards the viewer, a flat top lit from the right
function drawPlotStones(grid, j, i, at, px) {
  const thick = grid.L * 0.008;
  ctx.lineJoin = "round";
  for (const s of plotStones(grid, j, i)) {
    const pts = s.pts.map(([u, v]) => at(u, v)), n = pts.length, path = new Path2D();
    const mid = (p, q) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }), m0 = mid(pts[n - 1], pts[0]);
    path.moveTo(m0.x, m0.y);
    pts.forEach((p, k) => { const q = mid(p, pts[(k + 1) % n]); path.quadraticCurveTo(p.x, p.y, q.x, q.y); });
    path.closePath();
    ctx.save();
    ctx.translate(0, -thick);
    ctx.fillStyle = ctx.strokeStyle = col("lawnDark", 0.7); ctx.lineWidth = grid.L * 0.009;
    ctx.fill(path); ctx.stroke(path);
    ctx.fillStyle = col("stoneSide"); ctx.fill(path);
    ctx.restore();
    ctx.fillStyle = col("stone"); ctx.fill(path);
    ctx.strokeStyle = col("stoneEdge"); ctx.lineWidth = 0.8 * px; ctx.stroke(path);
    const c = at(s.u, s.v);
    ctx.save();
    ctx.translate(c.x + s.r * 0.2, c.y + s.r * 0.04); ctx.scale(0.6, 0.6); ctx.translate(-c.x, -c.y);
    ctx.fillStyle = col("stoneLit"); ctx.fill(path);
    ctx.restore();
  }
}

// The light comes from the right and low, so the fence's shadow lies on
// the grass to its left, as one shape, so shadows that cross are no darker
function drawPlotFenceShadow(grid, fences, at, rise) {
  if (rise <= 0) return;
  const L = grid.L, reach = L * PLOT_FENCE.high * 0.85 * rise, p = new Path2D();
  for (const f of fences) plotPosts(grid, f).map(([u, v]) => at(u, v)).forEach((s, i, posts) => {
    p.moveTo(s.x, s.y); p.lineTo(s.x - reach, s.y);
    const q = posts[i - 1];
    if (q) for (const h of PLOT_FENCE.rails) { p.moveTo(q.x - reach * h, q.y); p.lineTo(s.x - reach * h, s.y); }
  });
  ctx.lineCap = "round"; ctx.lineWidth = L * 0.008;
  ctx.strokeStyle = col("lawnDark", 0.6); ctx.stroke(p);
}

// One side's fence, as tall as it has risen: two rails of planks from post
// to post, their face lit where it looks right and in shade where it looks
// left; then the posts over them, square, with a pointed cap
function drawPlotFence(grid, f, at, px, rise) {
  const L = grid.L, h = L * PLOT_FENCE.high * rise, w = Math.max(L * 0.0085, px), plank = Math.max(L * 0.0125, 1.3 * px);
  const posts = plotPosts(grid, f).map(([u, v]) => at(u, v)), lit = f.side === "left" || f.side === "right";
  const each = (fn) => { ctx.beginPath(); posts.forEach(fn); };
  const shape = (...pts) => { pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); };
  const rails = (y) => each((p, i) => {
    const q = posts[i - 1];
    if (!q) return;
    const t = Math.min(0.4, w / Math.max(1e-6, Math.abs(p.x - q.x))), x0 = lerp(q.x, p.x, t), y0 = lerp(q.y, p.y, t), x1 = lerp(p.x, q.x, t), y1 = lerp(p.y, q.y, t);
    for (const k of PLOT_FENCE.rails) { ctx.moveTo(x0, y0 + h * k + y); ctx.lineTo(x1, y1 + h * k + y); }
  });
  ctx.lineCap = "butt";
  ctx.strokeStyle = col(lit ? "fenceLit" : "fence"); ctx.lineWidth = plank; rails(0); ctx.stroke();
  ctx.lineWidth = Math.max(L * 0.0022, 0.6 * px);
  ctx.strokeStyle = col("fenceTop"); rails(plank / 2); ctx.stroke();
  ctx.strokeStyle = col("fenceEdge"); rails(-plank / 2); ctx.stroke();
  each((p) => { ctx.moveTo(p.x + w * 1.4, p.y); ctx.ellipse(p.x - w * 0.6, p.y, w * 2, w * 2 * ISO, 0, 0, TAU); });
  ctx.fillStyle = col("lawnDark", 0.6); ctx.fill();
  const d = w * ISO;
  each((p) => shape([p.x - w, p.y], [p.x, p.y - d], [p.x, p.y - d + h], [p.x - w, p.y + h]));
  ctx.fillStyle = col("fence"); ctx.fill();
  each((p) => {
    shape([p.x, p.y - d], [p.x + w, p.y], [p.x + w, p.y + h], [p.x, p.y - d + h]);
    shape([p.x - w, p.y + h], [p.x, p.y - d + h], [p.x, p.y + h + w]);
  });
  ctx.fillStyle = col("fenceLit"); ctx.fill();
  each((p) => shape([p.x, p.y - d + h], [p.x + w, p.y + h], [p.x, p.y + h + w]));
  ctx.fillStyle = col("fenceTop"); ctx.fill();
}
