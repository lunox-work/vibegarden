// ---------- Search ------------------------------------------------------------------------------
const search = $("search"), searchTrigger = $("searchTrigger");
// Search sits collapsed to its button, and over an open page its address is
// in the page's bar. On the sitemap the bar shows the app's home path, "/",
// in that place, the whole address its tooltip (where one is known), and the
// button opens search over it
function updateSearchMode(expanded = false) {
  const replaying = mode === "replay";
  const address = !replaying ? urlOf("/") : "";
  const collapsed = replaying || !!address;
  app.toggleAttribute("data-search-open", replaying && expanded);
  $("searchField").hidden = collapsed && !expanded;
  searchTrigger.hidden = !collapsed || expanded;
  searchTrigger.setAttribute("aria-expanded", String(collapsed && expanded));
  const shown = $("treeUrl");
  shown.hidden = !address || expanded;
  if (address) {
    $("treeUrlPath").textContent = "/";
    shown.title = address;
    // Live, as over an open page, while the app answers
    const mark = $("treeLive");
    mark.hidden = !LIVE?.frame || appDown;
    // Looking at a past date: its day in the Live mark's place, and a way back
    mark.textContent = timeView ? `Viewing ${timeView.label}` : "Live";
    mark.classList.toggle("past", !!timeView);
    $("treeBack").hidden = !timeView;
    if (timeView) mark.hidden = false;
  }
}

function openSearch() {
  updateSearchMode(true);
  search.focus();
  search.select();
}

searchTrigger.onclick = openSearch;
search.addEventListener("input", applySearch);
search.addEventListener("focus", renderResults);
search.addEventListener("blur", () => {
  $("results").hidden = true;
  search.setAttribute("aria-expanded", "false");
  search.removeAttribute("aria-activedescendant");
  updateSearchMode();
});
search.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (hits.length) {
      active = (active + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length;
      highlight();
    }
  } else if (e.key === "Enter") {
    e.preventDefault();
    pick(active);
  } else if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    if (mode === "replay") {
      search.blur();
      searchTrigger.focus();
    } else if (search.value) {
      search.value = "";
      applySearch();
    } else {
      search.blur();
    }
  }
});

// A page the query finds, by its name or its address
const hit = (node) => `${node.label} ${node.path}`.toLowerCase().includes(query);
function applySearch() {
  query = search.value.trim().toLowerCase();
  if (!model || model.empty) { renderResults(); return; }
  for (const n of model.branches) {
    n.match = !!query && !n.page.absent && hit(n.page);
    n.el.classList.toggle("match", n.match);
    n.el.classList.toggle("dim", !!query && !n.match);
  }
  renderResults();
  labelPass();
}

// Search results: pages, names that start with the query before names that
// merely contain it, the journey's own before someone else's. Someone
// else's page isn't on this tree, so it says whose it is, and picking it
// goes to them (docs/specs/2026-12-18-one-node-per-page-design.md)
let hits = [], active = 0, hitsFor = null;
const whoseIs = (p) => (p.absent ? graph.roles.find((r) => r.name !== role && pageIn(graph, r.name, p.path)) ?? null : null);
function renderResults() {
  const ul = $("results");
  ul.textContent = "";
  // The result picked with the arrows stays picked when the list is drawn
  // again for a new snapshot and still holds it
  const was = query === hitsFor ? hits[active]?.id : null;
  hitsFor = query;
  hits = query && model && !model.empty ? model.pages.filter((p) => (!p.absent || whoseIs(p)) && hit(p)).sort((a, b) => !!a.absent - !!b.absent || !a.label.toLowerCase().startsWith(query) - !b.label.toLowerCase().startsWith(query)).slice(0, 8) : [];
  active = Math.max(0, hits.findIndex((n) => n.id === was));
  const show = !!query && document.activeElement === search;
  ul.hidden = !show;
  search.setAttribute("aria-expanded", String(show));
  search.removeAttribute("aria-activedescendant");
  if (!query) return;
  if (!hits.length) { ul.append(el("li", "none", "Nothing matches “" + $("search").value.trim() + "”")); return; }
  hits.forEach((n, i) => {
    const li = el("li");
    li.id = `result-${i}`;
    li.setAttribute("role", "option");
    const shown = n.label, label = el("span"), at = shown.toLowerCase().indexOf(query);
    if (at >= 0) label.append(shown.slice(0, at), el("mark", null, shown.slice(at, at + query.length)), shown.slice(at + query.length));
    else label.textContent = shown;
    // Its dot says what its node on the tree says: filled once opened, a
    // ring while pending, in its line's colour when a person can click to it
    const dot = el("i", "dot " + n.status), line = model.info.get(n.id)?.routeColor, whose = whoseIs(n);
    if (line) dot.style.setProperty("--tube-route", line);
    if (whose) li.classList.add("theirs");
    const where = el("small", null, whose ? `${journeyUser(whose)}’s page` : n.path);
    if (!whose) where.prepend(pageMark());
    li.append(dot, label, where);
    li.addEventListener("pointerdown", (e) => { e.preventDefault(); pick(i); });
    ul.append(li);
  });
  highlight();
}
function highlight() {
  const items = $("results").querySelectorAll("[role=option]");
  items.forEach((li, i) => li.setAttribute("aria-selected", String(i === active)));
  const cur = items[active];
  if (cur) { $("search").setAttribute("aria-activedescendant", cur.id); const ul = $("results"); if (cur.offsetTop < ul.scrollTop || cur.offsetTop + cur.offsetHeight > ul.scrollTop + ul.clientHeight) ul.scrollTop = cur.offsetTop - 4; }
  else $("search").removeAttribute("aria-activedescendant");
}
function pick(i) {
  const n = hits[i];
  if (!n) return;
  const whose = whoseIs(n);
  if (whose) {
    // To the person whose page it is, and on to it on their tree
    search.blur();
    if (peopleShown()) enterTree(whose.name); else setRole(whose.name);
    const page = model.pages.find((p) => p.path === n.path && !p.absent);
    if (page) choose(page.id);
    endSearch();
    return;
  }
  choose(n.id, { during: () => { search.blur(); endSearch(); } });
}
// What was asked for is found: the tree isn't left dimmed behind the page, for
// a search nobody sees once the field has folded away
function endSearch() { search.value = ""; applySearch(); }
