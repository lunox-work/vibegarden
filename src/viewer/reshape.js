// ---------- Reshape: one tree into another ------------------------------------------------------
// A live garden's new snapshot moves the tree into its new shape instead of
// growing it again (another person's view keeps the shape: model.js). A page in both trees slides to its new place and girth;
// one only in the new tree grows out of the page it hangs from, and one only
// in the old tree draws back into it, its leaves falling as it goes. The
// camera moves in step.
// Each frame is a model of its own, grown from the two trees' shapes blended
// (buildModel's shape), and nothing in it switches: the first and last
// frames are exactly the two trees, and every frame is near the one before.
// - A limb (the wood pages share before they part) in both trees moves; one
//   in the old tree alone closes down to the fork it leaves, and one in the
//   new alone opens out of its own (forksBetween). Where the two can't
//   stand together, the old one has closed by halfway, before the new opens.
// - A page that comes in between two others comes out on the wood already
//   there, and one that goes from between them leaves its wood (sideOfMove).
// - Where the pages above such a page part ways in the other tree, its own
//   stem is a limb they share, with the page riding on its end (rides): it
//   too has closed by halfway, or opens from there.
// - A page that leaves the tree for its sapling, or is planted from it, is
//   two: one draws back as the other grows.
// - Twigs and their leaves that only one of the trees has grow out of the
//   bark, or draw back into it (piecesBetween).
// A snapshot that lands while a move is under way starts the next move from
// the frame on screen, as fast as that one was going (easeFrom, camera.js)
// It is under way at once and settles gently
const RESHAPE_MS = reduceMotion ? 0 : 540, RESHAPE_EASE = easeFrom(0.6);
let reshapeFx = null;

// A move of journey `name` from tree `from` to tree `to`, starting now:
// from rest, or carrying on from the move `was` under way. The open tree's
// is reshapeFx; a garden's other trees keep theirs (garden.js)
function reshapeOf(name, from, to, now, was = null) {
  return { name, from, to, t0: now, ...carryOn(was, now, RESHAPE_MS, RESHAPE_EASE), last: null };
}

// Call with the tree on screen before the change (from), after the new
// model is in place and the camera has its new goal. running: the move
// that was under way, whose speed this one carries on and whose new labels
// still wait for a landing; camWas: the camera's move that was under way
function startReshape(from, camFrom, { running = null, camWas = null, keepGrowing = false } = {}) {
  if (!RESHAPE_MS || !from || from.empty || !model || model.empty) { reshapeFx = null; return; }
  const to = model, now = moveStart();
  const goal = camAnim ? camAnim.to : { ...cam };
  // The camera starts from where it was, and arrives with the tree
  // Into another season's tree it has a move of its own (season-move.js)
  const season = seasonMove(role, from, to, now, running);
  reshapeFx = { ...(season ?? reshapeOf(role, from, to, now, running)), then: running?.then };
  // The camera arrives with the tree
  const left = Math.max(1, reshapeFx.t0 + reshapeFx.dur - now);
  camAnim = { from: camFrom, to: goal, t0: now, ...carryOn(camWas, now, left, reshapeFx.ease), W0: W, H0: H };
  Object.assign(cam, camFrom);
  // A tree still growing in is drawn whole as it moves
  if (!keepGrowing && now - growStart < GROW_MS) growStart = -Infinity;
}

// Match plots by group, even when a group moves to another ring.
function blendBeds(a, b, e) {
  const plotsOf = (bed) => new Map((bed?.rings ?? []).flatMap((r) => r.stones.filter((s) => s.key).map((s) => [s.key, { ...s, r0: r.r0, r1: r.r1 }])));
  const from = plotsOf(a), to = plotsOf(b), plots = new Map(), rings = [];
  for (const key of new Set([...from.keys(), ...to.keys()])) {
    const old = from.get(key), next = to.get(key), x = old ?? next, y = next ?? old;
    const centre = (x.a0 + x.a1) / 2, turn = wrapAngle((y.a0 + y.a1) / 2 - centre);
    const mid = centre + turn * e, half = lerp(x.a1 - x.a0, y.a1 - y.a0, e) / 2;
    const st = { ...y, a0: mid - half, a1: mid + half, alpha: lerp(old ? old.alpha ?? 1 : 0, next ? next.alpha ?? 1 : 0, e) };
    const r0 = lerp(x.r0, y.r0, e), r1 = lerp(x.r1, y.r1, e);
    rings.push({ r0, r1, stones: [st] });
    plots.set(key, { ...st, r0, r1 });
  }
  const base = b ?? a;
  const bed = base ? {
    ...base, rings,
    outer: lerp(a?.outer ?? base.outer, b?.outer ?? base.outer, e),
    pad: lerp(a?.pad ?? base.pad, b?.pad ?? base.pad, e),
    alpha: lerp(a ? a.alpha ?? 1 : 0, b ? b.alpha ?? 1 : 0, e),
  } : null;
  return { from, to, plots, bed };
}

// Keep seedlings seated within their moving plot. A seedling that changes
// groups fades out before it reappears in the new plot.
function blendSeedling(shape, id, a, b, beds, e) {
  const from = a?.lie?.kind === "sapling" ? a : null, to = b?.lie?.kind === "sapling" ? b : null;
  const old = from?.lie.bed, next = to?.lie.bed;
  if (!old && !next) return false;
  const changingGroup = old && next && old.group !== next.group;
  const first = changingGroup && e >= 0.5 ? null : old;
  const last = changingGroup && e < 0.5 ? null : next;
  const key = (last ?? first).group, plot = beds.plots.get(key);
  if (!plot) return false;
  const slot = (seat, edge) => edge ? (seat.a - edge.a0) / (edge.a1 - edge.a0) : 0.5;
  const x = first ? slot(first, beds.from.get(key)) : slot(last, beds.to.get(key));
  const y = last ? slot(last, beds.to.get(key)) : x;
  // The seedlings a move draws are the leafy ones (drawTurningPlots, season-move.js)
  const young = ([last && to, first && from].find((n) => n && !dressOf(n.lie.tree)) || (last ? to : from)).lie.tree;
  const height = (n) => restOf(n.lie.tree).trunk * n.lie.bed.k;
  const k = first && last ? lerp(height(from), height(to), e) / restOf(young).trunk : (last ?? first).k;
  const seat = { group: key, a: lerp(plot.a0, plot.a1, lerp(x, y, e)), r: (plot.r0 + plot.r1) / 2, k };
  const foot = bedAt(seat.a, seat.r, 0);
  const t = changingGroup ? (e < 0.5 ? e * 2 : e * 2 - 1) : e;
  const alpha = lerp(first ? from.fade ?? 1 : 0, last ? to.fade ?? 1 : 0, t);
  shape.off.set(id, "sapling");
  shape.beds.set(id, seat);
  shape.foot.set(id, foot);
  shape.rest.set(id, foot);
  shape.saplings.set(id, { tree: young, scale: k });
  shape.fade.set(id, alpha);
  return true;
}

// Where a page not in tree m sits there: at the nearest page above it that
// is, looking up through tree t
function anchorIn(m, t, id) {
  let n = t.info.get(id);
  while (n && !m.info.has(n.page.id)) n = n.parent ? t.info.get(n.parent.id) : null;
  return (n ? m.info.get(n.page.id) : m.root).pos;
}
// How a fir stands between two trees: the one it leaves until halfway, then
// the one it is becoming, blended when both are firs. Null for no fir
function blendFir(a, b, e) {
  if (!a || !b) return (e < 0.5 ? a : b) ?? null;
  return { foot: lerp(a.foot, b.foot, e), apex: lerp(a.apex, b.apex, e), wide: lerp(a.wide, b.wide, e) };
}
// One frame of a move that starts or ends as a fir (fir.js), e of the way.
// Its boughs leave a pole, which no limb of the other tree becomes, so the
// wood forks as in the old tree (early) until halfway, then as in the new.
// Between two seasons' trees both are drawn all the way (season-move.js)
function firFrame(fx, e, early = e < 0.5) {
  // A piece on the ground (ground.js): its foot goes down from where it
  // joined, or rises back there
  // A sapling (ground.js) keeps the young tree it is drawn from
  const beds = blendBeds(fx.from.bed, fx.to.bed, e);
  const shape = { mix: { from: fx.from.salt, to: fx.to.salt, e }, pos: new Map(), weight: new Map(), theta: new Map(), split: new Map(), foot: new Map(), off: new Map(), rest: new Map(), saplings: new Map(), beds: new Map(), bed: beds.bed, extra: [], color: new Map(), fade: new Map(), fir: fx.season ? seasonFir(fx, e, early) : blendFir(fx.from.fir, fx.to.fir, e), attach: new Map(), pole: new Set(), plum: (early ? fx.from : fx.to).plum, wound: lerp(fx.from.plum, fx.to.plum, e) };
  const rootAt = lerp(fx.from.root.pos.y, fx.to.root.pos.y, e);
  for (const id of fx.to.info.keys()) {
    const a = fx.from.info.get(id), b = fx.to.info.get(id);
    const pa = a ? a.pos : anchorIn(fx.from, fx.to, id), pb = b.pos;
    shape.pos.set(id, { x: lerp(pa.x, pb.x, e), y: lerp(pa.y, pb.y, e) });
    shape.weight.set(id, lerp(a?.weight ?? 0, b.weight, e));
    // On a fir, where its bough leaves the pole (fir.js)
    const ya = a?.attach ?? b.attach, yb = b.attach ?? a?.attach;
    if (ya != null) shape.attach.set(id, fx.season ? risingBough(shape.pos.get(id), rootAt, ya, early ? 1 - e : e) : lerp(ya, yb, e));
    if ((early ? a ?? b : b).pole) shape.pole.add(id);
    // A new page's node comes in as it grows out
    if (!a) shape.fade.set(id, e);
    shape.theta.set(id, (early ? a ?? b : b).theta);
    shape.split.set(id, (early ? a : b)?.weight ?? 0);
    if (!blendSeedling(shape, id, a, b, beds, e) && (a?.lie || b.lie)) {
      const fa = a ? (a.lie ? a.lie.foot : a.from) : anchorIn(fx.from, fx.to, id), fb = b.lie ? b.lie.foot : b.from;
      shape.foot.set(id, { x: lerp(fa.x, fb.x, e), y: lerp(fa.y, fb.y, e) });
      shape.off.set(id, (b.lie ?? a.lie).kind);
      shape.rest.set(id, (b.lie ?? a.lie).rest);
    }
  }
  // A page gone from the tree draws back into the page it hung from, thinning
  // as it goes, its leaves falling (leafTarget), in its own colour to the end
  for (const [id, a] of fx.from.info) {
    if (fx.to.info.has(id) || !a.parent) continue;
    const pb = anchorIn(fx.to, fx.from, id);
    shape.extra.push(copyOf(a.page, { ghost: true }));
    shape.pos.set(id, { x: lerp(a.pos.x, pb.x, e), y: lerp(a.pos.y, pb.y, e) });
    shape.weight.set(id, lerp(a.weight, 0, e));
    shape.theta.set(id, a.theta);
    shape.split.set(id, early ? a.weight : 0);
    shape.color.set(id, a.routeColor ?? null);
    shape.fade.set(id, 1 - e);
    if (!blendSeedling(shape, id, a, null, beds, e) && a.lie) {
      shape.foot.set(id, { x: lerp(a.lie.foot.x, pb.x, e), y: lerp(a.lie.foot.y, pb.y, e) });
      shape.off.set(id, a.lie.kind);
      shape.rest.set(id, a.lie.rest);
    }
  }
  const m = buildModel(fx.name, shape);
  m.frame = true;
  // Its pages' twigs, leaves and needles are laid out as in the old tree
  // until halfway, then as in the new, so they move with the wood
  const sides = early ? [fx.from, fx.to] : [fx.to, fx.from], stood = (n) => { for (const t of sides) { const x = t.info.get(n.page.id); if (x) return [t, x]; } return null; };
  m.crownPieces = (n) => { const at = stood(n), pieces = at ? crownPieces(...at) : []; return pieces.length ? pieces.map((q) => ({ ...q, wood: undefined })) : null; };
  m.firPlan = (n) => { const at = stood(n); if (!at) return null; crownPieces(...at); return at[1].crown.plan?.fir ? at[1].crown.plan : null; };
  fx.last = m;
  return m;
}

// What move fx is made of, worked out once: every page in it, as in the old
// tree (a) and the new (b), what it hangs from, both sides' shapes, and the
// limbs between. A page gone from the new tree is a ghost
function movePlan(fx) {
  const { from, to } = fx, pages = new Map(), oldId = new Map(), extra = [];
  const seedling = (n, m) => !!n && groundRootOf(n, m.info)?.lie.kind === "sapling";
  // One that fell by itself and one on a fallen branch are two as well
  const onFallen = (n, m) => !n.lie && !!groundRootOf(n, m.info);
  const same = (a, b) => seedling(a, from) === seedling(b, to) && !(a.lie && onFallen(b, to)) && !(b.lie && onFallen(a, from));
  for (const [id, b] of to.info) {
    const a = from.info.get(id) ?? null;
    pages.set(id, { id, a: a && !a.rides && same(a, b) ? a : null, b, path: b.page.path });
    if (pages.get(id).a) oldId.set(id, id);
  }
  for (const [id, a] of from.info) {
    if (oldId.has(id) || !a.parent) continue;
    let gone = id;
    while (pages.has(gone) || (gone !== id && from.info.has(gone))) gone = `gone:${gone}`;
    oldId.set(id, gone);
    pages.set(gone, { id: gone, a, b: null, path: a.page.path });
    extra.push(copyOf(a.page, { ghost: true, id: gone }));
  }
  const root = to.root.page.id;
  if (from.root.page.id !== root) oldId.set(from.root.page.id, root);
  for (const p of pages.values()) {
    p.lie = !!(p.a?.lie || p.b?.lie);
    p.ground = !!((p.a && groundRootOf(p.a, from.info)) || (p.b && groundRootOf(p.b, to.info)));
  }
  // What each hangs from: the page above it in the new tree, or, below one
  // that is going, that one; a ghost where it hung
  const under = (path, up) => path !== up && path.startsWith(up.endsWith("/") ? up : `${up}/`);
  const stays = [...pages.values()].filter((p) => p.a && p.b && !p.ground);
  const coming = [...pages.values()].filter((p) => p.b && !p.a && !p.ground && stays.some((s) => under(s.path, p.path)));
  const leaving = [...pages.values()].filter((p) => !p.b && !p.a.rides && !p.ground && stays.some((s) => under(s.path, p.path)));
  for (const p of pages.values()) {
    if (p.id === root) { p.up = null; continue; }
    p.up = p.b ? p.b.parent?.id ?? root : oldId.get(p.a.parent.id) ?? root;
    if (p.ground) continue;
    // A new page can have come in above a ghost as well
    const over = p.b ? leaving : leaving.includes(p) ? coming : [];
    for (const q of over) if (q !== p && under(p.path, q.path) && q.path.length > pages.get(p.up).path.length) p.up = q.id;
  }
  // What lies on the ground is one piece, by its first page (model.js)
  for (const p of [...pages.values()].filter((p) => p.lie)) for (let q = pages.get(p.up); q; q = pages.get(q.up)) if (q.lie) { p.lie = false; break; }
  for (const p of pages.values()) p.kids = [];
  for (const p of pages.values()) if (p.up) pages.get(p.up).kids.push(p);
  const plan = { from, to, pages, extra, root };
  // One that rode when this move cut the last one short still does, on the
  // end of what carries the same pages
  const idsOf = (list) => list.flatMap((f) => (f.kids ? idsOf(f.kids) : f.rides ? [] : [f.id]));
  for (const n of from.info.values()) (function find(list) {
    for (const f of list) {
      if (f.kids) find(f.kids);
      else if (f.rides && pages.get(oldId.get(f.id))) pages.get(oldId.get(f.id)).rides = idsOf(list).map((id) => pages.get(oldId.get(id))).filter(Boolean);
    }
  })(n.forks ?? []);
  // Every page whose own pages part ways in the tree it isn't in rides
  for (;;) {
    plan.sides = [sideOfMove(plan, from, "a", (id) => oldId.get(id)), sideOfMove(plan, to, "b", (id) => id)];
    const parted = [...pages.values()].filter((p) => plan.sides.some((s) => s.parted.has(p.id)));
    if (!parted.length) break;
    for (const p of parted) {
      p.rides = p.kids; p.kids = [];
      for (const c of p.rides) { c.up = p.up; pages.get(p.up).kids.push(c); }
    }
  }
  plan.forks = forksBetween(plan);
  // The two trees as frames of this move grow them, and how far each stem and
  // limb is from the way it is in the tree itself: given back in each frame,
  // the less the further it is from that tree
  plan.off = plan.sides.map((side, i) => strayed(side, buildModel(fx.name, shapeAt(plan, i)), i ? "will" : "was"));
  return plan;
}

// One side of a move: where every page is in tree m, also those not in it.
// One with pages of m under it is on the wood that leads to them: in place
// of the limb that carries just them, or at the end of the last that
// carries them all, or halfway up the stem of the only one. Any other is
// folded into the page it hangs from, weighing nothing
function sideOfMove({ pages, root }, m, k, idOf) {
  const pos = new Map(), weight = new Map(), curves = new Map(), limbs = [], woods = new Map(), here = new Set(), parted = new Set();
  const planted = (n) => groundRootOf(n, m.info)?.lie.kind === "sapling";
  // What a page that rides stood under is carried in its place
  const borne = (id) => { const p = pages.get(id); return p?.rides ? p.rides.flatMap((c) => borne(c.id)) : [id]; };
  // Every limb of m, with the pages it carries
  for (const n of m.info.values()) (function walk(list) {
    const all = [];
    for (const f of list ?? []) {
      if (f.rides) continue;
      if (!f.kids) { all.push(idOf(f.id)); continue; }
      const carried = walk(f.kids);
      if (f.limb && carried.every((id) => pages.has(id))) limbs.push({ limb: f.limb, carried: [...new Set(carried.flatMap(borne))] });
      all.push(...carried);
    }
    return all;
  })(planted(n) ? null : n.forks);
  (function up(p) {
    for (const c of p.kids) up(c);
    const n = p[k], kids = p.kids.filter((c) => here.has(c.id) && !c.lie);
    if (n) {
      here.add(p.id); pos.set(p.id, n.pos); weight.set(p.id, p.rides ? Math.max(0, n.weight - n.kids.reduce((s, c) => s + (c.off ? 0 : c.weight), 0)) : n.weight);
      if (!p.rides && !planted(n)) curves.set(p.id, { from: n.from, c1: n.c1, c2: n.c2, tipR: n.tipR });
      return;
    }
    if (p.ground || !kids.length) return;
    here.add(p.id);
    weight.set(p.id, kids.reduce((s, c) => s + weight.get(c.id), 0));
    if (kids.length === 1) {
      const c = kids[0], w = { ...curves.get(c.id), to: pos.get(c.id) };
      if (!w.from) { pos.set(p.id, w.to); return; }
      const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      const p1 = mid(w.from, w.c1), p2 = mid(w.c1, w.c2), p3 = mid(w.c2, w.to), q1 = mid(p1, p2), q2 = mid(p2, p3), at = mid(q1, q2);
      pos.set(p.id, at);
      curves.set(p.id, { from: w.from, c1: p1, c2: q1 });
      curves.set(c.id, { ...w, from: at, c1: q2, c2: p3 });
      return;
    }
    const ids = new Set();
    (function own(q) { for (const c of q.kids) if (c[k]) ids.add(c.id); else own(c); })(p);
    const over = limbs.filter((l) => !l.in && [...ids].every((id) => l.carried.includes(id))).sort((a, b) => a.carried.length - b.carried.length)[0];
    if (over && over.carried.length === ids.size) {
      over.in = p.id;
      woods.set(over.limb.key, p.id);
      pos.set(p.id, over.limb.to);
      curves.set(p.id, { from: over.limb.from, c1: over.limb.c1, c2: over.limb.c2 });
    } else parted.add(p.id), pos.set(p.id, over?.limb.to ?? m.info.get(pages.get([...ids][0])[k].parent?.id)?.pos ?? m.root.pos);
  })(pages.get(root));
  (function down(p, at) { if (!pos.has(p.id)) { pos.set(p.id, at); weight.set(p.id, 0); } for (const c of p.kids) down(c, pos.get(p.id)); })(pages.get(root), m.root.pos);
  // Each limb left, by the page of the move it grows from and which of that
  // page's children it carries
  const lineage = (id) => { const out = []; for (let p = pages.get(id); p; p = pages.get(p.up)) out.push(p.id); return out.reverse(); };
  const shared = [];
  for (const { limb, carried, in: taken } of limbs) {
    if (taken || carried.length < 2) continue;
    const ways = carried.map(lineage);
    let d = 0;
    while (ways.every((w) => w.length > d + 1 && w[d] === ways[0][d])) d++;
    // d: the first place they part, or where one of them ends
    if (!ways.every((w) => w[d - 1] === ways[0][d - 1]) || d < 1) continue;
    const on = new Set(ways.map((w) => w[d]));
    if (on.size > 1) shared.push({ limb, on: ways[0][d - 1], carries: on });
  }
  // The stem of a page that rides
  for (const p of pages.values()) {
    const n = p.rides && p[k];
    if (!n?.way || n.rides) continue;
    const s = n.segment;
    shared.push({ on: p.up, carries: new Set(borne(p.id).filter((id) => here.has(id))), limb: { limb: true, stemOf: s, key: `page:${p.id}`, seed: `page:${p.id}`, from: n.from, c1: n.c1, c2: n.c2, to: n.pos, at: n.pos, atK: 1, way: n.way, bend: n.bend, open: 1, r0: s.r0, r1: s.r1 } });
  }
  return { m, k, pos, weight, curves, woods, parted, limbs: shared, byKey: new Map(shared.map(({ limb }) => [limb.key, limb])), here };
}

// The limbs of a move, by the page they grow from. Each: the limb it was
// (was) and the one it will be (will), either alone where only one tree has
// it, the pages it carries (on), and half where it can't stand with one of
// the other tree's: it closes by halfway, or opens from there
function forksBetween({ pages, sides: [A, B] }) {
  const out = new Map(), cross = (x, y) => { let both = 0; for (const id of x) if (y.has(id)) both++; return both > 0 && both < x.size && both < y.size; };
  for (const p of pages.values()) {
    const both = new Set(p.kids.filter((c) => !c.lie && A.here.has(c.id) && B.here.has(c.id)).map((c) => c.id));
    const limbsOn = (side) => side.limbs.filter((l) => l.on === p.id).map((l) => ({ limb: l.limb, on: new Set(l.carries), key: [...l.carries].filter((id) => both.has(id)).sort().join() })).sort((x, y) => x.on.size - y.on.size);
    const old = limbsOn(A), next = limbsOn(B), list = [];
    for (const l of old) {
      const i = l.key ? next.findIndex((x) => x.key === l.key) : -1;
      const w = i < 0 ? null : next.splice(i, 1)[0];
      list.push({ was: l.limb, will: w?.limb ?? null, key: l.key, size: l.on.size, on: new Set([...l.on, ...(w?.on ?? [])]) });
    }
    for (const l of next) list.push({ was: null, will: l.limb, key: l.key, size: l.on.size, on: l.on });
    // What a limb in both trees carries, those round it carry too
    const kept = list.filter((l) => l.was && l.will).sort((x, y) => x.size - y.size), within = (y, x) => { const has = new Set(x.key.split(",")); return y.key.split(",").every((id) => has.has(id)); };
    for (const y of kept) for (const x of list) if (x !== y && (x.key === y.key ? x.size > y.size : within(y, x))) for (const id of y.on) x.on.add(id);
    for (const x of list) x.half = !(x.was && x.will) && list.some((y) => y !== x && (!!y.was !== !!x.was || (y.was && y.will)) && cross(x.on, y.on));
    out.set(p.id, [0, 1].map((late) => nest(p, list.filter((l) => !l.half || (late ? l.will : l.was)), cross)));
  }
  return out;
}
// The pages that stand on the stem of one that rides
const heldBy = (p) => p.rides.flatMap((c) => (c.rides ? heldBy(c) : c.lie ? [] : [c.id]));
// Limbs as they stand inside one another, with page p's children on the
// innermost that carries each
function nest(p, list, cross) {
  const top = { kids: [] }, put = [];
  for (const l of [...list].sort((x, y) => (y.was && y.will ? 1 : 0) - (x.was && x.will ? 1 : 0) || y.on.size - x.on.size)) if (!put.some((q) => cross(q.l.on, l.on))) put.push({ l, kids: [] });
  put.sort((x, y) => y.l.on.size - x.l.on.size);
  put.forEach((x, i) => { const over = put.slice(0, i).findLast((y) => [...x.l.on].every((id) => y.l.on.has(id))); (over ?? top).kids.push(x); });
  for (const c of p.kids) if (c.rides) { const held = heldBy(c); (put.findLast((x) => held.length && held.every((id) => x.l.on.has(id))) ?? top).kids.push({ id: c.id, rides: true }); } else if (!c.lie) (put.findLast((x) => x.l.on.has(c.id)) ?? top).kids.push({ id: c.id });
  return top.kids;
}
// Those limbs at e of the way, as buildTree grows them
function forksAt(list, e) {
  return list.flatMap((f) => {
    if (!f.kids) return [f];
    const { was, will, half } = f.l, kids = forksAt(f.kids, e);
    const open = was && will ? lerp(was.open, will.open, e) : was ? was.open * (half ? 1 - smooth(0, 0.5, e) : 1 - e) : will.open * (half ? smooth(0.5, 1, e) : e);
    if (open <= 0) return kids;
    const a = was ?? will, b = will ?? was;
    // Held to the end of a page's stem as far as it is one (limbOf, model.js)
    const near = a.at ?? b.at, far = b.at ?? a.at, way = [a.way, b.way];
    const held = near && { at: { x: lerp(near.x, far.x, e), y: lerp(near.y, far.y, e) }, atK: lerp(a.atK ?? 0, b.atK ?? 0, e) };
    return [{ ...held, way: way[0].map((v, i) => lerp(v, way[1][i], e)), kids, open, key: b.key, seed: b.seed, bend: a.bend.map((v, i) => lerp(v, b.bend[i], e)), was: was?.key, will: will?.key }];
  });
}

// The shape of a move's frame at e of the way (buildModel's shape)
function shapeAt(plan, e) {
  const { from, to, pages, sides: [A, B] } = plan;
  const beds = blendBeds(from.bed, to.bed, e);
  // A sapling (ground.js) keeps the young tree it is drawn from
  const shape = { mix: { from: from.salt, to: to.salt, e }, pos: new Map(), weight: new Map(), theta: new Map(), bough: new Map(), leads: new Map(), forks: new Map(), hangs: new Map(), foot: new Map(), off: new Map(), rest: new Map(), saplings: new Map(), beds: new Map(), bed: beds.bed, extra: plan.extra, color: new Map(), fade: new Map(), plum: lerp(from.plum, to.plum, e) };
  for (const p of pages.values()) {
    const { id, a, b } = p, pa = A.pos.get(id), pb = B.pos.get(id), any = b ?? a;
    shape.pos.set(id, { x: lerp(pa.x, pb.x, e), y: lerp(pa.y, pb.y, e) });
    shape.weight.set(id, lerp(A.weight.get(id), B.weight.get(id), e));
    // A page's node comes in as it grows out, and goes as it draws back
    const fade = lerp(a ? a.fade ?? 1 : 0, b ? b.fade ?? 1 : 0, e);
    if (fade < 1) shape.fade.set(id, fade);
    shape.theta.set(id, lerp((a ?? b).theta, any.theta, e));
    // What only one tree has is as it is there, or carries what comes through it
    const carries = Number(p.kids.length > 0);
    shape.bough.set(id, lerp(a?.bough ?? carries, b?.bough ?? carries, e));
    shape.leads.set(id, lerp(a?.leads ?? carries, b?.leads ?? carries, e));
    shape.forks.set(id, forksAt(plan.forks.get(id)[Number(e >= 0.5)], e));
    if (p.up) shape.hangs.set(id, p.up);
    if (!b) shape.color.set(id, a.routeColor ?? null);
    if (blendSeedling(shape, id, a, b, beds, e) || !p.lie) continue;
    // A piece on the ground (ground.js): its foot goes down from where it
    // joined, or rises back there
    const footOf = (n, at) => (n ? (n.lie ? n.lie.foot : n.from) : at), fa = footOf(a, pa), fb = footOf(b, pb);
    shape.foot.set(id, { x: lerp(fa.x, fb.x, e), y: lerp(fa.y, fb.y, e) });
    shape.off.set(id, (b?.lie ?? a.lie).kind);
    shape.rest.set(id, (b?.lie ?? a.lie).rest);
  }
  return shape;
}

// How far each stem and limb of side is from its own in frame m, which
// stands for that side's tree
const WOOD_POINTS = ["from", "c1", "c2", "to"];
function strayed(side, m, name) {
  const off = { stems: new Map(), limbs: new Map() };
  const gap = (want, got) => {
    if (Math.hypot(want.from.x - got.from.x, want.from.y - got.from.y) > 30) return null;
    const d = {};
    for (const q of WOOD_POINTS) if (want[q] && got[q]) d[q] = { x: want[q].x - got[q].x, y: want[q].y - got[q].y };
    return d;
  };
  for (const [id, c] of side.curves) {
    const n = m.info.get(id), d = n && gap(c, n);
    if (d) off.stems.set(id, { ...d, tipR: c.tipR ? c.tipR - n.tipR : 0 });
  }
  const { byKey } = side;
  for (const l of m.segments) {
    const want = l.limb && byKey.get(l[name]), d = want && gap(want, l);
    if (d) off.limbs.set(want.key, { ...d, r0: want.r0 - l.r0, r1: want.r1 - l.r1 });
  }
  return off;
}
// Gives that back at e of the way. Points are shared between pieces of
// wood, so a piece moved gets its own
function giveBack(plan, e) {
  return (info, limbs) => {
    const nudge = (w, d, k) => {
      if (!d || !k) return;
      for (const q of WOOD_POINTS) if (d[q] && w[q]) w[q] = { x: w[q].x + d[q].x * k, y: w[q].y + d[q].y * k };
      for (const q of ["r0", "r1", "tipR"]) if (d[q]) w[q] += d[q] * k;
    };
    plan.off.forEach((off, i) => {
      const k = i ? e : 1 - e;
      for (const [id, d] of off.stems) { const n = info.get(id); if (n) nudge(n, d, k); }
      for (const l of limbs) nudge(l, off.limbs.get(i ? l.will : l.was), k);
    });
  };
}

// One frame of move fx at now: the model to draw, or null once it is over
function blendFrame(fx, now) {
  const t = clamp((now - fx.t0) / fx.dur, 0, 1);
  if (t >= 1) return null;
  if (fx.season) return seasonFrame(fx, (fx.x = lerp(fx.x0, fx.x1, fx.ease(t))));
  // A fir's boughs are no limbs: such a move is of its own
  if (fx.from.fir || fx.to.fir) return firFrame(fx, fx.ease(t));
  return woodFrame(fx, fx.ease(t));
}
// One frame, e of the way, of a move between two trees that are no firs
function woodFrame(fx, e) {
  // The tree it is going to may be a newer one of the same shape (live.js)
  if (fx.plan?.to !== fx.to || fx.plan.from !== fx.from) fx.plan = movePlan(fx);
  const shape = shapeAt(fx.plan, e);
  shape.settle = giveBack(fx.plan, e);
  const m = buildModel(fx.name, shape);
  m.frame = true;
  shadeLines(fx.plan, m, e);
  m.crownPieces = (n) => piecesBetween(fx.plan, n, m, e);
  fx.last = m;
  return m;
}

// The lines of frame m: one that changes colour turns from the old into the
// new, and one that only one of the trees has comes in or goes
function shadeLines(plan, m, e) {
  const mix = (a, b) => { const [x, y] = [a, b].map(cssParts); return x && y ? `rgb(${x.map((v, i) => Math.round(lerp(v, y[i], e))).join(",")})` : e < 0.5 ? a : b; };
  const muted = () => col("nodeMuted"), shadeOf = (w) => w.shade ?? (lineOf(w) ? routeStyle(lineOf(w)) : muted());
  for (const w of m.segments) {
    const p = w.limb ? null : plan.pages.get(w.node.page.id);
    if (p?.rides) continue;
    if (p && !(p.a && p.b)) continue;
    const old = w.limb ? plan.sides[0].byKey.get(w.was) : p.a.segment, a = old?.stemOf ?? old, line = lineOf(w);
    if (!a || (a.shade == null && lineOf(a) === line)) continue;
    w.shade = mix(shadeOf(a), line ? routeStyle(line) : muted());
    if (!lineOf(a)) w.lineA = e;
    else if (!line && !w.limb) { w.node.routeColor = lineOf(a); w.lineA = (a.lineA ?? 1) * (1 - e); }
    else if (a.lineA != null) w.lineA = lerp(a.lineA, 1, e);
  }
}
// A colour's three parts, from #rrggbb, rgb() or rgba()
function cssParts(css) {
  const hex = /^#([0-9a-f]{6})$/i.exec(css)?.[1];
  if (hex) return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const v = /^rgba?\(([^)]*)/.exec(css)?.[1].match(/[\d.]+/g)?.map(Number);
  return v?.length >= 3 ? v.slice(0, 3) : null;
}

// The pieces of page n's crown (leaves.js) in frame m, e of the way between
// the two trees: one both have moves with its wood, and one only one has
// draws back into the bark or grows out of it, while there is wood for it.
// The new are well out before the old go, so the crown never stands bare
function piecesBetween(plan, n, m, e) {
  const p = plan.pages.get(n.page.id), wood = m.limbsBy ??= [new Map(), new Map()];
  if (!m.limbsFound) { m.limbsFound = true; for (const l of m.segments) if (l.limb) { if (l.was) wood[0].set(l.was, l); if (l.will) wood[1].set(l.will, l); } }
  const pieces = [p?.a, p?.b].map((x, i) => (x ? crownPieces(plan.sides[i].m, x) : []).flatMap((q) => {
    if (q.key == null && !p.rides) return [{ q, w: n.segment }];
    const w = wood[i].get(q.key ?? `page:${p.id}`) ?? m.info.get(plan.sides[i].woods.get(q.key))?.segment;
    return w ? [{ q, w }] : [];
  }));
  const out = [], late = [...pieces[1]];
  for (const { q, w } of pieces[0]) {
    const i = late.findIndex((x) => x.w === w && samePiece(q, x.q)), v = q.vis ?? 1;
    if (i >= 0) { const [{ q: r }] = late.splice(i, 1); out.push({ ...pieceBetween(q, r, e), key: r.key, wood: w, vis: lerp(v, 1, e) }); continue; }
    // On wood that is closing, gone by the time it is (forksBetween)
    out.push({ ...q, wood: w, key: w.limb ? w.key : null, vis: v * (1 - (w.limb && !w.will ? smooth(0.2, 0.5, e) : smooth(0.35, 1, e))) });
  }
  for (const { q, w } of late) out.push({ ...q, wood: w, vis: w.limb && !w.was ? smooth(0.5, 0.8, e) : smooth(0, 0.65, e) });
  return out.filter((q) => q.vis > 0.01);
}
const crownPieces = (t, n) => { if (!n.crown) { const was = model; model = t; try { crownOf(n); } finally { model = was; } } return n.crown.plan?.pieces ?? []; };
const samePiece = (a, b) => a.k === b.k && (a.k === "shoot"
  ? a.shoots.length === b.shoots.length && Math.abs(a.t - b.t) < 0.12 && a.shoots.every((s, i) => { const r = b.shoots[i]; return s.parent === r.parent && s.mid === r.mid && Math.hypot(s.to.x - s.from.x - r.to.x + r.from.x, s.to.y - s.from.y - r.to.y + r.from.y) < 14; })
  : a.at === b.at && a.count === b.count && a.seed === b.seed);
// A piece both trees have: each leaf takes its new green in a moment of its
// own, as the light on it changes
function pieceBetween(a, b, e) {
  const turned = (i) => (i * 0.61803 + 0.31) % 1 < e, out = { ...b };
  if (a.tones && b.tones) {
    out.tones = b.tones.map((v, i) => (turned(i) ? v : a.tones[i] ?? v));
    out.backs = b.backs.map((v, i) => (turned(i) ? v : a.backs[i] ?? v));
  }
  if (b.k === "shoot") {
    out.t = lerp(a.t, b.t, e);
    out.shoots = b.shoots.map((r, i) => { const s = a.shoots[i]; return { ...r, t: s.t == null ? r.t : lerp(s.t, r.t, e), size: lerp(s.size, r.size, e), from: { x: 0, y: 0 }, to: { x: lerp(s.to.x - s.from.x, r.to.x - r.from.x, e), y: lerp(s.to.y - s.from.y, r.to.y - r.from.y, e) } }; });
  }
  return out;
}

// The open tree's frame this frame, or null once the move is over
function reshapeFrame(now) {
  const fx = reshapeFx, m = blendFrame(fx, now);
  if (!m) {
    // Landed: labels settle on the real tree, and new ones come in
    reshapeFx = null;
    positionPoints();
    fx.then?.();
    return null;
  }
  return m;
}
