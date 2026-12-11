// ---------- Model: pages into a tree --------------------------------------------------------
// The first stop keeps its branch colour. Other stops at a fork use the
// next colours in the palette. Assign colours before applying filters.
function pageRouteColors(pages, root, parent) {
  const children = new Map(pages.map((page) => [page.id, []]));
  const pending = (page) => Number(page.status !== "observed");
  const ordered = [...pages].sort((a, b) => pending(a) - pending(b) || a.path.localeCompare(b.path));
  for (const page of ordered) children.get(parent.get(page.id)?.id)?.push(page);
  const colors = new Map([[root.id, "var(--accent)"]]);
  function colorBranch(page, offset) {
    children.get(page.id).forEach((child, i) => {
      const index = (offset + i) % ROUTE_COLORS.length;
      colors.set(child.id, ROUTE_COLORS[index]);
      colorBranch(child, index);
    });
  }
  colorBranch(root, 0);
  return colors;
}

// With keep, a filter: the tree grows only the tests keep wants, on their
// pages and the wood leading to them. Parents are found on the whole tree
// first, so a page hangs where it always does.
// With shape, one frame of a move between two trees (see reshape.js): each
// page's place, weight and angle come from shape instead of the layout, and
// shape.split is the weight forks are split by, 0 for a page that is only
// passing through. The wood is grown from those as usual
function buildModel(roleName, keep = null, shape = null) {
  let all = graph.nodes.filter((n) => n.role === roleName);
  let byId = new Map(all.map((n) => [n.id, n]));
  let pages = all.filter((n) => n.type === "page");
  if (!pages.length) return { empty: true, all, pages: [], tests: [], branches: [], segments: [], crossLinks: [], items: [] };
  const pageByPath = new Map(pages.map((p) => [p.path, p]));
  const root = pageByPath.get("/") ?? [...pages].sort((a, b) => a.path.length - b.path.length || a.path.localeCompare(b.path))[0];
  let tests = all.filter((n) => n.type === "test");
  const leavesOf = new Map(pages.map((p) => [p.id, []]));
  for (const s of tests) leavesOf.get((byId.get(s.page)?.type === "page" ? byId.get(s.page) : pageByPath.get(s.path) ?? root).id).push(s);
  for (const list of leavesOf.values()) list.sort(leafOrder);
  // Behaviors keep the order they were written in
  const behaviorsOf = new Map(pages.map((p) => [p.id, []]));
  for (const b of all.filter((n) => n.type === "behavior")) behaviorsOf.get(b.page)?.push(b);
  const pageOf = (id) => { const n = byId.get(id); if (!n) return null; return n.type === "page" ? n : (byId.get(n.page) ?? pageByPath.get(n.path) ?? root); };

  // Parents: the first observed transition that reaches a page from the
  // root wins; anything never reached hangs off its longest path prefix
  const out = new Map();
  const links = [];
  for (const e of graph.edges) {
    if (e.role !== roleName || e.status !== "observed") continue;
    const a = pageOf(e.from), b = pageOf(e.to);
    if (!a || !b || a === b) continue;
    if (!out.has(a.id)) out.set(a.id, []);
    out.get(a.id).push({ to: b, action: e.action });
    links.push({ a, b, action: e.action });
  }
  const parent = new Map(), via = new Map();
  const seen = new Set([root.id]);
  const queue = [root];
  while (queue.length) {
    const p = queue.shift();
    for (const { to, action } of (out.get(p.id) ?? []).sort((x, y) => x.to.path.localeCompare(y.to.path))) {
      if (seen.has(to.id)) continue;
      seen.add(to.id); parent.set(to.id, p); via.set(to.id, action ?? "link"); queue.push(to);
    }
  }
  const depthOf = (p) => p.path.split("/").filter(Boolean).length;
  for (const p of [...pages].sort((a, b) => depthOf(a) - depthOf(b) || a.path.localeCompare(b.path))) {
    if (seen.has(p.id)) continue;
    const segs = p.path.split("/").filter(Boolean);
    let host = root;
    for (let i = segs.length - 1; i >= 1; i--) { const c = pageByPath.get("/" + segs.slice(0, i).join("/")); if (c && c !== p) { host = c; break; } }
    if (host === p) host = root;
    parent.set(p.id, host); via.set(p.id, null); seen.add(p.id);
  }

  const colors = pageRouteColors(pages, root, parent);
  if (keep) {
    const live = new Set([root.id]);
    for (const p of pages) if (leavesOf.get(p.id).some(keep)) for (let q = p; q && !live.has(q.id); q = parent.get(q.id)) live.add(q.id);
    for (const [id, list] of leavesOf) leavesOf.set(id, list.filter(keep));
    const owner = new Map(all.map((n) => [n.id, pageOf(n.id)]));
    all = all.filter((n) => live.has(owner.get(n.id)?.id) && (n.type !== "test" || keep(n)));
    byId = new Map(all.map((n) => [n.id, n]));
    pages = pages.filter((p) => live.has(p.id));
    tests = tests.filter((s) => byId.has(s.id));
    for (let i = links.length - 1; i >= 0; i--) if (!live.has(links[i].a.id) || !live.has(links[i].b.id)) links.splice(i, 1);
  }
  const info = new Map(pages.map((p) => [p.id, { page: p, routeColor: colors.get(p.id), kids: [], leaves: leavesOf.get(p.id), behaviors: behaviorsOf.get(p.id), fold: 0, parent: parent.get(p.id) ?? null, via: via.get(p.id) ?? null }]));
  for (const p of pages) { const par = parent.get(p.id); if (par) info.get(par.id).kids.push(info.get(p.id)); }
  for (const n of info.values()) n.kids.sort((a, b) => a.page.path.localeCompare(b.page.path));
  const R = info.get(root.id);

  // Pipe model: a stem carries the leaves above it; radius goes with the
  // square root of what it carries. A page's own leaves add at most three
  // times its base, so a heavily tested page is at most twice as thick
  if (shape) for (const n of info.values()) n.weight = shape.weight.get(n.page.id);
  else (function weigh(n) { n.weight = 1 + Math.min(0.12 * n.leaves.length, 3) + n.kids.reduce((s, k) => s + weigh(k), 0); return n.weight; })(R);
  // Forks split by real pages only; a page passing through follows them
  const splitW = (k) => (shape ? shape.split.get(k.page.id) : k.weight);
  const realKids = (k) => (shape ? k.kids.filter((c) => splitW(c) > 0) : k.kids);
  const R0 = 2.5;
  for (const n of info.values()) n.r = R0 * Math.sqrt(n.weight);

  // Placement: a rounded crown. Every page without children reaches out to
  // the crown's edge, at the centre of its share of the fan; a page counts
  // as one tip plus a little for its leaves, so busy pages get more room.
  // Inner pages sit along the way: each page's stem is as long as the
  // leaves it carries need, so a long chain spreads out instead of piling
  // up at one end, and a busy page has room to open its leaves. The
  // heaviest child takes the middle of its parent's share and carries on
  // as the leader
  const need = (n) => 1 + Math.min(n.leaves.length, LEAF.CAP) / 3;
  (function down(n) { n.down = n.kids.length ? Math.max(...n.kids.map((k) => need(k) + down(k))) : 0; return n.down; })(R);
  (function span(n) { const own = Math.min(n.leaves.length, LEAF.CAP) / 20; n.span = n.kids.length ? n.kids.reduce((s, k) => s + span(k), 0) + own : 1 + own; return n.span; })(R);
  const A = clamp(0.4 + 0.1 * R.span, 0.7, 1.05);
  const crown = Math.max(120, (R.span * 28) / (2 * A));
  const trunkLen = shape ? shape.pos.get(R.page.id).y : clamp(crown * 0.36, 56, 100);
  R.pos = { x: 0, y: trunkLen }; R.angle = 0; R.theta = 0; R.depth = 0;
  // The trunk rises straight out of the ground, so its foot sits level, then
  // leans a touch and straightens, so it does not stand like a post
  R.from = { x: 0, y: 0 }; R.c1 = { x: 0, y: trunkLen * 0.36 }; R.c2 = { x: 5, y: trunkLen * 0.7 }; R.endDir = { x: 0, y: 1 };
  R.len = curveLen({ from: R.from, c1: R.c1, c2: R.c2, to: R.pos }); R.arc0 = 0; R.arc1 = R.len; R.limbs = [];
  // The crown spreads from the first fork, a little wider than it is tall
  const O = R.pos;
  if (shape) (function place(n) { for (const k of n.kids) { k.depth = n.depth + 1; k.theta = shape.theta.get(k.page.id); k.pos = shape.pos.get(k.page.id); place(k); } })(R);
  else (function place(n, a0, a1) {
    if (!n.kids.length) return;
    const ordered = [];
    [...n.kids].sort((a, b) => b.weight - a.weight || a.page.path.localeCompare(b.page.path)).forEach((k, i) => (i % 2 ? ordered.push(k) : ordered.unshift(k)));
    const sum = ordered.reduce((s, k) => s + k.span, 0);
    let cursor = a0;
    for (const k of ordered) {
      const share = ((a1 - a0) * k.span) / sum;
      const theta = cursor + share / 2;
      cursor += share;
      const rnd = mulberry32(hash(k.page.id));
      k.depth = n.depth + 1; k.theta = theta; k.up = (n.up ?? 0) + need(k);
      // A tip reaches the crown's edge, or past it when its parent is already
      // near there and its leaves need the room
      const reach = k.reach = k.kids.length ? 0.2 + 0.8 * (k.up / (k.up + k.down)) ** 0.9 : Math.max(0.9 + rnd() * 0.12, (n.reach ?? 0) + 0.07 * need(k));
      const t = theta + (rnd() - 0.5) * Math.min(share, 0.12);
      k.pos = { x: O.x + Math.sin(t) * crown * reach * 1.02, y: Math.max(O.y + Math.cos(t) * crown * reach * 1.04, n.pos.y + 6) };
      // Never closer to the parent than a short stem
      const dx = k.pos.x - n.pos.x, dy = k.pos.y - n.pos.y, d = Math.hypot(dx, dy);
      if (d < 26) { k.pos.x = n.pos.x + (dx / (d || 1)) * 26; k.pos.y = n.pos.y + (dy / (d || 1)) * 26; }
      place(k, theta - share / 2, theta + share / 2);
    }
  })(R, -A, A);

  // Wood. Each page's stem runs from where its parent's wood lets it go to
  // the page. Siblings do not all leave their parent at one point: they are
  // split in two by weight, again and again, and each half with more than
  // one page shares a limb up to its own fork, so the crown divides the way
  // a real tree does. Limbs are wood only: they carry no page, and a page's
  // parent is still the page it was reached from
  const unit = (x, y) => { const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; };
  const wsum = (g) => g.reduce((s, k) => s + k.weight, 0);
  const limbs = [];
  // A stem from p, leaving between heading dir and its own way, arriving
  // at q turned up towards the light by lift
  const curve = (p, dir, q, lift, follow) => {
    const len = Math.hypot(q.x - p.x, q.y - p.y), chord = unit(q.x - p.x, q.y - p.y);
    const head = unit(dir.x + chord.x * follow, dir.y + chord.y * follow);
    const endDir = unit(chord.x, chord.y + lift * (1 - Math.abs(chord.y) * 0.5));
    const c = { from: p, c1: { x: p.x + head.x * len * 0.4, y: p.y + head.y * len * 0.4 }, c2: { x: q.x - endDir.x * len * 0.3, y: q.y - endDir.y * len * 0.3 }, to: q, endDir };
    c.len = curveLen(c);
    return c;
  };
  function stem(k, p, dir, arc, via) {
    const c = curve(p, dir, k.pos, realKids(k).length ? 0.28 : 0.5, 0.55);
    Object.assign(k, { from: p, c1: c.c1, c2: c.c2, endDir: c.endDir, len: c.len, arc0: arc, arc1: arc + c.len, limbs: via });
    k.angle = Math.atan2(k.pos.x - p.x, k.pos.y - p.y);
    const g = fork(k, [...k.kids].sort((a, b) => a.theta - b.theta), k.pos, k.endDir, k.arc1, []);
    k.tipR = realKids(k).length ? g : k.r * 0.42;
  }
  // Returns the girth of the wood that leaves p for this group
  function fork(n, group, p, dir, arc, via) {
    if (!group.length) return 0;
    const real = group.filter((k) => splitW(k) > 0);
    if (real.length <= 1) { for (const k of group) stem(k, p, dir, arc, via); return Math.max(...group.map((k) => k.r)); }
    // Split where the weight on either side is closest to even
    let best = 1, bestGap = Infinity, acc = 0;
    const total = real.reduce((s, k) => s + splitW(k), 0);
    for (let i = 1; i < real.length; i++) { acc += splitW(real[i - 1]); const gap = Math.abs(total - 2 * acc); if (gap < bestGap) { bestGap = gap; best = i; } }
    // A page passing through goes with the half on its side
    const cut = real[best].theta;
    let girth = 0;
    const passing = group.filter((k) => !(splitW(k) > 0)), byTheta = (a, b) => a.theta - b.theta;
    for (const half of [[...real.slice(0, best), ...passing.filter((k) => k.theta < cut)].sort(byTheta), [...real.slice(best), ...passing.filter((k) => k.theta >= cut)].sort(byTheta)]) {
      const own = half.filter((k) => splitW(k) > 0);
      if (own.length <= 1) { for (const k of half) { stem(k, p, dir, arc, via); girth = Math.max(girth, k.r); } continue; }
      // The limb runs a share of the way towards its pages' weighted middle,
      // never more than half way to the nearest of them
      const w = Math.max(wsum(half), 1e-6);
      const m = { x: half.reduce((s, k) => s + k.pos.x * k.weight, 0) / w, y: half.reduce((s, k) => s + k.pos.y * k.weight, 0) / w };
      const near = Math.min(...own.map((k) => Math.hypot(k.pos.x - p.x, k.pos.y - p.y)));
      const dm = Math.hypot(m.x - p.x, m.y - p.y) || 1, go = Math.min(dm * 0.42, near * 0.5);
      const q = { x: p.x + ((m.x - p.x) / dm) * go, y: p.y + ((m.y - p.y) / dm) * go };
      const c = curve(p, dir, q, 0.15, 0.7);
      const limb = { ...c, limb: true, pages: [], r0: R0 * Math.sqrt(w), arc0: arc, arc1: arc + c.len, next: [] };
      limbs.push(limb);
      limb.r1 = fork(n, half, q, c.endDir, limb.arc1, [...via, limb]);
      girth = Math.max(girth, limb.r0);
    }
    return girth;
  }
  R.tipR = fork(R, [...R.kids].sort((a, b) => a.theta - b.theta), R.pos, R.endDir, R.arc1, []);

  const branches = [...info.values()];
  const maxArc = Math.max(...branches.map((n) => n.arc1));
  const rMax = R.r;

  // Segments: one curve per page, from its parent's wood to it, and one per
  // limb
  const pageSegs = branches.map((n) => {
    const isRoot = n === R;
    return {
      node: n, from: n.from, c1: n.c1, c2: n.c2, to: n.pos, flare: isRoot ? 0.55 : 0,
      r0: isRoot ? n.r * 1.2 : n.r, r1: isRoot ? Math.min(n.r * 0.92, n.tipR) : n.tipR,
      arc0: n.arc0, arc1: n.arc1, len: n.arc1 - n.arc0, status: n.page.status,
      live: n.page.status === "observed",
      // Worked out when drawn, so a switch between day and night blends it
      girth: n.r / rMax,
      get colour() { return woodColour(this.girth, this.status); },
      next: [],
    };
  });
  for (const s of pageSegs) s.node.segment = s;
  // Each piece of wood knows what carries on from its end, for the selected
  // selection path.
  // A limb is walked wood when any page it carries was walked to
  for (const n of branches) {
    const chain = [...n.limbs, n.segment];
    for (const l of n.limbs) l.pages.push(n);
    const start = n.parent ? info.get(n.parent.id).segment : null;
    if (start && !start.next.includes(chain[0])) start.next.push(chain[0]);
    for (let i = 0; i + 1 < chain.length; i++) if (!chain[i].next.includes(chain[i + 1])) chain[i].next.push(chain[i + 1]);
  }
  for (const l of limbs) {
    l.live = l.pages.some((n) => n.page.status === "observed");
    l.status = l.live ? "observed" : "source-only";
    l.girth = l.r0 / rMax;
    Object.defineProperty(l, "colour", { get() { return woodColour(this.girth, this.status); } });
    l.len = l.arc1 - l.arc0;
  }
  // Thickest first, so finer wood lies over what it grows from and covers
  // the rounded end of its parent at a fork
  const segments = [...pageSegs, ...limbs].sort((a, b) => b.r0 - a.r0);
  // Walked wood shades from the colour of what it grows out of into its own
  // over its first third, so a fork shows no seam. Wood not yet walked keeps
  // its dry colour from the very base
  for (const parent of segments) for (const w of parent.next) {
    if (!parent.live || !w.live) continue;
    w.grad = { x0: w.from.x, y0: w.from.y, x1: w.to.x, y1: w.to.y, stops: [[0, parent], [0.35, w], [1, w]] };
  }
  // The trunk shades up into the thickest wood that carries on from it
  const leader = R.segment.next.reduce((a, s) => (!a || s.r0 > a.r0 ? s : a), null);
  if (leader && leader.live && R.segment.live) {
    R.segment.grad = { x0: 0, y0: 0, x1: 0, y1: R.pos.y, stops: [[0, R.segment], [0.45, R.segment], [1, leader]] };
  }

  const crossLinks = links.filter(({ a, b }) => info.get(b.id).parent !== a).map(({ a, b, action }) => ({ a: info.get(a.id), b: info.get(b.id), action }));
  const roots = makeRoots(R, rMax);
  let minX = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of branches) { minX = Math.min(minX, n.pos.x - 40); maxX = Math.max(maxX, n.pos.x + 40); maxY = Math.max(maxY, n.pos.y + 36); }
  return { empty: false, all, byId, pages, tests, info, root: R, branches, segments, items: [], born: new Map(), leafEls: new Map(), muteK: new Map(), crossLinks, roots, maxArc, rMax, bounds: { minX, maxX, minY: -46, maxY } };
}

// Wood by girth, blended between day and night (theme.js)
function woodColour(girth, status) {
  if (status !== "observed") return `rgb(${mixRgb(DRY, DRY_NIGHT).join(",")})`;
  const g = clamp(girth, 0, 1);
  const [a, b, t] = g < 0.35 ? ["twig", "bark", g / 0.35] : ["bark", "old", (g - 0.35) / 0.65];
  const A = mixRgb(WOOD[a], WOOD_NIGHT[a]), B = mixRgb(WOOD[b], WOOD_NIGHT[b]);
  return `rgb(${A.map((v, i) => Math.round(lerp(v, B[i], t))).join(",")})`;
}
// What a piece of wood is filled with: its colour, or, where walked wood
// grows out of other walked wood, a gradient from that wood's colour into
// its own, built again whenever the palette moves
function woodFill(s) {
  if (!s.grad) return s.colour;
  if (s.fillV !== paletteV) {
    const { x0, y0, x1, y1, stops } = s.grad, g = ctx.createLinearGradient(x0, y0, x1, y1);
    for (const [t, w] of stops) g.addColorStop(t, w.colour);
    s.fillCache = g; s.fillV = paletteV;
  }
  return s.fillCache;
}

// Roots: decoration only. Acquisition channels will hang here once there is
// attribution data; until then they carry no labels. Each root is a tapered
// centre line: it leaves the trunk's foot heading down and out, and bends
// towards the level as it goes, the way roots spread under a tree rather
// than dig. Side roots leave a main root partway along, thinner, and start
// growing once it has reached them (start, a share of the roots' growth)
const ROOT_DEPTH = 40;
function makeRoots(R, rMax) {
  const rnd = mulberry32(hash(String(role) + ":roots"));
  const out = [];
  const foot = rMax * 1.2 * 1.55;
  const grow = (x, y, a, len, r0, start, depth) => {
    const N = 14, pts = [[x, y]], rs = [r0], as = [a];
    const level = Math.sign(a || 1) * Math.PI * 0.5;
    for (let i = 1; i <= N; i++) {
      // Never turning up past the level, so no root breaks the ground
      a = clamp(a + (level - a) * 0.07 + (rnd() - 0.5) * 0.22, -1.45, 1.45);
      as.push(a);
      x += Math.sin(a) * len / N;
      y = clamp(y - Math.cos(a) * len / N, -ROOT_DEPTH + 4, Math.min(y, 0));
      pts.push([x, y]);
      rs.push(r0 * (1 - i / N) ** 1.4 + 0.2);
    }
    out.push({ pts, rs, start });
    if (depth > 0) return;
    // Side roots leave close to the main root's heading where they branch,
    // one each way, so they fan out rather than barb
    const first = rnd() < 0.5 ? -1 : 1;
    [0.34, 0.6].forEach((at, k) => {
      const i = Math.round(at * N), [px, py] = pts[i], side = k ? -first : first;
      grow(px, py, clamp(as[i] + side * (0.32 + rnd() * 0.2), -1.45, 1.45), len * (1 - at) * (0.6 + rnd() * 0.2), rs[i] * 0.5, start + at * (1 - start) * 0.8, depth + 1);
    });
  };
  // Main roots start a little inside the trunk's foot, so the wood covers
  // the join and no seam shows along the ground
  const n = 5, reach = clamp(R.len * 0.6, 36, 64);
  for (let i = 0; i < n; i++) {
    const s = (i - (n - 1) / 2) / ((n - 1) / 2);
    grow(s * foot * 0.62, 2, s * 1.15 + (rnd() - 0.5) * 0.2, reach * (0.7 + Math.abs(s) * 0.35 + rnd() * 0.2), foot * (0.34 - Math.abs(s) * 0.08), 0, 0);
  }
  return out;
}

const chainOf = (page) => { const out = []; for (let n = page && model.info.get(page.id); n; n = n.parent ? model.info.get(n.parent.id) : null) out.unshift(n); return out; };
