// ---------- Plum: the tree at Chinese New Year ---------------------------------------------------
// While Chinese New Year is on (festive.js) the same pages stand on a plum
// tree in flower, shaped as one in a New Year painting: a trunk that winds, a
// crown wider and lower than the ordinary tree's that sweeps to one side
// (layPlum), darker wood that bends more on its way, and blossom for leaves.
// Every page keeps its neighbours and its order round the crown. What the tree says is
// unchanged: a page with a picture is in flower, a pending one is a bare
// branch. The blossom is the page's own leaves turned (crownOf, leaves.js),
// so it grows, mutes, sways and moves with the wood as they do. The young
// trees of an open plot are small plums. m.plum: how far tree m is one, 0 to 1,
// in between only in a move (reshape.js)
// Of a page's leaves, the share that turn into flowers and into buds; the
// rest fall, since a plum in flower has no leaves and shows its branches
const BLOOM_SHARE = 0.23, BUD_SHARE = 0.13, BLOOM_TURN = 0.35;
// How much more its wood bends than the ordinary tree's
const PLUM_BEND = 2.3;
const PLUM_WOOD = { twig: [98, 74, 70], bark: [70, 52, 50], old: [46, 36, 37] }, PLUM_WOOD_NIGHT = { twig: [158, 132, 128], bark: [126, 104, 102], old: [98, 82, 82] };
const inPlum = (m = model) => (m?.plum ?? 0) >= 0.5;

// The crown's shape, as shares of its size: how much wider and lower than the
// ordinary tree's it is, how far it leans over as it rises, how much further
// and lower it reaches on the side it sweeps to, and how far its ends bow
const PLUM_WIDE = 1.3, PLUM_LOW = 0.84, PLUM_LEAN = 0.2, PLUM_REACH = 0.2, PLUM_DIP = 0.2, PLUM_BOW = 0.1;
// Where Home stands on its trunk, away from the side the crown sweeps to, so
// the tree stands over its own foot
const PLUM_TRUNK = -0.2;
// Shapes the ordinary tree, laid out from R with its crown's size, into a
// plum. The trunk's curve is k of the way in a move, where the pages already
// have their places (place: false)
function layPlum(R, crown, k, place) {
  const T = R.pos.y, O = { ...R.pos };
  if (place) {
    R.pos.x = T * PLUM_TRUNK;
    let was = 1, now = 1;
    (function sweep(n, by) {
      for (const c of n.kids) {
        const u = (c.pos.x - O.x) / crown, v = (c.pos.y - O.y) / crown;
        // What leaves for the ground keeps the shape it has on any tree
        const to = by ?? (c.off ? { x: n.pos.x - n.was.x, y: n.pos.y - n.was.y } : null);
        c.was = { ...c.pos };
        if (to) c.pos = { x: c.pos.x + to.x, y: c.pos.y + to.y };
        else c.pos = { x: R.pos.x + crown * (u * PLUM_WIDE + v * PLUM_LEAN + Math.max(0, u) * PLUM_REACH), y: Math.max(O.y + crown * (v * PLUM_LOW - Math.max(0, u) * PLUM_DIP - u * u * PLUM_BOW), T * 0.8) };
        if (!to) { was = Math.max(was, Math.abs(c.was.x)); now = Math.max(now, Math.abs(c.pos.x)); }
        sweep(c, to);
        delete c.was;
      }
    })(Object.assign(R, { was: O }), null);
    delete R.was;
    // How much wider it stands: its bed is no larger for it (settleGround, ground.js)
    R.wider = Math.max(1, now / was);
  }
  const bent = (p, x, y) => ({ x: lerp(p.x, x * T, k), y: lerp(p.y, y * T, k) });
  // Straight out of the ground, so its foot sits level, then over and back
  R.c1 = bent(R.c1, 0.03, 0.46); R.c2 = bent(R.c2, -0.44, 0.6); R.endDir = unitV(0.42 * k, 1);
  R.len = R.arc1 = curveLen({ from: R.from, c1: R.c1, c2: R.c2, to: R.pos });
}

// The boughs of a young plum of an open plot, on its first page's trunk: a
// few long ones that part below its top, bow and turn up, with shoots off
// both sides, so a tree of one page has a crown to flower on. One with
// more pages has theirs
function youngBoughs(n, F, twigs, clumps, groups) {
  const s = n.segment, rnd = mulberry32(hash(`${n.page.path}:boughs`)), count = 6;
  const twig = (from, d, bow, len, r0, at, g) => {
    // Out the way it leaves, then up to the light
    const e = unitV(d.x * 0.8, d.y + 0.5), mid = { x: from.x + d.x * len * 0.5 + d.y * bow, y: from.y + d.y * len * 0.5 - d.x * bow };
    const to = { x: mid.x + e.x * len * 0.5, y: mid.y + e.y * len * 0.5 };
    const w = { from, c1: { x: from.x + d.x * len * 0.3 + d.y * bow, y: from.y + d.y * len * 0.3 - d.x * bow }, c2: { x: to.x - e.x * len * 0.3, y: to.y - e.y * len * 0.3 }, to, r0, r1: r0 * 0.3, len, at, g };
    twigs.push(w);
    return { w, e };
  };
  for (let i = 0; i < count; i++) {
    // Round from one side to the other, the crown swept a little to the right
    const u = (i / (count - 1)) * 2 - 1, a = u * 1.36 + 0.1 + (rnd() - 0.5) * 0.24, t = 0.84 - Math.abs(u) * 0.3 * (0.7 + rnd() * 0.3);
    const from = bez(s, t), d = { x: Math.sin(a), y: Math.cos(a) }, len = (50 + rnd() * 14) * (1 + 0.14 * u) * F * 1.35, at = s.arc0 + t * s.len;
    const g = groups.push({ x: from.x, y: from.y, dx: d.x * len, dy: d.y * len }) - 1;
    const { w, e } = twig(from, d, (rnd() - 0.5) * len * 0.22, len, Math.min(radAt(s, t) * 0.62, 2.2), at, g);
    clumps.push({ x: w.to.x + e.x * 4 * F, y: w.to.y + e.y * 4 * F, r: 19 * F, dir: e, at: at + len, on: w, span: 0.4, g });
    for (let j = 0; j < 3; j++) {
      const v = 0.36 + j * 0.2, side = (i + j) % 2 ? 1 : -1, p = bez(w, v), o = turn(bezTan(w, v), side * (0.7 + rnd() * 0.3)), l = len * (0.42 - j * 0.07);
      const { w: q, e: f } = twig(p, o, 0, l, w.r0 * 0.5, at + len * v, g);
      clumps.push({ x: q.to.x + f.x * 3 * F, y: q.to.y + f.y * 3 * F, r: 15 * F, dir: f, at: at + len * v + l, on: q, span: 0.5, g });
    }
  }
}

// Turns a page's leaves into blossom, k of the way, each in a moment of its
// own (a share BLOOM_TURN of it): it closes, and opens again as a flower.
// A leaf's 11th place says its shape: "bloom" or "bud" here, true for a fir's
// frond, none for a leaf
function blossomed(leaves, path, k) {
  const out = [], seed = hash(`${path}:plum`) % 997;
  leaves.forEach((l, i) => {
    const roll = ((i + seed) * 0.7548777) % 1, turn = ((i + seed) * 0.5698403) % 1;
    const at = clamp((k * (1 + BLOOM_TURN) - turn) / BLOOM_TURN, 0, 1), size = at < 0.5 ? 1 - 2 * at : leafOpen(at * 2 - 1);
    if (at <= 0) { out.push(l); return; }
    if (size < 0.04) return;
    if (at < 0.5) { out.push([...l.slice(0, 4), l[4] * size, ...l.slice(5)]); return; }
    // A pink or two off its neighbours', so each flower stands out from the next
    const tone = clamp(l[5] + ((i * 7 + seed) % 5) - 2, 0, LEAF_TONES - 1);
    if (roll < BLOOM_SHARE) out.push([l[0], l[1], l[2], l[3], l[4] * (0.86 + 0.3 * turn) * size, tone, ...l.slice(6, 10), "bloom"]);
    else if (roll < BLOOM_SHARE + BUD_SHARE) out.push([l[0], l[1], l[2], l[3], l[4] * 0.42 * size, ...l.slice(5, 10), "bud"]);
  });
  return out;
}
// A flower of five round petals, its middle a little out along its stalk
const PETALS = Array.from({ length: 5 }, (_, i) => [Math.cos((i * Math.PI * 2) / 5), Math.sin((i * Math.PI * 2) / 5)]);
function bloomPath(P, x, y, ux, uy, L) {
  const cx = x + ux * L * 0.3, cy = y + uy * L * 0.3, r = L * 0.25, d = L * 0.29;
  for (const [c, s] of PETALS) {
    const px = cx + (ux * c - uy * s) * d, py = cy + (uy * c + ux * s) * d;
    P.moveTo(px + r, py); P.arc(px, py, r, 0, Math.PI * 2);
  }
}
function budPath(P, x, y, ux, uy, L) {
  const px = x + ux * L * 0.4, py = y + uy * L * 0.4, r = L * 0.42;
  P.moveTo(px + r, py); P.arc(px, py, r, 0, Math.PI * 2);
}
// Its stamens, gold in the middle of the flower
function heartPath(P, x, y, ux, uy, L) {
  const cx = x + ux * L * 0.3, cy = y + uy * L * 0.3, r = L * 0.085;
  P.moveTo(cx + r, cy); P.arc(cx, cy, r, 0, Math.PI * 2);
}
