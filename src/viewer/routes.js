// ---------- Routes: which branch leads where ------------------------------------------------------
// A solid vein means a person can click their way to the page (model.js).
// The lines read as a metro map does. The first reachable child its parent
// links to keeps its parent's colour, so a main line runs on, and a
// side branch is a new line starting from its parent. Each line is a single
// vein down the middle of the wood, over the leaves; lines never run side
// by side. A reachable page's own stem carries its line. A shared limb extends
// the longest uninterrupted line beyond its fork. A page reached from elsewhere
// (entry) starts its line a short way up its own stem. Pending pages have a
// dashed vein. Every page ends in one node at the end of its own stem
// (drawStops), with its label level with it (points.js). A hover hides the
// lines and shows the hovered page's trail instead.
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
// A line's colour as it is drawn: in a move that recolours it (shadeLines,
// reshape.js), on its way from one to the other
const lineStyle = (w) => w.shade ?? routeStyle(lineOf(w));
// The veins grow in last: once the wood has grown and the leaves are mostly
// in (leafTarget, leaves.js), from the ground up along the wood, each node
// coming in as the front reaches it. A tree moving into a new shape, or
// reduced motion, has them at once
const VEIN_DELAY = 1500, VEIN_GROW_MS = 1000;
// A tree grown before draws its veins as the wood finishes (growQuick, core.js)
const VEIN_QUICK_AT = 0.7, VEIN_QUICK_MS = 450;
function veinFront(now) {
  if (!GROW_MS || growStart === -Infinity) return Infinity;
  const t = growQuick ? (now - growStart - GROW_MS * VEIN_QUICK_AT) / VEIN_QUICK_MS : (now - growStart - GROW_MS - VEIN_DELAY) / VEIN_GROW_MS;
  if (t >= 1) return Infinity;
  // A tree docked beside an open page draws only when asked
  treeNeedsPaint = true;
  return t <= 0 ? -1 : easeInOutCubic(t) * model.maxArc * 1.04;
}
// How strongly page n's veins show now. A hover is the old trail alone:
// the hovered page's way from the ground as a pale vein and its lifted wood
// (drawHoverTrails, drawHover), so every line fades out with the rest of
// the tree; the nodes stay, faint (nodeAlpha). A search mutes those that don't match
const routeAlpha = (n, focused) => (1 - muteA) * (1 - 0.75 * searchDim(n.page)) * (routeHover && !focused ? 0.45 : 1);

const continuesOnLimb = (n) => n.routeColor && !n.entry;
const lineOf = (w) => w.limb ? w.routeColor : w.node.routeColor;

// Work back from the tips. A shared limb takes the colour of the longest
// solid run leaving it. A page stem adds to a run only in its own colour.
function colorLimbs(segments) {
  const lengths = new Map();
  function runLength(w) {
    if (lengths.has(w)) return lengths.get(w);
    let color = w.limb ? null : w.node.routeColor, longest = 0;
    if (!w.absent && (w.limb ? w.owner.routeColor : color)) {
      for (const next of w.next) {
        // A line starting up another stem or on the ground has its own foot.
        if (next.node?.entry || next.node?.lie) continue;
        const length = runLength(next);
        const nextColor = lineOf(next);
        if (length <= longest || (!w.limb && nextColor !== color)) continue;
        longest = length;
        color = nextColor;
      }
    }
    if (w.limb) w.routeColor = color;
    const length = !w.absent && color ? w.len + longest : 0;
    lengths.set(w, length);
    return length;
  }
  for (const w of segments) runLength(w);
}

// A shared limb carries dashes if it has no solid line. Prefer the pending
// page linked from its owner, whose dashes carry that owner's route colour.
const hasPendingVein = (n) => n.page.status !== "observed" && !hushed(n);
function pendingOn(w) {
  if (!w.limb) return hasPendingVein(w.node) ? w.node : null;
  const pages = w.pages.filter(hasPendingVein);
  return pages.find((n) => n.pendingColor) ?? pages[0];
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
  // Slimmer up a fir's pole, which is one straight line (fir.js)
  const most = w.pole ? VEIN_MAX * 0.6 : VEIN_MAX;
  return Math.min(0.6, Math.max(Math.min(VEIN, (most * z) / (2 * baseR)), (VEIN_MIN * z) / (2 * tipR)));
}

// Where on its stem a page reached from elsewhere starts its line: a short
// way up, so it is plain that it does not carry on from its parent's node
const ENTRY_GAP = 16;
const entryT = (n, px) => (n.entry ? clamp((ENTRY_GAP * routeZoom() * px) / n.segment.len, 0, 0.45) : 0);

// The source of this line, which can differ from the stem's tree parent.
function routeSource(w) {
  if (!lineOf(w) && !pendingOn(w)) return null;
  const n = swayPage(w);
  if (w.limb || !n.parent) return n;
  const reach = n.page.reach;
  if (reach?.from) return model.info.get(reach.from);
  if (reach) return n;
  const parent = model.info.get(n.parent.id);
  if (model.linksFrom.get(n.parent.id)?.has(n.page.id)) return parent;
  for (const [id, links] of model.linksFrom) {
    if (!links.has(n.page.id)) continue;
    const from = model.info.get(id);
    if (from.reached && !hushed(from)) return from;
  }
  return n.lie ? null : parent;
}

// Find the nearest visible line, within a few screen pixels of its centre.
// Work in the piece's own space so sway doesn't move the line off its hit.
function routeAt(sx, sy) {
  if (!sectionsLive() || reshapeFx || bedFx || taped(role)) return null;
  const p = toWorld(sx, sy), px = 1 / cam.k, margin = 6 * px;
  const fr = Math.min(front(frameNow), veinFront(frameNow));
  let hit = null, best = margin ** 2;
  for (const w of model.segments) {
    const n = swayPage(w), s = w.samples;
    if (!s || w.absent || hushed(n)) continue;
    const f = grownOf(w, fr), t0 = w.limb ? 0 : entryT(n, px);
    if (f <= t0) continue;
    let { x, y } = p;
    if (n.sway) {
      const [a, b, c, d, tx, ty] = n.sway;
      x = a * (p.x - tx) + b * (p.y - ty);
      y = c * (p.x - tx) + d * (p.y - ty);
    }
    if (x < Math.min(w.from.x, w.c1.x, w.c2.x, w.to.x) - margin || x > Math.max(w.from.x, w.c1.x, w.c2.x, w.to.x) + margin ||
        y < Math.min(w.from.y, w.c1.y, w.c2.y, w.to.y) - margin || y > Math.max(w.from.y, w.c1.y, w.c2.y, w.to.y) + margin) continue;
    const start = t0 * (s.length - 1), end = f * (s.length - 1);
    let dist = best;
    for (let i = Math.floor(start); i < end; i++) {
      const a = i < start ? bez(w, t0) : s[i], b = i + 1 > end ? bez(w, f) : s[i + 1];
      const dx = b.x - a.x, dy = b.y - a.y;
      const t = clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx ** 2 + dy ** 2 || 1), 0, 1);
      dist = Math.min(dist, (x - a.x - t * dx) ** 2 + (y - a.y - t * dy) ** 2);
    }
    if (dist >= best) continue;
    const source = routeSource(w);
    if (!source || hushed(source)) continue;
    best = dist;
    hit = { wood: w, source };
  }
  return hit;
}

let routeHover = null;
function clearRouteHover() {
  if (!routeHover) return;
  for (const n of routeHover.pages) n.el?.classList.remove("route-preview");
  routeHover = null;
  stage.classList.remove("on-route");
}
function setRouteHover(edge) {
  if (edge?.wood === routeHover?.wood && edge?.source === routeHover?.source) return;
  clearRouteHover();
  if (edge) {
    const { wood, source } = edge;
    // A stem ends at one page. A shared limb serves only the pages whose
    // solid or pending veins run through that piece of wood.
    const targets = wood.limb ? wood.pages.filter(lineOf(wood) ? continuesOnLimb : hasPendingVein) : [wood.node];
    const destinations = targets.filter((n) => n !== source && !hushed(n));
    const links = model.linksFrom.get(source.page.id);
    const traced = destinations.filter((n) => pictured(n.page) && links?.has(n.page.id));
    const pages = new Set([source, ...destinations]);
    routeHover = { wood, source, traced, pages, t0: performance.now() };
    for (const n of pages) n.el.classList.add("route-preview");
    stage.classList.add("on-route");
  }
  if (pointsShown) labelPass();
}

// Follow the branches where the destination grows out of the source.
// A link to another branch starts and ends at the two nodes.
function routeTrace(source, dest) {
  const moved = (n, p) => n.sway ? swayAt(n.sway, p) : p;
  let points;
  if (dest.parent?.id === source.page.id && !dest.lie) {
    points = [...dest.limbs, dest.segment].flatMap((w) => w.samples.map((p) => moved(swayPage(w), p)));
  } else {
    const from = moved(source, stopSpot(source)), to = moved(dest, stopSpot(dest));
    const lift = Math.min(24, Math.hypot(to.x - from.x, to.y - from.y) * 0.2);
    const curve = {
      from, to,
      c1: { x: lerp(from.x, to.x, 0.33), y: lerp(from.y, to.y, 0.33) + lift },
      c2: { x: lerp(from.x, to.x, 0.67), y: lerp(from.y, to.y, 0.67) + lift },
    };
    points = Array.from({ length: 25 }, (_, i) => bez(curve, i / 24));
  }
  let length = 0;
  return points.map((p, i) => {
    if (i) length += Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y);
    return { x: p.x, y: p.y, d: length, nx: 0, ny: 0 };
  });
}

function drawRouteHover(now, px) {
  if (!routeHover) return;
  const { source, traced, t0 } = routeHover;
  ctx.save();
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (const n of traced) {
    const pts = routeTrace(source, n), path = polyline(pts);
    ctx.lineCap = "round";
    ctx.strokeStyle = col("flowGlow"); ctx.lineWidth = 5 * px; ctx.stroke(path);
    ctx.strokeStyle = col("flowStrand"); ctx.lineWidth = 1.7 * px; ctx.stroke(path);
    if (reduceMotion) continue;
    const tail = 42 * px, distance = pts.at(-1).d;
    const travel = ((distance + tail) / px / COMET_SPEED) * 1000;
    const beat = Math.max(0, now - t0) % (travel + COMET_REST);
    if (beat < travel) comet(pts, (beat / travel) * (distance + tail), tail, null, col("flowCore"), 2 * px, 0.9);
  }
  ctx.restore();
}

// Offshoots start under the line that carries on through their fork.
// A piece can overlie an offshoot at either end, so honour both joins.
function veinPaintOrder(veins) {
  const beneath = new Map();
  for (const [w, { colour }] of veins) {
    const outgoing = w.next.filter((next) => veins.has(next) && !next.node?.entry && !next.node?.lie);
    if (outgoing.length < 2) continue;
    const continuing = outgoing.filter((next) => veins.get(next).colour === colour);
    if (!continuing.length) continue;
    const offshoots = outgoing.filter((next) => veins.get(next).colour !== colour);
    if (!offshoots.length) continue;
    for (const above of [w, ...continuing]) beneath.set(above, [...(beneath.get(above) ?? []), ...offshoots]);
  }
  const order = new Set();
  function visit(w) {
    if (order.has(w)) return;
    for (const under of beneath.get(w) ?? []) visit(under);
    order.add(w);
  }
  for (const w of veins.keys()) visit(w);
  return order;
}

// The lines, grown as far as fr, drawn after the leaves. veil: how much of
// the tree they are on shows, in a move (season-move.js)
function drawRoutes(fr, px, veil = 1) {
  if (fr < 0 || muteA >= 1 || !veil) return;
  // The casing first, all at once, so where veins meet at a fork it does
  // not cut across the vein that was there before
  const casing = new Path2D(), dashCasing = new Path2D();
  const veins = new Map(), dashed = [];
  for (const n of model.branches) {
    for (const w of [n.segment, ...new Set(n.kids.flatMap((k) => k.limbs))]) {
      const line = lineOf(w), pending = line ? null : pendingOn(w);
      if (!line && !pending) continue;
      const focused = w === routeHover?.wood;
      const f = grownOf(w, fr), t0 = w === n.segment ? entryT(n, px) : 0;
      if (f <= t0) continue;
      if (pending) {
        const path = new Path2D();
        partCurve(path, w, f);
        swayAdd(dashCasing, path, n);
        dashed.push({ n, pending, path, focused });
        continue;
      }
      const widen = 0.35 + 0.65 * smooth(0, 1, f), share = veinShare(w, f, widen);
      const path = new Path2D(), rim = new Path2D();
      stemPath(path, w, f, widen, 0, share, false, t0);
      stemPath(rim, w, f, widen, 0, Math.min(0.9, share * VEIN_RIM), false, t0);
      swayAdd(casing, rim, n);
      veins.set(w, { n, colour: line, path, focused });
    }
  }
  ctx.save();
  ctx.globalAlpha = (1 - muteA) * (routeHover ? 0.45 : 1) * veil;
  const paper = col("paper", 0.6);
  ctx.fillStyle = paper; ctx.fill(casing);
  if (dashed.length) {
    const unit = routeZoom() * px, width = 2.4 * unit;
    ctx.lineCap = "round";
    ctx.setLineDash([width * 3, 5.4 * unit]);
    ctx.strokeStyle = paper; ctx.lineWidth = width * VEIN_RIM;
    ctx.stroke(dashCasing);
    ctx.lineWidth = width;
    for (const { n, pending, path, focused } of dashed) {
      ctx.globalAlpha = routeAlpha(pending, focused) * veil;
      ctx.strokeStyle = pending.pendingColor ? routeStyle(pending.pendingColor) : col("nodeMuted");
      swayed(n, () => ctx.stroke(path));
    }
  }
  for (const w of veinPaintOrder(veins)) {
    const { n, path, focused } = veins.get(w);
    ctx.globalAlpha = routeAlpha(n, focused) * (w.lineA ?? 1) * veil;
    ctx.fillStyle = lineStyle(w);
    swayed(n, () => ctx.fill(path));
  }
  ctx.restore();
}

// Every page ends in a node at the end of its own stem, the fork its
// children leave from: one circle, the same size for every page, which a
// pointer finds (nodeAt, sections.js) and its label sits level with
// (points.js). It says, as a search result's dot does: filled for a page the
// browser opened, a hollow ring for a pending one; in its line's colour for
// a page a person can click to, in muted ink otherwise.
// Hovered, focused or selected, it swells a little inside
// an ink ring. Nodes come in as the veins reach them, and stay over the
// lifted wood while another page is hovered, faint, so the next is easy to
// find
const NODE_R = 4.4, NODE_RIM = 1.6, NODE_RING = 1.5;
// One size for every node; a little smaller on a tree drawn small
const nodeR = () => NODE_R * (0.6 + 0.4 * routeZoom());
// On a fir (fir.js) a standing page's node is a bauble hung from the end of
// its bough by a thread, swinging a little in its own time: bigger than a
// node, matt, under a small cap. It says what a node says: a ball in its
// line's colour for a page the browser opened, a clear one, its rim alone,
// for a pending page. On a plum (plum.js) it is a red pocket hung the same way
// (drawPocket, new-year.js)
const BAUBLE_R = 1.7, BAUBLE_THREAD = 12;
const hungNodes = () => !!model?.fir || inPlum();
// What lies on the ground hangs nothing; the young trees of an open plot do
const hangs = (n) => !groundRootOf(n) || !!saplingOf(n);
const baubled = (n) => hungNodes() && hangs(n);
// A bauble is a thing on the tree, so it grows with the tree as the view
// comes closer: how many times its size at the whole tree's view, and its
// radius on the screen now
// (smaller on the short plums of an open plot, so their trunks are seen)
const baubleZoom = () => clamp(cam.k / treeView().k, 1, 8) * (bedOpen && inPlum() ? 0.78 : 1);
const baubleR = () => nodeR() * BAUBLE_R * baubleZoom();
// Half as wide, and as tall, as what hangs there: a bauble or a red pocket
const hungWide = () => baubleR() * (inPlum() ? POCKET_W : 1), hungTall = () => baubleR() * (inPlum() ? POCKET_H : 1);
// How far round its thread a bauble has swung now, in radians
function baubleSwing(n) {
  if (reduceMotion) return 0;
  const own = (hash(`bauble:${n.page.path}`) % 1000) / 1000, t = performance.now() / 1000;
  return 0.075 * Math.sin(t * (1.5 + 0.5 * own) + own * TAU) + 0.03 * Math.sin(t * 0.63 + own * 9);
}
// Where a page's node is: the end of its stem, or hung under it, or, as the
// tree turns into another season's, on its way between the two
function stopSpot(n) {
  const p = n.segment.to;
  if (!hangs(n)) return p;
  const drop = (as) => (!as ? 0 : as === "newYear" ? BAUBLE_THREAD * 0.75 * baubleZoom() + baubleR() * POCKET_H : BAUBLE_THREAD * baubleZoom() + baubleR());
  const t = n.turn, down = t ? lerp(drop(t.from), drop(t.to), smooth(0, 1, t.v)) : drop(dressOf(model));
  return down ? { x: p.x, y: p.y - down / cam.k } : p;
}
// A node's alpha: the page in hand at full strength, the rest fading under a
// hover and a search that doesn't match them
function nodeAlpha(n) {
  if (n === hotSec || n === focusSec || n.page === selectedPage() || routeHover?.pages.has(n)) return 1;
  return (1 - 0.7 * muteA) * (1 - 0.7 * searchDim(n.page)) * (routeHover ? 0.55 : 1);
}
function drawStops(vf, px) {
  if (!pointsShown || vf < 0) return;
  ctx.save();
  const r = nodeR();
  const node = (n) => {
    if (hushed(n)) return;
    const s = n.segment;
    // The farthest page's node is whole once the veins have reached the end of the wood
    const look = nodeLook(n), come = (vf >= model.maxArc ? 1 : clamp((vf - s.arc1) / 24, 0, 1)) * Math.min(1, look.k * 2);
    if (!come) return;
    let p = stopSpot(n);
    const ball = !!look.as && hangs(n), colour = s.shade ?? (n.routeColor ? routeStyle(n.routeColor) : col(ball && look.as === "christmas" && saplingOf(n) ? "silver" : "nodeMuted"));
    const held = n === hotSec || n === focusSec || n.page === selectedPage() || n === routeHover?.source;
    const R = (held ? 1.3 : 1) * (ball ? baubleR() : r) * px * look.k;
    ctx.globalAlpha = nodeAlpha(n) * come * (n.fade ?? 1);
    const traced = routeHover?.pages.has(n), pocket = ball && look.as === "newYear";
    if (ball) {
      // Swung about the end of its bough, on its thread, under its cap
      const sw = baubleSwing(n), len = Math.max(s.to.y - p.y, px);
      p = { x: s.to.x + Math.sin(sw) * len, y: s.to.y - Math.cos(sw) * len };
      const q = px * baubleZoom(), ux = (s.to.x - p.x) / len, uy = (s.to.y - p.y) / len, cap = { x: p.x + ux * (R + 1.2 * q), y: p.y + uy * (R + 1.2 * q) };
      if (pocket) {
        ctx.strokeStyle = col("ingotShade"); ctx.lineWidth = 0.8 * q; ctx.lineCap = "butt";
        ctx.beginPath(); ctx.moveTo(s.to.x, s.to.y); ctx.lineTo(p.x + ux * R * POCKET_H, p.y + uy * R * POCKET_H); ctx.stroke();
        drawPocket(p, { x: ux, y: uy }, R, px, { colour, opened: n.page.status === "observed", solid: come * (n.fade ?? 1), ring: held || traced ? col(traced ? "flowStrand" : "nodeHeld") : null });
        return;
      }
      ctx.strokeStyle = col("baubleCap", 0.9); ctx.lineWidth = 0.7 * q; ctx.lineCap = "butt";
      ctx.beginPath(); ctx.moveTo(s.to.x, s.to.y); ctx.lineTo(cap.x, cap.y); ctx.stroke();
      ctx.lineWidth = 2.6 * q; ctx.beginPath(); ctx.moveTo(p.x + ux * (R - 0.4 * q), p.y + uy * (R - 0.4 * q)); ctx.lineTo(cap.x, cap.y); ctx.stroke();
      // Solid, however faint it is drawn: a muted ball is paler, and no needles show through it
      const faint = ctx.globalAlpha;
      ctx.globalAlpha = come * (n.fade ?? 1);
      ctx.fillStyle = col("paper"); ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = faint;
    } else {
      ctx.fillStyle = col("paper"); ctx.beginPath(); ctx.arc(p.x, p.y, R + NODE_RIM * px, 0, Math.PI * 2); ctx.fill();
    }
    if (n.page.status === "observed") { ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, Math.PI * 2); ctx.fill(); }
    else {
      ctx.strokeStyle = colour; ctx.lineWidth = NODE_RING * px;
      ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0, R - (NODE_RING / 2) * px), 0, Math.PI * 2); ctx.stroke();
    }
    if (ball) {
      // Matt, and round: lit softly from up and to the left, in shade below
      const k = n.page.status === "observed" ? 1 : 0.5, round = ctx.createRadialGradient(p.x - R * 0.32, p.y + R * 0.36, R * 0.05, p.x - R * 0.1, p.y + R * 0.12, R * 1.08);
      round.addColorStop(0, col("baubleGlint", 0.26 * k)); round.addColorStop(0.5, col("baubleGlint", 0)); round.addColorStop(0.62, col("baubleShade", 0)); round.addColorStop(1, col("baubleShade", 0.34 * k));
      ctx.fillStyle = round; ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = col("baubleShade", 0.22); ctx.lineWidth = 0.6 * px; ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0, R - 0.3 * px), 0, Math.PI * 2); ctx.stroke();
    }
    if (held || traced) {
      ctx.strokeStyle = col(traced ? "flowStrand" : "nodeHeld"); ctx.lineWidth = NODE_RING * px;
      ctx.beginPath(); ctx.arc(p.x, p.y, R + (NODE_RIM + NODE_RING / 2) * px, 0, Math.PI * 2); ctx.stroke();
    }
  };
  // The page in hand last, over its neighbours
  const last = model.branches.filter((n) => n === hotSec || n === focusSec || n.page === selectedPage() || routeHover?.pages.has(n));
  for (const n of model.branches) if (!last.includes(n)) swayed(n, () => node(n));
  for (const n of last) swayed(n, () => node(n));
  ctx.restore();
}
