// ---------- The shell's bar, over the column ----------------------------------------------------
// Past a phone the column has a bar over it (viewer.css, "The shell"): the
// app's name and whose view is open, a button that opens what the app is,
// when it began and the users to see it as, each in their coat; at its
// right the timeline and the column's own button. The timeline is the changes
// to run an eye down, each a node on a stem under its month (page-history.js
// draws an open page's the same way), in a panel of its own laid over the
// column: the app's on the tree, the open page's on a page. The column folds
// away to give the garden the width, and the bar stays to bring it back.
// Spec: docs/specs/2026-12-18-shell-design.md
const SHELL_WORDS = {
  timeline: "Timeline", timelineOf: (name) => `Timeline of ${name}`, none: "No changes to show yet.",
  hide: "Hide changes", show: "Show changes",
  pages: (n) => `${n} ${n === 1 ? "page" : "pages"}`, since: (day) => `First commit ${day}`,
  as: "See the app as", signin: "Sign in", blocked: "Couldn’t get in",
};

// ---- The column, folded away and back ----
function markColumn() {
  const on = changesWanted(), btn = $("columnToggle");
  app.toggleAttribute("data-column-closed", !narrow() && !on);
  btn.setAttribute("aria-expanded", String(on));
  btn.title = on ? SHELL_WORDS.hide : SHELL_WORDS.show;
  btn.setAttribute("aria-label", btn.title);
  placeHead();
}
// Folded away, the bar's left part is as wide as the name and its buttons,
// and what follows it in the bar moves up beside it. The name slides along as
// the way back comes in (--bar-lead): the width is the one it comes to rest at
function placeHead() {
  const closed = app.hasAttribute("data-column-closed"), was = app.style.getPropertyValue("--head"), bar = $("topbar");
  let head = "";
  if (closed) {
    const css = getComputedStyle(bar), rest = bar.getBoundingClientRect().width - parseFloat(css.paddingLeft) + parseFloat(css.getPropertyValue("--bar-lead"));
    head = `${Math.ceil(Math.min(rest, parseFloat(css.maxWidth) || Infinity) - .01)}px`;
  }
  if (head === was) return false;
  if (head) app.style.setProperty("--head", head); else app.style.removeProperty("--head");
  return true;
}
function setColumn(on) {
  chooseChanges(on);
  placeHistory();
  placeChanges({ fly: false });
  measureFree();
  if (mode === "tree" && !userMovedCamera) flyTo(treeView);
  // The tree goes with its button, beside the page's title, wherever that starts
  if (mode === "replay") { camAnim = null; Object.assign(cam, placeTreeDock()); treeNeedsPaint = true; }
}

// ---- The timeline, in its own panel ----
const timelineOpen = () => !$("timelinePanel").hidden;
// An open page's, once it is read; else the app's
const timelineOfPage = () => (mode === "replay" && !inChange() && hasHistory() && historyShown?.path === steppedOn(replay?.target.path) ? historyShown : null);
// One of the app's changes: its words, who and the day, and how many pages.
// A click opens the pages it changed, before and after
function appNode(c) {
  const pages = openPages(c), open = pages.length > 0 && opensNow(c);
  const li = el("li", "story-row story-node"), item = el(open ? "button" : "div", open ? "story-item" : "story-item still"), dot = el("span", "story-dot"), meta = el("span", "story-meta");
  li.classList.toggle("prompt", c.kind === "prompt");
  li.dataset.id = c.id;
  dot.setAttribute("aria-hidden", "true");
  const day = new Date(c.at).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  [makerOf(c), day, open ? SHELL_WORDS.pages(pages.length) : null].filter(Boolean).forEach((words, i) => { if (i) meta.append(el("span", "mid", " · ")); meta.append(words); });
  item.append(dot, el("span", "story-title", c.kind === "prompt" ? c.text : c.label), meta);
  if (open) {
    item.type = "button";
    item.title = seeWords();
    item.onclick = () => { if (LIVE?.visual) { openWhole(c); return; } const n = changedNode(c, pages[0]) ?? removedPage(c, pages[0]); if (n) openChangedPage(n, c); };
  }
  li.append(item);
  return li;
}
let timelineDrawn = null;
function renderTimeline() {
  if (!timelineOpen()) return;
  const page = timelineOfPage(), list = $("timelineList");
  const changes = page ? storyChanges(pageStory().changes).filter((c) => storyState(c) !== "coming") : [...settledChanges()].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  $("timelineTitle").textContent = page ? SHELL_WORDS.timelineOf(replay.target.label ?? page.path) : SHELL_WORDS.timeline;
  const key = JSON.stringify([page?.path ?? null, dayOf(Date.now()), changes.map((c) => [c.id, c.at, page ? storyState(c) : [openPages(c).length, opensNow(c)]])]);
  if (key !== timelineDrawn) {
    timelineDrawn = key;
    list.classList.toggle("long", changes.length > 300);
    list.replaceChildren(...(changes.length ? storyNodes(changes, page ? storyNode : appNode) : [el("li", "story-say", page ? noStoryWords() : SHELL_WORDS.none)]));
    // The newest is at the foot, as in the column
    const scroller = list.parentElement;
    scroller.scrollTop = scroller.scrollHeight;
  }
  markTimelineRows(true);
}
// The change shown before and after, lit and in view
function markTimelineRows(follow = false) {
  if (!timelineOpen()) return;
  const id = mode === "replay" ? storyPicked() ?? replay?.change?.id ?? null : null;
  let lit = null;
  for (const row of $("timelineList").querySelectorAll(".story-row")) {
    const on = id !== null && row.dataset.id === id, item = row.firstElementChild;
    row.classList.toggle("on", on);
    if (on) { item.setAttribute("aria-current", "true"); lit = row; } else item.removeAttribute("aria-current");
  }
  if (follow && lit) lit.scrollIntoView({ block: "center" });
}
function openTimeline(on) {
  const panel = $("timelinePanel");
  if (on === timelineOpen()) return;
  panel.hidden = !on;
  $("timelineToggle").setAttribute("aria-expanded", String(on));
  if (!on) return;
  timelineDrawn = null;
  renderTimeline();
  // An open page's is asked for with the page; one not read yet comes as it is
  if (mode === "replay" && hasHistory() && !timelineOfPage()) renderHistory();
}

// ---- The app's name and what it opens ----
function fillAppMenu() {
  $("appMenuName").textContent = String(graph.title ?? graph.name ?? "").trim();
  const date = graph.firstCommitDate, parsed = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date) : NaN;
  const pages = new Set(pageNodes(graph).map((n) => n.path)).size;
  $("appMenuSince").textContent = [SHELL_WORDS.pages(pages), Number.isFinite(parsed) ? SHELL_WORDS.since(appCommitFormat.format(parsed)) : null].filter(Boolean).join(" · ");
  fillUsers();
}

// ---- Whose view is open, and the others to see the app as ----
// A user's mark is a small figure in the coat they wear round the tree
// (people.js), grey while they need a sign-in, by day and by night
const COAT_FIGURE = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="6.6" r="3.3"/><path d="M3.6 17.6c.4-4.2 2.9-6.3 6.4-6.3s6 2.1 6.4 6.3z"/></svg>';
function coatMark(p) {
  const mark = el("span", "coat");
  const [day, night] = PALETTE[p.locked ? "silhouette" : coatOf(p, festive === "christmas")];
  mark.style.setProperty("--coat-day", day);
  mark.style.setProperty("--coat-night", night);
  mark.innerHTML = COAT_FIGURE;
  return mark;
}
const stateWords = (r) => `${journeyState(r)}${r.status === "blocked" ? " (couldn’t get in)" : ""}`;
// One row of the menu: a user, or under the one in front a state of theirs
function userRow(cls, name, on, parts) {
  const b = el("button", cls);
  b.type = "button";
  // The journey it opens, for a test or a script to find it by
  b.dataset.role = name;
  if (on) b.setAttribute("aria-current", "true");
  b.append(...parts, el("span", "app-menu-tick"));
  b.onclick = () => { $("appMenu").hidePopover(); switchTrailJourney(name, null); };
  return b;
}
function fillUsers() {
  const box = $("appMenuUsers"), people = garden?.people ?? [], front = gardenPerson(role);
  box.hidden = !people.length;
  box.replaceChildren(box.firstElementChild);
  for (const p of people) {
    const note = p.locked ? SHELL_WORDS.signin : p.blocked ? SHELL_WORDS.blocked : "";
    const row = userRow("app-menu-user", personRole(p), p === front, [coatMark(p), el("span", "app-menu-who", p.user), ...(note ? [el("span", "app-menu-note", note)] : [])]);
    row.title = p.locked ? `Sign in to see the app as ${p.user}` : `See the app as ${p.user}`;
    box.append(row);
    if (p !== front || p.roles.length < 2) continue;
    for (const r of journeyOrder(graph.roles).filter((x) => p.roles.includes(x.name))) {
      box.append(userRow("app-menu-state", r.name, r.name === role, [el("span", "app-menu-who", stateWords(r))]));
    }
  }
}
// Under the app's name, the user whose view is open (selection.js calls it
// as the view changes)
function markWho() {
  const who = $("topbarWho"), p = gardenPerson(role);
  const key = p ? JSON.stringify([p.user, p.slot, p.locked, festive, p.roles.length > 1 ? p.state : ""]) : "";
  if (who.dataset.key === key) return;
  who.dataset.key = key;
  who.hidden = !p;
  who.replaceChildren(...(p ? [coatMark(p), el("span", null, p.roles.length > 1 ? `${p.user} · ${p.state}` : p.user)] : []));
  if ($("appMenu").matches(":popover-open")) fillUsers();
  placeHead();
}

function setupShell() {
  const menu = $("appMenu"), name = $("appMenuToggle"), panel = $("timelinePanel");
  menu.addEventListener("beforetoggle", (e) => {
    name.setAttribute("aria-expanded", String(e.newState === "open"));
    if (e.newState === "open") fillAppMenu();
  });
  $("columnToggle").onclick = () => setColumn(!changesWanted());
  $("timelineToggle").onclick = () => openTimeline(!timelineOpen());
  $("timelineClose").onclick = () => { openTimeline(false); $("timelineToggle").focus(); };
  // A click anywhere else puts it away, and Esc before it closes a page
  document.addEventListener("pointerdown", (e) => {
    if (timelineOpen() && !panel.contains(e.target) && !$("timelineToggle").contains(e.target)) openTimeline(false);
  });
  addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !timelineOpen()) return;
    e.stopImmediatePropagation();
    openTimeline(false);
  }, true);
  panel.addEventListener("keydown", (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || e.metaKey || e.ctrlKey || e.altKey) return;
    const stops = [...panel.querySelectorAll("button.story-item")], at = stops.indexOf(document.activeElement);
    if (at < 0 || !stops[at + step]) return;
    e.preventDefault();
    stops[at + step].focus();
  });
  markColumn();
  // An open page's tree stands before its title, which starts where the head ends
  new ResizeObserver(() => { if (placeHead() && mode === "replay" && !camAnim) { Object.assign(cam, placeTreeDock()); treeNeedsPaint = true; } }).observe($("topbar"), { box: "border-box" });
}
