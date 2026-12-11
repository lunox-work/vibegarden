// ---------- Points: the pages, as buttons over the canvas -------------------------------------
let pointsShown = false;
function buildPoints() {
  pointsLayer.textContent = "";
  behaviorOpen = null;
  pointsShown = false;
  pointsLayer.classList.remove("shown");
  if (!model || model.empty) return;
  for (const n of model.branches) {
    const b = document.createElement("button");
    b.className = "pt quiet " + n.page.status;
    b.dataset.id = n.page.id;
    b.setAttribute("aria-label", [n.page.label, n.page.path, n.page.status === "observed" ? null : `Pending, ${PAGE_SENTENCE[n.page.status].toLowerCase()}`, n.leaves.length ? countText(n.leaves, { sep: ", " }) : "no tests"].filter(Boolean).join(", "));
    b.style.opacity = "0";
    // No dot: the page is its stretch of wood (sections.js). The button
    // carries the label and keyboard focus, and stays out of the pointer's
    // way except where its label shows. The label spells out the page's
    // status; the wood shows it when the label is hidden
    const tag = document.createElement("span"); tag.className = "tag";
    tag.append(n.page.label);
    if (PAGE_TEXT[n.page.status]) tag.append(el("em", "st " + n.page.status, PAGE_TEXT[n.page.status]));
    const small = document.createElement("small"); small.textContent = n.page.path; tag.append(small);
    b.append(tag);
    b.addEventListener("click", (e) => { e.stopPropagation(); choose(n.page.id); });
    // Keyboard focus is drawn round the section on the canvas
    b.addEventListener("focus", () => { if (b.matches(":focus-visible")) focusSec = n; });
    b.addEventListener("blur", () => { if (focusSec === n) focusSec = null; });
    n.el = b;
    n.tagW = 0;
    pointsLayer.append(b);
  }
  positionPoints();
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
function positionPoints() {
  if (!model || model.empty) return;
  for (const n of model.branches) {
    // Anchored at the middle of the page's own stem; the label may slide
    // along the stem from there (labelPass)
    const p = toScreen(n.mid.x, n.mid.y);
    n.el.style.transform = `translate(${p.x}px,${p.y}px)`;
    // Labels lean away from the branch they hang off
    n.prefLeft = n.pos.x < (n.parent ? model.info.get(n.parent.id).pos.x : 0) - 1;
  }
  layoutLeaves();
  labelPass();
  // The peek follows its label as the camera moves
  if (peekWant) placePeek();
}
// Where along its own stem a label may sit, best first: the middle, then
// toward the tip, then toward the collar. Failing those, it stands a little
// further out from the stem
const LABEL_T = [0.5, 0.66, 0.34, 0.8];
const LABEL_PUSH = [0, 18, 36];
// Clear space kept round a shown label, so neighbours never touch
const LABEL_GAP = { x: 10, y: 6 };
// Labels go where they fit: the selected page and matches first, then the
// pages nearest the trunk, then the heaviest. Each tries both sides at a few
// points along its own stem, and takes the spot that covers no other label,
// badge or collar, and the fewest leaves and least of other pages' wood. A
// label left out gets one repair: the single shown label in its way moves
// to another spot if that lets both show. A selected page or a match always
// shows; the rest show on hover, parked where they overlap the shown labels
// least
function labelPass() {
  if (!model || model.empty) return;
  const sel = selectedPage();
  const collars = model.branches.flatMap((n) => (n.collar ? [toScreen(n.collar.p.x, n.collar.p.y)] : []));
  // Every page's own stem, for counting the wood a label would cross
  const wood = model.branches.map((n) => {
    const pts = n.segment.samples.filter((_, i) => i % 2 === 0).map((s) => ({ ...toScreen(s.x, s.y), r: s.r * cam.k }));
    return { n, pts, x0: Math.min(...pts.map((c) => c.x - c.r)), x1: Math.max(...pts.map((c) => c.x + c.r)), y0: Math.min(...pts.map((c) => c.y - c.r)), y1: Math.max(...pts.map((c) => c.y + c.r)) };
  });
  // A cluster's count badges are obstacles too: a label never covers them
  const badges = model.items.filter((u) => u.cluster).map((u) => { const c = toScreen(u.cx, u.cy); return { x0: c.x - 15, x1: c.x + 22 + (u.badgeW ?? 60), y0: c.y - 16, y1: c.y + 15 }; });
  // A lone leaf is a button: a shown label over it would take its clicks
  const leaves = model.items.filter((u) => !u.cluster).map((u) => { const c = toScreen(u.cx, u.cy); return { x0: c.x - 12, x1: c.x + 12, y0: c.y - 12, y1: c.y + 12 }; });
  const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const near = (a, b) => overlap({ x0: a.x0 - LABEL_GAP.x, x1: a.x1 + LABEL_GAP.x, y0: a.y0 - LABEL_GAP.y, y1: a.y1 + LABEL_GAP.y }, b);
  const order = [...model.branches].sort((a, b) => (b.page === sel) - (a.page === sel) || (query ? (b.match ? 1 : 0) - (a.match ? 1 : 0) : 0) || a.depth - b.depth || b.weight - a.weight);
  // Every label's candidate spots, cheapest first; `ok` ignores other labels
  for (const n of order) {
    // The tag's own width at rest; measured once it has a layout
    if (!n.tagW) n.tagW = n.el.firstChild.offsetWidth;
    const w = n.tagW || 14 + n.page.label.length * 7, h = 21;
    n.spots = [];
    for (const push of LABEL_PUSH) for (const t of LABEL_T) {
      const q = bez(n.segment, t), p = toScreen(q.x, q.y), o = Math.round(radAt(n.segment, t) * cam.k) + push;
      for (const left of [n.prefLeft, !n.prefLeft]) {
        // The tag starts 8 px past the stem's girth (see .pt .tag)
        const box = left ? { x0: p.x - o - 8 - w, x1: p.x - o - 8 } : { x0: p.x + o + 8, x1: p.x + o + 8 + w };
        box.y0 = p.y - h / 2; box.y1 = p.y + h / 2;
        const inArea = box.x0 > free.x0 && box.x1 < free.x1 && box.y0 > free.y0 && p.y < free.y1;
        const blocked = badges.some((b) => near(box, b)) || collars.some((c) => c.x > box.x0 - 6 && c.x < box.x1 + 6 && c.y > box.y0 - 4 && c.y < box.y1 + 4);
        const crossed = wood.reduce((s, v) => (v.n === n || !overlap(box, v) ? s : s + v.pts.filter((c) => c.x > box.x0 - c.r && c.x < box.x1 + c.r && c.y > box.y0 - c.r && c.y < box.y1 + c.r).length), 0);
        const onLeaf = leaves.filter((b) => overlap(box, b) > 0).length;
        n.spots.push({ p, o, left, box, inArea, ok: inArea && !blocked, cost: (crossed + onLeaf * 3) * 4 + n.spots.length });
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
    n.el.style.setProperty("--off", `${n.off}px`);
    n.el.style.setProperty("--lx", `${Math.round(best.p.x - mid.x)}px`);
    n.el.style.setProperty("--ly", `${Math.round(best.p.y - mid.y)}px`);
    n.el.classList.toggle("left", best.left);
    n.el.classList.toggle("quiet", !shown.has(n));
  }
}
