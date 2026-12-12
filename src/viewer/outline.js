// ---------- Outline: the Sitemap panel -------------------------------------------------------
// Pages in journey order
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
  if (cur) box.style.setProperty("--outline-route", model.info.get(page.id).routeColor);
  glide(box, cur);
  if (cur && isOpen("pagesPanel")) {
    // Bring the row into view inside the panel only, never the page
    const top = cur.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop, bottom = top + cur.offsetHeight;
    if (top < box.scrollTop + 8 || bottom > box.scrollTop + box.clientHeight - 8) box.scrollTo({ top: top - box.clientHeight / 3, behavior: reduceMotion ? "auto" : "smooth" });
  }
}
