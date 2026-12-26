// ---------- Fir: the tree's shape at Christmas ---------------------------------------------------
// While Christmas is on (festive.js) the same pages stand on a fir: a pole
// straight up from Home, boughs climbing from it to either side as a pine's
// do, their ends turned up, in tiers that narrow to a point, skirts of
// needles hanging between them, and needles for leaves. What the tree says is
// unchanged: every page is solid wood with its node, name and line; one with
// a picture is in needles, a pending one is a bare bough. model.js grows the
// wood from the places given here; leaves.js draws the needles as it draws
// leaves, so they grow, mute and sway the same way. The young trees of an
// open plot are small firs, grown the same way
// How much of the pole one page at the end of a bough takes, the point above
// them all, and how wide the foot is, as a share of the height
const FIR_STEP = 36, FIR_POINT = 84, FIR_WIDE = 0.44;
// How far a bough climbs from the pole on its way out
const FIR_RISE = 0.3;
// The height a bough leaves the pole at, for a page at p
const firLeaves = (p) => p.y - FIR_RISE * Math.abs(p.x);
// Half the fir's width at height y
const firHalf = (f, y) => f.wide * clamp(1 - (y - f.foot) / (f.apex - f.foot), 0, 1) ** 0.88;

// Places every page of the tree on the fir, and says how it stands: { foot,
// apex, wide }. The pole carries Home, and any page that holds a large part
// of the app (n.pole), its own pages leaving the pole above it, so an app all
// under /dashboard is as even as any other. A page's bough takes a band of
// the pole as tall as the pages on it, on whichever side stands lower, the
// biggest first, so big sections are the wide boughs at the foot. attach:
// the height it leaves the pole at
// young: a young tree's, whose skirts hang low enough to hide its trunk
function layFir(R, onTree, young = false) {
  const byWeight = (a, b) => b.span - a.span || a.page.path.localeCompare(b.page.path);
  const side = { "-1": 0, 1: 0 }, boughs = [], poles = [];
  (function climb(n) {
    n.pole = true;
    const kids = onTree(n).sort(byWeight), all = kids.reduce((s, k) => s + k.span, 0);
    const lead = kids[0] && kids[0].span >= 4 && kids[0].span > all * 0.42 ? kids[0] : null;
    let top = Math.min(side[-1], side[1]);
    for (const k of kids) {
      if (k === lead) continue;
      k.side = side[-1] <= side[1] ? -1 : 1;
      k.band = [side[k.side], (side[k.side] += k.span)];
      k.on = n;
      top = Math.max(top, (k.band[0] + k.band[1]) / 2);
      boughs.push(k);
    }
    if (!lead) return;
    lead.unit = top + 0.7; lead.on = n; lead.depth = n.depth + 1; lead.up = (n.up ?? 0) + 1; lead.theta = 0; lead.reach = 0;
    poles.push(lead);
    for (const s of [-1, 1]) side[s] = Math.max(side[s], lead.unit - 0.2);
    climb(lead);
  })(R);
  const units = Math.max(side[-1], side[1], 3.4), foot = young ? Math.min(R.pos.y - 14, 46) : R.pos.y + 16;
  const f = { foot, apex: foot + units * FIR_STEP + FIR_POINT, wide: 0 };
  f.wide = (f.apex - foot) * FIR_WIDE;
  const heightOf = (u) => foot + 14 + u * FIR_STEP;
  const place = (k, from, room) => {
    const [r] = turnsOf({ from: "", to: "", e: 1 }, k.page.path), kids = onTree(k), mid = (k.band[0] + k.band[1]) / 2;
    k.depth = from.depth + 1; k.theta = mid; k.up = (from.up ?? 0) + 1;
    k.reach = kids.length ? Math.max(0.28 + 0.6 * (k.up / (k.up + k.down)), (from.side ? from.reach : 0) + 0.06) : Math.max(0.86 + r * 0.14, (from.side ? from.reach : 0) + 0.08);
    const y = heightOf(mid), out = Math.max(firHalf(f, y) * k.reach, (from.side ? Math.abs(from.pos.x) : 0) + 24);
    k.pos = { x: k.side * out, y: Math.max(y, R.pos.y + 8) };
    let at = k.band[0];
    for (const c of kids.sort((a, b) => a.page.path.localeCompare(b.page.path))) { c.side = k.side; c.band = [at, (at += c.span)]; place(c, k); }
  };
  // Up the pole: each page on it stands clear of the boughs of the one below
  let last = R.pos.y;
  for (const n of [R, ...poles]) {
    if (n !== R) { n.pos = { x: 0, y: Math.max(heightOf(n.unit), last + 14) }; last = n.pos.y; }
    const own = boughs.filter((k) => k.on === n);
    for (const k of own) place(k, n);
    let high = last;
    for (const k of own.sort((a, b) => firLeaves(a.pos) - firLeaves(b.pos))) { last = k.attach = Math.max(firLeaves(k.pos), last + 6); high = Math.max(high, k.pos.y - 10); }
    last = Math.max(last, high);
  }
  f.apex = Math.max(f.apex, last + 40);
  return f;
}

// One spray of needles as a flat frond from (x, y) along (ux, uy): a spine
// with needles down both sides, swept forward and shorter to its tip
const FROND_TEETH = 6;
function frondPath(P, x, y, ux, uy, L) {
  const at = (a, w) => P.lineTo(x + ux * L * a - uy * L * w, y + uy * L * a + ux * L * w);
  P.moveTo(x, y);
  for (const s of [1, -1]) {
    for (let k = 0; k < FROND_TEETH; k++) {
      const i = s > 0 ? k : FROND_TEETH - 1 - k, a = i / FROND_TEETH, w = 0.24 * (1 - a * 0.72);
      const inner = [a * 0.94 + 0.05, s * 0.05], tip = [Math.min(a * 0.94 + 0.27, 1), s * w];
      for (const p of s > 0 ? [inner, tip] : [tip, inner]) at(...p);
    }
    if (s > 0) at(1.08, 0);
  }
  P.closePath();
}

// A page's twigs and needles on the fir, in the shape crownOf gives a page's
// leaves (leaves.js). Along its bough, side shoots each end in fronds; Home
// also carries the fir's own skirts, tier over tier down the pole, behind
// everyone's wood
function firCrown(n, was) {
  const plan = was ?? { fir: true, counts: [], tones: null, backs: null, skirts: null };
  const rnd = mulberry32(hash(`${n.page.path}:fir`)), F = crownScale(model), f = model.fir;
  const twigs = [], groups = [], sprigs = [], leaves = [];
  let counted = 0;
  // A frond on sprig si, t of the way along it, a off its heading
  const frond = (si, t, a, len, light, back, order) => {
    const sp = sprigs[si], p = quadAt(sp, t), q = quadAt(sp, Math.max(0, t - 0.08)), d = unitV(p.x - q.x, p.y - q.y), u = turn(d, a), h = unitV(u.x, u.y - 0.18);
    leaves.push([p.x, p.y, h.x, h.y, len, clamp(Math.round((light + (rnd() - 0.5) * 0.16) * (LEAF_TONES - 1)), 0, LEAF_TONES - 1), back, clamp(order, 0, 1) * 0.8 + rnd() * 0.2, si, t, true]);
  };
  const shoots = (w, t0, t1) => {
    const count = was ? was.counts[counted++] ?? 0 : clamp(Math.round((w.len * (t1 - t0)) / (9 * F)), 2, 30);
    if (!was) plan.counts.push(count);
    for (let i = 0; i < count; i++) {
      const t = t0 + ((t1 - t0) * (i + 0.5)) / count, s = i % 2 ? 1 : -1, from = bez(w, t), d = bezTan(w, t);
      const o = turn(d, s * (0.7 + rnd() * 0.25)), e = unitV(o.x + d.x * 0.5, o.y + d.y * 0.5 - 0.22), len = (12 + rnd() * 6) * F * (1.1 - 0.4 * t);
      const to = { x: from.x + e.x * len, y: from.y + e.y * len }, g = groups.push({ x: from.x, y: from.y, dx: to.x - from.x, dy: to.y - from.y }) - 1, at = w.arc0 + t * w.len;
      twigs.push({ from, c1: { x: from.x + o.x * len * 0.35, y: from.y + o.y * len * 0.35 }, c2: { x: to.x - e.x * len * 0.3, y: to.y - e.y * len * 0.3 }, to, r0: 0.7 * F, r1: 0.3, len, at, g });
      const si = sprigs.push({ from, c: { x: from.x + o.x * len * 0.5, y: from.y + o.y * len * 0.5 }, to, r: 0.44, len, at, g, order: t * 0.8 }) - 1;
      const light = 0.5 + (e.y > d.y ? 0.16 : -0.08) + 0.14 * t;
      frond(si, 0.35, s * -0.75, 13 * F, light - 0.1, false, t);
      frond(si, 0.6, s * 0.7, 13 * F, light - 0.05, e.y < -0.5 && rnd() < 0.5, t);
      frond(si, 1, 0, 16 * F, light + 0.08, false, t);
    }
  };
  if (n.parent) shoots(n.segment, n.pole ? 0.4 : 0.22, 0.96);
  if (!n.pole) for (const l of model.segments) if (l.limb && l.owner === n) shoots(l, 0.1, 0.95);
  // The end of the page's own wood
  const s = n.segment, d = bezTan(s, 1), g = groups.push({ x: s.to.x, y: s.to.y, dx: d.x, dy: d.y, tip: true }) - 1;
  if (n.parent) {
    const to = { x: s.to.x + d.x * 9 * F, y: s.to.y + d.y * 9 * F };
    const si = sprigs.push({ from: s.to, c: { x: (s.to.x + to.x) / 2, y: (s.to.y + to.y) / 2 }, to, r: 0.44, len: 9 * F, at: s.arc1, g, order: 0.8 }) - 1;
    for (const [t, a] of [[0.1, 0.8], [0.1, -0.8], [0.5, 0.45], [0.5, -0.45], [1, 0]]) frond(si, t, a, 16 * F, 0.72, false, 1);
  }
  if (n === model.root && f) {
    // Bigger sprays on a very tall fir, which is drawn small: fewer to draw,
    // and still needles to the eye
    const H = f.apex - f.foot, K = F * (model.sapling ? 1.5 : clamp(H / (560 * F), 1, 1.9)), tiers = was?.skirts?.tiers ?? clamp(Math.round(H / (50 * K)), 5, 12);
      // A move's frames keep the tiers and fronds of the tree they are of, however tall it stands in them
      const skirts = was?.skirts ?? (plan.skirts = { tiers, rows: [], fronds: [] });
      let row = 0;
    for (let i = 0; i < tiers; i++) {
      const up = i / tiers, rim = f.foot - 8 * K + up * (H - 12 * K), top = Math.min(rim + (H / tiers) * 1.9, f.apex), half = Math.max(firHalf(f, rim + 8 * K) * 0.98, 13 * K);
      const count = (skirts.rows[i] ??= clamp(Math.round(half / (8 * K)), 2, 14) * 2 + 1);
      if (i === tiers - 1) {
        // The point: fronds straight up the leader, under the star
        const si = sprigs.push({ from: { x: 0, y: rim }, c: { x: 0, y: (rim + f.apex) / 2 }, to: { x: 0, y: f.apex }, r: 0, len: f.apex - rim, at: n.arc1, g, order: 0.8, skirt: true }) - 1;
        for (let k = 0; k < 12; k++) frond(si, 0.35 + 0.055 * k, k === 11 ? 0 : (k % 2 ? 1 : -1) * 0.55, 12 * K, 0.3 + 0.03 * k, false, 1);
      }
      for (let j = 0; j < count; j++) {
        // Round the pole from one side, across the front, to the other: the
        // front of a tier hangs lower than its sides
        const phi = ((j / (count - 1)) * 2 - 1) * 1.42, x = Math.sin(phi) * half * (0.95 + rnd() * 0.08), y = rim - Math.cos(phi) * half * 0.13 + (rnd() - 0.5) * 5 * K;
        const from = { x: 0, y: top }, to = { x, y }, len = Math.hypot(x, y - top) || 1;
        const si = sprigs.push({ from, c: { x: x * 0.42, y: lerp(top, y, 0.6) }, to, r: 0.5 * K, len, at: n.arc1, g, order: up * 0.8, skirt: true }) - 1;
        const fronds = (skirts.fronds[row++] ??= clamp(Math.round(len / (6.5 * K)), 5, 44));
        for (let k = 0; k < fronds; k++) {
          const t0 = i === tiers - 1 ? 0 : 0.14, t = t0 + ((1 - t0) * (k + 1)) / fronds, end = k === fronds - 1;
          // Dark in under the tier above, light along the rim and to the sun
          frond(si, t, end ? 0 : (k % 2 ? 1 : -1) * (0.4 + rnd() * 0.3), (end ? 20 : 17) * K, 0.72 * t ** 2.4 + 0.1 * (x / half), rnd() < 0.86, up);
        }
      }
    }
  }
  if (was?.tones) leaves.forEach((l, i) => { l[5] = was.tones[i] ?? l[5]; l[6] = was.backs[i] ?? l[6]; });
  else { plan.tones = leaves.map((l) => l[5]); plan.backs = leaves.map((l) => l[6]); }
  const twigsGrown = Math.max(0, ...[...twigs, ...sprigs].map((tw) => tw.at + tw.len * 1.5));
  return { fir: true, twigs, sprigs, leaves, groups, twigsGrown, full: null, twigPath: null, plan };
}
