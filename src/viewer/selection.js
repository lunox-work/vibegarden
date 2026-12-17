// ---------- Selection -------------------------------------------------------------------------
// Choosing a page opens it: its picture in the main view, Details beside it
// page: one in no tree today, opened from Changes (removedPage, ready.js)
function choose(id, { during = null, change = null, page = null } = {}) {
  // Nothing to show of it yet (ready.js)
  if (!change && arriving(model?.info?.get(id))) return;
  // The tree owns its enter animation. Moving between open pages uses the
  // frame and Details view transitions.
  const transition = mode === "tree" ? (run) => run() : morph;
  transition(() => { during?.(); go(id, change, page); });
}
function go(id, change = null, page = null) {
  // A page off the open stone: back on the whole tree to open it
  if (bedOpen && model && (page || !inOpenBed(model.info.get(id)))) dropBed({ cam: true });
  if (!model || model.empty || !(page || model.byId.has(id))) return;
  replay = buildReplay(id, page);
  if (change) replay.change = change;
  select(page ? null : id);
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
  // Which page each change opens is the journey's
  if (compared) renderChanges({ fly: false });
  userMovedCamera = false;
  if (!keep) { camAnim = null; Object.assign(cam, treeView()); }
  positionPoints();
}

// ---------- Where you are --------------------------------------------------------------------
// The trail switches journeys on the tree and returns from an open page
// or group of pages to its sitemap.
const HOUSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.2 9.2 10 3.4l6.8 5.8M5.2 7.6v8.6h3.6v-4.6h2.4v4.6h3.6V7.6"/></svg>';
const CHEVRON = '<svg class="sep" viewBox="0 0 12 12" aria-hidden="true"><path d="m4.6 2.6 3.4 3.4-3.4 3.4"/></svg>';
// Back to the open page's view of the tree
function toTree() { noteAddress(true); setMode("tree"); }
const crumbButton = (cls, html, onclick, title) => {
  const b = el("button", cls);
  b.type = "button"; b.innerHTML = html; b.onclick = onclick;
  if (title) b.title = title;
  return b;
};

// Switching from an open page keeps its route when the destination has it.
function switchTrailJourney(name, pick) {
  const turn = () => {
    if (!name || name === role || !graph.roles.some((r) => r.name === name)) return;
    const focused = document.activeElement === pick;
    const path = mode === "replay" ? replay?.target.path : null;
    const page = path && graph.nodes.find((n) => n.type === "page" && n.role === name && n.path === path);
    enterTree(name);
    if (page && !page.coming) go(page.id);
    if (focused) focusTrailPicker(pick.getAttribute("aria-label"));
  };
  if (bedOpen) closeBed({ then: turn });
  else turn();
}

function trailPicker(label, options, value, title, destination) {
  const pick = el("select", "crumb-state");
  pick.setAttribute("aria-label", label);
  pick.title = title;
  for (const [id, text] of options) {
    const option = el("option", null, text);
    option.value = id;
    pick.append(option);
  }
  pick.value = value;
  pick.onchange = () => switchTrailJourney(destination(pick.value), pick);
  return pick;
}

function trailPickers(person, roles) {
  const group = el("span", "crumb-pickers");
  const current = roles.find((r) => r.name === role);
  const why = current?.reason ? `${current.reason}.` : "";
  if (garden.people.length > 1) {
    const people = garden.people.map((p) => [p.roles[0], p.user]);
    group.append(trailPicker("Person", people, person.roles[0], why || "Switch person", (name) => {
      const destination = gardenPerson(name);
      return destination && personRole(destination);
    }));
  } else group.append(el("span", "crumb-person", person.user));

  if (person.roles.length > 1) {
    const states = roles.filter((r) => person.roles.includes(r.name)).map((r) => [
      r.name, `${journeyState(r)}${r.status === "blocked" ? " (couldn’t get in)" : ""}`,
    ]);
    group.append(trailPicker("State", states, role, why || "Switch state", (name) => name));
  }
  return group;
}

const trailDock = matchMedia("(max-width: 680px)");
function focusTrailPicker(label) {
  const box = mode === "replay" && !trailDock.matches ? $("whereTrail") : $("trail");
  (box.querySelector(`select[aria-label="${label}"]`) ?? box.querySelector("select"))?.focus();
}

let trailKey = "";
function renderTrail() {
  const open = mode === "replay", near = !open && bedOpenOn(model) ? bedOpen : null;
  const person = gardenPerson(role);
  const docked = open && trailDock.matches;
  const showTrail = !!near || (!!person && (!open || docked));
  const trail = $("trail"), where = $("whereTrail");
  const roles = journeyOrder(graph.roles);
  const key = JSON.stringify([!!person, open, docked, role, roles.map((r) => [r.name, journeyUser(r), journeyState(r), r.status, r.reason]), near?.key, near?.name]);
  trail.classList.toggle("on", showTrail);
  trail.inert = !showTrail;
  if (key !== trailKey) {
    trailKey = key;
    const active = document.activeElement;
    const focusedPicker = active?.matches("select.crumb-state") ? active.getAttribute("aria-label") : null;
    const back = crumbButton("home", HOUSE, toTree, "Back to the sitemap");
    back.id = "home";
    back.setAttribute("aria-label", "Back to the sitemap");
    where.replaceChildren(back);
    trail.replaceChildren();
    if (person) {
      const box = open && !docked ? where : trail;
      box.append(trailPickers(person, roles));
      if (box === where) where.insertAdjacentHTML("beforeend", CHEVRON);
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
    if (focusedPicker) focusTrailPicker(focusedPicker);
  }
  app.toggleAttribute("data-dock", open || showTrail || !$("changesToggle").hidden);
  placeLead();
}
trailDock.addEventListener("change", renderTrail);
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
