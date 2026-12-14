// ---------- Selection -------------------------------------------------------------------------
// Choosing a page opens it: its picture in the main view, Details beside it
function choose(id, { during = null } = {}) {
  // The tree owns its enter animation. Moving between open pages uses the
  // frame and Details view transitions.
  const transition = mode === "tree" ? (run) => run() : morph;
  transition(() => { during?.(); go(id); });
}
function go(id) {
  // A page off the sapling up close: back on the whole tree to open it
  if (model?.sapling && !model.byId.has(id) && model.main.byId.has(id)) { dropSapling(); buildSections(); buildPoints(); renderTrail(); }
  if (!model || model.empty || !model.byId.has(id)) return;
  // An open page belongs to a person's view: back from it is that view,
  // not everyone round the tree
  setGardenView(false);
  replay = buildReplay(id);
  select(id);
  setMode("replay");
  noteAddress(true);
  renderReplay();
  renderDetail();
}
function select(id) {
  const prevPage = selectedPage();
  selected = id;
  treeNeedsPaint = true;
  const page = selectedPage();
  if (page !== prevPage && page) {
    const oldChain = prevPage ? chainOf(prevPage) : [], chain = chainOf(page);
    const shared = chain.filter((n) => oldChain.includes(n)).pop();
    const fromArc = shared ? shared.arc1 : chainStart(chain), tip = chain[chain.length - 1];
    selFx = { t0: performance.now(), from: fromArc, dur: clamp((tip.arc1 - fromArc) * 2.4, 280, 720), old: oldChain.filter((n) => !chain.includes(n)) };
  } else if (!page) selFx = null;
  for (const n of model.branches) {
    const on = n.page === page;
    n.el.classList.toggle("selected", on);
    // A page just chosen brightens for a moment
    if (on && page !== prevPage && !reduceMotion) secFlash = { n, t0: performance.now() };
  }
  labelPass();
}

// A journey is named by who is using the app (Visitor, Member, …) and the
// state they are in (Signed out, Signed in, Owner, …). A role's label is the
// joined name, so it never stands in for the state. In a garden a journey is
// chosen by its tree; the trail says which one is open
const journeyUser = (r) => r.user ?? roleUser({ name: r.name, kind: r.kind }), journeyState = (r) => r.state ?? roleState({ name: r.name, kind: r.kind });

// Switching journeys rebuilds the model and starts over on the full tree.
// keep: another view of an app already grown (enterTree). It doesn't grow
// again and the camera stays where it is: the tree on screen (from) moves
// into the new journey's (changeShape, reshape.js). Round the tree, where
// the shape is the same, the last view fades over the new one (startPov)
function setRole(name, { keep = false, from = null } = {}) {
  // Another journey is seen on the whole tree, never up close to a sapling
  dropSapling();
  const was = name !== role ? model : null;
  role = name;
  model = buildModel(role);
  // Grown afresh, the ring is laid out afresh, as big as the tree needs now
  if (!keep && garden) garden.R = 0;
  layoutGarden();
  reshapeFx = null;
  povFx = null;
  buildSections();
  selected = null; selFx = null; replay = null;
  if (mode === "tree" && isOpen("detailPanel")) { setPanel("detailPanel", false); measureFree(); }
  hotSec = null; focusSec = null; secFlash = null; muteA = 0; lit.clear(); muteStyle.textContent = "";
  stage.classList.remove("on-section"); delete stage.dataset.section;
  renderTrail();
  if (!keep) growStart = performance.now();
  else if (garden && gardenView) startPov(was);
  buildPoints();
  if (keep && garden && !gardenView) changeShape(from ?? was);
  setMode("tree");
  noteAddress();
  applySearch();
  renderDetail();
  userMovedCamera = false;
  if (!keep) { camAnim = null; Object.assign(cam, treeView()); }
  positionPoints();
}

// ---------- Where you are --------------------------------------------------------------------
// One trail of places: everyone round the tree, one person's view of it,
// an open page.
// Every place but the last is a button back to it, so the way out is always
// on screen, never only behind Esc or the Sitemap drawer. Inside a tree it
// sits beside Sitemap (in the dock on a phone); over an open page it is the
// page's heading. Round the tree there is nowhere further out, and
// with one journey there is no garden, so on its tree there is no trail and
// beside an open page the house goes back to the tree
const HOUSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.2 9.2 10 3.4l6.8 5.8M5.2 7.6v8.6h3.6v-4.6h2.4v4.6h3.6V7.6"/></svg>';
const CHEVRON = '<svg class="sep" viewBox="0 0 12 12" aria-hidden="true"><path d="m4.6 2.6 3.4 3.4-3.4 3.4"/></svg>';
// A journey the browser couldn't get into says so, as its sign does
function journeyName(name) {
  const r = graph.roles.find((x) => x.name === name);
  return r ? `${journeyUser(r)} · ${journeyState(r)}${r.status === "blocked" ? " (couldn’t get in)" : ""}` : "";
}
// Why it couldn't, on hover
const journeyWhy = (name) => { const r = graph.roles.find((x) => x.name === name); return r?.reason ? `${r.reason}.` : ""; };
// The journey's name in a crumb, its dot spaced evenly: this typeface sets
// "·" tight against the word after it
function journeyWords(box, name) {
  const [who, state] = name.split(" · ");
  box.replaceChildren(who ?? "");
  if (state) box.append(el("span", "mid", " · "), state);
  return box;
}
// Out to everyone round the tree, from a person's view or an open page
function toGarden() { noteAddress(true); if (mode === "replay") setMode("tree"); leaveTree(); }
// Back to the open page's view of the tree
function toTree() { noteAddress(true); setMode("tree"); }
const crumbButton = (cls, html, onclick, title) => {
  const b = el("button", cls);
  b.type = "button"; b.innerHTML = html; b.onclick = onclick;
  if (title) b.title = title;
  return b;
};
let trailKey = "";
// The open journey's user's states, in order
function trailStates() {
  const cur = graph.roles.find((r) => r.name === role);
  return cur ? journeyOrder(graph.roles.filter((r) => journeyUser(r) === journeyUser(cur))) : [];
}
function renderTrail() {
  const open = mode === "replay", near = !open && !!model?.sapling ? model.root.page : null, inTree = ((!!garden && !gardenView) || !!near) && !open;
  const name = journeyName(role), why = journeyWhy(role), states = trailStates(), key = `${!!garden}|${open}|${inTree}|${name}|${why}|${states.map((r) => r.name)}|${near?.id ?? ""}|${near?.label ?? ""}`;
  if (key !== trailKey) {
    trailKey = key;
    // Over an open page: the house, then the journey, then the page's name
    // (#replayTitle). With no garden the house is the way back to the tree
    const where = $("whereTrail");
    if (garden) {
      const house = crumbButton("home", HOUSE, toGarden, "See everyone round the tree");
      house.setAttribute("aria-label", "Everyone");
      const back = crumbButton("crumb", "", toTree, "Back to the sitemap");
      back.id = "home"; journeyWords(back, name);
      where.replaceChildren(house, back);
      where.insertAdjacentHTML("beforeend", CHEVRON);
    } else {
      const house = crumbButton("home", HOUSE, toTree, "Back to the sitemap");
      house.id = "home"; house.setAttribute("aria-label", "Back to the sitemap");
      where.replaceChildren(house);
    }
    // In a person's view: everyone, then the journey, which is where you are.
    // It keeps its words while it fades out, so it never empties first
    // Up close to a sapling: then the journey, a way back to the tree, or
    // with one journey the house; then the sapling's first page
    if (inTree && near) {
      const trail = $("trail"), parts = [];
      if (garden) {
        parts.push(crumbButton("crumb up", `${HOUSE}<span>Everyone</span>`, toGarden, "See everyone round the tree"));
        const back = journeyWords(crumbButton("crumb up", "", () => closeSapling(), "Back to the sitemap"), name);
        parts.push(back);
      } else {
        const house = crumbButton("crumb up", HOUSE, () => closeSapling(), "Back to the sitemap");
        house.setAttribute("aria-label", "Back to the sitemap");
        parts.push(house);
      }
      const here = el("span", "crumb here", near.label);
      here.setAttribute("aria-current", "page");
      trail.replaceChildren();
      for (const p of parts) { trail.append(p); trail.insertAdjacentHTML("beforeend", CHEVRON); }
      trail.append(here);
    } else if (inTree) {
      const trail = $("trail"), out = crumbButton("crumb up", `${HOUSE}<span>Everyone</span>`, toGarden, "See everyone round the tree");
      const here = journeyWords(el("span", "crumb here"), name);
      if (why) here.title = why;
      // One person, several states (Member: Signed in, Owner): the state is
      // a choice, into that state's view
      if (states.length > 1) {
        const cur = graph.roles.find((r) => r.name === role), pick = el("select", "crumb-state");
        pick.setAttribute("aria-label", "State");
        for (const r of states) { const o = el("option", null, `${journeyState(r)}${r.status === "blocked" ? " (couldn’t get in)" : ""}`); o.value = r.name; pick.append(o); }
        pick.value = role;
        pick.onchange = () => enterTree(pick.value);
        here.replaceChildren(journeyUser(cur), el("span", "mid", " · "), pick);
      }
      here.setAttribute("aria-current", "page");
      trail.replaceChildren(out);
      trail.insertAdjacentHTML("beforeend", CHEVRON);
      trail.append(here);
    }
  }
  const trail = $("trail");
  trail.classList.toggle("on", inTree);
  trail.inert = !inTree;
  // On a phone the dock holds Details beside an open page, and the trail
  // and Changes in a tree; with none of them it isn't there (viewer.css)
  app.toggleAttribute("data-dock", open || inTree || !$("changesToggle").hidden);
  placeLead();
}
// The search field keeps clear of the trail beside Sitemap (viewer.css,
// --lead), moving over as it comes and goes
function placeLead() {
  const trail = $("trail"), on = trail.classList.contains("on"), changes = $("changesToggle");
  const edge = on ? trail : !changes.hidden ? changes : null;
  const lead = edge ? Math.ceil(edge.getBoundingClientRect().right - app.getBoundingClientRect().left) + 14 : 0;
  const was = app.style.getPropertyValue("--lead");
  if (was === `${lead}px`) return;
  app.style.setProperty("--lead", `${lead}px`);
  if (was && mode === "tree") {
    app.classList.add("lead-moving");
    clearTimeout(placeLead.t);
    placeLead.t = setTimeout(() => app.classList.remove("lead-moving"), 380);
  }
}
new ResizeObserver(placeLead).observe($("trail"));
