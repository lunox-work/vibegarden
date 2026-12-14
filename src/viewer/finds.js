// ---------- What a search finds, on the tree ------------------------------------------------
// Every mark a search puts on the wood eases in and out as the person types,
// so nothing jumps on a keystroke: the veil over the pages it doesn't find,
// their veins, nodes and leaves stepping back, the edge round a page it
// finds, and that page's way up from the ground. Each found page has a
// strength (0 to 1), kept by journey and page, not on a model, so it lasts
// through a live snapshot and a tree moving into a new shape (reshape.js).
// A page found again while its way is still fading keeps its way; one found
// afresh grows its way up from the ground. All the ways in a tree share one
// beat (`findClock`), so their comets leave the ground together and run up
// a shared trunk as one before they part
const FIND_IN = 130, FIND_OUT = 240;
// How much the search shows at all: eased to 1 while there is a query
let searchA = 0, searchLast = 0, searchT0 = 0;
// role -> { t: the frame last eased, pages: page id -> { a, on, t0 } }
const finds = new Map();
// Once a frame, before any tree is drawn
function searchTick(now) {
  const dt = Math.min(now - (searchLast || now), 100);
  searchLast = now;
  if (query && !searchA) searchT0 = now;
  searchA = easeTo(searchA, query ? 1 : 0, dt, FIND_IN, FIND_OUT);
  if (searchA || query) treeNeedsPaint = true;
}
// The tree being drawn (`model`) eased towards what the search finds in it
// now. Called as each tree is drawn, once a frame for each journey
function findStep(now) {
  if (!model || model.empty) return;
  let f = finds.get(model.role);
  if (!f) { if (!query) return; finds.set(model.role, (f = { t: now, pages: new Map() })); }
  if (f.t === now) return;
  const dt = Math.min(now - f.t, 100);
  f.t = now;
  for (const n of model.branches) {
    const on = !!query && hit(n.page);
    let s = f.pages.get(n.page.id);
    if (!s) { if (!on) continue; f.pages.set(n.page.id, (s = { a: 0, on: false, t0: now })); }
    // Found afresh, not caught on its way out: its way grows again
    if (on && !s.on && s.a < 0.05) s.t0 = now;
    s.on = on;
    s.a = easeTo(s.a, on ? 1 : 0, dt, FIND_IN, FIND_OUT);
    if (!s.a && !on) f.pages.delete(n.page.id);
  }
  if (!f.pages.size && !query) finds.delete(model.role);
}
const findOf = (page) => (page ? finds.get(page.role)?.pages.get(page.id) ?? null : null);
// How far the search sets a page back: 0 for one it finds, or with no search
const searchDim = (page) => searchA * (1 - (findOf(page)?.a ?? 0));
// The pages of the tree being drawn whose way shows, with their strength
function foundWays() {
  const f = finds.get(model?.role);
  if (!f) return [];
  return model.branches.filter((n) => f.pages.get(n.page.id)?.a > 0.003);
}
// One beat for the ways of one tree: as long as the longest way's comet
// takes, then the rest
function findClock(ways, px) {
  let longest = 0;
  for (const n of ways) {
    const chain = chainOf(n.page);
    longest = Math.max(longest, chain[chain.length - 1].arc1 - chainStart(chain));
  }
  return { t0: searchT0, period: ((longest / px + COMET_TAIL) / COMET_SPEED) * 1000 + COMET_REST };
}
