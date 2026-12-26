// ---------- Dressed for the season: Christmas and Chinese New Year ------------------------------
// Christmas (December to Twelfth Night, 6 January, by this computer's clock)
// makes the tree a fir (fir.js) that wears three things and no more: a gold
// star on its point, small warm lights among the needles, and a few flakes
// falling behind everything. Chinese New Year (two weeks either side of the
// day) makes it a plum in flower, with red pockets, ingots and petals
// (plum.js, new-year.js). Decoration only: never hit, no words, and nothing
// that could be read as a mark. So no baubles but the pages' own, no garlands
// (a line is a route), and at Christmas no red but Santa's coat. The lights
// lie under the lines, nodes and labels and keep clear of the nodes.
// Each has a switch in the footer, a star and a red lantern, and one at most is
// on: turning one on turns the other off. Both are there from December until
// the Lantern Festival, so either can be had through the whole of it; in its
// own season each is on by itself until turned off. Only what differs from
// that is kept, for every garden in this browser. VIBEGARDEN_CHRISTMAS=0 and
// VIBEGARDEN_LUNAR_NEW_YEAR=0 take one away, and 1 has it on all year
// (src/render.mjs), for tests and previews. The rest of the year there are no
// switches and nothing here draws
const FESTIVE_MS = 600;
const inSeason = (d = new Date()) => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6);
// From December to the Lantern Festival
const inFestivities = (d = new Date()) => d.getMonth() === 11 || (newYearDays(d) != null && newYearDays(d) <= 14);
const LOOKS = {
  christmas: { button: $("festive"), key: "vibegarden:christmas", set: CHRISTMAS, name: "Christmas", now: inSeason() },
  newYear: { button: $("festiveNewYear"), key: "vibegarden:new-year", set: NEW_YEAR, name: "Chinese New Year", now: inNewYear() },
};
const always = Object.keys(LOOKS).find((k) => LOOKS[k].set === "1") ?? null;
const offered = Object.keys(LOOKS).filter((k) => LOOKS[k].set !== "0" && (always || inFestivities()));
// The one this time of year has on by itself, if any
const seasonal = always ?? offered.find((k) => LOOKS[k].now) ?? null;
const keptLook = (k) => { try { return localStorage.getItem(LOOKS[k].key); } catch { return null; } };
const keepLook = (k, v) => { try { if (v) localStorage.setItem(LOOKS[k].key, v); else localStorage.removeItem(LOOKS[k].key); } catch {} };
// What the tree is dressed for: "christmas", "newYear" or null
let festive = seasonal && keptLook(seasonal) !== "off" ? seasonal : offered.find((k) => k !== seasonal && keptLook(k) === "on") ?? null;
// How far each has come in, 0 to 1: the snow, and with it what the people
// wear (dressedUp); the petals; and the lights, which go while Traffic is on,
// whose marks glow too
let snowK = festive === "christmas" ? 1 : 0, petalsK = festive === "newYear" ? 1 : 0, lightsK = 0, festiveT = 0;

function syncFestive() {
  $("festiveLooks").hidden = !offered.length;
  app.toggleAttribute("data-season", offered.length > 0);
  for (const [k, { button, name }] of Object.entries(LOOKS)) {
    button.hidden = !offered.includes(k);
    button.setAttribute("aria-checked", String(festive === k));
    button.title = festive === k ? `Turn ${name} off` : `Turn ${name} on`;
  }
}
function setFestive(next) {
  // Kept as it differs from the season's own: that one off, another on
  for (const k of offered) keepLook(k, k === seasonal ? (next === k ? null : "off") : next === k ? "on" : null);
  festive = next;
  syncFestive();
  // The tree moves into its other shape, as it does into a new snapshot's
  const from = reshapeFx?.last ?? model;
  if (from && !from.empty) refreshRole({ from, camFrom: { ...cam }, moved: false, growing: false, grew: growStart, rolesChanged: false });
  markWho();
  treeNeedsPaint = true;
}
for (const [k, { button }] of Object.entries(LOOKS)) button.addEventListener("click", () => setFestive(festive === k ? null : k));
syncFestive();

// Moves them on, once a frame; true while any is coming or going
function festiveTick(now) {
  if (!offered.length) return false;
  const dt = festiveT ? Math.min(now - festiveT, 100) : 16, was = [snowK, petalsK, lightsK];
  festiveT = now;
  const ease = (v, on, ms) => (reduceMotion ? +on : clamp(v + (on ? dt : -dt) / ms, 0, 1));
  // Snow and petals pass into one another as the tree turns (season-move.js)
  snowK = ease(snowK, festive === "christmas", SEASON_MS);
  petalsK = ease(petalsK, festive === "newYear", SEASON_MS);
  lightsK = ease(lightsK, festive === "christmas" && !trafficOn, FESTIVE_MS);
  // Once the tree has grown, what a switch to Chinese New Year will show
  if (festive !== "newYear" && offered.includes("newYear") && now > growStart + GROW_MS) readyIngots(model);
  return snowK !== was[0] || petalsK !== was[1] || lightsK !== was[2];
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
  if (!model.fir) return;
  const young = model.branches.filter((n) => n.sapRoot && inOpenBed(n));
  if (young.length) { for (const n of young) drawYoungFestive(n, now, growth); ctx.globalAlpha = 1; return; }
  // What lies on the ground goes undressed
  const standing = model.branches.filter((n) => n.segment && !groundRootOf(n));
  if (!standing.length) return;
  const F = crownScale(model), glow = softDot("lightGlow"), core = Math.max(1.7 * F, crownLight(model).r * 0.0035), R = core * 5.3;
  if (lightsK) for (const n of standing) drawLights(n, lightsOf(n, F), now, growth, glow, core, R);
  drawStar(model.root, { x: 0, y: model.fir.apex }, Math.max(13 * F, crownLight(model).r * 0.03), glow, growth);
  ctx.globalAlpha = 1;
}
// The same on a young fir of an open plot (n: its first page): its own star
// and a few lights on its skirts
const YOUNG_LIGHTS = 7;
function drawYoungFestive(n, now, growth) {
  const { tree, scale: k, foot } = n.lie, c = crownOf(n), glow = softDot("lightGlow");
  if (!tree.fir) return;
  if (!c.lights) {
    const rnd = mulberry32(hash(`${n.page.path}:lights`)), rims = c.sprigs.filter((sp) => sp.skirt && Math.hypot(sp.to.x - n.pos.x, sp.to.y - n.pos.y) > 24 * k);
    c.lights = rims.length ? Array.from({ length: YOUNG_LIGHTS }, (_, i) => ({ sprig: rims[Math.floor(((i + rnd()) / YOUNG_LIGHTS) * rims.length)], own: rnd() })) : [];
  }
  const core = 2.4 * k;
  if (lightsK) drawLights(n, c.lights, now, growth, glow, core, core * 5.3);
  drawStar(n, { x: foot.x, y: foot.y + tree.fir.apex * k }, 17 * k, glow, growth);
}
function drawLights(n, lights, now, growth, glow, core, R) {
  const a = lightsK * crownAlpha(n) * (growth?.get(n)?.leaves ?? 1) * smooth(0.5, 1, n.leafG ?? 0);
  if (a <= 0.02) return;
  for (const { sprig, own } of lights) {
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

// The star, a part of the fir's point: its size is the tree's own, whatever
// the zoom; it opens as the needles under it do, and mutes and stands still
// with them (the skirts, leaves.js), so it never moves apart from the tree
// n: the page that carries it, R: its size, tip: the fir's point
function drawStar(n, tip, R, glow, growth) {
  const open = clamp((Math.min(n.leafG ?? 0, growth?.get(n)?.leaves ?? 1) - 0.7) / 0.3, 0, 1);
  const p = { x: tip.x, y: tip.y + R * 0.28 };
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
// papers, none of them pale, each turned its own way. open, 0 to 1, as its plot opens (nursery.js):
// the lid is tossed off and the box falls away, for the young trees to grow
// out of where it stood
const GIFT_WRAPS = [["gift0", "knit0"], ["gift1", "knit1"], ["gift2", "knit1"], ["gift3", "knit0"]];
// The presents of tree m, or its ingots, by what it is dressed for: { key, fs, lead, at, cols, rows, unit }, the
// farthest first. lead: its seedling nearest the front, which says when it
// is drawn
function giftsOf(m, dress = festive) {
  if (dress === festive && m.gifts) return m.gifts;
  const by = new Map(), tallOf = (k) => (k.lie.tree ? restOf(k.lie.tree).trunk * k.lie.scale : Math.hypot(k.pos.x - k.lie.foot.x, k.pos.y - k.lie.foot.y));
  for (const k of m.ground) {
    if (k.lie?.kind !== "sapling") continue;
    const key = k.lie.bed?.group ?? k.page.id;
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(k);
  }
  const unit = Math.max(0, ...[...by.values()].flat().map(tallOf)) * 0.78;
  const gifts = [...by].map(([key, fs]) => {
    const n = fs.length, rows = n < 4 ? 1 : n < 9 ? 2 : 3;
    return { key, dress, fs, lead: fs.reduce((a, b) => (b.lie.foot.y < a.lie.foot.y ? b : a)), at: { x: fs.reduce((t, k) => t + k.lie.foot.x, 0) / n, y: fs.reduce((t, k) => t + k.lie.foot.y, 0) / n }, cols: Math.ceil(n / rows), rows, unit };
  }).sort((a, b) => b.at.y - a.at.y);
  if (dress === "newYear") standIngots(gifts, m);
  if (dress === festive) m.gifts = gifts;
  return gifts;
}
// How a step along either side of a present's floor lies on the page
const GIFT_CX = 0.8, GIFT_CY = 0.44;
// No two stand quite the same way: how far a plot's present is turned on the
// grass, in radians, always the same for the same plot. Never so far that
// another two of its sides would show
const GIFT_TURN = 0.58;
const giftTurn = (gift) => (((hash(`turn:${gift.key}`) >>> 3) % 1000) / 500 - 1) * GIFT_TURN;
// A step along each side of its floor on the page, a to the right, b to the left
function giftSteps(gift) {
  const t = giftTurn(gift), c = Math.cos(t), s = Math.sin(t);
  return { a: { x: GIFT_CX * (c - s), y: GIFT_CY * (c + s) }, b: { x: -GIFT_CX * (c + s), y: GIFT_CY * (c - s) } };
}
const giftTall = (gift) => gift.dress === "newYear" ? ingotWide(gift) * INGOT_TALL : gift.unit * (0.92 + ((hash(`gift:${gift.key}`) >> 4) % 3) * 0.1);
// A present's outline on the lawn, in the tree's own measures: its two near
// sides and its top. The pointer takes the present there, and it glows there
function giftOutline(gift) {
  if (gift.dress === "newYear") return ingotOutline(gift);
  const la = gift.unit * gift.cols, lb = gift.unit * gift.rows, h = giftTall(gift);
  const { a, b } = giftSteps(gift), ax = a.x * la, ay = a.y * la, bx = b.x * lb, by = b.y * lb, x = gift.at.x - (ax + bx) / 2, y = gift.at.y - (ay + by) / 2;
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
  if (gift.dress === "newYear") return drawIngotGift(gift, g, px, open);
  if (!g || !gift.unit) return;
  const up = smooth(0, 1, g), seed = hash(`gift:${gift.key}`), [wrap, band] = GIFT_WRAPS[seed % GIFT_WRAPS.length];
  // Its height and its lid's
  const u = gift.unit, { a, b } = giftSteps(gift), lit = Math.sin(giftTurn(gift)), tall = giftTall(gift), lid = tall * 0.28;
  const was = ctx.globalAlpha * Math.min(1, up * 1.6), gone = smooth(0.3, 0.85, open), off = smooth(0, 0.7, open), lean = seed % 2 ? 1 : -1;
  const quad = (fill, ...p) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.moveTo(p[0], p[1]); for (let i = 2; i < 8; i += 2) ctx.lineTo(p[i], p[i + 1]); ctx.closePath(); ctx.fill(); };
  // A box from its near corner (x, y): la along its right side, lb along
  // its left, hh tall. Its left side in shade, its right lit, its top the
  // lightest, the ribbon over all three
  const box = (x, y, la, lb, hh) => {
    const ax = a.x * la, ay = a.y * la, bx = b.x * lb, by = b.y * lb, paper = col(wrap), bow = col(band), ra = Math.min(0.3, rib / la), rb = Math.min(0.3, rib / lb);
    const side = (ex, ey, r, shade) => {
      quad(paper, x, y, x + ex, y + ey, x + ex, y + ey + hh, x, y + hh);
      quad(bow, x + ex * (0.5 - r), y + ey * (0.5 - r), x + ex * (0.5 + r), y + ey * (0.5 + r), x + ex * (0.5 + r), y + ey * (0.5 + r) + hh, x + ex * (0.5 - r), y + ey * (0.5 - r) + hh);
      if (shade) quad(col("baubleShade", shade), x, y, x + ex, y + ey, x + ex, y + ey + hh, x, y + hh);
    };
    // Lighter the more it is turned to the light, on the right
    side(bx, by, rb, 0.34 - 0.12 * lit);
    side(ax, ay, ra, 0.1 - 0.08 * lit);
    const t = y + hh, top = (a0, a1, b0, b1, fill) => quad(fill, x + ax * a0 + bx * b0, t + ay * a0 + by * b0, x + ax * a1 + bx * b0, t + ay * a1 + by * b0, x + ax * a1 + bx * b1, t + ay * a1 + by * b1, x + ax * a0 + bx * b1, t + ay * a0 + by * b1);
    top(0, 1, 0, 1, paper);
    top(0.5 - ra, 0.5 + ra, 0, 1, bow);
    top(0, 1, 0.5 - rb, 0.5 + rb, bow);
    top(0, 1, 0, 1, col("baubleGlint", 0.14));
    return { x: x + (ax + bx) / 2, y: t + (ay + by) / 2 };
  };
  // Half its ribbon's width, and its bow: more on a bigger box
  const la = u * gift.cols, lb = u * gift.rows, big = Math.sqrt(gift.cols * gift.rows), rib = u * 0.09 * (0.55 + 0.45 * big);
  groundPool(gift.at.x, (la + lb) * GIFT_CX * 0.62 * up, (la + lb) * GIFT_CY * 0.62 * up, 0.36 * (1 - gone) * Math.min(1, up * 1.6), gift.at.y);
  ctx.save();
  // Its floor's middle is where its seedlings stood
  ctx.translate(gift.at.x, gift.at.y); ctx.scale(up, up);
  ctx.translate(-(a.x * la + b.x * lb) / 2, -(a.y * la + b.y * lb) / 2);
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
    const c = box(-(a.x + b.x) * o, -(a.y + b.y) * o, la + 2 * o, lb + 2 * o, lid), w = u * 0.3 * (0.6 + 0.4 * big);
    ctx.fillStyle = col(band);
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(c.x + s * w * 0.8, c.y + w * 0.42, w * 0.8, w * 0.4, s * 0.5, 0, TAU); ctx.fill(); }
    ctx.fillStyle = col("baubleShade", 0.2);
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(c.x + s * w * 0.8, c.y + w * 0.42, w * 0.4, w * 0.16, s * 0.5, 0, TAU); ctx.fill(); }
    ctx.fillStyle = col(band); ctx.beginPath(); ctx.arc(c.x, c.y + w * 0.14, w * 0.3, 0, TAU); ctx.fill();
  }
  ctx.restore();
  // Under the pointer or the keyboard the present glows, not the ground
  if (!open && up >= 1 && gift.key === bedHotKey()) giftGlow(giftOutline(gift), px);
}
function giftGlow(p, px) {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.beginPath(); p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath();
  ctx.fillStyle = col("plotGlow", 0.3); ctx.fill();
  ctx.lineJoin = "round"; ctx.strokeStyle = col("plotGlow", 0.95); ctx.lineWidth = px * 2; ctx.stroke();
  ctx.restore();
}
