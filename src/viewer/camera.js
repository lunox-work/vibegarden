// ---------- Camera ----------------------------------------------------------------------------
const toScreen = (x, y) => ({ x: (x - cam.x) * cam.k + W / 2, y: (cam.y - y) * cam.k + H / 2 });
const toWorld = (sx, sy) => ({ x: (sx - W / 2) / cam.k + cam.x, y: cam.y - (sy - H / 2) / cam.k });
function fitView() {
  if (!model || model.empty) return { x: 0, y: 0, k: 1 };
  const fw = free.x1 - free.x0, fh = free.y1 - free.y0;
  // A phone hides most labels anyway, so the crown gets the width instead
  const narrow = fw < 520;
  // Room either side for the labels beside the outermost nodes, in screen
  // pixels since labels don't scale with the tree
  const b = tapeBounds(model.bounds), padTop = 34, padSide = narrow ? 10 : 36 + 70, padBottom = 30;
  const k = clamp(Math.min((fw - padSide * 2) / (b.maxX - b.minX + (narrow ? 30 : 0)), (fh - padTop - padBottom) / (b.maxY - b.minY)), 0.25, 2.2);
  // Stand the tree on the ground near the foot of the free area, roots
  // included; on a tall, narrow screen lift it towards the middle so the
  // spare height is not all sky
  const slack = Math.max(0, fh - padTop - padBottom - (b.maxY - b.minY) * k);
  return centreAt({ x: (b.minX + b.maxX) / 2, y: b.minY }, (free.x0 + free.x1) / 2, free.y1 - padBottom - slack * 0.4, k);
}
// Where the tree rests: the whole tree, or in the garden view the whole
// garden (garden.js)
const treeView = () => (gardenView ? gardenFit() : fitView());
// The camera that puts world point w at screen point (sx, sy) at zoom k
const centreAt = (w, sx, sy, k) => ({ x: w.x - (sx - W / 2) / k, y: w.y + (sy - H / 2) / k, k });
// Moves the camera over a time scaled by how far it goes: a longer way takes
// longer, never under a third of a second
// A target may be a function: it is asked again every frame, so the camera
// can follow a frame that is itself changing size
function flyTo(target, fixedDur, ease = easeInOutCubic) {
  const goal = typeof target === "function" ? target() : target;
  if (reduceMotion) { Object.assign(cam, goal); positionPoints(); return; }
  const from = { ...cam };
  const dist = Math.hypot((goal.x - from.x) * from.k, (goal.y - from.y) * from.k) + Math.abs(Math.log(goal.k / from.k)) * 400;
  const dur = fixedDur ?? clamp(dist * 1.1, 340, 900);
  camAnim = { from, to: target, t0: performance.now(), dur, ease, W0: W, H0: H };
}
