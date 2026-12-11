// ---------- Selection -------------------------------------------------------------------------
// Choosing a node replays the way to it. A node already on the current
// replay is a moment in it: the replay jumps there instead of starting over.
// `fresh` always starts the page's own replay (a station on the card's map)
function choose(id, { during = null, step = null, fresh = false } = {}) {
  // The tree owns its enter animation. Page changes inside replay still
  // use the frame and Details view transitions.
  const transition = mode === "tree" ? (run) => run() : morph;
  if (model?.byId.get(id)?.type === "behavior") { transition(() => { during?.(); showBehavior(id); }); return; }
  // Move the cursor now: a second key press before the morph runs steps
  // on from here, not from where the replay was drawn
  const at = fresh ? -1 : step ?? (replay && !replay.worked ? replay.steps.findIndex((s) => s.node.id === id) : -1);
  if (at >= 0) replay.i = at;
  transition(() => { during?.(); go(id, at, fresh); });
}
// A page's wood or label replays the way to it at once. A folded cluster
// zooms in on its section instead: its page is chosen, its leaves open,
// Details shows it, and the rest of the tree stays where it is. Clicking
// the section then replays the way to it; a leaf replays its test. Leaving
// that replay comes back to the section it was opened from. `focused` is
// the page zoomed in on, only ever set on the tree
let focused = null, backToSection = false;
function pickSection(id) {
  if (mode !== "tree" || focused === id) choose(id);
  else focusSection(id);
}
function setFocus(id) {
  focused = id;
  app.toggleAttribute("data-focus", !!id);
  // Its glint and its way up from the ground start as it opens
  const n = id && model?.info.get(id);
  if (n && n !== hotSec && !(n.hov >= 0.3)) n.hovT0 = n.trailT0 = performance.now();
  if (!hotSec) muteFor(restSection());
  // Zoomed in, the only ways on are that section, its leaves and the
  // ground: the other pages' buttons leave Tab as they leave the pointer
  if (model && !model.empty) for (const b of model.branches) if (b.el) b.el.tabIndex = id && b.page.id !== id ? -1 : 0;
  if (model?.items && model.leafEls) syncLeafButtons();
}
function focusSection(id, { fly = true } = {}) {
  if (!model || model.empty || model.byId.get(id)?.type !== "page") return;
  setFocus(id);
  behaviorOpen = null;
  replay = buildReplay(id);
  renderSteps();
  select(id);
  // Details sits beside the section; a Sitemap drawer would cover it
  if (medium() && isOpen("pagesPanel")) setPanel("pagesPanel", false);
  setPanel("detailPanel", true);
  measureFree();
  renderDetail();
  userMovedCamera = false;
  if (fly) flyTo(focusView);
  else { camAnim = null; Object.assign(cam, focusView()); positionPoints(); }
}
// Back to the whole tree with nothing chosen
function unfocus({ fly = true } = {}) {
  if (!focused) return;
  setFocus(null);
  behaviorOpen = null;
  replay = null;
  setPanel("detailPanel", false);
  if (selected) select(null);
  renderDetail();
  measureFree();
  userMovedCamera = false;
  if (fly) flyTo(fitView);
}
// Opens a page's own view in Details: on a section zoomed in on, that is
// just its Details again; anywhere else it is the page's replay
function openPage(id) {
  if (mode === "tree" && focused === id) { behaviorOpen = null; renderDetail(); }
  else choose(id);
}
function go(id, at = -1, fresh = false) {
  if (!model || model.empty || !model.byId.has(id)) return;
  // A replay started from a zoomed-in section goes back to a section
  if (mode === "tree") { backToSection = !!focused; setFocus(null); }
  if (fresh) at = -1;
  else if (at < 0 || replay?.steps[at]?.node.id !== id) at = replay && !replay.worked ? replay.steps.findIndex((s) => s.node.id === id) : -1;
  if (at < 0) { replay = buildReplay(id); renderSteps(); } else replay.i = at;
  behaviorOpen = null;
  const pageBefore = selectedPage();
  select(id);
  // The tree button frames the open page's section: a move to another
  // page in the replay moves the frame with it
  if (mode === "replay" && backToSection && selectedPage() !== pageBefore) flyTo(placeTreeDock());
  setMode("replay");
  // In a replay the Sitemap is a drawer at every width: it closes
  if (isOpen("pagesPanel")) { setPanel("pagesPanel", false); measureFree(); }
  renderReplay();
  renderDetail();
  followTube();
}
function select(id) {
  const prevPage = selectedPage();
  selected = id;
  treeNeedsPaint = true;
  const page = selectedPage();
  if (page !== prevPage && page) {
    const oldChain = prevPage ? chainOf(prevPage) : [], chain = chainOf(page);
    const shared = chain.filter((n) => oldChain.includes(n)).pop();
    const fromArc = shared ? shared.arc1 : 0, tip = chain[chain.length - 1];
    selFx = { t0: performance.now(), from: fromArc, dur: clamp((tip.arc1 - fromArc) * 2.4, 280, 720), old: oldChain.filter((n) => !chain.includes(n)) };
  } else if (!page) selFx = null;
  for (const n of model.branches) {
    const on = n.page === page;
    n.el.classList.toggle("selected", on);
    // A page just chosen brightens for a moment
    if (on && page !== prevPage && !reduceMotion) secFlash = { n, t0: performance.now() };
  }
  // The selected page opens its folded leaves
  layoutLeaves();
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
const pickJourney = (name) => { keepJourney(name); if (name !== role) morph(() => setRole(name)); };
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
  if (axis) (box.querySelector(`[data-axis="${axis}"] select`) ?? box.querySelector("select"))?.focus();
}

function setRole(name) {
  role = name;
  model = buildModel(role, keepOf(filter));
  reshapeFx = null;
  clearTube({ now: true });
  buildSections();
  selected = null; selFx = null; replay = null;
  setFocus(null); backToSection = false;
  if (mode === "tree" && isOpen("detailPanel")) { setPanel("detailPanel", false); measureFree(); }
  hotSec = null; focusSec = null; secFlash = null; muteA = 0; lit.clear(); muteStyle.textContent = "";
  stage.classList.remove("on-section"); delete stage.dataset.section;
  // The filter's counts are the whole journey's, whatever it shows
  const leaves = graph.nodes.filter((n) => n.role === role && n.type === "test");
  $("nWorks").textContent = leaves.filter((n) => n.status === "passed").length;
  $("nFailing").textContent = leaves.filter((n) => n.status === "failed").length;
  $("nGaps").textContent = leaves.filter((n) => n.status === "missing" || n.status === "not-run").length;
  const rs = graph.roles.find((r) => r.name === role);
  $("stageNote").textContent = rs?.reason ? `${rs.reason}.` : "";
  renderJourneys();
  growStart = performance.now();
  buildPoints();
  setMode("tree");
  renderOutline();
  applySearch();
  renderDetail();
  $("steps").textContent = "";
  userMovedCamera = false;
  camAnim = null;
  Object.assign(cam, fitView());
  positionPoints();
}
