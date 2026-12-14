// ---------- People: a view of the one tree each -----------------------------------------------------
// Spec: docs/specs/2026-12-14-one-tree-design.md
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
const UNLOCK_MS = 950, SHAKE_MS = 520, RISE_MS = 620, LOCK_MS = 720;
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
  if (gardenHot) beckonQuiet = now;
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
    // The invitation (beckonOf): a turn to the viewer, and a wave
    p.bk = beckonOf(p, now);
    const env = beckonEnv(p.bk);
    p.wave = ease(p.wave, !p.locked && ((hot && gardenView) || env > 0.25) ? 1 : 0, 200);
    p.look = ease(p.look, env > 0.12 && !hot ? 1 : 0, 240);
    // Everyone at full strength, the others stepping back from one pointed
    // at; in a person's view the others faded round them
    const aGoal = gardenView ? (gardenHot && !hot ? 0.6 : 1) : p === front ? 1 : hot ? 0.62 : 0.32;
    p.alpha = ease(p.alpha, aGoal, 180);
    // Greying over a quarter second; an unlock fills in its own way
    if (!p.unlockT0) p.grey = ease(p.grey, p.locked ? 1 : 0, 250);
    else if (now - p.unlockT0 > UNLOCK_MS) { p.unlockT0 = null; p.grey = 0; }
    if (p.tw || Math.abs(rGoal - p.r) > 0.2 || p.stride > 0.01 || Math.abs(p.hov - (lifts ? 1 : 0)) > 0.01 || Math.abs(p.alpha - aGoal) > 0.01 || p.wave > 0.01 || p.look > 0.01 || p.bk >= 0 || (p.lockT0 && now - p.lockT0 < LOCK_MS) || p.unlockT0 || (p.shakeT0 && now - p.shakeT0 < SHAKE_MS) || now - p.born < RISE_MS) busy = true;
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
  // Turned towards the viewer a moment while beckoning. Seen from where the
  // lens is: from behind once it has gone round behind them
  const lk = p.look ?? 0, rel = p.a - (lensA ?? 0), back = lerp(Math.cos(rel), -1, lk), side = Math.sin(rel) * (1 - lk);
  const t = now / 1000, seed = p.seed % 1000;
  const breathe = reduceMotion ? 0 : Math.sin(t * (TAU / (3.9 + (seed % 7) * 0.12)) + seed) * 0.009 * h;
  const bob = p.stride * Math.abs(Math.sin((p.walk / (h * 0.36)) * Math.PI)) * 0.045 * h;
  const lift = p.hov * 0.075 * h;
  // A small hop when colour has come in
  const u = p.unlockT0 ? (now - p.unlockT0) / UNLOCK_MS : 1, hop = u > 0.62 && u < 1 ? Math.sin(((u - 0.62) / 0.38) * Math.PI) * 0.16 * h : 0;
  // The shadow stays on the lawn and shrinks a little as they leave it
  const up = lift + bob + hop;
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
  const fill = p.unlockT0 ? easeInOutCubic(clamp(u / 0.7, 0, 1)) : null;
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
  // The padlock over the head of one who needs a sign-in, springing off
  // when the sign-in gets in
  if (lock && locking) padlock(p, h, now, u2);
  ctx.restore();
}
function personColours(p) {
  const coat = rgbOf(COATS[p.slot % COATS.length]);
  return { coat, coatLit: toneOf(coat, 0.2), coatShade: toneOf(coat, -0.22), trousers: rgbOf("trousers"), shoe: rgbOf("shoe"), skin: rgbOf("skin"), skinShade: toneOf(rgbOf("skin"), -0.14), hair: rgbOf(HAIRS[(p.seed >>> 3) % HAIRS.length]) };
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
    // Hanging, a little out from the hip; raised, about the shoulder, waving
    const a = raise * (2.45 + Math.sin(t * 9.5 + seed) * 0.32 * raise), dx = Math.sign(sx);
    const hx = X(sx) + dx * Math.sin(a) * h * 0.3 + dx * (1 - raise) * h * 0.035 * wide, hy = shoulderY - Math.cos(a) * h * 0.3;
    ctx.strokeStyle = rgbCss(lit ? c.coatLit : c.coatShade); ctx.lineWidth = h * 0.078;
    ctx.beginPath(); ctx.moveTo(X(sx * 0.9), shoulderY); ctx.lineTo(hx, hy); ctx.stroke();
    ctx.fillStyle = rgbCss(c.skin);
    ctx.beginPath(); ctx.arc(hx, hy, h * 0.036, 0, TAU); ctx.fill();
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
  // The arm in the light, in front of the coat: the one that waves
  arm(0.165, !flat, wave);
  // Neck and head; the head turns a touch now and then
  const turn = Math.sin(t * 0.37 + seed) * 0.012 * h, hx = turn - side * h * 0.008, hy = Y(0.895) + by, hr = h * 0.098;
  ctx.fillStyle = rgbCss(c.skinShade); ctx.fillRect(-h * 0.03, Y(0.8) + by, h * 0.06, h * 0.06);
  ctx.fillStyle = rgbCss(c.skin);
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, TAU); ctx.fill();
  // Hair over the back of the head: all of it seen from behind, the crown
  // seen from the front, the back half in profile
  ctx.save();
  ctx.beginPath(); ctx.arc(hx, hy, hr * 1.04, 0, TAU); ctx.clip();
  ctx.fillStyle = rgbCss(c.hair);
  const hairX = hx + side * hr * 0.55 * (1 - Math.abs(back) * 0.6), hairY = hy + hr * (back < 0 ? 0.62 : 0.15) * (1 - back) * 0.9;
  ctx.beginPath(); ctx.arc(hairX, hairY + (back > 0 ? -hr * 0.12 * back : 0), hr * (back > 0 ? 1.08 : 1), 0, TAU); ctx.fill();
  if (!flat) {
    ctx.fillStyle = rgbCss(toneOf(c.hair, 0.25), 0.55);
    ctx.beginPath(); ctx.arc(hx + hr * 0.38, hy + hr * 0.42, hr * 0.42, 0, TAU); ctx.fill();
  }
  ctx.restore();
  if (flat) { ctx.strokeStyle = col("silhouetteEdge"); ctx.lineWidth = h * 0.014; ctx.beginPath(); ctx.arc(hx, hy, hr, 0, TAU); ctx.stroke(); }
}
// The padlock: an ochre body, a metal shackle, an ink keyhole. It shakes
// when clicked; at k above 0 it springs open and floats off, fading
function padlock(p, h, now, k) {
  const shake = p.shakeT0 && now - p.shakeT0 < SHAKE_MS ? Math.sin(((now - p.shakeT0) / SHAKE_MS) * Math.PI * 6) * 0.28 * (1 - (now - p.shakeT0) / SHAKE_MS) : 0;
  // Breathing with the person under it, a slow float
  const float = reduceMotion ? 0 : Math.sin(now / 900 + p.seed) * h * 0.012;
  // Beckoning, it bobs up and back, and catches the light
  const glint = beckonEnv(p.bk ?? -1);
  // Coming to need a sign-in, it drops onto them from above and bounces
  const fall = p.lockT0 && now - p.lockT0 < LOCK_MS ? (now - p.lockT0) / LOCK_MS : 1, drop = (1 - easeOutBounce(fall)) * h * 0.7;
  const w = h * 0.17, bh = h * 0.135, y0 = h * 1.12 + float + k * h * 0.45 + drop + Math.sin(Math.PI * clamp((p.bk ?? 0) * 2, 0, 1)) * glint * h * 0.09;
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
  ctx.fillStyle = `rgba(255,250,232,${(0.35 + glint * 0.45).toFixed(3)})`;
  roundRect(w * 0.12, -bh / 2 + bh * 0.15, w * 0.3, bh * 0.7, r * 0.6); ctx.fill();
  ctx.fillStyle = col("tapeInk");
  ctx.beginPath(); ctx.arc(0, bh * 0.08, h * 0.02, 0, TAU); ctx.fill();
  ctx.fillRect(-h * 0.008, -bh * 0.28, h * 0.016, bh * 0.36);
  ctx.restore();
}
// ---------- An invitation -------------------------------------------------------------------------
// Until someone has been chosen once in this browser, the people say they
// can be. Once the garden has grown, each in turn round the ring, from the
// one in front, a ring of light opens on the lawn under them and they turn
// to the viewer and wave (one who needs a sign-in has their padlock glint),
// and again every few seconds while the pointer is on no one. A line under
// the lawn says it in words. Under the pointer, the grass under someone
// glows and a band of light runs from them to the tree: what they look at.
// Once someone is chosen, none of it plays again, but the glow and the band.
const MET_KEY = "vibegarden:met", BECKON_GAP = 650, BECKON_LEN = 1500, BECKON_EVERY = 11000, BECKON_REST = 3500;
let met = (() => { try { return localStorage.getItem(MET_KEY) === "1"; } catch { return false; } })();
let beckonQuiet = 0;
function meet() {
  if (met) return;
  met = true;
  try { localStorage.setItem(MET_KEY, "1"); } catch {}
  for (const p of garden?.people ?? []) p.bk = -1;
  positionHint();
}
// Where this person is in the invitation now: 0 to 1 while it is theirs,
// else -1
function beckonOf(p, now) {
  const g = garden;
  if (met || !gardenView || reduceMotion || !g || sheet) return -1;
  const base = Math.max(Math.max(...g.people.map((q) => q.born)) + RISE_MS + 900, beckonQuiet + BECKON_REST);
  if (now < base) return -1;
  const front = frontPerson(), order = g.people.slice().sort((a, b) => ((a.a - front.a + TAU) % TAU) - ((b.a - front.a + TAU) % TAU)).indexOf(p);
  const t = ((now - base) % BECKON_EVERY) - order * BECKON_GAP;
  return t >= 0 && t <= BECKON_LEN ? t / BECKON_LEN : -1;
}
const beckonEnv = (u) => (u < 0 ? 0 : Math.sin(Math.PI * Math.min(1, u * 1.6)) * (u < 0.62 ? 1 : 1 - (u - 0.62) / 0.38));
// On the lawn, under everyone, before anyone is drawn: the rings of light,
// the glow under someone pointed at, and their band of light to the tree
function drawBeckons(now) {
  const g = garden, h = g.h;
  ctx.save();
  worldTransform();
  for (const p of g.people) {
    const glow = Math.max(p.hov * (gardenView ? 1 : 0.6), beckonEnv(p.bk));
    if (glow < 0.01 && p.bk < 0) continue;
    const r = p.r ?? g.R, rel = p.a - (lensA ?? 0), P = { x: Math.sin(rel) * r, y: -Math.cos(rel) * r };
    ctx.save();
    ctx.globalAlpha *= p.alpha * peopleK;
    ctx.scale(1, ISO);
    // The band of light from them to the tree's foot
    if (p.hov > 0.01 && gardenView) {
      const d = Math.hypot(P.x, P.y) || 1, ux = -P.x / d, uy = -P.y / d, nx = -uy, ny = ux, w = Math.min(h * 1.1, d * 0.4);
      const a = { x: P.x + ux * h * 0.18, y: P.y + uy * h * 0.18 }, b = { x: ux * h * 0.3, y: uy * h * 0.3 };
      const band = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
      band.addColorStop(0, col("beckon", 0.42 * p.hov)); band.addColorStop(1, col("beckon", 0));
      ctx.fillStyle = band;
      ctx.beginPath();
      ctx.moveTo(a.x + nx * h * 0.12, a.y + ny * h * 0.12);
      ctx.lineTo(b.x + nx * w, b.y + ny * w);
      ctx.lineTo(b.x - nx * w, b.y - ny * w);
      ctx.lineTo(a.x - nx * h * 0.12, a.y - ny * h * 0.12);
      ctx.closePath(); ctx.fill();
    }
    // The glow on the grass under them
    if (glow > 0.01) {
      const halo = ctx.createRadialGradient(P.x, P.y, 0, P.x, P.y, h * 0.5);
      halo.addColorStop(0, col("beckon", 0.55 * glow)); halo.addColorStop(0.6, col("beckon", 0.22 * glow)); halo.addColorStop(1, col("beckon", 0));
      ctx.fillStyle = halo;
      ctx.beginPath(); ctx.arc(P.x, P.y, h * 0.5, 0, TAU); ctx.fill();
    }
    // Two rings of light opening outwards, one after the other
    if (p.bk >= 0) {
      ctx.lineWidth = h * 0.035;
      for (const lag of [0, 0.28]) {
        const u = clamp((p.bk - lag) / 0.72, 0, 1);
        if (u <= 0 || u >= 1) continue;
        ctx.strokeStyle = col("beckon", 0.8 * (1 - u) * Math.min(1, u * 5));
        ctx.beginPath(); ctx.arc(P.x, P.y, h * (0.28 + 0.62 * easeOutCubic(u)), 0, TAU); ctx.stroke();
      }
    }
    ctx.restore();
  }
  ctx.restore();
}
// The line under the lawn that says what a click does, until someone is
// chosen; under the lowest plank where one reaches below the lawn
const COARSE = matchMedia("(pointer: coarse)").matches;
const gardenHint = (() => {
  const p = el("p", "garden-hint");
  p.setAttribute("aria-hidden", "true");
  p.innerHTML = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M4 2.5v10l2.6-2.4 1.8 4 1.7-.8-1.8-3.9H12z" fill="currentColor"/></svg>';
  p.append(document.createTextNode(COARSE ? "Tap someone to see the app as they see it" : "Click someone to see the app as they see it"));
  stage.append(p);
  return p;
})();
function positionHint(bottom = 0) {
  const on = !!garden && gardenView && !met;
  gardenHint.classList.toggle("on", on && performance.now() > Math.max(...(garden?.people ?? []).map((q) => q.born ?? Infinity)) + RISE_MS);
  if (!on) return;
  const q = toScreen(0, -garden.lawnR * ISO - garden.thick * 1.3);
  gardenHint.style.transform = `translate(${q.x.toFixed(1)}px,${Math.max(q.y + 12, bottom + 10).toFixed(1)}px) translateX(-50%)`;
}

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
// pointer, a line under it says what a click does. Round everyone every
// plank shows; in a person's view only the plank of someone the pointer is
// over (viewer.css). Built again only when the people change, so a
// snapshot keeps focus
function renderSigns() {
  const box = $("signs");
  const key = garden ? JSON.stringify(garden.people.map((p) => [p.user, p.role, p.state, p.label, p.locked, p.blocked])) : "";
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    const focused = box.contains(document.activeElement) ? document.activeElement.dataset.user : null;
    box.replaceChildren();
    for (const p of garden?.people ?? []) {
      const b = el("button", `sign person${p.locked ? " locked" : ""}${p.blocked ? " blocked" : ""}`);
      b.append(el("span", "sign-who", p.user), el("span", "sign-state", p.locked ? "Sign in" : p.blocked ? `${p.state} (couldn’t get in)` : p.state));
      if (!p.locked) b.append(el("span", "sign-go", `${COARSE ? "Tap" : "Click"} to see the app as ${p.user}`));
      b.type = "button";
      b.dataset.role = p.role;
      b.dataset.user = p.user;
      b.setAttribute("aria-label", p.locked ? `${p.user}: sign in to see the app as ${p.user}` : `${p.user} · ${p.state}: see the app as ${p.user}`);
      b.title = p.locked ? `Sign in to see the app as ${p.user}` : `See the app as ${p.user}`;
      if (p.blocked && !p.locked) b.title = "Pending: couldn’t get in";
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
  if (!garden) { positionHint(); return; }
  let bottom = 0;
  for (const s of $("signs").children) {
    const p = garden.people.find((q) => q.user === s.dataset.user);
    if (!p) continue;
    // The person whose view is open: a click on them changes nothing
    s.classList.toggle("here", hereOnly(p));
    const at = ringAt(p.a, p.r ?? garden.R), q = toScreen(at.x, at.y - garden.h * 0.04);
    s.style.transform = `translate(${q.x.toFixed(1)}px,${(q.y + 4).toFixed(1)}px) translateX(-50%)`;
    // A plank near the middle, where the line goes, keeps it below
    if (Math.abs(q.x - toScreen(0, 0).x) < 160) bottom = Math.max(bottom, q.y + 4 + s.offsetHeight);
  }
  positionHint(bottom);
}
