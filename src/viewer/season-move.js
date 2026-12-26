// ---------- From one season's tree to another ----------------------------------------------------
// Turning Christmas or Chinese New Year on or off (festive.js) turns the tree
// into another kind: leafy, a fir (fir.js) or a plum (plum.js). That is a
// bigger change than a live snapshot's (reshape.js), so it has a move of its
// own, about as quick, and nothing in it swaps in one frame:
// - To or from a fir both trees are drawn, the old under the new, every page
//   in one place on both (twin). The new one's foliage opens from the foot
//   up as the old one's folds away just behind it, so the tree never stands
//   bare; the new wood comes in over the old, and then the old goes. A fir
//   rises out of the other tree's crown, or sinks into it, its star with it.
// - Between a leafy tree and a plum the wood is one tree's throughout, and
//   each leaf closes and opens again as a flower (blossomed, plum.js).
// - Each node shrinks on its stem and grows again as what the new tree has
//   there, from the ground up; so do the seedlings, presents and ingots, a
//   plot at a time, and the plots' earth fades in or out.
// Turned back on the way, it plays backwards from where it is; turned on to
// the third, it carries on from what is on screen (cut). A live snapshot's
// move stays as quick as it was
const SEASON_MS = reduceMotion ? 0 : 600, SEASON_EASE = easeFrom(0.7);
// What tree m is dressed as: "christmas", "newYear" or null, as festive says it
const dressOf = (m) => (m?.fir ? "christmas" : inPlum(m) ? "newYear" : null);
// How far a part of the tree is through its own turn at e of the move: it
// begins at `at`, a share `spread` later the higher u (0 to 1) it is, and takes `long`
const seasonTurn = (e, u, at, spread, long) => clamp((e - at - spread * u) / long, 0, 1);

// The move from tree `from` to `to`, which are not the same kind, following on
// from the move `running`, or null for one that is the same kind
function seasonMove(name, from, to, now, running) {
  const was = running?.season ? running : null;
  let cut = null;
  if (was) {
    const far = was.back ? "from" : "to", near = was.back ? "to" : "from";
    // Turned back: the same move the other way, from where it is
    if (dressOf(to) === dressOf(was[near]) && !was[near].frame) return { ...was, [near]: to, back: !was.back, plan: null, x0: was.x, x1: was.back ? 1 : 0, t0: now, ease: SEASON_EASE, dur: SEASON_MS * Math.max(0.35, Math.abs((was.back ? 1 : 0) - was.x)) };
    // A newer snapshot of the tree it is going to
    if (dressOf(to) === dressOf(was[far])) return { ...was, [far]: to, plan: null };
    // On to the third: from whichever of the two trees shows more, the other
    // folding away, and every node and plot from what it is now
    const { season } = from, other = from.twin && was.x < 0.5 ? from : from.twin;
    if (season) cut = { other, earth: seasonEarth(from), plot: (key) => plotLook(season, key), nodes: new Map(from.branches.map((n) => [n.page.id, nodeLook(n)])) };
    if (other === from) from = from.twin;
  }
  if (dressOf(from) === dressOf(to)) return null;
  return { name, from, to, season: { from: dressOf(from), to: dressOf(to) }, back: false, x: 0, x0: 0, x1: 1, cut, had: from.foliage ?? null, t0: now, dur: SEASON_MS, ease: SEASON_EASE, last: null };
}

// The highest and widest a tree's own wood reaches, for a fir to rise from
function crownReach(m) {
  return (m.reach ??= (() => {
    const on = m.branches.filter((n) => !groundRootOf(n, m.info));
    return { top: Math.max(1, ...on.map((n) => n.pos.y)), wide: Math.max(1, ...on.map((n) => Math.abs(n.pos.x))) };
  })());
}
// Fir f, k of the way out of the crown of the tree it isn't
function risingFir(f, other, k) {
  const { top, wide } = crownReach(other);
  return { foot: f.foot, apex: lerp(Math.max(f.foot + 40, Math.min(top, f.apex)), f.apex, k), wide: lerp(Math.min(wide, f.wide), f.wide, k) };
}

function seasonFir({ from, to }, e, early) {
  if (early) return from.fir ? risingFir(from.fir, to, 1 - e) : null;
  return to.fir ? risingFir(to.fir, from, e) : null;
}

// The height the bough of a page at p leaves the pole of a rising fir: from
// where it would to a page there, above Home at height foot, up to its own, at
const risingBough = (p, foot, at, k) => lerp(Math.min(at, Math.max(firLeaves(p), foot + 6)), at, k);

// How far tree m's pages are in leaf, and its wood there (veil), as drawTree
// takes a tree's growth. open: of a page u of the way up, or, for all that
// Home carries of a fir, its skirts, of u null
function foliageOf(m, veil, open) {
  const { top } = crownReach(m), stages = new Map();
  return {
    veil,
    get(n) {
      if (!n) return { front: Infinity, bark: veil, arcScale: 1, leaves: 1 };
      let st = stages.get(n.page.id);
      if (!st) {
        const u = m.fir && n.page.id === m.root.page.id ? null : clamp(n.pos.y / top, 0, 1);
        // What lies on the ground is the same wood on both trees
        const bark = groundRootOf(n, m.info) ? Number(!m.under) : veil;
        stages.set(n.page.id, (st = { front: Infinity, bark, arcScale: 1, leaves: open(u, n) }));
      }
      return st;
    },
  };
}

// One frame of it, e of the way
function seasonFrame(fx, e) {
  const { from, to } = fx.season, fir = from === "christmas" || to === "christmas";
  // Leaves a move cut short had not opened yet stay as they were
  const had = (n) => fx.had?.get(n).leaves ?? 1;
  let m;
  if (fir) {
    const old = firFrame(fx, e, true);
    m = firFrame(fx, e, false);
    old.under = true;
    m.twin = old;
    m.foliage = foliageOf(m, smooth(0.2, 0.48, e), (u) => (u == null ? clamp((e - 0.08) / 0.84, 0, 1) : smooth(0, 1, seasonTurn(e, u, 0.08, 0.34, 0.44))));
    old.foliage = foliageOf(old, 1 - smooth(0.48, 0.76, e), (u, n) => Math.min(had(n), u == null ? 1 - clamp((e - 0.1) / 0.8, 0, 1) : 1 - smooth(0, 1, seasonTurn(e, u, 0.2, 0.3, 0.44))));
  } else {
    m = woodFrame(fx, e);
    if (fx.had) m.foliage = foliageOf(m, 1, (u, n) => Math.max(had(n), smooth(0, 0.4, e)));
  }
  m.season = { from, to, e, cut: fx.cut };
  // What is left of the tree a move cut short was growing or folding away
  const other = fx.cut?.other, left = 1 - smooth(0, 0.35, e);
  if (other && left > 0) m.leaving = { tree: other, foliage: { veil: other.foliage.veil * left, get(n) { const st = other.foliage.get(n); return { ...st, bark: st.bark * left, leaves: st.leaves * left }; } } };
  const { top } = crownReach(m);
  for (const n of m.branches) n.turn = { from, to, was: fx.cut?.nodes.get(n.page.id), v: seasonTurn(e, clamp(n.pos.y / top, 0, 1), 0.12, 0.3, 0.5) };
  return (fx.last = m);
}

// Page n's node now: what kind it is (dressOf), and how large, 0 to 1 and a
// little over as it opens
function nodeLook(n) {
  const t = n.turn;
  if (!t) return { as: dressOf(model), k: 1 };
  return t.v < 0.5 ? { as: t.was ? t.was.as : t.from, k: (t.was?.k ?? 1) * (1 - smooth(0, 0.5, t.v)) } : { as: t.to, k: Math.max(0, leafOpen(t.v * 2 - 1)) };
}
// How much of the plots' earth shows: none under presents or ingots
const seasonEarth = (m) => (m.season ? lerp(m.season.cut?.earth ?? Number(!m.season.from), Number(!m.season.to), smooth(0.1, 0.8, m.season.e)) : Number(!festive));

// What stands on the plot `key` in a move, and how large: the old tree's,
// shrinking, or the new one's, growing
function plotLook({ from, to, e, cut }, key) {
  const v = seasonTurn(e, (hash(`turn:${key}`) % 1000) / 1000, 0.08, 0.28, 0.56), was = cut?.plot(key);
  return v < 0.5 ? { as: was ? was.as : from, k: (was?.k ?? 1) * (1 - v * 2) } : { as: to, k: v * 2 - 1 };
}
// The seedlings fs of a frame, their plots turning from what the old tree
// has on them into what the new one has
function drawTurningPlots(fs, now, px) {
  const whole = ctx.globalAlpha, looks = new Map(fs.map((f) => [f, plotLook(model.season, f.lie.bed?.group ?? f.page.id)]));
  for (const dress of new Set([...looks.values()].map((l) => l.as))) {
    if (dress) {
      for (const gift of giftsOf(model, dress)) {
        const l = looks.get(gift.lead);
        if (l?.as !== dress) continue;
        ctx.globalAlpha = whole * (gift.lead.fade ?? 1);
        drawPresent(gift, l.k, px, now);
      }
      continue;
    }
    for (const f of fs) {
      const l = looks.get(f), g = smooth(0, 1, l.k);
      if (l.as || g <= 0.01) continue;
      for (const n of offUnder(f)) stepLeaves(n, now, front(now));
      ctx.globalAlpha = whole * (f.fade ?? 1) * g;
      drawSaplingFoot(f, g, px);
      ctx.globalAlpha = whole * (f.fade ?? 1);
      drawSprout(f, g, px, now);
    }
  }
  ctx.globalAlpha = whole;
}

// ---------- An open plot from one season to another ---------------------------------------------
// With a plot open its young trees turn, and the tree they left waits as it
// is: each draws into its foot, its node with it, and the new season's grows
// out there, as the plot goes to the size those need and the camera with it.
// Turned again on the way, it carries on from what stands there
let plotTurn = null;
const plotTurnE = (now) => SEASON_EASE(clamp((now - plotTurn.t0) / SEASON_MS, 0, 1));
// What is seen at e of it: the old tree or the new one, and how large
const plotTurnLook = (e) => (e < 0.5 ? { m: plotTurn.from, k: plotTurn.k * (1 - smooth(0, 0.5, e)) } : { m: model, k: smooth(0.5, 1, e) });
// From tree `old`, whose plot was drawn L a cell, to the one shown now
function startPlotTurn(old, L) {
  if (!SEASON_MS) { if (!userMovedCamera) Object.assign(cam, bedFit()); return; }
  const now = moveStart(), seen = plotTurn ? plotTurnLook(plotTurnE(now)) : null, from = seen?.m === model ? old : seen?.m ?? old;
  const goal = userMovedCamera ? null : bedFit();
  plotTurn = { from, k: seen?.k ?? 1, L0: L, L1: bedOpen.grid.L, t0: now };
  hidePointsNow();
  app.dataset.nursery = "moving";
  if (goal) flyTo(goal, SEASON_MS, SEASON_EASE);
}
// The open plot with its cells L wide: its fence and stones are laid again (fence.js)
function plotCells(L) {
  bedOpen.grid = { ...bedOpen.grid, L, sides: null };
  bedOpen.plot = null;
}
function endPlotTurn() {
  if (!plotTurn) return;
  if (bedOpen?.grid) plotCells(plotTurn.L1);
  plotTurn = null;
  // Its nodes stay on from the turn's last frame, and its labels come back
  if (bedOpen && !bedFx) { app.dataset.nursery = "open"; positionPoints(); showPoints(); }
  treeNeedsPaint = true;
}
// Once a frame, before the plot is drawn: how large its cells are now
function plotTurnTick(now) {
  if (!plotTurn) return;
  if (!bedOpen || now - plotTurn.t0 >= SEASON_MS) { endPlotTurn(); return; }
  plotCells(lerp(plotTurn.L0, plotTurn.L1, plotTurnE(now)));
}
// Its young trees, back to front. draw: one tree, the model set to it
function drawPlotTurn(now, draw) {
  const e = plotTurnE(now), { m, k } = plotTurnLook(e), was = model, shown = pointsShown, grid = bedOpen.grid;
  if (k < 0.02) return;
  const { x, y, k: k0 } = cam, L = treeLayers(m);
  const feet = new Map(grid.cells.map((c) => [c.path, gridAt(grid, (c.c + 0.5) * grid.L, (c.r + 0.5) * grid.L)]));
  pointsShown = true;
  try {
    for (const f of [...L.growing].sort((a, b) => b.lie.foot.y - a.lie.foot.y)) {
      const foot = f.lie.foot, to = feet.get(f.page.path) ?? foot;
      for (const n of offUnder(f)) n.turn = { from: dressOf(plotTurn.from), to: dressOf(was), v: e };
      cam.k = k0 * k; cam.x = foot.x - (to.x - x) / k; cam.y = foot.y - (to.y - y) / k;
      model = L.each.get(f);
      draw();
      for (const n of offUnder(f)) n.turn = null;
    }
  } finally { model = was; pointsShown = shown; Object.assign(cam, { x, y, k: k0 }); worldTransform(); }
}
