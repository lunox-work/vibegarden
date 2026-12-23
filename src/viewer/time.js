// ---------- Time machine: the app as it was on a day ----------------------------------------------
// A day in Changes is a button. It puts the garden at the end of that day,
// the app as the day's last commit left it: the tree is that commit's routes
// (the host's /time), its pages bare until a picture of that version is
// taken, and the bar says the day in place of Live. Looking only: the live
// graph waits (live.js) and is drawn again on the way back. Spec:
// docs/specs/2026-12-21-time-machine-design.md
const timeTitle = (when) => `${new Date(when).toLocaleDateString(undefined, { dateStyle: "long" })}: see the app as it was`;
// Every commit and its time, newest first, as the garden read them. A prompt's row stands on the day it
// was typed, and what it wrote may be committed days later: only a commit's own time says its day
const appCommits = () => (changesHeld.commits.length ? changesHeld.commits
  : allChanges().filter((c) => c.kind === "commit" && c.id.startsWith("commit:")).map((c) => [c.id.slice("commit:".length), Date.parse(c.at)]));
const dayEnd = (when) => { const d = new Date(when); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime(); };
// The app as the local day `when` falls in left it: the newest commit made by its end, which on a day
// nothing was committed is an earlier day's
function dayCommit(when) {
  const end = dayEnd(when);
  return appCommits().find(([, at]) => at < end)?.[0] ?? null;
}
const newestCommit = () => appCommits()[0]?.[0] ?? null;
// The graph of one commit, with the pictures taken so far: users the live
// graph sets aside as seeing what Visitor sees stay set aside, since an old
// version has no pictures to say otherwise
async function pastGraph(commit, want = false) {
  try {
    const past = JSON.parse(await pastSaid(commit, want));
    const alike = new Set(((heldGraph ?? graph)?.alike ?? []).map((r) => r.name));
    past.roles = past.roles.map((r) => (alike.has(r.name) ? { ...r, signin: "visitor" } : r));
    // The trunk keeps the app's mark: an old version is read without one
    past.icon = (heldGraph ?? graph)?.icon ?? past.icon;
    return past;
  } catch { return null; }
}
// What the host says of a commit. A version whole and seen doesn't change: kept, so going back to
// it, or on to one asked for ahead, is at once. want: the day picked now, whose pictures the garden
// takes before any other's
const timeKept = new Map(), timeAskedFor = new Map(), TIME_KEPT = 40;
function pastSaid(commit, want = false) {
  if (timeKept.has(commit)) return Promise.resolve(timeKept.get(commit));
  if (!timeAskedFor.has(commit)) {
    timeAskedFor.set(commit, fetch(`${LIVE.timeUrl}?at=${encodeURIComponent(commit)}${want ? "&want=1" : ""}`, { cache: "no-store" }).then(async (r) => {
      if (!r.ok) throw new Error(String(r.status));
      const text = await r.text(), past = JSON.parse(text);
      if (!past.taking && timeSeen(past)) {
        timeKept.set(commit, text);
        if (timeKept.size > TIME_KEPT) timeKept.delete(timeKept.keys().next().value);
      }
      return text;
    }).finally(() => timeAskedFor.delete(commit)));
  }
  return timeAskedFor.get(commit);
}
// Days being built (their pictures taken) and days that can't be (day → why): a day's button is
// disabled in either, and the view stays on the version last looked at
const TIME_LOST = 20;
const timeBuilding = new Set(), timeBroken = new Map(), timeReady = new Set();
// A version with something seen in it: a tree of pages no browser has opened is never drawn
const timeSeen = (g) => !g.whyNot && (g.nodes ?? []).some((n) => Object.values(n.views ?? {}).some((v) => v?.status === "observed"));
async function timeTo(when) {
  const commit = dayCommit(when), day = dayOf(when);
  if (!commit || !LIVE?.timeUrl) return;
  timeWant = day;
  // The day the newest change is on, as it stands now: that is Live
  if (commit === newestCommit()) { timeLive(); return; }
  if (timeView?.commit === commit || timeBuilding.has(day) || timeBroken.has(day)) return;
  const turn = ++timeTurn;
  let past = await pastGraph(commit, true);
  // Not ready to show: the day says it is building, and what was on screen stays. Before a browser
  // has seen a version's pages its tree has them all, and most then leave it
  const building = !!past?.taking;
  if (building) {
    timeBuilding.add(day);
    markTime();
    // As long as the garden says it is on its way, which may be behind other days: only a garden that
    // no longer answers ends it
    for (let i = 0, lost = 0; past.taking && lost < TIME_LOST; i++) {
      await new Promise((done) => setTimeout(done, i < 100 ? 1200 : 3000));
      const next = await pastGraph(commit, timeWant === day);
      if (next) [past, lost] = [next, 0];
      else lost++;
    }
    timeBuilding.delete(day);
    if (past.taking) past = null;
  }
  if (!past || !timeSeen(past)) {
    timeBroken.set(day, past?.whyNot ?? "This version couldn’t be built.");
    markTime();
    // The garden tries such a version again after a minute. One it gave no answer for may be there sooner
    setTimeout(() => { timeBroken.delete(day); markTime(); }, past ? 90_000 : 10_000);
    return;
  }
  // Built: what is on screen stays, and the day says it is ready (a dot) until it is clicked
  if (building) { timeReady.add(day); markTime(); return; }
  // Another day (or Live) was asked for while this one was on its way
  if (turn !== timeTurn) return;
  timeReady.delete(day);
  if (!timeView) heldGraph = graph;
  timeView = { commit, day, label: dayText(when), ago: timeAgo(when), until: dayEnd(when) };
  app.setAttribute("data-past", "");
  if (mode === "replay") { replay = null; setMode("tree"); }
  applyGraph(past);
  timeSettleDown();
  renderHeadline();
  updateSearchMode(false);
  markTime();
  timePoll(commit, past);
}
// Pictures of the version come in as they are taken: asked for again while
// it is still being opened (giving up when it has said nothing new for a while)
let timePoller = 0;
function timePoll(commit, was, quiet = 0) {
  clearTimeout(timePoller);
  if (!was?.taking || quiet > 80) return;
  timePoller = setTimeout(async () => {
    if (timeView?.commit !== commit) return;
    const next = await pastGraph(commit);
    if (timeView?.commit !== commit) return;
    const changed = next && graphKey(linkViews(next)) !== liveKey;
    if (changed) { applyGraph(next); renderHeadline(); }
    else if (next && !next.taking && was.taking) renderHeadline();
    timePoll(commit, next ?? was, changed ? 0 : quiet + 1);
  }, 1500);
}
function timeLive() {
  timeTurn++;
  timeWant = null;
  clearTimeout(timePoller);
  if (!timeView) { markTime(); return; }
  timeView = null;
  app.removeAttribute("data-past");
  const now = heldGraph;
  heldGraph = null;
  if (now) { applyGraph(now); timeSettleDown(); }
  renderHeadline();
  updateSearchMode(false);
  markTime();
}
// The slider under the tree, and a scroll on it: the days that changed the app, oldest first, the
// newest being Live. It says the same as the day's button in Changes
let timeWant = null, timeStops = [], timeGo = 0;
function timeDays() {
  const days = new Map();
  for (const c of listedChanges()) if (!days.has(dayOf(c.at))) days.set(dayOf(c.at), c.at);
  // A day that left the app as the day before it did (only prompts, or work committed later) is no stop
  // of its own: its button goes to the day its version is from (timeChoose)
  let last = null;
  return [...days].reverse().flatMap(([day, when]) => {
    const commit = dayCommit(when);
    if (!commit || commit === last) return [];
    last = commit;
    return [{ day, when }];
  });
}
const timeStopAt = () => {
  const day = timeWant ?? timeView?.day, i = timeStops.findIndex((s) => s.day === day);
  return i < 0 ? timeStops.length - 1 : i;
};
function drawTimeSlider() {
  const box = $("timeSlider"), range = $("timeRange"), said = $("timeSaid");
  const on = timeStops.length > 1 && !narrow();
  if (box.hidden === on) {
    box.hidden = !on;
    app.toggleAttribute("data-time-slider", on);
    measureFree();
    if (mode === "tree" && !userMovedCamera) flyTo(treeView);
  }
  const i = timeStopAt(), day = timeStops[i]?.day, live = i === timeStops.length - 1;
  const building = !live && timeBuilding.has(day), broken = !live && timeBroken.get(day);
  const ready = !live && timeReady.has(day) && !building && !timeAsking;
  // Loading: from the pick until the tree has finished moving into that day, said the same by the
  // node, the day's button in Changes and the line beside its cards
  const busy = !!day && !broken && !ready && (building || timeAsking || timeSettling);
  markDayButtons(busy ? day : null);
  for (const li of $("changesList").children) li.classList.toggle("at-time", on && !!li.dataset.when && dayOf(li.dataset.when) === day);
  timeRail.classList.toggle("is-loading", busy);
  placeTimeRail();
  if (!on) return;
  drawTimeReel(i);
  timeFetchNear();
  // A day being built turns the node itself; only a screen reader is told in words
  said.textContent = broken ? broken : ready ? "Show this day" : "";
  range.classList.toggle("is-building", busy);
  range.classList.toggle("is-live", live);
  range.toggleAttribute("aria-busy", busy);
  said.title = broken || "";
  said.classList.toggle("ready", ready);
  said.disabled = !ready;
  range.setAttribute("aria-valuemax", String(timeStops.length - 1));
  range.setAttribute("aria-valuenow", String(i));
  range.setAttribute("aria-valuetext", [live ? "Live" : building ? "Building…" : said.textContent || (timeView?.day === day ? "Viewing" : ""), live ? "" : timeDayText(timeStops[i].when)].filter(Boolean).join(" "));
}
// Each day's button in Changes says where it stands
function markDayButtons(loading) {
  for (const b of $("changesList").querySelectorAll(".change-on:not(.is-live)")) {
    const day = dayOf(b.dataset.when), building = timeBuilding.has(day), busy = building || day === loading, broken = timeBroken.get(day);
    const on = !busy && !!timeView && day === timeView.day;
    b.setAttribute("aria-pressed", String(on));
    b.disabled = building || !!broken;
    b.toggleAttribute("aria-busy", busy);
    b.classList.toggle("is-building", busy);
    b.classList.toggle("ready", timeReady.has(day) && !busy);
    b.title = broken ?? (busy ? "Building this version…" : b.dataset.title ?? b.title);
    if (b.dataset.text) b.textContent = busy ? `Building · ${b.dataset.text}` : on ? `Viewing ${b.dataset.text}` : b.dataset.text;
  }
}
// The day picked, as one straight line down from its farmer beside all its cards
const timeRail = el("span", "time-rail");
timeRail.setAttribute("aria-hidden", "true");
timeRail.hidden = true;
changesScroller().append(timeRail);
function placeTimeRail() {
  const rows = [...$("changesList").children].filter((li) => li.classList.contains("at-time"));
  timeRail.hidden = !rows.length;
  if (!rows.length) return;
  const sc = changesScroller(), box = sc.getBoundingClientRect(), first = (rows[0].querySelector(".change-card") ?? rows[0]).getBoundingClientRect();
  const top = first.top - box.top + sc.scrollTop;
  timeRail.style.top = `${top}px`;
  // Under the middle of the farmer (34px wide, at the row's left)
  timeRail.style.left = `${rows[0].getBoundingClientRect().left - box.left + 17 - 1.5}px`;
  timeRail.style.height = `${rows.at(-1).getBoundingClientRect().bottom - box.top + sc.scrollTop - top}px`;
}
{
  // Cards opening, pictures and older changes coming in move what the line runs beside
  const moved = new ResizeObserver(placeTimeRail);
  for (const part of [changesScroller(), $("changesList"), $("changesOlder")]) moved.observe(part);
}
// How far back a past day is: "2d", "4m" from a month, "1y" from a year. The trunk says "ago" under
// it (carveAppTag, app-tag.js)
function timeAgo(when, now = new Date()) {
  const d = new Date(when);
  const months = (now.getFullYear() - d.getFullYear()) * 12 + now.getMonth() - d.getMonth() - (now.getDate() < d.getDate() ? 1 : 0);
  if (months >= 12) return `${Math.floor(months / 12)}y`;
  return months ? `${months}m` : `${Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / DAY)}d`;
}
// A reel runs across years: a day not this year says which
function timeDayText(when) {
  const year = new Date(when).getFullYear();
  return year === new Date().getFullYear() ? dayText(when) : `${dayText(when)} ${year}`;
}
// The days pass under a node that stays in the middle, fading as they go out to the sides. Each
// day keeps its element, so it slides from where it was
const timeItems = new Map(), TIME_STEP = 120;
function drawTimeReel(at) {
  const reel = $("timeDays"), kept = new Set();
  timeStops.forEach(({ day, when }, i) => {
    let item = timeItems.get(day);
    if (!item) {
      item = el("span", "time-day");
      item.setAttribute("aria-hidden", "true");
      item.append(el("span", "time-tick"), el("span", "time-date"));
      timeItems.set(day, item);
      reel.append(item);
    }
    kept.add(day);
    const d = i - at, far = Math.abs(d);
    item.dataset.day = day;
    const newest = i === timeStops.length - 1;
    item.lastChild.textContent = newest ? "Live" : timeDayText(when);
    item.classList.toggle("newest", newest);
    // The line runs from a day to the one before it: none past Live, none before the first
    item.classList.toggle("first", i === 0);
    item.style.translate = `calc(-50% + ${d * TIME_STEP}px) 0`;

    item.classList.toggle("on", d === 0);
    // One day each side
    item.classList.toggle("gone", far > 1);
  });
  for (const [day, item] of timeItems) if (!kept.has(day)) { item.remove(); timeItems.delete(day); }
  timeTrail(timePart);
}
// How far the scroll has come from the day picked towards the next one: green along the line from
// the node, to the newer side up to 1, to the older down to -1. There the next day is picked, and
// the same stretch of line is behind it, still green
let timePart = 0, timeTrailed = null;
function timeTrail(part) {
  timePart = part;
  const item = timeItems.get(timeStops[timeStopAt()]?.day) ?? null;
  if (timeTrailed !== item) for (const side of ["--newer", "--older"]) timeTrailed?.style.removeProperty(side);
  timeTrailed = item;
  item?.style.setProperty("--newer", `${(Math.max(0, part) * 100).toFixed(1)}%`);
  item?.style.setProperty("--older", `${(Math.max(0, -part) * 100).toFixed(1)}%`);
}
// A day picked is said at once (the reel snaps to it, the rail in Changes) and the tree goes to it
// a moment after, so days passed in a fast scroll aren't each drawn
const TIME_KEPT_WAIT = 40, TIME_WAIT = 120;
let timeDue = null;
function timePick(i, { fromList = false, atOnce = false } = {}) {
  const stop = timeStops[i];
  if (!stop) return;
  const newest = stop.day === timeStops.at(-1).day;
  // Whatever was on its way for another day is left: the tree never goes to a day already left
  timeTurn++;
  clearTimeout(timeGo);
  timeDue = null;
  timeWant = stop.day;
  // The oldest day in hand: ask for those before it
  if (i === 0 && changesHeld.more && older === null) olderChanges();
  if (!fromList) sidebarTo(stop.day);
  const ask = ++timeAsk;
  // Back on the day the tree is already at: nothing to go to
  timeAsking = stop.day !== (timeView?.day ?? timeStops.at(-1).day);
  if (timeAsking) {
    timeDue = async () => {
      timeDue = null;
      try { await (newest ? timeLive() : timeTo(stop.when)); }
      finally {
        if (ask === timeAsk) { timeAsking = false; drawTimeSlider(); }
      }
    };
  }
  drawTimeSlider();
  if (atOnce) timeDue?.();
  else if (timeDue) timeGo = setTimeout(timeDue, newest || timeKept.has(dayCommit(stop.when)) ? TIME_KEPT_WAIT : TIME_WAIT);
}
// The days each side of the one picked are asked for ahead, so the next step is at once (and one
// with no pictures yet starts on them)
let timeAhead = 0, timeNear = null;
function timeFetchNear() {
  // By the days themselves: older ones arriving move every place along the reel
  const i = timeStopAt(), near = [-1, 0, 1].map((d) => timeStops[i + d]?.day).join();
  if (near === timeNear) return;
  timeNear = near;
  clearTimeout(timeAhead);
  timeAhead = setTimeout(() => {
    const i = timeStopAt();
    for (const k of [i - 1, i + 1]) {
      // The newest is the live app, in hand already
      const stop = k < timeStops.length - 1 ? timeStops[k] : null, commit = stop && dayCommit(stop.when);
      if (commit) pastSaid(commit).catch(() => {});
    }
  }, 300);
}
// A date clicked in Changes
function timeChoose(when) {
  const end = dayEnd(when), i = timeStops.findLastIndex((s) => dayEnd(s.when) <= end);
  if (i >= 0) timePick(i, { atOnce: true });
}
let timeAsk = 0, timeAsking = false, timeSettling = false, timeSettle = 0;
// The tree at rest: moved into its shape, the camera still, its wood and leaves grown
function treeSettled() {
  const now = performance.now();
  if (reshapeFx || camAnim || !model || front(now) < model.maxArc) return false;
  return model.branches.every((n) => {
    const st = n.page && leafState.get(n.page.id);
    return !st || Math.abs(st.g - leafTarget(n, now)) < .01;
  });
}
// After a day is drawn: busy until the tree is at rest (no longer than a few seconds)
function timeSettleDown() {
  const mine = ++timeSettle, until = performance.now() + 6000;
  timeSettling = true;
  let still = 0;
  const look = () => {
    if (mine !== timeSettle) return;
    // Two frames together, so the moment before a move starts doesn't count
    still = treeSettled() ? still + 1 : 0;
    if (still < 2 && performance.now() < until) { requestAnimationFrame(look); return; }
    timeSettling = false;
    drawTimeSlider();
  };
  requestAnimationFrame(look);
}
const timeStep = (by) => {
  const next = Math.min(timeStops.length - 1, Math.max(0, timeStopAt() + by));
  if (next !== timeStopAt()) timePick(next);
};
// A scroll over the tree, or over the reel, is a scroll of Changes: the same distance does the same
// thing on both sides. False where there is no history to scroll
let wheelTo = 0, wheeledAt = 0;
function timeScroll(dy) {
  if ($("timeSlider").hidden) return false;
  if (!dy) return true;
  const sc = changesScroller(), max = sc.scrollHeight - sc.clientHeight, now = performance.now();
  listHeld = now;
  // A mouse's notch eases, as the list's own does; a trackpad's small ones follow the fingers
  const eased = Math.abs(dy) >= 50 && !reduceMotion;
  if (timePast(dy)) { wheelTo = 0; wheeledAt = now; wantOlder(); return true; }
  wheelTo = clamp((eased && now - wheeledAt < 200 ? wheelTo : sc.scrollTop) + dy, 0, max);
  wheeledAt = now;
  sc.scrollTo({ top: wheelTo, behavior: eased ? "smooth" : "auto" });
  // At the top there is no scroll left to ask for the days before
  if (wheelTo <= 0) wantOlder();
  return true;
}
// The list ends at the changes the garden is still comparing (changesSoFar, ready.js); the reel has the
// days before them too. A scroll on past the head of the list goes through those, this far for each,
// and back down them before the list moves again. False where the scroll is the list's
const TIME_BEYOND = 120;
let timeBeyond = false;
function timePast(dy) {
  const sc = changesScroller();
  if (!dy || sc.scrollTop > 1 || (dy > 0 && !timeBeyond)) return false;
  const drawn = new Set([...$("changesList").children].flatMap((li) => (li.dataset.when ? [dayOf(li.dataset.when)] : [])));
  const head = timeStops.findIndex((s) => drawn.has(s.day)), at = timeStopAt();
  if (head <= 0) { timeBeyond = false; return false; }
  // The day it was on has come into the list since: the list goes to it
  if (timeBeyond && at >= head) { timeBeyond = false; sidebarTo(timeStops[at].day); return true; }
  // Where the trail has come to, and as far on as the scroll goes
  const place = clamp(at + timePart / 2 + dy / TIME_BEYOND, 0, head - 0.5);
  timeBeyond = place < head - 0.5;
  const i = timeBeyond ? Math.ceil(place - 0.5) : head;
  if (i !== at) timePick(i, { fromList: true });
  timeTrail(clamp((place - i) * 2, -1, 1));
  return true;
}
// Changes leads: the day at the middle of the list is the day picked. Over its last half screen the
// line slides down to the foot, so the newest days and Live can be reached, and at the start of
// history up to the head
function changesScroller() { return $("changesList").parentElement; }
function listLine(top, sc) {
  const half = sc.clientHeight / 2, max = sc.scrollHeight - sc.clientHeight;
  return half + Math.max(0, half - (max - top)) - (changesHeld.more ? 0 : Math.max(0, half - top));
}
// The reel's day at that line: of the last row starting above it, or the nearest older one. And the
// line's place in that day's rows (timeTrail): 0 where picking the day puts it (sidebarTo)
function listStop() {
  const sc = changesScroller(), rows = $("changesList").children;
  const line = sc.getBoundingClientRect().top + listLine(sc.scrollTop, sc);
  let low = 0, high = rows.length - 1, at = 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (rows[mid].getBoundingClientRect().top < line) { at = mid; low = mid + 1; }
    else high = mid - 1;
  }
  const stops = new Map(timeStops.map((s, i) => [s.day, i])), stopOf = (row) => (row?.dataset.when ? stops.get(dayOf(row.dataset.when)) : undefined);
  let k = at;
  while (k > 0 && stopOf(rows[k]) === undefined) k--;
  // Over grey rows alone (comingRow, ready.js), which say no day: the first day after them
  while (k < rows.length - 1 && stopOf(rows[k]) === undefined) k++;
  const i = stopOf(rows[k]) ?? 0;
  if (!rows.length) return { i, part: 0 };
  let last = k, next = Math.max(k, at) + 1;
  while (k > 0 && [i, undefined].includes(stopOf(rows[k - 1]))) k--;
  while (next < rows.length && [i, undefined].includes(stopOf(rows[next]))) { if (stopOf(rows[next]) === i) last = next; next++; }
  const start = rows[k].getBoundingClientRect().top, foot = rows[last].getBoundingClientRect().bottom, end = rows[next]?.getBoundingClientRect().top ?? foot;
  const rest = next < rows.length ? start + dayRest(foot - start, sc) : end;
  return { i, part: line < rest ? -clamp((rest - line) / Math.max(rest - start, 1), 0, 1) : next < rows.length ? clamp((line - rest) / Math.max(end - rest, 1), 0, 1) : 0 };
}
// Where in a day's rows the line rests: their middle, or near their start in a long day
const dayRest = (tall, sc) => Math.min(tall / 2, sc.clientHeight / 4);
// The list goes to the day: the line in the middle of its rows (near their start, of a long day)
function sidebarTo(day) {
  const sc = changesScroller(), live = day === timeStops.at(-1)?.day, max = sc.scrollHeight - sc.clientHeight;
  let top = max;
  if (!live) {
    const rows = [...$("changesList").children].filter((li) => li.dataset.when && dayOf(li.dataset.when) === day);
    if (!rows.length) return;
    const from = sc.getBoundingClientRect().top - sc.scrollTop;
    const start = rows[0].getBoundingClientRect().top - from, end = rows.at(-1).getBoundingClientRect().bottom - from;
    const want = start + dayRest(end - start, sc);
    // The line only moves down the list as it scrolls: the scroll that puts it there
    let low = 0;
    top = max;
    for (let n = 0; n < 24; n++) {
      const mid = (low + top) / 2;
      if (mid + listLine(mid, sc) < want) low = mid;
      else top = mid;
    }
  }
  listHeld = 0;
  listGoing = true;
  timeTrail(0);
  // Not held at the foot from here, or a redraw on the way would put it back there
  if (!live) changesFoot?.leave(1000);
  sc.scrollTo({ top, behavior: reduceMotion ? "auto" : "smooth" });
  // The list grows a little as the live app is drawn again: the foot, once more, unless the person
  // has scrolled since
  clearTimeout(footAgain);
  if (live) footAgain = setTimeout(() => { if (!listHeld && !listPressed) sc.scrollTop = sc.scrollHeight; }, 800);
}
let footAgain = 0;
// Only a scroll the person makes moves the reel: not the list redrawing, or going where the reel sent it
let listHeld = 0, listPressed = false, listGoing = false;
function listScrolled() {
  if ($("timeSlider").hidden || mode !== "tree") return;
  const held = listPressed || performance.now() - listHeld <= 500;
  if (held) listGoing = false;
  // On its way to a day picked on the reel, which rests on that day
  if (listGoing) return;
  // On a day before those the list has drawn (timePast)
  if (timeBeyond && changesScroller().scrollTop <= 1) return;
  timeBeyond = false;
  const { i, part } = listStop();
  if (held && i !== timeStopAt()) timePick(i, { fromList: true });
  if (i === timeStopAt()) timeTrail(part);
}
{
  const sc = changesScroller(), held = () => { listHeld = performance.now(); };
  for (const type of ["wheel", "touchstart", "touchmove", "keydown"]) sc.addEventListener(type, held, { passive: true });
  sc.addEventListener("pointerdown", (e) => { if (e.target === sc) listPressed = true; });
  addEventListener("pointerup", () => { if (listPressed) { listPressed = false; held(); } });
  sc.addEventListener("scroll", listScrolled, { passive: true });
  sc.addEventListener("wheel", (e) => {
    if (e.ctrlKey || e.metaKey || $("timeSlider").hidden || mode !== "tree") return;
    if (timePast(e.deltaY * (e.deltaMode ? 16 : 1))) e.preventDefault();
  }, { passive: false });
}
// Dragged, a day follows the pointer; clicked, it comes to the middle; the arrows step
let timeDrag = null;
const timeReel = $("timeRange");
timeReel.addEventListener("pointerdown", (e) => {
  timeDrag = { x: e.clientX, at: timeStopAt(), day: e.target.closest(".time-day")?.dataset.day, moved: false };
  timeReel.setPointerCapture(e.pointerId);
});
timeReel.addEventListener("pointermove", (e) => {
  if (!timeDrag) return;
  const dx = e.clientX - timeDrag.x;
  if (Math.abs(dx) > 6) timeDrag.moved = true;
  if (!timeDrag.moved) return;
  const next = Math.min(timeStops.length - 1, Math.max(0, timeDrag.at - Math.round(dx / TIME_STEP)));
  if (next !== timeStopAt()) timePick(next);
  timeTrail(clamp((timeDrag.at - dx / TIME_STEP - next) * 2, -1, 1));
});
timeReel.addEventListener("pointerup", () => {
  if (timeDrag && !timeDrag.moved) {
    const i = timeStops.findIndex((s) => s.day === timeDrag.day);
    if (i >= 0) timePick(i, { atOnce: true });
  } else timeTrail(0);
  timeDrag = null;
});
timeReel.addEventListener("pointercancel", () => { timeDrag = null; timeTrail(0); });
timeReel.addEventListener("keydown", (e) => {
  const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, Home: -Infinity, End: Infinity }[e.key];
  if (!by) return;
  e.preventDefault();
  timeStep(by);
});
// The tree's own gestures stay out of it; a scroll on it, either way, steps through the days
for (const type of ["pointerdown", "pointermove", "pointerup", "click", "dblclick", "keydown"]) $("timeSlider").addEventListener(type, (e) => e.stopPropagation());
$("timeSlider").addEventListener("wheel", (e) => {
  e.preventDefault();
  e.stopPropagation();
  timeScroll(Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY);
}, { passive: false });
$("timeSaid").addEventListener("click", () => { const stop = timeStops[timeStopAt()]; if (stop) timeTo(stop.when); });
$("treeBack").addEventListener("click", () => sidebarTo(timeStops.at(-1)?.day));
addEventListener("resize", () => drawTimeSlider());
// The day chosen lit in the list, and what came after it set back
function markTime() {
  // The list may have changed: its days again (not on each scroll, which would be slow)
  timeStops = LIVE?.timeUrl ? timeDays() : [];
  drawTimeSlider();
  // Over an open page the bar names the day in Live's place, and no live app
  const bar = $("liveMark");
  if (timeView) { bar.hidden = false; bar.textContent = `Viewing ${timeView.label}`; bar.classList.add("past"); }
  else if (bar.classList.contains("past")) { bar.classList.remove("past"); bar.textContent = "Live"; markLive(); }
  const list = $("changesList");
  if (!list) return;
  for (const li of list.children) li.classList.toggle("after-time", !!timeView && new Date(li.dataset.when ?? 0).getTime() >= timeView.until);
}
$("treeBack").addEventListener("click", timeLive);
