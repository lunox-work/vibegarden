// ---------- A sapling up close --------------------------------------------------------------------
// A page no link leads to grows by the trunk as a sapling (ground.js): a
// young tree of its own, its first page its trunk, drawn small. A click on
// it, in a view where the tree's pages take clicks, brings it up close: the
// camera goes in to it as it grows to fill the view, while the whole tree
// steps back behind it, smaller, paler and soft, as far things are. Up
// close it is a tree like any other (model is the sapling's own, from
// buildModel, the whole tree kept as model.main): its pages are buttons
// with labels, a click opens one, search finds them. Esc, f, the trail, a
// wheel out past it or a click on the tree behind go back, the same way
// round: the sapling shrinks back to where it stands and the tree comes
// forward again.
// The sapling drawn small by the trunk is its young tree drawn smaller
// (plantSapling), so nothing changes shape on the way in or out.
// Spec: docs/specs/2026-12-14-sapling-design.md
// While up close: the journey and the sapling's first page; ids, the
// pages on it (buildModel)
let saplingAt = null;
// The move in (dir 1) or out (dir -1): { dir, t0, dur, then }
let saplingFx = null;
// The whole tree behind: the tree as it rested (main, cam), drawn once to
// a layer of its own without the sapling, and where it stands behind
let saplingBack = null;
const SAPLING_MS = reduceMotion ? 0 : 1000;
// How far the tree steps back: its strength, how soft it goes, and how big
// it stands against the sapling's young tree
const BACK_ALPHA = 0.4, BACK_BLUR = 2.4, BACK_SIZE = 0.62;
const SAPLING_LABEL = (name) => `${name} and the pages under it, drawn as a young tree: each page on it is a button`;
const canBlur = "filter" in CanvasRenderingContext2D.prototype;

// How far up close the view is, eased: 0 on the tree, 1 up close
function saplingE(now) {
  if (!model?.sapling) return 0;
  if (!saplingFx) return 1;
  const t = saplingFx.dur ? easeInOutCubic(clamp((now - saplingFx.t0) / saplingFx.dur, 0, 1)) : 1;
  return saplingFx.dir > 0 ? t : 1 - t;
}

// The sapling a pointer is over, on the tree as it is drawn: its young
// tree's box, from its foot to the top of its leaves
function saplingHit(sx, sy) {
  if (!model || model.empty || model.sapling || saplingFx || mode !== "tree") return null;
  for (const f of model.ground ?? []) {
    if (f.lie.kind !== "sapling" || taped(role)) continue;
    const b = f.lie.box, lo = toScreen(b.x0, b.y0), hi = toScreen(b.x1, b.y1), pad = 4;
    if (sx >= lo.x - pad && sx <= hi.x + pad && sy >= hi.y - pad && sy <= lo.y + pad) return f;
  }
  return null;
}

// The camera that has young tree S where its sapling stands by the trunk,
// with the tree seen by camera c
const saplingCam = (c, f) => { const k = f.lie.scale, F = f.lie.foot; return { k: c.k * k, x: (c.x - F.x) / k, y: (c.y - F.y) / k }; };

// Up close to sapling f (a page of the tree on screen, the sapling's first)
function openSapling(f) {
  if (!f?.lie?.tree || saplingFx || model?.sapling || mode !== "tree" || gardenView) return;
  const main = model, S = f.lie.tree;
  // Nothing on the tree stays in hand
  setHotSection(null);
  focusSec = null;
  lit.clear();
  hidePeek();
  if (selected) select(null);
  reshapeFx = null;
  povFx = null;
  // The tree as it rests now: where it comes back to
  const rest = camAnim ? camGoal(camAnim) : { ...cam };
  saplingAt = { role, id: f.page.id, ids: new Set(S.info.keys()) };
  S.main = main;
  saplingBack = { main, cam: rest, W, H, id: f.page.id, hov: 0 };
  model = S;
  buildSections();
  buildPoints();
  // From the sapling where it stands on screen now, to its tree in full
  Object.assign(cam, saplingCam({ ...cam }, f));
  camAnim = null;
  userMovedCamera = false;
  saplingFx = { dir: 1, t0: moveStart(), dur: SAPLING_MS, then: null };
  flyTo(fitView, SAPLING_MS);
  app.dataset.sapling = "moving";
  canvas.setAttribute("aria-label", SAPLING_LABEL(f.page.label));
  renderTrail();
  applySearch();
  noteAddress(true);
  treeNeedsPaint = true;
}

// Back to the tree, the way it came: then, once there
function closeSapling({ then = null } = {}) {
  if (!model?.sapling) { then?.(); return; }
  if (saplingFx?.dir < 0) { if (then) saplingFx.then = then; return; }
  const main = model.main, f = main.info.get(saplingAt?.id);
  setHotSection(null);
  focusSec = null;
  hidePeek();
  if (selected) select(null);
  reshapeFx = null;
  // The labels go while it shrinks back
  pointsShown = false;
  pointsLayer.classList.remove("shown");
  const back = backCam();
  if (!f?.lie?.tree) { landSapling(back, then); return; }
  const e = saplingE(moveStart());
  saplingFx = { dir: -1, t0: moveStart() - (1 - e) * SAPLING_MS, dur: SAPLING_MS, then };
  flyTo(saplingCam(back, f), SAPLING_MS * e);
  app.dataset.sapling = "moving";
  noteAddress(true);
  treeNeedsPaint = true;
}
// Back on the tree at once, as it rests (a change of journey, a page not
// on the sapling, a sapling planted on the tree meanwhile)
function dropSapling() {
  if (!model?.sapling && !saplingAt) return;
  const back = model?.sapling ? backCam() : null;
  if (model?.sapling) { model = model.main; lit.clear(); }
  saplingAt = null;
  saplingFx = null;
  saplingBack = null;
  delete app.dataset.sapling;
  canvas.setAttribute("aria-label", gardenView ? GARDEN_LABEL : TREE_LABEL);
  if (back) { camAnim = null; Object.assign(cam, back); }
}
function landSapling(back, then) {
  const main = model.main;
  model = main;
  saplingAt = null;
  saplingFx = null;
  saplingBack = null;
  delete app.dataset.sapling;
  canvas.setAttribute("aria-label", TREE_LABEL);
  camAnim = null;
  Object.assign(cam, back);
  hotSec = null; focusSec = null; lit.clear();
  buildSections();
  buildPoints();
  renderTrail();
  applySearch();
  treeNeedsPaint = true;
  then?.();
}

// Where the tree rests to come back to: as it was left, or fitted again
// to a screen that has changed size since
function backCam() {
  const b = saplingBack, main = model.sapling ? model.main : model;
  if (b && b.W === W && b.H === H) return { ...b.cam };
  const was = model;
  model = main;
  try { return fitView(); } finally { model = was; }
}

// Once a frame: a move in or out that has landed
function saplingTick(now) {
  if (!saplingFx || now < saplingFx.t0 + saplingFx.dur) return;
  const fx = saplingFx;
  if (fx.dir > 0) {
    saplingFx = null;
    app.dataset.sapling = "near";
    positionPoints();
    return;
  }
  landSapling(backCam(), fx.then);
}

// ---------- The tree behind ---------------------------------------------------------------------
// The tree as it rested, without the sapling, drawn once to a layer (again
// only when the screen, the palette or the tree changes), then laid behind
// the sapling's young tree: as the view goes in, it shrinks about its foot
// towards a place beside and above the sapling's, the far side from where
// the sapling stood, and goes pale and soft
function drawSaplingBack(now) {
  const b = saplingBack, main = model.main;
  if (!b || !main || main.empty) return;
  if (b.W !== W || b.H !== H) { b.cam = backCam(); b.W = W; b.H = H; b.goal = null; }
  const key = `${canvas.width}x${canvas.height}|${paletteV}`;
  if (b.key !== key || b.drawn !== main) paintBack(b, main, now, key);
  const e = saplingE(now), goal = (b.goal ??= backGoal(b, main));
  // Under the pointer it comes forward a little: a click goes back to it
  b.hov += ((b.over && !saplingFx ? 1 : 0) - b.hov) * 0.18;
  if (Math.abs(b.hov - (b.over ? 1 : 0)) > 0.01) treeNeedsPaint = true;
  const s = lerp(1, goal.s, e), at = { x: lerp(goal.from.x, goal.to.x, e), y: lerp(goal.from.y, goal.to.y, e) };
  ctx.save();
  ctx.setTransform(DPR * s, 0, 0, DPR * s, DPR * (at.x - goal.from.x * s), DPR * (at.y - goal.from.y * s));
  ctx.globalAlpha = lerp(1, BACK_ALPHA + 0.18 * b.hov, e);
  const soft = e >= 1 && b.soft;
  if (!soft && canBlur && e > 0) ctx.filter = `blur(${(BACK_BLUR * e * DPR).toFixed(2)}px)`;
  ctx.drawImage(soft ? b.soft : b.canvas, 0, 0, canvas.width / DPR, canvas.height / DPR);
  ctx.restore();
  b.box = { x0: at.x + (goal.box.x0 - goal.from.x) * s, x1: at.x + (goal.box.x1 - goal.from.x) * s, y0: at.y + (goal.box.y0 - goal.from.y) * s, y1: at.y + (goal.box.y1 - goal.from.y) * s };
}
// The tree without the sapling, as it was on screen, drawn to b.canvas,
// and a soft copy of it for when the view is up close
function paintBack(b, main, now, key) {
  b.key = key; b.drawn = main; b.goal = null;
  const id = b.id, f = main.info.get(id), gone = new Set(f ? offUnder(f).map((n) => n.page.id) : []);
  const keep = (n) => !gone.has(n.page.id);
  const shown = { ...main, branches: main.branches.filter(keep), segments: main.segments.filter((s) => (s.node ? keep(s.node) : !s.owner || keep(s.owner))), ground: main.ground.filter((g) => g !== f), crownMerge: null };
  b.canvas ??= document.createElement("canvas");
  if (b.canvas.width !== canvas.width || b.canvas.height !== canvas.height) { b.canvas.width = canvas.width; b.canvas.height = canvas.height; }
  const was = { model, ctx, leafHost, cam: { ...cam }, hot: hotSec, focus: focusSec };
  ctx = b.canvas.getContext("2d");
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, b.canvas.width, b.canvas.height);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  model = leafHost = shown;
  hotSec = focusSec = null;
  Object.assign(cam, b.cam);
  try {
    const inGarden = gardenShown();
    if (inGarden) drawGardenBack(now);
    drawTree(now, { ground: !inGarden, roots: !inGarden });
    if (inGarden) drawGardenFront(now, { signs: false });
    else drawPlacardAlone(now);
  } finally {
    model = was.model; ctx = was.ctx; leafHost = was.leafHost; hotSec = was.hot; focusSec = was.focus;
    Object.assign(cam, was.cam);
  }
  b.soft = null;
  if (!canBlur) return;
  b.soft = document.createElement("canvas");
  b.soft.width = b.canvas.width; b.soft.height = b.canvas.height;
  const g = b.soft.getContext("2d");
  g.filter = `blur(${(BACK_BLUR * DPR).toFixed(2)}px)`;
  g.drawImage(b.canvas, 0, 0);
}
// Where the tree stands behind the sapling's young tree, on screen: its
// foot as it rested (from), where it goes (to) and how big (s), and its box
function backGoal(b, main) {
  const at = (c, x, y) => ({ x: (x - c.x) * c.k + W / 2, y: (c.y - y) * c.k + H / 2 });
  const near = fitView(), foot = at(near, 0, 0), tall = Math.max(1, model.bounds.maxY * near.k);
  const from = at(b.cam, 0, 0), top = at(b.cam, 0, main.bounds.maxY), its = Math.max(1, from.y - top.y);
  // A garden's whole lawn and people are on the layer: it is the tree's
  // height that is matched
  const s = clamp((BACK_SIZE * tall) / its, 0.22, 0.85);
  const f = main.info.get(b.id), side = (f?.lie.foot.x ?? 1) >= 0 ? 1 : -1;
  const wide = (main.bounds.maxX - main.bounds.minX) * b.cam.k * s, own = (model.bounds.maxX - model.bounds.minX) * near.k;
  // Beside the sapling's young tree, on the far side from where it stood,
  // half behind it, and a little higher, as further away
  const x = clamp(foot.x - side * (own * 0.32 + wide * 0.22), free.x0 + wide * 0.3, free.x1 - wide * 0.3);
  // Standing on ground further off than the sapling's: the front of a
  // garden's lawn, or the tree's own foot, a little above its horizon
  const low = garden ? at(b.cam, 0, -(garden.lawnR * ISO + garden.thick)).y : from.y;
  const y = foot.y - tall * 0.05 - (low - from.y) * s;
  const lo = at(b.cam, garden ? -garden.lawnR : main.bounds.minX, garden ? -(garden.lawnR * ISO + garden.thick) : main.bounds.minY), hi = at(b.cam, garden ? garden.lawnR : main.bounds.maxX, main.bounds.maxY);
  return { from, to: { x, y }, s, box: { x0: lo.x, x1: hi.x, y0: hi.y, y1: lo.y } };
}
// Whether a screen point is on the tree behind, and not on the sapling's
// own young tree: a click there goes back to it
function backAt(sx, sy) {
  const b = saplingBack;
  if (!model?.sapling || saplingFx || !b?.box || mode !== "tree") return false;
  if (sx < b.box.x0 || sx > b.box.x1 || sy < b.box.y0 || sy > b.box.y1) return false;
  const o = model.bounds, lo = toScreen(o.minX, 0), hi = toScreen(o.maxX, o.maxY);
  return !(sx >= lo.x && sx <= hi.x && sy >= hi.y && sy <= lo.y);
}
function setBackOver(on) {
  const b = saplingBack;
  if (!b || !!b.over === on) return;
  b.over = on;
  stage.classList.toggle("on-back", on);
  treeNeedsPaint = true;
}
