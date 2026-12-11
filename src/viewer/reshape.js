// ---------- Reshape: one tree into another ------------------------------------------------------
// Changing the filter moves the tree into its new shape instead of growing
// it again. A page in both trees slides to its new place and girth; a page
// only in the old one draws back into the page it grows from, and one only
// in the new grows out of it. A leaf in both stays on its page as the page
// moves; the rest shrink away or grow in. The camera moves in step.
// Each frame is a model of its own, grown from the two trees' shapes blended
// (buildModel's shape). Forks split as in the old tree until halfway, then
// as in the new, so the first and last frames are exactly the two trees
const RESHAPE_MS = reduceMotion ? 0 : 750;
let reshapeFx = null;

// Call with the tree on screen before the change (from, keepFrom), after the
// new model is in place and the camera has its new goal
function startReshape(from, keepFrom, keepTo, camFrom) {
  if (!RESHAPE_MS || !from || from.empty || !model || model.empty) { reshapeFx = null; return; }
  const to = model, now = performance.now();
  const goal = camAnim ? (typeof camAnim.to === "function" ? camAnim.to() : camAnim.to) : { ...cam };
  // The camera starts from where it was, and arrives with the tree
  camAnim = { from: camFrom, to: camAnim ? camAnim.to : goal, t0: now, dur: RESHAPE_MS, W0: W, H0: H };
  Object.assign(cam, camFrom);
  const keep = !keepFrom || !keepTo ? null : (l) => keepFrom(l) || keepTo(l);
  // Both trees' pages, for who hangs from whom
  const union = buildModel(role, keep);
  const byKey = (items) => new Map((items ?? []).map((u) => [u.key, u]));
  reshapeFx = {
    from, to, union, keep, t0: now,
    a: byKey(from.items), b: byKey(layoutLeaves(to, goal.k)),
    muteK: new Map(from.muteK), last: null,
  };
  growStart = -Infinity;
}

// Where a page not in tree m sits there: at the nearest page above it that is
function anchorIn(m, id) {
  let n = reshapeFx.union.info.get(id);
  while (n && !m.info.has(n.page.id)) n = n.parent ? reshapeFx.union.info.get(n.parent.id) : null;
  return (n ? m.info.get(n.page.id) : m.root).pos;
}

// The model to draw this frame, or null once the move is over
function reshapeFrame(now) {
  const fx = reshapeFx, t = clamp((now - fx.t0) / RESHAPE_MS, 0, 1);
  if (t >= 1) {
    reshapeFx = null;
    // The new tree's leaves are already out: no second pop
    for (const u of fx.to.items) fx.to.born.set(u.key, -1e9);
    fx.to.muteK = fx.muteK;
    return null;
  }
  const e = easeInOutCirc(t), early = e < 0.5;
  const shape = { pos: new Map(), weight: new Map(), theta: new Map(), split: new Map() };
  for (const id of fx.union.info.keys()) {
    const a = fx.from.info.get(id), b = fx.to.info.get(id);
    const pa = a ? a.pos : anchorIn(fx.from, id), pb = b ? b.pos : anchorIn(fx.to, id);
    shape.pos.set(id, { x: lerp(pa.x, pb.x, e), y: lerp(pa.y, pb.y, e) });
    shape.weight.set(id, lerp(a?.weight ?? 0, b?.weight ?? 0, e));
    shape.theta.set(id, (early ? a ?? b : b ?? a).theta);
    shape.split.set(id, (early ? a : b)?.weight ?? 0);
  }
  const m = buildModel(role, fx.keep, shape);
  // Leaves keep their offset from their page's node, blended between the two
  // trees; one in only one tree shrinks away early or grows in late
  const items = [];
  for (const key of new Set([...fx.a.keys(), ...fx.b.keys()])) {
    const ua = fx.a.get(key), ub = fx.b.get(key), u0 = ub ?? ua;
    const n = m.info.get(u0.n.page.id);
    if (!n) continue;
    const rel = (u) => ({ x: u.x - u.n.pos.x, y: u.y - u.n.pos.y, cx: u.cx - u.n.pos.x, cy: u.cy - u.n.pos.y });
    const ra = ua && rel(ua), rb = ub && rel(ub);
    const r = ra && rb ? { x: lerp(ra.x, rb.x, e), y: lerp(ra.y, rb.y, e), cx: lerp(ra.cx, rb.cx, e), cy: lerp(ra.cy, rb.cy, e) } : ra ?? rb;
    const ang = ua && ub ? Math.atan2(ua.dy, ua.dx) + angleTo(Math.atan2(ua.dy, ua.dx), Math.atan2(ub.dy, ub.dx)) * e : Math.atan2(u0.dy, u0.dx);
    const scale = ua && ub ? lerp(ua.scale ?? 1, 1, e) : ua ? (ua.scale ?? 1) * (1 - smooth(0, 0.55, e)) : smooth(0.45, 1, e);
    items.push({
      key, n, cluster: u0.cluster, kind: u0.kind, leaves: u0.leaves, status: u0.status, arc: 0, scale,
      x: n.pos.x + r.x, y: n.pos.y + r.y, cx: n.pos.x + r.cx, cy: n.pos.y + r.cy,
      dx: Math.cos(ang), dy: Math.sin(ang), L: ua && ub ? lerp(ua.L, ub.L, e) : u0.L,
    });
  }
  Object.assign(m, { items, born: { get: () => -1e9, set() {} }, muteK: fx.muteK });
  fx.last = m;
  return m;
}
// The shorter way round from angle a to angle b
const angleTo = (a, b) => ((b - a + 3 * Math.PI) % TAU) - Math.PI;
