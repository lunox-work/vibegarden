// ---------- Selection -------------------------------------------------------------------------
// Choosing a page opens it: its picture in the main view, Details beside it
function choose(id, { during = null, change = null } = {}) {
  // The tree owns its enter animation. Moving between open pages uses the
  // frame and Details view transitions.
  const transition = mode === "tree" ? (run) => run() : morph;
  transition(() => { during?.(); go(id, change); });
}
function go(id, change = null) {
  // A page off the open stone: back on the whole tree to open it
  if (bedOpen && model && !inOpenBed(model.info.get(id))) dropBed({ cam: true });
  if (!model || model.empty || !model.byId.has(id)) return;
  replay = buildReplay(id);
  if (change) replay.change = change;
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
// into the new journey's (changeShape, reshape.js).
function setRole(name, { keep = false, from = null } = {}) {
  // Another journey is seen on the whole tree, never with a stone open
  dropBed();
  const was = name !== role ? model : null;
  role = name;
  model = buildModel(role);
  // Grown afresh, the ring is laid out afresh, as big as the tree needs now
  if (!keep && garden) garden.R = 0;
  layoutGarden();
  reshapeFx = null;
  buildSections();
  selected = null; selFx = null; replay = null;
  if (mode === "tree" && isOpen("detailPanel")) { setPanel("detailPanel", false); measureFree(); }
  hotSec = null; focusSec = null; secFlash = null; muteA = 0; lit.clear(); muteStyle.textContent = "";
  stage.classList.remove("on-section"); delete stage.dataset.section;
  renderTrail();
  if (!keep) growStart = performance.now();
  buildPoints();
  if (keep && garden) changeShape(from ?? was);
  setMode("tree");
  noteAddress();
  applySearch();
  renderDetail();
  userMovedCamera = false;
  if (!keep) { camAnim = null; Object.assign(cam, treeView()); }
  positionPoints();
}

// ---------- Where you are --------------------------------------------------------------------
// The trail switches journeys on the tree and returns from an open page
// or group of pages to its sitemap.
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
// Back to the open page's view of the tree
function toTree() { noteAddress(true); setMode("tree"); }
const crumbButton = (cls, html, onclick, title) => {
  const b = el("button", cls);
  b.type = "button"; b.innerHTML = html; b.onclick = onclick;
  if (title) b.title = title;
  return b;
};
let trailKey = "";
function renderTrail() {
  const open = mode === "replay", near = !open && bedOpenOn(model) ? bedOpen : null;
  const inTree = !open && (!!garden || !!near);
  const roles = journeyOrder(graph.roles);
  const key = JSON.stringify([!!garden, open, role, roles.map((r) => [r.name, journeyName(r.name), journeyWhy(r.name)]), near?.key, near?.name]);
  if (key !== trailKey) {
    trailKey = key;
    const where = $("whereTrail"), trail = $("trail");
    const back = crumbButton(garden ? "crumb" : "home", garden ? "" : HOUSE, toTree, "Back to the sitemap");
    back.id = "home";
    if (garden) journeyWords(back, journeyName(role));
    else back.setAttribute("aria-label", "Back to the sitemap");
    where.replaceChildren(back);
    if (garden) where.insertAdjacentHTML("beforeend", CHEVRON);

    const wasPicking = trail.contains(document.activeElement);
    trail.replaceChildren();
    if (garden) {
      const pick = el("select", "crumb-state");
      pick.setAttribute("aria-label", "Journey");
      pick.title = journeyWhy(role) || "Switch journey";
      for (const r of roles) {
        const option = el("option", null, journeyName(r.name));
        option.value = r.name;
        pick.append(option);
      }
      pick.value = role;
      pick.onchange = () => {
        const name = pick.value;
        const turn = () => { if (graph.roles.some((r) => r.name === name)) enterTree(name); };
        if (bedOpen) closeBed({ then: turn });
        else turn();
      };
      const here = el("span", "crumb here");
      here.append(pick);
      trail.append(here);
      if (wasPicking && !open) pick.focus();
    }
    if (near) {
      const back = crumbButton("crumb up", HOUSE, () => closeBed(), "Back to the sitemap");
      back.setAttribute("aria-label", "Back to the sitemap");
      trail.prepend(back);
      trail.insertAdjacentHTML("beforeend", CHEVRON);
      const here = el("span", "crumb here", near.name);
      here.setAttribute("aria-current", "page");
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
