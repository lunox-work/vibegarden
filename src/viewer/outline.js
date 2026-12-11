// ---------- Outline: the Pages panel ---------------------------------------------------------
// Pages in journey order. Each page's tests and behaviours are in Details.
const FILTERS = ["works", "failing", "gaps"];
const filterFor = (test) => test.status === "passed" ? "works" : test.status === "failed" ? "failing" : "gaps";
let filter = new Set(FILTERS);
function renderOutline() {
  const ol = $("outline");
  ol.textContent = "";
  if (!model || model.empty) return;
  (function walk(n, depth) {
    const li = el("li"), b = el("button");
    b.type = "button";
    b.dataset.id = n.page.id;
    b.title = n.page.path;
    b.style.paddingLeft = 8 + depth * 12 + "px";
    b.style.setProperty("--tube-route", n.routeColor);
    b.append(el("i", "dot " + n.page.status), el("span", null, n.page.label));
    b.onclick = () => choose(n.page.id);
    li.append(b); ol.append(li);
    for (const k of n.kids) walk(k, depth + 1);
  })(model.root, 0);
  syncOutline();
}
const hit = (node) => `${node.label} ${node.type === "test" ? testName(node) : ""} ${node.path} ${node.kind ?? ""} ${node.customLabel ?? ""}`.toLowerCase().includes(query);
// With every result on, keep even pages that have no tests.
const keepOf = (enabled) => enabled.size === FILTERS.length ? null : (test) => enabled.has(filterFor(test));
function syncOutline() {
  if (!model || model.empty) return;
  const outline = $("outline"), page = selectedPage();
  const filtered = filter.size < FILTERS.length;
  let cur = null;
  for (const li of outline.children) {
    const b = li.firstChild, n = model.info.get(b.dataset.id);
    li.hidden = (!!query && !(hit(n.page) || n.leaves.some(hit))) || (filtered && !n.leaves.length && !n.kids.length);
    if (n.page === page) {
      b.setAttribute("aria-current", "page");
      if (!li.hidden) cur = b;
    } else b.removeAttribute("aria-current");
  }
  const box = outline.parentElement;
  if (cur) box.style.setProperty("--outline-route", model.info.get(page.id).routeColor);
  glide(box, cur);
  if (cur && isOpen("pagesPanel")) {
    // Bring the row into view inside the panel only, never the page
    const top = cur.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop, bottom = top + cur.offsetHeight;
    if (top < box.scrollTop + 8 || bottom > box.scrollTop + box.clientHeight - 8) box.scrollTo({ top: top - box.clientHeight / 3, behavior: reduceMotion ? "auto" : "smooth" });
  }
}
function markFilter(next) {
  filter = next;
  for (const b of document.querySelectorAll("[data-filter]")) b.setAttribute("aria-pressed", String(next.has(b.dataset.filter)));
}
// The filter rebuilds the tree with only the tests it wants (see buildModel)
// and moves the old tree into the new one (reshape.js). What was open stays
// open when it is still there. A change mid-move starts from the frame on screen.
function toggleFilter(result) {
  const from = reshapeFx?.last ?? model, keepFrom = reshapeFx?.last ? reshapeFx.keep : keepOf(filter), camFrom = { ...cam };
  const next = new Set(filter);
  if (next.has(result)) next.delete(result);
  else next.add(result);
  markFilter(next);
  const was = selected, replaying = mode === "replay", wasFocused = focused, back = backToSection;
  // No view-transition morph: the outline is current at once
  setRole(role);
  if (was && model.byId?.has(was)) { if (replaying) { go(was); backToSection = back; } else if (wasFocused) focusSection(wasFocused, { fly: false }); else select(was); }
  startReshape(from, keepFrom, keepOf(next), camFrom);
}
