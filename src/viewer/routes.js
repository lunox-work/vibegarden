// ---------- Routes: which branch leads where ------------------------------------------------------
// A vein means a person can click their way to the page: only a reachable
// page (model.js) has a line and a colour. The tree keeps the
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
// a short way up its own stem. Every page, with a vein or without, ends in
// one node at the end of its own stem, the same circle for all (drawStops);
// its label sits level with it (points.js). A hover hides the lines and
// shows the hovered page's trail instead.
// Spec: docs/specs/2026-12-12-tree-marks-design.md
// Spec: docs/specs/2026-12-13-tree-nodes-design.md
// Lines and nodes thin as the tree is drawn smaller, so a small tree (a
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
// in (leafTarget, leaves.js), from the ground up along the wood, each node
// coming in as the front reaches it. A tree moving into a new shape, or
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
// How strongly page n's veins show now. A hover is the old trail alone:
// the hovered page's way from the ground as a pale vein and its lifted wood
// (drawHoverTrails, drawHover), so every line fades out with the rest of
// the tree; the nodes stay, faint (nodeAlpha). A search mutes those that don't match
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
// way up, so it is plain that it does not carry on from its parent's node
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

// Every page ends in a node at the end of its own stem, the fork its
// children leave from: one circle, the same size for every page, which a
// pointer finds (nodeAt, sections.js) and its label sits level with
// (points.js). It says what the Sitemap's dot says: filled for a page the
// browser opened, a hollow ring for a pending one; in its line's colour for
// a page a person can click to, in muted ink for one without a vein.
// Hovered, focused or selected, it swells a little inside
// an ink ring. Nodes come in as the veins reach them, and stay over the
// lifted wood while another page is hovered, faint, so the next is easy to
// find
const NODE_R = 4.4, NODE_RIM = 1.6, NODE_RING = 1.5;
// One size for every node; a little smaller on a tree drawn small
const nodeR = () => NODE_R * (0.6 + 0.4 * routeZoom());
// A node's alpha: the page in hand at full strength, the rest fading under a
// hover and a search that doesn't match them
function nodeAlpha(n) {
  if (n === hotSec || n === focusSec || n.page === selectedPage()) return 1;
  return (1 - 0.7 * muteA) * (query && !n.match ? 0.3 : 1);
}
function drawStops(vf, px) {
  if (!pointsShown || vf < 0) return;
  ctx.save();
  const r = nodeR();
  const node = (n) => {
    if (n.page.absent) return;
    const s = n.segment;
    const come = vf === Infinity ? 1 : clamp((vf - s.arc1) / 24, 0, 1);
    if (!come) return;
    const p = s.to, colour = n.routeColor ? routeStyle(n.routeColor) : col("nodeMuted");
    const held = n === hotSec || n === focusSec || n.page === selectedPage();
    const R = (held ? r * 1.3 : r) * px;
    ctx.globalAlpha = nodeAlpha(n) * come * (n.fade ?? 1);
    ctx.fillStyle = col("paper"); ctx.beginPath(); ctx.arc(p.x, p.y, R + NODE_RIM * px, 0, Math.PI * 2); ctx.fill();
    if (n.page.status === "observed") { ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, Math.PI * 2); ctx.fill(); }
    else {
      ctx.strokeStyle = colour; ctx.lineWidth = NODE_RING * px;
      ctx.beginPath(); ctx.arc(p.x, p.y, R - (NODE_RING / 2) * px, 0, Math.PI * 2); ctx.stroke();
    }
    if (held) {
      ctx.strokeStyle = col("nodeHeld"); ctx.lineWidth = NODE_RING * px;
      ctx.beginPath(); ctx.arc(p.x, p.y, R + (NODE_RIM + NODE_RING / 2) * px, 0, Math.PI * 2); ctx.stroke();
    }
  };
  // The page in hand last, over its neighbours
  const last = model.branches.filter((n) => n === hotSec || n === focusSec || n.page === selectedPage());
  for (const n of model.branches) if (!last.includes(n)) swayed(n, () => node(n));
  for (const n of last) swayed(n, () => node(n));
  ctx.restore();
}
