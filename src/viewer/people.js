// ---------- People: a view of the one tree each -----------------------------------------------------
// Decision: docs/architecture.md (one tree with a person round it for each user)
// Each user stands on the trodden ring round the tree (garden.js): a
// stylised figure without a face, in their own coat, lit from the right,
// with a soft shadow on the lawn to the left. The one in front has their
// back to the viewer and looks at the tree; the others stand round it,
// turned towards it, and as the lens goes round they are seen from the side
// it is on. They breathe, walk round the ring with a bob in their step when
// their place on it changes, lift and wave under the pointer, and rise out of the lawn when the
// garden first grows. A user who can't be seen yet (every journey needs a
// sign-in) stands greyed out with a padlock over their head; when a sign-in
// gets in, colour fills them from the feet up and the padlock springs off.
// Under each person a plank names them, a button into their view.
// Coats in the garden's colours for people, never green or red
const COATS = ["coatBlue", "coatPlum", "coatOchre", "coatViolet", "coatInk"];
const HAIRS = ["hair0", "hair1", "hair2", "hair3"];
const UNLOCK_MS = 950, SHAKE_MS = 520, RISE_MS = 440, LOCK_MS = 720;
// How much the people show: all of them round the tree, none beside an open
// page, where the tree waits in the home button. They sink into the lawn as
// a page opens and come back up out of it as the tree returns
let peopleK = 1;
const easeOutBounce = (t) => { const n = 7.5625, d = 2.75; return t < 1 / d ? n * t * t : t < 2 / d ? n * (t -= 1.5 / d) * t + 0.75 : t < 2.5 / d ? n * (t -= 2.25 / d) * t + 0.9375 : n * (t -= 2.625 / d) * t + 0.984375; };
const rgbOf = (name) => mixRgb(PAL[name][0], PAL[name][1]);
const rgbCss = (c, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
// Lighter towards white (k > 0) or darker towards black (k < 0)
const toneOf = (c, k) => c.slice(0, 3).map((v) => (k >= 0 ? lerp(v, 255, k) : lerp(v, 0, -k)));
const easeOutBack = (t) => { const c = 1.6; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };

// Moves the lens and every person on, once a frame: the lens round the
// tree, a person to a new place on the ring, and their hover, wave,
// strength and colour easing towards where they are going
function stepPeople(now) {
  const dt = stepPeople.t ? clamp(now - stepPeople.t, 0, 100) : 16;
  stepPeople.t = now;
  const front = frontPerson(), g = garden;
  let busy = stepLens(now);
  const ease = (v, goal, ms) => (reduceMotion ? goal : v + (goal - v) * Math.min(1, dt / ms));
  const kGoal = mode === "tree" ? 1 : 0;
  peopleK = Math.abs(peopleK - kGoal) < 0.004 ? kGoal : ease(peopleK, kGoal, kGoal ? 150 : 90);
  if (peopleK !== kGoal) busy = true;
  for (const p of g.people) {
    let moved = 0;
    if (p.tw) {
      const t = clamp((now - p.tw.t0) / p.tw.dur, 0, 1), a = p.tw.from + p.tw.delta * easeInOutCubic(t);
      moved += Math.abs(wrapAngle(a - p.a)) * (p.r ?? g.R);
      p.a = a;
      if (t >= 1) { p.a = wrapAngle(p.tw.from + p.tw.delta); p.tw = null; }
    }
    // Everyone stands on the ring, which moves out only as the tree grows
    const rGoal = g.R;
    if (p.r == null) p.r = rGoal;
    const r = Math.abs(rGoal - p.r) < 0.2 ? rGoal : reduceMotion ? rGoal : p.r + (rGoal - p.r) * Math.min(1, dt / 300);
    moved += Math.abs(r - p.r);
    p.r = r;
    p.walk += moved;
    // A stride comes in while walking and settles once still
    p.stride = ease(p.stride, moved > 0.05 * (dt / 16) ? 1 : 0, moved ? 120 : 220);
    const hot = gardenHot === p, lifts = hot && !hereOnly(p);
    p.hov = ease(p.hov, lifts ? 1 : 0, 150);
    // They wave when pointed at, and from their own view while the trunk is
    // in hand (turf.js) or the garden says what it is (welcome.js)
    p.wave = ease(p.wave, !p.locked && (lifts || ((trunkHot || welcome.on) && p === front)) ? 1 : 0, 200);
    // Dressed for Christmas they are worth a look from across the lawn
    const aGoal = p === front ? 1 : dressedUp() && !p.locked ? (hot ? 0.85 : 0.7) : hot ? 0.62 : 0.32;
    p.alpha = ease(p.alpha, aGoal, 180);
    // Greying over a quarter second; an unlock fills in its own way
    if (!p.unlockT0) p.grey = ease(p.grey, p.locked ? 1 : 0, 250);
    else if (now - p.unlockT0 > UNLOCK_MS) { p.unlockT0 = null; p.grey = 0; }
    if (p.tw || Math.abs(rGoal - p.r) > 0.2 || p.stride > 0.01 || Math.abs(p.hov - (lifts ? 1 : 0)) > 0.01 || Math.abs(p.alpha - aGoal) > 0.01 || p.wave > 0.01 || (p.lockT0 && now - p.lockT0 < LOCK_MS) || p.unlockT0 || (p.shakeT0 && now - p.shakeT0 < SHAKE_MS) || now - p.born < RISE_MS) busy = true;
  }
  if (busy) treeNeedsPaint = true;
}

// One person, at their place on the ring; for one behind the trunk, the
// padlock apart, after the tree (lock false, then lockOnly)
function drawPerson(p, now, { lock = true, lockOnly = false } = {}) {
  const g = garden, h = g.h, at = ringAt(p.a, p.r ?? g.R);
  const rise = reduceMotion ? 1 : clamp((now - p.born) / RISE_MS, 0, 1);
  if (rise <= 0 || peopleK < 0.01) return;
  ctx.save();
  worldTransform();
  ctx.translate(at.x, at.y);
  ctx.globalAlpha *= p.alpha * Math.min(1, rise * 2) * peopleK;
  ctx.translate(0, -(1 - peopleK) * h * 0.18);
  // Rising out of the lawn with a little overshoot
  const s = reduceMotion ? 1 : easeOutBack(rise);
  // The tree is at the ring's centre: `back` 1 for one seen from behind, -1
  // from the front; `side` above 0 for one standing to the right, who looks
  // left, towards it
  const rel = p.a - (lensA ?? 0), back = Math.cos(rel), side = Math.sin(rel);
  const t = now / 1000, seed = p.seed % 1000;
  const breathe = reduceMotion ? 0 : Math.sin(t * (TAU / (3.9 + (seed % 7) * 0.12)) + seed) * 0.009 * h;
  const bob = p.stride * Math.abs(Math.sin((p.walk / (h * 0.36)) * Math.PI)) * 0.045 * h;
  const lift = p.hov * 0.075 * h;
  // A small hop when colour has come in
  const u = p.unlockT0 ? (now - p.unlockT0) / UNLOCK_MS : 1, hop = u > 0.62 && u < 1 ? Math.sin(((u - 0.62) / 0.38) * Math.PI) * 0.16 * h : 0;
  // The shadow stays on the lawn and shrinks a little as they leave it
  const up = lift + bob + hop + costumeHop(h);
  const u2 = p.unlockT0 ? clamp(u / 0.75, 0, 1) : 0, locking = p.locked || (p.unlockT0 && u < 0.75);
  if (lockOnly) {
    if (locking) { ctx.translate(0, up); ctx.scale(s, s); padlock(p, h, now, u2); }
    ctx.restore();
    return;
  }
  ctx.save();
  ctx.scale(s, s);
  ctx.fillStyle = col("liftShadow", 0.95 * (1 - Math.min(0.5, up / h)));
  ctx.beginPath(); ctx.ellipse(-h * 0.14, -h * 0.01, h * 0.24 * (1 - up / h * 0.6), h * 0.075, 0, 0, TAU); ctx.fill();
  ctx.restore();
  ctx.translate(0, up);
  ctx.scale(s, s);
  const pose = { h, back, side, breathe, stride: p.stride, walk: p.walk, wave: p.wave, t, seed };
  const colours = personColours(p), greys = greyColours();
  // Dressed for Christmas (festive.js)
  if (dressedUp()) { dress(colours, p, false); dress(greys, p, true); }
  const fill = p.unlockT0 ? easeInOutCubic(clamp(u / 0.7, 0, 1)) : null;
  // Drawn whole and then faded as one, so a see-through person never shows
  // their legs through the coat or the neck through the face
  inLayer({ x0: -h * 0.62, y0: -h * 0.06, x1: h * 0.62, y1: h * 1.3 }, () => {
  if (fill != null) {
    // Colour fills them from the feet up
    figure(greys, pose, true);
    ctx.save();
    ctx.beginPath(); ctx.rect(-h, -h, h * 2, h * (1 + fill * 1.15)); ctx.clip();
    figure(colours, pose, false);
    ctx.restore();
  } else if (p.grey >= 0.995) figure(greys, pose, true);
  else {
    figure(colours, pose, false);
    if (p.grey > 0.005) { ctx.save(); ctx.globalAlpha *= p.grey; figure(greys, pose, true); ctx.restore(); }
  }
  });
  // The padlock over the head of one who needs a sign-in, springing off
  // when the sign-in gets in
  if (lock && locking) padlock(p, h, now, u2);
  ctx.restore();
}
// Draws into a canvas of its own at full strength, then puts that on the
// stage at the current alpha. box is in the current coordinates
let personLayer = null;
function inLayer(box, draw) {
  const a = ctx.globalAlpha;
  if (a >= 0.999) { draw(); return; }
  const m = ctx.getTransform();
  const pts = [[box.x0, box.y0], [box.x1, box.y0], [box.x0, box.y1], [box.x1, box.y1]].map(([x, y]) => m.transformPoint(new DOMPoint(x, y)));
  const lx = Math.floor(Math.min(...pts.map((q) => q.x))), ly = Math.floor(Math.min(...pts.map((q) => q.y)));
  const w = Math.ceil(Math.max(...pts.map((q) => q.x))) - lx, hgt = Math.ceil(Math.max(...pts.map((q) => q.y))) - ly;
  if (!(w > 0 && hgt > 0) || w > 4096 || hgt > 4096) { draw(); return; }
  personLayer ??= document.createElement("canvas");
  if (personLayer.width < w || personLayer.height < hgt) { personLayer.width = Math.max(personLayer.width, w); personLayer.height = Math.max(personLayer.height, hgt); }
  const lc = personLayer.getContext("2d");
  lc.setTransform(1, 0, 0, 1, 0, 0);
  lc.globalAlpha = 1;
  lc.clearRect(0, 0, w, hgt);
  lc.setTransform(m.a, m.b, m.c, m.d, m.e - lx, m.f - ly);
  const stage = ctx;
  ctx = lc;
  try { draw(); } finally { ctx = stage; }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(personLayer, 0, 0, w, hgt, lx, ly, w, hgt);
  ctx.restore();
}
function personColours(p) {
  const coat = rgbOf(coatOf(p));
  return { coat, coatLit: toneOf(coat, 0.2), coatShade: toneOf(coat, -0.22), trousers: rgbOf("trousers"), shoe: rgbOf("shoe"), skin: rgbOf("skin"), skinShade: toneOf(rgbOf("skin"), -0.14), hair: rgbOf(HAIRS[(p.seed >>> 3) % HAIRS.length]) };
}
// What a person wears at Christmas (festive.js), over their own colours
function dress(c, p, grey) {
  const w = (c.wear = costumeColours(p, grey));
  c.hand = w.kind === "santa" ? w.boot : w.knit;
  if (w.kind === "santa") { c.hair = w.fur; if (!grey) c.trousers = toneOf(c.coat, -0.2); }
}
function greyColours() {
  const c = rgbOf("silhouette");
  return { coat: c, coatLit: c, coatShade: c, trousers: toneOf(c, -0.06), shoe: toneOf(c, -0.1), skin: toneOf(c, 0.06), skinShade: c, hair: toneOf(c, -0.04) };
}
// The figure, its feet at the origin, y up, in units of its height h:
// legs, coat, arms, neck, head and hair. Lit from the right unless flat
function figure(c, { h, back, side, breathe, stride, walk, wave, t, seed }, flat) {
  // Seen from the side a body is narrower than from behind
  const wide = 0.74 + 0.26 * Math.abs(back);
  const X = (v) => v * h * wide, Y = (v) => v * h;
  const swing = stride * Math.sin((walk / (h * 0.36)) * Math.PI) * 0.06;
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  // Legs, swinging as they walk, and shoes
  ctx.strokeStyle = rgbCss(c.trousers); ctx.lineWidth = h * 0.092;
  for (const [x, sw] of [[-0.058, swing], [0.058, -swing]]) {
    ctx.beginPath(); ctx.moveTo(X(x), Y(0.47)); ctx.lineTo(X(x) + Y(sw), Y(0.06)); ctx.stroke();
  }
  ctx.fillStyle = rgbCss(c.shoe);
  for (const [x, sw] of [[-0.058, swing], [0.058, -swing]]) {
    ctx.beginPath(); ctx.ellipse(X(x) + Y(sw) - side * h * 0.02, Y(0.03), h * 0.062, h * 0.034, 0, 0, TAU); ctx.fill();
  }
  if (c.wear) drawBoots(c.wear, h, [[X(-0.058) + Y(swing), -1], [X(0.058) - Y(swing), 1]]);
  const by = breathe;
  // The coat: shoulders, a waist and a hem that flares a little
  const coat = new Path2D();
  coat.moveTo(X(-0.168), Y(0.39));
  coat.bezierCurveTo(X(-0.158), Y(0.52), X(-0.148), Y(0.6), X(-0.168), Y(0.73) + by);
  coat.quadraticCurveTo(X(-0.17), Y(0.81) + by, X(-0.08), Y(0.818) + by);
  coat.lineTo(X(0.08), Y(0.818) + by);
  coat.quadraticCurveTo(X(0.17), Y(0.81) + by, X(0.168), Y(0.73) + by);
  coat.bezierCurveTo(X(0.148), Y(0.6), X(0.158), Y(0.52), X(0.168), Y(0.39));
  coat.quadraticCurveTo(0, Y(0.365), X(-0.168), Y(0.39));
  coat.closePath();
  // The arm away from the light, behind the coat
  const shoulderY = Y(0.765) + by;
  const arm = (sx, lit, raise) => {
    // Hanging, a little out from the hip. Raised, a friendly wave: the
    // upper arm out to the side, bent at the elbow, the forearm up beside
    // the head and the open hand rocking from side to side
    const dx = Math.sign(sx), rock = Math.sin(t * 9 + seed) * 0.34 * raise;
    const a1 = lerp(0.1, 1.85, raise), a2 = lerp(0.04, Math.PI - 0.14 + rock, raise), L = h * 0.155;
    const sx0 = X(sx * 0.9), ex = sx0 + dx * Math.sin(a1) * L, ey = shoulderY - Math.cos(a1) * L;
    const hx = ex + dx * Math.sin(a2) * L, hy = ey - Math.cos(a2) * L;
    ctx.strokeStyle = rgbCss(lit ? c.coatLit : c.coatShade); ctx.lineWidth = h * 0.074;
    ctx.beginPath(); ctx.moveTo(sx0, shoulderY); ctx.lineTo(ex, ey); ctx.lineTo(hx, hy); ctx.stroke();
    // The hand, a little longer along the forearm, open when raised
    ctx.fillStyle = rgbCss(c.hand ?? c.skin);
    ctx.save(); ctx.translate(hx, hy); ctx.rotate(-dx * a2);
    if (c.wear) { ctx.scale(1.2, 1.2); if (c.wear.kind === "santa") { ctx.strokeStyle = rgbCss(c.wear.fur); ctx.lineWidth = h * 0.034; ctx.beginPath(); ctx.moveTo(-h * 0.026, h * 0.032); ctx.lineTo(h * 0.026, h * 0.032); ctx.stroke(); } }
    ctx.beginPath(); ctx.ellipse(0, -h * 0.012 * raise, h * (0.034 + 0.006 * raise), h * (0.036 + 0.014 * raise), 0, 0, TAU); ctx.fill();
    ctx.restore();
  };
  arm(-0.165, flat, 0);
  ctx.fillStyle = rgbCss(c.coat); ctx.fill(coat);
  if (!flat) {
    ctx.save();
    ctx.clip(coat);
    ctx.fillStyle = rgbCss(c.coatLit, 0.8); ctx.fillRect(X(0.06), Y(0.3), h * 0.3, h * 0.6);
    ctx.fillStyle = rgbCss(c.coatShade, 0.55); ctx.fillRect(X(-0.3), Y(0.3), X(0.21), h * 0.6);
    // A seam down the back, or buttons down the front
    ctx.strokeStyle = rgbCss(c.coatShade, 0.5); ctx.lineWidth = h * 0.012;
    ctx.beginPath(); ctx.moveTo(-side * h * 0.05, Y(0.81) + by); ctx.lineTo(-side * h * 0.05, Y(0.4)); ctx.stroke();
    ctx.restore();
  } else {
    ctx.strokeStyle = col("silhouetteEdge"); ctx.lineWidth = h * 0.014; ctx.stroke(coat);
  }
  if (c.wear) drawTrim(c.wear, { h, X, Y, by, side, front: Math.max(0, -back) });
  // The arm in the light, in front of the coat: the one that waves
  arm(0.165, !flat, wave);
  // Neck and head; the head turns a touch now and then
  const turn = Math.sin(t * 0.37 + seed) * 0.012 * h, hx = turn - side * h * 0.008, hy = Y(0.895) + by, hr = h * 0.098;
  ctx.fillStyle = rgbCss(c.skinShade); ctx.fillRect(-h * 0.03, Y(0.8) + by, h * 0.06, h * 0.06);
  // Seen from the front, hair behind the face frames it down to the ears
  const front = Math.max(0, -back), rear = Math.max(0, back);
  if (front > 0.05) {
    ctx.save();
    ctx.beginPath(); ctx.rect(hx - hr * 2, hy - hr * 0.3, hr * 4, hr * 3); ctx.clip();
    ctx.fillStyle = rgbCss(c.hair);
    ctx.beginPath(); ctx.ellipse(hx, hy + hr * 0.08, hr * (1 + 0.1 * front), hr * 1.06, 0, 0, TAU); ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = rgbCss(c.skin);
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, TAU); ctx.fill();
  // Hair: a rounded cap a little fuller than the head. From the front it
  // ends in a soft, even fringe across the forehead; from behind it comes
  // down to the nape; in profile it covers the back of the head
  const edge = hy + hr * (0.46 * front - 0.52 * rear + 0.05 * (1 - front - rear)), tilt = 0;
  ctx.save();
  ctx.beginPath(); ctx.arc(hx, hy + hr * 0.05, hr * 1.1, 0, TAU); ctx.clip();
  ctx.fillStyle = rgbCss(c.hair);
  ctx.beginPath();
  ctx.moveTo(hx - hr * 2, edge - hr * 2 * tilt);
  ctx.lineTo(hx - hr, edge - hr * tilt);
  // Three soft locks across the forehead, as much as the face is seen
  for (let i = 0; i < 3; i++) {
    const xa = hx - hr + (i * 2 * hr) / 3, xb = xa + (2 * hr) / 3, dip = hr * 0.16 * front;
    ctx.quadraticCurveTo((xa + xb) / 2, edge + ((xa + xb) / 2 - hx) * tilt - dip, xb, edge + (xb - hx) * tilt);
  }
  ctx.lineTo(hx + hr * 2, edge + hr * 2 * tilt);
  ctx.lineTo(hx + hr * 2, hy + hr * 3); ctx.lineTo(hx - hr * 2, hy + hr * 3);
  ctx.closePath(); ctx.fill();
  // Turned aside, the back of the head, away from the tree they look at,
  // is hair down to the nape: never a lock across the face
  const turned = 1 - Math.abs(back);
  if (turned > 0.05) {
    ctx.beginPath(); ctx.arc(hx + Math.sign(side) * hr * 0.78, hy + hr * 0.12, hr * (0.3 + 0.62 * turned), 0, TAU); ctx.fill();
  }
  if (!flat) {
    // Light on the crown, from the right
    ctx.fillStyle = rgbCss(toneOf(c.hair, 0.28), 0.5);
    ctx.beginPath(); ctx.ellipse(hx + hr * 0.32, hy + hr * 0.78, hr * 0.42, hr * 0.2, -0.35, 0, TAU); ctx.fill();
  }
  ctx.restore();
  if (flat) { ctx.strokeStyle = col("silhouetteEdge"); ctx.lineWidth = h * 0.014; ctx.beginPath(); ctx.arc(hx, hy, hr, 0, TAU); ctx.stroke(); }
  if (c.wear) drawHeadwear(c.wear, { main: c.coat, skin: c.skin }, { h, hx, hy, hr, by, side, front, rear, t, seed });
}
// The padlock: an ochre body, a metal shackle, an ink keyhole. It shakes
// when clicked; at k above 0 it springs open and floats off, fading
function padlock(p, h, now, k) {
  const shake = p.shakeT0 && now - p.shakeT0 < SHAKE_MS ? Math.sin(((now - p.shakeT0) / SHAKE_MS) * Math.PI * 6) * 0.28 * (1 - (now - p.shakeT0) / SHAKE_MS) : 0;
  // Breathing with the person under it, a slow float
  const float = reduceMotion ? 0 : Math.sin(now / 900 + p.seed) * h * 0.012;
  // Coming to need a sign-in, it drops onto them from above and bounces
  const fall = p.lockT0 && now - p.lockT0 < LOCK_MS ? (now - p.lockT0) / LOCK_MS : 1, drop = (1 - easeOutBounce(fall)) * h * 0.7;
  const w = h * 0.17, bh = h * 0.135, y0 = h * (dressedUp() ? 1.25 : 1.12) + float + k * h * 0.45 + drop;
  ctx.save();
  ctx.translate(0, y0);
  ctx.rotate(shake + k * 0.5);
  ctx.globalAlpha *= (1 - k) * Math.min(1, fall * 4);
  const sc = 1 + k * 0.25;
  ctx.scale(sc, sc);
  // The shackle, open on one side as it springs
  ctx.strokeStyle = col("shackle"); ctx.lineWidth = h * 0.03; ctx.lineCap = "round";
  ctx.beginPath(); ctx.arc(0, bh * 0.5 + k * h * 0.06, w * 0.32, Math.PI * (k * 0.2), Math.PI, false); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-w * 0.32, bh * 0.5); ctx.lineTo(-w * 0.32, bh * 0.25); ctx.stroke();
  if (k < 0.05) { ctx.beginPath(); ctx.moveTo(w * 0.32, bh * 0.5); ctx.lineTo(w * 0.32, bh * 0.25); ctx.stroke(); }
  // The body, lit from the right
  const r = h * 0.03;
  ctx.fillStyle = col("tapeShade");
  roundRect(-w / 2, -bh / 2 - h * 0.012, w, bh, r); ctx.fill();
  ctx.fillStyle = col("tape");
  roundRect(-w / 2, -bh / 2, w, bh, r); ctx.fill();
  ctx.fillStyle = "rgba(255,250,232,0.35)";
  roundRect(w * 0.12, -bh / 2 + bh * 0.15, w * 0.3, bh * 0.7, r * 0.6); ctx.fill();
  ctx.fillStyle = col("tapeInk");
  ctx.beginPath(); ctx.arc(0, bh * 0.08, h * 0.02, 0, TAU); ctx.fill();
  ctx.fillRect(-h * 0.008, -bh * 0.28, h * 0.016, bh * 0.36);
  ctx.restore();
}
const COARSE = matchMedia("(pointer: coarse)").matches;

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

// ---------- Planks --------------------------------------------------------------------------------
// Under each person, their user on a plank over their state: a button into
// their view, or, for one who needs a sign-in, into the sign-in; under the
// pointer, a line under it says what a click does. Only the plank under
// the pointer shows (viewer.css). A journey whose pictures wait their turn
// or stopped says so in place of its state. Built again only when the
// people change, so a snapshot keeps focus
function renderSigns() {
  const box = $("signs");
  const key = garden ? JSON.stringify(garden.people.map((p) => [p.user, p.role, p.state, p.label, p.locked, p.blocked, p.filling, p.why])) : "";
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    const focused = box.contains(document.activeElement) ? document.activeElement.dataset.user : null;
    box.replaceChildren();
    for (const p of garden?.people ?? []) {
      // Where their pictures are, in place of their state: waiting behind
      // another journey's, or stopped (tape.js has the why and Try again,
      // in their view). One who needs a sign-in keeps the ask
      const fill = p.locked ? null : p.filling === "queued" ? FILL_WORDS.queued : p.filling === "stopped" ? FILL_WORDS.stopped() : null;
      const b = el("button", `sign person${p.locked ? " locked" : ""}${p.blocked ? " blocked" : ""}${fill ? ` filling ${p.filling}` : ""}`);
      b.append(el("span", "sign-who", p.user), el("span", "sign-state", p.locked ? "Sign in" : fill ?? (p.blocked ? `${p.state} (couldn’t get in)` : p.state)));
      if (!p.locked) b.append(el("span", "sign-go", `${COARSE ? "Tap" : "Click"} to see the app as ${p.user}`));
      b.type = "button";
      b.dataset.role = p.role;
      b.dataset.user = p.user;
      b.setAttribute("aria-label", p.locked ? `${p.user}: sign in to see the app as ${p.user}` : `${p.user} · ${fill ?? p.state}: see the app as ${p.user}`);
      b.title = p.locked ? `Sign in to see the app as ${p.user}` : `See the app as ${p.user}`;
      if (p.blocked && !p.locked) b.title = "Pending: couldn’t get in";
      if (fill) b.title = p.filling === "stopped" ? FILL_WORDS.stopped(p.why) : fill;
      const mine = () => garden?.people.find((q) => q.user === p.user) ?? null;
      b.addEventListener("click", (e) => { e.stopPropagation(); choosePerson(mine()); });
      b.addEventListener("pointerenter", () => setGardenHot(mine()));
      b.addEventListener("pointerleave", () => setGardenHot(null));
      b.addEventListener("focus", () => setGardenHot(mine()));
      b.addEventListener("blur", () => setGardenHot(null));
      box.append(b);
      if (focused === p.user) b.focus();
    }
  }
  renderTapes();
  positionSigns();
}
function positionSigns() {
  positionTapes();
  if (!garden) return;
  for (const s of $("signs").children) {
    const p = garden.people.find((q) => q.user === s.dataset.user);
    if (!p) continue;
    // The person whose view is open: a click on them changes nothing
    s.classList.toggle("here", hereOnly(p));
    const at = ringAt(p.a, p.r ?? garden.R), q = toScreen(at.x, at.y - garden.h * 0.04);
    s.style.transform = `translate(${q.x.toFixed(1)}px,${(q.y + 4).toFixed(1)}px) translateX(-50%)`;
  }
}
