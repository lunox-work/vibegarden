// ---------- Drawing ---------------------------------------------------------------------------
let growStart = performance.now();
let treeNeedsPaint = true;
// The time of the frame last drawn: moves start there (moveStart, camera.js)
let frameNow = 0;
function front(now) { return GROW_MS ? easeOutCubic(clamp((now - growStart) / GROW_MS, 0, 1)) * model.maxArc * 1.04 : Infinity; }
const grownOf = (s, fr) => clamp((fr - s.arc0) / s.len, 0, 1);

function frame(now) {
  frameNow = now;
  const festiveMoving = festiveTick(now);
  // What a search finds eases in and out (finds.js)
  searchTick(now);
  // Resize the canvas before drawing if the viewport changed this frame.
  if (stage.clientWidth !== Math.round(W) || stage.clientHeight !== Math.round(H)) resize();
  const treeMoving = now < treeMotionEnd;
  const treeLanded = treeMotionEnd && !treeMoving;
  if (treeLanded) {
    treeMotionEnd = 0;
    app.removeAttribute("data-tree-moving");
    stage.inert = mode === "replay";
  }
  const cameraMoving = !!camAnim;
  if (camAnim) {
    const t = clamp((now - camAnim.t0) / camAnim.dur, 0, 1);
    const e = (camAnim.ease ?? easeInOutCubic)(t);
    const to = typeof camAnim.to === "function" ? camAnim.to() : camAnim.to;
    // Scale the starting view if the viewport changes during the flight.
    const fk = camAnim.from.k * Math.sqrt((W / camAnim.W0) * (H / camAnim.H0));
    cam.x = lerp(camAnim.from.x, to.x, e); cam.y = lerp(camAnim.from.y, to.y, e);
    cam.k = Math.exp(lerp(Math.log(fk), Math.log(to.k), e));
    // A move lands exactly where it was going, with no rounding left over
    if (t >= 1) { camAnim = null; cam.x = to.x; cam.y = to.y; cam.k = to.k; }
  }
  // Labels ride with their nodes while the camera moves, laid out once for
  // where it lands and again when it has, so none flickers or changes side
  // on the way. A pan or zoom moves them once a frame (pointsFollow)
  if (mode === "tree" && !treeMoving) {
    if (camAnim) {
      if (!camAnim.laid) { camAnim.laid = true; labelsAt(camGoal(camAnim)); }
      positionPoints({ decide: false });
    } else if (cameraMoving || treeLanded) positionPoints();
    else if (pointsMoved) positionPoints({ decide: false });
  }
  pointsMoved = false;
  plotTurnTick(now);
  // A stone's move in or out has landed (nursery.js)
  bedTick(now);
  if (mode === "tree" || treeNeedsPaint || cameraMoving || festiveMoving || !pointsShown || reshapeFx || (!reduceMotion && selFx)) {
    treeNeedsPaint = false;
    draw(now);
  }
  requestAnimationFrame(frame);
}

function draw(now) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.clearRect(0, 0, W, H);
  // A stage with no size (a page going away) has nothing to draw on
  if (!model || !canvas.width || !canvas.height) { hideAppTag(); return; }
  drawSnow(now);
  drawPetals(now);
  // With more than one journey the one tree stands on its lawn, the people
  // behind the trunk drawn before it and those in front after (garden.js)
  const inGarden = gardenShown(), showGarden = inGarden && !bedOpenOn(model);
  // The bed and its saplings where a stone's move has them (nursery.js),
  // the lens with it, before the lawn is drawn
  bedPose(model, now);
  if (showGarden) drawGardenBack(now);
  if (model.empty) {
    hideAppTag();
    if (showGarden) drawGardenFront(now);
    return;
  }
  // While the tree moves into a new shape, each frame draws a model of its
  // own; everything else (points, buttons, input) stays on the real one
  const shown = model;
  leafHost = shown;
  const drawn = reshapeFx ? reshapeFrame(now) ?? shown : shown;
  if (drawn !== shown) bedPose(drawn, now);
  // The sway moves on the tree as it is drawn (sway.js), a reshape's frame
  // too, so a move never stills the air at a stroke; labels ride with it
  model = drawn;
  try {
    swayStep(now);
    // The tree under it (season-move.js) moves in the same air
    if (drawn.twin) { model = drawn.twin; swayStep(now); }
  } finally { model = shown; }
  if (drawn !== shown) followPoints(drawn);
  const t0 = performance.now();
  try { drawTreeLayers(now, drawn, inGarden); } finally { model = shown; }
  // A reshape's frames are dearer than the tree at rest: they don't count
  if (drawn === shown) swayCostNote(performance.now() - t0);
  if (showGarden) drawGardenFront(now);
  positionAppTag(drawn, now);
  renderStones();
  welcomeTick(now);
  showTurfNote();
  // Labels come in once the view has landed
  if (!reshapeFx && !bedFx && !plotTurn && front(now) >= model.maxArc && !pointsShown) showPoints();
}
// On the garden's lawn the ground is seen from above, so no roots
// show under it. Drawn in layers (drawTreeLayers, nursery.js), a pass may
// leave out the ground and the bed under it, its wood and leaves, or what
// is drawn over it all (marks)
function drawTree(now, { quiet = false, ground = true, roots = true, shadow = true, bed = true, omitPlot = null, wood = true, marks = true, growth = null } = {}) {
  const fr = front(now);
  findStep(now);
  ctx.globalAlpha = 1;
  // With a page open the tree is in its button in the bar, alone: its wood,
  // leaves and lines, with no ground, shadow, roots or bed (nursery.js
  // leaves out what lies on the ground or stands by the trunk)
  const alone = mode !== "tree";
  if (ground && !alone) drawGround(toScreen(0, 0).y);
  if (shadow && !alone) drawShadow(fr);
  // World transform: y up, units in world space
  ctx.setTransform(cam.k * DPR, 0, 0, -cam.k * DPR, (W / 2 - cam.x * cam.k) * DPR, (H / 2 + cam.y * cam.k) * DPR);
  const px = 1 / cam.k;
  if (roots && !alone) drawRoots(fr, px);
  ctx.globalAlpha = 1;
  if (bed && !alone) { drawBed(model, now, px, { omit: omitPlot }); drawTurf(now, px); }
  // The veins grow in last, behind the wood and the leaves (routes.js)
  const vf = Math.min(fr, veinFront(now));
  if (wood) {
    if (!alone) drawGroundUnder(now, fr, px, growth);
    drawLeavesBehind(now, fr, growth);
    drawWood(fr, px, growth);
    if (!alone) drawGroundOver(fr, px);
    drawCollars(fr, px, growth);
    drawLeaves(fr, growth);
    drawFestive(now, growth);
    if (!quiet) drawRoutes(vf, px, growth?.veil ?? 1);
    if (!growth) drawBehindVeins(now, fr, px);
  }
  if (!marks) return;
  if (!quiet) {
    drawSections(now, px);
    drawHover(now, px);
    drawTraffic(fr, px);
    drawSelection(px);
    drawRouteHover(now, px);
    drawSap(now, px);
    drawStops(vf, px);
  }
}

function drawGround(gy) {
  if (gy > H + 40) return;
  const cx = toScreen(0, 0).x, span = Math.max(180, (model.bounds.maxX - model.bounds.minX) * cam.k * 0.42);
  // A horizon line that fades out at both ends rather than running across
  // the stage
  const line = ctx.createLinearGradient(cx - span * 1.3, 0, cx + span * 1.3, 0);
  line.addColorStop(0, col("groundLine", 0)); line.addColorStop(0.5, col("groundLine", 0.38)); line.addColorStop(1, col("groundLine", 0));
  ctx.strokeStyle = line; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cx - span * 1.3, gy); ctx.lineTo(cx + span * 1.3, gy); ctx.stroke();
}

// Shadows on the ground: a faint, wide one under the crown, a little to the
// left with the sun high and to the right, and a darker one close round the
// trunk's foot. Both fade out with an eased falloff, so neither shows an edge
function drawShadow(fr) {
  const g = clamp(fr / model.maxArc, 0, 1);
  if (!g) return;
  const b = model.bounds;
  const soft = (wx, rx, ry, a) => {
    const c = toScreen(wx, 0);
    ctx.save();
    ctx.translate(c.x, c.y + ry * 0.25); ctx.scale(1, ry / rx);
    const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    for (const [t, k] of [[0, 1], [0.2, 0.82], [0.4, 0.55], [0.6, 0.28], [0.8, 0.08], [1, 0]]) pool.addColorStop(t, col("groundShadow", a * k));
    ctx.fillStyle = pool; ctx.beginPath(); ctx.arc(0, 0, rx, 0, TAU); ctx.fill();
    ctx.restore();
  };
  // In the garden the ground is seen from above (garden.js): a shadow on it
  // is round, not a sliver
  const flat = gardenShown() ? ISO * 0.8 : 0.05;
  const crown = (b.maxX - b.minX) * 0.4 * cam.k * (0.4 + 0.6 * g);
  soft((b.minX + b.maxX) / 2 - (b.maxX - b.minX) * 0.05, crown, Math.max(5, crown * flat), 0.09);
  const foot = model.rMax * 1.86 * 2.6 * cam.k;
  soft(-model.rMax * 0.4, foot, Math.max(3, foot * 0.14), 0.2);
}

// The roots, under the ground: one tapered shape for all of them, filled
// once, so where roots cross they do not darken, and fading out with depth
function drawRoots(fr, px) {
  const g = clamp(fr / (model.root.len * 0.8), 0, 1);
  if (!g) return;
  const path = new Path2D();
  for (const r of model.roots) {
    const f = clamp((g - r.start) / (1 - r.start), 0, 1);
    if (!f) continue;
    const last = r.pts.length - 1, end = f * last, n = Math.ceil(end);
    // The centre line up to its grown length, with the last point eased in
    const pts = r.pts.slice(0, n + 1).map((p, i) => {
      if (i < n || i === end) return p;
      const q = r.pts[i - 1], u = end - (i - 1);
      return [lerp(q[0], p[0], u), lerp(q[1], p[1], u)];
    });
    const left = [], right = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
      // Grown roots thicken as they lengthen; the tip always tapers to a point
      const w = Math.max(r.rs[i] * (0.5 + 0.5 * f) * (i === pts.length - 1 ? 0.2 : 1), px * 0.4);
      left.push([pts[i][0] + nx * w, pts[i][1] + ny * w]);
      right.push([pts[i][0] - nx * w, pts[i][1] - ny * w]);
    }
    path.moveTo(left[0][0], left[0][1]);
    for (const [x, y] of left) path.lineTo(x, y);
    for (let i = right.length - 1; i >= 0; i--) path.lineTo(right[i][0], right[i][1]);
    path.closePath();
  }
  const fade = ctx.createLinearGradient(0, 0, 0, -ROOT_DEPTH);
  fade.addColorStop(0, col("root0")); fade.addColorStop(0.35, col("root1")); fade.addColorStop(1, col("root2"));
  ctx.fillStyle = fade;
  ctx.fill(path);
}

function drawWood(fr, px, growth) {
  // Light from the upper right: a lit strip along one flank of each stem.
  // The strips are filled together once all the wood is down, so where a
  // stem carries on from another their light runs on as one, with no band
  const lit = new Path2D();
  for (const s of model.segments) {
    if (s.hidden) continue;
    const n = swayPage(s), stage = growth?.get(n);
    const f = grownOf(s, stage?.front ?? fr), a = stage?.bark ?? 1;
    if (f <= 0 || !a) continue;
    const widen = 0.35 + 0.65 * smooth(0, 1, f);
    const p = new Path2D();
    stemPath(p, s, f, widen);
    ctx.globalAlpha = a;
    ctx.fillStyle = woodFill(s);
    swayed(n, () => ctx.fill(p));
    if ((a === 1 || growth?.veil) && s.r0 * cam.k > 2.2 && !s.absent) {
      if (!n?.sway) stemPath(lit, s, f, widen, 0.38, 0.42, true);
      else { const q = new Path2D(); stemPath(q, s, f, widen, 0.38, 0.42, true); swayAdd(lit, q, n); }
    }
  }
  ctx.globalAlpha = growth?.veil ?? 1;
  ctx.fillStyle = col("litLive"); ctx.fill(lit);
  ctx.globalAlpha = 1;
}

function strokeSelection(g, now, width) {
  const sel = selectedPage();
  if (!sel) return;
  const chain = chainOf(sel), tip = chain[chain.length - 1];
  let reach = Infinity, fade = 0;
  if (selFx && !reduceMotion) {
    const t = clamp((now - selFx.t0) / selFx.dur, 0, 1);
    reach = lerp(selFx.from, tip.arc1, easeOutCubic(t));
    fade = 1 - t;
    if (t >= 1) selFx = null;
  }
  g.lineCap = "round";
  if (fade > 0) {
    const old = new Path2D();
    for (const n of selFx.old) for (const w of [...n.limbs, n.segment]) partCurve(old, w, 1);
    strokeTrail(g, old, width, fade);
  }
  strokeChain(g, chain, reach, width);
}
// The way from the ground to a page, drawn as far as `reach` along the arc
function strokeChain(g, chain, reach, width, a = 1) {
  const path = new Path2D();
  for (const n of chain) for (const w of [...n.limbs, n.segment]) { const f = clamp((reach - w.arc0) / w.len, 0, 1); if (f > 0) partCurve(path, w, f); }
  strokeTrail(g, path, width, a);
}
// A light edge under the line, then the line
function strokeTrail(g, path, width, a = 1) {
  g.lineCap = "round"; g.lineJoin = "round";
  g.strokeStyle = col("trailEdge", a); g.lineWidth = width * 2.2; g.stroke(path);
  g.strokeStyle = col("trail", 0.92 * a); g.lineWidth = width; g.stroke(path);
}
// A hovered page shows its way from the ground too: it grows up the wood
// as the hover arrives and fades with it. It goes in through the centre of
// the section's cut face, and on inside the wood, faint, to a node at the
// top. Now and then a comet of light with a soft tail glides up it, catching
// two hairline strands that fan out from the ground and meet again in the
// face; the centre flares as it passes, and the node ripples once as it
// lands. A page search finds shows its way the same, from when it was
// found, and fades with the rest while another page is hovered. The open
// page has its own
const TRAIL_MS = 420, COMET_TAIL = 120, COMET_SPEED = 340, COMET_REST = 900, RIPPLE_MS = 900;
function drawHoverTrails(now, px) {
  const sel = selectedPage(), ways = foundWays(), clock = findClock(ways, px);
  for (const n of new Set([...ways, ...lit])) {
    const s = findOf(n.page), hov = n.hov ?? 0;
    // A hovered page grows its own way; one the search found keeps the
    // search's, on the search's beat
    const found = s && s.a > hov;
    const a = Math.max(hov, s ? s.a * (1 - 0.7 * muteOf(n)) : 0);
    if (n.page === sel || !a) continue;
    if (found) drawWay(n, a, s.t0, now, px, clock);
    else drawWay(n, a, n.trailT0, now, px);
  }
}
// One page's way up from the ground, at strength a, growing in from t0.
// Its comets keep its own beat, or the clock's ({ t0, period }) when ways
// share one (finds.js)
function drawWay(n, a, t0, now, px, clock = null) {
  const chain = chainOf(n.page), tip = chain[chain.length - 1], base = chainStart(chain);
  const age = now - (t0 ?? 0), t = reduceMotion ? 1 : clamp(age / TRAIL_MS, 0, 1);
  const reach = base + (tip.arc1 - base) * easeOutCubic(t);
  const pts = chainPoints(chain, reach, 4 * px);
  if (pts.length < 2) return;
  // Where the way goes into the face: its centre, on the stem's centre line
  const face = n.collar ? n.segment.arc0 + n.collar.t * n.segment.len : Infinity;
  const enter = Math.min(face, reach);
  let outside = pts, inside = [];
  if (reach > face) {
    // Split at the face's own centre, not the nearest sample past it
    const c = n.collar, mid = { x: c.p.x, y: c.p.y, nx: -c.d.y, ny: c.d.x, d: face };
    outside = [...pts.filter((p) => p.d < face), mid];
    inside = [mid, ...pts.filter((p) => p.d > face)];
  }
  ctx.save();
  ctx.globalAlpha = a;
  // Out of the ground and into the face, the strands draw together
  const strandOff = [-1, 1].map((side) => (p) => side * 4.4 * px * smooth(0, 46 * px, p.d - base) * smooth(0, 22 * px, enter - p.d));
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.strokeStyle = col("trail", 0.2); ctx.lineWidth = 0.7 * px;
  for (const off of strandOff) ctx.stroke(polyline(outside, off));
  strokeChain(ctx, chain, enter, 2 * px);
  // A page with code behind it keeps its inside for the vein (behind.js)
  if (veinOn(n)) inside = [];
  if (inside.length > 1) {
    ctx.strokeStyle = col("trail", 0.4); ctx.lineWidth = 1.2 * px;
    ctx.stroke(polyline(inside));
  }
  // One comet per beat, from the ground into the node, at a steady speed
  let arrived = -1, flare = 0;
  if (!reduceMotion && t >= 1) {
    const run = reach - base, tail = COMET_TAIL * px, travel = ((run + tail) / px / COMET_SPEED) * 1000;
    const c0 = clock ? clock.t0 : t0 + TRAIL_MS, period = clock ? clock.period : travel + COMET_REST;
    const beat = (((now - c0) % period) + period) % period;
    // On a shared beat, a way still growing when the beat began waits for
    // the next: no comet appears halfway up
    const ready = now - beat >= (t0 ?? 0) + TRAIL_MS - 1;
    const head = base + (beat / travel) * (run + tail);
    if (ready && beat < travel) {
      comet(outside, head, tail, null, col("flowGlow"), 4.5 * px, 0.35);
      comet(outside, head, tail, null, col("flowCore"), 1.4 * px, 0.95);
      comet(inside, head, tail, null, col("flowCore"), 1 * px, 0.45);
      for (const off of strandOff) comet(outside, head - 18 * px, tail * 0.7, off, col("flowStrand"), 0.9 * px, 0.6);
      const past = (head - enter) / px;
      if (past >= 0 && past < 60) flare = (1 - past / 60) ** 2;
    }
    if (ready) arrived = beat - (run / (run + tail)) * travel;
  }
  if (reach > face) drawEntry(outside[outside.length - 1], flare, px);
  drawNode(pts[pts.length - 1], age - TRAIL_MS, arrived, px);
  ctx.restore();
}
// The centre of the cut face, where the way goes in: a point of light that
// flares as a comet passes into the wood
function drawEntry(p, flare, px) {
  const g = ctx, base = g.globalAlpha, R = (5 + 3 * flare) * px;
  const halo = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, R);
  halo.addColorStop(0, col("flowGlow", 0.9)); halo.addColorStop(1, col("flowGlow", 0));
  g.globalAlpha = base * (0.45 + 0.55 * flare);
  g.fillStyle = halo; g.beginPath(); g.arc(p.x, p.y, R, 0, Math.PI * 2); g.fill();
  g.globalAlpha = base;
  g.fillStyle = col("flowCore", 0.7 + 0.3 * flare); g.beginPath(); g.arc(p.x, p.y, (1.1 + 0.5 * flare) * px, 0, Math.PI * 2); g.fill();
}
// Points along a path up to `reach`, each with its distance and normal
function chainPoints(chain, reach, step) {
  const out = [];
  for (const n of chain) for (const w of [...n.limbs, n.segment]) {
    const fMax = clamp((reach - w.arc0) / w.len, 0, 1);
    if (fMax <= 0) continue;
    const k = Math.max(1, Math.ceil((fMax * w.len) / step));
    for (let i = out.length ? 1 : 0; i <= k; i++) {
      const f = (fMax * i) / k, p = bez(w, f), d = bezTan(w, f);
      out.push({ x: p.x, y: p.y, nx: -d.y, ny: d.x, d: w.arc0 + f * w.len });
    }
  }
  return out;
}
function polyline(pts, off = () => 0) {
  const path = new Path2D();
  pts.forEach((p, i) => { const o = off(p); path[i ? "lineTo" : "moveTo"](p.x + p.nx * o, p.y + p.ny * o); });
  return path;
}
// Light along the path behind `head`, brightest at the head and fading over
// `tail`, on the line or on a strand `off` it
function comet(pts, head, tail, off, style, width, a) {
  off ??= () => 0;
  ctx.strokeStyle = style; ctx.lineWidth = width; ctx.lineCap = "butt";
  const base = ctx.globalAlpha;
  for (let i = 1; i < pts.length; i++) {
    const behind = head - pts[i].d;
    if (behind < 0 || behind > tail) continue;
    const p = pts[i - 1], q = pts[i], op = off(p), oq = off(q);
    ctx.globalAlpha = base * a * (1 - behind / tail) ** 2;
    ctx.beginPath(); ctx.moveTo(p.x + p.nx * op, p.y + p.ny * op); ctx.lineTo(q.x + q.nx * oq, q.y + q.ny * oq); ctx.stroke();
  }
  ctx.globalAlpha = base;
}
// The node rides the growing line and settles as it arrives. `arrived` is
// the time since the last comet reached it, for one quiet ripple
const NODE_POP_MS = 320;
function drawNode(p, since, arrived, px) {
  const g = ctx;
  const pop = reduceMotion || since >= NODE_POP_MS ? 1 : since < 0 ? 0 : 1 - (1 - since / NODE_POP_MS) ** 3;
  const r = (2.4 + 1.4 * pop) * px;
  const fresh = arrived >= 0 && arrived < RIPPLE_MS ? arrived / RIPPLE_MS : -1;
  if (fresh >= 0) {
    g.strokeStyle = col("trail", 0.4 * (1 - fresh) ** 2); g.lineWidth = px;
    g.beginPath(); g.arc(p.x, p.y, r + easeOutCubic(fresh) * 10 * px, 0, Math.PI * 2); g.stroke();
  }
  // A faint ring round the dot, and the dot brightening as light lands
  g.strokeStyle = col("trail", 0.35); g.lineWidth = 0.8 * px;
  g.beginPath(); g.arc(p.x, p.y, r + 2.6 * px, 0, Math.PI * 2); g.stroke();
  g.fillStyle = col("trailEdge"); g.beginPath(); g.arc(p.x, p.y, r + 1.1 * px, 0, Math.PI * 2); g.fill();
  g.fillStyle = col("trail"); g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); g.fill();
  const glow = fresh >= 0 ? (1 - fresh) ** 2 : 0;
  g.fillStyle = col("flowCore", 0.55 + 0.45 * glow); g.beginPath(); g.arc(p.x, p.y, r * (0.34 + 0.2 * glow), 0, Math.PI * 2); g.fill();
}
// The selected path mutes with the rest while another page is hovered
function drawSelection(px) {
  const sel = selectedPage(), now = performance.now();
  drawHoverTrails(now, px);
  ctx.save();
  if (sel) ctx.globalAlpha = 1 - 0.6 * muteOf(model.info.get(sel.id));
  strokeSelection(ctx, now, 2.4 * px);
  ctx.restore();
}
