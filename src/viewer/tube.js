// ---------- Tube map: the card in a replay -----------------------------------------------------
// In a replay the card shows the open page as a station on a tube map, not
// the whole tree. Below it, the ways in: a line for each page the browser
// went from to this one, run up from the root along the tree's way to that
// page, so ways that share pages share track. The primary line is the way the
// replay walks. Above it, a coloured fan of the pages it leads to. Stations
// and hops keep their elements between maps, so when the open page changes
// they slide and reshape by CSS transitions (transform, d); new hops grow
// out from the open page
const tubeSvg = $("tube"), tubeHops = $("tubeHops"), tubeStations = $("tubeStations"), tubeHere = $("tubeHere");
const SVG_NS = "http://www.w3.org/2000/svg";
const svgEl = (tag, cls) => { const e = document.createElementNS(SVG_NS, tag); if (cls) e.setAttribute("class", cls); return e; };
// Every hop is drawn with the same commands, so any two can morph
const HOP_POINTS = 8;
const canMorphD = CSS.supports?.("d", 'path("M0 0")') ?? false;
const tubeMeasure = document.createElement("canvas").getContext("2d");
const stationEls = new Map(), hopEls = new Map();
let tubeShown = null;
const tubeSize = { w: 0, h: 0 };

// Sizes by card width: a phone's card has no room for names
const tubeSizes = (w) => (w < 180
  ? { names: false, maxIn: 2, maxOut: 3, gap: 4.4, r: 2.4, rHere: 4.8, rail: 3.7, outRail: 3.2, lane: 36, pad: 10, font: 0, top: 12, fan: 28, lift: 0, caps: false }
  : w < 250
    ? { names: true, maxIn: 2, maxOut: 3, gap: 4.9, r: 3.1, rHere: 5.8, rail: 4.1, outRail: 3.6, lane: 70, pad: 12, font: 10, top: 32, fan: 40, lift: 8, caps: false }
    : { names: true, maxIn: 3, maxOut: 4, gap: 5.6, r: 3.5, rHere: 6.4, rail: 4.5, outRail: 4, lane: 84, pad: 14, font: 11, top: 52, fan: 60, lift: 12, caps: true });

// The pages the browser went from to this one: the tree's way first, then
// the rest by how near the root they are. A page whose own way passes
// through this one is a way back, not a way in
function waysIn(t) {
  const ways = [];
  if (t.parent) ways.push({ from: t.parent, seen: t.via != null });
  const others = [];
  for (const l of model.crossLinks) {
    if (l.b !== t || ways.some((w) => w.from === l.a.page) || others.some((w) => w.from === l.a.page)) continue;
    if (chainOf(l.a.page).includes(t)) continue;
    others.push({ from: l.a.page, seen: true });
  }
  const depth = (p) => chainOf(p).length;
  others.sort((a, b) => depth(a.from) - depth(b.from) || a.from.path.localeCompare(b.from.path));
  return ways.concat(others);
}
// Where it leads: its pages on the tree, then other pages it links to
function waysOut(t, shown) {
  const outs = t.kids.map((k) => ({ to: k.page, seen: k.via != null }));
  for (const l of model.crossLinks) if (l.a === t && !outs.some((o) => o.to === l.b.page)) outs.push({ to: l.b.page, seen: true });
  const opened = (p) => (p.status === "observed" ? 0 : 1);
  return outs.filter((o) => !shown.has(o.to.id)).sort((a, b) => opened(a.to) - opened(b.to) || a.to.path.localeCompare(b.to.path));
}

// A hop going up from (x1, y1) to (x2, y2) in tube style: straight, a 45°
// bend, straight. "early" bends just above the lower station (lines leaving
// a bundle), "late" just under the upper one (lines joining it). With a
// lane, a hop that skips rows leaves for its own lane early and joins late,
// so it never seems to stop at a station it passes. Too wide for 45°, it
// takes one straight slant instead
function octi(x1, y1, x2, y2, m, place, lane = null) {
  const dx = x2 - x1, ad = Math.abs(dx), room = Math.max(0, y1 - y2 - 2 * m);
  if (lane !== null && Math.abs(lane - x1) + Math.abs(x2 - lane) > ad + 0.5 && Math.abs(lane - x1) + Math.abs(x2 - lane) <= room) {
    const d1 = Math.abs(lane - x1), d2 = Math.abs(x2 - lane);
    return [{ x: x1, y: y1 }, { x: x1, y: y1 - m }, { x: lane, y: y1 - m - d1 }, { x: lane, y: y2 + m + d2 }, { x: x2, y: y2 + m }, { x: x2, y: y2 }];
  }
  if (ad < 0.5) return [{ x: x1, y: y1 }, { x: x2, y: y2 }];
  if (ad <= room) {
    const ys = place === "early" ? y1 - m : place === "late" ? y2 + m + ad : (y1 + y2 + ad) / 2;
    return [{ x: x1, y: y1 }, { x: x1, y: ys }, { x: x2, y: ys - ad }, { x: x2, y: y2 }];
  }
  return [{ x: x1, y: y1 }, { x: x1, y: y1 - m }, { x: x2, y: y2 + m }, { x: x2, y: y2 }];
}
// Points to a path with rounded bends, always HOP_POINTS long
function hopD(pts, R = 7) {
  const P = pts.slice();
  while (P.length < HOP_POINTS) P.push(P[P.length - 1]);
  const f = (v) => Math.round(v * 10) / 10;
  let d = `M${f(P[0].x)} ${f(P[0].y)}`;
  for (let i = 1; i < P.length - 1; i++) {
    const a = P[i - 1], p = P[i], b = P[i + 1];
    const l1 = Math.hypot(p.x - a.x, p.y - a.y), l2 = Math.hypot(b.x - p.x, b.y - p.y), r = Math.min(R, l1 / 2, l2 / 2);
    const u = l1 ? r / l1 : 0, v = l2 ? r / l2 : 0;
    d += `L${f(p.x - (p.x - a.x) * u)} ${f(p.y - (p.y - a.y) * u)}Q${f(p.x)} ${f(p.y)} ${f(p.x + (b.x - p.x) * v)} ${f(p.y + (b.y - p.y) * v)}`;
  }
  const z = P[P.length - 1];
  return d + `L${f(z.x)} ${f(z.y)}`;
}
// Where the hops cross height y, to keep names clear of them
function hopXsAt(hops, y) {
  const xs = [];
  for (const h of hops) for (let i = 1; i < h.pts.length; i++) {
    const a = h.pts[i - 1], b = h.pts[i];
    if ((y - a.y) * (y - b.y) > 0 || a.y === b.y) continue;
    xs.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
  }
  return xs;
}
function fitName(text, px, weight, max) {
  if (max < 18) return "";
  tubeMeasure.font = `${weight} ${px}px ${getComputedStyle(tubeSvg).fontFamily}`;
  if (tubeMeasure.measureText(text).width <= max) return text;
  let s = text;
  while (s.length > 1 && tubeMeasure.measureText(s + "…").width > max) s = s.slice(0, -1);
  return s.length > 1 ? s.trimEnd() + "…" : "";
}

// A path too long for its room keeps its first and last parts:
// /dashboard/…/runs/:runId
function fitPath(path, px, max) {
  tubeMeasure.font = `400 ${px}px ui-monospace,SFMono-Regular,Menlo,monospace`;
  const fits = (s) => tubeMeasure.measureText(s).width <= max;
  if (fits(path)) return path;
  const segs = path.split("/").filter(Boolean);
  for (let keep = segs.length - 2; keep >= 1; keep--) {
    const s = `/${segs[0]}/…/${segs.slice(segs.length - keep).join("/")}`;
    if (fits(s)) return s;
  }
  for (let keep = segs.length - 1; keep >= 1; keep--) { const s = `/…/${segs.slice(segs.length - keep).join("/")}`; if (fits(s)) return s; }
  return fitName(path, px, 400, max);
}
// The batch of earlier stops shown while this page's map is open
let wayPage = 0;

function tubeLayout(target, w, h) {
  const S = tubeSizes(w), t = model.info.get(target.id), cx = Math.round(w / 2);
  const ins = waysIn(t);
  const routes = ins.slice(0, S.maxIn).map((way, i) => ({ way, chain: chainOf(way.from), cls: ["primary", "a", "b"][i] }));
  // Lanes: ways that share pages sit side by side, and the primary way runs up
  // the middle with the others either side of it
  const laneOrder = (group, depth) => {
    if (group.length < 2) return group;
    const parts = new Map();
    for (const r of group) { const next = r.chain[depth + 1], k = next ? next.page.id : `end:${r.cls}`; if (!parts.has(k)) parts.set(k, []); parts.get(k).push(r); }
    const list = [...parts.values()].map((g) => laneOrder(g, depth + 1));
    const primary = list.findIndex((g) => g.some((r) => r.cls === "primary")), mid = primary >= 0 ? list.splice(primary, 1)[0] : [];
    const left = [], right = [];
    list.forEach((g, i) => (i % 2 ? left.unshift(g) : right.push(g)));
    return [...left, mid, ...right].flat();
  };
  const lanes = laneOrder(routes, 0);
  const shown = new Set([target.id, ...routes.flatMap((r) => r.chain.map((n) => n.page.id))]);
  const outsAll = waysOut(t, shown);
  const yRoot = h - (S.names ? 24 : 12), yOut = S.top, m = S.rHere + 3;
  const rows = Math.max(0, ...routes.map((r) => r.chain.length));
  // With names, where it leads is a pyramid: the inner lines reach highest,
  // the outer ones stop a tier lower, so each name sits beside its line's
  // end, outwards, over the shorter lines, and never needs cutting. Every
  // page is shown while the ways in keep a readable row height
  const tierH = S.font + 7, yTop = S.caps ? 36 : 14, rise = 10, edgeOut = S.r + 6;
  const fanFoot = (k) => yTop + (Math.ceil(k / 2) - 1) * tierH + rise + S.lift + m;
  let outs = outsAll.slice(0, S.maxOut);
  if (S.names) {
    const yMax = routes.length ? yRoot - rows * S.font * 3 : Infinity;
    let k = outsAll.length;
    while (k > 1 && fanFoot(k) > yMax) k--;
    outs = outsAll.slice(0, k);
  }
  const yT = !routes.length ? yRoot : !outs.length ? (S.names ? 34 : 14) : S.names ? fanFoot(outs.length) : yOut + S.fan;
  const step = rows ? (yRoot - yT) / rows : 0;

  const stations = new Map();
  const station = (page, kind, y) => {
    if (!stations.has(page.id)) stations.set(page.id, { page, kind, y, xs: [], color: model.info.get(page.id).routeColor });
    return stations.get(page.id);
  };
  // Lanes no wider than a row allows, so every bend is 45°
  const n = lanes.length, laneW = clamp(Math.min(step - 2 * (S.r + 3), (w - 2 * S.pad) / Math.max(n, 2)), S.lane * 0.45, S.lane);
  const laneX = (r) => cx + (lanes.indexOf(r) - (n - 1) / 2) * laneW;
  // Each way's x at each of its stations: the middle of the ways through
  // that station, each a gap apart
  const xOn = new Map();
  for (const r of routes) {
    const xs = r.chain.map((node, i) => {
      const through = lanes.filter((o) => o.chain[i] === node), mid = through.reduce((s, o) => s + laneX(o), 0) / through.length;
      return mid + (through.indexOf(r) - (through.length - 1) / 2) * S.gap;
    });
    xOn.set(r, xs);
  }
  // Pack the ways in from the root up. At a dead end, keep the hop to the
  // nearest stop as context. Longer ways show intermediate rows in batches.
  const tight = S.names ? Math.round(S.font * 2.3) : 12, bendH = 2 * (S.r + 3);
  const minGap = (a, b) => tight + (b === a + 1 ? 0 : S.names ? 10 : 4);
  const gapH = (a, b) => {
    let dx = 0;
    for (const r of routes) if (r.chain.length > b) dx = Math.max(dx, Math.abs(xOn.get(r)[b] - xOn.get(r)[a]));
    return Math.max(minGap(a, b), dx > 0.5 ? dx + bendH : 0);
  };
  let vis = [...Array(rows).keys()], rowYs = new Map(vis.map((i) => [i, yRoot - i * step]));
  const blocks = [];
  const pinNearest = !outs.length;
  if (rows > (pinNearest ? 2 : 1)) {
    const nearest = rows - 1;
    const yNear = yT + Math.max(pinNearest ? step : 0, S.caps ? tight : S.names ? 16 : 12);
    const room = yRoot - yNear;
    const height = (v, gap) => v.slice(1).reduce((sum, b, j) => sum + gap(v[j], b), 0);
    const mid = vis.slice(1, -1).reverse();
    const pageRows = (p, k) => [0, ...mid.slice(p * k, (p + 1) * k).reverse(), nearest];
    // Start with the most rows that could fit even on a straight line.
    let k = Math.max(1, Math.min(Math.floor(room / tight) - 1, mid.length));
    while (k > 1 && Array.from({ length: Math.ceil(mid.length / k) }, (_, p) => p).some((p) => height(pageRows(p, k), gapH) > room)) k--;
    const p = clamp(wayPage, 0, Math.max(0, Math.ceil(mid.length / k) - 1));
    vis = pageRows(p, k);

    // On the shortest cards a bend may have to give up some of its room.
    const needed = height(vis, gapH), minimum = height(vis, minGap);
    const bendRoom = needed > room ? clamp((room - minimum) / (needed - minimum), 0, 1) : 1;
    rowYs = new Map([[0, yRoot]]);
    vis.slice(1).forEach((b, j) => {
      const a = vis[j];
      const gap = minGap(a, b) + bendRoom * (gapH(a, b) - minGap(a, b));
      rowYs.set(b, pinNearest && b === nearest ? yNear : rowYs.get(a) - gap);
      if (b === a + 1) return;
      const hidden = new Set(routes.flatMap((r) => r.chain.filter((node, i) => i > a && i < b).map((node) => node.page.id)));
      const older = a === 0;
      blocks.push({ y: (rowYs.get(a) + rowYs.get(b)) / 2, n: hidden.size, to: p + (older ? 1 : -1), older });
    });
  }
  const rowY = (i) => rowYs.get(i);
  const hops = [], keys = new Set();
  const hop = (from, to, cls, pts, seen, order, color = model.info.get(to.id).routeColor) => {
    let key = `${from.id}>${to.id}`;
    if (keys.has(key)) key += `#${cls}`;
    keys.add(key);
    hops.push({ key, cls, pts, seen, order, color });
  };
  for (const r of routes) {
    const xs = xOn.get(r), at = vis.filter((i) => i < r.chain.length), last = at[at.length - 1];
    // A hop across hidden stops is seen only if every link along it was
    const seenTo = (a, b) => r.chain.slice(a + 1, b + 1).every((node) => node.via != null);
    at.forEach((i, j) => {
      const node = r.chain[i];
      const st = station(node.page, i ? "stop" : "root", rowY(i));
      st.xs.push(xs[i]);
      st.cls ??= r.cls;
      const b = at[j + 1];
      if (b !== undefined) hop(node.page, r.chain[b].page, r.cls, octi(xs[i], rowY(i), xs[b], rowY(b), S.r + 3, "early", laneX(r)), seenTo(i, b), last + 1 - i);
    });
    const tx = cx + (lanes.indexOf(r) - (n - 1) / 2) * S.gap;
    const seen = seenTo(last, r.chain.length - 1) && r.way.seen;
    // A connecting route keeps its own colour into the interchange.
    const color = r.cls === "primary" ? t.routeColor : r.chain.at(-1).routeColor;
    hop(r.chain[last].page, target, r.cls, octi(xs[last], rowY(last), tx, yT, S.r + 3, "late", vis.some((i) => i > last) ? laneX(r) : null), seen, 1, color);
  }
  const here = station(target, "here", yT);
  here.xs.push(...lanes.map((r) => cx + (lanes.indexOf(r) - (n - 1) / 2) * S.gap));
  const moreOut = outsAll.length - outs.length;
  if (S.names && outs.length) {
    tubeMeasure.font = `400 ${S.font}px ${getComputedStyle(tubeSvg).fontFamily}`;
    const wOf = (o) => (o.w ??= tubeMeasure.measureText(o.to.label).width);
    const N = outs.length, odd = N % 2 === 1;
    // The longest names take the places with most room: the middle, then
    // the inner places either side
    const byW = [...outs].sort((a, b) => wOf(b) - wOf(a));
    const mid = odd ? byW.shift() : null, left = [], right = [];
    byW.forEach((o, i) => (i % 2 ? right : left).push(o));
    // u is the distance from the card's edge: spread evenly, pushed in as
    // far as a name needs, at least 12 apart
    const place = (inner, lim, toX, side) => {
      const outer = [...inner].reverse(), n = outer.length, us = [];
      outer.forEach((o, i) => { us[i] = Math.max(S.pad + ((lim - S.pad) * (i + 1)) / (n + 0.5), 8 + edgeOut + wOf(o), i ? us[i - 1] + 12 : 0); });
      for (let i = n - 1; i >= 0; i--) us[i] = Math.min(us[i], i === n - 1 ? lim : us[i + 1] - 12);
      outer.forEach((o, i) => Object.assign(o, { x1: toX(us[i]), side, room: us[i] - edgeOut - 8, tier: n - 1 - i + (odd ? 1 : 0), bend: i }));
      return outer;
    };
    const gapMid = odd ? 18 : 10;
    const order = [
      ...place(left, cx - gapMid, (u) => u, "left"),
      ...(mid ? [Object.assign(mid, { x1: cx, side: "right", room: w - cx - edgeOut - 8, tier: 0, bend: null })] : []),
      ...place(right, w - cx - gapMid, (u) => w - u, "right").reverse(),
    ];
    order.forEach((o, j) => {
      const x0 = cx + (j - (N - 1) / 2) * S.gap, yEnd = yTop + o.tier * tierH;
      here.xs.push(x0);
      const st = station(o.to, "next", yEnd);
      st.xs.push(o.x1);
      Object.assign(st, { cls: "out", outSide: o.side, room: o.room });
      // A comb: each line turns level and up again, the outer ones lower,
      // so none cross
      const yb = yT - S.lift - m - (o.bend ?? 0) * S.gap * 1.2;
      const pts = o.bend === null ? [{ x: x0, y: yT }, { x: o.x1, y: yEnd }] : [{ x: x0, y: yT }, { x: x0, y: yb }, { x: o.x1, y: yb }, { x: o.x1, y: yEnd }];
      hop(target, o.to, "out", pts, o.seen, 1);
    });
  } else {
    // Without names (a phone's card) a plain fan to the top row
    const slot = (w - 2 * S.pad) / Math.max(outs.length, 1);
    outs.forEach((o, j) => {
      const x0 = cx + (j - (outs.length - 1) / 2) * S.gap, x1 = S.pad + slot * (j + 0.5);
      here.xs.push(x0);
      const st = station(o.to, "next", yOut);
      st.xs.push(x1);
      st.cls = "out";
      o.x0 = x0; o.x1 = x1;
    });
    const room = yT - S.lift - yOut - 2 * m;
    for (const side of [-1, 1]) {
      const wide = outs.filter((o) => Math.sign(o.x1 - o.x0) === side && Math.abs(o.x1 - o.x0) > room).sort((a, b) => Math.abs(b.x1 - b.x0) - Math.abs(a.x1 - a.x0));
      wide.forEach((o, k) => { const yb = yT - m - S.lift - k * S.gap * 1.2; o.pts = [{ x: o.x0, y: yT }, { x: o.x0, y: yb }, { x: o.x1, y: yb }, { x: o.x1, y: yOut }]; });
    }
    for (const o of outs) hop(target, o.to, "out", o.pts ?? [{ x: o.x0, y: yT }, ...octi(o.x0, yT - S.lift, o.x1, yOut, m, "early")], o.seen, 1);
  }
  if (!here.xs.length) here.xs.push(cx);

  // Shapes and names, as on a tube map: a stop on one line is a tick in
  // that line's colour, on the side of its name; a line's far end is a bar
  // across it; the open page, the root, a stop shared by several ways and a
  // page never opened are rings
  const list = [...stations.values()];
  const tick = S.r * 1.8, bar = S.r * 2 + 2;
  for (const st of list) {
    const lo = Math.min(...st.xs), hi = Math.max(...st.xs);
    st.x = (lo + hi) / 2; st.half = (hi - lo) / 2;
    st.r = st.kind === "here" ? S.rHere : S.r;
    st.pending = st.page.status !== "observed";
    st.shape = st.pending || st.kind === "here" || st.kind === "root" || st.xs.length > 1 ? "ring" : st.kind === "next" ? "end" : "tick";
    const left = st.kind !== "here" && st.kind !== "next" && st.x < cx - 2;
    st.side = st.kind === "next" ? st.outSide ?? "up" : left ? "left" : "right";
    const r = st.r, lw = st.cls === "primary" ? S.rail : S.outRail;
    st.box = st.shape === "ring" ? { x: -st.half - r, y: -r, w: 2 * (st.half + r), h: 2 * r, rx: r }
      : st.shape === "end" ? { x: -bar / 2, y: -lw / 2, w: bar, h: lw, rx: lw / 2 }
      : { x: left ? -tick : 0, y: -lw / 2, w: tick, h: lw, rx: lw / 2 };
    st.edge = st.shape === "tick" ? tick + 4 : st.shape === "end" ? bar / 2 + 4 : st.half + r + 5;
    st.name = ""; st.sub = "";
    if (!S.names) continue;
    const label = st.page.label;
    if (st.kind === "next") { st.name = fitName(label, S.font, 400, st.room); continue; }
    const bold = st.kind === "here", px = bold ? S.font + 1.5 : S.font;
    const xsHere = hopXsAt(hops, st.y);
    const start = left ? st.x - st.edge : st.x + st.edge;
    const blocks = xsHere.filter((x) => (left ? x < start + 1 : x > start - 1)).map((x) => Math.abs(x - start) - 6);
    const room = Math.min(left ? start - 6 : w - 6 - start, ...blocks);
    st.name = fitName(label, px, bold ? 600 : 400, room);
    if (bold && S.caps && st.page.path !== "/") st.sub = fitPath(st.page.path, S.font - 1.5, room);
  }
  // Which way is which, in small capitals at the left edge
  const notes = [];
  if (S.caps && outs.length) notes.push({ x: S.pad - 4, y: 14, anchor: "start", text: moreOut ? `Leads to · ${moreOut} more` : "Leads to", cls: "tube-cap" });
  else if (S.names && moreOut) notes.push({ x: w - S.pad, y: yTop, anchor: "end", text: `${moreOut} more` });
  if (blocks.length) {
    tubeMeasure.font = `600 10px ${getComputedStyle(tubeSvg).fontFamily}`;
    for (const bl of blocks) {
      const xs = hopXsAt(hops, bl.y), left = Math.min(cx, ...xs) - 10, right = Math.max(cx, ...xs) + 10;
      const label = bl.older ? `View ${bl.n} more` : "View newer";
      const text = S.names ? label : bl.older ? "More" : "Newer";
      const rightRoom = w - right;
      const toRight = rightRoom >= tubeMeasure.measureText(text).width + 8 || rightRoom >= left;
      notes.push({ ...bl, x: toRight ? right : left, anchor: toRight ? "start" : "end", text });
    }
  }
  if (routes.length && S.names) {
    const k = ins.length - routes.length;
    if (S.caps) notes.push({ x: S.pad - 4, y: h - 12, anchor: "start", text: k ? `Ways in · ${k} more` : "Ways in", cls: "tube-cap" });
    else if (k) notes.push({ x: S.pad - 4, y: h - 8, anchor: "start", text: `${k} more way${k === 1 ? "" : "s"} in` });
  }
  return { stations: list, hops, notes, here, S };
}

// Draws a layout into the svg, keeping elements by page and by hop
// The map is of the page the replay is on: stepping back along a page's
// way moves the map back to each page on it
const tubePage = () => replay.steps[replay.i]?.page ?? pageOfNode(replay.target);
function followTube() {
  if (mode === "replay" && replay && tubeShown !== tubePage().id) renderTube();
  else placeHere();
}
function renderTube() {
  if (mode !== "replay" || !replay || !model || model.empty) return;
  const w = tubeSvg.clientWidth, h = tubeSvg.clientHeight;
  if (!w || !h) return;
  tubeSize.w = w; tubeSize.h = h;
  tubeSvg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  const target = tubePage(), fresh = [];
  if (tubeShown !== target.id) wayPage = 0;
  const map = tubeLayout(target, w, h);
  tubeSvg.style.setProperty("--tube-rail", `${map.S.rail}px`);
  tubeSvg.style.setProperty("--tube-out-rail", `${map.S.outRail}px`);
  // A first map waits for the card to fade in before drawing its paths.
  const first = !stationEls.size, wait = first && !reduceMotion ? 260 : 0;
  tubeSvg.setAttribute("aria-label", `Ways in and out of ${target.label}`);
  tubeShown = target.id;

  const liveSt = new Set();
  for (const st of map.stations) {
    liveSt.add(st.page.id);
    let g = stationEls.get(st.page.id);
    if (!g) {
      g = svgEl("g", "tube-st");
      g.setAttribute("role", "button");
      g.setAttribute("tabindex", "0");
      const inner = svgEl("g", "tube-st-in"), hit = svgEl("circle", "tube-hit"), dot = svgEl("rect", "tube-dot"), name = svgEl("text", "tube-name"), sub = svgEl("text", "tube-path"), tip = svgEl("title");
      hit.setAttribute("r", 11);
      inner.append(hit, dot, name, sub);
      g.append(tip, inner);
      const id = st.page.id;
      // A station opens that page's own map, even a page on this replay
      g.addEventListener("click", () => choose(id, { fresh: true }));
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(id, { fresh: true }); } });
      g.style.transform = `translate(${st.x}px,${st.y}px)`;
      g.classList.add("enter");
      tubeStations.append(g);
      stationEls.set(st.page.id, g);
      fresh.push(g);
    }
    g.classList.remove("leave");
    g.lastChild.style.transitionDelay = "";
    g.setAttribute("class", `tube-st ${st.kind} ${st.shape} ${st.cls ?? ""}${st.pending ? " pending" : ""}${g.classList.contains("enter") ? " enter" : ""}`);
    g.style.setProperty("--tube-route", st.color ?? "");
    g.setAttribute("aria-label", st.kind === "here" ? `${st.page.label}, open` : `${st.page.label}: open its way`);
    g.firstChild.textContent = `${st.page.label} · ${st.page.path}`;
    g.style.transform = `translate(${st.x}px,${st.y}px)`;
    const dot = g.querySelector(".tube-dot"), name = g.querySelector(".tube-name"), sub = g.querySelector(".tube-path");
    const b = st.box;
    for (const [k, v] of [["x", b.x], ["y", b.y], ["width", b.w], ["height", b.h], ["rx", b.rx]]) dot.style[k] = `${v}px`;
    name.textContent = st.name;
    sub.textContent = st.sub;
    if (st.side === "up") { name.setAttribute("x", 0); name.setAttribute("y", -st.r - 8); name.setAttribute("text-anchor", "middle"); }
    else {
      const e = st.side === "left" ? -st.edge : st.edge, anchor = st.side === "left" ? "end" : "start";
      name.setAttribute("x", e); name.setAttribute("y", st.sub ? -6 : 0); name.setAttribute("text-anchor", anchor);
      sub.setAttribute("x", e); sub.setAttribute("y", 8); sub.setAttribute("text-anchor", anchor);
    }
  }
  for (const [id, g] of stationEls) if (!liveSt.has(id) && !g.classList.contains("leave")) {
    g.classList.add("leave");
    g.removeAttribute("tabindex");
    setTimeout(() => { if (g.classList.contains("leave")) { g.remove(); stationEls.delete(id); } }, 360);
  }

  const liveHop = new Set(), grow = [];
  for (const hp of map.hops) {
    liveHop.add(hp.key);
    let p = hopEls.get(hp.key);
    const d = hopD(hp.pts);
    if (!p) {
      p = svgEl("path");
      // Grows from the end at the open page: the top of a way in, the
      // foot of a way out
      const at = hp.cls === "out" ? hp.pts[0] : hp.pts[hp.pts.length - 1];
      const start = hopD([at]);
      p.setAttribute("d", start);
      if (canMorphD) p.style.d = `path("${start}")`;
      p.classList.add("enter");
      tubeHops.append(p);
      hopEls.set(hp.key, p);
      grow.push([p, hp]);
    }
    p.setAttribute("class", `tube-hop ${hp.cls}${hp.seen ? "" : " unseen"}${p.classList.contains("enter") ? " enter" : ""}`);
    p.style.setProperty("--tube-route", hp.color ?? "");
    p.style.transitionDelay = "";
    if (!grow.some(([q]) => q === p)) { p.setAttribute("d", d); if (canMorphD) p.style.d = `path("${d}")`; }
    p.dataset.d = d;
  }
  for (const [key, p] of hopEls) if (!liveHop.has(key) && !p.classList.contains("leave")) {
    p.classList.add("leave");
    setTimeout(() => { if (p.classList.contains("leave")) { p.remove(); hopEls.delete(key); } }, 360);
  }
  // Draw the primary line on top of the others.
  for (const cls of ["out", "b", "a", "primary"]) for (const p of tubeHops.querySelectorAll(`.tube-hop.${cls}:not(.leave)`)) tubeHops.append(p);

  const notes = $("tubeNotes");
  const focusDirection = document.activeElement?.closest?.(".tube-more")?.dataset.direction;
  notes.replaceChildren(...map.notes.map((nt) => {
    const t = svgEl("text", nt.to == null ? nt.cls ?? "tube-note" : "tube-more");
    t.setAttribute("x", nt.x); t.setAttribute("y", nt.y); t.setAttribute("text-anchor", nt.anchor); t.textContent = nt.text;
    if (nt.to != null) {
      const showPage = () => { wayPage = nt.to; renderTube(); };
      t.dataset.direction = nt.older ? "older" : "newer";
      t.setAttribute("role", "button");
      t.setAttribute("tabindex", "0");
      t.setAttribute("aria-label", `View ${nt.n} ${nt.older ? "more" : "newer"} stop${nt.n === 1 ? "" : "s"} on the way in`);
      t.addEventListener("click", showPage);
      t.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); showPage(); } });
    }
    return t;
  }));
  if (focusDirection) (notes.querySelector(`[data-direction="${focusDirection}"]`) ?? notes.querySelector(".tube-more") ?? stationEls.get(target.id)).focus();

  placeHere(map);
  // New pieces start hidden or collapsed; after one layout they transition
  // in, nearest the open page first
  // A first map plays the here marker's entrance again
  if (first) tubeHere.classList.remove("fresh");
  void tubeSvg.getBoundingClientRect();
  if (first) tubeHere.classList.add("fresh");
  for (const g of fresh) { g.lastChild.style.transitionDelay = wait ? `${wait + 120}ms` : ""; g.classList.remove("enter"); }
  for (const [p, hp] of grow) {
    p.style.transitionDelay = reduceMotion ? "" : `${wait + Math.min(hp.order, 5) * 60}ms`;
    p.classList.remove("enter");
    p.setAttribute("d", p.dataset.d);
    if (canMorphD) p.style.d = `path("${p.dataset.d}")`;
  }
}
// The dot sits at the centre of the current step's station.
let tubeMap = null;
function placeHere(map = tubeMap) {
  tubeMap = map;
  if (!map || !replay) return;
  const page = replay.steps[replay.i]?.page, st = map.stations.find((s) => s.page === page) ?? map.here;
  tubeHere.style.transform = `translate(${st.x}px,${st.y}px)`;
  tubeHere.style.setProperty("--tube-route", st.color);
  tubeHere.querySelector(".core").setAttribute("r", st.r / 2);
  tubeHere.querySelector(".pulse").setAttribute("r", st.r + 1);
  for (const [id, g] of stationEls) g.classList.toggle("now", st !== map.here && id === st.page.id);
  placeYouAreHere(st, map);
}
// "You are here", as on a mall directory: a tag pointing at the dot, on
// the side away from the station's name, left out where it doesn't fit
// (a phone's card)
const yahTag = tubeHere.querySelector(".tube-yah");
function placeYouAreHere(st, map) {
  const text = yahTag.querySelector("text"), tag = yahTag.querySelector(".tag");
  // A medium card, without captions, takes a smaller tag
  const small = !map.S.caps;
  yahTag.classList.toggle("small", small);
  const tw = map.S.names ? text.getBBox().width : 0;
  const pw = tw + (small ? 9 : 12), hh = small ? 6.5 : 7.5, rr = 3, a = 3.5, off = st.half + st.r + 3;
  const fitsLeft = st.x - off - a - pw >= 4, fitsRight = st.x + off + a + pw <= tubeSize.w - 4;
  const side = st.side === "left" ? (fitsRight ? 1 : fitsLeft ? -1 : 0) : fitsLeft ? -1 : fitsRight ? 1 : 0;
  yahTag.classList.toggle("off", !tw || !side);
  if (!tw || !side) return;
  // Drawn on the left, pointing right; mirrored for the right
  const x1 = -off - a, x0 = x1 - pw;
  tag.setAttribute("d", `M${x0 + rr} ${-hh}H${x1 - rr}A${rr} ${rr} 0 0 1 ${x1} ${-hh + rr}V${-a}L${-off} 0L${x1} ${a}V${hh - rr}A${rr} ${rr} 0 0 1 ${x1 - rr} ${hh}H${x0 + rr}A${rr} ${rr} 0 0 1 ${x0} ${hh - rr}V${-hh + rr}A${rr} ${rr} 0 0 1 ${x0 + rr} ${-hh}Z`);
  tag.setAttribute("transform", side > 0 ? "scale(-1 1)" : "");
  text.setAttribute("x", (-side * (x0 + x1)) / 2);
}
// Out of a replay the map fades with the card and is dropped, so the next
// replay draws in afresh
let tubeDrop = null;
function clearTube({ now = false } = {}) {
  clearTimeout(tubeDrop);
  const drop = () => { if (mode === "replay" && !now) return; tubeHops.replaceChildren(); tubeStations.replaceChildren(); $("tubeNotes").replaceChildren(); stationEls.clear(); hopEls.clear(); tubeShown = null; tubeMap = null; };
  if (now || reduceMotion) drop();
  else tubeDrop = setTimeout(drop, 400);
}
