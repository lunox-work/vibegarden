// ---------- Chinese New Year: red pockets, ingots and petals -------------------------------------
// What the plum tree (plum.js) wears while Chinese New Year is on
// (festive.js): a red pocket for each page, a gold ingot for each
// plot, and a few petals falling behind everything. This is the one place
// red is used, and on these alone: a line keeps its own colour, and so does
// the seal of its pages' pockets
// New Year's Day by year. Not from Intl's Chinese calendar, which is a day
// out where the new moon falls near midnight in Beijing (2027 and 2030)
const NEW_YEARS = { 2026: "02-17", 2027: "02-06", 2028: "01-26", 2029: "02-13", 2030: "02-03", 2031: "01-23", 2032: "02-11", 2033: "01-31", 2034: "02-19", 2035: "02-08", 2036: "01-28", 2037: "02-15", 2038: "02-04", 2039: "01-24", 2040: "02-12", 2041: "02-01", 2042: "01-22", 2043: "02-10", 2044: "01-30", 2045: "02-17", 2046: "02-06", 2047: "01-26", 2048: "02-14", 2049: "02-02", 2050: "01-23" };
// Days from New Year's Day to d, by this computer's clock; null for a year
// not in the table. The season runs from two weeks before to the Lantern
// Festival, two weeks after, and never meets Christmas's
function newYearDays(d = new Date()) {
  const at = NEW_YEARS[d.getFullYear()]?.split("-").map(Number);
  return at ? Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), at[0] - 1, at[1])) / 864e5) : null;
}
const inNewYear = (d) => { const n = newYearDays(d); return n != null && Math.abs(n) <= 14; };

// Petals, behind everything, as the snow is (drawSnow, festive.js), fewer and
// turning as they fall. None with reduced motion
function drawPetals(now) {
  if (!petalsK || reduceMotion || mode !== "tree") return;
  const count = Math.round(clamp((W * H) / 60000, 7, 20)), t = now / 1000;
  for (let i = 0; i < count; i++) {
    const rnd = mulberry32(i * 6421 + 29), depth = rnd(), x0 = rnd(), y0 = rnd(), own = rnd();
    const y = ((y0 + (t * (11 + 13 * depth)) / H) % 1) * (H + 30) - 15;
    const x = ((x0 + (t * (4 + 6 * own)) / W) % 1) * (W + 60) - 30 + Math.sin(t * (0.4 + 0.4 * own) + i) * 18;
    const r = 3 + 2.6 * depth, flat = 0.35 + 0.65 * Math.abs(Math.sin(t * (0.7 + 0.6 * own) + i * 2));
    ctx.save();
    ctx.globalAlpha = petalsK * (0.45 + 0.45 * depth) * smooth(-10, 50, y) * (1 - smooth(H - 90, H, y));
    ctx.translate(x, y); ctx.rotate(t * (0.3 + 0.5 * own) + i); ctx.scale(1, flat);
    ctx.fillStyle = col(i % 3 ? "petal" : "petalDeep");
    ctx.beginPath(); ctx.moveTo(0, r); ctx.bezierCurveTo(-r * 1.25, r * 0.2, -r * 0.8, -r * 1.05, 0, -r * 0.72); ctx.bezierCurveTo(r * 0.8, -r * 1.05, r * 1.25, r * 0.2, 0, r); ctx.fill();
    ctx.restore();
  }
}

// ---------- A red pocket ------------------------------------------------------------------------
// A page's node on the plum tree: an envelope hung by a thread where a fir has
// its bauble (drawStops, routes.js), half as wide as POCKET_W and half as tall
// as POCKET_H of a bauble's radius. Red with a gold edge, its seal in its
// line's colour, for a page the browser opened; its outline alone, the seal a
// ring, for a pending one
const POCKET_W = 0.86, POCKET_H = 1.2;
function pocketShape(R, grow = 0) {
  const w = R * POCKET_W + grow, h = R * POCKET_H + grow, path = new Path2D();
  path.roundRect(-w, -h, w * 2, h * 2, R * 0.2 + grow);
  return path;
}
// p: its middle; up: the way its thread goes; ring: the colour of the ring
// round it, in hand or on a traced line, or null; solid: the alpha that lets
// nothing show through it
function drawPocket(p, up, R, px, { colour, opened, solid, ring }) {
  const w = R * POCKET_W, h = R * POCKET_H, faint = ctx.globalAlpha, whole = pocketShape(R), line = Math.max(R * 0.12, 0.7 * px), sealY = h * 0.2, seal = R * 0.44;
  ctx.save();
  ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(up.y, up.x) - Math.PI / 2);
  ctx.globalAlpha = solid; ctx.fillStyle = col("paper"); ctx.fill(whole);
  ctx.globalAlpha = faint;
  ctx.lineJoin = "round";
  const flap = new Path2D();
  flap.moveTo(-w, h * 0.72); flap.quadraticCurveTo(-w * 0.4, sealY, 0, sealY); flap.quadraticCurveTo(w * 0.4, sealY, w, h * 0.72);
  if (opened) {
    const body = ctx.createLinearGradient(-w, -h, w, h);
    body.addColorStop(0, col("pocketShade")); body.addColorStop(0.55, col("pocket")); body.addColorStop(1, col("pocketLit"));
    ctx.fillStyle = body; ctx.fill(whole);
    // The flap folded over, its edge gold
    ctx.save();
    ctx.clip(whole);
    const lid = new Path2D(flap); lid.lineTo(w, h); lid.lineTo(-w, h); lid.closePath();
    ctx.fillStyle = col("pocketShade", 0.55); ctx.fill(lid);
    ctx.strokeStyle = col("ingot"); ctx.lineWidth = line; ctx.stroke(flap);
    ctx.restore();
    ctx.strokeStyle = col("ingot"); ctx.lineWidth = line; ctx.stroke(pocketShape(R, -line / 2));
    ctx.fillStyle = col("ingotLit"); ctx.beginPath(); ctx.arc(0, sealY, seal + line * 0.9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(0, sealY, seal, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.strokeStyle = col("pocket"); ctx.lineWidth = NODE_RING * px; ctx.stroke(pocketShape(R, (-NODE_RING / 2) * px));
    ctx.lineWidth = px; ctx.stroke(flap);
    ctx.fillStyle = col("paper"); ctx.strokeStyle = colour; ctx.lineWidth = NODE_RING * px;
    ctx.beginPath(); ctx.arc(0, sealY, seal, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  if (ring) { ctx.strokeStyle = ring; ctx.lineWidth = NODE_RING * px; ctx.stroke(pocketShape(R, (NODE_RIM + NODE_RING / 2) * px)); }
  ctx.restore();
}

// ---------- Gold ingots -------------------------------------------------------------------------
// At Chinese New Year a plot's seedlings are one gold ingot where a present
// stands at Christmas (giftsOf, festive.js), wider the more of them there
// are. As its plot opens it tumbles off to one side, for the young trees to
// grow where it lay
const INGOT_TALL = 0.62, INGOT_LEAST = 2.3, INGOT_MOST = 4;
const ingotWide = (gift) => gift.unit * Math.min(INGOT_LEAST + 0.55 * (Math.sqrt(gift.fs.length) - 1), INGOT_MOST);
// Stands the ingots of tree m where each can be seen and pressed: one behind
// the trunk out to its nearer side, since it is lower than a present
function ingotClear(gift, m) {
  const clear = m.rMax * 1.35 + ingotWide(gift) * 0.5;
  if (gift.at.y > 0 && Math.abs(gift.at.x) < clear) gift.at.x = (gift.at.x < 0 ? -1 : 1) * clear;
}
// Its outline, for the pointer and the glow
function ingotOutline(gift) {
  const w = ingotWide(gift), x = gift.at.x, y = gift.at.y - w * 0.12;
  return [[-0.18, 0], [0.18, 0], [0.38, 0.14], [0.5, 0.46], [0.27, 0.42], [0.15, 0.58], [0, INGOT_TALL], [-0.15, 0.58], [-0.27, 0.42], [-0.5, 0.46], [-0.38, 0.14]].map(([a, b]) => [x + a * w, y + b * w]);
}
// One ingot, w wide, its foot at the origin: a boat with its ends turned up
// and a round of gold in its middle, lit from the right
function drawIngot(w) {
  const X = (v) => v * w, line = Math.max(w * 0.022, 0.5 / cam.k);
  ctx.lineJoin = "round"; ctx.lineWidth = line; ctx.strokeStyle = col("ingotEdge");
  // Inside, between its back rim and its front
  ctx.beginPath(); ctx.moveTo(X(-0.5), X(0.46)); ctx.bezierCurveTo(X(-0.26), X(0.34), X(0.26), X(0.34), X(0.5), X(0.46)); ctx.bezierCurveTo(X(0.3), X(0.16), X(-0.3), X(0.16), X(-0.5), X(0.46)); ctx.closePath();
  ctx.fillStyle = col("ingotShade"); ctx.fill(); ctx.stroke();
  // The round
  const dome = ctx.createRadialGradient(X(0.08), X(0.5), 0, X(0), X(0.36), X(0.3));
  dome.addColorStop(0, col("ingotLit")); dome.addColorStop(0.55, col("ingot")); dome.addColorStop(1, col("ingotShade"));
  ctx.fillStyle = dome; ctx.beginPath(); ctx.ellipse(0, X(0.36), X(0.25), X(0.24), 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  // Its front
  const hull = ctx.createLinearGradient(X(-0.5), 0, X(0.5), X(0.3));
  hull.addColorStop(0, col("ingotShade")); hull.addColorStop(0.4, col("ingot")); hull.addColorStop(0.72, col("ingotLit")); hull.addColorStop(1, col("ingot"));
  ctx.beginPath(); ctx.moveTo(X(-0.5), X(0.46)); ctx.bezierCurveTo(X(-0.46), X(0.14), X(-0.32), 0, X(-0.16), 0); ctx.lineTo(X(0.16), 0); ctx.bezierCurveTo(X(0.32), 0, X(0.46), X(0.14), X(0.5), X(0.46)); ctx.bezierCurveTo(X(0.3), X(0.16), X(-0.3), X(0.16), X(-0.5), X(0.46)); ctx.closePath();
  ctx.fillStyle = hull; ctx.fill(); ctx.stroke();
}
function drawIngotGift(gift, g, px, open = 0) {
  if (!g || !gift.unit) return;
  const up = smooth(0, 1, g), w = ingotWide(gift), was = ctx.globalAlpha * Math.min(1, up * 1.6), gone = smooth(0.45, 0.9, open), off = smooth(0, 0.8, open), to = hash(`ingot:${gift.key}`) % 2 ? 1 : -1;
  groundPool(gift.at.x, w * 0.56 * up, w * 0.24 * up, 0.4 * (1 - gone) * Math.min(1, up * 1.6), gift.at.y);
  if (gone < 1) {
    ctx.save();
    ctx.globalAlpha = was * (1 - gone);
    // Off to its side, up a little and down again
    ctx.translate(gift.at.x + to * off * w * 0.6, gift.at.y - w * 0.12 + Math.sin(off * Math.PI) * w * 0.3); ctx.scale(up, up); ctx.rotate(-to * off * 0.8);
    drawIngot(w);
    ctx.restore();
  }
  if (!open && up >= 1 && gift.key === bedHotKey()) giftGlow(ingotOutline(gift), px);
}
