// ---------- Reshape: one tree into another ------------------------------------------------------
// A view changing (another person's tree, or the whole one) and a live
// garden's new snapshot both move the tree. A live garden's new snapshot moves the tree into its new shape instead of
// growing it again. A page in both trees slides to its new place and girth;
// one only in the new tree grows out of the page it hangs from, and one only
// in the old tree draws back into it, its leaves falling as it goes. The
// camera moves in step.
// Each frame is a model of its own, grown from the two trees' shapes blended
// (buildModel's shape). Forks split as in the old tree until halfway, then
// as in the new, so the first and last frames are exactly the two trees.
// A snapshot that lands while a move is under way starts the next move from
// the frame on screen, as fast as that one was going (easeFrom, camera.js)
const RESHAPE_MS = reduceMotion ? 0 : 820;
let reshapeFx = null;

// A move of journey `name` from tree `from` to tree `to`, starting now:
// from rest, or carrying on from the move `was` under way. The open tree's
// is reshapeFx; a garden's other trees keep theirs (garden.js)
function reshapeOf(name, from, to, now, was = null) {
  return { name, from, to, t0: now, ...carryOn(was, now, RESHAPE_MS), last: null };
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
  reshapeFx = { ...reshapeOf(role, from, to, now, running), then: running?.then };
  // The camera arrives with the tree
  camAnim = { from: camFrom, to: goal, t0: now, ...carryOn(camWas, now, reshapeFx.dur), W0: W, H0: H };
  Object.assign(cam, camFrom);
  // A tree still growing in is drawn whole as it moves
  if (!keepGrowing && now - growStart < GROW_MS) growStart = -Infinity;
}

// The tree on screen now, to move from
const onScreen = () => reshapeFx?.last ?? model;

// Tree `from` with its pages under the ids tree `to` knows them by: two
// journeys have their own id for the same path
function sameIds(from, to) {
  if (!from || from.empty || !to || to.empty) return from;
  const id = new Map(to.all.map((p) => [p.path, p.id])), of = (p) => id.get(p.path) ?? p.id;
  return { ...from, orig: from.orig ?? from, info: new Map([...from.info.values()].map((n) => [of(n.page), { ...n, page: of(n.page) === n.page.id ? n.page : copyOf(n.page, { id: of(n.page) }), parent: n.parent ? { ...n.parent, id: of(n.parent) } : null }])) };
}

// Move from tree `from` into the model now in place: another view of the
// app. The growth front keeps moving if the garden is still growing in.
function changeShape(from) {
  startReshape(sameIds(from, model), { ...cam }, { keepGrowing: true });
}

// Where a page not in tree m sits there: at the nearest page above it that
// is, looking up through tree t
function anchorIn(m, t, id) {
  let n = t.info.get(id);
  while (n && !m.info.has(n.page.id)) n = n.parent ? t.info.get(n.parent.id) : null;
  return (n ? m.info.get(n.page.id) : m.root).pos;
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
  const young = (last ? to : from).lie.tree;
  const height = (n) => n.lie.tree.root.pos.y * n.lie.bed.k;
  const k = first && last ? lerp(height(from), height(to), e) / young.root.pos.y : (last ?? first).k;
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

// One frame of move fx at now: the model to draw, or null once it is over
function blendFrame(fx, now) {
  const t = clamp((now - fx.t0) / fx.dur, 0, 1);
  if (t >= 1) return null;
  const e = fx.ease(t), early = e < 0.5;
  // A piece on the ground (ground.js): its foot goes down from where it
  // joined, or rises back there
  // A sapling (ground.js) keeps the young tree it is drawn from
  const beds = blendBeds(fx.from.bed, fx.to.bed, e);
  const shape = { mix: { from: fx.from.salt, to: fx.to.salt, e }, pos: new Map(), weight: new Map(), theta: new Map(), split: new Map(), foot: new Map(), off: new Map(), rest: new Map(), saplings: new Map(), beds: new Map(), bed: beds.bed, extra: [], color: new Map(), fade: new Map() };
  for (const id of fx.to.info.keys()) {
    const a = fx.from.info.get(id), b = fx.to.info.get(id);
    const pa = a ? a.pos : anchorIn(fx.from, fx.to, id), pb = b.pos;
    shape.pos.set(id, { x: lerp(pa.x, pb.x, e), y: lerp(pa.y, pb.y, e) });
    shape.weight.set(id, lerp(a?.weight ?? 0, b.weight, e));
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
  const m = buildModel(fx.name, shape, fx.to.whole);
  m.frame = true;
  // Its pages' twigs and leaves are laid out as in the old tree until
  // halfway, then as in the new, so they move with the wood
  m.crownPlan = (path) => crownPlan(early ? fx.from : fx.to, path) ?? crownPlan(early ? fx.to : fx.from, path);
  fx.last = m;
  return m;
}

// What tree t counted and chose for the page at path (crownOf, leaves.js),
// worked out on t's own pages: a tree under other ids (sameIds) keeps them
// as orig
function crownPlan(t, path) {
  t = t.orig ?? t;
  const n = (t.byPath ??= new Map(t.branches.map((k) => [k.page.path, k]))).get(path);
  if (!n) return null;
  if (!n.crown) { const was = model; model = t; try { crownOf(n); } finally { model = was; } }
  return n.crown.plan;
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
