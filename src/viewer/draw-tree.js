// ---------- Drawing ---------------------------------------------------------------------------
let growStart = performance.now();
let treeNeedsPaint = true;
function front(now) { return GROW_MS ? easeOutCubic(clamp((now - growStart) / GROW_MS, 0, 1)) * model.maxArc * 1.04 : Infinity; }
const grownOf = (s, fr) => clamp((fr - s.arc0) / s.len, 0, 1);

function frame(now) {
  // A switch between day and night moves the palette on
  const themeChanged = themeTick(now);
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
    if (t >= 1) camAnim = null;
  }
  if (mode === "tree" && !treeMoving && (cameraMoving || treeLanded)) positionPoints();
  if (mode === "tree") placeGrowing();
  if (mode === "tree" || treeNeedsPaint || cameraMoving || themeChanged || !pointsShown || reshapeFx || (!reduceMotion && selFx)) {
    treeNeedsPaint = false;
    draw(now);
  }
  requestAnimationFrame(frame);
}

function draw(now) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (!model || model.empty) return;
  // While the tree moves into a new shape, each frame draws a model of its
  // own; everything else (points, buttons, input) stays on the real one
  const shown = model;
  if (reshapeFx) model = reshapeFrame(now) ?? shown;
  try { drawTree(now); } finally { model = shown; }
  if (!reshapeFx && front(now) >= model.maxArc && !pointsShown) showPoints();
}
function drawTree(now) {
  const fr = front(now);
  drawGround(toScreen(0, 0).y);
  drawShadow(fr);
  // World transform: y up, units in world space
  ctx.setTransform(cam.k * DPR, 0, 0, -cam.k * DPR, (W / 2 - cam.x * cam.k) * DPR, (H / 2 + cam.y * cam.k) * DPR);
  const px = 1 / cam.k;
  drawRoots(fr, px);
  drawWood(fr, px);
  drawCollars(fr, px);
  drawBehindVeins(now, fr, px);
  drawSections(now, px);
  drawTaking(now, px);
  drawHover(now, px);
  drawCrossLinks(fr, px);
  drawTraffic(fr, px);
  drawSelection(px);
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
  const crown = (b.maxX - b.minX) * 0.4 * cam.k * (0.4 + 0.6 * g);
  soft((b.minX + b.maxX) / 2 - (b.maxX - b.minX) * 0.05, crown, Math.max(5, crown * 0.05), 0.09);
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

// A page whose status changed in a new snapshot eases from its old wood to
// its new: a picture coming in fills the branch from its collar to its tip;
// any other change fades
const STATUS_MS = reduceMotion ? 0 : 900;
const statusFx = new Map();
function noteStatusChanges(old, next) {
  if (!STATUS_MS || !old || old.empty || !next || next.empty) return;
  const now = performance.now();
  for (const [id, n] of next.info) {
    const was = old.info.get(id)?.page.status;
    if (was && was !== n.page.status) statusFx.set(id, { from: was, t0: now });
  }
}
// The page the browser has open for its picture breathes in the accent
// colour until its picture comes in
function drawTaking(now, px) {
  const id = liveTaking?.page, n = id && pointsShown ? model.info.get(id) : null;
  if (!n?.band) return;
  const a = reduceMotion ? 0.6 : 0.4 + 0.35 * Math.sin(now / 260);
  ctx.fillStyle = col("accent", 0.16 * a); ctx.fill(n.band);
  outerEdge(n.band, col("accent", 0.9 * a), 1.6 * px, null, 10);
}
function drawWood(fr, px) {
  const now = performance.now();
  // Light from the upper right: a lit strip along one flank of each stem.
  // The strips are filled together once all the wood is down, so where a
  // stem carries on from another their light runs on as one, with no band
  const lit = new Path2D(), litDry = new Path2D();
  for (const s of model.segments) {
    const f = grownOf(s, fr);
    if (f <= 0) continue;
    const widen = 0.35 + 0.65 * smooth(0, 1, f);
    const p = new Path2D();
    stemPath(p, s, f, widen);
    let fx = !s.limb && s.node ? statusFx.get(s.node.page.id) : null;
    const k = fx ? easeInOutCubic(clamp((now - fx.t0) / STATUS_MS, 0, 1)) : 1, gone = 1 - k;
    if (fx && k >= 1) { statusFx.delete(s.node.page.id); fx = null; }
    if (fx && s.live && fx.from !== "observed") {
      // Its picture came in: the page's wood fills from its collar to its tip
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = woodColour(s.girth, fx.from);
      ctx.fill(p);
      const filled = new Path2D();
      stemPath(filled, s, f * k, widen);
      ctx.globalAlpha = 1;
      ctx.fillStyle = woodFill(s);
      ctx.fill(filled);
    } else {
      ctx.fillStyle = woodFill(s);
      ctx.globalAlpha = s.live ? 1 : 0.85;
      ctx.fill(p);
      // Any other change of look fades from the old to the new
      if (fx) {
        ctx.globalAlpha = gone * (fx.from === "observed" ? 1 : 0.85);
        ctx.fillStyle = woodColour(s.girth, fx.from);
        ctx.fill(p);
      }
    }
    if (s.r0 * cam.k > 2.2) stemPath(s.live ? lit : litDry, s, f, widen, 0.38, 0.42, true);
    // Legible when labels are hidden: a pending page, whether the
    // browser never got there or was stopped at a sign-in, has a dotted heart
    const dots = s.limb ? 0 : s.status !== "observed" ? (fx && fx.from === "observed" ? 1 - gone : 1) : fx && fx.from !== "observed" ? gone : 0;
    if (dots > 0) {
      ctx.save();
      ctx.globalAlpha = dots;
      ctx.setLineDash([0.01, 3.4 * px]); ctx.lineCap = "round";
      ctx.strokeStyle = col("heartDots"); ctx.lineWidth = Math.max(1.3 * px, s.r1 * 0.38);
      ctx.beginPath(); partCurve(ctx, s, f); ctx.stroke();
      ctx.restore();
    }
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = col("litLive"); ctx.fill(lit);
  ctx.fillStyle = col("litDry"); ctx.fill(litDry);
}

// Links between pages that are not parent and child: drawn only for the
// open page, so the whole tree is never laced with faint dashes nobody
// can read
function drawCrossLinks(fr, px) {
  const sel = selectedPage();
  if (fr < model.maxArc || !sel) return;
  ctx.setLineDash([4 * px, 5 * px]); ctx.lineCap = "round";
  ctx.strokeStyle = col("accent", 0.85); ctx.lineWidth = 1.6 * px;
  for (const l of model.crossLinks) {
    if (l.a.page !== sel && l.b.page !== sel) continue;
    const mx = (l.a.pos.x + l.b.pos.x) / 2, my = Math.max(l.a.pos.y, l.b.pos.y) + 40 + Math.abs(l.a.pos.x - l.b.pos.x) * 0.18;
    ctx.beginPath(); ctx.moveTo(l.a.pos.x, l.a.pos.y); ctx.quadraticCurveTo(mx, my, l.b.pos.x, l.b.pos.y); ctx.stroke();
  }
  ctx.setLineDash([]);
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
// lands. The open page has its own
const TRAIL_MS = 420, COMET_TAIL = 120, COMET_SPEED = 340, COMET_REST = 900, RIPPLE_MS = 900;
function drawHoverTrails(now, px) {
  const sel = selectedPage();
  for (const n of lit) {
    if (n.page === sel || !n.hov) continue;
    const chain = chainOf(n.page), tip = chain[chain.length - 1];
    const age = now - (n.trailT0 ?? 0), t = reduceMotion ? 1 : clamp(age / TRAIL_MS, 0, 1);
    const reach = tip.arc1 * easeOutCubic(t);
    const pts = chainPoints(chain, reach, 4 * px);
    if (pts.length < 2) continue;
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
    ctx.globalAlpha = n.hov;
    // Out of the ground and into the face, the strands draw together
    const strandOff = [-1, 1].map((side) => (p) => side * 4.4 * px * smooth(0, 46 * px, p.d) * smooth(0, 22 * px, enter - p.d));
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
      const tail = COMET_TAIL * px, travel = ((reach + tail) / px / COMET_SPEED) * 1000;
      const beat = (age - TRAIL_MS) % (travel + COMET_REST);
      const head = (beat / travel) * (reach + tail);
      if (beat < travel) {
        comet(outside, head, tail, null, col("flowGlow"), 4.5 * px, 0.35);
        comet(outside, head, tail, null, col("flowCore"), 1.4 * px, 0.95);
        comet(inside, head, tail, null, col("flowCore"), 1 * px, 0.45);
        for (const off of strandOff) comet(outside, head - 18 * px, tail * 0.7, off, col("flowStrand"), 0.9 * px, 0.6);
        const past = (head - enter) / px;
        if (past >= 0 && past < 60) flare = (1 - past / 60) ** 2;
      }
      arrived = beat - (reach / (reach + tail)) * travel;
    }
    if (reach > face) drawEntry(outside[outside.length - 1], flare, px);
    drawNode(pts[pts.length - 1], age - TRAIL_MS, arrived, px);
    ctx.restore();
  }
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
