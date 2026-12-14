// ---------- Outline: the Sitemap panel -------------------------------------------------------
// Pages in journey order. A row is kept from one tree to the next, so only
// a new page's row unfolds (viewer.css) and the list never blinks. Its dot
// is in its line's colour, or muted ink for a page without a vein
function renderOutline() {
  const ol = $("outline");
  if (!model || model.empty) { ol.textContent = ""; return; }
  const had = new Map([...ol.children].map((li) => [li.firstChild?.dataset.id, li]));
  const rows = [];
  (function walk(n, depth) {
    // A page out of this person's reach (model.js) has no row; what hangs
    // from it and is theirs keeps its place under its parent
    if (n.page.absent) { for (const k of n.kids) walk(k, depth); return; }
    let li = had.get(n.page.id);
    had.delete(n.page.id);
    if (!li) {
      li = el("li");
      const b = el("button");
      b.type = "button";
      b.dataset.id = n.page.id;
      b.onclick = () => choose(n.page.id);
      li.append(b);
    }
    const b = li.firstChild, words = `${n.page.status}\u0000${n.page.label}`;
    b.title = n.page.path;
    b.style.paddingLeft = 8 + depth * 12 + "px";
    if (n.routeColor) b.style.setProperty("--tube-route", n.routeColor);
    else b.style.removeProperty("--tube-route");
    if (b.dataset.words !== words) { b.dataset.words = words; b.replaceChildren(el("i", "dot " + n.page.status), el("span", null, n.page.label)); }
    rows.push(li);
    for (const k of n.kids) walk(k, depth + 1);
  })(model.root, 0);
  for (const li of had.values()) li.remove();
  // Moved only where the order changed: a row put back in would unfold again
  rows.forEach((li, i) => { if (ol.children[i] !== li) ol.insertBefore(li, ol.children[i] ?? null); });
  syncOutline();
}
const hit = (node) => `${node.label} ${node.path}`.toLowerCase().includes(query);
function syncOutline() {
  if (!model || model.empty) return;
  const outline = $("outline"), page = selectedPage();
  let cur = null;
  for (const li of outline.children) {
    const b = li.firstChild, n = model.info.get(b.dataset.id);
    li.hidden = !!query && !hit(n.page);
    if (n.page === page) {
      b.setAttribute("aria-current", "page");
      if (!li.hidden) cur = b;
    } else b.removeAttribute("aria-current");
  }
  const box = outline.parentElement;
  const line = cur && model.info.get(page.id).routeColor;
  if (line) box.style.setProperty("--outline-route", line);
  else if (cur) box.style.removeProperty("--outline-route");
  glide(box, cur);
  if (cur && isOpen("pagesPanel")) {
    // Bring the row into view inside the panel only, never the page
    const top = cur.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop, bottom = top + cur.offsetHeight;
    if (top < box.scrollTop + 8 || bottom > box.scrollTop + box.clientHeight - 8) box.scrollTo({ top: top - box.clientHeight / 3, behavior: reduceMotion ? "auto" : "smooth" });
  }
}
