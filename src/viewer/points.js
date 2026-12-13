// ---------- Points: the pages, as buttons over the canvas -------------------------------------
let pointsShown = false;
// A fresh tree: every label waits for the tree to grow, then fades in
function buildPoints() {
  pointsLayer.textContent = "";
  pointsShown = false;
  pointsLayer.classList.remove("shown");
  if (!model || model.empty) return;
  for (const n of model.branches) {
    n.el = makePoint(n.page.id);
    n.tagW = 0;
    fillPoint(n);
    n.el.style.opacity = "0";
    pointsLayer.append(n.el);
  }
  positionPoints();
}
// One page's button, found again by its page id so it outlives the model
// it was made for: a live garden's new snapshot keeps it (syncPoints)
function makePoint(id) {
  const b = document.createElement("button");
  b.dataset.id = id;
  b.className = "pt quiet";
  // The page's node is drawn on the canvas (routes.js) and found there
  // (nodeAt, sections.js). The button sits on it, carries the label and
  // keyboard focus, and stays out of the pointer's way except where its
  // label shows
  b.addEventListener("click", (e) => { e.stopPropagation(); choose(id); });
  // Keyboard focus is drawn round the section on the canvas
  b.addEventListener("focus", () => { if (b.matches(":focus-visible")) focusSec = model.info.get(id) ?? null; mendHover(model.info.get(id)); });
  b.addEventListener("blur", (e) => { if (focusSec?.page.id === id) focusSec = null; mendBlur(id, e.relatedTarget); });
  return b;
}
// Its words: the label spells out the page's status; the wood shows it
// when the label is hidden. Rewritten only when they change, so a label
// keeps its measured width
function fillPoint(n) {
  const b = n.el, p = n.page;
  for (const s of ["observed", "source-only", "blocked"]) b.classList.toggle(s, p.status === s);
  b.setAttribute("aria-label", [p.label, p.path, p.status === "observed" ? null : `Pending, ${PAGE_SENTENCE[p.status].toLowerCase()}`].filter(Boolean).join(", "));
  const words = `${p.label}\u0000${p.status}\u0000${p.path}`;
  if (b.dataset.words === words) return;
  b.dataset.words = words;
  // The name, and under it, off the label's box so the name never moves,
  // its status and address: shown on hover, focus or selection. Rewritten
  // in place, so a line under it (markTaking) stays as it is
  let tag = b.firstChild;
  if (!tag) {
    tag = el("span", "tag");
    tag.append(document.createTextNode(""), el("span", "more"));
    b.append(tag);
  }
  tag.firstChild.textContent = p.label;
  const more = tag.querySelector(":scope > .more");
  more.replaceChildren();
  if (PAGE_TEXT[p.status]) more.append(el("em", "st " + p.status, PAGE_TEXT[p.status]), el("span", "sep", "·"));
  more.append(el("small", null, p.path));
  n.tagW = 0;
}
// A new snapshot of the same journey: each page keeps its button, label and
// place; a new page's fades in once the tree has moved, a page gone fades out
function syncPoints(old) {
  if (!model || model.empty) { buildPoints(); return; }
  const had = new Map((old?.branches ?? []).filter((n) => n.el).map((n) => [n.page.id, n]));
  const fresh = [];
  for (const n of model.branches) {
    const was = had.get(n.page.id);
    had.delete(n.page.id);
    n.el = was?.el ?? makePoint(n.page.id);
    n.tagW = was?.tagW ?? 0;
    fillPoint(n);
    if (!was) { n.el.style.opacity = "0"; pointsLayer.append(n.el); fresh.push(n); }
  }
  for (const gone of had.values()) {
    const b = gone.el;
    if (document.activeElement === b) b.blur();
    b.style.transition = reduceMotion ? "none" : "opacity .25s ease";
    b.style.opacity = "0";
    b.style.pointerEvents = "none";
    setTimeout(() => b.remove(), reduceMotion ? 0 : 260);
  }
  if (!pointsShown || !fresh.length) return;
  // Shown with the tree once it has moved, or at once when it doesn't move:
  // showFresh decides, once the move (if any) has started
  const show = () => fresh.forEach((n, i) => {
    if (!n.el.isConnected) return;
    n.el.style.transition = reduceMotion ? "none" : `opacity .4s ease ${Math.min(i * 30, 300)}ms`;
    n.el.style.opacity = "";
  });
  const before = freshShow;
  freshShow = before ? () => { before(); show(); } : show;
}
// New labels from syncPoints come in when the move under way lands
let freshShow = null;
function showFresh() {
  const show = freshShow;
  freshShow = null;
  if (!show) return;
  if (!reshapeFx) { requestAnimationFrame(show); return; }
  const then = reshapeFx.then;
  reshapeFx.then = then ? () => { then(); show(); } : show;
}
function showPoints() {
  pointsShown = true;
  pointsLayer.classList.add("shown");
  model.branches.forEach((n, i) => {
    n.el.style.transition = reduceMotion ? "none" : `opacity .4s ease ${Math.min(i * 18, 400)}ms`;
    n.el.style.opacity = "";
  });
  labelPass();
}
// The pages the garden is picturing say so on their own branches: each
// one's label shows where it sits at rest, with a line under it and how far
// the pass has got, over its neighbours rather than moving them: the labels
// stay still while page after page is pictured. Every journey and every
// branch is pictured at once, so the shown tree marks each of its own pages
// under way; a pass with none of them, or a tree not shown yet, leaves it
// to the footer
const takingShown = new Map();
function unmarkTaking(n) {
  n.el?.classList.remove("taking");
  // Its line fades out, then goes
  const line = n.el?.querySelector(".taking-line:not(.going)");
  if (line) {
    line.classList.add("going");
    line._gone = setTimeout(() => line.remove(), reduceMotion ? 0 : 240);
  }
  n.tagW = 0;
}
function markTaking() {
  const p = liveTaking, shown = pointsShown && model && !model.empty;
  const now = new Map(shown ? (p?.pages ?? []).filter((id) => model.info.has(id)).map((id) => [id, model.info.get(id)]) : []);
  for (const [id, n] of takingShown) if (now.get(id) !== n) unmarkTaking(n);
  takingShown.clear();
  for (const [id, n] of now) {
    takingShown.set(id, n);
    if (!n.el) continue;
    let line = n.el.querySelector(".taking-line");
    // One on its way out comes back
    if (line?.classList.contains("going")) {
      clearTimeout(line._gone);
      line.classList.remove("going");
      n.el.classList.add("taking");
      n.tagW = 0;
    }
    if (!line) {
      line = el("span", "taking-line");
      const words = el("span", "tl-words");
      words.append(el("i"), el("span"));
      const bar = el("b", "bar"); bar.append(el("b"));
      line.append(words, bar);
      n.el.firstChild.append(line);
      n.el.classList.add("taking");
      n.tagW = 0;
    }
    const text = p.total ? `Taking its picture… ${p.nos.get(id)} of ${p.total}` : "Taking its picture…";
    const words = line.querySelector(".tl-words span");
    if (words.textContent !== text) words.textContent = text;
    line.querySelector(".bar > b").style.width = p.total ? `${Math.max(4, Math.round((p.done / p.total) * 100))}%` : "4%";
    // A line that would leave the free area hangs the other way: worked out
    // from where it would hang unflipped, so it only moves when that changes
    const t = n.el.firstChild.getBoundingClientRect(), w = line.offsetWidth, left = n.el.classList.contains("left");
    const x0 = left ? t.right - w : t.left;
    line.classList.toggle("flip", x0 < free.x0 + 4 || x0 + w > free.x1 - 4);
  }
}
// decide: false only moves the labels with their nodes, keeping where each
// sits and whether it shows, for a move that lays them out where it lands
function positionPoints({ decide = true } = {}) {
  positionSigns();
  if (!model || model.empty) return;
  for (const n of model.branches) {
    // Anchored on the page's node, at the end of its stem; the label sits
    // level with it (labelPass)
    const p = toScreen(n.segment.to.x, n.segment.to.y);
    n.el.style.transform = `translate(${p.x}px,${p.y}px)`;
    // Labels lean away from the branch they hang off; on the ground, away
    // from the trunk
    const lying = groundRootOf(n)?.lie.kind === "fallen";
    n.prefLeft = lying ? n.pos.x < n.from.x : n.pos.x < (n.parent ? model.info.get(n.parent.id).pos.x : 0) - 1;
  }
  if (decide) labelPass();
  // The peek and a page's card follow their label as the camera moves
  if (peekWant) placePeek();
  if (mendOn) placeMend();
}
// The labels laid out for camera pose `pose` (where a move lands), then put
// back on their nodes where the camera is now
function labelsAt(pose) {
  const was = { x: cam.x, y: cam.y, k: cam.k };
  Object.assign(cam, { x: pose.x, y: pose.y, k: pose.k });
  try { positionPoints(); } finally { Object.assign(cam, was); }
}
// A pan, pinch or zoom: the labels move with the tree once a frame (frame(),
// draw-tree.js), and are laid out again once it has rested a moment
let pointsMoved = false, pointsRest = 0;
function pointsFollow() {
  pointsMoved = true;
  clearTimeout(pointsRest);
  pointsRest = setTimeout(() => { pointsRest = 0; if (!camAnim) positionPoints(); }, 140);
}
// While the tree moves into its new shape, each label rides on its page's
// node in the frame drawn (m), keeping the side labelPass chose for the
// shape it is moving to
function followPoints(m) {
  for (const n of model.branches) {
    const f = m.info.get(n.page.id);
    if (!f?.segment) continue;
    // Where the air has put it, too (sway.js)
    const p = nodeOnScreen(f);
    n.el.style.transform = `translate(${p.x}px,${p.y}px)`;
  }
  if (mendOn) placeMend();
}
// Every label sits in the same place against its node: level with it, its
// box starting LABEL_OFF pixels from the node's centre (.pt .tag in
// viewer.css), to the right or to the left. Nothing ties a label to its
// node but that: no leader
const LABEL_OFF = 10;
// What a label in view pays to change sides (a spot's cost: 4 for each
// sample of wood it covers, 3 for not being the side it leans to)
const SIDE_KEEP = 7;
// A label in view changes sides out of sight: it fades, moves over and comes
// back, never jumping across its node in plain view
const SIDE_FADE_MS = 130;
// Labels a person can see: the tree's own, not the garden's view or an open page
const labelsInView = () => pointsShown && mode === "tree" && !gardenView;
function sideOf(b, left) {
  // Only a side someone saw is kept
  b._side = labelsInView() ? left : undefined;
  if (b.classList.contains("left") === left) {
    if (b._turn) { clearTimeout(b._turn); b._turn = 0; b.classList.remove("turning"); }
    return;
  }
  const seen = labelsInView() && !reduceMotion && !b.classList.contains("quiet") && b.style.opacity === "";
  if (!seen) {
    if (b._turn) { clearTimeout(b._turn); b._turn = 0; b.classList.remove("turning"); }
    b.classList.toggle("left", left);
    return;
  }
  b._to = left;
  if (b._turn) return;
  b.classList.add("turning");
  b._turn = setTimeout(() => { b._turn = 0; b.classList.toggle("left", b._to); b.classList.remove("turning"); }, SIDE_FADE_MS);
}
// Clear space kept round a shown label, so neighbours never touch
const LABEL_GAP = { x: 10, y: 6 };
// Labels go where they fit: the selected page and matches first, then the
// pages nearest the trunk, then the heaviest. Each tries the side away from
// the branch it hangs off, then the other, and takes the one that covers no
// other label or node, and the least of other pages' wood. A label left out
// gets one repair: the single shown label in its way moves to its other
// side if that lets both show. A selected page or a match always shows; the
// rest show on hover, on the side where they overlap the shown labels least
// A label's width is measured once (tagW). One measured before the
// typeface (src/font.mjs) came in is the fallback's, so measure again then
document.fonts?.ready.then(() => {
  if (!model || model.empty) return;
  for (const n of model.branches) n.tagW = 0;
  labelPass();
});
function labelPass() {
  if (!model || model.empty) return;
  const sel = selectedPage();
  // Every node, which no label may cover: a label over another page's node
  // would read as that page's
  const nodes = model.branches.map((n) => ({ n, ...toScreen(n.segment.to.x, n.segment.to.y) })), nr = nodeR() + NODE_RIM + 2;
  // Every page's own stem, for counting the wood a label would cross
  const wood = model.branches.map((n) => {
    const pts = n.segment.samples.filter((_, i) => i % 2 === 0).map((s) => ({ ...toScreen(s.x, s.y), r: s.r * cam.k }));
    return { n, pts, x0: Math.min(...pts.map((c) => c.x - c.r)), x1: Math.max(...pts.map((c) => c.x + c.r)), y0: Math.min(...pts.map((c) => c.y - c.r)), y1: Math.max(...pts.map((c) => c.y + c.r)) };
  });
  const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const near = (a, b) => overlap({ x0: a.x0 - LABEL_GAP.x, x1: a.x1 + LABEL_GAP.x, y0: a.y0 - LABEL_GAP.y, y1: a.y1 + LABEL_GAP.y }, b);
  const order = [...model.branches].sort((a, b) => (b.page === sel) - (a.page === sel) || (query ? (b.match ? 1 : 0) - (a.match ? 1 : 0) : 0) || a.depth - b.depth || b.weight - a.weight);
  // Every label's candidate spots, cheapest first; `ok` ignores other labels
  for (const n of order) {
    // The tag's own width at rest; measured once it has a layout
    if (!n.tagW) n.tagW = n.el.firstChild.offsetWidth;
    const w = n.tagW || 14 + n.page.label.length * 7, h = 21;
    n.spots = [];
    const p = toScreen(n.segment.to.x, n.segment.to.y), o = LABEL_OFF;
    // A label in view keeps its side unless the other is clearly better
    const side = labelsInView() && n.el._side !== undefined && !n.el.classList.contains("quiet") ? n.el._side : null;
    for (const left of [n.prefLeft, !n.prefLeft]) {
      const box = left ? { x0: p.x - o - w, x1: p.x - o } : { x0: p.x + o, x1: p.x + o + w };
      box.y0 = p.y - h / 2; box.y1 = p.y + h / 2;
      const inArea = box.x0 > free.x0 && box.x1 < free.x1 && box.y0 > free.y0 && p.y < free.y1;
      const blocked = nodes.some((c) => c.n !== n && c.x > box.x0 - nr && c.x < box.x1 + nr && c.y > box.y0 - nr && c.y < box.y1 + nr);
      const crossed = wood.reduce((s, v) => (v.n === n || !overlap(box, v) ? s : s + v.pts.filter((c) => c.x > box.x0 - c.r && c.x < box.x1 + c.r && c.y > box.y0 - c.r && c.y < box.y1 + c.r).length), 0);
      n.spots.push({ left, box, inArea, ok: inArea && !blocked, cost: crossed * 4 + n.spots.length * 3 + (side !== null && left !== side ? SIDE_KEEP : 0) });
    }
    n.spots.sort((a, b) => a.cost - b.cost);
  }
  const shown = new Map();
  const clearOf = (s, skip) => [...shown].every(([m, t]) => m === skip || !near(s.box, t.box));
  for (const n of order) {
    const forced = n.page === sel || (query && n.match);
    let spot = n.spots.find((s) => s.ok && clearOf(s));
    if (!spot && !query) {
      // One repair: move the only shown label in the way, if it has room elsewhere
      let best = null;
      for (const s of n.spots.filter((s) => s.ok)) {
        const inWay = [...shown].filter(([, t]) => near(s.box, t.box));
        if (inWay.length !== 1) continue;
        const [m] = inWay[0];
        if (m.page === sel) continue;
        const alt = m.spots.find((a) => a.ok && a !== shown.get(m) && clearOf(a, m) && !near(a.box, s.box));
        if (alt && (!best || s.cost + alt.cost < best.cost)) best = { s, m, alt, cost: s.cost + alt.cost };
      }
      if (best) { shown.set(best.m, best.alt); spot = best.s; }
    }
    if (spot && (forced || !query)) shown.set(n, spot);
    else if (forced) shown.set(n, n.spots.find((s) => s.ok) ?? n.spots.find((s) => s.inArea) ?? n.spots[0]);
  }
  for (const n of order) {
    // A label that doesn't show waits where it will cover the least on hover
    const covers = (s) => [...shown.values()].reduce((sum, t) => sum + overlap(s.box, t.box), 0);
    const best = shown.get(n) ?? n.spots.map((s) => ({ s, c: covers(s) })).sort((a, b) => b.s.inArea - a.s.inArea || a.c - b.c || a.s.cost - b.s.cost)[0].s;
    sideOf(n.el, best.left);
    n.el.classList.toggle("quiet", !shown.has(n));
  }
  // Once every label is in place, so its line is measured where it is
  markTaking();
}
