// ---------- What has come in: the app's changes, and what the host says of each ------------------
// The changes arrive on their own channel (LIVE.changes, then `changes` on the
// stream; src/host/stops.mjs): five of them, each a stop, whole every time. A
// saved garden carries every change on its graph, for the pages' own
// histories, and which five are its stops.
// The garden also says which changed pages it has before and after
// (LIVE.visual.comparisons, then `comparisons` on the stream;
// src/visual-history.mjs), and which changes it is still to look at
// (planned). Nothing opens onto a page still on its way: until the host has
// settled it its place is a grey shape, and a change with nothing to show
// once it has is left out of the list
// (docs/specs/2026-12-18-loaded-again-design.md)
// rows: those listed, newest first. all: those and the ones a saved file has
// beside them. stops: { id, commit, state: "building" or "ready", why }, in the
// order of the rows, or null where the list says nothing of stops: then every
// change with something to show is a row. gaps: how many could be asked for
// between two of them, { older, newer, n }, one alone as it is (rows), and logic: those of them whose logic
// changed, each after the one it says, with its lines (gaps.js). branch: the one checked
// out as one change, { row, state }, in none of these lists
const changesHeld = { rows: [], all: [], stops: null, gaps: [], logic: [], branch: null, key: null, reading: false, failed: null, loaded: false };
const allChanges = () => changesHeld.rows;
const everyChange = () => changesHeld.all;
function changesReplace({ list = [], stops = null, gaps = [], logic = [], branch = null, key = null, reading = false, failed = null }) {
  const rows = stops ? stops.map((stop) => list.find((c) => c.id === stop.id)).filter(Boolean) : [...list];
  Object.assign(changesHeld, { rows, all: list, stops: stops?.filter((stop) => rows.some((c) => c.id === stop.id)) ?? null, gaps, logic, branch, key, reading: !!reading, failed: failed ?? null, loaded: true });
}
// A graph that carries its changes: they are the list. Its stops are ids
function changesFromGraph(g) {
  if (Array.isArray(g?.changes)) changesReplace({ list: g.changes, reading: !!g.readingChanges, stops: g.stops?.map((id) => ({ id, commit: null, state: "ready" })) ?? null });
}
// A fresh run (clearChanges, changes.js): none, and being read again
function changesEmpty() {
  Object.assign(changesHeld, { rows: [], all: [], stops: null, gaps: [], logic: [], branch: null, key: null, reading: true, failed: null });
}
// One whose logic changed and whose pages nobody has looked at
const foundOf = (id) => changesHeld.logic.find((c) => c.id === id) ?? null;
// The stop a change is, with its number from the newest, 1; null for any other
function stopOf(c) {
  const stops = changesHeld.stops ?? [], i = stops.findIndex((stop) => stop.id === c.id);
  return i < 0 ? null : { ...stops[i], n: i + 1, newest: i === 0, first: i > 0 && i === stops.length - 1 };
}
if (LIVE?.changes) changesReplace(LIVE.changes);
else if (Array.isArray(graph.changes)) changesFromGraph(graph);
else changesReplace({ reading: !!graph.readingChanges });

let compared = LIVE?.visual?.comparisons ?? null, comparedText = JSON.stringify(compared);

// A page a change touched with nothing to outline has no before and after
// ("same", "unsure": alike in src/visual-history.mjs). Where it looks alike in
// the open journey and changed in another, that journey's is the one to open
const ALIKE = ["same", "unsure"], KINDS = ["new", "gone"];
// The journeys, the open one first, where the host says one of these of it
const journeysSaying = (c, path, states) => [role, ...journeyOrder(graph.roles).map((r) => r.name)].filter((name) => states.includes(compared?.pages[c.id]?.[name]?.[path]));
// A journey that opens pages as a visitor does was compared as Visitor on
// the pages Visitor has (comparisons.asVisitor, src/visual-history.mjs):
// Visitor's page is the one that says, and opens
const visitorFor = (who, path) => (compared?.asVisitor?.includes(who) && pageIn(graph, "guest", path) ? "guest" : who);
function changedNode(c, path) {
  const here = pageForChange(path), as = here && visitorFor(here.role, path);
  const n = as && as !== here.role ? pageIn(graph, as, path) : here, state = n && compared?.pages[c.id]?.[n.role]?.[path];
  // One that is new is new for everyone: where this journey can't open it,
  // it opens in one that can
  const [other] = ALIKE.includes(state) ? journeysSaying(c, path, ["ready", "rule", ...KINDS]) : state === "none" ? journeysSaying(c, path, KINDS) : [];
  return (other && pageIn(graph, other, path)) ?? n;
}
// What the steps of the agent's note lead to (src/change-replay.mjs) stands
// among a change's pages by a path of its own, "/checkout#step-1": the page it
// is on, and what was done there last. Only ever changed, never new or removed:
// the page it is on may be neither
const steppedPath = (path) => /#step-\d+$/.test(path ?? "");
const steppedOn = (path) => (path ?? "").replace(/#step-\d+$/, "");
function steppedLabel(c, path) {
  const on = steppedOn(path), said = compared?.frames?.[c.id]?.[path]?.said;
  return `${pageForChange(on)?.label ?? on}${said ? `, ${said}` : ""}`;
}
// "new" or "gone": the page came or went with the change (src/change-routes.mjs)
const changedKind = (c, path) => { if (steppedPath(path)) return null; const [name] = journeysSaying(c, path, KINDS); return name ? compared.pages[c.id][name][path] : null; };
// A page that is in no tree today, as the page view holds one: it is in the
// version of the app that had it, and opens from Changes alone. Where the host
// hasn't looked at it yet, it opens in the open journey and the host works out
// whether the change brought it or took it away
const unseenPage = (c, path) => !!LIVE?.visual && !journeysSaying(c, path, ["none", ...ALIKE]).length;
function removedPage(c, path) {
  if (!path || pageForChange(path)) return null;
  const [name = unseenPage(c, path) ? role : null] = journeysSaying(c, path, ["ready", "rule", "signin", ...KINDS]);
  return name ? { id: `removed:${name}:${path}`, type: "page", role: name, path, label: steppedPath(path) ? steppedLabel(c, path) : path, status: "source-only", evidence: [], removed: true } : null;
}
// A changed page in the list: "open", a button; "coming", a grey shape;
// "same", "unsure" and "unseen", left out, and "none" (a version of it can't
// be opened) too, with nothing said of it; "gone", no longer a page of the app, named
// and no button in a saved garden. A saved garden, with no host to compare,
// opens every page
function changedPageState(c, path) {
  if (wholeWhy(c)) return "none";
  const n = changedNode(c, path);
  if (!n) {
    const removed = removedPage(c, path);
    if (removed) return LIVE?.visual && compared ? comparedState(c, removed.role, path) : "open";
    return journeysSaying(c, path, ["none", ...ALIKE]).length ? "none" : "gone";
  }
  if (!LIVE?.visual || !compared) return "open";
  return comparedState(c, n.role, path);
}
// Where the host has one journey's page of a change: what it found. One it
// hasn't settled is on its way while the host still means to look at the
// change, or makes a stop of it ready, which it goes on doing while one that
// came late or failed is tried again. A stop it gave up on has no button:
// nothing is kept to open. Else it is a button,
// compared as it is opened: the host compares nothing beforehand (asOpened),
// left the page where its version opened none of the first few (later), or
// compared the stop in other journeys than this one. In a list with no stops
// the host has looked and left the page out
// (docs/specs/2026-12-24-fixed-five-design.md)
function comparedState(c, who, path) {
  if (wholeWhy(c)) return "none";
  const at = compared.pages[c.id]?.[who]?.[path];
  if (at) return at === "none" || ALIKE.includes(at) ? at : "open";
  if (compared.later?.[c.id]?.[who]?.includes(path)) return "open";
  const stop = stopOf(c);
  // Its version couldn't be built: nobody saw the page
  if (stop?.why) return "none";
  if (compared.planned?.includes(c.id)) return "coming";
  if (compared.asOpened) return "open";
  if (stop?.state === "building") return "coming";
  if (stop && ["late", "failed"].includes(compared.prefetch?.[c.id]?.state)) return "none";
  return changesHeld.stops ? "open" : "unseen";
}
// Why a change has no before and after for anyone: its version of the app
// can't be opened (no way to start it, packages that don't install), which is
// true of every journey and every page of it. The host says so once for the
// change (comparisons.whole[id], a sentence or { why }); a host that doesn't
// has none
function wholeWhy(c) {
  if (!LIVE?.visual) return null;
  const said = compared?.whole?.[c.id];
  const why = typeof said === "string" ? said : said?.why ?? said?.reason;
  return typeof why === "string" && why ? why : null;
}
// The pages of a change that a comparison is known to exist for, in the
// journey each opens in: only these have a picture to press in the list
const comparedPages = (c) => openPages(c).filter((path) => { const n = changedNode(c, path) ?? removedPage(c, path); return !!n && ["ready", "rule", ...KINDS].includes(compared?.pages[c.id]?.[n.role]?.[path]); });
// A change on the open page's History: "open", "coming", or null, nothing to
// open (no visible change, or a version that can't be opened)
function storyState(c) {
  const target = replay?.target;
  if (!LIVE?.visual || !compared || !target) return "open";
  // One the host hasn't looked at is compared as it is opened
  if (!compared.pages[c.id] && !compared.prefetch?.[c.id] && !compared.planned?.includes(c.id) && !wholeWhy(c)) return "open";
  const state = comparedState(c, visitorFor(target.role, target.path), target.path);
  return state === "open" || state === "coming" ? state : null;
}
// One that looks alike and follows another rule: a button too, which shows
// what changed behind it and no pictures (behindAlone, visual.js)
const ruledPage = (c, path) => { const n = changedNode(c, path); return !!n && compared?.pages[c.id]?.[n.role]?.[path] === "rule"; };
const partlySeen = (c, path) => { const n = changedNode(c, path); return !!n && !!compared?.partly?.[c.id]?.[n.role]?.[path]; };
// The rules a change made another, read from the code (src/change-rules.mjs):
// as its comparison has them, and before one is in, as the list does (lines,
// src/host/stops.mjs), which has so many at most
const changedRules = (c) => compared?.rules?.[c.id] ?? c.lines ?? [];
const rulesLeft = (c) => (compared?.rules?.[c.id] ? 0 : c.linesLeft ?? 0);
// Its pages are being looked at because a person asked for it: what comes of
// that is in grey, and what its code says stands already
const openOnes = (c) => openPages(c).length > 0 || understoodOf(c).length > 0 || !!c.pinned?.length;
// Whether a click opens it. One a person had built does once it is in, and only
// with something to show: its card says where there is nothing. One whose logic
// stood there before opens to that meanwhile
const opensNow = (c) => { const stop = stopOf(c); return !stop?.added || (stop.state === "building" ? !!c.lines?.length : changedRules(c).length > 0 || hasExample(c) || openOnes(c)); };
const looksNow = (c) => { const stop = stopOf(c); return gapAsked.has(c.id) || (!!stop?.added && stop.state === "building" && !stop.why); };
// Those of what the app does: all but what the agent's note says of a page's looks (src/change-notes.mjs)
const logicRules = (c) => changedRules(c).filter((rule) => !(rule.kind === "agent" && rule.about === "visual"));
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
// in a rule it follows: "open", "coming" while it still may, or null, and
// then it isn't listed. A prompt is the person's own words, and a stop one of
// the five the list is of: always listed, its pages in grey until they are in
function changeState(c) {
  if (!LIVE?.visual || !compared || c.kind === "prompt" || c.kind === "branch" || stopOf(c)) return "open";
  const states = [changedLogic(c), changedRules(c).length ? "open" : null, ...changedPages(c).map((path) => changedPageState(c, path))];
  if (states.includes("open")) return "open";
  return states.includes("coming") || compared.planned?.includes(c.id) ? "coming" : null;
}
// Nothing of it to open yet. One the person is reading stays
const changeComing = (c) => c.id !== changeOpen && changeState(c) === "coming";
// The pages it touched, less those with no visible change, for the words
// about it; and of these the ones to show, on its card and in the page's
// own list: one with no before and after ("none") isn't shown. One the host left out
// ("unseen") is in neither
const LEFT_OUT = [...ALIKE, "unseen"];
const touchedPages = (c) => changedPages(c).filter((path) => !LEFT_OUT.includes(changedPageState(c, path)));
const shownPages = (c) => touchedPages(c).filter((path) => changedPageState(c, path) !== "none");
const unsurePages = (c) => changedPages(c).some((path) => changedPageState(c, path) === "unsure" || partlySeen(c, path));
// Its pages that lead somewhere, for the message and the picture
const openPages = (c) => changedPages(c).filter((path) => changedPageState(c, path) === "open");

function comparedReceive(next) {
  const text = JSON.stringify(next ?? null);
  if (text === comparedText) return;
  [compared, comparedText] = [next ?? null, text];
  renderChanges({ fly: false, place: false });
  changedChipsAgain();
  wholeAgain();
  if (mode === "replay" && historyShown) drawHistory(false, { follow: false });
}

// The changes to draw, newest first: every one that is in, and of those
// still on their way the newest few, so a page's own history never ends in a
// column of grey. The garden takes the likeliest first, so one further back
// may be in before a newer one: it stands in its place by date
const COMING_ROWS = 3;
function changesSoFar(list) {
  let coming = 0;
  return list.filter((c) => !changeComing(c) || ++coming <= COMING_ROWS);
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
