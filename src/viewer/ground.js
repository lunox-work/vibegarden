// ---------- The ground: pages to mend, and pages to plant ------------------------------------------
// Two kinds of page leave the tree and rest on the ground beneath it, each
// with a card (mend.js) that says what puts it back:
// - fallen: a page the garden tried and couldn't open (page.broken, from
//   src/pictures.mjs: sent to sign in, sent elsewhere, an error or no
//   picture) breaks off with everything under it and lies in the grass on
//   the side it grew from. A ragged stub stays on the tree where it joined.
//   Mended, it rises back to its stub (reshape.js carries its foot).
// - in a pot: a page the garden opened by its address and pictured, but
//   that no pictured page links to, so no one can click their way there
//   (src/pictures.mjs, reachOf). It stands in a pot past the fallen
//   branches, in leaf, with every page under it, unless a page under it can
//   be reached. Once a page links to it, it is planted on the tree.
// Ink, bark and slate only: red stays with test results.
// Spec: docs/specs/2026-12-12-ground-design.md

// How far apart two pieces on the ground keep, and how far the first keeps
// from the trunk, both as shares of the trunk's girth past a floor
const GROUND_GAP = 18;

// The pages under n, n first
function offUnder(n) {
  const out = [n];
  for (let i = 0; i < out.length; i++) out.push(...out[i].kids);
  return out;
}

// The pot's height for a crown this size, in the tree's own units
const potHeight = (crown) => clamp(crown * 0.1, 16, 40);

// Lays each piece that left the tree (n.lie, set by buildModel) on the
// ground: fallen ones turned to lie along it, pointing away from the trunk
// and flattened, nearest the trunk on the side they grew from; pots
// standing upright beyond them, on the side with more room. Every point of
// a piece's wood moves with it, so its pages and limbs keep together.
// Returns the pieces' first pages
function settleGround(info, R, limbs, crown) {
  const roots = [...info.values()].filter((n) => n.lie);
  if (!roots.length) return [];
  const potH = potHeight(crown);
  const units = roots.map((f) => {
    const pot = f.lie.kind === "pot";
    snap(f, crown, pot);
    const nodes = offUnder(f), ids = new Set(nodes.map((n) => n.page.id));
    const pts = new Set();
    for (const n of nodes) for (const p of [n.from, n.c1, n.c2, n.pos]) pts.add(p);
    for (const l of limbs) if (ids.has(l.owner.page.id)) for (const p of [l.from, l.c1, l.c2, l.to]) pts.add(p);
    const u = { f, pot, nodes, pts: [...pts], side: f.pos.x >= 0 ? 1 : -1 };
    if (pot) {
      const F = f.from, dy = potH - F.y;
      for (const p of u.pts) p.y += dy;
    } else lieDown(u);
    // A pot keeps room for its cutting's leaves either side
    const xs = u.pts.map((p) => p.x), w = Math.max(potH * 0.8, crown * 0.16);
    u.minX = Math.min(...xs, pot ? f.from.x - w : Infinity);
    u.maxX = Math.max(...xs, pot ? f.from.x + w : -Infinity);
    return u;
  });
  // Side by side, outwards from the trunk: fallen pieces first, the lowest
  // joint nearest, then the pots on whichever side has more room
  const cursor = { 1: R.r * 2.2 + GROUND_GAP, [-1]: R.r * 2.2 + GROUND_GAP };
  const put = (u, side) => {
    const dx = side > 0 ? cursor[1] - u.minX : -cursor[-1] - u.maxX;
    for (const p of u.pts) p.x += dx;
    cursor[side] += u.maxX - u.minX + GROUND_GAP;
  };
  for (const u of units.filter((u) => !u.pot).sort((a, b) => a.f.lie.at.pos.y - b.f.lie.at.pos.y || a.f.page.path.localeCompare(b.f.page.path))) put(u, u.side);
  for (const u of units.filter((u) => u.pot).sort((a, b) => a.f.page.path.localeCompare(b.f.page.path))) put(u, cursor[1] <= cursor[-1] ? 1 : -1);
  return roots;
}

// Turns a fallen piece about its foot so it lies along the ground, pointing
// away from the trunk with its far end lifted a touch, then flattens it to
// a low band of grass, its foot on the ground
function lieDown(u) {
  const F = { ...u.f.from };
  let cx = 0, cy = 0;
  for (const p of u.pts) { cx += p.x; cy += p.y; }
  cx /= u.pts.length; cy /= u.pts.length;
  const turn = (u.side > 0 ? 0.06 : Math.PI - 0.06) - Math.atan2(cy - F.y, cx - F.x);
  const co = Math.cos(turn), si = Math.sin(turn);
  for (const p of u.pts) {
    const x = p.x - F.x, y = p.y - F.y;
    p.x = F.x + x * co - y * si; p.y = F.y + x * si + y * co;
  }
  const ys = u.pts.map((p) => p.y), lo = Math.min(...ys), hi = Math.max(...ys);
  const band = clamp(10 * u.nodes.length, 10, 48), k = Math.min(1, band / (hi - lo || 1));
  for (const p of u.pts) p.y = (p.y - lo) * k + u.f.r * 0.8;
  for (const n of u.nodes) {
    const d = n.endDir, x = d.x * co - d.y * si, y = (d.x * si + d.y * co) * k;
    n.endDir = unitV(x, y);
    n.angle = Math.atan2(n.pos.x - n.from.x, n.pos.y - n.from.y);
  }
}

// On the ground a piece keeps only the last stretch of its stem: a page
// that reached across the crown from Home would otherwise lie as a long
// pole. Leaning up the way it grew, or straight up out of a pot. What grows
// from it keeps its place, and its wood further along grows as much later
// or sooner
function snap(f, crown, upright) {
  const d = unitV(f.pos.x - f.from.x, f.pos.y - f.from.y);
  const up = upright ? unitV(d.x * 0.2, 1) : unitV(d.x * 0.55, d.y * 0.55 + 0.85);
  // A cutting stands tall enough that its leaves clear its pot
  const len = upright ? clamp(crown * 0.34, 50, 130) : Math.min(Math.hypot(f.pos.x - f.from.x, f.pos.y - f.from.y), clamp(crown * 0.18, 34, 64));
  const from = { x: f.pos.x - up.x * len, y: f.pos.y - up.y * len }, side = (hash(f.page.id) % 2 ? 1 : -1) * len * 0.12;
  f.lie.foot = f.from = from;
  f.c1 = { x: from.x + up.x * len * 0.35 - up.y * side, y: from.y + up.y * len * 0.35 + up.x * side };
  f.c2 = { x: from.x + up.x * len * 0.72 - up.y * side * 0.5, y: from.y + up.y * len * 0.72 + up.x * side * 0.5 };
  f.endDir = unitV(f.pos.x - f.c2.x, f.pos.y - f.c2.y);
  f.angle = Math.atan2(f.pos.x - from.x, f.pos.y - from.y);
  const was = f.arc1;
  f.len = curveLen({ from, c1: f.c1, c2: f.c2, to: f.pos });
  f.arc1 = f.arc0 + f.len;
  const shift = f.arc1 - was;
  for (const n of offUnder(f).slice(1)) { n.arc0 += shift; n.arc1 += shift; for (const l of n.limbs) if (!l.shifted) { l.arc0 += shift; l.arc1 += shift; l.shifted = true; } }
}

// The page's piece on the ground, or null for a page on the tree
function groundRootOf(n) {
  for (let k = n; k; k = k.parent ? model.info.get(k.parent.id) : null) if (k.lie) return k;
  return null;
}

// Under the wood: while a sign-in waits for a fallen branch, a line of
// light runs along the grass beneath it
function drawGroundUnder(now, fr, px) {
  if (!model.ground?.length) return;
  ctx.save();
  ctx.lineCap = "round";
  for (const f of model.ground) {
    if (f.lie.kind !== "fallen" || !groundBusy(f)) continue;
    const g = grownOf(f.segment, fr);
    if (!g) continue;
    const xs = offUnder(f).flatMap((n) => [n.pos.x, n.from.x]), y = -2 * px;
    ctx.globalAlpha = smooth(0, 1, g);
    ctx.strokeStyle = col("accent");
    ctx.lineWidth = 1.6 * px;
    if (!reduceMotion) { ctx.setLineDash([5 * px, 5 * px]); ctx.lineDashOffset = (-now / 40) * px; }
    ctx.beginPath();
    ctx.moveTo(Math.min(...xs), y);
    ctx.lineTo(Math.max(...xs), y);
    ctx.stroke();
  }
  ctx.restore();
}

// A ragged end of wood: across a cut of half-width r at p, facing d, with
// teeth of their own lengths, the same each time for the same seed
function groundRagged(path, p, d, r, out, seed) {
  const nx = -d.y, ny = d.x, rnd = mulberry32(seed), teeth = 5;
  path.moveTo(p.x + nx * r, p.y + ny * r);
  for (let i = 0; i <= teeth * 2; i++) {
    const s = 1 - (2 * i) / (teeth * 2), tip = i % 2 ? out * (0.45 + rnd() * 0.75) : out * 0.12 * rnd();
    path.lineTo(p.x + nx * r * s + d.x * tip, p.y + ny * r * s + d.y * tip);
  }
  path.closePath();
}
const stubLen = (f) => Math.max(f.r * 2.4, 6);

// After the wood: a fallen branch's stub on the tree and splinters at its
// foot; a pot round each cutting's foot
function drawGroundOver(fr, px) {
  if (!model.ground?.length) return;
  for (const f of model.ground) {
    const g = grownOf(f.segment, fr);
    if (!g) continue;
    ctx.globalAlpha = smooth(0, 1, g);
    if (f.lie.kind === "pot") { drawPot(f); continue; }
    const at = f.lie.at, d = f.lie.dir, r = Math.max(f.r * 0.85, px * 1.2), len = stubLen(f);
    // The stub: a short tapered stump out of the wood it grew from
    const stub = new Path2D(), nx = -d.y, ny = d.x, end = { x: at.pos.x + d.x * len, y: at.pos.y + d.y * len };
    stub.moveTo(at.pos.x + nx * r, at.pos.y + ny * r);
    stub.lineTo(end.x + nx * r * 0.8, end.y + ny * r * 0.8);
    stub.lineTo(end.x - nx * r * 0.8, end.y - ny * r * 0.8);
    stub.lineTo(at.pos.x - nx * r, at.pos.y - ny * r);
    stub.closePath();
    groundRagged(stub, end, d, r * 0.8, r * 1.3, hash(f.page.id + ":stub"));
    ctx.fillStyle = woodColour(f.r / model.rMax);
    swayed(at, () => ctx.fill(stub));
    // The splinters: the branch's foot, snapped, pointing back down its way
    const foot = f.lie.foot, t = bezTan(f.segment, 0), back = { x: -t.x, y: -t.y };
    const sp = new Path2D();
    groundRagged(sp, foot, back, radAt(f.segment, 0) * (0.35 + 0.65 * g), f.r * 1.6, hash(f.page.id + ":foot"));
    ctx.fillStyle = woodFill(f.segment);
    ctx.fill(sp);
  }
  ctx.globalAlpha = 1;
}

// A slate pot, its rim at the cutting's foot and its base on the ground.
// Lifting out of it to be planted, the cutting leaves the pot fading where
// it stood
function drawPot(f) {
  const h = model.potH, F = f.lie.foot, base = F.y - h, a = ctx.globalAlpha * clamp(1 - Math.abs(base) / h, 0, 1);
  if (a <= 0) return;
  const top = h * 0.62, bottom = h * 0.46, rim = h * 0.22, lip = h * 0.7;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = col("groundShadow", 0.12);
  ctx.beginPath();
  ctx.ellipse(F.x, base, lip * 1.15, h * 0.12, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = col("pot");
  ctx.beginPath();
  ctx.moveTo(F.x - top, F.y - rim);
  ctx.lineTo(F.x + top, F.y - rim);
  ctx.lineTo(F.x + bottom, base);
  ctx.lineTo(F.x - bottom, base);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = col("potRim");
  ctx.beginPath();
  ctx.roundRect(F.x - lip, F.y - rim, lip * 2, rim, rim * 0.25);
  ctx.fill();
  ctx.fillStyle = col("soil");
  ctx.beginPath();
  ctx.ellipse(F.x, F.y, lip * 0.86, rim * 0.32, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
}
