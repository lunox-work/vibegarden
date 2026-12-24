// ---------- Christmas: a star, lights and a little snow ----------------------------------------
// Through the season (December to Twelfth Night, 6 January, by this
// computer's clock) the tree is a fir (fir.js) and wears three things and no
// more: a gold star on its point, small warm lights among the needles, and a
// few flakes falling behind everything. Decoration only: never hit, no words,
// and nothing that could be read as a mark. So no baubles (a page's node is
// a circle), no garlands (a line is a route), and no red but Santa's coat. The lights lie
// under the lines, nodes and labels and keep clear of the nodes.
// The switch in the footer, whose knob is the star, takes it all off and puts it back; the choice is
// kept for every garden in this browser. VIBEGARDEN_CHRISTMAS=0
// keeps the season away and 1 has it all year (src/render.mjs), for tests and
// previews. Out of season there is no switch and nothing here draws
const FESTIVE_KEY = "vibegarden:christmas", FESTIVE_MS = 600;
const inSeason = (d = new Date()) => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6);
const festiveButton = $("festive"), season = CHRISTMAS === "1" || (CHRISTMAS !== "0" && inSeason());
let festive = season && (() => { try { return localStorage.getItem(FESTIVE_KEY) !== "off"; } catch { return true; } })();
// How far each has come in, 0 to 1: the snow, and with it what the people
// wear (dressedUp); and the lights, which go while Traffic is on, whose marks
// glow too
let snowK = festive ? 1 : 0, lightsK = 0, festiveT = 0;

function syncFestive() {
  festiveButton.hidden = !season;
  app.toggleAttribute("data-season", season);
  festiveButton.setAttribute("aria-checked", String(festive));
  festiveButton.title = festive ? "Turn Christmas off" : "Turn Christmas on";
}
festiveButton.addEventListener("click", () => {
  festive = !festive;
  try { localStorage.setItem(FESTIVE_KEY, festive ? "on" : "off"); } catch {}
  syncFestive();
  // The tree moves into its other shape, as it does into a new snapshot's
  const from = reshapeFx?.last ?? model;
  if (from && !from.empty) refreshRole({ from, camFrom: { ...cam }, moved: false, growing: false, grew: growStart, rolesChanged: false });
  markWho();
  treeNeedsPaint = true;
});
syncFestive();

// Moves them on, once a frame; true while any is coming or going
function festiveTick(now) {
  if (!season) return false;
  const dt = festiveT ? Math.min(now - festiveT, 100) : 16, was = snowK + lightsK;
  festiveT = now;
  const ease = (v, on) => (reduceMotion ? +on : clamp(v + (on ? dt : -dt) / FESTIVE_MS, 0, 1));
  snowK = ease(snowK, festive);
  lightsK = ease(lightsK, festive && !trafficOn);
  return snowK + lightsK !== was;
}

// Snow, first of all, so the tree, the lawn and every label are in front of
// it. Where a flake is follows from the time alone. None with reduced
// motion: snow hanging still in the air reads as dust
function drawSnow(now) {
  if (!snowK || reduceMotion || mode !== "tree") return;
  const count = Math.round(clamp((W * H) / 24000, 14, 44)), t = now / 1000;
  const flake = softDot("snow");
  for (let i = 0; i < count; i++) {
    const rnd = mulberry32(i * 7919 + 17), depth = rnd(), x0 = rnd(), y0 = rnd(), own = rnd();
    const y = ((y0 + (t * (9 + 15 * depth)) / H) % 1) * (H + 20) - 10;
    const x = ((x0 + (t * (1.5 + 3 * own)) / W) % 1) * (W + 40) - 20 + Math.sin(t * (0.25 + 0.3 * own) + i) * 12;
    ctx.globalAlpha = snowK * (0.4 + 0.6 * depth) * smooth(-10, 50, y) * (1 - smooth(H - 90, H, y));
    const r = 2 + 3 * depth;
    ctx.drawImage(flake, x - r, y - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
}

// A page's lights: a few of its sprigs, spread along it, the same each time.
// Fewer to a page the more pages there are, so a big tree glitters no more
// than a small one
const LIGHTS = 46, LIGHT_CLEAR = 13;
function lightsOf(n, F) {
  const c = crownOf(n);
  if (c.lights) return c.lights;
  const rnd = mulberry32(hash(`${n.page.path}:lights`)), leafy = (leafHost ?? model).branches.filter((b) => pictured(b.page)).length || 1;
  // Half of them on the skirts, which are Home's
  const each = LIGHTS / 2 / leafy, count = n === model.root ? LIGHTS / 2 : Math.min(3, Math.floor(each) + (rnd() < each % 1 ? 1 : 0));
  const clear = (p) => model.branches.every((b) => Math.hypot(b.pos.x - p.x, b.pos.y - p.y) > LIGHT_CLEAR * F);
  c.lights = [];
  for (let i = 0; i < count; i++) {
    const at = Math.floor(((i + rnd()) / count) * c.sprigs.length), sprig = c.sprigs[at], own = rnd();
    if (sprig && clear(sprig.to)) c.lights.push({ sprig, own });
  }
  return c.lights;
}
// A soft round of a palette colour, drawn once for each blend of day and
// night: a light's glow, a flake
const softDots = new Map();
function softDot(name) {
  const had = softDots.get(name);
  if (had?.v === paletteV) return had.art;
  const art = had?.art ?? document.createElement("canvas"), g = art.getContext("2d");
  art.width = art.height = 64;
  const halo = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [t, a] of [[0, 1], [0.25, 0.55], [0.55, 0.16], [1, 0]]) halo.addColorStop(t, col(name, a));
  g.fillStyle = halo; g.fillRect(0, 0, 64, 64);
  softDots.set(name, { v: paletteV, art });
  return art;
}

// The lights and the star, over the leaves and under the lines and nodes.
// growth: a tree going under or coming up (nursery.js), whose leaves say how
// much of them shows
function drawFestive(now, growth) {
  if (!lightsK && !model.fir) return;
  // The open plot's young trees and what lies on the ground go undressed
  const standing = model.branches.filter((n) => n.segment && !groundRootOf(n));
  if (!standing.length) return;
  const F = crownScale(model), glow = softDot("lightGlow"), core = Math.max(1.7 * F, crownLight(model).r * 0.0035), R = core * 5.3;
  const shows = (n) => crownAlpha(n) * (growth?.get(n)?.leaves ?? 1);
  if (lightsK) for (const n of standing) {
    const a = lightsK * shows(n) * smooth(0.5, 1, n.leafG ?? 0);
    if (a <= 0.02) continue;
    for (const { sprig, own } of lightsOf(n, F)) {
      // Where the air has its sprig (sway.js), or at rest
      const x = n.sway ? sprig.at_[4] : sprig.to.x, y = n.sway ? sprig.at_[5] : sprig.to.y;
      // Its glow brightens and dims slowly, in its own time
      const lit = reduceMotion ? 0.85 : 0.78 + 0.22 * Math.sin((now / 1000) * (0.7 + 0.7 * own) + own * TAU);
      ctx.globalAlpha = a * lit;
      ctx.drawImage(glow, x - R, y - R, R * 2, R * 2);
      ctx.globalAlpha = a;
      ctx.fillStyle = col("lightCore");
      ctx.beginPath(); ctx.arc(x, y, core, 0, TAU); ctx.fill();
    }
  }
  if (model.fir) drawStar(F, glow, growth);
  ctx.globalAlpha = 1;
}

// The star, a part of the fir's point: its size is the tree's own, whatever
// the zoom; it opens as the needles under it do, and mutes and stands still
// with them (the skirts, leaves.js), so it never moves apart from the tree
function drawStar(F, glow, growth) {
  const n = model.root, open = clamp((Math.min(n.leafG ?? 0, growth?.get(n)?.leaves ?? 1) - 0.7) / 0.3, 0, 1);
  const R = Math.max(13 * F, crownLight(model).r * 0.03), p = { x: 0, y: model.fir.apex + R * 0.28 };
  const r = R * leafOpen(open), a = clamp(open * 3, 0, 1) * crownAlpha(n);
  if (!open || r <= 0 || a <= 0.02) return;
  ctx.globalAlpha = a * 0.7;
  ctx.drawImage(glow, p.x - r * 2.4, p.y - r * 2.4, r * 4.8, r * 4.8);
  // Five points, each folded down its middle: the side to the sun is lit
  ctx.globalAlpha = a;
  const at = (i) => { const w = TAU / 4 + (i * TAU) / 10, l = i % 2 ? r * 0.46 : r; return [p.x + Math.cos(w) * l, p.y + Math.sin(w) * l]; };
  const whole = new Path2D(), shade = new Path2D();
  for (let i = 0; i < 10; i++) whole[i ? "lineTo" : "moveTo"](...at(i));
  whole.closePath();
  for (let i = 0; i < 10; i += 2) { shade.moveTo(p.x, p.y); shade.lineTo(...at(i)); shade.lineTo(...at(i + 1)); shade.closePath(); }
  ctx.lineJoin = "round"; ctx.lineWidth = r * 0.16;
  ctx.fillStyle = ctx.strokeStyle = col("star");
  ctx.stroke(whole); ctx.fill(whole);
  ctx.fillStyle = col("starShade"); ctx.fill(shade);
}

// ---------- What the people wear ----------------------------------------------------------------
// The people round the tree (people.js) dress for it: the second user, whom
// every garden with people has, usually Member, is Santa; the third an elf;
// the rest are in winter hats, antlers or earmuffs, scarves, mittens and
// boots. All but Santa keep their own coat's colour, which is how the menu
// marks them (shell.js). A person's view, places and padlock are as ever,
// and one who needs a sign-in is dressed too, in grey. They change with a
// small hop as the tree changes shape
const COSTUMES = ["bobble", "santa", "elf", "antlers", "muffs"];
const dressedUp = () => snowK > 0.5;
const costumeOf = (p) => (p.slot > 4 && p.slot % 5 === 1 ? "bobble" : COSTUMES[p.slot % 5]);
// on: as they stand now, or, for the menu's marks, as the switch says
const coatOf = (p, on = dressedUp()) => (on && costumeOf(p) === "santa" ? "santa" : COATS[p.slot % COATS.length]);
const costumeHop = (h) => (reduceMotion || snowK <= 0 || snowK >= 1 ? 0 : Math.sin(snowK * Math.PI) * 0.13 * h);
const KNITS = ["knit0", "knit1", "knit2"];
// The colours of what they wear, all greys on one who needs a sign-in
function costumeColours(p, grey) {
  const c = rgbOf("silhouette"), of = (name, k) => (grey ? toneOf(c, k) : rgbOf(name));
  const knit = of(KNITS[p.slot % 3], 0.14);
  return { kind: costumeOf(p), fur: of("fur", 0.3), boot: of("boot", -0.16), knit, knitShade: toneOf(knit, -0.16), gold: of("star", 0.2), antler: of("antler", -0.06), nose: of("santa", -0.1) };
}

// Under the coat: boots with a cuff over each foot (foot: where it is)
function drawBoots(w, h, feet) {
  for (const [x, dx] of feet) {
    ctx.strokeStyle = ctx.fillStyle = rgbCss(w.boot); ctx.lineWidth = h * 0.108;
    ctx.beginPath(); ctx.moveTo(x, h * 0.055); ctx.lineTo(x, h * 0.17); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(x + dx * h * 0.012, h * 0.034, h * 0.076, h * 0.042, 0, 0, TAU); ctx.fill();
    if (w.kind === "elf") {
      // Toes that curl up, with a bell on each
      ctx.lineWidth = h * 0.03;
      ctx.beginPath(); ctx.moveTo(x + dx * h * 0.05, h * 0.025); ctx.quadraticCurveTo(x + dx * h * 0.13, h * 0.015, x + dx * h * 0.12, h * 0.075); ctx.stroke();
      ctx.fillStyle = rgbCss(w.gold); ctx.beginPath(); ctx.arc(x + dx * h * 0.12, h * 0.085, h * 0.017, 0, TAU); ctx.fill();
    }
    ctx.strokeStyle = rgbCss(w.kind === "santa" ? w.fur : w.knit); ctx.lineWidth = h * 0.042;
    ctx.beginPath(); ctx.moveTo(x - h * 0.044, h * 0.2); ctx.lineTo(x + h * 0.044, h * 0.2); ctx.stroke();
  }
}
// On the coat: Santa's fur and belt, an elf's belt and a hem in points
function drawTrim(w, { h, X, Y, by, side, front }) {
  if (w.kind !== "santa" && w.kind !== "elf") return;
  const santa = w.kind === "santa";
  if (santa) {
    ctx.strokeStyle = rgbCss(w.fur); ctx.lineWidth = h * 0.052;
    ctx.beginPath(); ctx.moveTo(X(-0.158), Y(0.395)); ctx.quadraticCurveTo(0, Y(0.37), X(0.158), Y(0.395)); ctx.stroke();
    if (front > 0.05) { ctx.lineWidth = h * 0.036; ctx.beginPath(); ctx.moveTo(-side * h * 0.05, Y(0.8) + by); ctx.lineTo(-side * h * 0.05, Y(0.4)); ctx.stroke(); }
  }
  ctx.strokeStyle = rgbCss(w.boot); ctx.lineWidth = h * 0.044; ctx.lineCap = "butt";
  ctx.beginPath(); ctx.moveTo(X(-0.151), Y(0.565) + by * 0.5); ctx.lineTo(X(0.151), Y(0.565) + by * 0.5); ctx.stroke();
  ctx.lineCap = "round";
  if (front > 0.05) { ctx.strokeStyle = rgbCss(w.gold); ctx.lineWidth = h * 0.014; ctx.strokeRect(-side * h * 0.05 - h * 0.03, Y(0.541) + by * 0.5, h * 0.06, h * 0.048); }
}
// On and round the head, last: a beard or a scarf, then the hat
function drawHeadwear(w, coat, { h, hx, hy, hr, by, side, front, rear, t, seed }) {
  const air = reduceMotion ? 0 : Math.sin(t * 1.3 + seed) * 0.5 + 0.5, turned = 1 - Math.max(front, rear), face = -Math.sign(side) * turned;
  if (w.kind === "santa") {
    // A full beard, seen from the front and the side
    if (front > 0.05 || turned > 0.4) {
      ctx.fillStyle = rgbCss(w.fur);
      ctx.beginPath();
      ctx.moveTo(hx + face * hr * 0.35 - hr * 0.95, hy - hr * 0.02);
      ctx.bezierCurveTo(hx + face * hr * 0.4 - hr * 1.05, hy - hr * 1.3, hx + face * hr * 0.5 - hr * 0.3, hy - hr * 1.75, hx + face * hr * 0.5, hy - hr * 1.8);
      ctx.bezierCurveTo(hx + face * hr * 0.5 + hr * 0.3, hy - hr * 1.75, hx + face * hr * 0.4 + hr * 1.05, hy - hr * 1.3, hx + face * hr * 0.35 + hr * 0.95, hy - hr * 0.02);
      ctx.quadraticCurveTo(hx + face * hr * 0.5, hy - hr * 0.62, hx + face * hr * 0.35 - hr * 0.95, hy - hr * 0.02);
      ctx.fill();
    }
  } else {
    // A scarf, its end stirring in the air
    const y = h * 0.806 + by, s = seed % 2 ? 1 : -1, x = s * h * 0.055;
    ctx.strokeStyle = rgbCss(w.knitShade); ctx.lineWidth = h * 0.058; ctx.lineCap = "butt";
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + s * h * 0.01, y - h * 0.08, x + s * h * (0.012 + 0.02 * air), y - h * 0.17); ctx.stroke();
    ctx.strokeStyle = rgbCss(w.knit); ctx.lineWidth = h * 0.062; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(-h * 0.068, y + h * 0.006); ctx.quadraticCurveTo(0, y - h * 0.018, h * 0.068, y + h * 0.006); ctx.stroke();
  }
  const dot = (x, y, r, c) => { ctx.fillStyle = rgbCss(c); ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); };
  const band = (y, c, wide = hr * 0.42) => { ctx.strokeStyle = rgbCss(c); ctx.lineWidth = wide; ctx.beginPath(); ctx.moveTo(hx - hr * 0.98, y); ctx.quadraticCurveTo(hx, y + hr * 0.16 * (rear - front), hx + hr * 0.98, y); ctx.stroke(); };
  const brim = hy + hr * 0.42;
  if (w.kind === "santa") {
    // Falling over to one side, with its bobble
    const s = side > 0.2 ? 1 : -1, tx = hx + s * hr * (1.5 + 0.12 * air), ty = hy + hr * (0.75 + 0.1 * air);
    ctx.fillStyle = rgbCss(coat.main);
    ctx.beginPath(); ctx.moveTo(hx - s * hr * 1.02, brim); ctx.bezierCurveTo(hx - s * hr * 0.85, hy + hr * 1.75, hx + s * hr * 0.75, hy + hr * 2.35, tx, ty); ctx.quadraticCurveTo(hx + s * hr * 0.95, hy + hr * 1.25, hx + s * hr * 1.02, brim); ctx.closePath(); ctx.fill();
    band(brim, w.fur); dot(tx, ty, hr * 0.3, w.fur);
  } else if (w.kind === "elf") {
    // Pointed ears under a pointed hat with a bell
    for (const s of [-1, 1]) { ctx.fillStyle = rgbCss(coat.skin); ctx.beginPath(); ctx.moveTo(hx + s * hr * 0.85, hy + hr * 0.3); ctx.lineTo(hx + s * hr * 1.6, hy + hr * 0.42); ctx.lineTo(hx + s * hr * 0.9, hy - hr * 0.25); ctx.closePath(); ctx.fill(); }
    const tx = hx + hr * (0.42 + 0.08 * air), ty = hy + hr * 2.35;
    ctx.fillStyle = rgbCss(coat.main);
    ctx.beginPath(); ctx.moveTo(hx - hr * 1.02, brim); ctx.quadraticCurveTo(hx - hr * 0.5, hy + hr * 1.6, tx, ty); ctx.quadraticCurveTo(hx + hr * 0.75, hy + hr * 1.4, hx + hr * 1.02, brim); ctx.closePath(); ctx.fill();
    band(brim, w.knit, hr * 0.34); dot(tx, ty, hr * 0.2, w.gold);
  } else if (w.kind === "bobble") {
    ctx.fillStyle = rgbCss(w.knit);
    ctx.beginPath(); ctx.moveTo(hx - hr * 1.06, brim); ctx.bezierCurveTo(hx - hr * 1.02, hy + hr * 1.65, hx + hr * 1.02, hy + hr * 1.65, hx + hr * 1.06, brim); ctx.closePath(); ctx.fill();
    band(brim, w.knitShade); dot(hx, hy + hr * 1.46, hr * 0.32, w.fur);
  } else if (w.kind === "antlers") {
    ctx.strokeStyle = rgbCss(w.antler); ctx.lineWidth = hr * 0.2;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(hx + s * hr * 0.45, hy + hr * 0.95); ctx.quadraticCurveTo(hx + s * hr * 0.75, hy + hr * 1.5, hx + s * hr * 1.15, hy + hr * 2.1);
      ctx.moveTo(hx + s * hr * 0.7, hy + hr * 1.42); ctx.lineTo(hx + s * hr * 1.3, hy + hr * 1.5); ctx.moveTo(hx + s * hr * 0.88, hy + hr * 1.7); ctx.lineTo(hx + s * hr * 0.6, hy + hr * 2.15); ctx.stroke();
    }
    ctx.strokeStyle = rgbCss(w.knit); ctx.lineWidth = hr * 0.22; ctx.beginPath(); ctx.arc(hx, hy, hr * 1.06, 0.35, Math.PI - 0.35); ctx.stroke();
    if (rear < 0.3) dot(hx + face * hr * 0.8, hy - hr * 0.12, hr * 0.2, w.nose);
  } else {
    ctx.strokeStyle = rgbCss(w.knitShade); ctx.lineWidth = hr * 0.18; ctx.beginPath(); ctx.arc(hx, hy, hr * 1.14, 0.1, Math.PI - 0.1); ctx.stroke();
    for (const s of [-1, 1]) dot(hx + s * hr * 1.04, hy + hr * 0.02, hr * 0.4, w.knit);
  }
}

// At Christmas a plot's seedlings are one present on the grass where they
// stood (the bed's earth is not drawn then: drawBed, ground.js): a wrapped
// box seen from its corner and a little above, a square of its floor for
// each seedling (one, two or three in a row, four as two by two, and so on),
// under a lid, a ribbon round it both ways and a bow on top, in one of a few
// papers, none of them pale. open, 0 to 1, as its plot opens (nursery.js):
// the lid is tossed off and the box falls away, for the young trees to grow
// out of where it stood
const GIFT_WRAPS = [["gift0", "knit0"], ["gift1", "knit1"], ["gift2", "knit1"], ["gift3", "knit0"]];
// The presents of tree m: { key, fs, lead, at, cols, rows, unit }, the
// farthest first. lead: its seedling nearest the front, which says when it
// is drawn
function giftsOf(m) {
  if (m.gifts) return m.gifts;
  const by = new Map(), tallOf = (k) => Math.hypot(k.pos.x - k.lie.foot.x, k.pos.y - k.lie.foot.y);
  for (const k of m.ground) {
    if (k.lie?.kind !== "sapling") continue;
    const key = k.lie.bed?.group ?? k.page.id;
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(k);
  }
  const unit = Math.max(0, ...[...by.values()].flat().map(tallOf)) * 0.78;
  m.gifts = [...by].map(([key, fs]) => {
    const n = fs.length, rows = n < 4 ? 1 : n < 9 ? 2 : 3;
    return { key, fs, lead: fs.reduce((a, b) => (b.lie.foot.y < a.lie.foot.y ? b : a)), at: { x: fs.reduce((t, k) => t + k.lie.foot.x, 0) / n, y: fs.reduce((t, k) => t + k.lie.foot.y, 0) / n }, cols: Math.ceil(n / rows), rows, unit };
  }).sort((a, b) => b.at.y - a.at.y);
  return m.gifts;
}
// How a step along either side of a present's floor lies on the page
const GIFT_CX = 0.8, GIFT_CY = 0.44;
const giftTall = (gift) => gift.unit * (0.92 + ((hash(`gift:${gift.key}`) >> 4) % 3) * 0.1);
// A present's outline on the lawn, in the tree's own measures: its two near
// sides and its top. The pointer takes the present there, and it glows there
function giftOutline(gift) {
  const la = gift.unit * gift.cols, lb = gift.unit * gift.rows, h = giftTall(gift);
  const x = gift.at.x - GIFT_CX * (la - lb) / 2, y = gift.at.y - GIFT_CY * (la + lb) / 2, ax = GIFT_CX * la, ay = GIFT_CY * la, bx = -GIFT_CX * lb, by = GIFT_CY * lb;
  return [[x, y], [x + ax, y + ay], [x + ax, y + ay + h], [x + ax + bx, y + ay + by + h], [x + bx, y + by + h], [x + bx, y + by]];
}
// The present under a point of the tree's own measures, the nearest first: its plot's key, or null
function giftAt(m, w) {
  for (const gift of [...giftsOf(m)].reverse()) {
    const p = giftOutline(gift);
    let inside = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > w.y) !== (p[j][1] > w.y) && w.x < ((p[j][0] - p[i][0]) * (w.y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) inside = !inside;
    if (inside) return gift.key;
  }
  return null;
}
function drawPresent(gift, g, px, now, open = 0) {
  if (!g || !gift.unit) return;
  const up = smooth(0, 1, g), seed = hash(`gift:${gift.key}`), [wrap, band] = GIFT_WRAPS[seed % GIFT_WRAPS.length];
  // Its height and its lid's
  const u = gift.unit, cx = GIFT_CX, cy = GIFT_CY, tall = giftTall(gift), lid = tall * 0.28;
  const was = ctx.globalAlpha * Math.min(1, up * 1.6), gone = smooth(0.3, 0.85, open), off = smooth(0, 0.7, open), lean = seed % 2 ? 1 : -1;
  const quad = (fill, ...p) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.moveTo(p[0], p[1]); for (let i = 2; i < 8; i += 2) ctx.lineTo(p[i], p[i + 1]); ctx.closePath(); ctx.fill(); };
  // A box from its near corner (x, y): la along its right side, lb along
  // its left, hh tall. Its left side in shade, its right lit, its top the
  // lightest, the ribbon over all three
  const box = (x, y, la, lb, hh) => {
    const ax = cx * la, ay = cy * la, bx = -cx * lb, by = cy * lb, paper = col(wrap), bow = col(band), ra = Math.min(0.3, rib / la), rb = Math.min(0.3, rib / lb);
    const side = (ex, ey, r, shade) => {
      quad(paper, x, y, x + ex, y + ey, x + ex, y + ey + hh, x, y + hh);
      quad(bow, x + ex * (0.5 - r), y + ey * (0.5 - r), x + ex * (0.5 + r), y + ey * (0.5 + r), x + ex * (0.5 + r), y + ey * (0.5 + r) + hh, x + ex * (0.5 - r), y + ey * (0.5 - r) + hh);
      if (shade) quad(col("baubleShade", shade), x, y, x + ex, y + ey, x + ex, y + ey + hh, x, y + hh);
    };
    side(bx, by, rb, 0.34);
    side(ax, ay, ra, 0.1);
    const t = y + hh, top = (a0, a1, b0, b1, fill) => quad(fill, x + ax * a0 + bx * b0, t + ay * a0 + by * b0, x + ax * a1 + bx * b0, t + ay * a1 + by * b0, x + ax * a1 + bx * b1, t + ay * a1 + by * b1, x + ax * a0 + bx * b1, t + ay * a0 + by * b1);
    top(0, 1, 0, 1, paper);
    top(0.5 - ra, 0.5 + ra, 0, 1, bow);
    top(0, 1, 0.5 - rb, 0.5 + rb, bow);
    top(0, 1, 0, 1, col("baubleGlint", 0.14));
    return { x: x + (ax + bx) / 2, y: t + (ay + by) / 2 };
  };
  // Half its ribbon's width, and its bow: more on a bigger box
  const la = u * gift.cols, lb = u * gift.rows, big = Math.sqrt(gift.cols * gift.rows), rib = u * 0.09 * (0.55 + 0.45 * big);
  groundPool(gift.at.x, (la + lb) * cx * 0.62 * up, (la + lb) * cy * 0.62 * up, 0.36 * (1 - gone) * Math.min(1, up * 1.6), gift.at.y);
  ctx.save();
  // Its floor's middle is where its seedlings stood
  ctx.translate(gift.at.x, gift.at.y); ctx.scale(up, up);
  ctx.translate(-cx * (la - lb) / 2, -cy * (la + lb) / 2);
  if (gone < 1) {
    // The box: its sides fold down to the ground as it goes
    ctx.save();
    ctx.globalAlpha = was * (1 - gone);
    ctx.scale(1 + 0.2 * gone, 1 - 0.8 * gone);
    box(0, 0, la, lb, tall - lid);
    ctx.restore();
  }
  const lidA = 1 - smooth(0.45, 0.9, open);
  if (lidA > 0) {
    // The lid, a little wider, with its bow; off, it is tossed up and aside
    const o = u * 0.05;
    ctx.globalAlpha = was * lidA;
    ctx.translate(lean * off * u * 1.6, tall - lid + off * u * 2.6 * (1 - 0.45 * off));
    ctx.rotate(lean * off * -0.7);
    const c = box(0, -2 * cy * o, la + 2 * o, lb + 2 * o, lid), w = u * 0.3 * (0.6 + 0.4 * big);
    ctx.fillStyle = col(band);
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(c.x + s * w * 0.8, c.y + w * 0.42, w * 0.8, w * 0.4, s * 0.5, 0, TAU); ctx.fill(); }
    ctx.fillStyle = col("baubleShade", 0.2);
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(c.x + s * w * 0.8, c.y + w * 0.42, w * 0.4, w * 0.16, s * 0.5, 0, TAU); ctx.fill(); }
    ctx.fillStyle = col(band); ctx.beginPath(); ctx.arc(c.x, c.y + w * 0.14, w * 0.3, 0, TAU); ctx.fill();
  }
  ctx.restore();
  // Under the pointer or the keyboard the present glows, not the ground
  if (!open && up >= 1 && gift.key === bedHotKey()) {
    const p = giftOutline(gift);
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.beginPath(); p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath();
    ctx.fillStyle = col("plotGlow", 0.3); ctx.fill();
    ctx.lineJoin = "round"; ctx.strokeStyle = col("plotGlow", 0.95); ctx.lineWidth = px * 2; ctx.stroke();
    ctx.restore();
  }
}
