// ---------- The placard: the app's name on a board beside the tree ------------------------------
// Spec: docs/specs/2026-12-14-name-placard-design.md
// A small wooden board on two stakes in the ground beside the tree, as a
// garden names a tree: the app's icon (graph.icon, read from its code by
// src/icon.mjs) in a pale roundel at its left, then the app's name, burnt
// into the wood, as the browser tab's title gives it. Lit from the right with
// the rest of the garden, a soft shadow to its left. Decoration on the
// ground, never on the tree: no button, no pointer, no words of its own.
// One tree alone has it beside the trunk, on the side with less lying on
// the ground (placePlacard, from buildModel); in a garden it stands on the
// lawn as near the trunk as it can, in front of it and a little to the
// right, clear of the tree, of what lies on the ground and of the people
// (placardSpot). It rises out of the ground as the tree grows, and sinks
// with the people when a page opens.

// Where a garden's placard would rather stand: a little to the right of
// straight in front; how far past the ring it goes when nothing nearer is
// clear, in shares of a person's height; the size of a person's plank, in
// screen pixels; and how long it takes to walk to a new spot
const PLACARD_TURN = 0.55, PLACARD_OUT = 0.6, PLANK_W = 100, PLANK_H = 46, PLACARD_MOVE_MS = 260;
const PLACARD_FONT = (px) => `600 ${px}px Overpass, ui-sans-serif, -apple-system, "Segoe UI", sans-serif`;

// The icon as a picture, once it has loaded; a new icon replaces it
let placardImg = null, placardSrc = null;
function placardIcon() {
  const src = graph.icon ?? null;
  if (src !== placardSrc) {
    placardSrc = src;
    placardImg = null;
    if (src) {
      const img = new Image();
      img.onload = () => { if (placardSrc === src) { placardImg = img; treeNeedsPaint = true; } };
      img.src = src;
    }
  }
  return placardImg;
}
// The name in Overpass once it has loaded: measured before, it would be a
// little off, so the board is measured again
let placardFontReady = false;
document.fonts?.load(PLACARD_FONT(20)).then(() => { placardFontReady = true; placardShape.cache = null; treeNeedsPaint = true; }, () => {});

// The board's size for a person h tall, in the tree's units: room for the
// icon when the app has one (loaded or not, so the board never jumps), and
// the name, smaller when long, cut short past a width
function placardShape(h) {
  const name = String(graph.name ?? "").trim();
  if (!name) return null;
  const key = `${name}|${h}|${!!graph.icon}|${placardFontReady}`;
  if (placardShape.cache?.key === key) return placardShape.cache;
  const bh = h * 0.4, pad = h * 0.15, iconD = graph.icon ? bh * 0.72 : 0, gap = iconD ? h * 0.09 : 0, most = h * 2.2;
  ctx.save();
  const width = (text, px) => { ctx.font = PLACARD_FONT(px); return ctx.measureText(text).width; };
  let font = h * 0.2, text = name, w = width(text, font);
  if (w > most) { font = Math.max(h * 0.13, (font * most) / w); w = width(text, font); }
  if (w > most) {
    while (text.length > 1 && width(`${text}…`, font) > most) text = text.slice(0, -1);
    text = `${text.trimEnd()}…`;
    w = width(text, font);
  }
  ctx.font = PLACARD_FONT(font);
  const m = ctx.measureText(text);
  ctx.restore();
  const s = { key, text, font, w, bh, pad, iconD, gap, bw: pad * 2 + iconD + gap + w, lift: h * 0.36, h, asc: m.actualBoundingBoxAscent || font * 0.7, desc: m.actualBoundingBoxDescent || 0, seed: hash(`placard:${name}`) };
  return (placardShape.cache = s);
}

// One tree alone: beside the trunk, on the side with fewer pieces on the
// ground (the right when even). With that side clear it stands on the
// horizon; with something lying there it stands in front of it, its top
// just under the horizon, so the labels of what is on the ground, which sit
// level with it, never meet it. The tree's bounds take it in
function placePlacard(m) {
  const h = personHeight(m), s = placardShape(h);
  if (!s) return;
  const count = { 1: 0, [-1]: 0 };
  // The side with fewer pieces lying on the ground (the bed's saplings go
  // all round the trunk, so they lean it neither way)
  for (const f of m.ground) if (f.lie.kind !== "sapling") count[(f.lie.rest?.x ?? f.from.x) >= 0 ? 1 : -1]++;
  const side = count[1] <= count[-1] ? 1 : -1, inner = m.rMax * 2.2 + GROUND_GAP;
  let y = count[side] ? -(s.lift + s.bh + h * 0.08) : 0;
  // The bed's saplings in front of the horizon (ground.js): under them
  const front = m.ground.filter((f) => f.lie.kind === "sapling" && f.lie.box.y0 < 0).map((f) => f.lie.box.y0);
  if (front.length) y = Math.min(y, Math.min(...front) - (s.lift + s.bh) - h * 0.14);
  m.placard = { side, inner, y };
  const outer = (inner + s.bw + 12) * side;
  if (side > 0) m.bounds.maxX = Math.max(m.bounds.maxX, outer);
  else m.bounds.minX = Math.min(m.bounds.minX, outer);
  m.bounds.minY = Math.min(m.bounds.minY, y - h * 0.12);
}

// One tree alone, after it is drawn: rising as the wood reaches the crown
function drawPlacardAlone(now) {
  const m = model;
  if (!m?.placard || m.empty) return;
  const s = placardShape(personHeight(m));
  if (!s) return;
  const g = clamp(front(now) / m.maxArc, 0, 1), rise = smooth(0.3, 0.75, g);
  if (rise <= 0) return;
  ctx.save();
  worldTransform();
  ctx.translate(m.placard.side * (m.placard.inner + s.bw / 2), m.placard.y);
  drawPlacard(s, rise, false);
  ctx.restore();
}
// In a garden, at its place on the lawn, in among the people by depth
// (drawGardenFront). A new place, when the tree or the people change, it
// glides to
function drawPlacardInGarden(now) {
  const g = garden, s = g && placardShape(g.h);
  if (!s || peopleK < 0.01) return;
  const t = reduceMotion ? 1 : clamp((now - g.placard.born) / 700, 0, 1);
  if (t <= 0) { treeNeedsPaint = true; return; }
  if (t < 1) treeNeedsPaint = true;
  const at = placardAt(now);
  ctx.save();
  worldTransform();
  ctx.translate(at.x, at.y - (1 - peopleK) * g.h * 0.18);
  ctx.globalAlpha *= peopleK;
  drawPlacard(s, t, true);
  ctx.restore();
}
// Where the placard is drawn now, easing towards its spot
function placardAt(now = performance.now()) {
  const p = garden.placard, goal = placardSpot();
  const dt = p.t ? clamp(now - p.t, 0, 100) : 0;
  p.t = now;
  if (!p.shown || reduceMotion || Math.hypot(goal.x - p.shown.x, goal.y - p.shown.y) < 0.2) p.shown = { ...goal };
  else {
    const f = Math.min(1, dt / PLACARD_MOVE_MS * 3);
    p.shown = { x: lerp(p.shown.x, goal.x, f), y: lerp(p.shown.y, goal.y, f) };
    treeNeedsPaint = true;
  }
  return p.shown;
}
const placardDepth = () => placardAt().y;

// Where on the lawn the placard stands: as near the trunk as it can, in
// front of it, the nearer a little right of straight in front the better,
// with its board clear, as drawn, of the trunk and the leaves of the tree,
// of every piece on the ground and the label beside each of its pages (in
// a person's view), and of everyone on the ring and the plank under them
// as the garden is seen whole on this screen (a plank keeps its size in
// pixels, so on a phone it covers more of the lawn). Nothing that near
// clear, it stands past the ring by the lawn's rim. It faces the lens, as
// the tree does, so its place is in front as the lens sees it, not a spot
// on the lawn. Worked out again only when the tree, the people or the
// screen change, never while the camera moves
function placardSpot() {
  const g = garden, m = treeModel(), s = placardShape(g.h);
  if (!s) return flatAt(PLACARD_TURN, g.R);
  const k = gardenFit().k, kv = m && !m.empty ? fitView().k : k;
  const key = `${g.people.map((p) => p.goal.toFixed(3)).join()}|${Math.round(Math.log2(k) * 4)}|${Math.round(Math.log2(kv) * 4)}|${s.bw.toFixed(1)}|${g.R.toFixed(1)}|${m?.empty ? "" : `${m.rMax.toFixed(1)}:${m.root.pos.y.toFixed(1)}:${m.ground.map((f) => `${f.page.path}@${(f.lie.rest?.x ?? 0).toFixed(1)},${(f.lie.rest?.y ?? 0).toFixed(1)}`).join()}:${m.branches.length}`}`;
  if (g.placard.key === key) return g.placard.at;
  const h = g.h, L = g.lawnR, pw = PLANK_W / k, ph = PLANK_H / k, gap = h * 0.1;
  const box = (x0, x1, y0, y1) => ({ x0, x1, y0, y1 });
  const keep = [];
  // Everyone on the ring, with their plank, where they stand once the lens
  // is round
  for (const p of g.people) {
    const at = flatAt(p.goal, g.R);
    keep.push(box(at.x - pw / 2, at.x + pw / 2, at.y - ph, at.y));
    keep.push(box(at.x - h * 0.3, at.x + h * 0.3, at.y - h * 0.06, at.y + h * (p.locked ? 1.3 : 1.05)));
  }
  if (m && !m.empty) {
    const lying = new Set(m.ground.flatMap((f) => offUnder(f).map((n) => n.page.id)));
    // The trunk, and the leaves round every page still on the tree
    keep.push(box(-m.rMax * 1.9, m.rMax * 1.9, -m.rMax * 0.8, m.root.pos.y));
    const leaf = 40 * Math.max(1, crownScale(m));
    for (const n of m.branches) if (!lying.has(n.page.id)) keep.push(box(n.pos.x - leaf, n.pos.x + leaf, n.pos.y - leaf * 0.9, n.pos.y + leaf));
    // What lies on the ground, a sapling with its young crown, and the
    // label beside each page there, on whichever side it sits
    for (const f of m.ground) {
      const nodes = offUnder(f), pts = nodes.flatMap((n) => [n.pos, n.from]);
      const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y), b = f.lie.kind === "sapling" ? f.lie.box : null;
      if (b) keep.push(box(b.x0, b.x1, b.y0 - h * 0.06, b.y1));
      else keep.push(box(Math.min(...xs) - h * 0.08, Math.max(...xs) + h * 0.08, Math.min(...ys) - h * 0.06, Math.max(...ys) + h * 0.08));
      for (const n of nodes) {
        const lw = (String(n.page.label ?? "").length * 7.5 + 26) / kv, lh = 11 / kv;
        keep.push(box(n.pos.x - lw, n.pos.x + lw, n.pos.y - lh, n.pos.y + lh));
      }
    }
  }
  const boardAt = (at) => box(at.x - s.bw / 2, at.x + s.bw / 2, at.y - h * 0.08, at.y + s.lift + s.bh);
  const clearOf = (b) => Math.min(Infinity, ...keep.map((q) => Math.max(q.x0 - b.x1, b.x0 - q.x1, q.y0 - b.y1, b.y0 - q.y1)));
  const onLawn = (at) => Math.abs(at.x) + s.bw * 0.3 <= L * Math.sqrt(Math.max(0, 1 - (at.y / (L * ISO)) ** 2)) * 0.96;
  let best = null;
  // From the trunk out to just inside the trodden ring, round the front
  const r0 = (m && !m.empty ? m.rMax * 2.2 : 0) + h * 0.3, r1 = g.R - h * 0.45;
  for (let r = r0; r <= r1; r += h * 0.12) {
    for (let a = -1.25; a <= 1.2501; a += 0.05) {
      const at = flatAt(a, r);
      if (!onLawn(at) || clearOf(boardAt(at)) < gap) continue;
      const cost = r + Math.abs(a - PLACARD_TURN) * h * 0.9;
      if (!best || cost < best.cost) best = { at, cost };
    }
  }
  // Else past the ring, by the rim: the spot clearest of the people,
  // the nearest PLACARD_TURN of those clear enough
  if (!best) {
    const r = g.R + h * PLACARD_OUT;
    for (let a = -1.3; a <= 1.3001; a += 0.05) {
      const at = flatAt(a, r);
      if (!onLawn(at)) continue;
      const cost = -Math.min(clearOf(boardAt(at)), h * 0.3) * 100 + Math.abs(a - PLACARD_TURN);
      if (!best || cost < best.cost) best = { at, cost };
    }
  }
  g.placard.key = key;
  g.placard.at = best?.at ?? flatAt(PLACARD_TURN, g.R + h * PLACARD_OUT);
  return g.placard.at;
}

// The board, its foot at the origin, y up. rise runs 0 to 1 as it comes
// up out of the ground; seen from above (a garden's lawn) its shadow is
// rounder than on a horizon
function drawPlacard(s, rise, above) {
  const { h, bw, bh, lift, pad, iconD, gap } = s, px = 1 / cam.k;
  const k = reduceMotion ? 1 : rise < 1 ? easeOutBack(rise) : 1;
  // The shadow on the ground, to the left and back, away from the light
  ctx.save();
  ctx.globalAlpha *= Math.min(1, rise * 1.5);
  ctx.translate(-bw * 0.1, above ? h * 0.02 : -h * 0.01);
  ctx.scale(1, above ? 0.16 : 0.07);
  const sh = ctx.createRadialGradient(0, 0, 0, 0, 0, bw * 0.62);
  sh.addColorStop(0, col("liftShadow", 0.9)); sh.addColorStop(0.6, col("liftShadow", 0.45)); sh.addColorStop(1, col("liftShadow", 0));
  ctx.fillStyle = sh;
  ctx.beginPath(); ctx.arc(0, 0, bw * 0.62, 0, TAU); ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.scale(1, k);
  // A little askew, as a board pushed into the ground by hand is
  ctx.rotate(-0.022);
  const x0 = -bw / 2, y0 = lift, r = bh * 0.16, th = bh * 0.1;
  // Two stakes, behind the board, lit on the right
  const sw = h * 0.06, top = y0 + bh * 0.85;
  for (const sx of [-bw * 0.28, bw * 0.28]) {
    ctx.fillStyle = col("placardPost");
    ctx.fillRect(sx - sw / 2, -h * 0.02, sw, top + h * 0.02);
    ctx.fillStyle = col("placardPostLit");
    ctx.fillRect(sx + sw * 0.1, -h * 0.02, sw * 0.36, top + h * 0.02);
    // Earth pushed up round its foot
    ctx.fillStyle = col("placardShade");
    ctx.beginPath(); ctx.ellipse(sx, -h * 0.005, sw * 0.95, sw * 0.28, 0, 0, TAU); ctx.fill();
  }
  // The board's lower edge, its thickness, then its face
  ctx.fillStyle = col("placardEdge");
  roundRect(x0, y0 - th, bw, bh, r); ctx.fill();
  const face = ctx.createLinearGradient(x0, 0, x0 + bw, 0);
  face.addColorStop(0, col("placardWood")); face.addColorStop(0.6, col("placardWood")); face.addColorStop(1, col("placardWoodLit"));
  ctx.fillStyle = face;
  roundRect(x0, y0, bw, bh, r); ctx.fill();
  ctx.save();
  ctx.clip();
  // Grain along the board, a few long waves and a knot, the same for an
  // app every time
  const rnd = mulberry32(s.seed);
  ctx.strokeStyle = col("placardGrain"); ctx.lineWidth = Math.max(bh * 0.018, 0.5 * px); ctx.lineCap = "round";
  for (let i = 0; i < 5; i++) {
    const y = y0 + bh * (0.12 + i * 0.19 + (rnd() - 0.5) * 0.06), a = bh * (0.03 + rnd() * 0.05), ph = rnd() * TAU, n = 4;
    ctx.beginPath();
    ctx.moveTo(x0, y + Math.sin(ph) * a);
    for (let j = 1; j <= n; j++) {
      const xa = x0 + (bw * (j - 0.5)) / n, xb = x0 + (bw * j) / n;
      ctx.quadraticCurveTo(xa, y + Math.sin(ph + j * 1.7 - 0.85) * a * 1.8, xb, y + Math.sin(ph + j * 1.7) * a);
    }
    ctx.stroke();
  }
  const kx = x0 + bw * (0.55 + rnd() * 0.3), ky = y0 + bh * (0.25 + rnd() * 0.5);
  ctx.beginPath(); ctx.ellipse(kx, ky, bh * 0.09, bh * 0.045, 0, 0, TAU); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(kx, ky, bh * 0.16, bh * 0.08, 0, 0, TAU); ctx.globalAlpha *= 0.5; ctx.stroke();
  ctx.restore();
  // Light along the top edge, shade along the bottom
  ctx.save();
  roundRect(x0, y0, bw, bh, r); ctx.clip();
  ctx.lineWidth = bh * 0.07;
  ctx.strokeStyle = col("placardCatch");
  ctx.beginPath(); ctx.moveTo(x0, y0 + bh); ctx.lineTo(x0 + bw, y0 + bh); ctx.stroke();
  ctx.strokeStyle = col("placardShade");
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + bw, y0); ctx.stroke();
  ctx.restore();
  // A nail at each end, holding it to its stakes
  for (const nx of [x0 + pad * 0.45, x0 + bw - pad * 0.45]) {
    ctx.fillStyle = col("placardNail");
    ctx.beginPath(); ctx.arc(nx, y0 + bh * 0.5, bh * 0.05, 0, TAU); ctx.fill();
    ctx.fillStyle = col("placardCatch");
    ctx.beginPath(); ctx.arc(nx + bh * 0.015, y0 + bh * 0.515, bh * 0.02, 0, TAU); ctx.fill();
  }
  const cy = y0 + bh / 2;
  // The icon, in a pale roundel set into the wood
  if (iconD) {
    const cx = x0 + pad + iconD / 2, rr = iconD / 2;
    ctx.fillStyle = col("placardCatch");
    ctx.beginPath(); ctx.arc(cx + rr * 0.06, cy - rr * 0.08, rr * 1.04, 0, TAU); ctx.fill();
    ctx.fillStyle = col("placardInset");
    ctx.beginPath(); ctx.arc(cx, cy, rr, 0, TAU); ctx.fill();
    ctx.strokeStyle = col("placardShade"); ctx.lineWidth = rr * 0.08;
    ctx.beginPath(); ctx.arc(cx, cy, rr * 0.96, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
    const img = placardIcon();
    if (img) {
      const d = iconD * 0.66;
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, rr * 0.9, 0, TAU); ctx.clip();
      ctx.translate(cx, cy); ctx.scale(1, -1);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
      const ar = (img.naturalWidth || 1) / (img.naturalHeight || 1), w = ar >= 1 ? d : d * ar, hh = ar >= 1 ? d / ar : d;
      ctx.drawImage(img, -w / 2, -hh / 2, w, hh);
      ctx.restore();
    }
  }
  // The name, burnt in: dark letters with a catch of light under them
  const tx = x0 + pad + iconD + gap;
  ctx.save();
  ctx.translate(tx, cy);
  ctx.scale(1, -1);
  ctx.font = PLACARD_FONT(s.font);
  ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
  const base = (s.asc - s.desc) / 2;
  ctx.fillStyle = col("placardCatch");
  ctx.fillText(s.text, 0, base + s.font * 0.06);
  ctx.fillStyle = col("placardInk");
  ctx.fillText(s.text, 0, base);
  ctx.restore();
  ctx.restore();
}
