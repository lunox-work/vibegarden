// ---------- Changes: the app's history down the left of the tree ----------------------------------
// graph.changes (src/changes.mjs, built by the garden after the tree): every
// prompt typed to the coding agent, and the commits no prompt explains, as
// a chat under its days: oldest at the top, the newest at the foot over a
// box to type the next prompt in. A prompt is the person's bubble; what was
// done is its maker's card, with a button for each page it changed that
// opens the page before and after (visual.js). A card opens to the
// rest: who, the commit, the files, the code behind
// (docs/specs/2026-12-16-see-changes-design.md, and for what a change is
// docs/specs/2026-12-14-changes-design.md). The list draws nothing on the
// tree: hovering a page lights its node, as hovering its label does
const CHANGES_KEY = "vibegarden:changes";
// Who a prompt was typed to, by its agent (prompts[].agent), with its mark
// in its own colour. Claude Code's is Claude's spark
const AGENTS = {
  "claude-code": { name: "Claude Code", mark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#D97757" d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z"/></svg>' },
};
// Who made a change, and their mark: an agent's own, else the first letter
const makerOf = (c) => (c.kind === "prompt" ? AGENTS[c.agent]?.name : c.by) ?? "Someone";
function makerMark(name) {
  const mark = el("span", "maker"), known = Object.values(AGENTS).find((a) => a.name === name);
  mark.setAttribute("aria-hidden", "true");
  if (known) { mark.classList.add("known"); mark.innerHTML = known.mark; }
  else mark.textContent = [...name][0].toUpperCase();
  return mark;
}
// Before and after needs the local host (src/visual-history.mjs): a saved
// garden and a builder's preview open the page as it is now
const seeWords = () => (LIVE?.visual ? "See before and after" : "Open the page");
let changesKey = null, changeOpen = null;
let changeLogic = "", logicFilterKey = null;
const hasChanges = () => listedChanges().length > 0;
// The garden is still reading the history (src/garden.mjs): the list is
// open from the start and fills in place, never closed and opened again
const awaitsChanges = () => !!graph.readingChanges && !hasChanges();

// Open the first time on a wide screen, then as the person left it: kept
// in this browser, and in this page where the browser keeps nothing. An open
// page's own changes (page-history.js) are the same list, filtered: one choice
let changesChoice = null;
function changesWanted() {
  let kept = changesChoice;
  try { kept = localStorage.getItem(CHANGES_KEY) ?? kept; } catch {}
  // Past a phone the list is the shell's left column: there until it is
  // folded away from the bar (shell.js)
  return kept ? kept === "open" : !narrow();
}
function chooseChanges(on) {
  changesChoice = on ? "open" : "closed";
  try { localStorage.setItem(CHANGES_KEY, changesChoice); } catch {}
}
function openChanges(on) {
  if (!narrow()) chooseChanges(on);
  openPanel("changesPanel", on);
  renderLatest();
  if (on) changesToFoot();
}
// The list is the tree's: it steps aside while a page is open. Its button
// is there whenever there is a history, or one being read. fly: move the camera to the room left
function showChanges(how) {
  placeChanges(how);
  renderLatest();
}
function placeChanges({ fly = true } = {}) {
  const any = hasChanges() || awaitsChanges(), btn = $("changesToggle");
  const shown = any && mode === "tree";
  if (btn.hidden === shown) { btn.hidden = !shown; renderTrail(); }
  // On a phone it is a sheet, opened only by its button
  // Past a phone the column holds it on the tree, and on an open page with
  // no changes of its own
  // Past a phone it is the column's, on the tree and beside an open page alike
  const want = narrow() ? shown && isOpen("changesPanel") : changesWanted();
  markColumn();
  if (want === isOpen("changesPanel")) return;
  setPanel("changesPanel", want);
  if (want) changesToFoot();
  if (!fly) return;
  measureFree();
  if (mode === "tree" && !userMovedCamera) flyTo(treeView);
}

// A fresh run (the Dev panel's start from zero): the list empties with the
// tree, in its place, and fills as the history is read again
function clearChanges() {
  logicViews.clear();
  logicChoices.clear();
  changeLogic = "";
  logicFilterKey = null;
  $("logicFilter")?.remove();
  changesKey = null;
  changeOpen = null;
  graph = { ...graph, changes: undefined, readingChanges: hasChanges() || awaitsChanges() };
  renderChanges({ fly: false });
}

// The history as the list shows it: the changes with something to show,
// before and after or in how the app behaves, and those that still may
// (ready.js). A question, a dependency bump, a change that looks the same or
// whose versions can't be opened here is left out
const changedPages = (c) => [...new Set([...(c.pages ?? []), ...(c.pagesBehind ?? []), ...Object.values(compared?.pages[c.id] ?? {}).flatMap((at) => Object.keys(at))])];
// None while a reset waits for its first graph: the ones here went with it
const listedChanges = () => (devWantsGraph() ? [] : graph.changes ?? []).filter(changeState);

// The day a change is under: "Today", "Yesterday", "Tuesday", "25 August"
const dayOf = (at) => new Date(at).toDateString();
// The day, at the right of the maker's name on the first change of each (li.dataset.day)
const dayMark = (li) => (li.dataset.day ? [el("span", "change-on", li.dataset.day)] : []);
function dayText(at, now = new Date()) {
  const d = new Date(at), days = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / DAY);
  if (days < 1) return "Today";
  if (days < 2) return "Yesterday";
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: "long" });
  return d.toLocaleDateString(undefined, { day: "numeric", month: "long", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
}
function setLogicFilter(entries) {
  let filter = $("logicFilter");
  const options = new Map();
  if (LIVE?.logic) {
    for (const entry of entries) for (const item of entry.logic ?? []) options.set(item.id, item.title);
  }
  const key = JSON.stringify([...options]);
  if (logicFilterKey === key) return;
  logicFilterKey = key;
  if (!options.has(changeLogic)) changeLogic = "";
  if (!options.size) { filter?.remove(); return; }
  if (!filter) {
    filter = el("select", "logic-filter");
    filter.id = "logicFilter";
    filter.setAttribute("aria-label", "Filter changes by behaviour");
    filter.onchange = () => { changeLogic = filter.value; renderChanges({ fly: false }); };
    const head = $("changesPanel").querySelector(".panel-head");
    head.insertBefore(filter, head.lastElementChild);
  }
  filter.replaceChildren(...[["", "All changes"], ...options].map(([value, label]) => {
    const option = el("option", null, label);
    option.value = value;
    return option;
  }));
  filter.value = changeLogic;
}
// Changes as a chat, oldest first, each under its day: the rows of both lists.
// fill draws one into its row
function chatRows(changes, fill) {
  const rows = [];
  let day = null, before = null, due = "";
  for (const c of changes) {
    // A new day: its first change names its maker again, with the day beside the name
    if (dayOf(c.at) !== day) {
      day = dayOf(c.at);
      before = null;
      due = dayText(c.at);
    }
    const li = el("li", "change");
    // In a row by the same maker: one name over them all
    li.classList.toggle("follows", c.kind === "commit" && before?.kind === "commit" && makerOf(before) === makerOf(c));
    li.dataset.day = due;
    const row = fill(li, c);
    // One still on its way is a grey shape: the day waits for the next
    if (row === li) due = "";
    rows.push(row);
    before = c;
  }
  return rows;
}
let changesDay = null, changesHere = null;
const CHANGES_NONE_HERE = "No changes to this page yet.";
// The open page the list is filtered to, past a phone (there an open page has its own sheet, page-history.js)
const changesPage = () => (!narrow() && mode === "replay" ? replay?.target.path ?? null : null);
// The change shown before and after: its card and this page's button on it lit
function markChangeShown() {
  const shown = mode === "replay" && LIVE?.visual ? replay?.change : null;
  for (const li of $("changesList").children) {
    const on = !!shown && li.dataset.id === shown.id;
    li.classList.toggle("on", on);
    for (const chip of li.querySelectorAll(".change-chip[data-path]")) {
      if (on && chip.dataset.path === shown.path) chip.setAttribute("aria-current", "true"); else chip.removeAttribute("aria-current");
    }
  }
}
function renderChanges({ fly = true } = {}) {
  const entries = listedChanges();
  setLogicFilter(entries);
  // Beside an open page, the ones that changed that page: the same list, filtered
  const here = changesPage();
  const list = (changeLogic ? entries.filter((c) => c.logic?.some((item) => item.id === changeLogic)) : entries).filter((c) => !here || shownPages(c).includes(here));
  changesDay = dayOf(Date.now());
  const { rows: soFar, older } = changesSoFar(list);
  const keyOf = (c) => `${c.id}|${c.at}|${c.label ?? c.text}|${c.landed ?? ""}|${c.uncommitted ?? ""}|${c.pages ?? ""}|${c.pagesBehind ?? ""}|${c.logic?.map((item) => item.key) ?? ""}|${changeComing(c) ? "coming" : changedPages(c).map((path) => `${changedPageState(c, path)} ${changedKind(c, path)} ${pageForChange(path)?.label}`)}|${changedLogic(c)}|${JSON.stringify([changeSaid(c), changedRules(c)])}`;
  const keys = new Map(soFar.map((c) => [c, keyOf(c)]));
  const key = [changesDay, changeLogic, here ?? "", awaitsChanges(), older, ...keys.values()].join("\n");
  const moved = here !== changesHere;
  changesHere = here;
  if (key !== changesKey) {
    changesKey = key;
    if (!list.some((c) => c.id === changeOpen)) changeOpen = null;
    $("changesHint").textContent = awaitsChanges() ? "Reading the app’s history…" : older && soFar.every(changeComing) ? "Getting your latest changes ready…" : LIVE?.visual ? "Click a page to see it before and after." : "Click a page to open it.";
    const rows = [], last = newestOpen();
    // A row that says the same stays the one on screen, with what is open
    // or in focus in it
    const was = rowsDrawn;
    rowsDrawn = new Map();
    const row = (id, says, make) => {
      const kept = was.get(id), next = kept?.says === says ? kept : { says, li: make(kept) };
      rowsDrawn.set(id, next);
      rows.push(next.li);
    };
    if (awaitsChanges()) for (let i = 0; i < COMING_ROWS; i++) row(`coming:${i}`, "", () => comingRow(`coming:${i}`, i % 2 === 0));
    let day = null, before = null, due = "";
    for (const c of [...soFar].reverse()) {
      // A new day: its first change names its maker again, with the day beside the name
      if (dayOf(c.at) !== day) {
        day = dayOf(c.at);
        before = null;
        due = dayText(c.at);
      }
      if (changeComing(c)) {
        row(c.id, "coming", () => comingRow(c.id, c.kind === "prompt"));
        before = null;
        continue;
      }
      // In a row by the same maker: one name over them all
      const follows = c.kind === "commit" && before?.kind === "commit" && makerOf(before) === makerOf(c), on = due;
      due = "";
      row(c.id, `${keys.get(c)}|${follows}|${c === last}|${on}|${here ?? ""}`, (kept) => {
        const li = el("li", "change");
        li.dataset.day = on;
        li.classList.toggle("follows", follows);
        li.classList.toggle("last", c === last);
        li.classList.toggle("arrived", kept?.says === "coming");
        return fillChange(li, c);
      });
      before = c;
    }
    if (here && !rows.length) row("none", CHANGES_NONE_HERE, () => el("li", "story-say", CHANGES_NONE_HERE));
    keepChangesPlace(() => {
      $("changesOlder").hidden = !older;
      placeRows($("changesList"), rows);
    });
    // Another page's, or the app's again: from the newest
    if (moved) changesFoot?.to({ again: true });
    renderTimeline();
  }
  markChangeShown();
  renderLastPicture();
  showChanges({ fly });
}
let rowsDrawn = new Map();
// The rows in their order, moving none that is in its place
function placeRows(list, rows) {
  const stay = new Set(rows);
  for (const li of [...list.children]) if (!stay.has(li)) li.remove();
  let at = list.firstChild;
  for (const li of rows) {
    if (li === at) at = at.nextSibling;
    else list.insertBefore(li, at);
  }
}
// Older changes come in over what is read: at the foot the list stays at its
// foot, and further up the first change in view stays where it is
function keepChangesPlace(draw) {
  const scroller = $("changesList").parentElement, top = scroller.getBoundingClientRect().top;
  const seen = (changesFoot?.at() ?? true) ? null : [...$("changesList").querySelectorAll(".change")].find((li) => li.getBoundingClientRect().bottom > top);
  const id = seen?.dataset.id, y = seen?.getBoundingClientRect().top;
  draw();
  const now = id && changeRow(id);
  if (now) scroller.scrollTop += now.getBoundingClientRect().top - y;
  changesToFoot();
}
// Midnight: "Today" is yesterday
setInterval(() => { if (changesDay && changesDay !== dayOf(Date.now())) { renderChanges({ fly: false }); renderHistory(); } }, 60e3);
// A list keeps to its foot, the newest, as a chat does, until the person
// scrolls up to read; it goes back once they scroll down to it again.
// to: at the foot, if it keeps to it (again: from now on). leave: it doesn't
function keepFoot(list) {
  const scroller = list.parentElement;
  let at = true, top = null;
  const put = () => { scroller.scrollTop = scroller.scrollHeight; top = scroller.scrollTop; };
  const to = ({ again = false } = {}) => {
    if (again) at = true;
    if (!at) return;
    put();
    requestAnimationFrame(() => { if (at) put(); });
  };
  // A scroll where the list was put (the panel changing size) is not the
  // person's: only one that moves it says where they are
  scroller.addEventListener("scroll", () => {
    if (scroller.scrollTop === top) return;
    at = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 24;
  }, { passive: true });
  // The panel grows into place as it opens, and the list as its words
  // settle in their font: the foot follows both
  const follow = new ResizeObserver(() => to());
  follow.observe(scroller);
  follow.observe(list);
  return { to, leave: () => { at = false; }, at: () => at };
}
let changesFoot = null;
const changesToFoot = () => changesFoot?.to();

// When, beside the day it is under: "5 min ago" within a day, kept current
// by when.js, else the time alone
function changeTime(c) {
  const recent = Date.now() - Date.parse(c.at) < DAY;
  const time = el("span", recent ? "change-time ago" : "change-time", recent ? agoText(c.at) : new Date(c.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }));
  if (recent) { time.dataset.at = c.at; time.dataset.bare = ""; }
  time.title = changeDate(c);
  return time;
}

const CHIPS = 3;
const UNSURE = "Some of it couldn’t be seen, so a change there may be missing here.";
// On the button of a page the change brought or took away
const CHIP_KIND = { new: "New", gone: "Removed" };
// A page it changed, as a button: a click opens it before and after
const SPLIT = '<svg viewBox="0 0 16 12" aria-hidden="true"><rect x=".75" y=".75" width="14.5" height="10.5" rx="2"/><path d="M8 .75h5.25a2 2 0 0 1 2 2v6.5a2 2 0 0 1-2 2H8z"/></svg>';
function pageChip(c, path) {
  const n = changedNode(c, path), state = changedPageState(c, path);
  if (state === "coming") {
    const chip = comingBar("coming-chip", `${64 + (hash(path) % 40)}px`);
    chip.setAttribute("aria-hidden", "true");
    return chip;
  }
  const chip = el(state === "open" ? "button" : "span", "change-chip");
  const name = el("span", "change-chip-name", n?.label ?? path);
  // A page since removed, or renamed: named, with nowhere to go
  if (state !== "open") {
    chip.append(name);
    return chip;
  }
  chip.type = "button";
  chip.dataset.path = path;
  if (LIVE?.visual) chip.innerHTML = SPLIT;
  else chip.classList.add("plain");
  chip.append(name);
  const kind = changedKind(c, path);
  if (kind) chip.append(el("span", "change-chip-kind", CHIP_KIND[kind]));
  chip.title = `${seeWords()}: ${path}`;
  chip.setAttribute("aria-label", `${n?.label ?? path}${kind ? `, ${CHANGED_WORDS.kind[kind].toLowerCase()}` : ""}: ${seeWords().toLowerCase()}`);
  // In the journey open when it is clicked, not when the list was drawn
  chip.onclick = () => openChangedPage(changedNode(c, path) ?? removedPage(c, path) ?? n, c);
  chip.onpointerenter = () => lightChangedPage(path);
  chip.onpointerleave = () => lightChangedPage(null);
  return chip;
}
function pageChips(c, open) {
  // Those on their way after those that are in
  const coming = (path) => Number(changedPageState(c, path) === "coming");
  // Where the pages only say what they all do, one of them stands for it
  const own = new Set(ownPages(c)), first = (path) => Number(!own.has(path)), box = el("div", "change-chips");
  // Beside an open page, that page's button first
  const here = changesPage(), there = (path) => Number(path !== here);
  const paths = shownPages(c).sort((a, b) => there(a) - there(b) || coming(a) - coming(b) || first(a) - first(b)), most = Math.min(CHIPS, Math.max(1, own.size));
  const shown = open || paths.length <= (own.size === paths.length ? CHIPS + 1 : 1) ? paths : paths.slice(0, most);
  for (const path of shown) box.append(pageChip(c, path));
  if (shown.length < paths.length) {
    const more = el("button", "change-chip change-more", `${paths.length - shown.length} more ${paths.length - shown.length === 1 ? "page" : "pages"}`);
    more.type = "button";
    more.onclick = () => openChange(c.id, true);
    box.append(more);
  }
  return box;
}

// One with no page to show, and an example that comes out otherwise
function logicChips(c) {
  const box = el("div", "change-chips"), chip = el("button", "change-chip plain", "Behaviour");
  chip.type = "button";
  chip.onclick = () => openChange(c.id, true);
  box.append(chip);
  return box;
}

// The last change's first page, as it is now. Today's picture is what the
// newest change left, and no older one: so only there, and never a picture
// taken before the change
function lastPicture(c) {
  const path = openPages(c)[0], n = path && changedNode(c, path), src = n && pagePeekShot(n);
  const at = n?.evidence?.find((e) => e.screenshot)?.at;
  if (!src || (at && Date.parse(at) < Date.parse(c.at))) return null;
  const box = el("button", "change-picture"), img = el("img");
  box.type = "button";
  box.dataset.src = src;
  box.setAttribute("aria-label", `${n.label}: ${seeWords().toLowerCase()}`);
  img.alt = "";
  img.decoding = "async";
  img.src = src;
  img.onerror = () => box.remove();
  box.append(img, el("span", "change-see-both", seeWords()));
  box.onclick = () => openChangedPage(changedNode(c, path) ?? n, c);
  return box;
}
// The garden took it again, or took it at all
function renderLastPicture() {
  const li = $("changesList").querySelector(".change.last"), c = newestOpen();
  if (!li || !c) return;
  const was = li.querySelector(".change-picture"), now = lastPicture(c);
  if (was?.dataset.src === now?.dataset.src) return;
  if (was) was.remove();
  if (now) li.querySelector(".change-chips").before(now);
  changesToFoot();
}

function fillChange(li, c) {
  const open = changeOpen === c.id, prompt = c.kind === "prompt";
  li.dataset.id = c.id;
  li.classList.toggle("open", open);
  li.classList.toggle("prompt", prompt);
  const head = el("button", "change-head");
  head.type = "button";
  head.title = changeDate(c);
  head.setAttribute("aria-expanded", String(open));
  head.append(el("span", prompt ? "change-label prompt-words" : "change-label", prompt ? c.text : c.label));
  // One that changed no page says so to a screen reader alone
  if (!changedPages(c).length) head.append(el("span", "sr", ". No pages changed"));
  head.onclick = () => openChange(open ? null : c.id, true);
  const from = el("p", "change-from"), card = el("div", "change-card");
  from.append(makerMark(makerOf(c)), el("b", null, makerOf(c)), ...dayMark(li));
  const foot = el("div", "change-foot"), picture = li.classList.contains("last") ? lastPicture(c) : null;
  // One whose only change is in a rule no page reaches has no button
  foot.append(shownPages(c).length ? pageChips(c, open) : changedLogic(c) ? logicChips(c) : el("div", "change-chips"), changeTime(c));
  if (!prompt) card.append(head);
  const said = open ? null : saidAtRest(c);
  if (said) card.append(said);
  const rule = open ? null : rulesInCard(c, false);
  if (rule) card.append(rule);
  if (picture) card.append(picture);
  card.append(foot);
  if (open) card.append(changeBody(c));
  li.replaceChildren(...(prompt ? [head] : []), from, card);
  return li;
}
// One open at a time
function openChange(id, focus = false) {
  const was = changeOpen;
  changeOpen = id;
  for (const x of new Set([was, id])) if (x) refillChange(x);
  if (focus) changeRow(id ?? was)?.querySelector(".change-head").focus();
}
const changeRow = (id) => [...$("changesList").children].find((x) => x.dataset.id === id);
function refillChange(id) {
  const c = graph.changes?.find((x) => x.id === id), li = changeRow(id);
  if (c && li) fillChange(li, c);
}

// The rest: its commit, the files with their lines, the code behind
function changeBody(c) {
  const body = el("div", "change-body");
  const shas = c.kind === "prompt" ? c.landed ?? [] : [c.id.slice("commit:".length)];
  const line = [...shas.map((sha) => `commit ${sha.slice(0, 7)}`), !shas.length || c.uncommitted ? "Not committed yet" : null].filter(Boolean).join(" · ");
  const who = el("p", "change-who", line);
  if (c.url) {
    const see = el("a", "change-see", "See the commit");
    see.href = c.url;
    see.target = "_blank";
    see.rel = "noopener noreferrer";
    who.append(el("span", "mid", "·"), see);
  }
  body.append(who);
  const said = saidInFull(c);
  if (said) body.append(said);
  // An example that was run is stronger than a rule that was read
  if (hasLogic(c)) body.append(logicPanel(c));
  const rules = rulesInCard(c, true);
  if (rules) body.append(rules);
  const shares = changedPages(c).map((path) => c.byPage?.[path] ?? {});
  const paths = [...new Set(shares.flatMap((s) => s.files ?? []))];
  if (paths.length) {
    body.append(el("p", "eyebrow change-eyebrow", "In the code"));
    const files = el("ul", "change-files");
    for (const file of paths) {
      const row = c.files.find((f) => f.path === file), item = el("li");
      const code = el("code");
      file.split("/").forEach((bit, i, all) => { code.append(bit + (i < all.length - 1 ? "/" : "")); if (i < all.length - 1) code.append(el("wbr")); });
      item.append(code);
      if (row) {
        const lines = el("span", "change-lines");
        lines.append(el("span", null, `+${row.added} −${row.removed}`), el("span", "sr", `${row.added} lines added, ${row.removed} removed`));
        lines.firstChild.setAttribute("aria-hidden", "true");
        item.append(lines);
      }
      files.append(item);
    }
    body.append(files);
  }
  // The pages that use what changed and have no before and after
  const alike = alikePages(c).length;
  if (alike) body.append(el("p", "change-alike", `${alike} ${alike === 1 ? "page uses" : "pages use"} this code and ${alike === 1 ? "shows" : "show"} no visible change.${unsurePages(c) ? ` ${UNSURE}` : ""}`));
  // Each part once, however many of the pages use it
  const uses = new Set(shares.flatMap((s, i) => (s.parts ?? []).map((p) => behindUses({ through: p }).replace(/^This page/, shares.length > 1 ? pageForChange(changedPages(c)[i])?.label ?? changedPages(c)[i] : "This page"))));
  if (uses.size) {
    body.append(el("p", "eyebrow change-eyebrow", "Code behind it"));
    for (const words of uses) body.append(el("p", "when-file behind-uses", words));
  }
  return body;
}

// A page the change touched, as one journey has it: the open journey's own,
// else the first journey that has the page
let pagesForChange = { graph: null, role: null, at: new Map() };
function pageForChange(path) {
  if (pagesForChange.graph !== graph || pagesForChange.role !== role) {
    const at = new Map(), order = [role, ...journeyOrder(graph.roles).map((r) => r.name)].reverse();
    const byRole = new Map(order.map((name) => [name, []]));
    for (const n of graph.nodes) if (n.type === "page") byRole.get(n.role)?.push(n);
    for (const name of new Set(order)) for (const n of byRole.get(name)) at.set(n.path, n);
    for (const n of byRole.get(role) ?? []) at.set(n.path, n);
    pagesForChange = { graph, role, at };
  }
  return pagesForChange.at.get(path) ?? null;
}
// Hovering a page in the list lights its node, in a person's view
function lightChangedPage(path) {
  if (mode !== "tree" || !model || model.empty) return;
  const n = path ? model.branches.find((b) => b.page.path === path && !b.page.absent && b.page.role === role) : null;
  setHotSection(n ?? null);
}
function openChangedPage(n, change) {
  lightChangedPage(null);
  if (narrow()) openPanel("changesPanel", false);
  if (n.role && n.role !== role) setRole(n.role);
  choose(n.id, LIVE?.visual ? { change: { id: change.id, path: n.path, role: n.role }, ...(n.removed ? { page: n } : {}) } : {});
}

// The box for the next prompt, at the foot of the list. Sending is not
// built yet: Send stays blocked and says so
function setupCompose() {
  changesFoot = keepFoot($("changesList"));
  changesToFoot();
  const form = $("changesCompose"), box = $("changesPrompt"), soon = $("changesSoon");
  const fit = () => { box.style.height = "auto"; box.style.height = `${Math.min(box.scrollHeight, 140)}px`; };
  box.addEventListener("input", fit);
  box.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    soon.classList.remove("said");
    void soon.offsetWidth;
    soon.classList.add("said");
  });
}
