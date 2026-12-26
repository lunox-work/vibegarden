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
//   first page its trunk. Saplings stand on a round bed of paving at the
//   trunk's foot, a stone for each kind of page (nurseryGroups); a click
//   opens its stone and they grow where they stand (nursery.js). Once a
//   page links to it, it is planted on the tree.
// Ink, bark, earth and sandstone only: red stays with test results.
// Spec: docs/specs/2026-12-12-ground-design.md,
// docs/architecture.md (Decisions: a page no link leads to),
// docs/specs/2026-12-15-paved-nursery-design.md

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
const SEEDLING_SCALE = 0.65;

// ---------- The paved bed -------------------------------------------------------------------------
// Saplings of a kind stand together on one stone of a round bed of paving
// round the trunk's foot: sign-in pages on one, legal pages on another,
// then by the first part of the path. A stone is never under BED_MIN round
// the trunk, and there are never more than BED_GROUPS: past that the
// smallest go to one stone of other pages
// A stone is never under BED_MIN round the trunk; past BED_GROUPS groups
// the smallest join Other pages; BED_PAD of a ring's depth is the grass
// round each stone, on every side
const BED_MIN = (40 * Math.PI) / 180, BED_GROUPS = 8, BED_PAD = 0.2;
// How far the bed is turned (nursery.js): a stone opened is turned to the
// front. 0 at rest. The stone open: { role, key, name, pages, ids (its
// saplings' pages), a and r (where it is on the bed), lens0 and rest (the
// lens and the camera to go back to), grown (where its saplings stand
// grown, by path) }
let bedA = 0, bedOpen = null;
// Kinds of page, matched by any part of the path, whole or as its start
// before a dash (reset-password is a reset); the first kind wins
const BED_KINDS = [
  ["Sign-in", ["login", "log-in", "signin", "sign-in", "logout", "log-out", "signout", "sign-out", "signup", "sign-up", "register", "reset", "forgot", "verify", "password", "auth", "magic-link", "otp", "callback"]],
  ["Legal", ["terms", "tos", "privacy", "cookies", "imprint", "legal", "gdpr"]],
  ["Help", ["help", "faq", "support", "contact", "docs"]],
  ["Account", ["account", "profile", "settings", "preferences"]],
  ["Errors", ["404", "not-found", "error", "500", "maintenance"]],
];
const bedParts = (path) => path.split("/").filter(Boolean).map((p) => p.toLowerCase().replace(/_/g, "-"));
// The kind a page's path is, or null
function bedKind(path) {
  const parts = bedParts(path);
  for (const [name, words] of BED_KINDS) if (parts.some((p) => words.some((w) => p === w || p.startsWith(`${w}-`)))) return name;
  return null;
}
// What a stone of pages under /part is called: the page at /part's own
// name, else the part in words
function bedName(part) {
  const page = pageNodes(graph).find((n) => n.path === `/${part}`);
  if (page?.label) return page.label;
  const words = part.replace(/[-_]+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : part;
}
// The saplings' first pages' paths, as groups in the bed's order: the kinds
// in BED_KINDS's order, then the rest by the first part of their path, by
// name, then the stone of other pages. { key, name, paths }
function nurseryGroups(paths) {
  const by = new Map();
  for (const path of [...paths].sort()) {
    const kind = bedKind(path), part = bedParts(path)[0] ?? "";
    const key = kind ? `kind:${kind}` : `path:${part}`;
    if (!by.has(key)) by.set(key, { key, name: kind ?? bedName(part), kind: !!kind, paths: [] });
    by.get(key).paths.push(path);
  }
  const kindAt = (g) => BED_KINDS.findIndex(([name]) => `kind:${name}` === g.key);
  const order = (a, b) => (a.kind !== b.kind ? (a.kind ? -1 : 1) : a.kind ? kindAt(a) - kindAt(b) : a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
  let groups = [...by.values()].sort(order);
  if (groups.length > BED_GROUPS) {
    // The smallest go first, a path's before a kind's, the last by name
    const out = new Set([...groups].sort((a, b) => a.paths.length - b.paths.length || (a.kind ? 1 : 0) - (b.kind ? 1 : 0) || order(b, a)).slice(0, groups.length - BED_GROUPS + 1));
    groups = [...groups.filter((g) => !out.has(g)), { key: "other", name: "Other pages", kind: false, paths: [...out].flatMap((g) => g.paths).sort() }];
  }
  return groups.map(({ key, name, paths }) => ({ key, name, paths }));
}
// A point of the bed at angle a round the trunk (0 in front, towards the
// viewer, a quarter turn to the right) and distance r, with the bed turned
// by bedA (nursery.js): seen from above at an angle, as the lawn is
const bedAt = (a, r, turn = bedA) => ({ x: Math.sin(a - turn) * r, y: -Math.cos(a - turn) * r * ISO });

// The room young tree S takes at rest and how tall its trunk stands: those of
// the ordinary leafy tree, also when S is a season's (model.js)
const restOf = (S) => (S.rest ??= { bounds: S.bounds, trunk: S.root.pos.y });
// Reserve room on the bed for each sapling's tree. Its resting seedling
// uses a smaller share of that room.
function saplingScale(S, trunk) {
  const { bounds } = restOf(S), H = Math.max(1, bounds.maxY), W = Math.max(1, bounds.maxX - bounds.minX);
  const want = trunk * clamp(0.62 + 0.13 * Math.log2(S.branches.length), 0.62, 0.98);
  return Math.min(want / H, (trunk * 1.25) / W, 0.7);
}

// Lays each piece that left the tree (n.lie, set by buildModel) on the
// ground: fallen ones turned to lie along it, pointing away from the trunk
// and flattened; saplings standing upright on the paved bed round the
// trunk's foot. Every point of a fallen piece's wood moves with it, so its
// pages and limbs keep together. Returns the pieces' first pages, with the
// bed's stones as .bed.
// The bed is seen from above at an angle, as a garden's lawn is, on one
// tree's horizon too: a centre stone round the trunk, then a ring of
// stones, and a second further out when one won't hold them, one stone
// for each group of saplings (nurseryGroups), the first in front, the next
// either side in turn, plain stones filling the ring behind. Each sapling
// keeps its place on its stone (lie.bed), the same at every visit.
// Many saplings are a nursery, not a forest: each is drawn smaller the more
// there are, and smaller again while the bed would reach past the crown's
// spread. One tree alone has its fallen pieces on the horizon beyond the
// bed; in a garden they are fanned out round it (GROUND_FAN), on the side
// they grew from, the lowest joint first. Each keeps the place it rests at
// (lie.rest)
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
      // Its size alone; how small it is drawn among others is worked out
      // below (sized)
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
  const boxOf = (u) => {
    const xs = u.pts.map((p) => p.x), ys = u.pts.map((p) => p.y);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  };
  const placed = [];
  const meets = (a, b, gap) => a.x0 < b.x1 + gap && b.x0 < a.x1 + gap && a.y0 < b.y1 && b.y0 < a.y1;
  const clashGround = (b, gap = GROUND_GAP) => placed.some((o) => meets(o, b, gap));
  const fallen = units.filter((u) => !u.young).sort((a, b) => a.f.lie.at.pos.y - b.f.lie.at.pos.y || a.f.page.path.localeCompare(b.f.page.path));
  const young = units.filter((u) => u.young).sort((a, b) => a.f.page.path.localeCompare(b.f.page.path));
  // How far out the bed may reach: under the crown's spread
  const spread = Math.max(R.r * 5, ...room.pts.filter((p) => !p.trunk).map((p) => Math.abs(p.x) / (R.wider ?? 1))) * 0.8;
  const sized = (u, c) => {
    const k = (u.k = u.k0 * c), b = restOf(u.S).bounds;
    u.rel = { x0: b.minX * k, x1: b.maxX * k, y0: 0, y1: b.maxY * k };
  };
  let bed = null;
  if (young.length) {
    const groups = nurseryGroups(young.map((u) => u.f.page.path)).map((g) => ({ ...g, units: young.filter((u) => g.paths.includes(u.f.page.path)) }));
    // At their own size first, then smaller while the bed reaches past the
    // crown's spread
    for (let c = clamp(Math.sqrt(SAPLING_ROOM / young.length), SAPLING_LEAST, 1); ; c *= 0.88) {
      for (const u of young) sized(u, c);
      bed = layBed(groups, R);
      if (bed.outer <= spread || c * 0.88 < SAPLING_LEAST) break;
    }
    for (const u of young) {
      const at = bedAt(u.bed.a, u.bed.r, 0), k = u.k * SEEDLING_SCALE;
      plantSapling(u.f, u.S, k, at, limbs, info);
      u.f.lie.bed = { ...u.bed, k };
      u.f.lie.rest = at;
      placed.push(u.f.lie.box);
    }
  }
  const outer = bed ? bed.outer : 0;
  if (around) {
    const fan = { 1: 0, [-1]: 0 }, near = Math.max(R.r * 2.2 + GROUND_GAP * 1.6, outer * 1.12);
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
  } else {
    // The fallen pieces on the horizon beyond the bed, the lowest joint
    // nearest
    const start = Math.max(R.r * 2.2 + GROUND_GAP, outer + GROUND_GAP * 0.6), cursor = { 1: start, [-1]: start };
    for (const u of fallen) {
      const side = u.side, dx = side > 0 ? cursor[1] - u.minX : -cursor[-1] - u.maxX;
      for (const p of u.pts) p.x += dx;
      u.minX += dx; u.maxX += dx;
      cursor[side] += u.maxX - u.minX + GROUND_GAP;
    }
  }
  roots.bed = bed;
  return roots;
}

// The bed for groups of saplings sized as they are (u.rel): its rings and
// their stones, and each sapling's place on its stone (u.bed: a, its angle
// round the trunk, and r, how far out). One ring holds them if it can,
// moved out a little; else a ring takes the groups in order while they go
// round it and the rest go to a ring further out, with bigger stones, both
// moved out as far as they must. Each group's
// stone is as long round as its saplings stand side by side, never under
// BED_MIN. The first group's stone is in front, the next either side in
// turn; what is left of a ring behind is plain stones, or, when little is
// left, shared out among the groups'
function layBed(groups, R) {
  const gap = GROUND_GAP * 0.35, wide = (u) => u.rel.x1 - u.rel.x0;
  const all = groups.flatMap((g) => g.units);
  const t = Math.max(R.r * 2.6, ...all.map((u) => wide(u) * 0.62));
  const pad = t * BED_PAD;
  const need = (g) => g.units.reduce((s, u) => s + wide(u), 0) + gap * (g.units.length + 1) + pad;
  // One ring, moved out a little if it must; else two, moved out as far
  // as they must
  const fill = (count, r0) => {
    const rings = [{ r0, r1: r0 + t, gs: [], used: 0 }, { r0: r0 + t, r1: r0 + t * 2.1, gs: [], used: 0 }].slice(0, count);
    let ring = 0;
    for (const g of groups) {
      for (; ring < rings.length; ring++) {
        const q = rings[ring], a = Math.max(BED_MIN, need(g) / ((q.r0 + q.r1) / 2));
        if (q.used + a <= TAU + 1e-6) { q.gs.push({ g, a }); q.used += a; break; }
      }
      if (ring >= rings.length) return null;
    }
    return rings;
  };
  let r0 = R.r * 2.6, rings = fill(1, r0);
  for (let tries = 0; !rings && tries < 5; tries++) rings = fill(1, (r0 *= 1.1));
  if (!rings) for (r0 = R.r * 2.6; !(rings = fill(2, r0)); ) r0 *= 1.12;
  rings = rings.filter((q) => q.gs.length);
  for (const q of rings) {
    const mid = (q.r0 + q.r1) / 2;
    // A sliver left over is shared out; more is left to the grass
    const left = TAU - q.used;
    if (left < BED_MIN * 0.75) for (const s of q.gs) s.a += left / q.gs.length;
    // The first in front, the next to its right, then its left, and on
    let right = 0, leftAt = 0;
    q.stones = [];
    q.gs.forEach((s, i) => {
      let a0;
      if (!i) { a0 = -s.a / 2; right = s.a / 2; leftAt = -s.a / 2; }
      else if (i % 2) { a0 = right; right += s.a; }
      else { a0 = leftAt - s.a; leftAt -= s.a; }
      q.stones.push({ a0, a1: a0 + s.a, key: s.g.key, name: s.g.name, pages: s.g.units.reduce((n, u) => n + u.S.branches.length, 0) });
      // Its saplings side by side along the stone, by path, in its middle
      const run = s.g.units.reduce((sum, u) => sum + wide(u), 0) + gap * (s.g.units.length - 1);
      let along = -run / 2;
      for (const u of s.g.units) {
        u.bed = { a: a0 + s.a / 2 + (along - u.rel.x0) / mid, r: mid, group: s.g.key };
        along += wide(u) + gap;
      }
    });
  }
  const outer = rings.length ? rings[rings.length - 1].r1 : r0;
  return { centre: r0, pad, rings: rings.map((q) => ({ r0: q.r0, r1: q.r1, stones: q.stones })), outer, groups: groups.map((g) => ({ key: g.key, name: g.name, ids: g.units.map((u) => u.f.page.id) })) };
}

// Plants a sapling: its own young tree S (buildTree's only), drawn k times
// its size with its foot at `foot`, takes the place of the wood its pages
// grew on the tree: each page's stem, girth and limbs, its twigs and its
// leaves, so grown on its stone (nursery.js) it is the same tree, only
// nearer. Its wood grows after the wood it left, as it would have. What
// it made is kept (lie.made) to move and size it again (poseSapling)
function plantSapling(f, S, k, foot, limbs, info, pagesByPath = null) {
  const T = (p) => ({ x: foot.x + p.x * k, y: foot.y + p.y * k }), base = f.arc0;
  const nodeFor = (n) => info.get(pagesByPath?.get(n.page.path)?.id ?? n.page.id);
  const planted = new Set([...S.info.values()].map(nodeFor));
  for (let i = limbs.length - 1; i >= 0; i--) if (planted.has(limbs[i].owner)) limbs.splice(i, 1);
  const made = new Map(), nodes = [];
  const limbOf = (l) => {
    if (!made.has(l)) made.set(l, { from: T(l.from), c1: T(l.c1), c2: T(l.c2), to: T(l.to), endDir: l.endDir, len: l.len * k, limb: true, pole: l.pole, owner: nodeFor(l.owner), pages: [], r0: l.r0 * k, r1: l.r1 * k, arc0: base + l.arc0 * k, arc1: base + l.arc1 * k, next: [] });
    return made.get(l);
  };
  for (const s of S.info.values()) {
    const n = nodeFor(s);
    if (!n) continue;
    Object.assign(n, { from: T(s.from), c1: T(s.c1), c2: T(s.c2), pos: T(s.pos), endDir: s.endDir, angle: s.angle, len: s.len * k, arc0: base + s.arc0 * k, arc1: base + s.arc1 * k, r: s.r * k, tipR: s.tipR * k, limbs: s.limbs.map(limbOf) });
    n.crown = youngCrown(S, s, T, k, base, k);
    nodes.push([n, s]);
  }
  limbs.push(...made.values());
  f.sapRoot = true;
  const { bounds } = restOf(S);
  Object.assign(f.lie, { foot: f.from, tree: S, scale: k, box: { x0: foot.x + bounds.minX * k, x1: foot.x + bounds.maxX * k, y0: foot.y, y1: foot.y + bounds.maxY * k }, made: { nodes, limbs: [...made], k0: k, base }, posed: `${foot.x},${foot.y},${k}` });
}
// A page's twigs and leaves on a sapling: those of its young tree (worked
// out there, as up close), drawn k times their size; their place along the
// wood, for growing in, as when planted (kArc), so a sapling grown on its
// stone is a tree already grown
function youngCrown(S, s, T, k, base, kArc) {
  if (!s.crown) { const was = model; model = S; try { crownOf(s); } finally { model = was; } }
  const c = s.crown, at = (v) => base + v * kArc;
  return {
    twigs: c.twigs.map((w) => ({ from: T(w.from), c1: T(w.c1), c2: T(w.c2), to: T(w.to), r0: w.r0 * k, r1: w.r1 * k, len: w.len * k, at: at(w.at), g: w.g })),
    sprigs: c.sprigs.map((sp) => ({ from: T(sp.from), c: T(sp.c), to: T(sp.to), r: sp.r * k, len: sp.len * k, at: at(sp.at), g: sp.g, order: sp.order, skirt: sp.skirt })),
    leaves: c.leaves.map((l) => { const q = T({ x: l[0], y: l[1] }); return [q.x, q.y, l[2], l[3], l[4] * k, ...l.slice(5)]; }),
    groups: c.groups.map((g) => { const q = T(g); return { x: q.x, y: q.y, dx: g.dx * k, dy: g.dy * k, ...(g.tip ? { tip: true } : {}) }; }),
    twigsGrown: at(c.twigsGrown), full: null, twigPath: null, plan: null,
  };
}
// Moves and sizes a planted sapling where it stands: its foot to `foot`
// and its young tree drawn k times its size, wood, twigs and leaves, in
// place, so everything that holds its points (its segments, its limbs,
// the buttons riding its nodes) moves with it. Its wood keeps its place
// along the way for growing in, as when it was planted. Whether it moved
function poseSapling(f, foot, k, m) {
  const lie = f.lie, made = lie?.made, key = `${foot.x},${foot.y},${k}`;
  if (!made || lie.posed === key) return false;
  lie.posed = key;
  const S = lie.tree, put = (o, p) => { o.x = foot.x + p.x * k; o.y = foot.y + p.y * k; }, T = (p) => ({ x: foot.x + p.x * k, y: foot.y + p.y * k });
  for (const [n, s] of made.nodes) {
    put(n.from, s.from); put(n.c1, s.c1); put(n.c2, s.c2); put(n.pos, s.pos);
    n.r = s.r * k; n.tipR = s.tipR * k;
    n.crown = youngCrown(S, s, T, k, made.base, made.k0);
    const seg = n.segment;
    if (seg) { seg.r0 = n.sapRoot ? n.r * 1.2 : n.r; seg.r1 = n.sapRoot ? Math.min(n.r * 0.92, n.tipR) : n.tipR; }
  }
  for (const [l, w] of made.limbs) {
    put(w.from, l.from); put(w.c1, l.c1); put(w.c2, l.c2); put(w.to, l.to);
    w.r0 = l.r0 * k; w.r1 = l.r1 * k;
  }
  for (const w of [...made.nodes.map(([n]) => n.segment), ...made.limbs.map(([, w]) => w)]) if (w?.grad) Object.assign(w.grad, { x0: w.from.x, y0: w.from.y, x1: w.to.x, y1: w.to.y });
  lie.scale = k;
  lie.box = { x0: foot.x + S.bounds.minX * k, x1: foot.x + S.bounds.maxX * k, y0: foot.y, y1: foot.y + S.bounds.maxY * k };
  if (m) { m.crownMerge = null; m.layers = null; }
  return true;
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
function drawGroundUnder(now, fr, px, growth) {
  if (!model.ground?.length) return;
  ctx.save();
  for (const f of model.ground) {
    // Someone else's page lies where it would, unseen (model.js)
    if (f.segment?.hidden) continue;
    const g = grownOf(f.segment, fr);
    if (f.lie.kind === "sapling") { drawSaplingFoot(f, g, px, growth?.get(f)?.bark ?? 1); continue; }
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
    if (f.lie.kind !== "fallen" || f.segment?.hidden) continue;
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

// The bed under the saplings (settleGround): a plot of tilled earth for
// each group of saplings in the rings round the trunk, laid in the grass,
// seen from above at an angle, turned by bedA. No plot where no sapling
// stands. Each is raised a little, its side in shade under it, lit from
// the right, with furrows running along it, and grass all round it. A
// plot under the pointer or the keyboard, or open, glows warm
// (nursery.js). The code calls a plot a stone
function drawBed(m, now, px, { only = null, omit = null } = {}) {
  const bed = m.bed;
  if (!bed) return;
  const outer = bed.outer, pad = Math.max(bed.pad ?? 0, px * 2);
  ctx.save();
  // One tree has no lawn: a round of grass under the bed, so the grass
  // round the plots is grass there too
  if (!only && !omit && !gardenShown()) {
    ctx.save();
    ctx.globalAlpha *= bed.alpha ?? 1;
    drawBedGrass(bed, pad, px);
    ctx.restore();
  }
  const lit = ctx.createLinearGradient(-outer, 0, outer, 0);
  lit.addColorStop(0, col("plot")); lit.addColorStop(0.55, col("plot")); lit.addColorStop(1, col("plotLit"));
  const hot = bedHotKey(), open = bedOpen?.role === m.role ? bedOpen.key : null, glowK = bedGlow(now);
  const grow = only ? bedGrowE(bedProgress(now)) : 0;
  const plot = grow > 0 ? openedPlotSize(bedOpen) : null;
  const lip = Math.max(pad * lerp(0.16, 0.08, grow), px * lerp(1.4, 0.8, grow));
  for (const ring of bed.rings) for (const st of ring.stones) {
    if (!st.key || st.alpha === 0 || st.key === omit || (only && st.key !== only)) continue;
    ctx.save();
    // An open stone's earth gives way to its plot's cells as its trees
    // grow (fence.js); its outline still takes the pointer
    ctx.globalAlpha *= (st.alpha ?? 1) * (only ? 1 - plotShown(grow) : 1);
    // In season the presents, or ingots, stand on the grass (festive.js): no earth
    // until a plot opens, and the present glows under the pointer, not the ground
    const whole = ctx.globalAlpha;
    ctx.globalAlpha = whole * lerp(seasonEarth(m), 1, smooth(0, 0.45, grow));
    const point = plot ? openedPlotPoints(st, ring, pad, grow, plot) : bedAt;
    const path = stonePath(st.a0, st.a1, ring.r0, ring.r1, pad, point, grow);
    if (only) bed.openPath = path;
    // Its shadow on the grass, then its side, a little below its top (world
    // y is up: below is less)
    ctx.save();
    ctx.translate(-lip * 0.5, -lip * 1.6);
    ctx.fillStyle = col("liftShadow", 0.5); ctx.fill(path);
    ctx.restore();
    ctx.save();
    ctx.translate(0, -lip);
    ctx.fillStyle = col("plotSide"); ctx.fill(path);
    ctx.restore();
    ctx.fillStyle = lit; ctx.fill(path);
    // Furrows along it, each a dark line with its crest lit above it, and
    // crumbs of earth
    ctx.save();
    ctx.clip(path);
    const depth = ring.r1 - ring.r0 - pad, rows = 3, seed = hash(`bed:${st.key}`);
    ctx.lineCap = "round";
    for (let i = 1; i <= rows; i++) {
      const r = ring.r0 + pad / 2 + (depth * i) / (rows + 1), line = new Path2D(), n = Math.max(8, Math.ceil(((st.a1 - st.a0) / TAU) * 120));
      for (let k = 0; k <= n; k++) { const q = point(lerp(st.a0, st.a1, k / n), r); k ? line.lineTo(q.x, q.y) : line.moveTo(q.x, q.y); }
      ctx.lineWidth = Math.max(depth * 0.07, px * 0.8);
      ctx.strokeStyle = col("plotDark", lerp(0.55, 0.17, grow)); ctx.stroke(line);
      ctx.save();
      ctx.translate(0, Math.max(depth * 0.05, px * 0.8));
      ctx.lineWidth = Math.max(depth * 0.04, px * 0.6);
      ctx.strokeStyle = col("plotLit", lerp(0.45, 0.17, grow)); ctx.stroke(line);
      ctx.restore();
    }
    const specks = Math.round(((st.a1 - st.a0) / TAU) * 60);
    for (let i = 0; i < specks; i++) {
      const h = hash(`${seed}:${i}`), q = point(lerp(st.a0, st.a1, (h % 1000) / 1000), lerp(ring.r0 + pad / 2, ring.r1 - pad / 2, ((h >>> 10) % 1000) / 1000));
      const s = Math.max(depth * (0.015 + ((h >>> 20) % 10) / 400), px * 0.5);
      ctx.fillStyle = col(h & 1 ? "plotLit" : "plotDark", 0.6);
      ctx.beginPath(); ctx.ellipse(q.x, q.y, s, s * 0.7, 0, 0, TAU); ctx.fill();
    }
    ctx.restore();
    ctx.strokeStyle = col("plotEdge"); ctx.lineWidth = px * 0.8; ctx.stroke(path);
    ctx.globalAlpha = whole;
    const g = festive && !only ? 0 : (st.key === hot ? 1 : 0) + (st.key === open ? glowK * (1 - grow) : 0);
    if (g > 0) {
      ctx.fillStyle = col("plotGlow", 0.26 * Math.min(1, g)); ctx.fill(path);
      ctx.strokeStyle = col("plotGlow", 0.85 * Math.min(1, g)); ctx.lineWidth = px * 1.6; ctx.stroke(path);
    }
    ctx.restore();
  }
  ctx.restore();
}

// Round the outline as the trees grow, carrying the furrows with the soil.
function openedPlotPoints(st, ring, pad, grow, plot) {
  const depth = ring.r1 - ring.r0 - pad, middle = (st.a0 + st.a1) / 2;
  const project = bedProjection(middle - bedA);
  return (a, r) => {
    const p = bedAt(a, r);
    const across = clamp((a - middle) / ((st.a1 - st.a0 - pad / r) / 2), -1, 1);
    const angle = across * Math.PI / 2, front = (r - ring.r0 - pad / 2) / depth;
    const x = plot.x + Math.sin(angle) * plot.rx;
    const y = plot.y + Math.cos(angle) * plot.ry * (1 - 2 * front);
    const rounded = project(x, y);
    return { x: lerp(p.x, rounded.x, grow), y: lerp(p.y, rounded.y, grow) };
  };
}

// Keep a single lawn as its boundary contracts around the opening plot.
function drawNurseryTurf(bed, pose, px, inGarden) {
  const { x, y, rx, ry, thick, progress, target } = pose;
  const seed = hash(`lawn:${graph.name}`);
  const surface = progress === 1
    ? (target.surface ??= turfShape(rx, ry, thick, mulberry32(seed)))
    : turfShape(rx, ry, thick, mulberry32(seed));
  const soft = inGarden ? 0 : 1 - progress;
  const change = smooth(0.05, 0.78, progress);
  ctx.save();
  worldTransform();
  ctx.translate(x, y);
  drawTurfSurface(surface, soft);
  if (inGarden && change < 1) {
    const lawn = lawnOf();
    ctx.save();
    ctx.scale(rx / lawn.rx, ry / lawn.ry);
    ctx.globalAlpha *= 1 - change;
    drawLawnDetails(lawn, px);
    ctx.restore();
  }
  const size = inGarden ? target.ry * 0.095 : lerp(bed.pad * 0.7, target.ry * 0.095, progress);
  const blades = progress === 1
    ? (target.blades ??= bedGrassBlades(rx, ry, size))
    : bedGrassBlades(rx, ry, size);
  ctx.globalAlpha = inGarden ? change : 1;
  for (let i = 0; i < blades.length; i++) {
    ctx.fillStyle = col(`grass${i}`);
    ctx.fill(blades[i]);
  }
  ctx.globalAlpha = 1 - soft;
  ctx.strokeStyle = col("bedLip"); ctx.lineWidth = 1.2 * px; ctx.stroke(surface.top);
  ctx.restore();
}

// The round of grass under one tree's bed: the lawn's greens, its edge
// soft on the paper, short tufts scattered over it (most go under stones)
function drawBedGrass(bed, pad, px) {
  const R = bed.outer + pad * 1.6;
  ctx.save();
  ctx.scale(1, ISO);
  const fill = ctx.createRadialGradient(0, 0, R * 0.55, 0, 0, R);
  fill.addColorStop(0, col("bedTop")); fill.addColorStop(0.82, col("bedTop", 0.9)); fill.addColorStop(1, col("bedTop", 0));
  ctx.fillStyle = fill;
  ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
  ctx.restore();
  const size = pad * 0.7;
  if (size * cam.k < 2.5) return;
  const blades = bedGrassBlades(R, R * ISO, size);
  for (let i = 0; i < 4; i++) { ctx.fillStyle = col(`grass${i}`); ctx.fill(blades[i]); }
}
function bedGrassBlades(rx, ry, size) {
  const blades = [new Path2D(), new Path2D(), new Path2D(), new Path2D()], w = size * 0.08;
  for (let i = 0; i < 90; i++) {
    const h = hash(`grass:${i}`), a = ((h % 997) / 997) * TAU, r = Math.sqrt(((h >>> 10) % 991) / 991) * 0.9;
    const x = Math.sin(a) * r * rx, y = -Math.cos(a) * r * ry;
    for (let b = 0; b < 3; b++) {
      const lean = (((h >>> (b * 3)) % 7) - 3) * size * 0.08, hh = size * (0.55 + (((h >>> (b * 4 + 5)) % 5) / 10)), bx = x + (b - 1) * size * 0.16;
      const p = blades[(h + b) % 4];
      p.moveTo(bx - w, y);
      p.quadraticCurveTo(bx - w + lean * 0.15, y + hh * 0.6, bx + lean, y + hh);
      p.quadraticCurveTo(bx + w + lean * 0.3, y + hh * 0.5, bx + w, y);
      p.closePath();
    }
  }
  return blades;
}
// A stone from angle a0 to a1 round the trunk, from r0 out to r1, its
// joints taken off each side, as the bed is turned now
function stonePath(a0, a1, r0, r1, joint, point, grow) {
  const p = new Path2D(), ri = r0 + joint / 2, ro = r1 - joint / 2, n = Math.max(6, Math.ceil(((a1 - a0) / TAU) * 96));
  const b0 = a0 + joint / 2 / ro, b1 = a1 - joint / 2 / ro, c0 = a0 + joint / 2 / ri, c1 = a1 - joint / 2 / ri;
  // Bend the joints into curved sides before the front and back meet in an oval.
  const trim = 0.56 * grow * (1 - grow);
  const along = (i) => lerp(trim, 1 - trim, i / n);
  const start = point(lerp(b0, b1, trim), ro), back = point(lerp(c0, c1, 1 - trim), ri);
  p.moveTo(start.x, start.y);
  for (let i = 1; i <= n; i++) { const q = point(lerp(b0, b1, along(i)), ro); p.lineTo(q.x, q.y); }
  const bend = (angle0, angle1, from, to, end) => {
    const a = point(angle0, from), b = point(angle1, to);
    p.bezierCurveTo(a.x, a.y, b.x, b.y, end.x, end.y);
  };
  if (trim > 0) bend(b1, c1, ro, ri, back);
  else p.lineTo(back.x, back.y);
  for (let i = n - 1; i >= 0; i--) { const q = point(lerp(c0, c1, along(i)), ri); p.lineTo(q.x, q.y); }
  if (trim > 0) bend(c0, b0, ri, ro, start);
  p.closePath();
  return p;
}
// A sapling at rest is a seedling with a slender stem and two broad leaves.
// Its young tree is drawn as its plot opens (nursery.js).
function drawSprout(f, g, px, now, stem = 1, pair = 1) {
  if (!g) return;
  const F = f.lie.foot, P = f.pos, tx = P.x - F.x, ty = P.y - F.y, h = Math.hypot(tx, ty);
  const up = smooth(0, 1, g), seed = hash(`sprout:${f.page.path}`) % 1000 / 1000;
  const rot = reduceMotion ? 0 : Math.sin(now / 1300 + seed * TAU) * 0.025;
  ctx.save();
  const alpha = ctx.globalAlpha * Math.min(1, up * 1.6);
  ctx.translate(F.x, F.y);
  ctx.rotate(rot);
  ctx.scale(up, up);
  // The stem, bowed a little its own way, thinning to the tip
  const cx = tx * 0.3 + (seed - 0.5) * h * 0.23, cy = ty * 0.55;
  const at = (t) => ({ x: 2 * (1 - t) * t * cx + t * t * tx, y: 2 * (1 - t) * t * cy + t * t * ty });
  const w0 = Math.max(h * 0.064, 1.2 * px), w1 = Math.max(h * 0.02, 0.6 * px);
  const green = ctx.createLinearGradient(0, 0, tx, ty);
  green.addColorStop(0, col("leaf1"));
  green.addColorStop(1, col("leaf5"));
  ctx.globalAlpha = alpha * stem;
  ctx.fillStyle = green;
  ctx.beginPath();
  ctx.moveTo(-w0 / 2, 0); ctx.quadraticCurveTo(cx - (w0 + w1) / 4, cy, tx - w1 / 2, ty);
  ctx.lineTo(tx + w1 / 2, ty); ctx.quadraticCurveTo(cx + (w0 + w1) / 4, cy, w0 / 2, 0);
  ctx.closePath(); ctx.fill();
  ctx.globalAlpha = alpha;
  const leaf = (t, side, tilt, len) => {
    const B = at(t), dx = Math.sin(tilt) * side, dy = Math.cos(tilt), L = h * len;
    if (stem < 1) {
      // As bark replaces the green stem, the first leaves ride on the trunk.
      const p = bez(f.segment, t);
      B.x = lerp(p.x - F.x, B.x, stem);
      B.y = lerp(p.y - F.y, B.y, stem);
    }
    ctx.save();
    ctx.translate(B.x, B.y);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.scale(L, side * L);
    // A short leaf stalk, with a pale vein following the curved blade.
    ctx.lineCap = "round";
    ctx.lineWidth = Math.max(0.055, (px * 0.75) / L);
    ctx.strokeStyle = col("leaf3");
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(0.08, -0.04, 0.19, 0.01); ctx.stroke();
    const fill = ctx.createLinearGradient(0.22, -0.14, 0.7, 0.16);
    fill.addColorStop(0, col(side > 0 ? "leaf3" : "leaf2"));
    fill.addColorStop(1, col(side > 0 ? "leaf6" : "leaf5"));
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(0.14, 0);
    ctx.bezierCurveTo(0.31, 0.27, 0.67, 0.24, 1, 0.08);
    ctx.bezierCurveTo(0.76, 0.04, 0.49, -0.34, 0.14, 0);
    ctx.fill();
    if (L * up * cam.k >= 8) {
      ctx.lineWidth = 0.036;
      ctx.strokeStyle = col("leaf6", 0.68);
      ctx.beginPath(); ctx.moveTo(0.15, 0); ctx.quadraticCurveTo(0.48, -0.035, 0.87, 0.055); ctx.stroke();
    }
    ctx.restore();
  };
  // The pair unfolds as the stem rises from the soil.
  const restSize = stem === 1 ? 1 : (f.lie.bed?.k ?? f.lie.scale) / f.lie.scale;
  const k = leafOpen(g) * pair * lerp(restSize, 1, stem), lean = (seed - 0.5) * 0.24;
  const spread = lerp(0.6, 1, pair);
  if (k > 0) {
    leaf(0.5, -1, (1.03 + lean) * spread, 0.76 * k);
    leaf(0.44, 1, (1.27 - lean) * spread, 0.73 * k);
  }
  ctx.restore();
}
// The seedling's low mound gives way to a root flare on the open plot.
function drawSaplingFoot(f, g, px, bark = 0) {
  if (!g) return;
  const a = smooth(0, 1, g), F = f.lie.foot, b = f.lie.box, w = (b.x1 - b.x0) / 2;
  const r = Math.max(f.segment.r0, 1.2 * px);
  groundPool(F.x - w * 0.14, w * 0.8, Math.max(w * 0.2, 2 * px), 0.14 * a, F.y);
  groundPool(F.x, r * 3.5, r * 1.3, 0.32 * a, F.y - r * 0.2);
  ctx.save();
  const alpha = ctx.globalAlpha * a;
  if (bark < 1) {
    const mx = r * 2.6, my = r * 0.85;
    const earth = ctx.createLinearGradient(F.x - mx, F.y - my, F.x + mx, F.y + my);
    earth.addColorStop(0, col("soil")); earth.addColorStop(1, col("soilLit"));
    ctx.globalAlpha = alpha * (1 - bark);
    ctx.fillStyle = earth;
    ctx.beginPath();
    ctx.ellipse(F.x, F.y, mx, my, 0, 0, Math.PI);
    ctx.ellipse(F.x, F.y, mx, my * 0.5, 0, Math.PI, TAU);
    ctx.fill();
  }
  if (bark > 0) {
    ctx.globalAlpha = alpha * bark;
    ctx.fillStyle = woodFill(f.segment);
    ctx.translate(F.x, F.y);
    ctx.beginPath();
    ctx.moveTo(0, r * 0.9);
    ctx.quadraticCurveTo(-r * 0.9, r * 0.06, -r * 1.75, -r * 0.28);
    ctx.quadraticCurveTo(-r * 0.65, -r * 0.19, 0, -r * 0.24);
    ctx.quadraticCurveTo(r * 0.76, -r * 0.27, r * 1.46, -r * 0.46);
    ctx.quadraticCurveTo(r * 0.71, r * 0.05, 0, r * 0.9);
    ctx.fill();
  }
  ctx.restore();
}
