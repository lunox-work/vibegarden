// ---------- Leaves: a page with a picture is in leaf ---------------------------------------
// Every page is solid wood: the tree is the sitemap. Fine twigs grow off
// every page's branch; a page whose picture is saved is in leaf, its twigs
// ending in rounded clumps of small leaves, each leaf on a sprig that fans
// out from the end of its twig, and a pending page stays bare, like a
// branch in winter: twigs, and no sprigs. A page's sprigs grow in with its
// leaves, a clump's a moment ahead of its leaves, and go when they go. On a first visit the leaves come in once the wood
// has grown, sweeping up from the trunk. While the garden is picturing a
// page its leaves show as outlines, drawn in from its base, with a soft
// light running through them from base to tip; when its picture comes in
// they fill in and open (and fade when it never does). Each page has a
// growth value and an outline value easing towards their targets; its
// clumps open from its base outwards, each leaf's outline a moment ahead of
// its green.
// Twigs and leaves are laid out from the stem of whatever tree is drawn, so
// they ride along while it changes shape. Decoration only: no buttons, no
// words, never hit (the label and the wood are what you hover and click)
const LEAF_UP_MS = 1200, LEAF_UP_QUICK_MS = 450, LEAF_DOWN_MS = 500;
// The outlines of a page being pictured: how fast they draw in and fade, and
// how long the light takes to run through them
const LINE_UP_MS = 800, LINE_DOWN_MS = 900, SHIMMER_MS = 1700;
// Outline strengths, drawn in this many steps
const LINE_STEPS = 5;
// Light comes from the upper right
const SUN = { x: 0.55, y: 0.83 };
// Greens, dark to light (theme.js: leaf0 … leaf6)
const LEAF_TONES = 7;
// Gravity: how far twigs bend down under their leaves, and how far each
// leaf hangs on its stalk
const TWIG_DROOP = 0.3, LEAF_HANG = 0.9;
// Page id → { g: growth 0..1, o: outline 0..1, grow: the growStart it
// belongs to, loadT0: when its picture began, path, lead: whether its
// leaves' outlines come ahead of their green as they grow }
const leafState = new Map();
let leafT = 0, leafNow = -1, leafDt = 16, leafHost = null;

// What a page's leaves are growing towards now: an opened page in full once
// the wood has grown, sweeping up from the trunk to the crown
function leafTarget(n, now) {
  const p = n.page;
  // A page drawing back out of the tree in a move drops its leaves (reshape.js)
  if (!pictured(p) || p.ghost) return 0;
  if (!GROW_MS) return 1;
  // A tree grown before: a page's leaves open as its wood is reached
  if (growQuick) return now >= growStart + GROW_MS * (1 - (1 - clamp(n.arc0 / ((model.maxArc || 1) * 1.04), 0, 1)) ** (1 / 3)) * 0.9 ? 1 : 0;
  const at = growStart + GROW_MS + 150 + (n.arc0 / (model.maxArc || 1)) * 700 + (hash(p.id) % 180);
  return now >= at ? 1 : 0;
}
// A page waiting on its picture: outlines only
const leafLoading = (p) => !pictured(p) && !!liveTaking?.pages.includes(p.id);

const leafEase = (v, target, dt, up, down) => (reduceMotion ? target : v < target ? Math.min(target, v + dt / up) : Math.max(target, v - dt / down));

// Moves a page's growth and outline on by dt
function leafGrowth(n, now, dt) {
  const id = n.page.id;
  let st = leafState.get(id);
  // A tree grown afresh (a first visit, another journey) starts bare. A tree
  // moving into a new shape (growStart -Infinity, reshape.js) is no new
  // growth: its pages keep their leaves, and only new ones grow in
  if (!st || (st.grow !== growStart && growStart !== -Infinity)) { st = leafStart(n, now, st); leafState.set(id, st); }
  const loading = leafLoading(n.page);
  if (loading) st.loadT0 ??= now;
  st.g = leafEase(st.g, leafTarget(n, now), dt, growQuick ? LEAF_UP_QUICK_MS : LEAF_UP_MS, LEAF_DOWN_MS);
  st.o = leafEase(st.o, loading ? 1 : 0, dt, LINE_UP_MS, LINE_DOWN_MS);
  if (!st.o && !loading) st.loadT0 = null;
  // Outlines ahead of the green are for leaves coming in, not once they are
  if (st.g >= 1) st.lead = false;
  return st;
}

// A page's leaves as they begin in this tree. A tree grown afresh starts
// bare, and its leaves come in with their outlines a moment ahead. Another
// view of a tree already grown (another journey: the same page, one id)
// carries on the leaves the page had, or failing that the same path, so a
// page in leaf in both stays in leaf; leaves new to it fill in with no
// outlines ahead, which are a first visit's (and a picture being taken's)
// alone. had: the page's own leaves before
function leafStart(n, now, had) {
  const fresh = growStart !== -Infinity && now - growStart < GROW_MS;
  const path = n.page.path;
  if (!fresh) {
    if (had) return { ...had, grow: growStart, loadT0: null, lead: false };
    for (const was of leafState.values()) if (was.path === path) return { ...was, grow: growStart, loadT0: null, lead: false };
  }
  // Arriving by a link or a refresh, a tree stands in leaf at once
  if (arriving && growStart === -Infinity) return { g: leafTarget(n, now), o: 0, grow: growStart, loadT0: null, path, lead: false };
  return { g: 0, o: 0, grow: growStart, loadT0: null, path, lead: fresh };
}

// Where the crown sits, for the light: the middle of the pages' tips and how
// far they reach from it
function crownLight(m) {
  if (m.crownLight) return m.crownLight;
  // A page coming or going in a move (n.fade, reshape.js) counts as far as
  // it has come, so the crown's light and size move smoothly with it
  const tips = m.branches.filter((n) => n.parent && (n.fade ?? 1) > 0), w = (n) => n.fade ?? 1;
  const sum = tips.reduce((s, n) => s + w(n), 0);
  if (!sum) return (m.crownLight = { x: 0, y: m.root.pos.y, r: 1 });
  const x = tips.reduce((s, n) => s + n.pos.x * w(n), 0) / sum, y = tips.reduce((s, n) => s + n.pos.y * w(n), 0) / sum;
  const r = Math.max(1, ...tips.map((n) => Math.hypot(n.pos.x - x, n.pos.y - y) * w(n)));
  return (m.crownLight = { x, y, r });
}

// Twigs, clumps and leaves keep their size against the crown, so a big
// tree, drawn smaller to fit, is as leafy as a small one
function crownScale(m) { return clamp(crownLight(m).r / 175, 0.75, 2); }

const unitV = (x, y) => { const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; };
const turn = (d, a) => ({ x: d.x * Math.cos(a) - d.y * Math.sin(a), y: d.x * Math.sin(a) + d.y * Math.cos(a) });

// Fine twigs along one piece of wood, from t0 to t1 of it, each ending in a
// clump of leaves. scale sizes the twigs: longer near the base of a page
// without children, shorter on wood that carries on. Each twig, with its
// side shoot and what grows on them, is one group: what moves together in
// the air, about the twig's foot (sway.js)
function twigsAlong(s, t0, t1, count, scale, rnd, F, twigs, clumps, groups) {
  let side = rnd() < 0.5 ? 1 : -1;
  for (let i = 0; i < count; i++) {
    const t = t0 + (t1 - t0) * ((i + 0.5 + (rnd() - 0.5) * 0.5) / count);
    side = rnd() < 0.85 ? -side : side;
    const p = bez(s, t), d = bezTan(s, t), r = radAt(s, t), nrm = { x: -d.y * side, y: d.x * side };
    // Out at an angle, turning up towards the light and then down a little
    // under the weight of its leaves
    const a = side * (0.6 + rnd() * 0.45);
    const out = turn(d, a), end = unitV(out.x, out.y + 0.55 - TWIG_DROOP);
    const len = (11 + rnd() * 10) * scale(t) * F;
    // From just inside the bark, so thick wood hides the twig's foot
    const from = { x: p.x + nrm.x * r * 0.8, y: p.y + nrm.y * r * 0.8 };
    const to = { x: from.x + (out.x * 0.55 + end.x * 0.45) * len, y: from.y + (out.y * 0.55 + end.y * 0.45) * len };
    const g = groups.length;
    groups.push({ x: from.x, y: from.y, dx: to.x - from.x, dy: to.y - from.y });
    const twig = { from, c1: { x: from.x + out.x * len * 0.4, y: from.y + out.y * len * 0.4 }, c2: { x: to.x - end.x * len * 0.3, y: to.y - end.y * len * 0.3 }, to, r0: clamp(r * 0.42, 0.55, 1.5), r1: 0.3, len, at: s.arc0 + t * s.len, g };
    twigs.push(twig);
    clumps.push({ x: to.x + end.x * 4 * F, y: to.y + end.y * 4 * F, r: (13 + rnd() * 5) * F, dir: end, at: twig.at, on: twig, span: 0.5, g });
    // Now and then a side shoot halfway out, with a clump of its own
    if (rnd() < 0.5) {
      const q = bez(twig, 0.5), qd = bezTan(twig, 0.5), o2 = turn(qd, -side * (0.55 + rnd() * 0.3)), e2 = unitV(o2.x, o2.y + 0.5), l2 = len * (0.45 + rnd() * 0.15);
      const to2 = { x: q.x + (o2.x * 0.6 + e2.x * 0.4) * l2, y: q.y + (o2.y * 0.6 + e2.y * 0.4) * l2 };
      twigs.push({ from: q, c1: { x: q.x + o2.x * l2 * 0.45, y: q.y + o2.y * l2 * 0.45 }, c2: { x: to2.x - e2.x * l2 * 0.3, y: to2.y - e2.y * l2 * 0.3 }, to: to2, r0: twig.r0 * 0.6, r1: 0.25, len: l2, at: twig.at + len * 0.5, g });
      clumps.push({ x: to2.x + e2.x * 3 * F, y: to2.y + e2.y * 3 * F, r: (10 + rnd() * 4) * F, dir: e2, at: twig.at + len * 0.5, on: twigs.at(-1), span: 0.5, g });
    }
  }
}

// A page's twigs and leaves, worked out once for the tree it is in. They
// grow on all the wood that is the page's: its own stem, and the limbs its
// children share before they part, so the crown is in leaf inside as well
// as at its rim; Home's also on the top of the trunk, where the crown
// begins. twigs: stem-like curves with r0, r1 and at (the arc where the
// wood reaches them). sprigs: the fine shoots the leaves sit on, each a
// sliver from the end of a twig, bowed through c. leaves: [x, y, ux, uy,
// len, tone, back, order, sprig, how far along it]. groups: a twig with
// what grows on it, which turns in the air about the twig's foot; the last,
// tip, is the clump on the page's own tip, whose sprigs grow from its wood.
// plan: what about it is counted or chosen, as pieces, each with chances of
// its own, so a change to one leaves the others as they are:
// - stem: the twigs on its own stem (at: home, tip or on), limb: those on a
//   limb its children share (key), so many (count);
// - tip: the clump on its own tip (at);
// - shoot: an inner shoot from its wood and those that grow from it.
// tones and backs: each of its leaves' green and side of the wood. A frame
// of a move is given its pieces from the two trees it is between
// (piecesBetween, reshape.js), each grown as far as vis out of the bark
function crownOf(n) {
  if (n.crown) return n.crown;
  // Wood out of the person's reach (model.js) grows no twigs: it is the
  // shape alone
  if (n.page.absent) return (n.crown = { twigs: [], sprigs: [], leaves: [], groups: [], twigsGrown: 0, full: null, twigPath: null, plan: null });
  // On a fir its needles (fir.js), in a move those of the tree it is laid out as
  if (model.fir && groundRootOf(n)?.lie.kind !== "sapling") return (n.crown = firCrown(n, model.firPlan?.(n) ?? null));
  // Seeded by the path, so a page's twigs are the same in every view of the
  // one tree
  const s = n.segment;
  const light = crownLight(model);
  // A sapling's pages (ground.js) have theirs from its young tree, drawn
  // small, so up close it is the same tree (plantSapling)
  const F = crownScale(model), plan = { pieces: model.crownPieces?.(n) ?? restPieces(n, F) };
  const twigs = [], clumps = [], groups = [], sprigs = [];
  for (const p of plan.pieces) {
    // In a move a page's own stem can be a limb (rides, reshape.js)
    const s = p.wood ?? n.segment, d = bezTan(s, 1), span = Math.min(0.3, (12 * F) / Math.max(s.len, 1));
    const rnd = (p.rnd = mulberry32(hash(`${n.page.path}:crown${p.seed}`))), g0 = groups.length, c0 = clumps.length;
    if (p.k === "stem") {
      // Home's are on the top of the trunk, where the crown begins
      const [t0, t1, scale] = p.at === "home" ? [0.6, 0.97, () => 0.9] : p.at === "tip" ? [0.25, 0.93, (t) => 1.05 - 0.35 * t] : [0.35, 0.93, () => 0.8];
      twigsAlong(s, t0, t1, p.count, scale, rnd, F, twigs, clumps, groups);
    } else if (p.k === "limb") {
      const w = p.wood ?? limbNamed(n, p.key);
      if (w) twigsAlong(w, 0.15, 0.95, p.count, () => 0.85, rnd, F, twigs, clumps, groups);
    } else if (p.k === "tip") {
      // The page's own tip: the biggest clump on a page without children, a
      // smaller one where the children of another leave it
      if (p.at === "tip") clumps.push({ x: s.to.x + d.x * 7 * F, y: s.to.y + d.y * 7 * F, r: (18 + rnd() * 5) * F, dir: d, at: s.arc1, on: s, span, g: g0 });
      else clumps.push({ x: s.to.x, y: s.to.y + 5 * F, r: (14 + rnd() * 4) * F, dir: { x: 0, y: 1 }, at: s.arc1, on: s, span: span * 0.5, g: g0 });
      groups.push({ x: s.to.x, y: s.to.y, dx: clumps.at(-1).x - s.to.x, dy: clumps.at(-1).y - s.to.y, tip: true });
    } else fillShoots(fillOn(n, p), F, twigs, clumps, groups);
    for (let i = g0; i < groups.length; i++) groups[i].vis = p.vis ?? 1;
    for (let i = c0; i < clumps.length; i++) clumps[i].piece = p;
    p.leaf = 0;
  }
  // A young plum of one page has boughs of its own (plum.js)
  if (model.sapling && model.plum && n === model.root && !n.kids.length) {
    const c0 = clumps.length, piece = plan.pieces[0];
    youngBoughs(n, F, twigs, clumps, groups);
    for (let i = c0; i < clumps.length; i++) clumps[i].piece = piece;
  }
  // On a fallen branch they lie in the grass, not up in the air (ground.js)
  const lying = groundRootOf(n)?.lie;
  if (lying?.kind === "fallen") lieInGrass(twigs, clumps, groups, lying.rest ? -Infinity : undefined);
  // Clumps open in the order the wood reaches them, from the page's base
  const at0 = Math.min(...clumps.map((c) => c.at)), at1 = Math.max(...clumps.map((c) => c.at));
  for (const c of clumps) c.order = (c.at - at0) / (at1 - at0 || 1);
  // Leaves in each clump: on sprigs that leave the last of its twig to
  // either side in turn, the first out sideways and the last on past its
  // end, like a spray. They reach through a rounded mass, the leaves set to
  // either side of each sprig in turn and one at its tip, lit on the side
  // that faces the sun and darker under and inside it; clumps on the
  // crown's sunny side lighter overall
  const leaves = [];
  for (const c of clumps) {
    const { rnd, tones, backs } = c.piece;
    const count = Math.round((c.r / F) * 1.6 + rnd() * 5);
    const sunny = ((c.x - light.x) * SUN.x + (c.y - light.y) * SUN.y) / light.r;
    const shoots = clamp(Math.round(count / 4.5), 3, 8), per = Math.max(3, Math.round(count / shoots));
    const heading = Math.atan2(c.dir.y, c.dir.x);
    let flank = rnd() < 0.5 ? 1 : -1;
    for (let k = 0; k < shoots; k++) {
      // A sprig: from the twig to a point near the clump's rim, bowed a
      // little and arching over towards its tip
      const along = shoots > 1 ? k / (shoots - 1) : 1, from = bez(c.on, 1 - c.span * (1 - along ** 0.7));
      flank = -flank;
      const a = heading + flank * (lerp(2.1, 0.2, along) + (rnd() - 0.5) * 0.5), reach = c.r * (0.72 + rnd() * 0.3);
      const to = { x: c.x + Math.cos(a) * reach, y: c.y + Math.sin(a) * reach * 0.85 };
      const len = Math.hypot(to.x - from.x, to.y - from.y) || 1, bow = (rnd() - 0.5) * 0.5;
      const mid = { x: (from.x + to.x) / 2 - ((to.y - from.y) / len) * bow * len * 0.5, y: (from.y + to.y) / 2 + ((to.x - from.x) / len) * bow * len * 0.5 + len * 0.12 };
      const sprig = { from, c: mid, to, r: 0.44, len, at: c.at, g: c.g, order: clamp(c.order, 0, 1) * 0.8 }, si = sprigs.length;
      sprigs.push(sprig);
      let side = rnd() < 0.5 ? 1 : -1;
      for (let i = 0; i < per; i++) {
        const tip = i === per - 1;
        const t = tip ? 1 : 0.2 + 0.74 * Math.sqrt((i + 0.35 + rnd() * 0.5) / per);
        const p = quadAt(sprig, t), q = quadAt(sprig, Math.max(0, t - 0.08)), fwd = unitV(p.x - q.x, p.y - q.y);
        const ox = p.x - c.x, oy = p.y - c.y, rr = Math.min(c.r, Math.hypot(ox, oy));
        side = -side;
        // Out to one side of its sprig, then hanging: each blade swings
        // down on its stalk, most on the clump's underside
        const spun = turn(fwd, tip ? (rnd() - 0.5) * 0.7 : side * (0.5 + rnd() * 0.75)), hang = LEAF_HANG * (0.75 + 0.5 * (0.5 - oy / (2 * c.r)));
        const u = unitV(spun.x, spun.y - hang);
        const leafLen = (7.6 + rnd() * 4) * F;
        const facing = (ox * SUN.x + oy * SUN.y) / c.r;
        const lightness = 0.47 + 0.36 * facing + 0.18 * clamp(sunny, -1, 1) + 0.12 * (rr / c.r) + (rnd() - 0.5) * 0.24 - (c.inner ? 0.07 : 0);
        // The shaded side of a clump sits behind the wood. The roll is
        // made for every leaf, so a leaf turning past the line as the wood
        // moves changes only itself, never the leaves after it
        // A frame of a move keeps each leaf's side and green from the tree
        // it is laid out as, so the greens don't flicker as the light moves
        const roll = rnd(), k = c.piece.leaf++, back = backs?.[k] ?? (facing < -0.15 && roll < 0.75);
        const tone = tones?.[k] ?? clamp(Math.round((back ? lightness - 0.18 : lightness) * (LEAF_TONES - 1)), 0, LEAF_TONES - 1);
        leaves.push([p.x, p.y, u.x, u.y, leafLen, tone, back, clamp(c.order, 0, 1) * 0.8 + rnd() * 0.2, si, t]);
        if (!tones) { (c.piece.newTones ??= []).push(tone); (c.piece.newBacks ??= []).push(back); }
      }
    }
  }
  for (const p of plan.pieces) if (p.newTones) { p.tones = p.newTones; p.backs = p.newBacks; p.newTones = p.newBacks = null; }
  // A twig on its way in or out in a move, with all that grows on it, is
  // drawn towards its foot
  if (groups.some((g) => g.vis < 1)) {
    for (const l of leaves) { const g = groups[sprigs[l[8]].g]; if (g.vis < 1) { l[0] = lerp(g.x, l[0], g.vis); l[1] = lerp(g.y, l[1], g.vis); l[4] *= g.vis; } }
    for (const w of [...twigs, ...sprigs]) {
      const g = groups[w.g];
      if (g.vis >= 1) continue;
      for (const q of ["from", "c1", "c2", "c", "to"]) if (w[q]) w[q] = { x: lerp(g.x, w[q].x, g.vis), y: lerp(g.y, w[q].y, g.vis) };
      w.len = Math.max(w.len * g.vis, 1e-3);
      for (const q of ["r0", "r1", "r"]) if (w[q]) w[q] *= g.vis;
    }
    for (const g of groups) { g.dx *= g.vis; g.dy *= g.vis; }
  }
  // On a plum they are blossom (plum.js), all but a young tree's
  const worn = model.plum && groundRootOf(n)?.lie.kind !== "sapling" ? blossomed(leaves, n.page.path, model.plum) : leaves;
  const twigsGrown = Math.max(0, ...twigs.map((tw) => tw.at + tw.len * 1.5), ...sprigs.map((sp) => sp.at + sp.len * 1.5));
  return (n.crown = { twigs, sprigs, leaves: worn, groups, twigsGrown, full: null, twigPath: null, plan });
}
// The pieces of a page's crown at rest, counted on its own wood
function restPieces(n, F) {
  const s = n.segment, tip = !n.kids.length, out = [];
  const along = (w, t0, t1, every, min, max, piece) => {
    const count = clamp(Math.round((w.len * (t1 - t0)) / (every * F)), min, max);
    if (count) out.push({ ...piece, count });
  };
  if (!n.parent) along(s, 0.6, 0.97, 18, 2, 5, { k: "stem", at: "home", seed: "" });
  else if (tip) along(s, 0.25, 0.93, 15, 2, 8, { k: "stem", at: "tip", seed: "" });
  else along(s, 0.35, 0.93, 17, 2, 6, { k: "stem", at: "on", seed: "" });
  for (const l of limbsOf(n)) along(l, 0.15, 0.95, 18, 1, 6, { k: "limb", key: l.key, seed: `:${l.seed}` });
  out.push({ k: "tip", at: tip ? "tip" : "on", seed: ":tip" });
  // Its inner shoots, each with those that grow from it
  const shoots = crownFill(model).get(n.page.id) ?? [], home = [];
  shoots.forEach((sh, i) => {
    if (sh.parent < 0) {
      const w = woodOf(n)[sh.wood];
      home[i] = [{ k: "shoot", key: w?.limb ? w.key : null, t: sh.t, shoots: [], seed: `:shoot${sh.wood}:${sh.t.toFixed(2)}` }, 0];
      out.push(home[i][0]);
    } else home[i] = [home[sh.parent][0], home[sh.parent][0].shoots.length];
    home[i][0].shoots.push({ ...sh, parent: sh.parent < 0 ? -1 : home[sh.parent][1] });
  });
  return out;
}
// The wood of page n a twig or inner shoot can grow on: its own stem, then
// the limbs its children share before they part, in order
const limbsOf = (n) => model.segments.filter((l) => l.limb && l.owner === n);
const limbNamed = (n, key) => limbsOf(n).find((l) => l.key === key);
const woodOf = (n) => [n.segment, ...limbsOf(n)];
// The inner shoots of piece p, grown on page n's wood here: each from its
// place along that wood (or along the shoot it grows from), reaching as far
// the same way
function fillOn(n, p) {
  const out = [], w = p.wood ?? (p.key == null ? n.segment : limbNamed(n, p.key));
  if (!w) return out;
  for (const sh of p.shoots) {
    let from, at, r;
    if (sh.parent < 0) {
      from = bez(w, sh.t); at = w.arc0 + sh.t * w.len; r = radAt(w, sh.t);
    } else {
      const P = out[sh.parent];
      from = sh.mid ? { x: (P.from.x + P.to.x) / 2, y: (P.from.y + P.to.y) / 2 } : { ...P.to };
      at = P.at + (sh.mid ? P.len / 2 : P.len);
    }
    const to = { x: from.x + sh.to.x - sh.from.x, y: from.y + sh.to.y - sh.from.y };
    out.push({ ...sh, from, to, at, r, len: Math.hypot(to.x - from.x, to.y - from.y) });
  }
  return out;
}

// ---------- Filling the crown -------------------------------------------------------------------
// Where two limbs part wide, the middle of the crown between them would
// stand bare, with no page's twigs near it. Inner shoots grow into that gap
// from the nearest wood in leaf, each ending in a clump, and on from one
// another where the gap is wider than one shoot can reach, until the crown
// is in leaf inside its outline (the hull of the wood in leaf). They are
// that page's leaves, on its own wood, so they come and go with its
// picture; they keep off a pending page's stem, which stays a bare branch
// you can see. In tree units, times crownScale: how far apart the spots
// tried are, how near a clump must be for a spot to count as in leaf, how
// far one shoot reaches, and how far shoots keep from bare stems
const FILL_STEP = 22, FILL_COVER = 30, FILL_REACH = 52, FILL_BARE = 13;

// Page id → its inner shoots, worked out once for the tree: each { from,
// to, at, len, parent }, parent the index of the shoot in the same list it
// grows from, or -1 for one that grows from the page's wood
function crownFill(m) {
  if (m.crownFill) return m.crownFill;
  const out = (m.crownFill = new Map());
  const onGround = (n) => { for (let k = n; k; k = k.parent ? m.info.get(k.parent.id) : null) if (k.lie) return true; return false; };
  const F = crownScale(m), leafy = [], bare = [], hullPts = [];
  // wood: which of the page's pieces of wood (woodOf) the point is on
  const sample = (w, t0, n, into, wood = 0) => {
    const k = Math.max(2, Math.ceil((w.len * (1 - t0)) / (8 * F)));
    for (let i = 0; i <= k; i++) { const t = t0 + ((1 - t0) * i) / k, p = bez(w, t); into.push({ x: p.x, y: p.y, n, w, t, wood }); }
  };
  for (const n of m.branches) {
    if (onGround(n) || !n.segment) continue;
    if (!pictured(n.page)) { sample(n.segment, 0.1, n, bare); continue; }
    sample(n.segment, n.parent ? 0.25 : 0.6, n, leafy, 0);
    let k = 0;
    for (const l of m.segments) if (l.limb && l.owner === n) sample(l, 0.15, n, leafy, ++k);
    // A page's tip clump reaches past its node
    if (!n.kids.length) hullPts.push({ x: n.pos.x + n.endDir.x * 16 * F, y: n.pos.y + n.endDir.y * 16 * F });
  }
  if (leafy.length < 3) return out;
  const hull = convexHull([...hullPts, ...leafy]);
  if (hull.length < 3) return out;
  const xs = hull.map((p) => p.x), ys = hull.map((p) => p.y), step = FILL_STEP * F;
  const rnd = mulberry32(hash("fill"));
  // Points in cells a shoot's reach wide, so finding the nearest looks only
  // at the cells round a spot: anything further is out of reach anyway
  const cell = FILL_REACH * F, key = (x, y) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
  const addTo = (g, a) => { const k = key(a.x, a.y); (g.get(k) ?? g.set(k, []).get(k)).push(a); };
  const index = (list) => { const g = new Map(); for (const a of list) addTo(g, a); return g; };
  const near = (g, x, y) => {
    let best = null, d = Infinity;
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const a of g.get(`${cx + i},${cy + j}`) ?? []) { const e = Math.hypot(a.x - x, a.y - y); if (e < d) { d = e; best = a; } }
    return [best, d];
  };
  const leafyAt = index(leafy), bareAt = index(bare), tipsAt = new Map();
  let spots = [];
  for (let y = Math.min(...ys) + step / 2; y < Math.max(...ys); y += step) {
    for (let x = Math.min(...xs) + step / 2; x < Math.max(...xs); x += step) {
      const p = { x: x + (rnd() - 0.5) * step * 0.6, y: y + (rnd() - 0.5) * step * 0.6 };
      if (!insideHull(hull, p, step * 0.35)) continue;
      const [, d] = near(leafyAt, p.x, p.y);
      if (d < FILL_COVER * F || near(bareAt, p.x, p.y)[1] < FILL_BARE * F) continue;
      spots.push({ ...p, d });
    }
  }
  // Nearest the wood first, so the shoots grow outwards into the gap
  spots.sort((a, b) => a.d - b.d);
  for (let grew = true; grew && spots.length; ) {
    grew = false;
    spots = spots.filter((p) => {
      const [w, dw] = near(leafyAt, p.x, p.y), [s, ds] = near(tipsAt, p.x, p.y);
      const d = Math.min(dw, ds);
      if (d < FILL_COVER * F) return false;
      if (d > FILL_REACH * F) return true;
      const from = ds < dw ? s : w, n = from.n, list = out.get(n.page.id) ?? [];
      out.set(n.page.id, list);
      // Where it grows from, so another tree can grow it on the same wood
      // (fillOn): a piece of the page's wood and how far along, or the tip
      // or middle of another shoot. size: its clump's, kept as it moves
      const shoot = ds < dw
        ? { from: { x: s.x, y: s.y }, to: { x: p.x, y: p.y }, at: s.at, parent: s.i, mid: s.mid }
        : { from: { x: w.x, y: w.y }, to: { x: p.x, y: p.y }, at: w.w.arc0 + w.t * w.w.len, parent: -1, r: radAt(w.w, w.t), wood: w.wood, t: w.t };
      shoot.size = 14 + (hash(`${p.x}:${p.y}`) % 50) / 10;
      shoot.len = Math.hypot(p.x - shoot.from.x, p.y - shoot.from.y);
      list.push(shoot);
      const i = list.length - 1, mid = { x: (shoot.from.x + p.x) / 2, y: (shoot.from.y + p.y) / 2 };
      addTo(tipsAt, { x: p.x, y: p.y, n, i, at: shoot.at + shoot.len });
      addTo(tipsAt, { ...mid, n, i, at: shoot.at + shoot.len / 2, mid: true });
      grew = true;
      return false;
    });
  }
  return out;
}

// The convex hull of points, anticlockwise
function convexHull(points) {
  const ps = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list) => { const h = []; for (const p of list) { while (h.length >= 2 && cross(h.at(-2), h.at(-1), p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  return [...half(ps), ...half(ps.reverse())];
}
// Whether p lies inside an anticlockwise hull, at least `inset` in from its edges
function insideHull(hull, p, inset = 0) {
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length], l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    if (((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / l < inset) return false;
  }
  return true;
}

// A page's inner shoots (crownFill) as twigs, each ending in a clump a
// little darker than those at the crown's rim, as the inside of a crown is.
// A shoot that grows from another moves with it in the air
function fillShoots(shoots, F, twigs, clumps, groups) {
  if (!shoots?.length) return;
  const made = [];
  for (const sh of shoots) {
    const up = sh.parent < 0, parent = up ? null : made[sh.parent];
    const d = unitV(sh.to.x - sh.from.x, sh.to.y - sh.from.y), L = sh.len;
    // Bowed a little up towards the light, as a shoot grows
    const bow = (d.x >= 0 ? 1 : -1) * L * 0.12;
    const g = up ? groups.push({ x: sh.from.x, y: sh.from.y, dx: sh.to.x - sh.from.x, dy: sh.to.y - sh.from.y }) - 1 : parent.g;
    const twig = {
      from: sh.from, to: sh.to,
      c1: { x: sh.from.x + d.x * L * 0.35 - d.y * bow, y: sh.from.y + d.y * L * 0.35 + Math.abs(d.x) * L * 0.1 },
      c2: { x: sh.to.x - d.x * L * 0.3, y: sh.to.y - d.y * L * 0.3 + L * 0.05 },
      r0: up ? clamp((sh.r ?? 2) * 0.45, 0.8, 1.7) : parent.r0 * 0.7, r1: 0.3, len: L, at: sh.at, g,
    };
    twigs.push(twig);
    made.push(twig);
    const dir = unitV(d.x, d.y + 0.35);
    clumps.push({ x: sh.to.x + dir.x * 3 * F, y: sh.to.y + dir.y * 3 * F, r: sh.size * F, dir, at: sh.at + L, on: twig, span: 0.5, g, inner: true });
  }
}

// A point on a sprig, t of the way along
const quadAt = (sp, t) => { const u = 1 - t; return { x: u * u * sp.from.x + 2 * u * t * sp.c.x + t * t * sp.to.x, y: u * u * sp.from.y + 2 * u * t * sp.c.y + t * t * sp.to.y }; };
// A sprig as a sliver from its foot, bowed through c, to its tip: as wide
// as r at its foot, half that at its tip, so the last leaf on it is seen
// to hang from it
function sprigPath(P, fx, fy, cx, cy, tx, ty, r) {
  const d = unitV(cx - fx, cy - fy), e = unitV(tx - cx, ty - cy), h = r * 0.5, mx = (d.y + e.y) * r * 0.38, my = (d.x + e.x) * r * 0.38;
  P.moveTo(fx - d.y * r, fy + d.x * r);
  P.quadraticCurveTo(cx - mx, cy + my, tx - e.y * h, ty + e.x * h);
  P.lineTo(tx + e.y * h, ty - e.x * h);
  P.quadraticCurveTo(cx + mx, cy - my, fx + d.y * r, fy - d.x * r);
  P.closePath();
}
// The same, grown to f of its length
function sprigGrown(P, fx, fy, cx, cy, tx, ty, r, f) {
  if (f >= 1) return sprigPath(P, fx, fy, cx, cy, tx, ty, r);
  const u = 1 - f;
  sprigPath(P, fx, fy, lerp(fx, cx, f), lerp(fy, cy, f), u * u * fx + 2 * u * f * cx + f * f * tx, u * u * fy + 2 * u * f * cy + f * f * ty, r);
}
// How far a sprig of page n has grown, 0 to 1: with its clump's leaves,
// as their outlines come in a moment ahead of their green, or as they draw
// in while the page is pictured
function sprigGrowth(n, sp) {
  const g = n.leafG ?? 0, o = n.leafO ?? 0;
  const byLeaf = g > 0 ? clamp(((g - sp.order * 0.45) / 0.55 + 0.4) / 0.4, 0, 1) : 0;
  const byLine = o > 0 ? clamp((o * 1.35 - sp.order) / 0.35, 0, 1) : 0;
  return Math.max(byLeaf, byLine);
}
// A page's sprigs: all grown (1), none (0), or some growing (0.5)
const sprigStage = (n) => ((n.leafG ?? 0) >= 1 || (n.leafO ?? 0) >= 1 ? 1 : (n.leafG ?? 0) <= 0 && (n.leafO ?? 0) <= 0 ? 0 : 0.5);

// One leaf as a pointed blade from (x, y) along (ux, uy), fullest a third of
// the way out
function leafPath(P, x, y, ux, uy, L) {
  const vx = -uy, vy = ux, w = L * 0.3;
  P.moveTo(x, y);
  P.bezierCurveTo(x + ux * L * 0.22 + vx * w, y + uy * L * 0.22 + vy * w, x + ux * L * 0.68 + vx * w * 0.75, y + uy * L * 0.68 + vy * w * 0.75, x + ux * L, y + uy * L);
  P.bezierCurveTo(x + ux * L * 0.68 - vx * w * 0.75, y + uy * L * 0.68 - vy * w * 0.75, x + ux * L * 0.22 - vx * w, y + uy * L * 0.22 - vy * w, x, y);
}
// A leaf's shape: a blade, a fir's frond, or a plum's flower or bud
const leafShape = (l) => (!l[10] ? leafPath : l[10] === "bloom" ? bloomPath : l[10] === "bud" ? budPath : frondPath);
// Which path of leafPaths a leaf goes in: its green, or past the greens the
// blossom's pinks, and then the hearts of its flowers, a pink at a time, so a
// flower covers the hearts of those behind it
const isBlossom = (l) => l[10] === "bloom" || l[10] === "bud";
const LEAF_PATHS = LEAF_TONES * 3;
// A page's leaves as one path per green, for one layer, opened to g, added
// to paths when given. pose, when the tree sways, says where each leaf is
// this frame and which way it points (leafPose, sway.js). A plot opening
// can hold a leaf back until its sprig reaches it.
function leafPaths(leaves, back, g, pose = null, paths = Array.from({ length: LEAF_PATHS }, () => null), reveal = null) {
  for (let i = 0; i < leaves.length; i++) {
    const l = leaves[i];
    if (l[6] !== back) continue;
    const gi = Math.min(g >= 1 ? 1 : clamp((g - l[7] * 0.45) / 0.55, 0, 1), reveal?.(l) ?? 1);
    if (gi <= 0) continue;
    const at = pose ? pose(l, i) : l;
    const len = Math.max(l[4] * leafOpen(gi), 0.01), flower = isBlossom(l);
    leafShape(l)((paths[l[5] + (flower ? LEAF_TONES : 0)] ??= new Path2D()), at[0], at[1], at[2], at[3], len);
    if (l[10] === "bloom") heartPath((paths[l[5] + LEAF_TONES * 2] ??= new Path2D()), at[0], at[1], at[2], at[3], len);
  }
  return paths;
}
// The outlines of a page's leaves still to fill in, for one layer, in
// LINE_STEPS strengths. Growing, each leaf's outline comes a little ahead of
// its green and goes as the green fills it; waiting on a picture (o), they
// draw in from the base and a band of light runs up through them
function leafLines(leaves, back, g, o, phase, pose = null, lead = true) {
  const steps = Array.from({ length: LINE_STEPS }, () => null);
  const band = phase * 1.5 - 0.25;
  for (let i = 0; i < leaves.length; i++) {
    const l = leaves[i], len = l[4], b = l[6], order = l[7];
    if (b !== back) continue;
    const u = (g - order * 0.45) / 0.55, gi = clamp(u, 0, 1);
    if (gi >= 1) continue;
    const ahead = lead && g > 0 ? clamp((u + 0.4) / 0.4, 0, 1) : 0;
    let wait = 0, size = 1;
    if (o > 0) {
      const drawn = clamp((o * 1.35 - order) / 0.35, 0, 1);
      const light = phase < 0 ? 0.6 : Math.exp(-((order - band) ** 2) / 0.018);
      wait = drawn * (0.4 + 0.6 * light);
      size = 0.55 + 0.45 * leafOpen(drawn);
    }
    const a = Math.max(ahead, wait) * (1 - gi);
    const k = Math.ceil(a * LINE_STEPS) - 1;
    if (k < 0) continue;
    const at = pose ? pose(l, i) : l;
    leafShape(l)((steps[k] ??= new Path2D()), at[0], at[1], at[2], at[3], len * Math.max(size, ahead));
  }
  return steps;
}
// Unfolding, with a slight overshoot
const leafOpen = (x) => { const c = 1.25, u = x - 1; return 1 + (c + 1) * u * u * u + c * u * u; };

// How visible a page's twigs and leaves are: they mute with its wood
function crownAlpha(n) {
  const home = (leafHost ?? model).info.get(n.page.id);
  // A page coming or going in a move (n.fade, reshape.js) fades with it
  return (1 - 0.7 * searchDim(n.page)) * (1 - 0.86 * muteOf(home)) * (n.fade ?? 1);
}

// A tree at rest draws its grown pages from paths merged across pages, one
// per green, kept until the pages in them change; a page growing, muted or
// moving is drawn on its own
function merged(slot, pages, build, mark = () => "") {
  const m = (model.crownMerge ??= {}), key = pages.map((n) => n.page.id + mark(n)).join("\n");
  if (m[slot]?.key !== key) m[slot] = { key, paths: build(pages) };
  return m[slot].paths;
}
function mergePaths(list) {
  const out = Array.from({ length: list[0]?.length ?? 0 }, () => null);
  for (const paths of list) paths.forEach((p, i) => { if (p) (out[i] ??= new Path2D()).addPath(p); });
  return out;
}

// The shaded leaves behind the wood. It also moves every page's growth on,
// once a frame, for drawLeaves after the wood
function drawLeavesBehind(now, fr, growth) {
  let moving = false;
  for (const n of model.branches) if (stepLeaves(n, now, fr)) moving = true;
  drawLeafLayer(true, growth);
  // A tree docked beside an open page draws only when asked
  if (moving) treeNeedsPaint = true;
}
// Moves page n's leaves on to now, once a frame however many layers or
// trees draw it (a sapling at rest is drawn apart, nursery.js); true while
// they are moving
function stepLeaves(n, now, fr) {
  // Once a frame, however many trees the garden draws in it (garden.js)
  if (now !== leafNow) { leafDt = leafT ? Math.min(now - leafT, 100) : 16; leafT = leafNow = now; }
  if (n.leafAt === now) return false;
  n.leafAt = now;
  if (fr < n.arc1) { n.leafG = n.leafO = 0; return false; }
  const st = leafGrowth(n, now, leafDt);
  n.leafG = st.g;
  n.leafO = st.o;
  n.leafLead = st.lead;
  n.leafPhase = st.loadT0 == null || reduceMotion ? -1 : ((now - st.loadT0) / SHIMMER_MS) % 1;
  // Growing, or waiting on a picture with the light running through
  return (st.g > 0 && st.g < 1) || (st.o > 0 && !(reduceMotion && st.o === 1));
}

// Twigs and sprigs, then the leaves in front of the wood
function drawLeaves(fr, growth) {
  const still = [], moving = [];
  ctx.fillStyle = woodColour(0);
  for (const n of model.branches) {
    const c = crownOf(n), stage = growth?.get(n);
    if ((!c.twigs.length && !c.sprigs.length) || stage?.bark === 0) continue;
    const a = crownAlpha(n) * (stage?.bark ?? 1);
    if (a <= 0.02) continue;
    const reach = stage?.front ?? fr, grown = reach >= c.twigsGrown;
    if (grown && a === 1 && sprigStage(n) !== 0.5) { (n.sway ? moving : still).push(n); continue; }
    ctx.globalAlpha = a;
    // Swaying, each twig turns about its foot, on wood that turns too, and
    // each sprig bends with the leaves on it
    if (grown && n.sway) ctx.fill(swayTwigs(new Path2D(), n));
    else swayed(n, () => ctx.fill(twigPath(c, grown ? Infinity : reach, n, stage?.arcScale)));
  }
  ctx.globalAlpha = 1;
  const [all] = merged("twigs", still, (ps) => mergePaths(ps.map((n) => [twigPath(crownOf(n), Infinity, n)])), (n) => (sprigStage(n) ? "+" : ""));
  if (all) ctx.fill(all);
  if (moving.length) { const p = new Path2D(); for (const n of moving) swayTwigs(p, n); ctx.fill(p); }
  drawLeafLayer(false, growth);
}
// A page's twigs grown as far as the front fr has reached, and its sprigs
// as far as its leaves have (sprigGrowth); kept while its sprigs are all
// grown or none
function twigPath(c, fr, n, arcScale = 1) {
  const sprigs = sprigStage(n), keep = fr === Infinity && sprigs !== 0.5;
  if (keep && c.twigPath && c.twigSprigs === sprigs) return c.twigPath;
  const path = new Path2D();
  for (const tw of c.twigs) {
    const f = clamp((fr - tw.at) / (tw.len * arcScale * 1.5), 0, 1);
    if (f > 0) stemPath(path, tw, f, 0.4 + 0.6 * f);
  }
  if (sprigs) for (const sp of c.sprigs) {
    // A fir's skirts are needles alone, with no twig to see (fir.js)
    if (sp.skirt) continue;
    const f = Math.min(clamp((fr - sp.at) / (sp.len * arcScale * 1.5), 0, 1), sprigs === 1 ? 1 : sprigGrowth(n, sp));
    if (f > 0) sprigGrown(path, sp.from.x, sp.from.y, sp.c.x, sp.c.y, sp.to.x, sp.to.y, sp.r, f);
  }
  if (keep) { c.twigPath = path; c.twigSprigs = sprigs; }
  return path;
}
// A page's grown twigs, a group at a time, for a tree that sways: its
// sprigs are drawn where the air has bent them (swayTwigs, sway.js)
function groupPaths(c) {
  if (c.groupPaths) return c.groupPaths;
  const paths = c.groups.map(() => new Path2D());
  for (const tw of c.twigs) stemPath(paths[tw.g], tw, 1, 1);
  return (c.groupPaths = paths);
}

// Leaves that hold still, painted once for the view and shown as a picture
// until it changes: a fir's needles, and the blossom of a plot of many young
// plums, are thousands of shapes, too many to fill every frame. In a view's
// first frame, and so all through a camera move, they are painted as they are
function stillArt(slot, pages, paint) {
  const arts = (model.stillArts ??= {}), a = (arts[slot] ??= {}), view = [cam.x, cam.y, cam.k, W, H, DPR, paletteV].join();
  if (a.view !== view) { a.view = view; a.key = null; paint(); return; }
  const key = pages.map((n) => n.page.id).join("\n");
  if (a.key !== key) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of pages) for (const l of crownOf(n).leaves) { x0 = Math.min(x0, l[0] - l[4] * 1.2); x1 = Math.max(x1, l[0] + l[4] * 1.2); y0 = Math.min(y0, l[1] - l[4] * 1.2); y1 = Math.max(y1, l[1] + l[4] * 1.2); }
    const p = toScreen(x0, y1), q = toScreen(x1, y0);
    a.x = Math.max(0, Math.floor(p.x * DPR) - 1); a.y = Math.max(0, Math.floor(p.y * DPR) - 1);
    const wide = Math.min(Math.ceil(W * DPR), Math.ceil(q.x * DPR) + 1) - a.x, tall = Math.min(Math.ceil(H * DPR), Math.ceil(q.y * DPR) + 1) - a.y;
    a.key = key;
    a.art = wide > 0 && tall > 0 ? a.art ?? document.createElement("canvas") : null;
    if (a.art) {
      a.art.width = wide; a.art.height = tall;
      const shown = ctx;
      ctx = a.art.getContext("2d");
      try { ctx.setTransform(cam.k * DPR, 0, 0, -cam.k * DPR, (W / 2 - cam.x * cam.k) * DPR - a.x, (H / 2 + cam.y * cam.k) * DPR - a.y); paint(); } finally { ctx = shown; }
    }
  }
  if (!a.art) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(a.art, a.x, a.y);
  ctx.restore();
}
// Whether the open plot has more young trees in season than can sway: they
// stand still (sway.js)
const PLOT_CROWD = 8;
const plotCrowded = () => !!festive && bedOpenOn(model) && bedOpen.ids.size > PLOT_CROWD;
// The pages that carry a fir's skirts: Home, or, in an open plot, the first
// page of each young tree
const firRoots = () => model.branches.filter((n) => n === model.root || (n.sapRoot && inOpenBed(n)));
// One layer of leaves. Pages in full leaf are filled together, a green at
// a time, so the lit leaves of one page lie over the shaded leaves of the
// next whether the tree is still or swaying; a page growing or muted is
// drawn on its own, under them
function drawLeafLayer(back, growth) {
  const still = [], moving = [];
  // A fir's skirts hang on its pole, which hardly moves: once grown they are
  // drawn first and from one kept shape, however the rest sways
  const skirts = model.fir && !growth ? firRoots().filter((n) => n.leafG >= 1 && crownAlpha(n) === 1) : [];
  if (skirts.length) stillArt(back ? "skirtsBack" : "skirts", skirts, () => { for (const n of skirts) fillTones(fullLeaves(crownOf(n), back)); });
  for (const n of model.branches) {
    if (skirts.includes(n)) continue;
    const stage = growth?.get(n), c = crownOf(n);
    const g = stage ? Math.min(n.leafG ?? 0, stage.leaves) : n.leafG;
    const o = stage ? 0 : n.leafO, lead = !stage && n.leafLead;
    if (!(g > 0 || o > 0) || !c.leaves.length) continue;
    const a = crownAlpha(n);
    if (a <= 0.02) continue;
    const reveal = stage && stage.front < c.twigsGrown ? (l) => {
      const sp = c.sprigs[l[8]], len = sp.len * stage.arcScale * 1.5;
      const at = sp.at + len * l[9];
      return smooth(at, at + len * 0.3, stage.front);
    } : null;
    if (g >= 1 && a === 1 && !reveal) { (n.sway ? moving : still).push(n); continue; }
    // Swaying, every leaf is where the air has put it this frame
    const pose = leafPose(n);
    ctx.globalAlpha = a;
    if (g > 0) fillTones(g >= 1 && !pose && !reveal ? fullLeaves(c, back) : leafPaths(c.leaves, back, g, pose, undefined, reveal));
    if (g < 1 && (o > 0 || lead)) strokeLines(leafLines(c.leaves, back, g, o, n.leafPhase, pose, lead), a);
  }
  ctx.globalAlpha = 1;
  const rested = () => fillTones(merged(back ? "back" : "front", still, (ps) => mergePaths(ps.map((n) => fullLeaves(crownOf(n), back)))));
  if (still.length && plotCrowded()) stillArt(back ? "restBack" : "rest", still, rested); else rested();
  if (moving.length) {
    const paths = Array.from({ length: LEAF_PATHS }, () => null);
    for (const n of moving) leafPaths(crownOf(n).leaves, back, 1, leafPose(n), paths);
    fillTones(paths);
  }
}
// Outlines as a hairline in a middle green, with the faintest wash inside
function strokeLines(steps, a) {
  ctx.lineWidth = 0.9 / cam.k;
  ctx.lineJoin = "round";
  ctx.strokeStyle = col(model.fir ? "firLine" : inPlum() ? "plumLine" : "leafLine");
  ctx.fillStyle = col(model.fir ? "fir4" : inPlum() ? "plum4" : "leafWash");
  steps.forEach((p, k) => {
    if (!p) return;
    const s = (k + 1) / LINE_STEPS;
    ctx.globalAlpha = a * s * 0.16;
    ctx.fill(p);
    ctx.globalAlpha = a * s * 0.9;
    ctx.stroke(p);
  });
  ctx.globalAlpha = a;
}
const fullLeaves = (c, back) => (c.full ??= [leafPaths(c.leaves, true, 1), leafPaths(c.leaves, false, 1)])[back ? 0 : 1];
// Dark first, so the lit leaves lie over the shaded ones
function fillTones(paths) {
  const fill = (p, name) => { if (p) { ctx.fillStyle = col(name); ctx.fill(p); } };
  for (let i = 0; i < LEAF_TONES; i++) fill(paths[i], `${model.fir ? "fir" : "leaf"}${i}`);
  for (let i = 0; i < LEAF_TONES; i++) { fill(paths[i + LEAF_TONES], `plum${i}`); fill(paths[i + LEAF_TONES * 2], "plumHeart"); }
}
