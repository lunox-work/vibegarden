// ---------- Leaves: a page the browser opened is in leaf ---------------------------------------
// Every page is solid wood: the tree is the sitemap. Fine twigs grow off
// every page's branch; a page the browser opened is in leaf, its twigs
// ending in rounded clumps of small leaves, and a pending page stays bare,
// like a branch in winter. On a first visit the leaves come in once the wood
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
const LEAF_UP_MS = 1200, LEAF_DOWN_MS = 500;
// The outlines of a page being pictured: how fast they draw in and fade, and
// how long the light takes to run through them
const LINE_UP_MS = 800, LINE_DOWN_MS = 900, SHIMMER_MS = 1700;
// Outline strengths, drawn in this many steps
const LINE_STEPS = 5;
// Light comes from the upper right
const SUN = { x: 0.55, y: 0.83 };
// Greens, dark to light (theme.js: leaf0 … leaf6)
const LEAF_TONES = 7;
// Page id → { g: growth 0..1, o: outline 0..1, grow: the growStart it
// belongs to, loadT0: when its picture began }
const leafState = new Map();
let leafT = 0, leafHost = null;

// What a page's leaves are growing towards now: an opened page in full once
// the wood has grown, sweeping up from the trunk to the crown
function leafTarget(n, now) {
  const p = n.page;
  if (p.status !== "observed") return 0;
  if (!GROW_MS) return 1;
  const at = growStart + GROW_MS + 150 + (n.arc0 / (model.maxArc || 1)) * 700 + (hash(p.id) % 180);
  return now >= at ? 1 : 0;
}
// A page waiting on its picture: outlines only
const leafLoading = (p) => p.status !== "observed" && liveTaking?.page === p.id;

const leafEase = (v, target, dt, up, down) => (reduceMotion ? target : v < target ? Math.min(target, v + dt / up) : Math.max(target, v - dt / down));

// Moves a page's growth and outline on by dt
function leafGrowth(n, now, dt) {
  const id = n.page.id;
  let st = leafState.get(id);
  // A tree grown afresh (a first visit, another journey) starts bare
  if (!st || st.grow !== growStart) { st = { g: 0, o: 0, grow: growStart, loadT0: null }; leafState.set(id, st); }
  const loading = leafLoading(n.page);
  if (loading) st.loadT0 ??= now;
  st.g = leafEase(st.g, leafTarget(n, now), dt, LEAF_UP_MS, LEAF_DOWN_MS);
  st.o = leafEase(st.o, loading ? 1 : 0, dt, LINE_UP_MS, LINE_DOWN_MS);
  if (!st.o && !loading) st.loadT0 = null;
  return st;
}

// Where the crown sits, for the light: the middle of the pages' tips and how
// far they reach from it
function crownLight(m) {
  if (m.crownLight) return m.crownLight;
  const tips = m.branches.filter((n) => n.parent);
  if (!tips.length) return (m.crownLight = { x: 0, y: m.root.pos.y, r: 1 });
  const x = tips.reduce((s, n) => s + n.pos.x, 0) / tips.length, y = tips.reduce((s, n) => s + n.pos.y, 0) / tips.length;
  const r = Math.max(1, ...tips.map((n) => Math.hypot(n.pos.x - x, n.pos.y - y)));
  return (m.crownLight = { x, y, r });
}

// Twigs, clumps and leaves keep their size against the crown, so a big
// tree, drawn smaller to fit, is as leafy as a small one
function crownScale(m) { return clamp(crownLight(m).r / 175, 0.75, 2); }

const unitV = (x, y) => { const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; };
const turn = (d, a) => ({ x: d.x * Math.cos(a) - d.y * Math.sin(a), y: d.x * Math.sin(a) + d.y * Math.cos(a) });

// Fine twigs along one piece of wood, from t0 to t1 of it, each ending in a
// clump of leaves. scale sizes the twigs: longer near the base of a page
// without children, shorter on wood that carries on
function twigsAlong(s, t0, t1, count, scale, rnd, F, twigs, clumps) {
  let side = rnd() < 0.5 ? 1 : -1;
  for (let i = 0; i < count; i++) {
    const t = t0 + (t1 - t0) * ((i + 0.5 + (rnd() - 0.5) * 0.5) / count);
    side = rnd() < 0.85 ? -side : side;
    const p = bez(s, t), d = bezTan(s, t), r = radAt(s, t), nrm = { x: -d.y * side, y: d.x * side };
    // Out at an angle, then turning up towards the light
    const a = side * (0.6 + rnd() * 0.45);
    const out = turn(d, a), end = unitV(out.x, out.y + 0.55);
    const len = (11 + rnd() * 10) * scale(t) * F;
    // From just inside the bark, so thick wood hides the twig's foot
    const from = { x: p.x + nrm.x * r * 0.8, y: p.y + nrm.y * r * 0.8 };
    const to = { x: from.x + (out.x * 0.55 + end.x * 0.45) * len, y: from.y + (out.y * 0.55 + end.y * 0.45) * len };
    const twig = { from, c1: { x: from.x + out.x * len * 0.4, y: from.y + out.y * len * 0.4 }, c2: { x: to.x - end.x * len * 0.3, y: to.y - end.y * len * 0.3 }, to, r0: clamp(r * 0.42, 0.55, 1.5), r1: 0.3, len, at: s.arc0 + t * s.len };
    twigs.push(twig);
    clumps.push({ x: to.x + end.x * 4 * F, y: to.y + end.y * 4 * F, r: (13 + rnd() * 5) * F, dir: end, at: twig.at });
    // Now and then a side shoot halfway out, with a clump of its own
    if (rnd() < 0.5) {
      const q = bez(twig, 0.5), qd = bezTan(twig, 0.5), o2 = turn(qd, -side * (0.55 + rnd() * 0.3)), e2 = unitV(o2.x, o2.y + 0.5), l2 = len * (0.45 + rnd() * 0.15);
      const to2 = { x: q.x + (o2.x * 0.6 + e2.x * 0.4) * l2, y: q.y + (o2.y * 0.6 + e2.y * 0.4) * l2 };
      twigs.push({ from: q, c1: { x: q.x + o2.x * l2 * 0.45, y: q.y + o2.y * l2 * 0.45 }, c2: { x: to2.x - e2.x * l2 * 0.3, y: to2.y - e2.y * l2 * 0.3 }, to: to2, r0: twig.r0 * 0.6, r1: 0.25, len: l2, at: twig.at + len * 0.5 });
      clumps.push({ x: to2.x + e2.x * 3 * F, y: to2.y + e2.y * 3 * F, r: (10 + rnd() * 4) * F, dir: e2, at: twig.at + len * 0.5 });
    }
  }
}

// A page's twigs and leaves, worked out once for the tree it is in. They
// grow on all the wood that is the page's: its own stem, and the limbs its
// children share before they part, so the crown is in leaf inside as well
// as at its rim; Home's also on the top of the trunk, where the crown
// begins. twigs: stem-like curves with r0, r1 and at (the arc where the
// wood reaches them). leaves: [x, y, ux, uy, len, tone, back, order]
function crownOf(n) {
  if (n.crown) return n.crown;
  const s = n.segment, id = n.page.id, rnd = mulberry32(hash(`${id}:crown`));
  const light = crownLight(model);
  const F = crownScale(model);
  const twigs = [], clumps = [];
  const tipPage = !n.kids.length;
  const along = (w, t0, t1, every, min, max, scale) => twigsAlong(w, t0, t1, clamp(Math.round((w.len * (t1 - t0)) / (every * F)), min, max), scale, rnd, F, twigs, clumps);
  if (!n.parent) {
    // Home: the top of the trunk, where the crown begins
    along(s, 0.6, 0.97, 18, 2, 5, () => 0.9);
  } else if (tipPage) along(s, 0.25, 0.93, 15, 2, 8, (t) => 1.05 - 0.35 * t);
  else along(s, 0.35, 0.93, 17, 2, 6, () => 0.8);
  for (const l of model.segments) if (l.limb && l.owner === n) along(l, 0.15, 0.95, 18, 1, 6, () => 0.85);
  // The page's own tip: the biggest clump on a page without children, a
  // smaller one where the children of another leave it
  const d = bezTan(s, 1);
  if (tipPage) clumps.push({ x: s.to.x + d.x * 7 * F, y: s.to.y + d.y * 7 * F, r: (18 + rnd() * 5) * F, dir: d, at: s.arc1 });
  else clumps.push({ x: s.to.x, y: s.to.y + 5 * F, r: (14 + rnd() * 4) * F, dir: { x: 0, y: 1 }, at: s.arc1 });
  // Clumps open in the order the wood reaches them, from the page's base
  const at0 = Math.min(...clumps.map((c) => c.at)), at1 = Math.max(...clumps.map((c) => c.at));
  for (const c of clumps) c.order = (c.at - at0) / (at1 - at0 || 1);
  // Leaves in each clump: scattered through a rounded mass, pointing out
  // from its middle, lit on the side that faces the sun and darker under
  // and inside it; clumps on the crown's sunny side lighter overall
  const leaves = [];
  for (const c of clumps) {
    const count = Math.round((c.r / F) * 1.6 + rnd() * 5);
    const sunny = ((c.x - light.x) * SUN.x + (c.y - light.y) * SUN.y) / light.r;
    for (let i = 0; i < count; i++) {
      const a = rnd() * TAU, rr = Math.sqrt(rnd()) * c.r;
      const ox = Math.cos(a) * rr, oy = Math.sin(a) * rr * 0.85;
      const x = c.x + ox, y = c.y + oy;
      const out = unitV(ox + c.dir.x * 2, oy + c.dir.y * 2 + 1.2);
      const u = turn(out, (rnd() - 0.5) * 1.9);
      const len = (7.6 + rnd() * 4) * F;
      const facing = (ox * SUN.x + oy * SUN.y) / c.r;
      const lightness = 0.47 + 0.36 * facing + 0.18 * clamp(sunny, -1, 1) + 0.12 * (rr / c.r) + (rnd() - 0.5) * 0.24;
      // The shaded side of a clump sits behind the wood
      const back = facing < -0.15 && rnd() < 0.75;
      const tone = clamp(Math.round((back ? lightness - 0.18 : lightness) * (LEAF_TONES - 1)), 0, LEAF_TONES - 1);
      leaves.push([x, y, u.x, u.y, len, tone, back, clamp(c.order, 0, 1) * 0.8 + rnd() * 0.2]);
    }
  }
  const twigsGrown = Math.max(0, ...twigs.map((tw) => tw.at + tw.len * 1.5));
  return (n.crown = { twigs, leaves, twigsGrown, full: null, twigPath: null });
}

// One leaf as a pointed blade from (x, y) along (ux, uy), fullest a third of
// the way out
function leafPath(P, x, y, ux, uy, L) {
  const vx = -uy, vy = ux, w = L * 0.3;
  P.moveTo(x, y);
  P.bezierCurveTo(x + ux * L * 0.22 + vx * w, y + uy * L * 0.22 + vy * w, x + ux * L * 0.68 + vx * w * 0.75, y + uy * L * 0.68 + vy * w * 0.75, x + ux * L, y + uy * L);
  P.bezierCurveTo(x + ux * L * 0.68 - vx * w * 0.75, y + uy * L * 0.68 - vy * w * 0.75, x + ux * L * 0.22 - vx * w, y + uy * L * 0.22 - vy * w, x, y);
}
// A page's leaves as one path per green, for one layer, opened to g
function leafPaths(leaves, back, g) {
  const paths = Array.from({ length: LEAF_TONES }, () => null);
  for (const [x, y, ux, uy, len, tone, b, order] of leaves) {
    if (b !== back) continue;
    const gi = g >= 1 ? 1 : clamp((g - order * 0.45) / 0.55, 0, 1);
    if (gi <= 0) continue;
    (paths[tone] ??= new Path2D());
    leafPath(paths[tone], x, y, ux, uy, Math.max(len * leafOpen(gi), 0.01));
  }
  return paths;
}
// The outlines of a page's leaves still to fill in, for one layer, in
// LINE_STEPS strengths. Growing, each leaf's outline comes a little ahead of
// its green and goes as the green fills it; waiting on a picture (o), they
// draw in from the base and a band of light runs up through them
function leafLines(leaves, back, g, o, phase) {
  const steps = Array.from({ length: LINE_STEPS }, () => null);
  const band = phase * 1.5 - 0.25;
  for (const [x, y, ux, uy, len, , b, order] of leaves) {
    if (b !== back) continue;
    const u = (g - order * 0.45) / 0.55, gi = clamp(u, 0, 1);
    if (gi >= 1) continue;
    const ahead = g > 0 ? clamp((u + 0.4) / 0.4, 0, 1) : 0;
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
    leafPath((steps[k] ??= new Path2D()), x, y, ux, uy, len * Math.max(size, ahead));
  }
  return steps;
}
// Unfolding, with a slight overshoot
const leafOpen = (x) => { const c = 1.25, u = x - 1; return 1 + (c + 1) * u * u * u + c * u * u; };

// How visible a page's twigs and leaves are: they mute with its wood
function crownAlpha(n) {
  const home = (leafHost ?? model).info.get(n.page.id);
  return (query && !home?.match ? 0.3 : 1) * (1 - 0.7 * muteOf(home));
}

// A tree at rest draws its grown pages from paths merged across pages, one
// per green, kept until the pages in them change; a page growing, muted or
// moving is drawn on its own
function merged(slot, pages, build) {
  const m = (model.crownMerge ??= {}), key = pages.map((n) => n.page.id).join("\n");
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
function drawLeavesBehind(now, fr) {
  const dt = leafT ? Math.min(now - leafT, 100) : 16;
  leafT = now;
  let moving = false;
  for (const n of model.branches) {
    if (fr < n.arc1) { n.leafG = 0; continue; }
    const st = leafGrowth(n, now, dt);
    // Growing, or waiting on a picture with the light running through
    if ((st.g > 0 && st.g < 1) || (st.o > 0 && !(reduceMotion && st.o === 1))) moving = true;
    n.leafG = st.g;
    n.leafO = st.o;
    n.leafPhase = st.loadT0 == null || reduceMotion ? -1 : ((now - st.loadT0) / SHIMMER_MS) % 1;
  }
  drawLeafLayer(true);
  // A tree docked beside an open page draws only when asked
  if (moving) treeNeedsPaint = true;
}

// Twigs, then the leaves in front of the wood
function drawLeaves(fr) {
  const still = [];
  ctx.fillStyle = woodColour(0);
  for (const n of model.branches) {
    const c = crownOf(n);
    if (!c.twigs.length) continue;
    const a = crownAlpha(n);
    if (a <= 0.02) continue;
    if (fr >= c.twigsGrown && a === 1) { still.push(n); continue; }
    ctx.globalAlpha = a;
    ctx.fill(fr >= c.twigsGrown ? twigPath(c, Infinity) : twigPath(c, fr));
  }
  ctx.globalAlpha = 1;
  const [all] = merged("twigs", still, (ps) => mergePaths(ps.map((n) => [twigPath(crownOf(n), Infinity)])));
  if (all) ctx.fill(all);
  drawLeafLayer(false);
}
// A page's twigs grown as far as the front fr has reached; the whole of
// them is kept
function twigPath(c, fr) {
  if (fr === Infinity && c.twigPath) return c.twigPath;
  const path = new Path2D();
  for (const tw of c.twigs) {
    const f = clamp((fr - tw.at) / (tw.len * 1.5), 0, 1);
    if (f > 0) stemPath(path, tw, f, 0.4 + 0.6 * f);
  }
  if (fr === Infinity) c.twigPath = path;
  return path;
}

function drawLeafLayer(back) {
  const still = [];
  for (const n of model.branches) {
    const g = n.leafG, o = n.leafO;
    if (!(g > 0 || o > 0) || !crownOf(n).leaves.length) continue;
    const a = crownAlpha(n);
    if (a <= 0.02) continue;
    if (g >= 1 && a === 1) { still.push(n); continue; }
    ctx.globalAlpha = a;
    if (g > 0) fillTones(g >= 1 ? fullLeaves(crownOf(n), back) : leafPaths(crownOf(n).leaves, back, g));
    if (g < 1) strokeLines(leafLines(crownOf(n).leaves, back, g, o, n.leafPhase), a);
  }
  ctx.globalAlpha = 1;
  fillTones(merged(back ? "back" : "front", still, (ps) => mergePaths(ps.map((n) => fullLeaves(crownOf(n), back)))));
}
// Outlines as a hairline in a middle green, with the faintest wash inside
function strokeLines(steps, a) {
  ctx.lineWidth = 0.9 / cam.k;
  ctx.lineJoin = "round";
  ctx.strokeStyle = col("leafLine");
  ctx.fillStyle = col("leafWash");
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
  paths.forEach((p, tone) => { if (p) { ctx.fillStyle = col(`leaf${tone}`); ctx.fill(p); } });
}
