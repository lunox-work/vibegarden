// ---------- Camera ----------------------------------------------------------------------------
const toScreen = (x, y) => ({ x: (x - cam.x) * cam.k + W / 2, y: (cam.y - y) * cam.k + H / 2 });
const toWorld = (sx, sy) => ({ x: (sx - W / 2) / cam.k + cam.x, y: cam.y - (sy - H / 2) / cam.k });
function fitView() {
  if (!model || model.empty) return { x: 0, y: 0, k: 1 };
  const fw = free.x1 - free.x0, fh = free.y1 - free.y0;
  // A phone hides most labels anyway, so the crown gets the width instead
  const narrow = fw < 520;
  const b = model.bounds, padTop = 34, padSide = narrow ? 10 : 36, padBottom = 30;
  const k = clamp(Math.min((fw - padSide * 2) / (b.maxX - b.minX + (narrow ? 30 : 160)), (fh - padTop - padBottom) / (b.maxY - b.minY)), 0.25, 2.2);
  // Stand the tree on the ground near the foot of the free area, roots
  // included; on a tall, narrow screen lift it towards the middle so the
  // spare height is not all sky
  const slack = Math.max(0, fh - padTop - padBottom - (b.maxY - b.minY) * k);
  return centreAt({ x: (b.minX + b.maxX) / 2, y: b.minY }, (free.x0 + free.x1) / 2, free.y1 - padBottom - slack * 0.4, k);
}
// A section zoomed in on: its wood, from collar to the forks it divides
// by, and its leaves, as large as the free area allows up to FOCUS_MAX_K,
// centred in it with room left for its label. Its leaves are laid out at
// the size they have zoomed in (past a zoom of 1.25 they are drawn at
// their world size) so the frame holds them once it lands. The bounds are
// worked out once per section and tree, since a flight asks for its
// target every frame
const FOCUS_MAX_K = 6;
let focusBox = null;
function sectionBounds(n) {
  if (focusBox?.n === n && focusBox.model === model) return focusBox.b;
  const b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
  const take = (x, y, r = 0) => { b.x0 = Math.min(b.x0, x - r); b.x1 = Math.max(b.x1, x + r); b.y0 = Math.min(b.y0, y - r); b.y1 = Math.max(b.y1, y + r); };
  for (const w of n.wood) for (const s of w.samples) take(s.x, s.y, s.r);
  const items = layoutLeaves(model, 2);
  for (const u of items) if (u.n === n) { take(u.x, u.y); take(u.x + u.dx * u.L, u.y + u.dy * u.L, u.L * 0.3); }
  // Back to the leaves for the zoom on screen
  layoutLeaves();
  focusBox = { n, model, b };
  return b;
}
function focusView() {
  const n = focused && model && !model.empty ? model.info.get(focused) : null;
  if (!n?.wood) return fitView();
  const b = sectionBounds(n);
  const fw = free.x1 - free.x0, fh = free.y1 - free.y0, tight = fw < 520;
  // Room for the label beside the stem, and air above and below
  const padX = tight ? 24 : 150, padY = tight ? 28 : 56;
  const k = clamp(Math.min((fw - padX * 2) / Math.max(b.x1 - b.x0, 1), (fh - padY * 2) / Math.max(b.y1 - b.y0, 1)), fitView().k, FOCUS_MAX_K);
  return centreAt({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }, (free.x0 + free.x1) / 2, (free.y0 + free.y1) / 2, k);
}
// Where the tree rests: on the section zoomed in on, else the whole tree
const treeView = () => (focused ? focusView() : fitView());
// The camera that puts world point w at screen point (sx, sy) at zoom k
const centreAt = (w, sx, sy, k) => ({ x: w.x - (sx - W / 2) / k, y: w.y + (sy - H / 2) / k, k });
// Moves the camera over a time scaled by how far it goes: a longer way takes
// longer, never under a third of a second
// A target may be a function: it is asked again every frame, so the camera
// can follow a frame that is itself changing size
function flyTo(target, fixedDur, ease = easeInOutCirc) {
  const goal = typeof target === "function" ? target() : target;
  if (reduceMotion) { Object.assign(cam, goal); positionPoints(); return; }
  const from = { ...cam };
  const dist = Math.hypot((goal.x - from.x) * from.k, (goal.y - from.y) * from.k) + Math.abs(Math.log(goal.k / from.k)) * 400;
  const dur = fixedDur ?? clamp(dist * 1.1, 340, 900);
  camAnim = { from, to: target, t0: performance.now(), dur, ease, W0: W, H0: H };
}
