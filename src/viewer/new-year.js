// ---------- Chinese New Year: red pockets, ingots and petals -------------------------------------
// What the plum tree (plum.js) wears while Chinese New Year is on
// (festive.js): a red pocket for each page, a gold ingot for each
// plot, and a few petals falling behind everything. This is the one place
// red is used, and on these alone: a line keeps its own colour, and so does
// the seal of its pages' pockets
// New Year's Day by year. Not from Intl's Chinese calendar, which is a day
// out where the new moon falls near midnight in Beijing (2027 and 2030)
const NEW_YEARS = { 2026: "02-17", 2027: "02-06", 2028: "01-26", 2029: "02-13", 2030: "02-03", 2031: "01-23", 2032: "02-11", 2033: "01-31", 2034: "02-19", 2035: "02-08", 2036: "01-28", 2037: "02-15", 2038: "02-04", 2039: "01-24", 2040: "02-12", 2041: "02-01", 2042: "01-22", 2043: "02-10", 2044: "01-30", 2045: "02-17", 2046: "02-06", 2047: "01-26", 2048: "02-14", 2049: "02-02", 2050: "01-23" };
// Days from New Year's Day to d, by this computer's clock; null for a year
// not in the table. The season runs from two weeks before to the Lantern
// Festival, two weeks after, and never meets Christmas's
function newYearDays(d = new Date()) {
  const at = NEW_YEARS[d.getFullYear()]?.split("-").map(Number);
  return at ? Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), at[0] - 1, at[1])) / 864e5) : null;
}
const inNewYear = (d) => { const n = newYearDays(d); return n != null && Math.abs(n) <= 14; };

// Petals, behind everything, as the snow is (drawSnow, festive.js), fewer and
// turning as they fall. None with reduced motion
function drawPetals(now) {
  if (!petalsK || reduceMotion || mode !== "tree") return;
  const count = Math.round(clamp((W * H) / 60000, 7, 20)), t = now / 1000;
  for (let i = 0; i < count; i++) {
    const rnd = mulberry32(i * 6421 + 29), depth = rnd(), x0 = rnd(), y0 = rnd(), own = rnd();
    const y = ((y0 + (t * (11 + 13 * depth)) / H) % 1) * (H + 30) - 15;
    const x = ((x0 + (t * (4 + 6 * own)) / W) % 1) * (W + 60) - 30 + Math.sin(t * (0.4 + 0.4 * own) + i) * 18;
    const r = 3 + 2.6 * depth, flat = 0.35 + 0.65 * Math.abs(Math.sin(t * (0.7 + 0.6 * own) + i * 2));
    ctx.save();
    ctx.globalAlpha = petalsK * (0.45 + 0.45 * depth) * smooth(-10, 50, y) * (1 - smooth(H - 90, H, y));
    ctx.translate(x, y); ctx.rotate(t * (0.3 + 0.5 * own) + i); ctx.scale(1, flat);
    ctx.fillStyle = col(i % 3 ? "petal" : "petalDeep");
    ctx.beginPath(); ctx.moveTo(0, r); ctx.bezierCurveTo(-r * 1.25, r * 0.2, -r * 0.8, -r * 1.05, 0, -r * 0.72); ctx.bezierCurveTo(r * 0.8, -r * 1.05, r * 1.25, r * 0.2, 0, r); ctx.fill();
    ctx.restore();
  }
}

// ---------- A red pocket ------------------------------------------------------------------------
// A page's node on the plum tree: an envelope hung by a thread where a fir has
// its bauble (drawStops, routes.js), half as wide as POCKET_W and half as tall
// as POCKET_H of a bauble's radius. Red with a gold edge, 福 (good fortune) in
// gold on its front and the seal of its flap in its line's colour, for a page
// the browser opened; its outline alone, the seal a ring, for a pending one
const POCKET_W = 1.28, POCKET_H = 1.72;
function pocketShape(R, grow = 0) {
  const w = Math.max(0, R * POCKET_W + grow), h = Math.max(0, R * POCKET_H + grow), path = new Path2D();
  path.roundRect(-w, -h, w * 2, h * 2, Math.max(0, R * 0.22 + grow));
  return path;
}
// 福 as a round paper cut, in a circle of radius 1: drawn, since not every
// computer has a font for it. Its strokes, FU_LINE wide
const FU_LINE = 0.15;
const fuPath = (() => {
  const p = new Path2D(), rim = 1 - FU_LINE / 2, deg = Math.PI / 180;
  const line = (x0, y0, x1, y1) => { p.moveTo(x0, y0); p.lineTo(x1, y1); }, arc = (from, to) => { p.moveTo(rim * Math.cos(from * deg), rim * Math.sin(from * deg)); p.arc(0, 0, rim, from * deg, to * deg); };
  // How far the circle reaches at x, or at y
  const edge = (v) => Math.sqrt(1 - v * v);
  // Its left side
  arc(103, 156); line(-0.22, edge(0.22), -0.22, 0.42);
  line(-edge(0.25), 0.25, -0.145, 0.25); arc(165, 219); line(-0.54, 0.25, -0.54, -edge(0.54)); line(-0.22, 0.25, -0.22, -edge(0.22));
  // Its right: a stroke, a mouth and a field
  arc(47, 86);
  line(0.05, 0.53, 0.83, 0.53); line(0.05, 0.23, edge(0.23), 0.23); line(0.125, 0.53, 0.125, 0.23); arc(13, 34);
  line(0.05, -0.03, 1, -0.03); line(0.125, -0.03, 0.125, -edge(0.125)); line(0.125, -0.4, edge(0.4), -0.4); line(0.5, -0.03, 0.5, -edge(0.5)); arc(-86, -1);
  return p;
})();
// p: its middle; up: the way its thread goes; ring: the colour of the ring
// round it, in hand or on a traced line, or null; solid: the alpha that lets
// nothing show through it
function drawPocket(p, up, R, px, { colour, opened, solid, ring }) {
  const w = R * POCKET_W, h = R * POCKET_H, faint = ctx.globalAlpha, whole = pocketShape(R), line = Math.max(R * 0.11, 0.7 * px), sealY = R * 0.98, seal = R * 0.27, fu = R * 0.7;
  ctx.save();
  ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(up.y, up.x) - Math.PI / 2);
  ctx.globalAlpha = solid; ctx.fillStyle = col("paper"); ctx.fill(whole);
  ctx.globalAlpha = faint;
  ctx.lineJoin = "round"; ctx.lineCap = "butt";
  const flap = new Path2D();
  flap.moveTo(-w, h * 0.82); flap.quadraticCurveTo(-w * 0.45, sealY, 0, sealY); flap.quadraticCurveTo(w * 0.45, sealY, w, h * 0.82);
  const fortune = (c) => { ctx.save(); ctx.translate(0, -R * 0.5); ctx.scale(fu, fu); ctx.strokeStyle = c; ctx.lineWidth = FU_LINE; ctx.stroke(fuPath); ctx.restore(); };
  if (opened) {
    const body = ctx.createLinearGradient(-w, -h, w, h);
    body.addColorStop(0, col("pocketShade")); body.addColorStop(0.55, col("pocket")); body.addColorStop(1, col("pocketLit"));
    ctx.fillStyle = body; ctx.fill(whole);
    // The flap folded over, its edge gold
    ctx.save();
    ctx.clip(whole);
    const lid = new Path2D(flap); lid.lineTo(w, h); lid.lineTo(-w, h); lid.closePath();
    ctx.fillStyle = col("pocketShade", 0.55); ctx.fill(lid);
    ctx.strokeStyle = col("ingot"); ctx.lineWidth = line; ctx.stroke(flap);
    ctx.restore();
    ctx.strokeStyle = col("ingot"); ctx.lineWidth = line; ctx.stroke(pocketShape(R, -line / 2));
    fortune(col("ingotLit"));
    ctx.fillStyle = col("ingotLit"); ctx.beginPath(); ctx.arc(0, sealY, seal + line * 0.8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(0, sealY, seal, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.strokeStyle = col("pocket"); ctx.lineWidth = NODE_RING * px; ctx.stroke(pocketShape(R, (-NODE_RING / 2) * px));
    ctx.lineWidth = px; ctx.stroke(flap);
    fortune(col("pocket", 0.5));
    ctx.fillStyle = col("paper"); ctx.strokeStyle = colour; ctx.lineWidth = NODE_RING * px;
    ctx.beginPath(); ctx.arc(0, sealY, seal, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  if (ring) { ctx.strokeStyle = ring; ctx.lineWidth = NODE_RING * px; ctx.stroke(pocketShape(R, (NODE_RIM + NODE_RING / 2) * px)); }
  ctx.restore();
}

// ---------- Gold ingots -------------------------------------------------------------------------
// At Chinese New Year a plot's seedlings are one gold ingot where a present
// stands at Christmas (giftsOf, festive.js), as large to the eye as that is:
// small for one page, larger the more there are. As its plot opens it tumbles
// off to one side, for the young trees to grow where it lay
const INGOT_TALL = 0.62, INGOT_WIDE = 1.75;
const ingotWide = (gift) => (gift.wide ??= gift.unit * INGOT_WIDE * ((gift.cols + gift.rows) / 2) ** 0.6);
// Stands the ingots of tree m where each can be seen and pressed: clear of one
// another, one behind the trunk out to its nearer side, since it is lower than
// a present, and one before it a little to the front
function standIngots(gifts, m) {
  if (!gifts.length || !gifts[0].unit) return;
  for (let round = 0; round < 40; round++) {
    let moved = false;
    gifts.forEach((g, i) => gifts.slice(i + 1).forEach((o) => {
      const w = (ingotWide(g) + ingotWide(o)) / 2, wide = w * 0.98, deep = w * 0.7;
      const dx = (o.at.x - g.at.x) / wide || 1e-3, dy = (o.at.y - g.at.y) / deep, d = Math.hypot(dx, dy);
      if (d >= 0.999) return;
      const by = (1 - d) / d / 2;
      g.at.x -= dx * by * wide; g.at.y -= dy * by * deep; o.at.x += dx * by * wide; o.at.y += dy * by * deep;
      moved = true;
    }));
    for (const g of gifts) {
      const { at } = g, w = ingotWide(g), clear = m.rMax * 1.35 + w * 0.5;
      if (Math.abs(at.x) < clear) { if (at.y > 0) at.x = (at.x < 0 ? -1 : 1) * clear; else at.y = Math.min(at.y, -w * 0.24); }
    }
    if (!moved) break;
  }
  gifts.sort((a, b) => b.at.y - a.at.y);
}
// Its outline, for the pointer and the glow
const ingotOutline = (gift) => { const w = ingotWide(gift); return ingotShape(ingotTurn(gift)).outline.map(([x, y]) => [gift.at.x + x * w, gift.at.y + y * w]); };
// An ingot is a solid seen as a present is, from its corner and a little
// above (GIFT_CX, GIFT_CY, festive.js), its length along a present's right
// side but turned to the front, so both ends show, each plot's ingot its own
// way of INGOT_TURNS (level across the page at 45 degrees): a deep boat of gold on a long flat foot, its broad ends swept up, a rolled
// lip, and a low oval round of gold in the middle of its hollow. In shares
// of its length: small flat faces, the farthest first, { p: corners on the
// page, light }. Worked out once a way
const INGOT_TURNS = [14, 22, 30, 38, 52, 60, 68, 76], ingotSolids = new Map();
const ingotTurn = (gift) => INGOT_TURNS[(hash(`turn:${gift.key}`) >>> 3) % INGOT_TURNS.length];
function ingotShape(turn) {
  if (ingotSolids.has(turn)) return ingotSolids.get(turn);
  const way = (turn * Math.PI) / 180;
  const AROUND = 120, faces = [], mix = (u, v, t) => u.map((x, i) => lerp(x, v[i], t)), cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2], norm = (u) => { const l = Math.hypot(...u) || 1; return u.map((x) => x / l); };
  const turned = ([a, b, z]) => [a * Math.cos(way) + b * Math.sin(way), b * Math.cos(way) - a * Math.sin(way), z];
  const page = ([a, b, z]) => [GIFT_CX * (a - b), GIFT_CY * (a + b) + z];
  const eye = norm([-0.59, -0.59, 0.55]), sun = norm([-0.22, -0.58, 0.78]);
  // Polished gold shows what is round it: how bright that is by the way a
  // face sends the eye, in degrees from level towards the viewer, up and over:
  // pale ground, a dark horizon, a soft light before it, dark overhead, and a
  // paler wall behind. Darker off to either side
  const ROUND = [[-180, 0.55], [-90, 0.6], [-50, 0.72], [-15, 0.68], [4, 0.36], [16, 0.42], [42, 0.98], [70, 1.02], [104, 0.42], [120, 0.42], [150, 0.72], [166, 0.66], [180, 0.55]];
  const seen = (at) => { const i = Math.max(1, ROUND.findIndex(([to]) => at <= to)), [a0, v0] = ROUND[i - 1], [a1, v1] = ROUND[i]; return lerp(v0, v1, smooth(a0, a1, at)); };
  const shade = (n) => {
    const k = 2 * dot(n, eye), way = n.map((x, i) => k * x - eye[i]), side = (way[0] - way[1]) * Math.SQRT1_2;
    return 0.9 * seen((Math.atan2(way[2], -(way[0] + way[1]) * Math.SQRT1_2) * 180) / Math.PI) * (1 - 0.38 * side * side) + 0.1 * Math.max(0, dot(n, sun));
  };
  // The rim at turn t, less k all round: a long oval, its broad ends swept up
  const rim = (t, k = 0) => { const c = Math.cos(t), s = Math.sin(t); return [(0.5 - k) * Math.sign(c) * Math.abs(c) ** 0.88, (0.2 - k) * Math.sign(s) * Math.abs(s) ** 0.88, 0.315 + 0.165 * Math.abs(c) ** 2.2]; };
  const foot = (t) => [0.285 * Math.cos(t), 0.12 * Math.sin(t), 0];
  const lathe = (rows, at, dim = () => 1) => {
    for (let j = 0; j < rows; j++) for (let i = 0; i < AROUND; i++) {
      const [t0, t1] = [i, i + 1].map((x) => (x / AROUND) * Math.PI * 2), q = [at(t0, j / rows), at(t1, j / rows), at(t1, (j + 1) / rows), at(t0, (j + 1) / rows)].map(turned);
      const n = norm(cross(q[2].map((x, k) => x - q[0][k]), q[3].map((x, k) => x - q[1][k])));
      if (dot(n, eye) <= 0) continue;
      faces.push({ p: q.map(page), far: -dot(mix(mix(q[0], q[1], 0.5), mix(q[2], q[3], 0.5), 0.5), eye), light: shade(n) * dim((j + 0.5) / rows) });
    }
  };
  // Its side, deep and full, from a long flat foot, in shade where it meets
  // the ground and under the lip
  lathe(24, (t, v) => { const f = foot(t), r = rim(t, 0.007), out = Math.sin((v * Math.PI) / 2) ** 0.95; return [lerp(f[0], r[0], out), lerp(f[1], r[1], out), (r[2] - 0.01) * v]; }, (v) => (0.72 + 0.34 * smooth(0, 0.45, v)) * (1 - 0.5 * smooth(0.91, 1, v)));
  // Its lip, a round bead
  const BEAD = 0.0145;
  lathe(12, (t, v) => { const w = lerp(-0.9, 3.4, v), r = rim(t, BEAD - BEAD * Math.cos(w)); return [r[0], r[1], r[2] + BEAD * Math.sin(w)]; }, () => 1.15);
  // The hollow, sweeping in from the lip to the round
  const HEAP = [0.272, 0.146, 0.318];
  lathe(14, (t, v) => { const r = rim(t, BEAD * 1.9), k = Math.sin((v * Math.PI) / 2); return [lerp(r[0], HEAP[0] * Math.cos(t), v), lerp(r[1], HEAP[1] * Math.sin(t), v), lerp(r[2] - 0.006, HEAP[2] - 0.012, k)]; }, (v) => (0.88 - 0.2 * v) * (1 - 0.4 * smooth(0.82, 1, v)) * (0.75 + 0.25 * smooth(0, 0.12, v)));
  // The round: a low oval, a dark crease where it rises out of the hollow
  lathe(44, (t, v) => { const e = (v * Math.PI) / 2; return [HEAP[0] * Math.cos(t) * Math.cos(e), HEAP[1] * Math.sin(t) * Math.cos(e), HEAP[2] - 0.012 + 0.14 * Math.sin(e)]; }, (v) => 0.55 + 0.5 * smooth(0, 0.16, v));
  faces.sort((a, b) => b.far - a.far);
  // Its outline: the farthest out it goes each way from its middle
  const mid = [0, 0.2], reach = Array.from({ length: 48 }, () => null);
  for (const f of faces) for (const [x, y] of f.p) {
    const i = Math.floor(((Math.atan2(y - mid[1], x - mid[0]) / (Math.PI * 2) + 1) % 1) * reach.length), d = Math.hypot(x - mid[0], y - mid[1]);
    if (!reach[i] || d > reach[i].d) reach[i] = { d, at: [x, y] };
  }
  const solid = { faces, outline: reach.filter(Boolean).map((r) => r.at) };
  ingotSolids.set(turn, solid);
  return solid;
}
// The ingot painted, turned one way, for a palette and a size on the screen: kept, since it
// is thousands of faces, tens of milliseconds' work. So none is painted in a
// move: they are ready before Chinese New Year is switched on (readyIngots),
// and one wanted at another size is shown as it is until that size is painted,
// one at a time while nothing moves. INGOT_BOX: the page it covers, in lengths
const INGOT_BOX = { x: -0.64, y: -0.22, wide: 1.28, tall: 0.92 }, ingotArts = new Map(), ingotsDue = new Map();
let ingotsReady = { m: null, v: -1 }, ingotsSoon = false;
// Twice as large as it is shown, so its edge is smooth
const ingotPx = (size) => 2 ** Math.ceil(Math.log2(clamp(size * 2, 64, 1024)));
function ingotArt(turn, size) {
  const px = ingotPx(size), key = `${turn} ${px}`, had = ingotArts.get(key);
  if (had?.v === paletteV) return had.art;
  const other = [...ingotArts.values()].filter((a) => a.turn === turn && a.v === paletteV).sort((a, b) => b.px - a.px)[0];
  if (!other) return paintIngot(turn, px);
  ingotsDue.set(key, { turn, px });
  paintIngotsSoon();
  return other.art;
}
function paintIngotsSoon() {
  if (ingotsSoon || !ingotsDue.size) return;
  ingotsSoon = true;
  const next = () => {
    ingotsSoon = false;
    if (reshapeFx || camAnim) { ingotsSoon = true; setTimeout(next, 120); return; }
    const [[key, { turn, px }]] = ingotsDue;
    ingotsDue.delete(key);
    if (ingotArts.get(key)?.v !== paletteV) {
      // Read back, so it is painted now and not in the frame that first shows it
      paintIngot(turn, px).getContext("2d").getImageData(0, 0, 1, 1);
      treeNeedsPaint = true;
    }
    paintIngotsSoon();
  };
  if (window.requestIdleCallback) requestIdleCallback(next, { timeout: 400 }); else setTimeout(next, 40);
}
// The ingots tree m would have, painted before Chinese New Year is switched on
function readyIngots(m) {
  if (reshapeFx || camAnim || !m?.ground || (ingotsReady.m === m && ingotsReady.v === paletteV)) return;
  ingotsReady = { m, v: paletteV };
  for (const gift of giftsOf(m, "newYear")) {
    if (!gift.unit) continue;
    const turn = ingotTurn(gift), px = ingotPx(ingotWide(gift) * cam.k * DPR), key = `${turn} ${px}`;
    if (ingotArts.get(key)?.v !== paletteV) ingotsDue.set(key, { turn, px });
  }
  paintIngotsSoon();
}
function paintIngot(turn, px) {
  const key = `${turn} ${px}`, had = ingotArts.get(key);
  const art = had?.art ?? document.createElement("canvas"), g = art.getContext("2d");
  art.width = Math.ceil(INGOT_BOX.wide * px); art.height = Math.ceil(INGOT_BOX.tall * px);
  g.setTransform(px, 0, 0, -px, -INGOT_BOX.x * px, (INGOT_BOX.y + INGOT_BOX.tall) * px);
  g.lineJoin = "round";
  const [edge, deep, gold, lit, glint] = ["ingotEdge", "ingotShade", "ingot", "ingotLit", "ingotGlint"].map((k) => mixRgb(...PAL[k]));
  const blend = (a, b, t) => a.map((v, i) => lerp(v, b[i], clamp(t, 0, 1))), css = (c) => `rgb(${c.map(Math.round).join(",")})`;
  const trace = (f) => { g.beginPath(); f.p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
  const { faces } = ingotShape(turn);
  // Its edge: every face with a line round it, under them all
  g.strokeStyle = css(blend(edge, deep, 0.45)); g.lineWidth = Math.max(0.009, 2.4 / px);
  for (const f of faces) { trace(f); g.stroke(); }
  const TONES = [[0.14, deep], [0.5, gold], [0.76, lit], [1, glint]];
  for (const f of faces) {
    const i = Math.max(1, TONES.findIndex(([at]) => f.light <= at)), [l0, c0] = TONES[i - 1], [l1, c1] = TONES[f.light > 1 ? 3 : i];
    // A hair over its own edge, so no seam shows between two
    g.fillStyle = g.strokeStyle = css(f.light > 1 ? glint : blend(c0, c1, (f.light - l0) / (l1 - l0))); g.lineWidth = 0.7 / px;
    trace(f); g.fill(); g.stroke();
  }
  ingotArts.set(key, { v: paletteV, turn, px, art });
  return art;
}
// One ingot, w long, the middle of its foot at the origin
function drawIngot(turn, w) {
  const { x, y, wide, tall } = INGOT_BOX;
  ctx.save();
  // An image's own way up is the page's, which the tree's measures turn over
  ctx.scale(w, -w); ctx.imageSmoothingQuality = "high";
  ctx.drawImage(ingotArt(turn, w * cam.k * DPR), x, -(y + tall), wide, tall);
  ctx.restore();
}
function drawIngotGift(gift, g, px, open = 0) {
  if (!g || !gift.unit) return;
  const up = smooth(0, 1, g), w = ingotWide(gift), was = ctx.globalAlpha * Math.min(1, up * 1.6), gone = smooth(0.45, 0.9, open), off = smooth(0, 0.8, open), to = hash(`ingot:${gift.key}`) % 2 ? 1 : -1;
  groundPool(gift.at.x, w * 0.46 * up, w * 0.24 * up, 0.4 * (1 - gone) * Math.min(1, up * 1.6), gift.at.y);
  if (gone < 1) {
    ctx.save();
    ctx.globalAlpha = was * (1 - gone);
    // Off to its side, up a little and down again
    ctx.translate(gift.at.x + to * off * w * 0.6, gift.at.y + Math.sin(off * Math.PI) * w * 0.3); ctx.scale(up, up); ctx.rotate(-to * off * 0.8);
    drawIngot(ingotTurn(gift), w);
    ctx.restore();
  }
  if (!open && up >= 1 && gift.key === bedHotKey()) giftGlow(ingotOutline(gift), px);
}
