// ---------- Routes: which branch leads where ------------------------------------------------------
// A vein means a person can click their way to the page: only a reachable
// page (model.js) has a line, a colour and a stop. The tree keeps the
// Sitemap panel's route colours (pageRouteColors in model.js), so the two
// can be read against each other, as a metro map is (the Singapore MRT map
// was the model). A page's colour is the line it is on: the first child its
// page links to keeps its parent's colour, so a main line runs on, and a
// side branch is a new line starting from its parent. Each line is a single
// vein down the middle of the wood, over the leaves; lines never run side
// by side. A reachable page's own stem carries its line; a limb carries the
// line that goes on through it to the pages its owner links to: its
// parent's, when a page beyond it continues that line, else the line of the
// heaviest such page. A page reached from elsewhere (entry) starts its line
// a short way up its own stem, at a hollow ring. Each reachable page is a
// stop at the end of its own stem, the fork its children leave from, tied
// to its label by a hairline leader: a dot on its line, or where other
// lines start from it, an interchange, a filled pill with a cell in each
// line's colour. A page without a vein has no stop, and its leader is muted
// ink. A hover hides them all and shows the hovered page's trail instead.
// Spec: docs/specs/2026-12-12-tree-marks-design.md
// Lines and stops thin as the tree is drawn smaller, so a small tree (a
// phone, a long app) stays wood with lines on it, not a cluster of dots
const routeZoom = () => clamp(cam.k / 1.9, 0.5, 1);
let routeCache = { v: -1, night: null, map: new Map() };
// A route colour (a CSS var() from the palette) as the canvas can use it
function routeStyle(css) {
  const night = isNight();
  if (routeCache.v !== paletteV || routeCache.night !== night) routeCache = { v: paletteV, night, map: new Map() };
  let s = routeCache.map.get(css);
  if (!s) {
    const name = /var\((--[\w-]+)\)/.exec(css)?.[1];
    s = (name && getComputedStyle(document.documentElement).getPropertyValue(name).trim()) || css;
    routeCache.map.set(css, s);
  }
  return s;
}
// The veins grow in last: once the wood has grown and the leaves are mostly
// in (leafTarget, leaves.js), from the ground up along the wood, each stop
// coming in as its vein reaches it. A tree moving into a new shape, or
// reduced motion, has them at once
const VEIN_DELAY = 1500, VEIN_GROW_MS = 1000;
function veinFront(now) {
  if (!GROW_MS || growStart === -Infinity) return Infinity;
  const t = (now - growStart - GROW_MS - VEIN_DELAY) / VEIN_GROW_MS;
  if (t >= 1) return Infinity;
  // A tree docked beside an open page draws only when asked
  treeNeedsPaint = true;
  return t <= 0 ? -1 : easeInOutCubic(t) * model.maxArc * 1.04;
}
// How strongly page n's veins and stop show now. A hover is the old trail
// alone: the hovered page's way from the ground as a pale vein and its
// lifted wood (drawHoverTrails, drawHover), so every line and stop fades
// out with the rest of the tree. A search mutes those that don't match
const routeAlpha = (n) => (1 - muteA) * (query && !n.match ? 0.25 : 1);

// The line a piece of wood carries, or null for none: a limb carries only
// the lines that go on from its owner, not one that comes in further up
function lineOf(w) {
  if (!w.limb) return w.node.routeColor;
  const owner = w.owner, pages = w.pages.filter((k) => k.routeColor && !k.entry);
  if (!owner.routeColor || !pages.length) return null;
  if (pages.some((k) => k.routeColor === owner.routeColor)) return owner.routeColor;
  return [...pages].sort((a, b) => b.weight - a.weight || a.theta - b.theta)[0].routeColor;
}

// Veins: a share of the stem's girth, so a vein swells on a big limb and
// tapers to the tip as the wood does, never thinner than VEIN_MIN screen
// pixels across, nor wider than VEIN_MAX where it leaves a big limb, so the
// crown's foot stays wood. Its casing is a slim paper rim round it
const VEIN = 0.34, VEIN_RIM = 1.4, VEIN_MIN = 1.6, VEIN_MAX = 6;
// A vein's half-width on a piece of wood grown to f, as a share of its
// girth (stemPath's scale)
function veinShare(w, f, widen) {
  const z = routeZoom(), k1 = cam.k * widen;
  const tipR = Math.max(radAt(w, f) * k1, 0.01), baseR = Math.max((w.flare ? w.r0 : radAt(w, 0)) * k1, 0.01);
  return Math.min(0.6, Math.max(Math.min(VEIN, (VEIN_MAX * z) / (2 * baseR)), (VEIN_MIN * z) / (2 * tipR)));
}

// Where on its stem a page reached from elsewhere starts its line: a short
// way up, so its ring never sits on its parent's stop
const ENTRY_GAP = 16;
const entryT = (n, px) => (n.entry ? clamp((ENTRY_GAP * routeZoom() * px) / n.segment.len, 0, 0.45) : 0);

// The lines, grown as far as fr, drawn after the leaves
function drawRoutes(fr, px) {
  if (fr < 0 || muteA >= 1) return;
  // The casing first, all at once, so where veins meet at a fork it does
  // not cut across the vein that was there before
  const casing = new Path2D();
  const veins = [];
  for (const n of model.branches) {
    for (const w of [n.segment, ...new Set(n.kids.flatMap((k) => k.limbs))]) {
      const line = lineOf(w);
      if (!line) continue;
      const f = grownOf(w, fr), t0 = w === n.segment ? entryT(n, px) : 0;
      if (f <= t0) continue;
      const widen = 0.35 + 0.65 * smooth(0, 1, f), share = veinShare(w, f, widen);
      const path = new Path2D(), rim = new Path2D();
      stemPath(path, w, f, widen, 0, share, false, t0);
      stemPath(rim, w, f, widen, 0, Math.min(0.9, share * VEIN_RIM), false, t0);
      swayAdd(casing, rim, n);
      veins.push([n, line, path]);
    }
  }
  ctx.save();
  ctx.globalAlpha = 1 - muteA;
  ctx.fillStyle = col("paper", 0.6); ctx.fill(casing);
  for (const [n, colour, path] of veins) {
    ctx.globalAlpha = routeAlpha(n);
    ctx.fillStyle = routeStyle(colour);
    swayed(n, () => ctx.fill(path));
  }
  ctx.restore();
}

// An interchange's lines: the page's own, then the line on each piece of
// wood that leaves its fork, left to right, as lineOf draws it. Only what
// leaves the fork itself: a line that starts further up, where a limb
// divides, is not listed here. One line is a plain stop
function stopLines(n) {
  if (!n.routeColor) return [];
  const out = [n.routeColor], p = n.segment.to;
  const away = (w) => Math.atan2(w.to.x - p.x, w.to.y - p.y);
  for (const w of [...n.segment.next].sort((a, b) => away(a) - away(b))) {
    // A line that comes in from elsewhere starts on its own stem, not here
    const c = !w.limb && w.node.entry ? null : lineOf(w);
    if (c && !out.includes(c)) out.push(c);
  }
  return out;
}
// An interchange pill's size in screen pixels: a cell for each line, the
// first centred on the stem and the rest reaching towards the label
const PILL_CELL = 9, PILL_H = 8, PILL_RIM = 1.5;
function pillSize(n) {
  const k = stopLines(n).length;
  if (k < 2) return null;
  const z = routeZoom();
  return { k, cell: PILL_CELL * z, h: PILL_H * z, w: PILL_CELL * z * k, rim: PILL_RIM * z };
}
// How far an interchange reaches from its stem towards its label, so the
// label pass (points.js) sets the label clear of it
function pillReach(n) {
  const P = pillSize(n);
  return P ? P.w - P.cell / 2 + P.rim : 0;
}

// The stops, once the labels are placed, each at the end of its page's own
// stem, where the page's children leave it, so an interchange sits on the
// fork its lines leave from and a page without children ends its line.
// They come in as the veins reach them: a dot on its line, or an
// interchange pill, level, its first cell over the fork and the rest
// towards the label, each cell filled in its line's colour with a hairline
// of paper between, ringed in paper. A page reached from elsewhere has a
// hollow ring near the foot of its stem, where its line comes in. A label
// that shows is tied to its stop by a hairline leader from its spot along
// the stem, in muted ink for a page without a vein
const STOP_R = 3.4;
function drawStops(vf, px) {
  if (!pointsShown || vf < 0) return;
  ctx.save();
  ctx.lineCap = "round";
  const z = routeZoom(), r = STOP_R * z;
  // One page's stop, and the leader to its label
  const stop = (n) => {
    if (n.labelT == null) return;
    const s = n.segment;
    const come = vf === Infinity ? 1 : clamp((vf - s.arc1) / 24, 0, 1);
    if (!come) return;
    const p = s.to, colour = n.routeColor ? routeStyle(n.routeColor) : col("leader");
    const dir = n.el?.classList.contains("left") ? -1 : 1;
    ctx.globalAlpha = routeAlpha(n) * come;
    const showing = n.el && (!n.el.classList.contains("quiet") || n === hotSec || n.page === selectedPage());
    if (showing) {
      // From the stop to just short of the label's first letter (see .pt
      // .tag), which sits level with where on the stem the label pass put it
      const q = bez(s, n.labelT), e = { x: q.x + dir * (n.off + 9) * px, y: q.y };
      ctx.strokeStyle = col("paper", 0.7); ctx.lineWidth = 3 * z * px;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(e.x, e.y); ctx.stroke();
      ctx.strokeStyle = colour; ctx.lineWidth = 1.3 * z * px;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(e.x, e.y); ctx.stroke();
    }
    if (!n.routeColor) return;
    // Where a line from elsewhere comes in: a hollow ring near the stem's foot
    if (n.entry) {
      const t0 = entryT(n, px), f = bez(s, t0), at = vf === Infinity ? 1 : clamp((vf - s.arc0 - t0 * s.len) / 24, 0, 1);
      ctx.globalAlpha = routeAlpha(n) * at;
      ctx.fillStyle = col("paper"); ctx.beginPath(); ctx.arc(f.x, f.y, (r + 1.4 * z) * px, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = colour; ctx.lineWidth = 1.6 * z * px;
      ctx.beginPath(); ctx.arc(f.x, f.y, (r - 0.4 * z) * px, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = routeAlpha(n) * come;
    }
    const P = pillSize(n);
    if (!P) {
      ctx.fillStyle = col("paper"); ctx.beginPath(); ctx.arc(p.x, p.y, (r + 1.4 * z) * px, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(p.x, p.y, r * px, 0, Math.PI * 2); ctx.fill();
      return;
    }
    // The pill, in world units: from half a cell behind the stem to its far end
    const x0 = p.x - dir * (P.cell / 2) * px, x1 = x0 + dir * P.w * px, h = P.h * px, rim = P.rim * px;
    const left = Math.min(x0, x1), w = Math.abs(x1 - x0);
    const pillPath = (pad) => { const g = new Path2D(); g.roundRect(left - pad, p.y - h / 2 - pad, w + 2 * pad, h + 2 * pad, h / 2 + pad); return g; };
    ctx.fillStyle = col("paper"); ctx.fill(pillPath(rim));
    ctx.save();
    ctx.clip(pillPath(0));
    stopLines(n).forEach((c, i) => {
      const a = x0 + dir * i * P.cell * px, b = a + dir * P.cell * px;
      ctx.fillStyle = routeStyle(c);
      ctx.fillRect(Math.min(a, b), p.y - h, Math.abs(b - a), 2 * h);
      // A hairline of paper between cells
      if (i) { ctx.fillStyle = col("paper"); ctx.fillRect(a - 0.5 * z * px, p.y - h, z * px, 2 * h); }
    });
    ctx.restore();
  };
  for (const n of model.branches) swayed(n, () => stop(n));
  ctx.restore();
}
