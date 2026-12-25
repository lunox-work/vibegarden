// ---------- Selection -------------------------------------------------------------------------
// Choosing a page opens it: its picture in the main view, its changes beside it.
// page: one in no tree today, opened from Changes (removedPage, ready.js)
function choose(id, { during = null, change = null, page = null } = {}) {
  // The tree owns its enter animation. From one open page to another, the
  // first stays until the next has something to show (showFrame, page.js)
  during?.();
  go(id, change, page);
}
function go(id, change = null, page = null) {
  // A page off the open stone: back on the whole tree to open it
  if (bedOpen && model && (page || !inOpenBed(model.info.get(id)))) dropBed({ cam: true });
  if (!model || model.empty || !(page || model.byId.has(id))) return;
  // From the tree there is no page on screen: the last one is still in its
  // frame. In the step it is left in (another journey's view of it), it is
  if (mode === "tree" && performance.now() - leftPageAt > 50) $("view").replaceChildren();
  replay = buildReplay(id, page);
  if (change) replay.change = change;
  select(page ? null : id);
  setMode("replay");
  placeHistory();
  noteAddress(true);
  renderReplay();
  renderHistory();
  renderChanges({ fly: false });
  // The card clicked stays in view, as the list makes room for the line over it
  if (inChange()) { changesFoot?.leave(); changeRow(change.id)?.scrollIntoView({ block: "nearest" }); }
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
    selFx = { t0: performance.now(), from: fromArc, dur: clamp((tip.arc1 - fromArc) * 1.6, 200, 480), old: oldChain.filter((n) => !chain.includes(n)) };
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
// again and the camera stays where it is: the tree keeps its shape, every
// page in its place, and only its marks change to the new journey's
// (docs/specs/2026-12-18-one-node-per-page-design.md).
function setRole(name, { keep = false } = {}) {
  // Another journey is seen on the whole tree, never with a stone open
  dropBed();
  role = name;
  model = buildModel(role);
  // Grown afresh, the ring is laid out afresh, as big as the tree needs now
  if (!keep && garden) garden.R = 0;
  layoutGarden();
  reshapeFx = null;
  buildSections();
  selected = null; selFx = null; replay = null;
  hotSec = null; focusSec = null; secFlash = null; muteA = 0; lit.clear(); muteStyle.textContent = "";
  stage.classList.remove("on-section"); delete stage.dataset.section;
  renderTrail();
  if (!keep) growStart = freshStart();
  buildPoints();
  setMode("tree");
  noteAddress();
  applySearch();
  // Which page each change opens is the journey's
  if (compared) renderChanges({ fly: false });
  userMovedCamera = false;
  if (!keep) { camAnim = null; Object.assign(cam, treeView()); }
  positionPoints();
  // The footer counts this journey's pages behind a sign-in
  renderHeadline();
}

// ---------- Where you are --------------------------------------------------------------------
// The trail names the open group of pages and, on a phone, switches journeys.
const CHEVRON = '<svg class="sep" viewBox="0 0 12 12" aria-hidden="true"><path d="m4.6 2.6 3.4 3.4-3.4 3.4"/></svg>';
// Back to the open page's view of the tree
function toTree() { noteAddress(true); setMode("tree"); }
// The one way back, the arrow at the far left: from an open page to the tree
// as it was left, an open stone among it, and from an open stone to its tree
function goBack() { if (mode === "replay") toTree(); else if (bedOpen) closeBed(); }

// Switching from an open page keeps its route when the destination has it.
function switchTrailJourney(name, pick) {
  const turn = () => {
    if (!name || name === role || !graph.roles.some((r) => r.name === name)) return;
    const focused = document.activeElement === pick;
    const path = mode === "replay" ? replay?.target.path : null;
    const page = path && pageIn(graph, name, path);
    enterTree(name);
    if (page) go(page.id);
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
  const box = $("trail");
  (box.querySelector(`select[aria-label="${label}"]`) ?? box.querySelector("select"))?.focus();
}

let trailKey = "";
function renderTrail() {
  const open = mode === "replay", near = !open && bedOpenOn(model) ? bedOpen : null;
  const person = gardenPerson(role);
  const docked = open && trailDock.matches;
  // Past a phone the users are in the app's menu, in the bar (shell.js)
  const pickers = !!person && trailDock.matches;
  const showTrail = !!near || pickers;
  const trail = $("trail"), back = $("backArrow");
  const roles = journeyOrder(graph.roles);
  const key = JSON.stringify([!!person, pickers, open, docked, role, roles.map((r) => [r.name, journeyUser(r), journeyState(r), r.status, r.reason]), near?.key, near?.name]);
  trail.classList.toggle("on", showTrail);
  trail.inert = !showTrail;
  if (app.hasAttribute("data-way-back") !== (open || !!near)) { app.toggleAttribute("data-way-back", open || !!near); placeHead(); }
  back.inert = !open && !near;
  if (key !== trailKey) {
    trailKey = key;
    const active = document.activeElement;
    const focusedPicker = active?.matches("select.crumb-state") ? active.getAttribute("aria-label") : null;
    trail.replaceChildren();
    if (pickers) trail.append(trailPickers(person, roles));
    if (near) {
      if (pickers) trail.insertAdjacentHTML("beforeend", CHEVRON);
      const here = el("span", "crumb here", near.name);
      here.setAttribute("aria-current", "page");
      trail.append(here);
    }
    if (focusedPicker) focusTrailPicker(focusedPicker);
  }
  app.toggleAttribute("data-dock", open || showTrail || !$("changesToggle").hidden);
  markWho();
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
