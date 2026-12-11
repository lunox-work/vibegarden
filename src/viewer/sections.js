// ---------- Sections: a page is its stretch of wood --------------------------------------------
// A page owns its own stem and the limbs its crown divides by on the way to
// its children's stems, so every piece of wood belongs to exactly one page.
// That stretch is what is hovered, clicked and selected; there is no dot.
// The page under the pointer, the page with keyboard focus, and a short
// brightening of a page just chosen
let hotSec = null, focusSec = null, secFlash = null;
// While a page is hovered the rest of the tree mutes. muteA eases between 0
// and 1; each page in lit has its own n.hov easing the same way, so moving
// from one stretch to the next crossfades instead of switching
let muteA = 0, muteT = 0;
const lit = new Set();
// Labels and cluster badges of other pages mute with the wood, by a rule
// written for the hovered page
const muteStyle = document.head.appendChild(document.createElement("style"));
// Within this many screen pixels of its bark a stretch is still hit, so a
// thin branch is as easy to find as a thick one
const SEC_BAND = 32;
// The stretch already lit stays lit until another is this many screen
// pixels nearer, so a pointer moving along a boundary does not flicker
const SEC_KEEP = 5;
// How far a section's end seam, and the cut face at its base, bow towards
// the tip, as a share of its girth: a ring round a round stem seen a little
// from below, as the collars are
const CUT = 0.3;

function buildSections() {
  if (!model || model.empty) return;
  const all = new Path2D();
  for (const n of model.branches) {
    n.wood = [n.segment, ...new Set(n.kids.flatMap((k) => k.limbs))];
    for (const w of n.wood) {
      w.owner = n;
      // The centre line as a polyline with its girth, for hit testing
      w.samples = Array.from({ length: 25 }, (_, i) => { const t = i / 24, p = bez(w, t); return { x: p.x, y: p.y, r: radAt(w, t) }; });
    }
    const path = new Path2D();
    for (const w of n.wood) stemPath(path, w, 1, 1);
    n.secPath = path;
    all.addPath(path);
    n.mid = bez(n.segment, 0.5);
    n.midR = radAt(n.segment, 0.5);
    n.collar = null;
    n.hov = 0;
    if (n.parent) {
      // The collar sits where the page's own stem comes out of the wood it
      // leaves: its parent's tip, or the last limb on its way
      const from = n.limbs.at(-1) ?? model.info.get(n.parent.id).segment;
      const t = clamp((radAt(from, 1) * 0.95) / Math.max(n.len, 1), 0.03, 0.4);
      n.collar = { t, p: bez(n.segment, t), d: bezTan(n.segment, t), r: radAt(n.segment, t), from };
    }
  }
  model.allWood = all;
  // What a section looks like, as against what is hit: it runs from collar
  // to collar. Its own stem from its collar, its limbs, and its children's
  // stems up to their collars, still in its own wood's colour
  for (const n of model.branches) {
    const pieces = [{ s: n.segment, t0: n.collar?.t ?? 0, t1: 1, base: !!n.collar }];
    for (const w of n.wood.slice(1)) pieces.push({ s: w, t0: 0, t1: 1 });
    for (const k of n.kids) if (k.collar) pieces.push({ s: k.segment, t0: 0, t1: k.collar.t, plain: k.collar.from, cut: true });
    const shape = (base, shift = 0, scale = 1) => {
      const p = new Path2D();
      // Limbs and children's stems start round, so a fork has no step
      for (const q of pieces) tube(p, q.s, q.t0, q.t1, q.base ? base : q === pieces[0] ? "flat" : "round", q.cut ? "out" : "round", shift, scale);
      return p;
    };
    for (const q of pieces) { q.path = new Path2D(); tube(q.path, q.s, q.t0, q.t1, q.base ? "out" : q === pieces[0] ? "flat" : "round", q.cut ? "out" : "round"); }
    // What is hit is what is drawn: each piece's centre line with its girth,
    // ending flat at a seam, where the next page's wood begins
    for (const q of pieces) q.hit = Array.from({ length: 25 }, (_, i) => { const t = lerp(q.t0, q.t1, i / 24), p = bez(q.s, t); return { x: p.x, y: p.y, r: radAt(q.s, t) }; });
    n.pieces = pieces;
    // At rest both ends follow the collars, bowed towards the tip. Hovered,
    // its base shows its cut face, so the shape takes in the whole oval there
    n.band = shape("in");
    n.lift = shape("out");
    // Round: shaded across like a cylinder, dark down its far flank and lit
    // down its near one, each blurred to the stem's girth, with a narrower
    // sheen where the light catches. [shape, colour, blur as a share of girth]
    // Pale dry wood takes it lighter, or it goes muddy
    const live = n.segment.live;
    n.shade = [
      [shape("round", -0.75, 0.5), live ? "shadeDark" : "shadeDarkDry", 0.5],
      [shape("round", 0.4, 0.38), live ? "shadeLit" : "shadeLitDry", 0.45],
      [shape("round", 0.44, 0.1), live ? "sheen" : "sheenDry", 0.14],
    ];
    // Its bark and the cambium under it (palette names, see theme.js)
    n.layers = live ? ["cambium", "barkLayer"] : ["cambiumDry", "barkDry"];
    // The seams where the section meets the wood either side of it
    n.ends = [...(n.collar ? [n.collar] : []), ...n.kids.filter((k) => k.collar).map((k) => k.collar)];
    // The glint runs from the base out to the farthest wood; the rim light
    // falls across the section's box
    const base = n.collar?.p ?? n.segment.from, S = n.wood.flatMap((w) => w.samples);
    const far = S.reduce((a, q) => (Math.hypot(q.x - base.x, q.y - base.y) > Math.hypot(a.x - base.x, a.y - base.y) ? q : a), base);
    n.glint = { a: base, b: far };
    n.box = S.reduce((b, q) => ({ x0: Math.min(b.x0, q.x - q.r), y0: Math.min(b.y0, q.y - q.r), x1: Math.max(b.x1, q.x + q.r), y1: Math.max(b.y1, q.y + q.r) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
  }
}

// One piece of a stem from t0 to t1 as a closed outline, its sides offset by
// shift and narrowed by scale as stemPath's are. Each end is flat, round, or
// a cut: half the cut ellipse, bulging out of the piece ("out") or into it
// ("in"). Every piece winds the same way, so pieces filled together union
function tube(path, s, t0, t1, start, end, shift = 0, scale = 1) {
  const N = Math.max(6, Math.ceil(48 * (t1 - t0))), L = [], R = [];
  const at = (t) => { const p = bez(s, t), d = bezTan(s, t), rb = radAt(s, t); return { p, d, nx: -d.y, ny: d.x, r: rb * scale, o: rb * shift, rb }; };
  for (let i = 0; i <= N; i++) {
    const { p, nx, ny, r, o } = at(lerp(t0, t1, i / N));
    L.push([p.x + nx * (o + r), p.y + ny * (o + r)]);
    R.push([p.x + nx * (o - r), p.y + ny * (o - r)]);
  }
  // From one side round to the other: away from the piece's body (dir 1
  // at its tip, -1 at its base) for round and out, into it for in
  const cap = (t, kind, dir, sideSign) => {
    if (kind === "flat") return [];
    const { p, d, nx, ny, r, o, rb } = at(t), ry = (kind === "round" ? r : rb * CUT) * (kind === "in" ? -dir : dir);
    const cx = p.x + nx * o, cy = p.y + ny * o, out = [];
    for (let i = 1; i < 16; i++) {
      const a = (i / 16) * Math.PI, c = Math.cos(a) * sideSign, sn = Math.sin(a);
      out.push([cx + nx * r * c + d.x * ry * sn, cy + ny * r * c + d.y * ry * sn]);
    }
    return out;
  };
  path.moveTo(L[0][0], L[0][1]);
  for (const [x, y] of [...L, ...cap(t1, end, 1, 1), ...R.reverse(), ...cap(t0, start, -1, -1)]) path.lineTo(x, y);
  path.closePath();
}

// Pages can be picked from the wood whenever the tree is on show: the full
// view, or the card, which is always a map of the whole tree
const sectionsLive = () => pointsShown && model && !model.empty;

// The page whose stretch is under a screen point. What is hit is what is
// drawn, collar to collar: a seam is a flat end, so just past a page's
// collar ring the wood is the next page's. Inside wood, the page whose
// centre line is nearest wins (a limb's base inside its parent's tip).
// Off the wood, the page whose bark is nearest wins, up to SEC_BAND pixels
// away, so a thick trunk does not crowd out the thin branch beside it.
// Given the page lit now, it keeps it anywhere inside its wood, since it is
// drawn on top while lit. Elsewhere it keeps it while the pointer is in the
// same kind of place and no more than SEC_KEEP pixels nearer the other;
// crossing a drawn edge or seam switches at once
function sectionAt(sx, sy, prefer = null) {
  if (!sectionsLive()) return null;
  const P = toWorld(sx, sy), k = cam.k;
  // Per page, [0, distance to its centre line] inside its wood, or
  // [1, gap to its wood] outside it, in screen pixels: lower wins
  const score = new Map();
  const put = (n, sc) => { const was = score.get(n); if (!was || sc[0] < was[0] || (sc[0] === was[0] && sc[1] < was[1])) score.set(n, sc); };
  for (const n of model.branches) for (const q of n.pieces) {
    const S = q.hit, last = S.length - 1;
    // Past a seam: the gap to the flat end of the piece
    const past = (a, b) => {
      const vx = b.x - a.x, vy = b.y - a.y, l = Math.hypot(vx, vy) || 1;
      const along = -((P.x - a.x) * vx + (P.y - a.y) * vy) / l;
      if (along < 0) return false;
      const lat = Math.abs((P.x - a.x) * vy - (P.y - a.y) * vx) / l;
      put(n, [1, Math.hypot(along, Math.max(0, lat - a.r)) * k]);
      return true;
    };
    if (q.base && past(S[0], S[1])) continue;
    if (q.cut && past(S[last], S[last - 1])) continue;
    for (let i = 1; i <= last; i++) {
      const a = S[i - 1], b = S[i], vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy || 1;
      const u = clamp(((P.x - a.x) * vx + (P.y - a.y) * vy) / l2, 0, 1);
      const d = Math.hypot(P.x - (a.x + vx * u), P.y - (a.y + vy * u)), r = lerp(a.r, b.r, u);
      put(n, d <= r ? [0, d * k] : [1, (d - r) * k]);
    }
  }
  let best = null, bs = null;
  for (const [n, sc] of score) if (!bs || sc[0] < bs[0] || (sc[0] === bs[0] && sc[1] < bs[1])) { best = n; bs = sc; }
  if (!best || (bs[0] === 1 && bs[1] > SEC_BAND)) return null;
  const ps = prefer && prefer !== best ? score.get(prefer) : null;
  // The lit page is drawn above the rest of the tree, so where its wood
  // overlaps another page's, it is the one under the pointer
  if (ps && ps[0] === 0) return prefer;
  if (ps && ps[0] === bs[0] && ps[1] <= bs[1] + SEC_KEEP) return prefer;
  return best;
}

function setHotSection(n) {
  if (n === hotSec) return;
  hotSec?.el.classList.remove("hot");
  hotSec = n;
  n?.el.classList.add("hot");
  // The glint starts again on a fresh hover, so it runs as the pointer arrives
  if (n && n.hov < 0.3) n.hovT0 = performance.now();
  // So does its trail, up from the ground
  if (n && n.hov < 0.3) n.trailT0 = performance.now();
  stage.classList.toggle("on-section", !!n);
  if (n) stage.dataset.section = n.page.id; else delete stage.dataset.section;
  muteFor(n ?? restSection());
  updatePeek();
}
// A section zoomed in on stays lit as if hovered while nothing else is,
// so the rest of the tree stays under its veil
const restSection = () => (mode === "tree" && focused && model && !model.empty ? model.info.get(focused) ?? null : null);
function muteFor(n) {
  const id = n && CSS.escape(n.page.id);
  muteStyle.textContent = n ? `#points .pt:not(.quiet):not([data-id="${id}"]) .tag,#points .leaf.cluster:not([data-page="${id}"]){opacity:.38}` : "";
}
// How much a leaf or a piece of wood of page n is muted right now
const muteOf = (n) => muteA * (1 - (n?.hov ?? 0));

// Collars: where a page's own stem leaves the wood it grows from, a thin
// ring round the stem, so the pages can be counted without hovering. (A
// swell was tried: where a child's colour differs from its parent's it
// read as a knot)
function drawCollars(fr, px) {
  for (const n of model.branches) {
    const c = n.collar, s = n.segment;
    if (!c || c.r * cam.k < 1.4 || grownOf(s, fr) < c.t) continue;
    const a = Math.atan2(c.d.y, c.d.x), r = c.r;
    ctx.save();
    ctx.translate(c.p.x, c.p.y); ctx.rotate(a);
    // The seam bows towards the tip, a ring seen round a round stem: a
    // shadow line with a lit one just below it
    const ring = (dx, style) => {
      ctx.strokeStyle = style; ctx.lineWidth = Math.max(px, r * 0.06);
      ctx.beginPath(); ctx.moveTo(dx, -r * 0.98); ctx.quadraticCurveTo(dx + r * 0.32, 0, dx, r * 0.98); ctx.stroke();
    };
    ctx.lineCap = "round";
    ring(px * 0.6, col("collarShadow"));
    ring(-px * 0.6, col(s.live ? "collarLit" : "collarLitDry"));
    ctx.restore();
  }
}

// An edge round the outside of a section only: stroked on a scratch canvas,
// the section's own fill cut out of it, then laid over the tree. Stroking the
// path directly would also line every fork inside it
const edgeCanvas = document.createElement("canvas"), edgeCtx = edgeCanvas.getContext("2d");
function outerEdge(path, style, width, dash = null, glow = 0) {
  const g = prepEdge();
  g.strokeStyle = style; g.lineWidth = width * 2; g.lineJoin = "round"; g.lineCap = "round";
  g.setLineDash(dash ?? []);
  // A glow is a blurred shadow of the stroke; the blur is in device pixels
  g.shadowColor = glow ? style : "transparent"; g.shadowBlur = glow * DPR;
  g.stroke(path);
  g.shadowBlur = 0;
  g.globalCompositeOperation = "destination-out"; g.fillStyle = "#000";
  g.fill(path);
  layEdge();
}

// What sits on the wood for the pages: search dims and marks, then the
// selected and focused sections. Their edges run collar to collar
function drawSections(now, px) {
  if (!pointsShown) return;
  const sel = selectedPage();
  if (query) {
    const dim = new Path2D();
    for (const n of model.branches) if (!n.match) dim.addPath(n.secPath);
    ctx.fillStyle = col("veil"); ctx.fill(dim);
    for (const n of model.branches) if (n.match) outerEdge(n.band, col("accent", 0.9), 1.5 * px);
  }
  const selN = sel ? model.info.get(sel.id) : null;
  if (selN) {
    ctx.fillStyle = col("accent", 0.22); ctx.fill(selN.band);
    outerEdge(selN.band, col("accent", 0.95), 2 * px, null, 9);
  }
  if (focusSec) outerEdge(focusSec.band, col("accent"), 2 * px, [5 * px, 4 * px]);
  if (secFlash) {
    const t = (now - secFlash.t0) / 620;
    if (t >= 1) secFlash = null;
    else { ctx.fillStyle = col("accentGlow", 0.55 * (1 - easeOutCubic(t))); ctx.fill(secFlash.n.band); }
  }
}

// Eases v towards target, faster in than out, so a pointer crossing the
// gap between two stretches does not flash the whole tree
function easeTo(v, target, dt, tin, tout) {
  if (reduceMotion) return target;
  v += (target - v) * (1 - Math.exp(-dt / (target > v ? tin : tout)));
  return Math.abs(v - target) < 0.004 ? target : v;
}

// While a page is hovered everything else mutes: the other pages' wood goes
// under a veil of paper (one fill, so where stems overlap it does not
// darken), and the hovered section is drawn again above it, round, with a
// shine round its sides
function drawHover(now, px) {
  const hot = sectionsLive() ? hotSec ?? restSection() : null;
  const dt = Math.min(now - (muteT || now), 100); muteT = now;
  if (hot) lit.add(hot);
  for (const n of lit) {
    n.hov = easeTo(n.hov, n === hot ? 1 : 0, dt, 110, 200);
    if (!n.hov && n !== hot) lit.delete(n);
  }
  muteA = easeTo(muteA, hot ? 1 : 0, dt, 110, 260);
  if (muteA) {
    const g = prepEdge();
    g.fillStyle = col("veilHover"); g.fill(model.allWood);
    g.globalCompositeOperation = "destination-out"; g.fillStyle = "#000";
    for (const n of lit) { g.globalAlpha = n.hov; g.fill(n.lift); }
    layEdge(muteA);
  }
  // The lit page always on top, fading in over the ones fading out; ordered
  // by n.hov alone, an overlap would swap layers halfway through the fade
  for (const n of [...lit].sort((a, b) => (a === hot) - (b === hot) || a.hov - b.hov)) {
    drawLift(n, now, px);
    shine(n, now, px);
  }
}

// Where the glint is along a section, 0 at its base and 1 at its far end,
// or null between runs. It sweeps out, eased, then rests
const GLINT_MS = 3200, SWEEP_MS = 1100;
function glintAt(n, now) {
  if (reduceMotion) return null;
  const e = (now - (n.hovT0 ?? now)) % GLINT_MS;
  if (e > SWEEP_MS) return null;
  const t = e / SWEEP_MS, k = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
  return lerp(-0.3, 1.3, k);
}
// A band of light across the line from a to b, centred at c
function band(g, n, c, w, peak) {
  const { a, b } = n.glint, grad = g.createLinearGradient(a.x, a.y, b.x, b.y);
  const stop = (o, al) => grad.addColorStop(clamp(o, 0, 1), `rgba(255,253,244,${al})`);
  stop(c - w, 0); stop(c - w * 0.4, peak * 0.6); stop(c, peak); stop(c + w * 0.4, peak * 0.6); stop(c + w, 0);
  return grad;
}
// Fills a path blurred: drawn far off the canvas, with only its shadow
// brought back. A canvas filter would do it, but not in every browser
function softFill(g, path, colour, blur) {
  const T = g.getTransform();
  g.save();
  g.setTransform(T.a, T.b, T.c, T.d, T.e + 4e4, T.f);
  g.shadowColor = colour; g.shadowBlur = blur; g.shadowOffsetX = -4e4;
  g.fillStyle = "#000"; g.fill(path);
  g.restore();
}

// A band of colour along the inside of a section's outer edge, w device
// pixels wide, laid over what is on the scratch canvas. Stroking the section
// would also line the seams inside it where its pieces overlap, so the band
// is the outside of the section, grown by w, kept where it falls inside it
const maskCanvas = [document.createElement("canvas"), document.createElement("canvas")];
function innerBand(n, w, colour) {
  const [O, D] = maskCanvas.map((c) => { if (c.width !== canvas.width || c.height !== canvas.height) { c.width = canvas.width; c.height = canvas.height; } return c; });
  const o = O.getContext("2d"), d = D.getContext("2d"), T = ctx.getTransform(), B = n.box;
  // The section's box on the canvas, with room for the band
  const P = [T.transformPoint({ x: B.x0, y: B.y0 }), T.transformPoint({ x: B.x1, y: B.y1 })];
  const x = Math.floor(Math.min(P[0].x, P[1].x) - w - 2), y = Math.floor(Math.min(P[0].y, P[1].y) - w - 2);
  const bw = Math.ceil(Math.abs(P[1].x - P[0].x) + 2 * w + 4), bh = Math.ceil(Math.abs(P[1].y - P[0].y) + 2 * w + 4);
  o.setTransform(1, 0, 0, 1, 0, 0); o.globalCompositeOperation = "source-over"; o.clearRect(0, 0, O.width, O.height);
  o.fillStyle = "#000"; o.fillRect(x, y, bw, bh);
  o.setTransform(T); o.globalCompositeOperation = "destination-out"; o.fill(n.lift);
  d.setTransform(1, 0, 0, 1, 0, 0); d.globalCompositeOperation = "source-over"; d.clearRect(0, 0, D.width, D.height);
  for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU; d.drawImage(O, x, y, bw, bh, x + Math.cos(a) * w, y + Math.sin(a) * w, bw, bh); }
  d.globalCompositeOperation = "source-in"; d.fillStyle = colour; d.fillRect(x, y, bw, bh);
  // It runs down the sides and fades out at the seams, where the wood goes on
  d.setTransform(T); fadeAtSeams(d, n, 1.2, 0);
  const g = edgeCtx;
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "source-atop";
  g.drawImage(D, x, y, bw, bh, x, y, bw, bh);
  g.restore();
}

// Rubs out what is on g round each of a section's seams, fully in the
// middle and fading to nothing at k times the stem's girth (plus pad)
function fadeAtSeams(g, n, k, pad) {
  g.globalCompositeOperation = "destination-out";
  for (const e of n.ends) {
    const R = e.r * k + pad, f = g.createRadialGradient(e.p.x, e.p.y, 0, e.p.x, e.p.y, R);
    f.addColorStop(0, "rgba(0,0,0,1)"); f.addColorStop(0.55, "rgba(0,0,0,.85)"); f.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = f; g.beginPath(); g.arc(e.p.x, e.p.y, R, 0, TAU); g.fill();
  }
}

// The hovered section drawn again over the veil, in place, as a round stem:
// its wood, shaded across, then a thin layer of bark with the pale cambium
// under it showing just inside its edge, and its cut face at its base
function drawLift(n, now, px) {
  const g = prepEdge(), k = cam.k;
  // Dry wood is drawn a little see-through at rest; over paper, it looks the same
  if (!n.segment.live) { g.fillStyle = col("paper"); g.fill(n.lift); g.globalAlpha = 0.85; }
  for (const q of n.pieces) { g.fillStyle = q.plain ? q.plain.colour : woodFill(q.s); g.fill(q.path); }
  g.globalAlpha = 1;
  // Everything after lands only on the wood just laid
  g.globalCompositeOperation = "source-atop";
  const s = n.segment;
  // A page not tested yet keeps its dotted heart
  if (s.status !== "observed") {
    g.setLineDash([0.01, 3.4 * px]); g.lineCap = "round";
    g.strokeStyle = col("heartDots"); g.lineWidth = Math.max(1.3 * px, s.r1 * 0.38);
    g.beginPath(); partCurve(g, s, 1); g.stroke(); g.setLineDash([]);
  }
  const girth = n.midR * k * DPR;
  if (girth > 2.5 * DPR) for (const [p, c, b] of n.shade) softFill(g, p, col(c), Math.max(1, girth * b));
  // The inner layers just inside its edge: the pale cambium, then the bark
  // over all but its inner edge
  if (girth > 3 * DPR) {
    const bark = Math.min(2.2, 0.9 + girth / DPR / 14) * DPR;
    innerBand(n, bark + 0.9 * DPR, col(n.layers[0]));
    innerBand(n, bark, col(n.layers[1]));
  }
  liftBehindVein(g, n, now, px);
  g.globalCompositeOperation = "source-over";
  if (n.collar) drawFace(g, n, px);
  // The sheen of the glint crosses the whole stretch
  const c = glintAt(n, now);
  if (c != null) { g.globalCompositeOperation = "source-atop"; g.fillStyle = band(g, n, c, 0.18, 0.3); g.fill(n.lift); }
  // A faint shadow close round it keeps it off the veiled wood
  g.globalCompositeOperation = "destination-over";
  g.shadowColor = col("liftShadow"); g.shadowBlur = 6 * DPR; g.shadowOffsetY = 1 * DPR;
  g.fillStyle = "#000"; g.fill(n.lift);
  g.shadowColor = "transparent"; g.shadowBlur = 0; g.shadowOffsetY = 0;
  layEdge(n.hov);
}

// The cut face at a section's base, the stem seen end-on: bark, the thin
// green cambium under it, pale wood with its growth rings, and the pith
function drawFace(g, n, px) {
  const c = n.collar, r = c.r, rot = Math.atan2(c.d.x, -c.d.y), screenR = r * cam.k;
  const E = (f) => { g.beginPath(); g.ellipse(c.p.x, c.p.y, r * f, r * CUT * f, rot, 0, TAU); };
  E(1); g.fillStyle = n.segment.colour; g.fill();
  E(1); g.fillStyle = col("faceDark"); g.fill();
  if (screenR < 3) return;
  E(0.86); g.fillStyle = col("faceCambium"); g.fill();
  // The wood, lit from the same side as the stem's bright flank
  g.save();
  g.translate(c.p.x, c.p.y); g.rotate(rot); g.scale(1, CUT);
  const wood = g.createRadialGradient(r * 0.25, 0, 0, 0, 0, r * 0.8);
  wood.addColorStop(0, col("faceWood0")); wood.addColorStop(0.65, col("faceWood1")); wood.addColorStop(1, col("faceWood2"));
  g.fillStyle = wood; g.beginPath(); g.arc(0, 0, r * 0.8, 0, TAU); g.fill();
  g.restore();
  if (screenR >= 7) {
    g.strokeStyle = col("faceRings"); g.lineWidth = Math.max(0.7 * px, r * 0.022);
    for (const f of [0.64, 0.47, 0.3]) { E(f); g.stroke(); }
  }
  E(0.07); g.fillStyle = col("facePith"); g.fill();
  // The rim of bark catches the light along its near edge
  E(0.985); g.strokeStyle = col("faceRim"); g.lineWidth = Math.max(0.8 * px, r * 0.03); g.stroke();
}

function prepEdge() {
  if (edgeCanvas.width !== canvas.width || edgeCanvas.height !== canvas.height) { edgeCanvas.width = canvas.width; edgeCanvas.height = canvas.height; }
  const g = edgeCtx;
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
  g.clearRect(0, 0, edgeCanvas.width, edgeCanvas.height);
  g.setTransform(ctx.getTransform());
  return g;
}
function layEdge(alpha = 1) {
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = alpha; ctx.drawImage(edgeCanvas, 0, 0); ctx.restore();
}

// The shine: a soft glow and a thin rim round the sides of
// the section, lit brighter on the side the light comes from. At its seams
// they fade out, so the section reads as part of the tree rather than cut
// from it. The glint runs along the rim with the sheen across the wood
function shine(n, now, px) {
  const g = prepEdge(), path = n.lift, B = n.box;
  g.lineJoin = "round"; g.lineCap = "round"; g.setLineDash([]);
  g.shadowColor = col("accentSoft", 0.8); g.shadowBlur = 16 * DPR;
  g.strokeStyle = col("accentSoft", 0.6); g.lineWidth = 4 * px; g.stroke(path);
  g.shadowBlur = 0;
  const rim = g.createLinearGradient(B.x1, B.y0, B.x0, B.y1);
  rim.addColorStop(0, col("accent")); rim.addColorStop(0.6, col("accentSoft")); rim.addColorStop(1, col("accentGlow"));
  g.strokeStyle = rim; g.lineWidth = 3 * px; g.stroke(path);
  const c = glintAt(n, now);
  if (c != null) {
    g.shadowColor = col("accentGlow", 0.9); g.shadowBlur = 8 * DPR;
    g.strokeStyle = band(g, n, c, 0.1, 0.9); g.lineWidth = 3.4 * px; g.stroke(path);
    g.shadowBlur = 0;
  }
  // Only the outside of the edge shows, and it fades out at the seams
  g.globalCompositeOperation = "destination-out"; g.fillStyle = "#000"; g.fill(path);
  fadeAtSeams(g, n, 1.5, 6 * px);
  layEdge(n.hov);
}
