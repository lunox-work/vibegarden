// ---------- Model: pages into a tree --------------------------------------------------------
// Each mark means one thing: a branch, that the page is in the code; leaves,
// that its picture is saved; a vein, that a person can click their way to
// it (reach, worked out by src/pictures.mjs from the links the browser saw).
// Spec: docs/specs/2026-12-12-tree-marks-design.md
const pictured = (p) => p?.status === "observed" && !!p.evidence?.some((e) => e.screenshot);
const reachable = (p) => !!p?.reach && pictured(p);
// A page pictured before any page that links to it has no reach until that
// page's picture comes in. So while a picture pass runs, a page grows as a
// sapling only if it is one already: branches don't leave the tree and get
// planted again as the pictures come in. Once the pass is over, every page
// no link leads to grows as its sapling (receive in live.js builds again).
// The garden pictures one journey at a time, Visitor first, and says on the
// graph where each one is (role.filling, from src/garden.mjs): a journey is
// held back only while its own pictures are waiting their turn or being
// taken, not while another's are. A graph that doesn't say goes by the pass
const fillingOf = (r) => r?.filling?.state ?? null;
function picturesDue(roleName) {
  const state = fillingOf(graph.roles.find((r) => r.name === roleName));
  return state ? state === "queued" || state === "taking" : !!liveTaking;
}
function saplingNow(roleName, id) {
  if (!picturesDue(roleName)) return true;
  return treeModel()?.role === roleName && treeModel().info?.get(id)?.off === "sapling";
}

// ---------- One tree, whoever looks ------------------------------------------------------------
// Specs: docs/specs/2026-12-18-one-node-per-page-design.md, and docs/architecture.md (Decisions)
// Every page is laid out once, in the same place whoever looks: a person's
// view changes its marks, never its shape. A page the journey in front
// doesn't have stands in its place (absent), so the wood keeps its shape.
const oneTree = () => graph.roles.length > 1;
// While a journey's pictures are due the tree has only what a link is known to lead to (and the
// pages above them): a page the garden has not yet found a way to is not on it, so the tree is
// never grown larger than what is known and cut back. Once the pass is over each page not
// reached is a sapling, or a bare branch where it has no picture (see reachable)
function heldPaths() {
  if (!(graph.roles ?? []).some((r) => picturesDue(r.name))) return null;
  const reached = [];
  for (const v of everyView(graph)) if (reachable(v)) reached.push(v.path);
  if (!reached.length && !pageNodes(graph).some((n) => n.path === "/")) return null;
  // A page already on the tree stays on it (a pass over a tree grown before keeps its shape), and
  // so does the one a link opens
  const had = new Set([...(treeModel()?.info?.values() ?? [])].map((x) => x.page.path));
  const asked = askedPath;
  const held = new Set();
  for (const n of pageNodes(graph)) {
    const pre = n.path.endsWith("/") ? n.path : n.path + "/";
    if (n.path !== "/" && n.path !== asked && !had.has(n.path) && !reached.some((r) => r === n.path || r.startsWith(pre))) held.add(n.path);
  }
  return held;
}
function viewPages(roleName, whole) {
  const held = heldPaths(), own = pagesOf(graph, roleName).filter((p) => !held?.has(p.path));
  if (!whole) return own;
  const have = new Set(own.map((p) => p.path)), out = [...own];
  for (const n of pageNodes(graph)) {
    if (have.has(n.path) || held?.has(n.path)) continue;
    have.add(n.path);
    out.push({ id: `absent:${roleName}:${n.path}`, role: roleName, type: "page", path: n.path, label: n.label, status: "source-only", absent: true, evidence: [] });
  }
  return out;
}
// What leaves the tree for the ground, the same whoever is in front, so it
// keeps one shape: fallen when every journey that opened the page or broke
// on it broke, a sapling when no journey that has it can click their way
// there. A page one person couldn't open stays on the tree in their view,
// pending, and its card still asks (mend.js). While any journey's pictures
// are due, a page grows as a sapling only if it is one already
function sharedOff() {
  const by = new Map();
  for (const n of everyView(graph)) { if (!by.has(n.role)) by.set(n.role, new Map()); by.get(n.role).set(n.path, n); }
  const anyReached = new Map([...by].map(([r, m]) => [r, [...m.values()].some(reachable)]));
  const reachUnder = (m, path) => { const pre = path.endsWith("/") ? path : path + "/"; for (const [p, n] of m) if (p !== path && p.startsWith(pre) && reachable(n)) return true; return false; };
  const young = (graph.roles ?? []).some((r) => picturesDue(r.name)) ? new Set([...(treeModel()?.info?.values() ?? [])].filter((x) => x.off === "sapling").map((x) => x.page.path)) : null;
  // Only a journey that tried the page has a say: one that never opened it,
  // or that needs a sign-in for every page, neither holds it up nor lets
  // it fall nor makes it a sapling. A sapling needs a picture, and no
  // journey that tried the page without one (a visitor sent to sign in)
  // A page falls when every journey that opened it or broke on it broke: a
  // visitor sent to sign in, or a page sent elsewhere, has no say in it
  return (path) => {
    let tried = 0, fallen = true, shot = 0, sprout = true;
    for (const [r, m] of by) {
      const n = m.get(path);
      if (!n || taped(r) || (!n.broken && n.status === "source-only")) continue;
      if (n.broken || n.status === "observed") tried++;
      if (!n.broken && n.status === "observed") fallen = false;
      if (pictured(n)) shot++;
      if (!(pictured(n) && anyReached.get(r) && !reachable(n) && !reachUnder(m, path))) sprout = false;
    }
    if (tried && fallen) return "fallen";
    return shot && sprout && (!young || young.has(path)) ? "sapling" : null;
  };
}
// Resting seedlings share their plot's button. Once a plot opens, only the
// pages growing on it get nodes and labels.
const hushed = (n) => !!n.page.absent || (bedOpenOn(model) ? !inOpenBed(n) : !!saplingOf(n));

// The little turns that make a branch its own come from its path, and in a
// person's own tree from their journey too (salt). In a move between two
// trees they turn gradually from one's into the other's (mix)
function turnsOf(mix, key) {
  const at = (salt) => { const rnd = mulberry32(hash(salt + key)); return [rnd(), rnd(), rnd(), rnd()]; };
  const a = at(mix.from), b = mix.from === mix.to ? a : at(mix.to);
  return a.map((v, i) => lerp(v, b[i], mix.e));
}

// Lines, for reachable pages only: a page without a vein has no colour.
// A page's first child it links to carries on its line, in its colour; each
// other reachable child starts a new line, as does one reached from
// elsewhere. A new line takes a colour that its parent
// and its siblings don't have, then the colour used least so far, then the
// one after its last sibling's in the palette, so a big app spreads its
// colours evenly and lines that leave the same page never share one, until
// a page has more children than there are colours. Pages are coloured
// level by level from Home, so no corner of the tree uses up the palette.
// Home's own line is charcoal: every line from it starts there
function pageRouteColors(pages, root, parent, linked) {
  const children = new Map(pages.map((page) => [page.id, []]));
  const away = (page) => Number(!reachable(page));
  const ordered = [...pages].sort((a, b) => away(a) - away(b) || a.path.localeCompare(b.path));
  for (const page of ordered) children.get(parent.get(page.id)?.id)?.push(page);
  const colors = new Map([[root.id, reachable(root) ? HOME_COLOR : null]]);
  const used = new Map(ROUTE_COLORS.map((c) => [c, 0]));
  const queue = [root];
  while (queue.length) {
    const page = queue.shift(), own = colors.get(page.id);
    const taken = new Set([own]);
    let last = own === HOME_COLOR || !own ? ROUTE_COLORS.length - 1 : ROUTE_COLORS.indexOf(own);
    let carried = page === root || !own;
    for (const child of children.get(page.id)) {
      queue.push(child);
      if (!reachable(child)) { colors.set(child.id, null); continue; }
      let c = own;
      if (carried || !linked(page, child)) {
        const after = (x) => (ROUTE_COLORS.indexOf(x) - last - 1 + ROUTE_COLORS.length) % ROUTE_COLORS.length;
        c = [...ROUTE_COLORS].sort((a, b) => taken.has(a) - taken.has(b) || used.get(a) - used.get(b) || after(a) - after(b))[0];
        used.set(c, used.get(c) + 1);
      } else carried = true;
      taken.add(c);
      last = ROUTE_COLORS.indexOf(c);
      colors.set(child.id, c);
    }
  }
  return colors;
}

// With shape, one frame of a move between two trees (see reshape.js): each
// page's place, weight and angle come from shape instead of the layout, and
// so do the limbs its children share (shape.forks), each as far open as the
// move has it. The wood is grown from those as usual. A fir's move (firFrame)
// gives no limbs: they are split afresh, by shape.split, and leave the pole
// at shape.attach
// How much the crown's sides sag under their weight, as a share of its size
const SAG = 0.07;
// How much taller than round the crown stands. Every label sits level with
// its node (points.js), so pages spread up the crown have room for their
// names side by side where pages spread across it would crowd them
const TALL = 1.3;
// The tree to draw for a journey: its whole tree, or, while a sapling is
// seen up close (sapling.js), that sapling grown as a tree of its own, the
// tree kept on it as `main`.
function buildModel(roleName, shape = null) {
  return buildTree(roleName, shape, null, true);
}
const YOUNG_TRUNK = { christmas: 104, newYear: 128 };
// The whole tree
const treeModel = () => model;

// only: a sapling's pages alone ({ id, ids }), grown as a young tree of
// their own with its first page as the trunk and nothing on its ground;
// plain: the ordinary leafy one, whatever the season
function buildTree(roleName, shape = null, only = null, whole = false) {
  const salt = "";
  const mix = shape?.mix ?? { from: salt, to: salt, e: 1 };
  // In a move, the pages gone from the tree draw back into it (reshape.js)
  const all = [...viewPages(roleName, whole).filter((p) => !only || only.ids.has(p.id)), ...(shape?.extra ?? [])];
  const byId = new Map(all.map((n) => [n.id, n]));
  const pages = all;
  if (!pages.length) return { empty: true, role: roleName, all, pages: [], branches: [], segments: [] };
  // A page leaving in a move (a ghost) can have the path of one that is
  // coming: they are two pages here, and only a ghost hangs from its ghost
  const pageByPath = new Map(pages.filter((p) => !p.ghost).map((p) => [p.path, p]));
  const ghostByPath = new Map(pages.filter((p) => p.ghost).map((p) => [p.path, p]));
  const root = (only && byId.get(only.id)) || pageByPath.get("/") || [...pages].sort((a, b) => a.path.length - b.path.length || a.path.localeCompare(b.path))[0];
  const pageOf = (id) => byId.get(id) ?? null;

  // Links the browser saw between pages of this journey (src/pictures.mjs).
  // They draw veins, never the shape: a navbar links to everything
  const linksFrom = new Map();
  for (const e of graph.edges ?? []) {
    if (e.role !== roleName || e.action !== "link" || e.status !== "observed" || !pageOf(e.from) || !pageOf(e.to)) continue;
    if (!linksFrom.has(e.from)) linksFrom.set(e.from, new Set());
    linksFrom.get(e.from).add(e.to);
  }
  const linked = (a, b) => linksFrom.get(a.id)?.has(b.id);
  // Parents: each page hangs off its longest path prefix, else Home
  const parent = new Map();
  const seen = new Set([root.id]);
  const depthOf = (p) => p.path.split("/").filter(Boolean).length;
  for (const p of [...pages].sort((a, b) => depthOf(a) - depthOf(b) || a.path.localeCompare(b.path))) {
    if (seen.has(p.id)) continue;
    const segs = p.path.split("/").filter(Boolean);
    let host = root;
    for (let i = segs.length - 1; i >= 1; i--) {
      const at = "/" + segs.slice(0, i).join("/"), c = (p.ghost ? ghostByPath.get(at) : null) ?? pageByPath.get(at);
      if (c && c !== p) { host = c; break; }
    }
    if (host === p) host = root;
    parent.set(p.id, host); seen.add(p.id);
  }

  // A page drawing back out of the tree keeps its colour and moves no one else's
  const colors = pageRouteColors(shape?.extra.length ? pages.filter((p) => !p.ghost) : pages, root, parent, linked);
  for (const p of shape?.extra ?? []) colors.set(p.id, shape.color.get(p.id) ?? null);
  // entry: reachable, but not through its parent on the tree, so its line
  // comes in near the foot of its own stem
  const entryOf = (p) => { const par = parent.get(p.id); return reachable(p) && !!par && !(reachable(par) && linked(par, p)); };
  const info = new Map(pages.map((p) => {
    const par = parent.get(p.id);
    const pendingColor = p.status !== "observed" && par && linked(par, p) ? colors.get(par.id) : null;
    return [p.id, { page: p, routeColor: colors.get(p.id), pendingColor, reached: reachable(p), entry: entryOf(p), kids: [], parent: par ?? null }];
  }));
  // In a move, a page whose own page above is on its way out stays on that
  // wood until the wood has gone, so nothing changes hands in the air. Its
  // line and its colour are the new tree's (above)
  for (const [id, up] of shape?.hangs ?? []) if (info.has(id) && info.has(up)) info.get(id).parent = byId.get(up);
  for (const n of info.values()) if (n.parent) info.get(n.parent.id).kids.push(n);
  // In a move, how far a page coming or going has come: its node fades with it
  for (const [id, f] of shape?.fade ?? []) if (info.has(id)) info.get(id).fade = f;
  for (const n of info.values()) n.kids.sort((a, b) => a.page.path.localeCompare(b.page.path));
  const R = info.get(root.id);
  // Pages that leave the tree for the ground (ground.js): a page the garden
  // tried and couldn't open falls with everything under it; a page pictured
  // but with no link to it grows by the trunk as a sapling with what is
  // under it, unless a page under it can be reached. Home never leaves: it
  // is the trunk. A journey with no page reached at all (pictures from
  // before links were kept) grows no saplings. In a move between trees, the
  // pieces whose foot the move carries. A sapling grown as a tree of its
  // own has nothing on its ground
  const anyReached = pages.some(reachable), shared = !shape && !only && whole ? sharedOff() : null;
  (function reachBelow(n) { n.reachBelow = n.kids.reduce((s, k) => reachBelow(k) || s, false); return n.reachBelow || reachable(n.page); })(R);
  (function leave(n, up) {
    n.off = up || n === R || only ? null
      : shape ? shape.off.get(n.page.id) ?? null
      : shared ? shared(n.page.path)
      : n.page.broken ? "fallen"
      : anyReached && pictured(n.page) && !reachable(n.page) && !n.reachBelow && saplingNow(roleName, n.page.id) ? "sapling" : null;
    for (const k of n.kids) leave(k, up || !!n.off);
  })(R, false);

  // The pages still on the tree under each page: a piece on the ground
  // takes no room in the crown and no weight off the wood it left, so the
  // tree closes up where it was instead of keeping a gap for it
  const onTree = (n) => n.kids.filter((k) => !k.off);
  // Pipe model: a stem carries the pages above it; radius grows with what it
  // carries, a little more gently than area alone, so the trunk stays sturdy
  // without dwarfing the crown and a twig is never a wire
  if (shape) for (const n of info.values()) n.weight = shape.weight.get(n.page.id);
  else (function weigh(n) { n.weight = 1 + n.kids.reduce((s, k) => s + (weigh(k), k.off ? 0 : k.weight), 0); return n.weight; })(R);
  // How much a page is one that others grow from, and how much of that is
  // still on the tree: all or nothing at rest, in between in a move
  // splitW: what forks are split by. In a fir's move (firFrame, reshape.js) a
  // page that is only passing through has none, and follows them
  const splitW = (k) => (shape?.split ? shape.split.get(k.page.id) : k.weight), stands = (k) => splitW(k) > 0;
  for (const n of info.values()) { n.bough = shape?.bough ? shape.bough.get(n.page.id) : Number(n.kids.some(stands)); n.leads = shape?.leads ? shape.leads.get(n.page.id) : Number(onTree(n).some(stands)); }
  const R0 = 2.9, girthOf = (w) => R0 * w ** 0.42;
  for (const n of info.values()) n.r = girthOf(n.weight);

  // Placement: a rounded crown. Every page without children reaches out to
  // the crown's edge, at the centre of its share of the fan. Inner pages sit
  // along the way, a stem's length apart, so a long chain spreads out
  // instead of piling up at one end. The heaviest child takes the middle of
  // its parent's share and carries on as the leader
  // One stem's length a page (its leaves, set aside, added to this)
  const need = () => 1;
  (function down(n) { for (const k of n.kids) down(k); const ks = onTree(n); n.down = ks.length ? Math.max(...ks.map((k) => need(k) + k.down)) : 0; return n.down; })(R);
  (function span(n) { for (const k of n.kids) span(k); const ks = onTree(n); n.span = ks.length ? ks.reduce((s, k) => s + k.span, 0) : 1; return n.span; })(R);
  const A = clamp(0.4 + 0.1 * R.span, 0.7, 1.05);
  const crown = Math.max(120, (R.span * 28) / (2 * A));
  // A young tree of one page is all trunk: taller in season, to carry its fir or its boughs of blossom
  const dressed = !!only && !only.plain && !!festive;
  const trunkLen = shape ? shape.pos.get(R.page.id).y : dressed && !R.kids.length ? YOUNG_TRUNK[festive] : clamp(crown * 0.36, 56, 100);
  // Its lean is a plum's alone (layPlum, plum.js)
  R.pos = { x: shape ? shape.pos.get(R.page.id).x : 0, y: trunkLen }; R.angle = 0; R.theta = 0; R.depth = 0;
  // The trunk rises straight out of the ground, so its foot sits level, then
  // leans a touch and straightens, so it does not stand like a post
  R.from = { x: 0, y: 0 }; R.c1 = { x: 0, y: trunkLen * 0.36 }; R.c2 = { x: 5, y: trunkLen * 0.7 }; R.endDir = { x: 0, y: 1 };
  R.len = curveLen({ from: R.from, c1: R.c1, c2: R.c2, to: R.pos }); R.arc0 = 0; R.arc1 = R.len; R.limbs = [];
  // The crown spreads from the first fork, a little wider than it is tall
  const O = R.pos;
  // At Christmas the tree is a fir (fir.js), and so is a sapling's own tree.
  // In a move it is the one it is leaving, then the one it is becoming
  const fir = shape ? shape.fir : festive === "christmas" && !only?.plain ? layFir(R, onTree, !!only) : null;
  // At Chinese New Year it is a plum (plum.js), all of it or, in a move, so far
  const plum = shape ? shape.plum ?? 0 : festive === "newYear" && !only?.plain ? 1 : 0;
  if (shape && fir) for (const n of info.values()) { n.pole = n === R || shape.pole.has(n.page.id); n.attach = shape.attach.get(n.page.id) ?? null; }
  if (shape) (function place(n) { for (const k of n.kids) { k.depth = n.depth + 1; k.theta = shape.theta.get(k.page.id); k.pos = shape.pos.get(k.page.id); place(k); } })(R);
  const fan = (n, a0, a1, all = n.kids) => {
    if (!all.length) return;
    const ordered = [];
    [...all].sort((a, b) => b.weight - a.weight || a.page.path.localeCompare(b.page.path)).forEach((k, i) => (i % 2 ? ordered.push(k) : ordered.unshift(k)));
    const sum = ordered.reduce((s, k) => s + (k.off ? 0 : k.span), 0);
    let cursor = a0;
    for (const k of ordered) {
      // A piece bound for the ground (ground.js) takes no share: it grows
      // from where it would have stood, over a fan of its own, only to give
      // it its side and its shape as it lies
      const share = k.off ? 0 : ((a1 - a0) * k.span) / sum;
      const own = k.off ? ((a1 - a0) * k.span) / (sum + k.span) : share;
      const theta = cursor + share / 2;
      cursor += share;
      const [reachRnd, thetaRnd] = turnsOf({ from: salt, to: salt, e: 1 }, k.page.path);
      k.depth = n.depth + 1; k.theta = theta; k.up = (n.up ?? 0) + need(k);
      // A tip reaches the crown's edge, or past it when its parent is already
      // near there
      const reach = k.reach = onTree(k).length ? 0.2 + 0.8 * (k.up / (k.up + k.down)) ** 0.9 : Math.max(0.9 + reachRnd * 0.12, (n.reach ?? 0) + 0.07 * need(k));
      const t = theta + (thetaRnd - 0.5) * Math.min(share, 0.12);
      // Gravity: the crown's far reach sags a little at its sides, more the
      // further out it reaches, so the crown is a dome with weight in it
      const sag = SAG * crown * Math.sin(t) ** 2 * reach ** 2;
      k.pos = { x: O.x + Math.sin(t) * crown * reach * 1.02, y: Math.max(O.y + Math.cos(t) * crown * reach * 1.04 * TALL - sag, n.pos.y + 6) };
      // Never closer to the parent than a short stem
      const dx = k.pos.x - n.pos.x, dy = k.pos.y - n.pos.y, d = Math.hypot(dx, dy);
      if (d < 26) { k.pos.x = n.pos.x + (dx / (d || 1)) * 26; k.pos.y = n.pos.y + (dy / (d || 1)) * 26; }
      fan(k, theta - own / 2, theta + own / 2);
    }
  };
  if (!shape && !fir) fan(R, -A, A);
  // To or from a fir the trunk winds all the way, not from halfway on
  const wound = shape?.wound ?? plum;
  if (wound) layPlum(R, crown, wound, !shape);
  // What leaves a fir for the ground grows from its page as it would on any
  // tree: it needs a shape to lie in, and no room on a bough
  if (fir && !shape) {
    let side = 1;
    for (const n of info.values()) if (n.pos && !n.off) for (const k of n.kids) if (k.off) {
      // Off the pole they go to either side in turn
      const to = n.side ?? (side = -side);
      fan(n, to * 0.9 - 0.25, to * 0.9 + 0.25, [k]);
    }
  }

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
  // at q turned up towards the light by lift. Its bend (bendOf) is a little
  // its own way, as wood grows, instead of a smooth arc
  // Gravity (droop): a stem reaching sideways bends under its own weight,
  // leaving a little higher than its chord and arriving lower, so it arches
  // over; an upright one barely does
  const bendOf = (key) => turnsOf(mix, key).slice(2);
  const curve = (p, dir, q, lift, follow, [r1, r2], droop = 0) => {
    const len = Math.hypot(q.x - p.x, q.y - p.y), chord = unit(q.x - p.x, q.y - p.y);
    const bend = droop * Math.abs(chord.x);
    const head = unit(dir.x + chord.x * follow, dir.y + chord.y * follow + bend * 0.6);
    const rise = unit(chord.x, chord.y + lift * (1 - Math.abs(chord.y) * 0.5) - bend);
    const k = lerp(1, PLUM_BEND, plum), b1 = (r1 - 0.5) * 0.22 * k, b2 = (r2 - 0.5) * 0.18 * k, nx = -chord.y, ny = chord.x;
    const c1 = { x: p.x + head.x * len * 0.4 + nx * len * b1, y: p.y + head.y * len * 0.4 + ny * len * b1 };
    const c2 = { x: q.x - rise.x * len * 0.3 + nx * len * b2, y: q.y - rise.y * len * 0.3 + ny * len * b2 };
    // What grows on from q carries on the way the stem arrives
    const c = { from: p, c1, c2, to: q, endDir: len > 1e-6 ? unit(q.x - c2.x, q.y - c2.y) : dir };
    c.len = curveLen(c);
    return c;
  };
  function stem(k, p, dir, arc, via) {
    // Thin wood bends more than thick; a page with no children most
    const thin = clamp(1.2 - k.r / R.r, 0.2, 1);
    // A fir's bough doesn't arch over: it sweeps out and its end turns up
    k.bend = bendOf(k.page.path); k.way = fir && !k.pole && !k.off ? [0.85, 0.55, 0] : [lerp(0.5, 0.28, k.bough), 0.55, lerp(0.8, 0.35, k.bough) * thin];
    const [lift, follow, droop] = k.way, c = curve(p, dir, k.pos, lift, follow, k.bend, droop);
    Object.assign(k, { from: p, c1: c.c1, c2: c.c2, endDir: c.endDir, len: c.len, arc0: arc, arc1: arc + c.len, limbs: via });
    k.angle = Math.atan2(k.pos.x - p.x, k.pos.y - p.y);
    // A page whose children all left tapers to a tip of its own
    k.tipR = tipOf(k, forksOf(k));
    breakOff(k);
  }
  // A piece on the ground leaves its page on a stem of its own, from a foot
  // of its own: where it would join, or, in a move, where the move has it
  function breakOff(n) {
    for (const f of n.kids.filter((c) => c.off)) {
      const foot = shape ? shape.foot.get(f.page.id) : n.pos;
      stem(f, { x: foot.x, y: foot.y }, n.endDir, n.arc1, []);
      // dir: the way it left the wood, for the stub left behind (in a move,
      // the way its page's wood carries on)
      f.lie = { kind: f.off, foot: f.from, at: n, dir: shape ? n.endDir : unitV(f.c1.x - f.from.x, f.c1.y - f.from.y), rest: shape?.rest.get(f.page.id), bed: shape?.beds?.get(f.page.id) };
      // A sapling is its own young tree, drawn small (ground.js): in a
      // move, the one it is on its way to or from, at the foot the move has
      const young = f.off === "sapling" && shape?.saplings?.get(f.page.id);
      if (young) plantSapling(f, young.tree, young.scale, foot, limbs, info, f.page.ghost ? ghostByPath : pageByPath);
    }
  }
  const tipOf = (k, g) => lerp(k.r * 0.42, g || k.r * 0.42, k.leads);
  // The wood that leaves page n for its children
  function forksOf(n) {
    const kids = onTree(n);
    if (fir && n.pole) return pole(n, kids);
    if (shape?.forks) return grow(n, shape.forks.get(n.page.id) ?? [], n.pos, n.endDir, n.arc1, []);
    return fork(n, kids.sort((a, b) => a.theta - b.theta), n.pos, n.endDir, n.arc1, []);
  }
  // The middle of what a limb carries, by weight. A page riding on the end of
  // a limb (grow) has weight and no place of its own
  const LIMB_WAY = [0.15, 0.7, 0.12];
  const middleOf = (kids) => { const set = kids.filter((k) => k.pos), w = Math.max(wsum(set), 1e-6); return { x: set.reduce((s, k) => s + k.pos.x * k.weight, 0) / w, y: set.reduce((s, k) => s + k.pos.y * k.weight, 0) / w }; };
  // One limb of n's, from p on towards the pages it carries (kids), a share
  // of the way to their weighted middle, never more than half way to the
  // nearest of them. open: how much of it there is, all of it at rest.
  // Closed, it has no length and what it carries leaves from p.
  // at: in a move, where the stem of a page that is now a limb ends (rides,
  // reshape.js), held to by atK, and way, how it curves
  function limbOf(n, kids, p, dir, arc, { key, bend, seed, open = 1, at = null, atK = 0, way = LIMB_WAY }) {
    const w = Math.max(wsum(kids), 1e-6), m = middleOf(kids);
    const dm = Math.hypot(m.x - p.x, m.y - p.y) || 1;
    // A page coming or going (n.fade) holds the limb back as far as it is here
    const nearest = (list) => Math.min(...list.filter((k) => k.pos).map((k) => { const d = Math.hypot(k.pos.x - p.x, k.pos.y - p.y); return k.parts ? lerp(nearest(k.parts), d, k.share) : lerp(Math.max(d, dm * 0.84), d, k.fade ?? 1); }));
    const go = Math.max(Math.min(dm * 0.42, nearest(kids) * 0.5) * (at ? 1 : open), 1e-3);
    let q = { x: p.x + ((m.x - p.x) / dm) * go, y: p.y + ((m.y - p.y) / dm) * go };
    if (at) q = { x: lerp(p.x, lerp(q.x, at.x, atK), open), y: lerp(p.y, lerp(q.y, at.y, atK), open) };
    const c = curve(p, dir, q, way[0], way[1], bend, way[2]);
    // What it carries leaves the way the limb does, as far as it is open
    if (open < 1) c.endDir = unit(lerp(dir.x, c.endDir.x, open), lerp(dir.y, c.endDir.y, open));
    const limb = { ...c, limb: true, key, bend, seed, open, at, atK, way, owner: n, pages: [], r0: girthOf(w), arc0: arc, arc1: arc + c.len, next: [] };
    limbs.push(limb);
    return limb;
  }
  // Returns the girth of the wood that leaves p for this group. plan: where
  // to note how it forks, for a move to another tree (n.forks)
  function fork(n, group, p, dir, arc, via, plan = (n.forks = [])) {
    if (!group.length) return 0;
    const real = group.filter(stands), byTheta = (a, b) => a.theta - b.theta;
    const each = (kids) => Math.max(...kids.map((k) => { plan.push({ id: k.page.id }); stem(k, p, dir, arc, via); return k.r; }));
    if (real.length <= 1) return each(group);
    // Split where the weight on either side is closest to even
    let best = 1, bestGap = Infinity, acc = 0;
    const total = real.reduce((s, k) => s + splitW(k), 0);
    for (let i = 1; i < real.length; i++) { acc += splitW(real[i - 1]); const gap = Math.abs(total - 2 * acc); if (gap < bestGap) { bestGap = gap; best = i; } }
    // A page passing through goes with the half on its side
    const cut = real[best].theta, passing = group.filter((k) => !stands(k));
    let girth = 0;
    for (const half of [[...real.slice(0, best), ...passing.filter((k) => k.theta < cut)].sort(byTheta), [...real.slice(best), ...passing.filter((k) => k.theta >= cut)].sort(byTheta)]) {
      const own = half.filter(stands);
      if (own.length <= 1) { girth = Math.max(girth, each(half)); continue; }
      const paths = own.map((k) => k.page.path), key = paths.join(), sorted = [...paths].sort();
      const limb = limbOf(n, half, p, dir, arc, { key, bend: bendOf(key), seed: `${sorted[0]} ${sorted.at(-1)}` });
      const kids = [];
      plan.push({ limb, kids });
      limb.r1 = fork(n, half, limb.to, limb.endDir, limb.arc1, [...via, limb], kids);
      girth = Math.max(girth, limb.r0);
    }
    return girth;
  }
  // The same in a move, along the limbs the move has (forksBetween,
  // reshape.js) instead of splitting afresh
  function grow(n, plan, p, dir, arc, via) {
    let girth = 0;
    n.forks ??= plan;
    for (const f of plan) {
      // A page whose own stem is a limb here rides on the end of it
      if (f.rides) { const k = info.get(f.id); k.rides = true; k.pos = { ...p }; stem(k, p, dir, arc, via); continue; }
      if (!f.kids) { const k = info.get(f.id); stem(k, p, dir, arc, via); girth = Math.max(girth, k.r); continue; }
      // What it carries: each page, and, for the stem of a page, one weight at
      // its end as far as that is open, as the page itself was
      const carried = (function under(list) {
        return list.flatMap((x) => {
          if (x.rides) return [{ weight: info.get(x.id).weight }];
          if (!x.kids) return [info.get(x.id)];
          const parts = under(x.kids);
          if (!x.at) return parts;
          const mid = middleOf(parts), share = x.atK * x.open;
          return [{ parts, share, weight: wsum(parts), pos: { x: lerp(mid.x, x.at.x, share), y: lerp(mid.y, x.at.y, share) } }];
        });
      })(f.kids);
      const limb = f.limb = Object.assign(limbOf(n, carried, p, dir, arc, f), { was: f.was, will: f.will });
      limb.r1 = grow(n, f.kids, limb.to, limb.endDir, limb.arc1, [...via, limb]);
      // Closing, it is no thicker than the thickest of what leaves it
      limb.r0 = lerp(limb.r1, limb.r0, f.open);
      girth = Math.max(girth, limb.r0);
    }
    return girth;
  }
  // Up a fir's pole from page n, a limb to each bough in turn, so its lines
  // and its wood are drawn as any fork's are; then the next page on the pole
  function pole(n, kids) {
    const up = (k) => k.attach ?? firLeaves(k.pos);
    const boughs = kids.filter((k) => !k.pole).sort((a, b) => up(a) - up(b)), next = kids.filter((k) => k.pole);
    let p = n.pos, arc = n.arc1, via = [], girth = 0, below = null;
    boughs.forEach((k, i) => {
      const q = { x: 0, y: Math.max(up(k), p.y + 1) }, len = Math.hypot(q.x - p.x, q.y - p.y), rest = [...boughs.slice(i), ...next];
      const limb = { from: p, c1: { x: lerp(p.x, q.x, 0.35), y: lerp(p.y, q.y, 0.35) }, c2: { x: lerp(p.x, q.x, 0.7), y: lerp(p.y, q.y, 0.7) }, to: q, endDir: { x: 0, y: 1 }, len, limb: true, pole: true, owner: n, pages: [], r0: girthOf(Math.max(wsum(rest), 1e-6)), arc0: arc, arc1: arc + len, next: [] };
      limb.r1 = limb.r0;
      if (below) below.r1 = limb.r0; else girth = limb.r0;
      limbs.push(limb);
      below = limb; via = [...via, limb]; arc = limb.arc1; p = q;
      stem(k, q, { x: Math.sign(k.pos.x) || 1, y: 0.3 }, arc, via);
    });
    for (const k of next) { stem(k, p, { x: 0, y: 1 }, arc, via); if (!below) girth = Math.max(girth, k.r); }
    return girth;
  }
  R.tipR = tipOf(R, forksOf(R));
  breakOff(R);
  // Then down onto the ground beneath the crown, a sapling grown as a tree
  // of its own first so it can be planted small
  if (!shape) for (const n of info.values()) if (n.off === "sapling") {
    const own = { id: n.page.id, ids: new Set(offUnder(n).map((k) => k.page.id)) };
    n.young = buildTree(roleName, null, own, whole);
    // In season it rests as it would on any day, so its plot keeps its place
    // and its present or ingot its size (restOf, ground.js)
    if (festive) n.young.rest = restOf(buildTree(roleName, null, { ...own, plain: true }, whole));
  }
  // In a move, what is left of the way each stem and limb was bent before it
  // began, and what there is so far of the way it will be (reshape.js)
  shape?.settle?.(info, limbs);
  const ground = shape ? [...info.values()].filter((n) => n.lie) : settleGround(info, R, limbs, crown, roleName);

  const branches = [...info.values()];
  const maxArc = Math.max(...branches.map((n) => n.arc1));
  const rMax = R.r;

  // Segments: one curve per page, from its parent's wood to it, and one per
  // limb
  const pageSegs = branches.map((n) => {
    // A sapling's first page is the trunk of its own young tree
    const isRoot = n === R || !!n.sapRoot;
    return {
      node: n, from: n.from, c1: n.c1, c2: n.c2, to: n.pos, flare: isRoot ? 0.55 : 0,
      r0: isRoot ? n.r * 1.2 : n.r, r1: isRoot ? Math.min(n.r * 0.92, n.tipR) : n.tipR,
      arc0: n.arc0, arc1: n.arc1, len: n.arc1 - n.arc0, status: n.page.status, absent: !!n.page.absent,
      // Every stem is solid wood, whatever its page's status: the tree is
      // the sitemap, and leaves (leaves.js) show which pages were opened
      live: true,
      // Worked out when drawn, so a switch between day and night blends it
      girth: n.r / rMax,
      get colour() { return woodColour(this.girth, this.status, this.absent); },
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
    l.live = true;
    l.status = l.pages.some((n) => n.page.status === "observed") ? "observed" : "source-only";
    l.girth = l.r0 / rMax;
    // Wood that only pages out of reach grow from is out of reach too
    l.absent = l.pages.length > 0 && l.pages.every((n) => n.page.absent);
    Object.defineProperty(l, "colour", { get() { return woodColour(this.girth, this.status, this.absent); } });
    l.len = l.arc1 - l.arc0;
  }
  // Thickest first, so finer wood lies over what it grows from and covers
  // the rounded end of its parent at a fork
  const segments = [...pageSegs, ...limbs].sort((a, b) => b.r0 - a.r0);
  colorLimbs(segments);
  // Someone else's page keeps its place but isn't drawn: its wood, and wood
  // only such pages grow from, is hidden; wood on the way to a page of the
  // journey's own stays, pale (docs/specs/2026-12-18-one-node-per-page-design.md)
  const unseen = new Map();
  const allAbsent = (n) => { if (!unseen.has(n)) unseen.set(n, !!n.page.absent && n.kids.every(allAbsent)); return unseen.get(n); };
  for (const s of pageSegs) s.hidden = allAbsent(s.node);
  for (const l of limbs) l.hidden = l.pages.every(allAbsent);
  // Walked wood shades from the colour of what it grows out of into its own
  // over its first third, so a fork shows no seam. Wood not yet walked keeps
  // its dry colour from the very base
  for (const parent of segments) for (const w of parent.next) {
    // A piece on the ground grew from its parent but no longer touches it
    if (!parent.live || !w.live || w.node?.lie) continue;
    w.grad = { x0: w.from.x, y0: w.from.y, x1: w.to.x, y1: w.to.y, stops: [[0, parent], [0.35, w], [1, w]] };
  }
  // The trunk shades up into the thickest wood that carries on from it
  const leader = R.segment.next.reduce((a, s) => (!a || s.r0 > a.r0 ? s : a), null);
  if (leader && leader.live && R.segment.live) {
    R.segment.grad = { x0: 0, y0: 0, x1: 0, y1: R.pos.y, stops: [[0, R.segment], [0.45, R.segment], [1, leader]] };
  }

  const roots = makeRoots(R, rMax, only ? root.path : "");
  let minX = Infinity, maxX = -Infinity, maxY = -Infinity;
  const m = { empty: false, role: roleName, whole, salt, all, byId, pages, info, linksFrom, root: R, branches, segments, roots, maxArc, rMax, ground, bed: shape ? shape.bed ?? null : ground.bed ?? null, sapling: only ? { id: root.id } : null, fir, plum };
  // Room round the tips for the leaves (leaves.js), which reach further on a
  // bigger crown
  const pad = dressed && plum && !R.kids.length ? 76 : 40 * Math.max(1, crownScale(m));
  // A sapling by the trunk keeps its own young tree's room, drawn small
  // (ground.js), never the main crown's
  for (const n of branches) {
    const box = groundRootOf(n, info)?.lie.box;
    if (box) { minX = Math.min(minX, box.x0); maxX = Math.max(maxX, box.x1); maxY = Math.max(maxY, box.y1); continue; }
    minX = Math.min(minX, n.pos.x - pad); maxX = Math.max(maxX, n.pos.x + pad); maxY = Math.max(maxY, n.pos.y + pad * 0.9);
  }
  // A fir's point, and the star over it (festive.js)
  if (fir) { maxY = Math.max(maxY, fir.apex + 26 * crownScale(m)); minX = Math.min(minX, -fir.wide - pad * 0.4); maxX = Math.max(maxX, fir.wide + pad * 0.4); }
  // How far towards the viewer the pieces on a garden's lawn come (ground.js)
  m.low = Math.min(0, ...ground.flatMap((f) => offUnder(f).flatMap((n) => [n.pos.y, n.from.y])), ...ground.map((f) => f.lie.rest?.y ?? 0));
  m.bounds = { minX, maxX, minY: Math.min(-46, m.low - pad * 0.6), maxY };
  return m;
}

// Wood by girth, blended between day and night (theme.js). Wood out of
// the person's reach (absent) is most of the way to the paper: part of the
// shape, and nothing more
const ABSENT_PALE = 0.74;
function woodColour(girth, status, absent = false) {
  const g = clamp(girth, 0, 1);
  const [a, b, t] = g < 0.35 ? ["twig", "bark", g / 0.35] : ["bark", "old", (g - 0.35) / 0.65];
  const wood = (day, night) => { const A = mixRgb(day[a], night[a]), B = mixRgb(day[b], night[b]); return A.map((v, i) => lerp(v, B[i], t)); };
  let c = wood(WOOD, WOOD_NIGHT);
  // A plum's is darker (plum.js)
  if (model?.plum) c = wood(PLUM_WOOD, PLUM_WOOD_NIGHT).map((v, i) => lerp(c[i], v, model.plum));
  if (absent) { const P = mixRgb(PAL.paper[0], PAL.paper[1]); c = c.map((v, i) => lerp(v, P[i], ABSENT_PALE)); }
  return `rgb(${c.map(Math.round).join(",")})`;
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
function makeRoots(R, rMax, seed = "") {
  const rnd = mulberry32(hash(String(graph.name) + ":roots" + seed));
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

// The wood from the ground to a page. A page on the ground (ground.js)
// starts at its own piece's foot: nothing joins it to the tree any more, so
// its way never runs up the trunk through Home
const chainOf = (page) => {
  const out = [];
  for (let n = page && model.info.get(page.id); n; n = n.lie || !n.parent ? null : model.info.get(n.parent.id)) out.unshift(n);
  return out;
};
// Where a chain starts along the arc: 0 at the trunk's foot, further for a
// piece on the ground, whose wood keeps the arc it had on the tree
const chainStart = (chain) => { const w = chain[0]?.limbs[0] ?? chain[0]?.segment; return w ? w.arc0 : 0; };
