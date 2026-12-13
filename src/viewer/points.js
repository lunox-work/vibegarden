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
  // The page is its stretch of wood (sections.js); its stop is drawn on
  // the canvas (routes.js), not a button. The button
  // carries the label and keyboard focus, and stays out of the pointer's
  // way except where its label shows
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
  const tag = document.createElement("span"); tag.className = "tag";
  tag.append(p.label);
  if (PAGE_TEXT[p.status]) tag.append(el("em", "st " + p.status, PAGE_TEXT[p.status]));
  const small = document.createElement("small"); small.textContent = p.path; tag.append(small);
  b.replaceChildren(tag);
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
  if (!pointsShown) return;
  // Shown with the tree: after its move, or at once when it doesn't move
  const show = () => fresh.forEach((n, i) => {
    if (!n.el.isConnected) return;
    n.el.style.transition = reduceMotion ? "none" : `opacity .4s ease ${Math.min(i * 30, 300)}ms`;
    n.el.style.opacity = "";
  });
  if (reshapeFx) reshapeFx.then = show; else requestAnimationFrame(show);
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
// The page the garden is picturing says so on its own branch: its label
// shows where it sits at rest, with a line under it and how far the pass
// has got, over its neighbours rather than moving them: the labels stay
// still while one page after another is pictured. A page of another
// journey, or a tree not shown yet, leaves it to the chip
let takingShown = null;
function markTaking() {
  const p = liveTaking, n = p?.page && pointsShown && model && !model.empty ? model.info.get(p.page) ?? null : null;
  if (takingShown && takingShown !== n) {
    takingShown.el?.classList.remove("taking");
    takingShown.el?.querySelector(".taking-line")?.remove();
    takingShown.tagW = 0;
  }
  const changed = (takingShown?.page ?? null) !== (n?.page ?? null);
  takingShown = n;
  if (n?.el) {
    let line = n.el.querySelector(".taking-line");
    // fillPoint rewrites a tag whose words changed, and the line with it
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
    const text = p.total ? `Taking its picture… ${p.no} of ${p.total}` : "Taking its picture…";
    const words = line.querySelector(".tl-words span");
    if (words.textContent !== text) words.textContent = text;
    line.querySelector(".bar > b").style.width = p.total ? `${Math.max(4, Math.round((p.done / p.total) * 100))}%` : "4%";
    // A line that would leave the free area hangs the other way
    line.classList.remove("flip");
    const r = line.getBoundingClientRect();
    if (r.left < free.x0 + 4 || r.right > free.x1 - 4) line.classList.add("flip");
  }
  if (changed) renderGrowing();
}
function positionPoints() {
  if (!model || model.empty) return;
  for (const n of model.branches) {
    // Anchored at the middle of the page's own stem; the label may slide
    // along the stem from there (labelPass)
    const p = toScreen(n.mid.x, n.mid.y);
    n.el.style.transform = `translate(${p.x}px,${p.y}px)`;
    // Labels lean away from the branch they hang off; on the ground, away
    // from the trunk
    const lying = groundRootOf(n)?.lie.kind === "fallen";
    n.prefLeft = lying ? n.pos.x < n.from.x : n.pos.x < (n.parent ? model.info.get(n.parent.id).pos.x : 0) - 1;
  }
  labelPass();
  // The peek follows its label as the camera moves
  if (peekWant) placePeek();
}
// While the tree moves into its new shape, each label rides on its page's
// stem in the frame drawn (m), keeping the place labelPass chose for the
// shape it is moving to
function followPoints(m) {
  for (const n of model.branches) {
    const f = m.info.get(n.page.id);
    if (!f?.segment) continue;
    const q = bez(f.segment, 0.5), p = toScreen(q.x, q.y);
    n.el.style.transform = `translate(${p.x}px,${p.y}px)`;
  }
}
// Where along its own stem a label may sit, best first: level with its
// stop at the stem's end, where its children leave (routes.js), then a
// little way back down the stem. Failing those, it stands a little further
// out from the stem
const LABEL_T = [1, 0.86, 0.72, 0.58];
const LABEL_PUSH = [0, 18, 36];
// Clear space kept round a shown label, so neighbours never touch
const LABEL_GAP = { x: 10, y: 6 };
// Labels go where they fit: the selected page and matches first, then the
// pages nearest the trunk, then the heaviest. Each tries both sides at a few
// points along its own stem, and takes the spot that covers no other label
// or collar, and the least of other pages' wood. A
// label left out gets one repair: the single shown label in its way moves
// to another spot if that lets both show. A selected page or a match always
// shows; the rest show on hover, parked where they overlap the shown labels
// least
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
  const collars = model.branches.flatMap((n) => (n.collar ? [toScreen(n.collar.p.x, n.collar.p.y)] : []));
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
    // On a fallen branch the stem lies flat, so a label back down it draws
    // its tick along the wood: it keeps to the stem's end where it can
    const along = groundRootOf(n)?.lie.kind === "fallen" ? 20 : 0;
    for (const push of LABEL_PUSH) for (const t of LABEL_T) {
      // Clear of the stem's girth, or of an interchange pill (routes.js)
      const q = bez(n.segment, t), p = toScreen(q.x, q.y), o = Math.round(Math.max(radAt(n.segment, t) * cam.k, pillReach(n))) + push;
      for (const left of [n.prefLeft, !n.prefLeft]) {
        // The tag starts 8 px past the stem's girth (see .pt .tag)
        const box = left ? { x0: p.x - o - 8 - w, x1: p.x - o - 8 } : { x0: p.x + o + 8, x1: p.x + o + 8 + w };
        box.y0 = p.y - h / 2; box.y1 = p.y + h / 2;
        const inArea = box.x0 > free.x0 && box.x1 < free.x1 && box.y0 > free.y0 && p.y < free.y1;
        const blocked = collars.some((c) => c.x > box.x0 - 6 && c.x < box.x1 + 6 && c.y > box.y0 - 4 && c.y < box.y1 + 4);
        const crossed = wood.reduce((s, v) => (v.n === n || !overlap(box, v) ? s : s + v.pts.filter((c) => c.x > box.x0 - c.r && c.x < box.x1 + c.r && c.y > box.y0 - c.r && c.y < box.y1 + c.r).length), 0);
        n.spots.push({ t, p, o, left, box, inArea, ok: inArea && !blocked, cost: crossed * 4 + n.spots.length + along * (1 - t) });
      }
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
    const mid = toScreen(n.mid.x, n.mid.y);
    n.off = best.o;
    // Where on the stem the label sits, for the tick from its stop (routes.js)
    n.labelT = best.t;
    n.el.style.setProperty("--off", `${n.off}px`);
    n.el.style.setProperty("--lx", `${Math.round(best.p.x - mid.x)}px`);
    n.el.style.setProperty("--ly", `${Math.round(best.p.y - mid.y)}px`);
    n.el.classList.toggle("left", best.left);
    n.el.classList.toggle("quiet", !shown.has(n));
  }
  // Once every label is in place, so its line is measured where it is
  markTaking();
}
