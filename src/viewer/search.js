// ---------- Search ------------------------------------------------------------------------------
const search = $("search"), searchTrigger = $("searchTrigger");
function updateSearchMode(expanded = false) {
  const replaying = mode === "replay";
  app.toggleAttribute("data-search-open", replaying && expanded);
  $("searchField").hidden = replaying && !expanded;
  searchTrigger.hidden = !replaying || expanded;
  searchTrigger.setAttribute("aria-expanded", String(replaying && expanded));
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

function applySearch() {
  query = search.value.trim().toLowerCase();
  if (!model || model.empty) { renderResults(); return; }
  for (const n of model.branches) {
    n.match = !!query && (hit(n.page) || n.leaves.some(hit));
    n.el.classList.toggle("match", n.match);
    n.el.classList.toggle("dim", !!query && !n.match);
  }
  syncOutline();
  renderResults();
  layoutLeaves();
  labelPass();
}

// Search results: pages before tests, names that start with the query
// before names that merely contain it
let hits = [], active = 0;
function renderResults() {
  const ul = $("results");
  ul.textContent = "";
  const rank = (n) => ["page", "test", "behavior"].indexOf(n.type);
  hits = query && model && !model.empty ? model.all.filter(hit).sort((a, b) => rank(a) - rank(b) || !a.label.toLowerCase().startsWith(query) - !b.label.toLowerCase().startsWith(query)).slice(0, 8) : [];
  active = 0;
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
    const shown = testName(n), label = el("span"), at = shown.toLowerCase().indexOf(query);
    if (at >= 0) label.append(shown.slice(0, at), el("mark", null, shown.slice(at, at + query.length)), shown.slice(at + query.length));
    else label.textContent = shown;
    li.append(el("i", n.type === "test" ? "g " + n.status : n.type === "behavior" ? "g ring " + BEHAVIOR_RESULT[n.status] : "dot " + n.status), label,
      el("small", null, n.type === "test" ? pageOfNode(n).label : n.type === "behavior" ? `Behaviour · ${pageOfNode(n).label}` : n.path));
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
  choose(n.id, { during: () => search.blur() });
}
