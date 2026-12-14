// ---------- Camera ----------------------------------------------------------------------------
const toScreen = (x, y) => ({ x: (x - cam.x) * cam.k + W / 2, y: (cam.y - y) * cam.k + H / 2 });
const toWorld = (sx, sy) => ({ x: (sx - W / 2) / cam.k + cam.x, y: cam.y - (sy - H / 2) / cam.k });
// What the whole tree's view frames: the tree in world units, and the room
// kept round it in screen pixels
function treeBox() {
  // A phone hides most labels anyway, so the crown gets the width instead
  const narrow = free.x1 - free.x0 < 520;
  // Room either side for the labels beside the outermost nodes, in screen
  // pixels since labels don't scale with the tree
  return { b: personBounds(model.bounds), top: 34, side: narrow ? 10 : 36 + 70, bottom: 30, wide: narrow ? 30 : 0 };
}
function fitView() {
  if (!model || model.empty) return { x: 0, y: 0, k: 1 };
  const fw = free.x1 - free.x0, fh = free.y1 - free.y0;
  const { b, top: padTop, side: padSide, bottom: padBottom, wide } = treeBox();
  // A sapling up close (sapling.js) is a small tree: it may come nearer
  const k = clamp(Math.min((fw - padSide * 2) / (b.maxX - b.minX + wide), (fh - padTop - padBottom) / (b.maxY - b.minY)), 0.25, model.sapling ? 3 : 2.2);
  // Stand the tree on the ground near the foot of the free area, roots
  // included; on a tall, narrow screen lift it towards the middle so the
  // spare height is not all sky
  const slack = Math.max(0, fh - padTop - padBottom - (b.maxY - b.minY) * k);
  return centreAt({ x: (b.minX + b.maxX) / 2, y: b.minY }, (free.x0 + free.x1) / 2, free.y1 - padBottom - slack * 0.4, k);
}
// Where the tree rests: the whole tree, or in the garden view the whole
// garden (garden.js)
const treeView = () => (gardenView ? gardenFit() : fitView());
// Where the tree rests while a live garden grows, from camera `at`, where it
// rests now: it stays there while all of it is in view and it fills the
// view fairly, so pages coming in, falling or leaving as saplings don't zoom
// the view in and out at every picture. It moves out when the tree no
// longer fits, and in only once the tree has shrunk well inside the view
function restView(at) {
  const goal = treeView();
  if (!at || goal.k > at.k * 1.3) return goal;
  const box = gardenView ? gardenBox() : model && !model.empty ? treeBox() : null;
  if (!box) return goal;
  const { b, top, side, bottom } = box, sx = (x) => (x - at.x) * at.k + W / 2, sy = (y) => (at.y - y) * at.k + H / 2, slack = 2;
  const shows = sx(b.minX) >= free.x0 + side - slack && sx(b.maxX) <= free.x1 - side + slack && sy(b.maxY) >= free.y0 + top - slack && sy(b.minY) <= free.y1 - bottom + slack;
  return shows ? { x: at.x, y: at.y, k: at.k } : goal;
}
// The camera that puts world point w at screen point (sx, sy) at zoom k
const centreAt = (w, sx, sy, k) => ({ x: w.x - (sx - W / 2) / k, y: w.y + (sy - H / 2) / k, k });
// An ease that leaves at speed s (1 is a steady pace the whole way, 0 from
// rest) and arrives at rest: a move that takes over from one under way
// starts as fast as that one was going, so nothing stops dead on the way
const easeFrom = (s) => {
  s = clamp(s, 0, 3);
  return (t) => s * t + (3 - 2 * s) * t * t + (s - 2) * t * t * t;
};
// How fast a move under way (t0, dur, ease) is going now, as the speed of
// a move over dur ms that carries on from here to about the same place
function carrySpeed(fx, now, dur) {
  if (!fx) return 0;
  const ease = fx.ease ?? easeInOutCubic, t = clamp((now - fx.t0) / fx.dur, 0, 1);
  if (t >= 1) return 0;
  const h = 1 / 240, a = Math.max(0, t - h), b = Math.min(1, t + h);
  const speed = (ease(b) - ease(a)) / (b - a), left = 1 - ease(t);
  return left > 1e-3 ? (speed * dur) / (fx.dur * left) : 0;
}
// A move over dur ms that takes over from the move `was` under way at now:
// its ease and its time. Faster than an ease can leave at, it takes less
// time, so it still leaves as fast as the other was going
function carryOn(was, now, dur, ease = easeInOutCubic) {
  if (!was) return { ease, dur };
  const s = carrySpeed(was, now, dur);
  return s > 3 ? { ease: easeFrom(3), dur: (dur * 3) / s } : { ease: easeFrom(s), dur };
}
// When a move starts: at the frame last drawn, whose pose it starts from,
// so its first frame moves as far as any other (frameNow, draw-tree.js)
const moveStart = () => { const now = performance.now(); return now - frameNow < 60 ? frameNow : now; };
// Where a camera move is going
const camGoal = (anim) => (typeof anim.to === "function" ? anim.to() : anim.to);
// Moves the camera over a time scaled by how far it goes: a longer way takes
// longer, never under a third of a second
// A target may be a function: it is asked again every frame, so the camera
// can follow a frame that is itself changing size. A flight under way hands
// its speed on to the next, so a change of mind never stops dead
function flyTo(target, fixedDur, ease = easeInOutCubic) {
  const goal = typeof target === "function" ? target() : target;
  if (reduceMotion || fixedDur === 0) { camAnim = null; Object.assign(cam, goal); positionPoints(); return; }
  const from = { ...cam }, now = moveStart();
  const dist = Math.hypot((goal.x - from.x) * from.k, (goal.y - from.y) * from.k) + Math.abs(Math.log(goal.k / from.k)) * 400;
  const way = carryOn(ease === easeInOutCubic ? camAnim : null, now, fixedDur ?? clamp(dist * 1.1, 340, 900), ease);
  camAnim = { from, to: target, t0: now, dur: way.dur, ease: way.ease, W0: W, H0: H };
}
