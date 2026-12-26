// ---------- Sway: a tree at rest moves in the air -----------------------------------------------
// While the tree sits untouched in the tree view, a light wind moves it, so
// it reads as alive. The wind blows from the left and is never even: it
// comes in gusts, patches of moving air carried across the crown with
// lulls between them, in breezier and calmer spells. Nothing follows the
// wind exactly. Every piece that can move is sprung: the air pushes it, it
// gives, overshoots and settles at its own pace, so no two move in step.
// Three sizes of thing move, each carried by the one before:
// - a page's wood (its own stem and the limbs its children share), with its
//   line, node and label, turns about the foot of its stem: thick wood a
//   little and slowly, thin wood more and quicker, the trunk barely;
// - each twig, with what grows on it, turns about its own foot, further and
//   quicker than the wood it grows from, and shakes while a gust is on it:
//   its sprigs and leaves lean and shake with it, so a twig moves with its
//   leaves and not with the wood;
// - each sprig bends a little more from its foot towards where the air is
//   going, and its leaves go with it: a leaf never leaves the sprig it sits
//   on. The sprigs on a page's own tip grow from its wood, with no twig to
//   carry them, so they lean and shake by themselves. On top of that each
//   leaf turns a little on its stalk at a pace of its own.
// How the air turns a piece depends on which way the piece points: upright
// wood leans downwind, wood reaching sideways bobs.
// It calms as soon as the tree is touched: a hover, focus, a selection, a
// search, the camera or the tree moving, Traffic, an open page. What is
// drawn for those (the lifted wood, trails, edges, hit testing) stays on
// the tree at rest. Off under reduced motion, and off for a tree whose
// frames grow slow while it sways
const SWAY_IN_MS = 1400, SWAY_OUT_MS = 250;
// How far a piece gives in a steady wind of 1, in radians: a page's wood at
// its thinnest (less on thicker), the trunk, a twig, a sprig at its tip, a
// leaf on its stalk; and how far a twig, or a sprig on a page's tip, shakes
// and a leaf trembles either way in a gust
const GIVE_STEM = 0.005, GIVE_HOME = 0.0006, GIVE_TWIG = 0.13, GIVE_SPRIG = 0.17, GIVE_LEAF = 0.07, SHAKE = 0.06, TREMBLE = 0.05;
// How much of its lean and shake a sprig on a twig has of its own, on top of
// its twig's
const SPRIG_OWN = 0.3;
// A gust is this much of the crown wide, and takes this many seconds to
// cross all of it: part of the tree is in it while the rest is not yet, or
// no longer
const GUST_SHARE = 0.5, GUST_CROSS_S = 4.2;
// How much a piece lags when the wood it grows from speeds up or slows
const WHIP = 0.8;
// Frames slower than this on average while swaying turn it off for the tree
const SWAY_BUDGET_MS = 12;
let swayAmp = 0, swayT = 0, swayModel = null, swayOff = false, swayCost = 0, swayLabels = false, swayTop = 1, swayNow = 0;
// Every page's springs, by page id: a new model of the same tree (a live
// snapshot, each frame of a reshape) carries on from where the air had its
// wood and twigs, rather than snapping them back to rest
const swayMem = new Map();
// The size of a gust and how fast the air moves, in the tree's own units
let gustSize = 200, gustSpeed = 100;
// What windAt found: how hard the air blows from the left (next to nothing
// in a lull, about 1 in a gust, now and then more) and how much it lifts
let windW = 0, windV = 0;

function swayWanted() {
  return !reduceMotion && !swayOff && !plotCrowded() && mode === "tree" && pointsShown && !reshapeFx && !camAnim && !hotSec && !lit.size && !focusSec && !secFlash && !query && !selectedPage() && !trafficOn && front(performance.now()) >= model.maxArc && veinFront(performance.now()) === Infinity;
}

// Smooth noise, 0 to 1, the same at the same place: what the air is made of
function airGrain(i, j) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function air(x, y) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
  return lerp(lerp(airGrain(i, j), airGrain(i + 1, j), su), lerp(airGrain(i, j + 1), airGrain(i + 1, j + 1), su), sv);
}
// The wind at a place, into windW and windV: a faint draught that is never
// quite still, and gusts carried across from the left, stronger in a
// breezy spell, with a finer ripple running through it all a little ahead
function windAt(x, y, t) {
  const spell = smooth(0.2, 0.8, air(t / 7, 3.7));
  const gust = smooth(0.42, 0.8, air((x - gustSpeed * t) / gustSize, y / (gustSize * 1.3) + t * 0.05));
  const ripple = air((x - gustSpeed * 1.5 * t) / (gustSize * 0.3), y / (gustSize * 0.4) - t * 0.21);
  windW = 0.08 + 0.2 * ripple + (0.3 + 0.8 * spell) * gust * (0.75 + 0.5 * ripple);
  windV = windW * 1.3 * (air((x - gustSpeed * t) / (gustSize * 0.45) + 31.4, y / (gustSize * 0.45) + t * 0.33) - 0.5);
}

// How a piece shakes in the air w at time t, -1 to 1 and more in a strong
// gust: own (0 to 1) and i give it a pace and moments of its own
function shakeOf(w, own, i, t) {
  const moment = 0.5 + 0.5 * Math.sin(t * (0.7 + own) + i * 2.4);
  return w * Math.sqrt(w) * moment * Math.sin(t * (5.5 + 4.5 * own) + i * 1.7);
}

// Moves a sprung piece (th: its turn, v: how fast it turns) on by dt
// seconds towards the turn the air would hold it at, and says how hard it
// was pushed, for what grows on it
function swaySpring(s, to, push, dt) {
  const steps = Math.ceil(dt / 0.02), h = dt / steps;
  let acc = 0;
  for (let i = 0; i < steps; i++) {
    acc = s.w0 * s.w0 * (to - s.th) - 2 * s.z * s.w0 * s.v - push;
    s.v += acc * h;
    s.th += s.v * h;
  }
  return acc;
}

// An affine map [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f
const swayMul = (P, R) => [P[0] * R[0] + P[2] * R[1], P[1] * R[0] + P[3] * R[1], P[0] * R[2] + P[2] * R[3], P[1] * R[2] + P[3] * R[3], P[0] * R[4] + P[2] * R[5] + P[4], P[1] * R[4] + P[3] * R[5] + P[5]];
const swayTurn = (a, p) => { const c = Math.cos(a), s = Math.sin(a); return [c, s, -s, c, p.x - c * p.x + s * p.y, p.y - s * p.x - c * p.y]; };
const swayAt = (M, p) => ({ x: M[0] * p.x + M[2] * p.y + M[4], y: M[1] * p.x + M[3] * p.y + M[5] });

// What makes a page's wood its own: how readily it gives, how fast it
// swings back and how soon it settles. Thin wood gives more and is
// quicker; no two pages are quite alike
function swayWood(n) {
  const rnd = mulberry32(hash(`${n.page.id}:air`)), s = n.segment;
  const d = unitV(s.to.x - s.from.x, s.to.y - s.from.y);
  const was = swayMem.get(n.page.id), th = was?.s.th ?? 0, v = was?.s.v ?? 0;
  let st;
  if (!n.parent) st = { th, v, dx: 0, dy: 1, give: GIVE_HOME, w0: TAU / 4.2, z: 0.5, jx: rnd() * 90, rnd };
  else {
    const thin = clamp(1.25 - n.r / model.root.r, 0.25, 1), period = lerp(3.4, 1.5, (thin - 0.25) / 0.75) * (0.82 + 0.36 * rnd());
    // Wood high in the crown is out in the wind; wood low inside it is sheltered
    const open = 0.7 + 0.5 * clamp(n.pos.y / swayTop, 0, 1);
    st = { th, v, dx: d.x, dy: d.y, give: GIVE_STEM * thin * open, thin, w0: TAU / period, z: 0.24 + 0.16 * rnd() + 0.12 * (1 - thin), jx: rnd() * 90, rnd };
  }
  swayMem.set(n.page.id, { s: st, groups: was?.groups ?? null });
  return (n.swayS = st);
}
// The same for a twig: a longer one gives more and swings slower. It
// carries on from the twig in its place on the tree before (was)
function swayTwig(g, rnd, was) {
  const len = Math.hypot(g.dx, g.dy) || 1, long = clamp(len / (22 * crownScale(model)), 0.3, 1.3);
  g.ux = g.dx / len; g.uy = g.dy / len;
  g.th = was?.th ?? 0; g.v = was?.v ?? 0;
  g.give = GIVE_TWIG * (0.45 + 0.6 * long) * (0.8 + 0.4 * rnd());
  g.w0 = TAU / ((0.6 + 0.55 * long) * (0.85 + 0.3 * rnd()));
  g.z = 0.2 + 0.14 * rnd();
  g.own = rnd();
  g.set = true;
}

// Moves the sway on, once a frame, before anything is drawn: each page's
// map in n.sway (null at rest), its twigs' maps in its crown's groups, and
// its label with it
function swayStep(now) {
  const dt = swayT ? Math.min(now - swayT, 100) : 16;
  swayT = now;
  if (model !== swayModel) {
    // A reshape's frame is the same tree on its way: what it cost stays
    if (!model.frame) { swayOff = false; swayCost = 0; }
    swayModel = model;
    swayTop = Math.max(1, ...model.branches.map((n) => n.pos.y));
    const span = Math.max(120, model.bounds.maxX - model.bounds.minX);
    gustSize = span * GUST_SHARE; gustSpeed = span / GUST_CROSS_S;
  }
  const want = swayWanted() ? 1 : 0;
  // In slowly, as a breeze gets up; out quickly and at a steady pace, so a
  // touched tree is still within a moment
  swayAmp = reduceMotion ? 0 : want ? swayAmp + (1 - swayAmp) * (1 - Math.exp(-dt / SWAY_IN_MS)) : Math.max(0, swayAmp - dt / SWAY_OUT_MS);
  if (swayAmp < 0.003) swayAmp = 0;
  // A flight or a new shape stills it too, over a moment (swayWanted): the
  // labels ride on the swayed nodes all the while (swayLabelsMove,
  // followPoints), so they are never placed twice
  if (!swayAmp) {
    if (model.swaying) {
      // Everything comes to rest where it grew, and starts from there
      for (const n of model.branches) {
        n.sway = n.swayDM = null;
        if (n.swayS) n.swayS.th = n.swayS.v = 0;
        if (n.crown) for (const g of n.crown.groups) g.th = g.v = 0;
      }
      model.swaying = false;
    }
    if (swayLabels) { swayLabels = false; swayLabelsMove(); }
    return;
  }
  model.swaying = true;
  // A tree docked beside an open page draws only when asked
  treeNeedsPaint = true;
  const t = (swayNow = now / 1000), h = dt / 1000, ampAll = swayAmp;
  // P: the map of the wood this page grows from, A: how far that has
  // turned in all, push: how hard it is speeding up. A piece on the ground
  // (ground.js) grows from nothing that moves: a fallen one lies still, a
  // sapling moves from its own foot
  (function turn(n, P, A, push, still) {
    const amp = still ? 0 : ampAll;
    const s = n.swayS ?? swayWood(n);
    windAt(n.pos.x, n.pos.y, t);
    // A page in leaf catches more air than a bare one; thin wood also
    // shivers a little by itself
    const sail = 0.7 + 0.3 * (n.leafG ?? 0), shiver = s.thin ? 0.5 * s.thin * (air(t * 0.8 + s.jx, s.jx) - 0.5) : 0;
    const acc = swaySpring(s, s.give * sail * (s.dx * windV - s.dy * windW * (1 + shiver)), WHIP * push, h);
    const a = s.th * amp;
    n.sway = swayMul(P, swayTurn(a, n.segment.from));
    n.swayDM = null;
    n.swayA = A + a;
    const c = crownOf(n), leafy = n.leafG > 0 ? 1 : 0.5;
    const mem = swayMem.get(n.page.id), before = mem && mem.groups !== c.groups ? mem.groups : null;
    if (mem) mem.groups = c.groups;
    for (let k = 0; k < c.groups.length; k++) {
      const g = c.groups[k];
      if (!g.set) swayTwig(g, s.rnd, before?.[k]);
      windAt(g.x, g.y, t);
      g.w = windW; g.lift = windV;
      // The tip's sprigs grow from the page's wood: nothing turns under them
      if (g.tip) { g.m = n.sway; g.a = n.swayA; continue; }
      swaySpring(g, g.give * leafy * (g.ux * windV - g.uy * windW), WHIP * (push + acc), h);
      // In a gust the twig shakes, at its own pace and in its own moments,
      // and everything on it shakes with it
      const b = amp * (g.th + SHAKE * shakeOf(windW, g.own, k, t));
      g.m = swayMul(n.sway, swayTurn(b, g));
      g.a = n.swayA + b;
    }
    // Each sprig bends from its foot, least there and most at its tip, by
    // how the air crosses it: a little on a twig, which leans and shakes for
    // it, and all of it on the page's tip
    for (let j = 0; j < c.sprigs.length; j++) {
      const sp = c.sprigs[j], g = c.groups[sp.g], m = g.m, f = sp.from;
      if (sp.ux == null) { const u = unitV(sp.to.x - f.x, sp.to.y - f.y); sp.ux = u.x; sp.uy = u.y; sp.own = (j * 0.61803) % 1; }
      const mine = sp.skirt ? 0 : g.tip ? 1 : SPRIG_OWN;
      const phi = amp * mine * (GIVE_SPRIG * (0.75 + 0.5 * sp.own) * (sp.ux * g.lift - sp.uy * g.w) + SHAKE * shakeOf(g.w, sp.own, j, t));
      const c1 = Math.cos(phi * 0.5), s1 = Math.sin(phi * 0.5), c2 = Math.cos(phi), s2 = Math.sin(phi);
      const cx = f.x + c1 * (sp.c.x - f.x) - s1 * (sp.c.y - f.y), cy = f.y + s1 * (sp.c.x - f.x) + c1 * (sp.c.y - f.y);
      const tx = f.x + c2 * (sp.to.x - f.x) - s2 * (sp.to.y - f.y), ty = f.y + s2 * (sp.to.x - f.x) + c2 * (sp.to.y - f.y);
      const at = (sp.at_ ??= [0, 0, 0, 0, 0, 0]);
      at[0] = m[0] * f.x + m[2] * f.y + m[4]; at[1] = m[1] * f.x + m[3] * f.y + m[5];
      at[2] = m[0] * cx + m[2] * cy + m[4]; at[3] = m[1] * cx + m[3] * cy + m[5];
      at[4] = m[0] * tx + m[2] * ty + m[4]; at[5] = m[1] * tx + m[3] * ty + m[5];
      sp.phi = phi; sp.a = g.a; sp.w = g.w;
    }
    for (const k of n.kids) k.lie ? turn(k, [1, 0, 0, 1, 0, 0], 0, 0, still || k.lie.kind === "fallen") : turn(k, n.sway, n.swayA, push + acc, still);
  })(model.root, [1, 0, 0, 1, 0, 0], 0, 0, false);
  swayLabels = true;
  swayLabelsMove();
}

// Where a page's leaves are this frame, for leafPaths: each on its sprig
// where the air has bent it, turned as the sprig is there, and turning a
// little on its own stalk, trembling in a gust. null for a tree at rest
const LEAF_AT = [0, 0, 0, 0];
function leafPose(n) {
  if (!n.sway) return null;
  const S = n.crown.sprigs, t = swayNow, amp = swayAmp;
  return (l, i) => {
    const sp = S[l[8]], p = sp.at_, at = l[9], u = 1 - at, ux = l[2], uy = l[3];
    // Every leaf has its own pace: i stands in for it
    const own = (i * 0.61803) % 1;
    const a = sp.a + sp.phi * at + amp * (GIVE_LEAF * (0.6 + 0.8 * own) * -uy * sp.w + TREMBLE * sp.w * Math.sin(t * (9 + 7 * own) + i * 1.7));
    const co = Math.cos(a), si = Math.sin(a);
    LEAF_AT[0] = u * u * p[0] + 2 * u * at * p[2] + at * at * p[4]; LEAF_AT[1] = u * u * p[1] + 2 * u * at * p[3] + at * at * p[5];
    LEAF_AT[2] = co * ux - si * uy; LEAF_AT[3] = si * ux + co * uy;
    return LEAF_AT;
  };
}
// Adds a page's twigs and sprigs to into as they are this frame: each
// twig's group turned, each sprig bent and grown as far as its leaves
function swayTwigs(into, n) {
  const c = n.crown, paths = groupPaths(c);
  c.groups.forEach((g, i) => into.addPath(paths[i], new DOMMatrix(g.m)));
  const stage = sprigStage(n);
  if (stage) for (const sp of c.sprigs) {
    if (sp.skirt) continue;
    const p = sp.at_, f = stage === 1 ? 1 : sprigGrowth(n, sp);
    if (f > 0) sprigGrown(into, p[0], p[1], p[2], p[3], p[4], p[5], sp.r, f);
  }
  return into;
}

// Labels ride with their page's node
function swayLabelsMove() {
  if (!pointsShown) return;
  for (const n of model.branches) {
    if (!n.el || !n.segment) continue;
    // On its node, where the air has put it
    const p = nodeOnScreen(n);
    n.el.style.transform = `translate(${p.x}px,${p.y}px)`;
  }
}

// The page whose wood a piece is: a limb is its owner's
const swayPage = (w) => (w.limb ? w.owner : w.node);
// Page n's map as a DOMMatrix, for Path2D.addPath
const swayDOM = (n) => (n.swayDM ??= new DOMMatrix(n.sway));
// Runs draw with the canvas turned as page n is, or as it is when still
function swayed(n, draw) {
  if (!n?.sway) return draw();
  ctx.save();
  ctx.transform(...n.sway);
  try { return draw(); } finally { ctx.restore(); }
}
// Adds path (in the tree's own place) to into, turned as page n is
function swayAdd(into, path, n) {
  if (n?.sway) into.addPath(path, swayDOM(n));
  else into.addPath(path);
}

// Keeps the sway off for a tree whose frames grow slow while it sways
function swayCostNote(ms) {
  if (!swayAmp) return;
  swayCost = swayCost ? swayCost * 0.95 + ms * 0.05 : ms;
  if (swayCost > SWAY_BUDGET_MS) swayOff = true;
}
