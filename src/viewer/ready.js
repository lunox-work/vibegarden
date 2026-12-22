// ---------- What has come in: the app's changes, and what the host says of each ------------------
// The changes arrive on their own channel (LIVE.changes, then `changes` on the
// stream; src/garden.mjs): the newest few at once, older ones in pages as the
// list is read back (changes.js). They are held here by id, and a change once
// listed stays until the garden says the history no longer has it. A saved
// garden carries the whole list on its graph.
// The garden also says which changed pages it has before and after
// (LIVE.visual.comparisons, then `comparisons` on the stream;
// src/visual-history.mjs), and which changes it is still to look at
// (planned). Nothing opens onto a page still on its way: until the host has
// settled it its place is a grey shape, and a change with nothing to show
// once it has is left out of the list
// (docs/specs/2026-12-18-loaded-again-design.md)
// rows: newest first. head: the ids of the newest, as the garden last sent
// them. tail: the oldest in hand, where the next page is asked from. stale:
// the older rows are from before the head moved, and are to be read again.
// commits: every commit the garden has read and its time, newest first, [sha,
// ms]: one a prompt wrote whole has no row of its own (time.js)
const changesHeld = { rows: [], commits: [], head: [], tail: null, key: null, more: false, reading: false, failed: null, stale: false, loaded: false };
const allChanges = () => changesHeld.rows;
// Newest first, the garden's own order where two are of the same moment
const newestFirst = (rows) => [...rows].sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
// A whole list: a saved garden's graph, the page's first frame
function changesReplace({ list = [], commits = [], key = null, more = false, reading = false, failed = null }) {
  Object.assign(changesHeld, { rows: [...list], commits, head: list.map((c) => c.id), tail: list.at(-1)?.id ?? null, key, more: !!more, reading: !!reading, failed: failed ?? null, stale: false, loaded: true });
}
// A graph that carries its changes: they are the list
function changesFromGraph(g) {
  if (Array.isArray(g?.changes)) changesReplace({ list: g.changes, reading: !!g.readingChanges });
}
// The newest again. Each takes the place of the row with its id, a new one is
// added, and every other row in hand stays. Returns how many rows are not of
// this head: older pages, and any the history has lost, which only reading
// those pages again can tell apart
function changesMerge({ list, commits = [], key = null, more = false, reading = false, failed = null }) {
  const ids = new Set(list.map((c) => c.id));
  // Read, and there is no history: nothing to keep
  const kept = !list.length && !reading && !failed ? [] : changesHeld.rows.filter((c) => !ids.has(c.id));
  // The newest commits alone, until the whole history is read again: those before them stay
  const since = commits.at(-1)?.[1] ?? Infinity;
  Object.assign(changesHeld, {
    commits: kept.length ? [...commits, ...changesHeld.commits.filter(([, at]) => at < since)] : commits,
    rows: kept.length ? newestFirst([...list, ...kept]) : [...list], head: list.length ? list.map((c) => c.id) : changesHeld.head,
    tail: kept.length ? changesHeld.tail : list.at(-1)?.id ?? null, key, more: kept.length ? changesHeld.more && !!more : !!more, reading: !!reading, failed: failed ?? null, stale: kept.length > 0, loaded: true,
  });
  return kept.length;
}
// A page of older ones, after those in hand
function changesAdd({ list = [], more = false }) {
  const ids = new Set(list.map((c) => c.id));
  changesHeld.rows = newestFirst([...changesHeld.rows.filter((c) => !ids.has(c.id)), ...list]);
  changesHeld.tail = list.at(-1)?.id ?? changesHeld.tail;
  changesHeld.more = !!more && list.length > 0;
}
// The older pages read again under a new head: the rows that are in neither
// go now, and not before
function changesSwap(older, more) {
  const head = new Set(changesHeld.head), ids = new Set(older.map((c) => c.id));
  changesHeld.rows = newestFirst([...changesHeld.rows.filter((c) => head.has(c.id) && !ids.has(c.id)), ...older]);
  Object.assign(changesHeld, { tail: older.at(-1)?.id ?? changesHeld.head.at(-1) ?? null, more: !!more, stale: false });
}
// A fresh run (clearChanges, changes.js): none, and being read again
function changesEmpty() {
  Object.assign(changesHeld, { rows: [], commits: [], head: [], tail: null, key: null, more: false, reading: true, failed: null, stale: false });
}
if (LIVE?.changes) changesReplace(LIVE.changes);
else changesReplace({ list: graph.changes ?? [], reading: !!graph.readingChanges });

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
// "new" or "gone": the page came or went with the change (src/change-routes.mjs)
const changedKind = (c, path) => { const [name] = journeysSaying(c, path, KINDS); return name ? compared.pages[c.id][name][path] : null; };
// A page that is in no tree today, as the page view holds one: it is in the
// version of the app that had it, and opens from Changes alone. Where the host
// hasn't looked at it yet, it opens in the open journey and the host works out
// whether the change brought it or took it away
const unseenPage = (c, path) => !!LIVE?.visual && !journeysSaying(c, path, ["none", ...ALIKE]).length;
function removedPage(c, path) {
  if (!path || pageForChange(path)) return null;
  const [name = unseenPage(c, path) ? role : null] = journeysSaying(c, path, ["ready", "rule", "signin", ...KINDS]);
  return name ? { id: `removed:${name}:${path}`, type: "page", role: name, path, label: path, status: "source-only", evidence: [], removed: true } : null;
}
// A changed page in the list: "open", a button; "coming", a grey shape;
// "same", "unsure" and "unseen", left out; "none" (a version of it can't be
// opened), its name and no button; "gone", no longer a page of the app, named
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
// change, and has nothing to show once it has looked (it left the page out).
// Where the host compares nothing beforehand (asOpened), or left the page for
// later once another of the change showed something (later), it is a
// button, and is compared as it is opened
function comparedState(c, who, path) {
  if (wholeWhy(c)) return "none";
  const at = compared.pages[c.id]?.[who]?.[path];
  if (at) return at === "none" || ALIKE.includes(at) ? at : "open";
  if (compared.later?.[c.id]?.[who]?.includes(path)) return "open";
  if (compared.planned?.includes(c.id)) return "coming";
  return compared.asOpened ? "open" : "unseen";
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
// Why a page of a change has no before and after, where the host says
function noneWhy(c, path) {
  const whole = wholeWhy(c);
  if (whole) return whole;
  const why = compared?.why?.[c.id] ?? {};
  return [role, ...Object.keys(why)].map((name) => why[name]?.[path]).find(Boolean) ?? null;
}
// A change on the open page's History: "open", "coming", or null, nothing to
// open (no visible change, or a version that can't be opened)
function storyState(c) {
  const target = replay?.target;
  if (!LIVE?.visual || !compared || !target) return "open";
  const state = comparedState(c, visitorFor(target.role, target.path), target.path);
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
// in a rule it follows: "open", "coming" while it still may, or null, and
// then it isn't listed. A prompt is the person's own words: always listed
function changeState(c) {
  if (!LIVE?.visual || !compared || c.kind === "prompt") return "open";
  const states = [changedLogic(c), changedRules(c).length ? "open" : null, ...changedPages(c).map((path) => changedPageState(c, path))];
  if (states.includes("open")) return "open";
  return states.includes("coming") || compared.planned?.includes(c.id) ? "coming" : null;
}
// Nothing of it to open yet. One the person is reading stays
const changeComing = (c) => c.id !== changeOpen && changeState(c) === "coming";
// Its pages with no visible change, those to name, and those with no before
// and after. One the host left out ("unseen") isn't named
const LEFT_OUT = [...ALIKE, "unseen"];
const alikePages = (c) => changedPages(c).filter((path) => ALIKE.includes(changedPageState(c, path)));
const shownPages = (c) => changedPages(c).filter((path) => !LEFT_OUT.includes(changedPageState(c, path)));
const nonePages = (c) => changedPages(c).filter((path) => changedPageState(c, path) === "none");
const unsurePages = (c) => changedPages(c).some((path) => changedPageState(c, path) === "unsure");
// Its pages that lead somewhere, for the message and the picture
const openPages = (c) => changedPages(c).filter((path) => changedPageState(c, path) === "open");

function comparedReceive(next) {
  const text = JSON.stringify(next ?? null);
  if (text === comparedText) return;
  [compared, comparedText] = [next ?? null, text];
  renderChanges({ fly: false, place: false });
  changedChipsAgain();
  if (mode === "replay" && historyShown) drawHistory(false, { follow: false });
}

// The changes to draw, newest first: every one that is in, and of those
// still on their way the newest few, so the list never ends in a column of
// grey. The garden takes the likeliest first, so one further back may be in
// before a newer one: it stands in its place by date. older: whether more
// are coming than are drawn
const COMING_ROWS = 3;
function changesSoFar(list) {
  let coming = 0;
  const rows = list.filter((c) => !changeComing(c) || ++coming <= COMING_ROWS);
  return { rows, older: coming > COMING_ROWS };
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
