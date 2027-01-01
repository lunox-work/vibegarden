// ---------- An open page's changes, down its left ------------------------------------------------
// Changes (changes.js) filtered to the page that is open: the same list in
// the same place, under the same days, from the change that made the page
// to the newest at the foot. What differs is what a click is for. Every one
// is about this page, so a card is one button, and shows the page before and
// after it (visual.js). Where Changes has the box for a prompt, this has
// Live, the page as it is. Timeline, over the list, draws the same changes
// as nodes on a stem, a line or two each. The page's history goes further back than Changes
// (src/page-history.mjs), and isn't on the graph: a live garden is asked for
// one page's when it opens, a saved file carries them all.
// Spec: docs/specs/2026-12-17-one-list-design.md
const HISTORY_WORDS = {
  title: (name) => `Changes to ${name}`,
  hint: () => (LIVE?.visual ? "Click a change to see it before and after." : "Click a change to see its commit."),
  // n: how many after the first
  since: (day, n, created) => (!n ? `${created ? "Created" : "1 change, from"} ${day}` : created ? `${n} change${n === 1 ? "" : "s"} since ${day}` : `${n + 1} changes, from ${day}`),
  top: "Go to the oldest", both: "Before and after", created: "Created", oldest: "Oldest change here", live: "Live", now: "The page as it is now",
  none: "No file in the app makes this page alone, so it has no changes of its own.",
  // It has a file, and none of the changes listed touched it
  unlisted: "No changes to this page among the ones shown.",
  gone: "This page isn’t in your app today, so it has no changes here.",
  loading: "Reading its changes…", failed: "Its changes couldn’t be read.",
};
const hasHistory = () => !!(LIVE?.history || graph.pageHistories);
// path → { file, created, changes } as read, and what is being read. Read
// again from nothing when the app's history moves (historyAge): an answer
// asked for before that is never kept
const historyRead = new Map();
let historyAge = 0;
let historyTurn = 0, historyPick = null, historyChangesKey = null;
// What the panel shows: { path, data }
let historyShown = null, historyDrawn = null, historyFoot = null;

// ---- Reading ----
function savedHistory(path) {
  const all = graph.pageHistories, page = all?.pages[path];
  if (!page) return { created: false, changes: [] };
  const of = (id) => all.changes.find((c) => c.id === id) ?? everyChange().find((c) => c.id === id);
  return { file: page.file, created: page.created, changes: page.ids.map(of).filter(Boolean) };
}
async function readPageHistory(path) {
  if (historyRead.has(path)) return historyRead.get(path);
  if (!LIVE?.history) return savedHistory(path);
  const age = historyAge;
  // One the host doesn't answer in LIVE.waits.pageHistory is let go of (askJson)
  const data = await askJson(`${LIVE.history}?${new URLSearchParams({ path })}`, { cache: "no-store" }, LIVE.waits?.pageHistory ?? 20000);
  if (age === historyAge) historyRead.set(path, data);
  return data;
}
// A change by its id: the app's own, so it reads the same from either list,
// else as the open page's history has it, which knows commits the app's doesn't
const changeById = (id) => everyChange().find((c) => c.id === id) ?? historyShown?.data.changes.find((c) => c.id === id) ?? foundOf(id) ?? (changesHeld.branch?.row.id === id ? changesHeld.branch.row : null);

// The open page's history with those of the app's changes the host can't know
// are this page's. It picks them by what their code reaches (historyBody,
// src/host/core.mjs), so a page since removed has none of its own: one that a
// comparison or a rule found on this page is added, and the one open now, so a
// change whose card has a button for the page is in the page's list
function pageStory() {
  const { path, data } = historyShown;
  if (!LIVE?.visual) return data;
  const has = new Set(data.changes.map((c) => c.id));
  const more = allChanges().filter((c) => !has.has(c.id) && (changeOnPage(c, path) || journeysSaying(c, path, ["ready", "rule", ...KINDS]).length || changedRules(c).some((rule) => rule.pages?.includes(path))));
  if (!more.length) return data;
  const changes = [...data.changes, ...more].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return { ...data, changes, created: data.created && changes[0] === data.changes[0] };
}
// The change whose before and after of this page is on screen
const changeIsOpen = (c, path) => mode === "replay" && replay?.target.path === path && replay.change?.id === c.id;
// The same, or of what steps lead to on it (steppedPath, ready.js)
const changeOnPage = (c, path) => changeIsOpen(c, steppedOn(replay?.target.path) === path ? replay.target.path : path);
// Why an open page's list is empty
const noStoryWords = () => (replay?.target.removed && !steppedPath(replay.target.path) ? HISTORY_WORDS.gone : historyShown && !(historyShown.data.file && LIVE?.history) ? HISTORY_WORDS.none : HISTORY_WORDS.unlisted);

// The app's changes moved (a new graph, a new head: changes.js): read again
// where a commit or a prompt came in
function historyMoved() {
  // An open before and after of a change the lists know only now (visual.js)
  changedByAgain();
  const key = allChanges().map((c) => `${c.id}|${c.at}|${c.landed ?? ""}`).join();
  if (key === historyChangesKey) return;
  const first = historyChangesKey === null;
  historyChangesKey = key;
  if (first) return;
  historyRead.clear();
  historyAge++;
  renderHistory();
}

// ---- The panel ----
// Open or closed as Changes is: it is the same list
// On a phone alone: past one, the column keeps Changes, filtered to the page (changes.js)
const historyWanted = () => narrow() && hasHistory() && changesWanted();
// The room beside the page, before it is measured (setMode in panels.js)
function roomForHistory() {
  const on = historyWanted();
  if (on === app.hasAttribute("data-history")) return;
  app.toggleAttribute("data-history", on);
  if (mode !== "replay" || reduceMotion) return;
  app.setAttribute("data-making-room", "");
  clearTimeout(roomForHistory.after);
  roomForHistory.after = setTimeout(() => app.removeAttribute("data-making-room"), 480);
}
function placeHistory() {
  // A change looked through is of no page: the app's own list is the one beside it
  const its = hasHistory() && !inChange();
  $("historyToggle").hidden = !its;
  app.toggleAttribute("data-has-history", its);
  roomForHistory();
  setPanel("historyPanel", mode === "replay" && !narrow() && historyWanted());
}
function openHistory(on) {
  if (!narrow()) { chooseChanges(on); roomForHistory(); }
  openPanel("historyPanel", on);
}
// ---- Drawing ----
// The open page's, read if it must be. What is there stays until it is
function renderHistory() {
  const path = steppedOn(replay?.target.path);
  if (!path || !hasHistory()) return;
  const turn = ++historyTurn, another = historyShown?.path !== path;
  $("historyTitle").textContent = $("historyTitle").title = HISTORY_WORDS.title(replay.target.label ?? path);
  if (another) { historyShown = null; historyPick = null; }
  const show = (data) => {
    if (turn !== historyTurn || steppedOn(replay?.target.path) !== path) return;
    historyShown = { path, data };
    drawHistory(another);
    // Past a phone the column is the list of it (pageChanges, changes.js)
    renderChanges({ fly: false, place: false });
    // An open before and after of a change only this history knows (visual.js)
    changedByAgain();
  };
  if (historyRead.has(path)) { show(historyRead.get(path)); return; }
  if (!LIVE?.history) { show(savedHistory(path)); return; }
  // One that is there at once never says it is being read
  const slow = another ? setTimeout(() => { if (turn === historyTurn) sayHistory(HISTORY_WORDS.loading); }, 180) : null;
  // One that took too long says so; any other failure, that they couldn't be read
  readPageHistory(path).then(show, (error) => {
    if (turn === historyTurn && another) sayHistory(error?.message === LATE_WORDS ? LATE_WORDS : HISTORY_WORDS.failed, true);
  }).finally(() => clearTimeout(slow));
}
// A line where the changes would be
function sayHistory(words, again = false) {
  historyDrawn = null;
  $("historyHint").textContent = "";
  $("historyBar").hidden = true;
  const li = el("li", "story-say", words);
  if (again) {
    const retry = el("button", "copy mend-b", "Try again");
    retry.type = "button";
    retry.onclick = () => renderHistory();
    li.append(retry);
  }
  $("historyList").replaceChildren(li);
  $("historyLive").replaceChildren(liveRow());
  markHistory();
}

const fileName = (path) => { const bits = path.split("/"), name = bits.pop().replace(/\.[^.]+$/, ""); return /^(?:index|page)$/i.test(name) && bits.length ? bits.pop() : name; };
const namesOf = (files) => (files.length > 2 ? `${fileName(files[0])} and ${files.length - 1} more` : files.map(fileName).join(" and "));
const shareOf = (c) => c.byPage?.[historyShown.path] ?? {};
// What it says it did, or where git's words say nothing, what it changed
function storyTitle(c, created) {
  if (c.kind === "prompt") return c.text;
  if (c.labelFrom !== "files") return c.label;
  return created ? "Added the page" : shareOf(c).files?.length ? `Changed ${namesOf(shareOf(c).files)}` : "Changed the code behind it";
}
// Where, when it wasn't the page's own file
function storyWhere(c) {
  const { files = [], parts = [] } = shareOf(c);
  if (files.includes(historyShown.data.file)) return null;
  if (files.length) return c.labelFrom === "files" ? null : `in ${namesOf(files)}`;
  return parts.length ? `in the ${parts[0].name} ${parts[0].kind === "table" ? "table" : "function"}` : null;
}
// The page's changes to draw, oldest first, as Changes has them: those with
// something to show, and back from the newest to the first few on their way.
// Where it was made stays, at the top; and a prompt, the person's own words
function storyChanges(changes) {
  const made = historyShown && pageStory().created ? changes[0] : null;
  const shown = changes.filter((c) => c === made || changeOnPage(c, historyShown.path) || c.kind === "prompt" || storyState(c) !== null);
  // Every one that is in, and the newest few still on their way (changesSoFar)
  let coming = 0;
  return [...shown].reverse().filter((c) => c === made || storyState(c) !== "coming" || ++coming <= COMING_ROWS).reverse();
}
// The row's one item: a button, unless the host found nothing to show before
// and after (ready.js): then words alone
function storyItem(c) {
  const open = storyState(c) === "open", item = el(open ? "button" : "div", open ? "story-item" : "story-item still");
  if (open) { item.type = "button"; item.onclick = () => pickChange(c); }
  item.title = LIVE?.visual && open ? seeWords() : changeDate(c);
  return { item, open: open && !!LIVE?.visual };
}
// A change, all of it one button: who, what it says, where, and when, as a
// card in Changes has them. Before and after is the mark its page buttons have
function storyChange(li, c) {
  const story = pageStory(), made = story.created && c === story.changes[0], prompt = c.kind === "prompt";
  // On its way: its shape in grey (ready.js)
  if (!made && storyState(c) === "coming") return comingRow(c.id, prompt);
  li.classList.add("story-row");
  li.classList.toggle("prompt", prompt);
  li.dataset.id = c.id;
  const { item, open } = storyItem(c), from = el("span", "change-from"), card = el("span", "change-card"), foot = el("span", "change-foot"), where = el("span", "story-where");
  const words = el("span", prompt ? "change-label prompt-words" : "change-label", storyTitle(c, made));
  from.append(makerMark(makerOf(c)), el("b", null, makerOf(c)), ...dayMark(li));
  if (made) card.append(el("span", "story-name", HISTORY_WORDS.created));
  if (!prompt) card.append(words);
  if (open) { const see = el("span", "change-chip story-see"); see.innerHTML = VISUAL; where.append(see); }
  const said = storyWhere(c) ?? (open ? HISTORY_WORDS.both : null);
  if (said) where.append(el("span", "story-in", said));
  foot.append(where, changeTime(c));
  card.append(foot);
  item.append(...(prompt ? [words] : []), from, card);
  li.append(item);
  return li;
}

// ---- As a timeline ----
// The same changes to run an eye down: each a node on a stem, filled for a
// prompt, with its words, who and the day, under their months. The stem runs
// from the first into Live, at the foot
const TIMELINE_KEY = "vibegarden:timeline";
let timelineChoice = null;
function timelineWanted() {
  // Past a phone the timeline is a panel of its own (shell.js)
  if (!narrow()) return false;
  if (timelineChoice === null) try { timelineChoice = localStorage.getItem(TIMELINE_KEY) === "on"; } catch { timelineChoice = false; }
  return timelineChoice;
}
function storyNode(c) {
  const story = pageStory(), first = c === story.changes[0], made = first && story.created;
  // On its way: its place on the stem, in grey
  if (!made && storyState(c) === "coming") {
    const li = el("li", "story-node story-coming"), item = el("div", "story-item still"), dot = el("span", "story-dot"), h = hash(c.id);
    li.setAttribute("aria-hidden", "true");
    item.append(dot, comingBar("coming-line", `${58 + (h % 30)}%`), comingBar("coming-line", `${30 + (h % 22)}%`));
    li.append(item);
    return li;
  }
  const li = el("li", "story-row story-node"), { item } = storyItem(c), dot = el("span", "story-dot"), meta = el("span", "story-meta");
  li.classList.toggle("prompt", c.kind === "prompt");
  dot.setAttribute("aria-hidden", "true");
  item.append(dot);
  li.dataset.id = c.id;
  if (first) item.append(el("span", "story-name", made ? HISTORY_WORDS.created : HISTORY_WORDS.oldest));
  const day = new Date(c.at).toLocaleDateString(undefined, { day: "numeric", month: "short", ...(first ? { year: "numeric" } : {}) });
  [makerOf(c), day, storyWhere(c)].filter(Boolean).forEach((words, i) => { if (i) meta.append(el("span", "mid", " · ")); meta.append(words); });
  item.append(el("span", "story-title", storyTitle(c, made)), meta);
  li.append(item);
  return li;
}
function storyNodes(changes, node = storyNode) {
  const rows = [];
  let month = null;
  changes.forEach((c, i) => {
    const at = new Date(c.at), of = `${at.getFullYear()}-${at.getMonth()}`;
    // The first says its own date
    if (i && of !== month) {
      month = of;
      const li = el("li", "story-month");
      li.append(el("h3", null, at.toLocaleDateString(undefined, { month: "long", year: "numeric" })));
      rows.push(li);
    }
    rows.push(node(c));
  });
  return rows;
}
// From one to the other: what the person was looking at stays where it is, and
// the rest closes up on it, or opens out from it
function showTimeline(on) {
  if (on === timelineWanted()) return;
  timelineChoice = on;
  try { localStorage.setItem(TIMELINE_KEY, on ? "on" : "off"); } catch {}
  if (!historyShown) { markTimeline(); return; }
  const list = $("historyList"), scroller = list.parentElement, high = scroller.clientHeight;
  const rows = () => [...list.querySelectorAll(".story-row")], top = (row) => row.offsetTop - scroller.scrollTop;
  const was = new Map(rows().map((row) => [row.dataset.id, { y: top(row), h: row.offsetHeight, on: row.classList.contains("on") }]).filter(([, { y, h }]) => y + h > 0 && y < high));
  const whole = [...was].filter(([, { y, h }]) => y >= 34 && y + h <= high);
  const held = [...was].find(([, r]) => r.on) ?? (historyFoot.at() ? null : whole[0] ?? [...was][0]);
  drawHistory(false, { follow: false });
  const row = held && rows().find((r) => r.dataset.id === held[0]);
  if (row) {
    historyFoot.leave();
    // Clear of the heading over it. Again once the rows round it are laid out
    const put = () => { scroller.scrollTop = row.offsetTop - clamp(held[1].y, 40, Math.max(40, high - row.offsetHeight - 12)); };
    put();
    requestAnimationFrame(put);
  } else historyFoot.to({ again: true });
  if (reduceMotion) return;
  for (const r of rows()) {
    const y = top(r);
    if (y > high) break;
    if (y + r.offsetHeight < 0) continue;
    const before = was.get(r.dataset.id), by = before ? clamp(before.y - y, -high, high) : 0;
    r.animate([{ opacity: before ? .25 : 0, transform: `translateY(${by}px)` }, { opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(.32,.72,0,1)" });
  }
}
function markTimeline() {
  const on = timelineWanted();
  $("historyPanel").classList.toggle("as-timeline", on);
  $("historyTimeline").setAttribute("aria-pressed", String(on));
}
// The page as it is, at the foot whatever the list is scrolled to
function liveRow() {
  const row = el("div", "story-row story-live"), item = el("button", "story-item"), last = historyShown && pageStory().changes.at(-1);
  row.dataset.id = "";
  item.type = "button";
  // With the app down nothing here is live: the row is the saved picture's
  item.append(el("span", "story-name", !appDown ? HISTORY_WORDS.live : replay && shotOf(replay.target) ? SAVED_WORDS.name : SAVED_WORDS.none));
  if (last) { const ago = el("span", "story-meta ago", changedText(last)); ago.dataset.at = last.at; item.append(ago); }
  item.append(el("span", "story-title", appDown ? SAVED_WORDS.now : HISTORY_WORDS.now));
  row.classList.toggle("app-down", appDown);
  item.onclick = () => pickChange(null);
  row.append(item);
  return row;
}
function drawHistory(fresh, { follow = true } = {}) {
  const { path } = historyShown, data = pageStory(), changes = storyChanges(data.changes), list = $("historyList"), since = $("historySince"), timeline = timelineWanted();
  const key = JSON.stringify([path, timeline, data.created, dayOf(Date.now()), changes.map((c) => [c.id, c.at, c.uncommitted, storyState(c)])]);
  if (key !== historyDrawn) {
    if (!changes.length) sayHistory(noStoryWords());
    else {
      $("historyHint").textContent = HISTORY_WORDS.hint();
      $("historyBar").hidden = false;
      // The page's whole history, those left out included
      since.disabled = data.changes.length < 2;
      const day = new Date(data.changes[0].at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
      since.firstElementChild.textContent = HISTORY_WORDS.since(day, data.changes.length - 1, data.created);
      list.classList.toggle("long", changes.length > 300);
      list.replaceChildren(...(timeline ? storyNodes(changes) : chatRows(changes, storyChange)));
      $("historyLive").replaceChildren(liveRow());
    }
    historyDrawn = key;
  }
  list.classList.toggle("arriving", fresh);
  markTimeline();
  historyFoot.to({ again: fresh });
  renderTimeline();
  markHistory({ follow });
}

// ---- The one shown ----
const storyPicked = () => (LIVE?.visual ? replay?.change?.id : historyPick) ?? null;
// Its commit, its lines, and where it is on the web
function storyMore(c) {
  const more = el("p", "story-more change-who"), shas = c.kind === "commit" ? [c.id.slice("commit:".length)] : c.landed ?? [];
  // The page's share, its names from the app's folder; the change's from the repository's
  const on = shareOf(c).files ?? [], files = c.files.filter((f) => on.some((file) => f.path === file || f.path.endsWith(`/${file}`)));
  const sum = (k) => files.reduce((n, f) => n + f[k], 0);
  more.append(el("span", null, shas.length ? `commit ${shas[0].slice(0, 7)}` : "Not committed yet"));
  if (files.length) {
    const lines = el("span", "change-lines", `+${sum("added")} −${sum("removed")}`);
    lines.title = files.map((f) => f.path).join("\n");
    more.append(lines);
  }
  if (c.url) {
    const see = el("a", "change-see", "See the commit");
    Object.assign(see, { href: c.url, target: "_blank", rel: "noopener noreferrer" });
    more.append(see);
  }
  return more;
}
// follow: brought into view, in the middle for one picked elsewhere (jump)
function markHistory({ follow = false, jump = true } = {}) {
  const id = storyPicked() ?? "";
  for (const row of $("historyPanel").querySelectorAll(".story-row")) {
    const on = row.dataset.id === id, item = row.firstElementChild;
    row.classList.toggle("on", on);
    if (on === item.hasAttribute("aria-current")) continue;
    if (!on) { item.removeAttribute("aria-current"); row.querySelector(".story-more")?.remove(); continue; }
    item.setAttribute("aria-current", "true");
    const c = id && historyShown && pageStory().changes.find((x) => x.id === id);
    if (c) row.append(storyMore(c));
  }
  markTimelineRows();
  const list = $("historyList"), row = list.querySelector(".story-row.on"), scroller = list.parentElement;
  if (!follow || !row) return;
  // Clear of the day at the top
  const frame = scroller.getBoundingClientRect(), at = row.getBoundingClientRect(), above = at.top - 48 - frame.top, below = at.bottom + 12 - frame.bottom;
  if (above >= 0 && below <= 0) return;
  historyFoot.leave();
  const by = jump ? at.top + at.height / 2 - (frame.top + frame.height / 2) : above < 0 ? above : below;
  scroller.scrollBy({ top: by, behavior: jump || reduceMotion ? "auto" : "smooth" });
}
// Before and after a change, in the page's own frame; null: the page as it is
function pickChange(c) {
  if (!replay || (storyPicked() ?? null) === (c?.id ?? null)) return;
  if (narrow()) openPanel("historyPanel", false);
  if (!LIVE?.visual) { historyPick = c?.id ?? null; markHistory(); return; }
  const { target } = replay, was = inChange();
  replay.change = c ? { id: c.id, path: target.path, role: target.role } : null;
  // The address says which, so a reload comes back to it (address.js)
  noteAddress();
  renderSnapshot();
  // Out of a change looked through, the list is this page's
  if (was) { placeHistory(); renderChanges({ fly: false }); }
  markHistory();
  markChangeShown();
  // Once its commit has opened out under it
  clearTimeout(pickChange.after);
  pickChange.after = setTimeout(() => markHistory({ follow: true, jump: false }), reduceMotion ? 0 : 280);
}
function setupHistory() {
  const panel = $("historyPanel"), since = $("historySince"), list = $("historyList");
  historyFoot = keepFoot(list);
  since.title = HISTORY_WORDS.top;
  $("historyTimeline").onclick = () => showTimeline(!timelineWanted());
  markTimeline();
  since.onclick = () => {
    historyFoot.leave();
    list.parentElement.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
    list.querySelector("button.story-item")?.focus({ preventScroll: true });
  };
  panel.addEventListener("keydown", (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || e.metaKey || e.ctrlKey || e.altKey) return;
    const stops = [...panel.querySelectorAll("button.story-item")], at = stops.indexOf(document.activeElement);
    if (at < 0 || !stops[at + step]) return;
    e.preventDefault();
    stops[at + step].focus();
  });
  historyMoved();
  placeHistory();
}
