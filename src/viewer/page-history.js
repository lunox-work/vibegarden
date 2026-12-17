// ---------- History: an open page's timeline, down its left ---------------------------------------
// From the change that created the page to the page as it is now, oldest at
// the top (src/page-history.mjs). It opens folded: Created, one button with
// how many changes are under it, and Live. The button opens them in place. A
// click on any shows the page before and after it (change-html.js); Live is
// the page as it is. The history isn't on the graph: a live garden is asked
// for one page's when it opens, a saved file carries them all.
// Spec: docs/specs/2026-12-16-page-history-design.md
const HISTORY_KEY = "vibegarden:history";
const HISTORY_WORDS = {
  hint: () => (LIVE?.compare ? "Click a change for before and after." : "Click a change to see its commit."),
  created: "Created", oldest: "Oldest change here", live: "Live", now: "The page as it is now",
  count: (n) => `${n} change${n === 1 ? "" : "s"}`,
  none: "No file in the app makes this page alone, so it has no history of its own.",
  gone: "This page isn’t in your app today, so it has no history here.",
  loading: "Reading its history…", failed: "The history couldn’t be read.",
};
const hasHistory = () => !!(LIVE?.history || graph.pageHistories);
// path → { file, created, changes } as read, and what is being read
const historyRead = new Map();
let historyTurn = 0, historyUnfolded = false, historyPick = null, historyChangesKey = null;
// What the panel shows: { path, data }
let historyShown = null, historyDrawn = null, historyMove = null;

// ---- Reading ----
function savedHistory(path) {
  const all = graph.pageHistories, page = all?.pages[path];
  if (!page) return { created: false, changes: [] };
  const of = (id) => all.changes.find((c) => c.id === id) ?? graph.changes?.find((c) => c.id === id);
  return { file: page.file, created: page.created, changes: page.ids.map(of).filter(Boolean) };
}
async function readPageHistory(path) {
  if (historyRead.has(path)) return historyRead.get(path);
  if (!LIVE?.history) return savedHistory(path);
  const answer = await fetch(`${LIVE.history}?${new URLSearchParams({ path })}`, { cache: "no-store" });
  if (!answer.ok) throw new Error();
  const data = await answer.json();
  historyRead.set(path, data);
  return data;
}
// A change by its id: as the open page's history has it, which knows commits
// the app's own doesn't list, else from the app's
const changeById = (id) => historyShown?.data.changes.find((c) => c.id === id) ?? graph.changes?.find((c) => c.id === id) ?? null;

// A new graph: read again where a commit or a prompt came in
function historyMoved() {
  const key = (graph.changes ?? []).map((c) => `${c.id}|${c.at}|${c.landed ?? ""}`).join();
  if (key === historyChangesKey) return;
  const first = historyChangesKey === null;
  historyChangesKey = key;
  if (first) return;
  historyRead.clear();
  renderHistory();
}

// ---- The panel ----
let historyChoice = null;
function historyWanted() {
  if (!hasHistory()) return false;
  let kept = historyChoice;
  if (!kept) try { kept = localStorage.getItem(HISTORY_KEY); } catch {}
  return kept ? kept === "open" : !medium();
}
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
  $("historyToggle").hidden = !hasHistory();
  app.toggleAttribute("data-has-history", hasHistory());
  roomForHistory();
  setPanel("historyPanel", mode === "replay" && !narrow() && historyWanted());
}
function openHistory(on) {
  if (!narrow()) {
    historyChoice = on ? "open" : "closed";
    try { localStorage.setItem(HISTORY_KEY, historyChoice); } catch {}
    roomForHistory();
  }
  openPanel("historyPanel", on);
  if (on) wantChangesShown();
}
// ---- Drawing ----
// The open page's, read if it must be. What is there stays until it is
function renderHistory() {
  const path = replay?.target.path;
  if (!path || !hasHistory()) return;
  const turn = ++historyTurn, another = historyShown?.path !== path;
  if (another) { historyShown = null; historyUnfolded = false; historyPick = null; }
  const show = (data) => {
    if (turn !== historyTurn || replay?.target.path !== path) return;
    historyShown = { path, data };
    drawHistory(another);
    wantChangesShown();
  };
  if (historyRead.has(path)) { show(historyRead.get(path)); return; }
  if (!LIVE?.history) { show(savedHistory(path)); return; }
  // One that is there at once never says it is being read
  const slow = another ? setTimeout(() => { if (turn === historyTurn) sayHistory(HISTORY_WORDS.loading); }, 180) : null;
  readPageHistory(path).then(show, () => {
    if (turn === historyTurn && another) sayHistory(HISTORY_WORDS.failed, true);
  }).finally(() => clearTimeout(slow));
}
function sayHistory(words, again = false) {
  historyDrawn = null;
  const line = el("p", "story-say", words);
  $("story").replaceChildren(line);
  if (!again) return;
  const retry = el("button", "copy mend-b", "Try again");
  retry.type = "button";
  retry.onclick = () => renderHistory();
  $("story").append(retry);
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
const storyDay = (c, year) => new Date(c.at).toLocaleDateString(undefined, { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) });

// One change, or Live (null). end: a line over it, Created or Live
function storyRow(c, { end = null, tag = "li" } = {}) {
  const row = el(tag, `story-row${end ? " story-end" : ""}${c ? "" : " story-live"}`);
  row.dataset.id = c?.id ?? "";
  const item = el("button", "story-item"), dot = el("span", "story-dot");
  item.type = "button";
  dot.setAttribute("aria-hidden", "true");
  item.append(dot);
  if (end) item.append(el("span", "story-name", end));
  const meta = el("span", "story-meta");
  if (c) {
    item.append(el("span", "story-title", storyTitle(c, end === HISTORY_WORDS.created)));
    const said = [makerOf(c), c.uncommitted && !c.landed?.length ? "Not committed yet" : storyDay(c, !!end), storyWhere(c)].filter(Boolean);
    said.forEach((words, i) => { if (i) meta.append(el("span", "mid", " · ")); meta.append(words); });
    item.title = changeDate(c);
  } else {
    const last = historyShown.data.changes.at(-1);
    item.append(el("span", "story-title", HISTORY_WORDS.now));
    if (last) { const ago = el("span", "ago", changedText(last)); ago.dataset.at = last.at; meta.append(ago); }
  }
  if (meta.childNodes.length) item.append(meta);
  item.onclick = () => pickChange(c);
  row.append(item);
  return row;
}
// The changes between Created and Live, under their months
function storyRows(changes) {
  const rows = [];
  let month = null;
  for (const c of changes) {
    const at = new Date(c.at), of = `${at.getFullYear()}-${at.getMonth()}`;
    if (of !== month) {
      month = of;
      const li = el("li", "story-month");
      li.append(el("h3", null, at.toLocaleDateString(undefined, { month: "long", year: "numeric" })));
      rows.push(li);
    }
    rows.push(storyRow(c));
  }
  return rows;
}
const storyMiddle = () => historyShown?.data.changes.slice(1) ?? [];
function drawHistory(fresh) {
  const { path, data } = historyShown, story = $("story");
  $("historyHint").textContent = data.changes.length ? HISTORY_WORDS.hint() : "";
  const picked = storyPicked(), middle = storyMiddle();
  // A change picked elsewhere (from Changes) is shown where it stands
  if (picked && middle.some((c) => c.id === picked)) historyUnfolded = true;
  const key = JSON.stringify([path, data.created, data.changes.map((c) => [c.id, c.at, c.uncommitted])]);
  if (key === historyDrawn) { foldHistory(historyUnfolded, { still: true }); markHistory({ follow: true }); return; }
  historyDrawn = key;
  historyMove?.cancel();
  const list = story.querySelector(".story-list"), at = fresh ? 0 : list?.scrollTop ?? 0;
  if (!data.changes.length) {
    story.replaceChildren(el("p", "story-say", replay?.target.removed ? HISTORY_WORDS.gone : HISTORY_WORDS.none));
  } else {
    const parts = [storyRow(data.changes[0], { tag: "div", end: data.created ? HISTORY_WORDS.created : HISTORY_WORDS.oldest })];
    if (middle.length) {
      const fold = el("button", "story-fold"), buds = el("span", "story-buds"), rows = el("ol", "story-list");
      fold.type = "button";
      buds.setAttribute("aria-hidden", "true");
      buds.append(el("i"), el("i"), el("i"));
      rows.id = "storyList";
      rows.classList.toggle("long", middle.length > 300);
      fold.setAttribute("aria-controls", "storyList");
      fold.append(buds, el("span", "story-count", HISTORY_WORDS.count(middle.length)));
      fold.onclick = () => foldHistory(!historyUnfolded);
      parts.push(fold, rows);
    }
    parts.push(storyRow(null, { tag: "div", end: HISTORY_WORDS.live }));
    story.replaceChildren(...parts);
  }
  story.classList.toggle("arriving", fresh);
  foldHistory(historyUnfolded, { still: true });
  const now = story.querySelector(".story-list");
  if (now) now.scrollTop = at;
  markHistory({ follow: true });
}

// ---- Folding ----
// The end it comes to is the style sheet's, so a move cut short or never run
// (reduced motion, a hidden tab) leaves it right. The height moves only as far
// as there is room, and only the rows in view come in
function foldHistory(open, { still = false } = {}) {
  const story = $("story"), list = story.querySelector(".story-list"), fold = story.querySelector(".story-fold");
  historyUnfolded = open;
  if (!list) return;
  const was = list.getBoundingClientRect().height;
  historyMove?.cancel();
  if (open && !list.childElementCount) list.append(...storyRows(storyMiddle()));
  story.classList.toggle("unfolded", open);
  list.inert = !open;
  fold.setAttribute("aria-expanded", String(open));
  if (open) markHistory();
  if (still || reduceMotion || document.hidden || typeof list.animate !== "function") return;
  const room = open ? list.offsetHeight : 0, easing = "cubic-bezier(.32,.72,0,1)";
  list.classList.add("moving");
  const move = historyMove = list.animate([{ height: `${was}px`, visibility: "visible" }, { height: `${room}px`, visibility: "visible" }], { duration: open ? 460 : 320, easing });
  const settle = () => { if (historyMove !== move) return; historyMove = null; list.classList.remove("moving"); };
  move.onfinish = settle;
  move.oncancel = settle;
  if (!open) return;
  const top = list.getBoundingClientRect().top + room;
  [...list.children].slice(0, 24).filter((row) => row.getBoundingClientRect().top < top).forEach((row, i) => {
    row.animate([{ opacity: 0, transform: "translateY(-8px)" }, { opacity: 1, transform: "none" }], { duration: 300, delay: 40 + i * 24, easing: "cubic-bezier(.23,1,.32,1)", fill: "backwards" });
  });
}

// ---- The one shown ----
const storyPicked = () => (LIVE?.compare ? replay?.change?.id : historyPick) ?? null;
// Its commit, its lines, and where it is on the web
function storyMore(c) {
  const more = el("p", "story-more"), shas = c.kind === "prompt" ? c.landed ?? [] : [c.id.slice("commit:".length)];
  // The page's share, its names from the app's folder; the change's from the repository's
  const on = shareOf(c).files ?? [], files = c.files.filter((f) => on.some((file) => f.path === file || f.path.endsWith(`/${file}`)));
  const sum = (k) => files.reduce((n, f) => n + f[k], 0);
  if (shas.length) more.append(el("code", null, shas[0].slice(0, 7)));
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
  return more.childNodes.length ? more : null;
}
// follow: brought into view, in the middle for one picked elsewhere (jump)
function markHistory({ follow = false, jump = true } = {}) {
  const story = $("story"), id = storyPicked() ?? "";
  if (!historyShown) return;
  for (const row of story.querySelectorAll(".story-row")) {
    const on = row.dataset.id === id, item = row.firstElementChild;
    row.classList.toggle("on", on);
    if (on === item.hasAttribute("aria-current")) continue;
    if (!on) { item.removeAttribute("aria-current"); row.querySelector(".story-more")?.remove(); continue; }
    item.setAttribute("aria-current", "true");
    const c = id && historyShown.data.changes.find((x) => x.id === id), more = c && storyMore(c);
    if (more) row.append(more);
  }
  if (!follow) return;
  const list = story.querySelector(".story-list"), row = list?.querySelector('.story-item[aria-current]')?.parentElement;
  if (!row || !historyUnfolded) return;
  // Clear of the month at the top and the fade at the foot
  const top = row.offsetTop - 34, bottom = row.offsetTop + row.offsetHeight + 24, { scrollTop, clientHeight } = list;
  if (top >= scrollTop && bottom <= scrollTop + clientHeight) return;
  const to = jump ? top - (clientHeight - row.offsetHeight) / 2 : top < scrollTop ? top : bottom - clientHeight;
  list.scrollTo({ top: to, behavior: jump || reduceMotion ? "auto" : "smooth" });
}
// Before and after a change, in the page's own frame; null: the page as it is
function pickChange(c) {
  if (!replay || (storyPicked() ?? null) === (c?.id ?? null)) return;
  if (narrow()) openPanel("historyPanel", false);
  if (!LIVE?.compare) { historyPick = c?.id ?? null; markHistory(); return; }
  const { target } = replay;
  replay.change = c ? { id: c.id, path: target.path, role: target.role } : null;
  renderSnapshot();
  markHistory();
  // Once its commit has opened out under it
  clearTimeout(pickChange.after);
  pickChange.after = setTimeout(() => markHistory({ follow: true, jump: false }), reduceMotion ? 0 : 280);
  $("view").firstElementChild?.classList.add("fade-in");
}
function setupHistory() {
  $("story").addEventListener("keydown", (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || e.metaKey || e.ctrlKey || e.altKey) return;
    const stops = [...$("story").querySelectorAll(".story-item, .story-fold")].filter((b) => !b.closest("[inert]"));
    const next = stops[stops.indexOf(document.activeElement) + step];
    if (!next || !stops.includes(document.activeElement)) return;
    e.preventDefault();
    next.focus();
  });
  historyMoved();
  placeHistory();
}
