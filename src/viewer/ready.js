// ---------- What has come in: nothing opens onto a page still on its way ---------------------------
// The garden says which changed pages it has before and after
// (LIVE.visual.comparisons, then `comparisons` on the stream; src/visual-history.mjs)
// and which pages of the tree wait for their first picture (page.coming;
// src/garden.mjs). Until then their place is kept by a grey shape with no
// name and nothing to click. The history comes in from the newest change back
// (docs/specs/2026-12-16-loaded-only-design.md)
let compared = LIVE?.visual?.comparisons ?? null, comparedText = JSON.stringify(compared);
// A page of the tree whose picture is on its way
const arriving = (n) => !!n?.page.coming;

// A page a change touched with nothing to outline has no before and after
// ("same", "unsure": alike in src/visual-history.mjs). Where it looks alike in
// the open journey and changed in another, that journey's is the one to open
const ALIKE = ["same", "unsure"], KINDS = ["new", "gone"];
// The journeys, the open one first, where the host says one of these of it
const journeysSaying = (c, path, states) => [role, ...journeyOrder(graph.roles).map((r) => r.name)].filter((name) => states.includes(compared?.pages[c.id]?.[name]?.[path]));
function changedNode(c, path) {
  const n = pageForChange(path), state = n && compared?.pages[c.id]?.[n.role]?.[path];
  // One that is new is new for everyone: where this journey can't open it,
  // it opens in one that can
  const [other] = ALIKE.includes(state) ? journeysSaying(c, path, ["ready", "rule", ...KINDS]) : state === "none" ? journeysSaying(c, path, KINDS) : [];
  return (other && graph.nodes.find((x) => x.type === "page" && x.role === other && x.path === path)) ?? n;
}
// "new" or "gone": the page came or went with the change (src/change-routes.mjs)
const changedKind = (c, path) => { const [name] = journeysSaying(c, path, KINDS); return name ? compared.pages[c.id][name][path] : null; };
// A page that is in no tree today, as the page view holds one: it is in the
// version of the app that had it, and opens from Changes alone
function removedPage(c, path) {
  const [name] = journeysSaying(c, path, ["ready", "rule", "signin", ...KINDS]);
  return name && !pageForChange(path) ? { id: `removed:${name}:${path}`, type: "page", role: name, path, label: path, status: "source-only", evidence: [], removed: true } : null;
}
// A changed page in the list: "open", a button; "coming"; "same", "unsure"
// and "none" (a version of it can't be opened), left out; "gone", no longer a
// page of the app, named and no button, unless the change brought it or took
// it away: the version that had it opens. With no comparisons taken beforehand
// (a saved garden, a host that can't) every page is a button, taken as it is
// opened
function changedPageState(c, path) {
  const n = changedNode(c, path);
  if (!n) return removedPage(c, path) ? "open" : journeysSaying(c, path, ["none", ...ALIKE]).length ? "none" : "gone";
  if (!LIVE?.visual || !compared) return "open";
  return comparedState(c, n.role, path);
}
// Where the host has one journey's page of a change. A button only once both
// versions are in and outlined: never one that would open on "Opening both
// versions…" or an install. One it hasn't settled is on its way while the
// index runs, and has nothing to open once it has stopped. A commit inside a
// merge is taken for the pages whose History was opened (src/visual-history.mjs)
function comparedState(c, who, path) {
  const at = compared.pages[c.id]?.[who]?.[path];
  if (at) return at === "none" || ALIKE.includes(at) ? at : "open";
  const planned = graph.changes?.some((x) => x.id === c.id) || (historyShown?.path === path && historyShown.data.changes.some((x) => x.id === c.id));
  return compared.going && planned ? "coming" : "none";
}
// A change on the open page's History: "open", "coming", or null, nothing to
// open (no visible change, or a version that can't be opened)
function storyState(c) {
  const target = replay?.target;
  if (!LIVE?.visual || !compared || !target) return "open";
  const state = comparedState(c, target.role, target.path);
  return state === "open" || state === "coming" ? state : null;
}
// One that looks alike and follows another rule: a button too, though today's
// picture says nothing of the change
const ruledPage = (c, path) => { const n = changedNode(c, path); return !!n && compared?.pages[c.id]?.[n.role]?.[path] === "rule"; };
// The rules a change made another, read from the code (src/change-rules.mjs)
const changedRules = (c) => compared?.rules?.[c.id] ?? [];
// How the behaviour examples it matches came out: "open" where one comes out
// otherwise after it, "coming", or null, nothing to show
function changedLogic(c) {
  if (!hasLogic(c)) return null;
  const known = compared?.logic;
  if (!known) return "open";
  const states = c.logic.map((item) => known.states[item.key]);
  return states.includes("changed") ? "open" : known.going && states.includes(undefined) ? "coming" : null;
}
// A change has something to show in what people see, in what the app does or
// in a rule it follows:
// "open", "coming" while it still may, or null, and then it isn't listed
function changeState(c) {
  const states = [changedLogic(c), changedRules(c).length ? "open" : null, ...changedPages(c).map((path) => changedPageState(c, path))];
  return states.includes("open") ? "open" : states.includes("coming") ? "coming" : null;
}
// Nothing of it to open yet. One the person is reading stays
const changeComing = (c) => c.id !== changeOpen && changeState(c) === "coming";
// Its pages with no visible change, and those to name
const alikePages = (c) => changedPages(c).filter((path) => ALIKE.includes(changedPageState(c, path)));
const shownPages = (c) => changedPages(c).filter((path) => !["none", ...ALIKE].includes(changedPageState(c, path)));
const unsurePages = (c) => changedPages(c).some((path) => changedPageState(c, path) === "unsure");
// Its pages that lead somewhere, for the message and the picture
const openPages = (c) => changedPages(c).filter((path) => changedPageState(c, path) === "open");

// The changes to draw, newest first: back to the first few still on their
// way. older: whether more are coming before them
const COMING_ROWS = 3;
function changesSoFar(list) {
  let coming = 0;
  const end = list.findIndex((c) => changeComing(c) && ++coming > COMING_ROWS);
  const rows = end < 0 ? list : list.slice(0, end);
  return { rows, older: end >= 0 || awaitsChanges() || (rows.length > 0 && changeComing(rows.at(-1))) };
}
function comparedReceive(next) {
  const text = JSON.stringify(next ?? null);
  if (text !== comparedText) {
    [compared, comparedText] = [next ?? null, text];
    renderChanges({ fly: false });
    changedChipsAgain();
    if (mode === "replay" && historyShown) drawHistory(false, { follow: false });
  }
  if (next?.going) wantChangesShown();
}

// ---- The grey shapes ----
const comingBar = (cls, width) => { const bar = el("span", `coming ${cls}`); if (width) bar.style.width = width; return bar; };
// A change on its way: its side of the chat, and no words of it
function comingRow(id, prompt) {
  const li = el("li", "change-coming"), card = el("div", "change-card"), h = hash(id);
  if (!id.startsWith("coming:")) li.dataset.id = id;
  li.setAttribute("aria-hidden", "true");
  card.append(comingBar("coming-line", `${72 + (h % 24)}%`), comingBar("coming-line", `${38 + (h % 28)}%`), comingBar("coming-chip", `${84 + (h % 46)}px`));
  if (prompt) li.append(comingBar("coming-words", `${48 + (h % 34)}%`));
  li.append(card);
  return li;
}
