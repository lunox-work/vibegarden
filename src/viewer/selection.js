// ---------- Selection -------------------------------------------------------------------------
// Choosing a page opens it: its picture in the main view, Details beside it
function choose(id, { during = null } = {}) {
  // The tree owns its enter animation. Moving between open pages uses the
  // frame and Details view transitions.
  const transition = mode === "tree" ? (run) => run() : morph;
  // From the Sitemap drawer over an open page, the drawer leaves first: a
  // view transition's pictures are drawn over everything, and would cut
  // the closing drawer in two
  if (mode === "replay" && canMorph && isOpen("pagesPanel")) {
    setPanel("pagesPanel", false);
    measureFree();
    clearTimeout(choose.later);
    choose.later = setTimeout(() => transition(() => { during?.(); go(id); }), DRAWER_OUT_MS);
    return;
  }
  transition(() => { during?.(); go(id); });
}
// How long the drawer takes to fade (.panel's opacity in viewer.css)
const DRAWER_OUT_MS = 200;
function go(id) {
  if (!model || model.empty || !model.byId.has(id)) return;
  // An open page belongs to its tree: back from it is that tree, not the
  // whole garden
  setGardenView(false);
  replay = buildReplay(id);
  select(id);
  setMode("replay");
  keepAddress(id);
  // Beside an open page the Sitemap is a drawer at every width: it closes
  if (isOpen("pagesPanel")) { setPanel("pagesPanel", false); measureFree(); }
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
  syncOutline();
  labelPass();
}

// Switching journeys rebuilds the model and starts over on the full tree
// Journeys are chosen with two dropdowns under the app's name: who is using
// the app (Visitor, Member, …), then the state they are in (Signed out,
// Signed in, Owner, …), offering only the states that person has. A row with
// one choice reads as plain text; with one journey neither row shows. Moving
// to another person returns to the state they were last in this visit
// A role's label is the joined name, so it never stands in for the state
const journeyUser = (r) => r.user ?? roleUser({ name: r.name, kind: r.kind }), journeyState = (r) => r.state ?? roleState({ name: r.name, kind: r.kind });
const lastState = new Map();
// In a garden, picking one flies into its tree (garden.js)
const pickJourney = (name) => { keepJourney(name); if (garden) enterTree(name); else if (name !== role) morph(() => setRole(name)); };
function renderJourneys() {
  const box = $("role"), current = graph.roles.find((r) => r.name === role);
  const axis = box.contains(document.activeElement) ? document.activeElement.closest("[data-axis]")?.dataset.axis : null;
  box.replaceChildren();
  if (graph.roles.length < 2 || !current) return;
  const who = journeyUser(current);
  lastState.set(who, role);
  // A blocked choice says so in its own text, since an option can't be styled
  const named = (text, blocked) => (blocked ? `${text} (couldn’t get in)` : text);
  // [value, text, blocked] choices; the current one is `value`
  const row = (name, label, choices, value, onpick) => {
    const r = el("div", "journey-row"); r.dataset.axis = name;
    const id = `journey-${name}`, lab = el("label", "journey-axis", label);
    if (choices.length < 2) {
      const [, text, blocked] = choices[0];
      const t = el("span", `journey-only${blocked ? " blocked" : ""}`, text);
      if (blocked) t.title = "Pending: couldn’t get in";
      t.id = id; r.append(lab, t);
      return r;
    }
    lab.htmlFor = id;
    const pick = el("select", "journey-pick"); pick.id = id;
    for (const [v, text, blocked] of choices) { const o = el("option", null, named(text, blocked)); o.value = v; pick.append(o); }
    pick.value = value;
    pick.onchange = () => onpick(pick.value);
    r.append(lab, pick);
    return r;
  };
  const users = [...new Set(graph.roles.map(journeyUser))];
  const theirs = (u) => graph.roles.filter((r) => journeyUser(r) === u);
  const userChoices = users.map((u) => [u, u, theirs(u).every((r) => r.status === "blocked")]);
  const stateChoices = journeyOrder(theirs(who)).map((r) => [r.name, journeyState(r), r.status === "blocked"]);
  box.append(
    row("user", "Who", userChoices, who, (u) => pickJourney(lastState.get(u) ?? theirs(u)[0].name)),
    row("state", "State", stateChoices, role, pickJourney),
  );
  // Out to every journey's tree at once
  if (garden) {
    const out = el("button", "garden-out", "Whole garden");
    out.type = "button";
    out.title = "See every journey's tree";
    out.setAttribute("aria-pressed", String(gardenView));
    out.onclick = () => { if (mode === "replay") setMode("tree"); leaveTree(); };
    box.append(out);
  }
  if (axis) (box.querySelector(`[data-axis="${axis}"] select`) ?? box.querySelector("select"))?.focus();
}

// keep: a move within the garden (enterTree). The trees there have grown
// already, so this one doesn't grow again, and the camera stays where it is
// on screen, only counted from the new tree's place
function setRole(name, { keep = false } = {}) {
  const at0 = anchorAt();
  if (name !== role) forgetTree(role);
  role = name;
  model = buildModel(role);
  // Grown afresh, the garden is laid out afresh: its cells as big as its
  // trees need now, not as big as they once were (layoutGarden)
  if (!keep && garden) garden.cell = 0;
  layoutGarden();
  reshapeFx = null;
  buildSections();
  selected = null; selFx = null; replay = null;
  if (mode === "tree" && isOpen("detailPanel")) { setPanel("detailPanel", false); measureFree(); }
  hotSec = null; focusSec = null; secFlash = null; muteA = 0; lit.clear(); muteStyle.textContent = "";
  stage.classList.remove("on-section"); delete stage.dataset.section;
  const rs = graph.roles.find((r) => r.name === role);
  $("stageNote").textContent = rs?.reason ? `${rs.reason}.` : "";
  renderJourneys();
  // A tree grown afresh grows, garden and all: no tree there is moving
  if (!keep) { growStart = performance.now(); for (const t of garden?.trees ?? []) t.fx = null; }
  buildPoints();
  setMode("tree");
  renderOutline();
  applySearch();
  renderDetail();
  userMovedCamera = false;
  camAnim = null;
  if (keep) { const at1 = anchorAt(); cam.x += at0.x - at1.x; cam.y += at0.y - at1.y; }
  else Object.assign(cam, treeView());
  positionPoints();
}
