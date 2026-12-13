// ---------- Reshape: one tree into another ------------------------------------------------------
// A live garden's new snapshot moves the tree into its new shape instead of
// growing it again. A page in both trees slides to its new place and girth;
// one only in the new tree grows out of the page it hangs from. The camera
// moves in step.
// Each frame is a model of its own, grown from the two trees' shapes blended
// (buildModel's shape). Forks split as in the old tree until halfway, then
// as in the new, so the first and last frames are exactly the two trees
const RESHAPE_MS = reduceMotion ? 0 : 820;
let reshapeFx = null;

// Call with the tree on screen before the change (from), after the new
// model is in place and the camera has its new goal
function startReshape(from, camFrom) {
  if (!RESHAPE_MS || !from || from.empty || !model || model.empty) { reshapeFx = null; return; }
  const to = model, now = performance.now();
  const goal = camAnim ? (typeof camAnim.to === "function" ? camAnim.to() : camAnim.to) : { ...cam };
  // The camera starts from where it was, and arrives with the tree
  camAnim = { from: camFrom, to: camAnim ? camAnim.to : goal, t0: now, dur: RESHAPE_MS, W0: W, H0: H };
  Object.assign(cam, camFrom);
  reshapeFx = { from, to, t0: now, last: null };
  growStart = -Infinity;
}

// Where a page not in tree m sits there: at the nearest page above it that is
function anchorIn(m, id) {
  let n = reshapeFx.to.info.get(id);
  while (n && !m.info.has(n.page.id)) n = n.parent ? reshapeFx.to.info.get(n.parent.id) : null;
  return (n ? m.info.get(n.page.id) : m.root).pos;
}

// The model to draw this frame, or null once the move is over
function reshapeFrame(now) {
  const fx = reshapeFx, t = clamp((now - fx.t0) / RESHAPE_MS, 0, 1);
  if (t >= 1) {
    // Landed: labels settle on the real tree, and new ones come in
    reshapeFx = null;
    positionPoints();
    fx.then?.();
    return null;
  }
  const e = easeInOutCubic(t), early = e < 0.5;
  // A piece on the ground (ground.js): its foot goes down from where it
  // joined, or rises back there
  const shape = { pos: new Map(), weight: new Map(), theta: new Map(), split: new Map(), foot: new Map(), off: new Map(), rest: new Map() };
  for (const id of fx.to.info.keys()) {
    const a = fx.from.info.get(id), b = fx.to.info.get(id);
    const pa = a ? a.pos : anchorIn(fx.from, id), pb = b.pos;
    shape.pos.set(id, { x: lerp(pa.x, pb.x, e), y: lerp(pa.y, pb.y, e) });
    shape.weight.set(id, lerp(a?.weight ?? 0, b.weight, e));
    shape.theta.set(id, (early ? a ?? b : b).theta);
    shape.split.set(id, (early ? a : b)?.weight ?? 0);
    if (a?.lie || b.lie) {
      const fa = a ? (a.lie ? a.lie.foot : a.from) : anchorIn(fx.from, id), fb = b.lie ? b.lie.foot : b.from;
      shape.foot.set(id, { x: lerp(fa.x, fb.x, e), y: lerp(fa.y, fb.y, e) });
      shape.off.set(id, (b.lie ?? a.lie).kind);
      // Where it rests on a garden's lawn, so its pot fades from there
      shape.rest.set(id, (b.lie ?? a.lie).rest);
    }
  }
  const m = buildModel(role, shape);
  fx.last = m;
  followPoints(m);
  return m;
}
