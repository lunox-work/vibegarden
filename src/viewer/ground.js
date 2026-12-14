// ---------- The ground: pages to mend, and saplings by the trunk --------------------------------
// Two kinds of page leave the tree and rest on the ground beneath it, each
// with a card (mend.js) that says what puts it back:
// - fallen: a page the garden tried and couldn't open (page.broken, from
//   src/pictures.mjs: sent to sign in, an error or no picture) breaks
//   off with everything under it and lies in the grass on the side it
//   grew from. A ragged stub stays on the tree where it joined.
//   Mended, it rises back to its stub (reshape.js carries its foot).
// - a sapling: a page the garden opened by its address and pictured, but
//   that no pictured page links to, so no one can click their way there
//   (src/pictures.mjs, reachOf). It grows out of the ground close by the
//   trunk, with every page under it, unless a page under it can be
//   reached: a young tree of its own (buildTree's only), drawn small, its
//   first page its trunk. A click on it brings it up close (sapling.js).
//   Once a page links to it, it is planted on the tree.
// Ink, bark and earth only: red stays with test results.
// Spec: docs/specs/2026-12-12-ground-design.md,
// docs/specs/2026-12-14-sapling-design.md

// How far apart two pieces on the ground keep, and how far the first keeps
// from the trunk, both as shares of the trunk's girth past a floor
const GROUND_GAP = 18;

// The pages under n, n first
function offUnder(n) {
  const out = [n];
  for (let i = 0; i < out.length; i++) out.push(...out[i].kids);
  return out;
}

// Where the pieces go round the trunk in a garden, a side at a time: how
// far towards the viewer each turns from straight out to the side, in
// degrees (less than none is a little behind the trunk), and how far out it
// starts, in shares of the nearest. They walk from the trunk's side round
// to its front, so three on one side are an arc and not a stack; never
// straight in front, where the two sides would meet, or far behind, where
// the trunk would hide them. Past the last, the same places again, further
// out and turned a little more
const GROUND_FAN = [[10, 1], [46, 1.14], [76, 1.06], [-22, 1.28]];
// A few saplings are drawn at their own size; more, each smaller, so that
// any number take about the room of SAPLING_ROOM at their own size, never
// under SAPLING_LEAST of it
const SAPLING_ROOM = 12, SAPLING_LEAST = 0.34;
// Past this many, a sapling on the tree shows no node and no label until
// the pointer or the keyboard is on it: its young tree is the button
const SAPLING_QUIET = 8;

// How small a sapling's young tree is drawn by the trunk: about half as
// tall as the trunk for one page, taller for more, never past the crown's
// first fork, and never wider than the trunk is tall
function saplingScale(S, trunk) {
  const H = Math.max(1, S.bounds.maxY), W = Math.max(1, S.bounds.maxX - S.bounds.minX);
  const want = trunk * clamp(0.62 + 0.13 * Math.log2(S.branches.length), 0.62, 0.98);
  return Math.min(want / H, (trunk * 1.25) / W, 0.7);
}

// Lays each piece that left the tree (n.lie, set by buildModel) on the
// ground: fallen ones turned to lie along it, pointing away from the trunk
// and flattened; saplings standing upright, close by the trunk. Every point
// of a fallen piece's wood moves with it, so its pages and limbs keep
// together. Returns the pieces' first pages.
// One tree alone stands on a horizon seen from the side, so its pieces are
// in a row along it: the saplings nearest the trunk, either side in turn,
// then the fallen on the side they grew from. In a garden the ground is a
// lawn seen from above at an angle (garden.js), so they are round the trunk
// on it instead: the saplings close in front of it, the fallen fanned out
// to its sides and towards the viewer (GROUND_FAN), on the side they grew
// from, the lowest joint first. Each keeps the place it rests at
// (lie.rest).
// Many saplings are a nursery, not a forest: they keep to the ground in
// front of the trunk, under the crown's spread, each drawn smaller the more
// there are, and smaller again while they don't all fit; on one tree's
// horizon, past its spread, in rows in front of it
function settleGround(info, R, limbs, crown) {
  const roots = [...info.values()].filter((n) => n.lie);
  if (!roots.length) return [];
  const around = graph.roles.length > 1, trunk = R.pos.y;
  const lying = new Set(roots.flatMap((f) => offUnder(f).map((n) => n.page.id)));
  const room = treeRoom(info, R, limbs, lying);
  const units = roots.map((f) => {
    const side = f.pos.x >= 0 ? 1 : -1;
    if (f.lie.kind === "sapling") {
      const S = f.young;
      delete f.young;
      // Its size alone; how small it is drawn among others, and its room,
      // are worked out below (sized)
      return { f, young: true, side, S, k0: saplingScale(S, trunk) };
    }
    snap(f, crown, false);
    const nodes = offUnder(f), ids = new Set(nodes.map((n) => n.page.id));
    const pts = new Set();
    for (const n of nodes) for (const p of [n.from, n.c1, n.c2, n.pos]) pts.add(p);
    for (const l of limbs) if (ids.has(l.owner.page.id)) for (const p of [l.from, l.c1, l.c2, l.to]) pts.add(p);
    const u = { f, young: false, nodes, pts: [...pts], side };
    if (!around) lieDown(u);
    const xs = u.pts.map((p) => p.x);
    u.minX = Math.min(...xs); u.maxX = Math.max(...xs);
    return u;
  });
  // What a piece takes up where it stands: a sapling's young tree, a fallen
  // piece the grass it lies on
  const boxOf = (u, at) => {
    if (u.young) return { x0: at.x + u.rel.x0, x1: at.x + u.rel.x1, y0: at.y + u.rel.y0, y1: at.y + u.rel.y1 };
    const xs = u.pts.map((p) => p.x), ys = u.pts.map((p) => p.y);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  };
  const placed = [];
  const meets = (a, b, gap) => a.x0 < b.x1 + gap && b.x0 < a.x1 + gap && a.y0 < b.y1 && b.y0 < a.y1;
  const clashGround = (b, gap = GROUND_GAP) => placed.some((o) => meets(o, b, gap));
  // A sapling standing beside the trunk keeps its own trunk clear of the
  // tree's, and its crown clear of the tree's wood and most of its leaves:
  // it grows under the crown, not into it
  const clashTree = (u, at) => {
    const stem = { x0: at.x - u.stemR, x1: at.x + u.stemR, y0: at.y, y1: at.y + u.low }, top = { ...boxOf(u, at), y0: at.y + u.low };
    const near = (b, p, pad) => Math.hypot(Math.max(b.x0 - p.x, 0, p.x - b.x1), Math.max(b.y0 - p.y, 0, p.y - b.y1)) < pad;
    return room.pts.some((p) => near(stem, p, p.trunk ? R.r * 1.35 : 0) || near(top, p, p.trunk ? R.r * 1.1 : p.pad * 0.5));
  };
  const fallen = units.filter((u) => !u.young).sort((a, b) => a.f.lie.at.pos.y - b.f.lie.at.pos.y || a.f.page.path.localeCompare(b.f.page.path));
  const young = units.filter((u) => u.young).sort((a, b) => a.f.page.path.localeCompare(b.f.page.path));
  // The first sapling grows on the side with fewer fallen pieces, the next
  // on the other, and so on
  const count = { 1: 0, [-1]: 0 };
  for (const u of fallen) count[u.side]++;
  const first = count[1] <= count[-1] ? 1 : -1;
  // How far out the saplings may stand: under the crown's spread
  const spread = Math.max(R.r * 5, ...room.pts.filter((p) => !p.trunk).map((p) => Math.abs(p.x))) * 0.8;
  const sized = (u, c) => {
    const S = u.S, k = (u.k = u.k0 * c), b = S.bounds;
    u.rel = { x0: b.minX * k, x1: b.maxX * k, y0: 0, y1: b.maxY * k };
    u.low = S.root.pos.y * 0.5 * k;
    u.stemR = Math.max(S.root.r * 1.8 * k, 1.5);
  };
  // On a garden's lawn: ring by ring out from the trunk's foot, and round
  // each ring from the trunk's side towards the front, each sapling at the
  // first spot where it is clear of those already there, either side in
  // turn. Never behind the trunk. Whether every one is within the spread
  const onLawn = (force) => {
    const boxes = [], from = { 1: 0, [-1]: 0 }, d0 = R.r * 2;
    let side = first, fits = true;
    for (const u of young) {
      const w = u.rel.x1 - u.rel.x0, step = Math.max(w * 0.45, 3);
      const find = (s) => {
        for (let d = Math.max(d0 + u.stemR, from[s] - w); d < spread * 4; d += step) {
          const turns = clamp(Math.round(((Math.PI / 2) * d) / (w * 0.8)), 3, 30);
          for (let i = 0; i <= turns; i++) {
            const tilt = (lerp(12, 86, i / turns) * Math.PI) / 180, turn = s > 0 ? -tilt : Math.PI + tilt;
            const at = { x: Math.cos(turn) * d, y: Math.sin(turn) * d * ISO }, b = boxOf(u, at);
            if (!boxes.some((o) => meets(o, b, GROUND_GAP * 0.25))) return { at, d, b, s };
          }
        }
        return null;
      };
      const a = find(side), o = find(-side), got = !o || (a && a.d <= o.d * 1.18) ? a : o;
      if (!got) return false;
      u.at = got.at; boxes.push(got.b); from[got.s] = got.d;
      if (got.d > spread) { fits = false; if (!force) return false; }
      side = -got.s;
    }
    return fits;
  };
  // On one tree's horizon: side by side outwards from the trunk, as close as
  // each can stand clear of the trunk and the crown's leaves, either side in
  // turn, within the spread. Past it, with rows allowed, a row in front,
  // under the horizon, and another, as in a nursery bed. Whether they all
  // fit in the first row
  const inRows = (rows) => {
    const boxes = [], gap = GROUND_GAP * 0.4;
    let row = 0, y = 0, tall = 0, side = first, inRow = 0, cursor = { 1: R.r * 1.5, [-1]: R.r * 1.5 };
    for (const u of young) {
      let at = null;
      while (!at) {
        for (const s of [side, -side]) {
          let x = s > 0 ? cursor[1] - u.rel.x0 : -cursor[-1] - u.rel.x1;
          if (!row) {
            // Never further in than its own trunk standing clear of the tree's
            x = s > 0 ? Math.max(x, R.r * 1.6 + u.stemR) : Math.min(x, -R.r * 1.6 - u.stemR);
            for (let i = 0; i < 80 && (clashTree(u, { x, y }) || boxes.some((o) => meets(o, boxOf(u, { x, y }), gap))); i++) x += s * 5 * room.F;
          }
          const b = boxOf(u, { x, y });
          // The first in a row always stands, however wide it is
          if (Math.max(Math.abs(b.x0), Math.abs(b.x1)) <= spread || !inRow) { at = { x, y }; side = s; break; }
        }
        if (at) break;
        if (!rows) return false;
        // A row in front: under the last, clear of its tallest
        // A row in front: under the last, clear of its tallest, set half a
        // place along from it, as a nursery bed is planted
        row++; y -= tall + gap * 2; tall = 0; inRow = 0;
        const half = (u.rel.x1 - u.rel.x0) * 0.3;
        cursor = row % 2 ? { 1: half, [-1]: -half } : { 1: 0, [-1]: 0 };
      }
      const b = boxOf(u, at);
      boxes.push(b);
      u.at = at; u.row = row; inRow++;
      tall = Math.max(tall, b.y1 - b.y0);
      cursor[side] = (side > 0 ? b.x1 : -b.x0) + gap;
      side = -side;
    }
    return row === 0;
  };
  // At their own size first, then smaller while they don't all fit; on one
  // tree's horizon, rows in front only once they are half their size
  for (let c = clamp(Math.sqrt(SAPLING_ROOM / Math.max(young.length, 1)), SAPLING_LEAST, 1); young.length; c *= 0.88) {
    for (const u of young) sized(u, c);
    const last = c * 0.88 < SAPLING_LEAST;
    if ((around ? onLawn(last) : inRows(last || c < 0.5)) || last) break;
  }
  for (const u of young) {
    plantSapling(u.f, u.S, u.k, u.at, limbs, info);
    placed.push(u.f.lie.box);
    if (around) u.f.lie.rest = u.at;
  }
  if (around) {
    const fan = { 1: 0, [-1]: 0 }, near = R.r * 2.2 + GROUND_GAP * 1.6;
    for (const u of fallen) {
      const side = u.side, k = fan[side]++, ring = Math.floor(k / GROUND_FAN.length), [deg, far] = GROUND_FAN[k % GROUND_FAN.length];
      const tilt = (Math.min(deg + ring * 13, 78) * Math.PI) / 180, turn = side > 0 ? -tilt : Math.PI + tilt;
      // The ground's depth is half its width, as the garden draws it
      const at = (out) => ({ x: Math.cos(turn) * out, y: Math.sin(turn) * out * ISO });
      let out = near * (far + ring * 0.95), spot = at(out);
      layAt(u, spot, turn);
      // Further out along its way while it would lie over a sapling
      for (let i = 0; i < 60 && clashGround(boxOf(u)); i++) {
        const was = spot;
        out *= 1.08; spot = at(out);
        for (const p of u.pts) { p.x += spot.x - was.x; p.y += spot.y - was.y; }
      }
      placed.push(boxOf(u));
      u.f.lie.rest = spot;
    }
    return roots;
  }
  // The fallen pieces on the horizon beyond the saplings, the lowest joint
  // nearest
  const cursor = { 1: R.r * 2.2 + GROUND_GAP, [-1]: R.r * 2.2 + GROUND_GAP };
  for (const u of young) if (!u.row) { const b = u.f.lie.box; cursor[1] = Math.max(cursor[1], b.x1 + GROUND_GAP * 0.4); cursor[-1] = Math.max(cursor[-1], -b.x0 + GROUND_GAP * 0.4); }
  for (const u of fallen) {
    const side = u.side, dx = side > 0 ? cursor[1] - u.minX : -cursor[-1] - u.maxX;
    for (const p of u.pts) p.x += dx;
    u.minX += dx; u.maxX += dx;
    cursor[side] += u.maxX - u.minX + GROUND_GAP;
  }
  return roots;
}

// Plants a sapling: its own young tree S (buildTree's only), drawn k times
// its size with its foot at `foot`, takes the place of the wood its pages
// grew on the tree: each page's stem, girth and limbs, its twigs and its
// leaves, so up close (sapling.js) it is the same tree, only nearer. Its
// wood grows after the wood it left, as it would have
function plantSapling(f, S, k, foot, limbs, info) {
  const T = (p) => ({ x: foot.x + p.x * k, y: foot.y + p.y * k }), base = f.arc0;
  for (let i = limbs.length - 1; i >= 0; i--) if (S.info.has(limbs[i].owner.page.id)) limbs.splice(i, 1);
  const made = new Map();
  const limbOf = (l) => {
    if (!made.has(l)) made.set(l, { from: T(l.from), c1: T(l.c1), c2: T(l.c2), to: T(l.to), endDir: l.endDir, len: l.len * k, limb: true, owner: info.get(l.owner.page.id), pages: [], r0: l.r0 * k, r1: l.r1 * k, arc0: base + l.arc0 * k, arc1: base + l.arc1 * k, next: [] });
    return made.get(l);
  };
  for (const [id, s] of S.info) {
    const n = info.get(id);
    if (!n) continue;
    Object.assign(n, { from: T(s.from), c1: T(s.c1), c2: T(s.c2), pos: T(s.pos), endDir: s.endDir, angle: s.angle, len: s.len * k, arc0: base + s.arc0 * k, arc1: base + s.arc1 * k, r: s.r * k, tipR: s.tipR * k, limbs: s.limbs.map(limbOf) });
    n.crown = youngCrown(S, s, T, k, base);
  }
  limbs.push(...made.values());
  f.sapRoot = true;
  Object.assign(f.lie, { foot: f.from, tree: S, scale: k, box: { x0: foot.x + S.bounds.minX * k, x1: foot.x + S.bounds.maxX * k, y0: foot.y, y1: foot.y + S.bounds.maxY * k } });
}
// A page's twigs and leaves on a sapling: those of its young tree (worked
// out there, as up close), drawn k times their size
function youngCrown(S, s, T, k, base) {
  if (!s.crown) { const was = model; model = S; try { crownOf(s); } finally { model = was; } }
  const c = s.crown, at = (v) => base + v * k;
  return {
    twigs: c.twigs.map((w) => ({ from: T(w.from), c1: T(w.c1), c2: T(w.c2), to: T(w.to), r0: w.r0 * k, r1: w.r1 * k, len: w.len * k, at: at(w.at), g: w.g })),
    sprigs: c.sprigs.map((sp) => ({ from: T(sp.from), c: T(sp.c), to: T(sp.to), r: sp.r * k, len: sp.len * k, at: at(sp.at), g: sp.g, order: sp.order })),
    leaves: c.leaves.map((l) => { const q = T({ x: l[0], y: l[1] }); return [q.x, q.y, l[2], l[3], l[4] * k, ...l.slice(5)]; }),
    groups: c.groups.map((g) => { const q = T(g); return { x: q.x, y: q.y, dx: g.dx * k, dy: g.dy * k, ...(g.tip ? { tip: true } : {}) }; }),
    twigsGrown: at(c.twigsGrown), full: null, twigPath: null,
  };
}

// Where the wood still on the tree is, and how far its twigs and leaves
// reach round it (leaves.js: crownScale), for keeping the saplings clear: points
// along every stem and limb, each with that reach; the trunk below the crown
// carries no leaves and keeps only its girth's room
function treeRoom(info, R, limbs, lying) {
  const tips = [...info.values()].filter((n) => n.parent && !lying.has(n.page.id));
  let F = 0.75;
  if (tips.length) {
    const x = tips.reduce((s, n) => s + n.pos.x, 0) / tips.length, y = tips.reduce((s, n) => s + n.pos.y, 0) / tips.length;
    F = clamp(Math.max(1, ...tips.map((n) => Math.hypot(n.pos.x - x, n.pos.y - y))) / 175, 0.75, 2);
  }
  const leaf = 46 * F, pts = [];
  const add = (w, trunk) => { for (let i = 0; i <= 8; i++) { const p = bez(w, i / 8); pts.push({ x: p.x, y: p.y, trunk: trunk && i < 5, pad: trunk && i < 5 ? R.r * 1.6 + GROUND_GAP : leaf }); } };
  for (const n of info.values()) if (!lying.has(n.page.id)) add({ from: n.from, c1: n.c1, c2: n.c2, to: n.pos }, n === R);
  for (const l of limbs) if (!lying.has(l.owner.page.id)) add(l, false);
  return { pts, F };
}

// Lays a fallen piece on the garden's lawn with its foot at spot, pointing
// the way `turn` says on the ground: turned about its foot to point
// straight out, pressed flat, so what stood up off it spreads to its sides,
// then turned on the ground and seen as the ground is, its depth half its
// width
function layAt(u, spot, turn) {
  const F = { ...u.f.from };
  let cx = 0, cy = 0;
  for (const p of u.pts) { cx += p.x; cy += p.y; }
  const flat = -Math.atan2(cy / u.pts.length - F.y, cx / u.pts.length - F.x), c0 = Math.cos(flat), s0 = Math.sin(flat), c1 = Math.cos(turn), s1 = Math.sin(turn);
  const across = u.pts.map((p) => (p.x - F.x) * s0 + (p.y - F.y) * c0);
  const band = clamp(16 * u.nodes.length, 16, 70), k = Math.min(1, band / (Math.max(...across) - Math.min(...across) || 1)), lift = u.f.r * 0.5;
  // A point or a direction, from the piece as it grew to the piece as it lies
  const lay = (x, y) => { const along = x * c0 - y * s0, side = (x * s0 + y * c0) * k; return { x: along * c1 - side * s1, y: (along * s1 + side * c1) * ISO }; };
  for (const p of u.pts) { const q = lay(p.x - F.x, p.y - F.y); p.x = spot.x + q.x; p.y = spot.y + q.y + lift; }
  for (const n of u.nodes) {
    const d = lay(n.endDir.x, n.endDir.y);
    n.endDir = unitV(d.x, d.y);
    n.angle = Math.atan2(n.pos.x - n.from.x, n.pos.y - n.from.y);
  }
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

// On the ground a fallen piece keeps only the last stretch of its stem: a
// page that reached across the crown from Home would otherwise lie as a long
// pole. Leaning up the way it grew. What grows from it keeps its place, and
// its wood further along grows as much later or sooner
function snap(f, crown) {
  const d = unitV(f.pos.x - f.from.x, f.pos.y - f.from.y);
  const up = unitV(d.x * 0.55, d.y * 0.55 + 0.85);
  const len = Math.min(Math.hypot(f.pos.x - f.from.x, f.pos.y - f.from.y), clamp(crown * 0.18, 34, 64));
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

// A fallen page's twigs (leaves.js, crownOf) pressed down into the grass:
// each squashed towards its own foot, so they splay along the ground beside
// the wood instead of standing up off it like thorns, and none below the
// horizon (`floor`; on a garden's lawn there is none)
function lieInGrass(twigs, clumps, groups, floor = 0.6) {
  const done = new Set(), press = (p, g) => {
    if (done.has(p)) return;
    done.add(p);
    p.y = Math.max(floor, g.y + (p.y - g.y) * 0.28);
  };
  for (const tw of twigs) for (const p of [tw.from, tw.c1, tw.c2, tw.to]) press(p, groups[tw.g]);
  for (const c of clumps) { press(c, groups[c.g]); c.dir = unitV(c.dir.x, c.dir.y * 0.28); }
  for (const g of groups) g.dy *= 0.28;
}

// The page's piece on the ground, or null for a page on the tree
function groundRootOf(n, info = model.info) {
  for (let k = n; k; k = k.parent ? info.get(k.parent.id) : null) if (k.lie) return k;
  return null;
}
// The sapling a page grows on, or null
const saplingOf = (n) => { const f = n && groundRootOf(n); return f?.lie.kind === "sapling" ? f : null; };

// Under the wood: a soft shadow on the grass under each fallen piece, so it
// rests on the ground rather than floating over it; and while a sign-in
// waits for one, a line of light along the grass beneath it, with a brighter
// stretch running outwards from the trunk (still, with reduced motion)
function drawGroundUnder(now, fr, px) {
  if (!model.ground?.length) return;
  ctx.save();
  drawFurrows(fr, px);
  for (const f of model.ground) {
    if (f.lie.kind === "sapling") { drawSaplingFoot(f, fr, px); continue; }
    const g = grownOf(f.segment, fr);
    if (!g) continue;
    const a = smooth(0, 1, g), pts = offUnder(f).flatMap((n) => [n.pos, n.from]), xs = pts.map((p) => p.x), x0 = Math.min(...xs), x1 = Math.max(...xs);
    // The line under it runs outwards from the trunk: along the horizon,
    // or on a garden's lawn from its foot to its far end
    let from, to;
    if (f.lie.rest) {
      const ys = pts.map((p) => p.y), y0 = Math.min(...ys), y1 = Math.max(...ys), F = f.lie.foot;
      groundPool((x0 + x1) / 2, (x1 - x0) / 2 + f.r * 3, (y1 - y0) * 0.4 + Math.max(f.r * 1.6, 4 * px), 0.16 * a, (y0 + y1) / 2 - f.r * 0.5);
      const far = pts.reduce((m, p) => (Math.hypot(p.x - F.x, p.y - F.y) > Math.hypot(m.x - F.x, m.y - F.y) ? p : m), F);
      from = { x: F.x, y: F.y - f.r - 3 * px }; to = { x: far.x, y: far.y - f.r - 3 * px };
    } else {
      groundPool((x0 + x1) / 2, (x1 - x0) / 2 + f.r * 3, Math.max(f.r * 1.6, 4 * px), 0.16 * a);
      const out = f.pos.x >= 0;
      from = { x: out ? x0 : x1, y: -3 * px }; to = { x: out ? x1 : x0, y: -3 * px };
    }
    if (!groundBusy(f)) continue;
    const at = (t) => ({ x: lerp(from.x, to.x, t), y: lerp(from.y, to.y, t) });
    ctx.globalAlpha = a;
    ctx.lineCap = "round";
    ctx.strokeStyle = col("accent", reduceMotion ? 0.7 : 0.32);
    ctx.lineWidth = 1.4 * px;
    ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke();
    if (reduceMotion) continue;
    // The brighter stretch: a fifth of the line, crossing it every 1.6 s
    const head = ((now % 1600) / 1600) * 1.4, tail = head - 0.28, h = at(head), t = at(tail), h1 = at(Math.min(head, 1)), t1 = at(Math.max(tail, 0));
    if (tail >= 1) continue;
    const glow = ctx.createLinearGradient(t.x, t.y, h.x, h.y);
    glow.addColorStop(0, col("accent", 0)); glow.addColorStop(0.8, col("accent", 0.95)); glow.addColorStop(1, col("accent", 0));
    ctx.strokeStyle = glow;
    ctx.lineWidth = 2.2 * px;
    ctx.lineCap = "butt";
    ctx.beginPath(); ctx.moveTo(t1.x, t1.y); ctx.lineTo(h1.x, h1.y); ctx.stroke();
  }
  ctx.restore();
}
// A soft pool of shade on the ground, centred at x (and at y, off the
// horizon, on a garden's lawn), fading to nothing at its rim, in the tree's
// units
function groundPool(x, rx, ry, a, y = 0) {
  if (a <= 0 || rx <= 0) return;
  ctx.save();
  ctx.translate(x, y); ctx.scale(1, ry / rx);
  const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  for (const [t, k] of [[0, 1], [0.35, 0.7], [0.7, 0.22], [1, 0]]) pool.addColorStop(t, col("groundShadow", a * k));
  ctx.fillStyle = pool;
  ctx.beginPath(); ctx.arc(0, 0, rx, 0, TAU); ctx.fill();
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

// After the wood: a fallen branch's stub on the tree and the snapped end at
// its foot, each bark round a pale, splintered core, as wood breaks
function drawGroundOver(fr, px) {
  if (!model.ground?.length) return;
  for (const f of model.ground) {
    if (f.lie.kind !== "fallen") continue;
    const g = grownOf(f.segment, fr);
    if (!g) continue;
    ctx.globalAlpha = smooth(0, 1, g);
    const at = f.lie.at, d = f.lie.dir, r = Math.max(f.r * 0.85, px * 1.2), len = stubLen(f);
    // The stub: a short tapered stump out of the wood it grew from
    const stub = new Path2D(), core = new Path2D(), nx = -d.y, ny = d.x, end = { x: at.pos.x + d.x * len, y: at.pos.y + d.y * len };
    stub.moveTo(at.pos.x + nx * r, at.pos.y + ny * r);
    stub.lineTo(end.x + nx * r * 0.8, end.y + ny * r * 0.8);
    stub.lineTo(end.x - nx * r * 0.8, end.y - ny * r * 0.8);
    stub.lineTo(at.pos.x - nx * r, at.pos.y - ny * r);
    stub.closePath();
    groundRagged(stub, end, d, r * 0.8, r * 0.7, hash(f.page.id + ":stub"));
    groundRagged(core, end, d, r * 0.5, r * 0.95, hash(f.page.id + ":stub-core"));
    swayed(at, () => {
      ctx.fillStyle = woodColour(f.r / model.rMax);
      ctx.fill(stub);
      ctx.fillStyle = col("faceWood1");
      ctx.fill(core);
    });
    // The snapped foot of the branch, pointing back the way it grew
    const foot = f.lie.foot, t = bezTan(f.segment, 0), back = { x: -t.x, y: -t.y }, fr0 = radAt(f.segment, 0) * (0.35 + 0.65 * g);
    const bark = new Path2D(), pale = new Path2D();
    groundRagged(bark, foot, back, fr0, f.r * 0.75, hash(f.page.id + ":foot"));
    groundRagged(pale, foot, back, fr0 * 0.55, f.r * 1.05, hash(f.page.id + ":foot-core"));
    ctx.fillStyle = woodFill(f.segment);
    ctx.fill(bark);
    ctx.fillStyle = col("faceWood1");
    ctx.fill(pale);
  }
  ctx.globalAlpha = 1;
}

// One tree's saplings in rows in front of its horizon (settleGround) stand
// in furrows: under each row a line of ground, fading at its ends, as the
// horizon does, so a nursery bed reads as ground in front of the tree
function drawFurrows(fr, px) {
  const rows = new Map();
  for (const f of model.ground) {
    if (f.lie.kind !== "sapling" || f.lie.rest || f.lie.foot.y >= 0 || !grownOf(f.segment, fr)) continue;
    const y = Math.round(f.lie.foot.y * 10) / 10, r = rows.get(y) ?? { x0: Infinity, x1: -Infinity };
    r.x0 = Math.min(r.x0, f.lie.box.x0); r.x1 = Math.max(r.x1, f.lie.box.x1);
    rows.set(y, r);
  }
  for (const [y, r] of rows) {
    const pad = (r.x1 - r.x0) * 0.12 + 8 * px, a = r.x0 - pad, b = r.x1 + pad;
    const line = ctx.createLinearGradient(a, 0, b, 0);
    line.addColorStop(0, col("groundLine", 0)); line.addColorStop(0.5, col("groundLine", 0.3)); line.addColorStop(1, col("groundLine", 0));
    ctx.strokeStyle = line; ctx.lineWidth = px;
    ctx.beginPath(); ctx.moveTo(a, y); ctx.lineTo(b, y); ctx.stroke();
  }
}
// Where a sapling comes out of the ground: a soft shadow under its crown,
// cast a little to the left with the sun on the right, and a low mound of
// earth round its foot, lit on the right. Under the pointer (in a view
// where a click brings it up close) the grass under it glows, as under a
// person round the tree
function drawSaplingFoot(f, fr, px) {
  const g = grownOf(f.segment, fr);
  if (!g) return;
  const a = smooth(0, 1, g), F = f.lie.foot, b = f.lie.box, w = (b.x1 - b.x0) / 2, flat = f.lie.rest ? ISO : 0.16, r = Math.max(f.r * 1.2, 1.4 * px);
  const k = Math.max(0, ...offUnder(f).map((n) => n.hov ?? 0));
  if (k > 0.01) {
    const rx = w * 1.15 + 6 * px, ry = Math.max(rx * flat, 5 * px);
    ctx.save();
    ctx.translate(F.x, F.y); ctx.scale(1, ry / rx);
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    glow.addColorStop(0, col("beckon", 0.5 * k)); glow.addColorStop(0.55, col("beckon", 0.22 * k)); glow.addColorStop(1, col("beckon", 0));
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(0, 0, rx, 0, TAU); ctx.fill();
    ctx.restore();
  }
  groundPool(F.x - w * 0.12, w * 0.85, Math.max(w * 0.85 * flat * 0.5, 3 * px), 0.14 * a, F.y);
  groundPool(F.x, r * 4.5, Math.max(r * 4.5 * flat, 2 * px), 0.22 * a, F.y);
  // The mound, a little wider than the foot's flare
  ctx.save();
  ctx.globalAlpha = a;
  const mx = r * 3.4, my = Math.max(r * (f.lie.rest ? 1.5 : 1.1), 1.2 * px);
  const earth = ctx.createLinearGradient(F.x - mx, 0, F.x + mx, 0);
  earth.addColorStop(0, col("soil")); earth.addColorStop(0.62, col("soil")); earth.addColorStop(1, col("soilLit"));
  ctx.fillStyle = earth;
  ctx.beginPath();
  ctx.ellipse(F.x, F.y + my * 0.15, mx, my, 0, 0, Math.PI, false);
  ctx.ellipse(F.x, F.y + my * 0.15, mx, my * 0.45, 0, Math.PI, TAU, false);
  ctx.fill();
  ctx.restore();
}
