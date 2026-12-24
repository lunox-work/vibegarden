// ---------- Time machine: the app as a change left it --------------------------------------------
// The changes listed are stops (ready.js): the first, the latest, three
// between, and those made since. One picked, in Changes or on the reel under the tree, puts the
// garden at it, the app as that change left it: the tree is that commit's
// routes (the host's /time), its pages bare until a picture of that version is
// taken, and the bar says its day in place of Live. The latest is Live.
// Looking only: the live graph waits (live.js) and is drawn again on the way
// back. Specs: docs/specs/2026-12-23-five-stops-design.md, and
// docs/specs/2026-12-21-time-machine-design.md
// The stops, oldest first, as the reel has them: { id, commit, when }. None
// where no garden can show another version (a saved file, no pictures taken)
let timeStops = [];
const timeOn = () => timeStops.length > 1;
const timeStop = (id) => timeStops.find((stop) => stop.id === id) ?? null;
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
// it, or on to one asked for ahead, is at once. want: the stop picked now, which the garden builds
// before any other
const timeKept = new Map(), timeAskedFor = new Map(), TIME_KEPT = 40;
function pastSaid(commit, want = false) {
  if (timeKept.has(commit)) return Promise.resolve(timeKept.get(commit));
  // One asked for ahead doesn't answer for the day picked: the garden wouldn't know it was wanted
  const asked = timeAskedFor.get(commit);
  if (!asked || (want && !asked.want)) {
    const said = fetch(`${LIVE.timeUrl}?at=${encodeURIComponent(commit)}${want ? "&want=1" : ""}`, { cache: "no-store" }).then(async (r) => {
      if (!r.ok) throw new Error(String(r.status));
      const text = await r.text();
      timeKeep(commit, text);
      return text;
    }).finally(() => { if (timeAskedFor.get(commit)?.said === said) timeAskedFor.delete(commit); });
    timeAskedFor.set(commit, { said, want });
  }
  return timeAskedFor.get(commit).said;
}
function timeKeep(commit, text) {
  const past = JSON.parse(text);
  if (past.taking || !timeSeen(past)) return;
  timeKept.set(commit, text);
  if (timeKept.size > TIME_KEPT) timeKept.delete(timeKept.keys().next().value);
}
// Stops asked for and being built (their pictures taken), those that can't be (id → why), and those
// built while the person was elsewhere: the view stays on the version last looked at in each
const TIME_LOST = 20;
const timeBuilding = new Set(), timeBroken = new Map(), timeReady = new Set();
// A version with something seen in it: a tree of pages no browser has opened is never drawn
const timeSeen = (g) => !g.whyNot && (g.nodes ?? []).some((n) => Object.values(n.views ?? {}).some((v) => v?.status === "observed"));
const TIME_NOT_BUILT = "This version couldn’t be built.";
// One picked that can't be shown: the reel goes back to the version on screen, and says why
function timeCannot(id, why, ms) {
  timeBroken.set(id, why);
  if (timeWant === id) [timeWant, timeNote] = [null, { id, why }];
  markTime();
  setTimeout(() => { timeBroken.delete(id); if (timeNote?.id === id) timeNote = null; markTime(); }, ms);
}
async function timeTo({ id, commit, when }) {
  if (!LIVE?.timeUrl) return;
  timeWant = id;
  // The latest change, as the app stands now: that is Live
  if (id === timeStops.at(-1)?.id) { timeLive(); return; }
  if (timeBroken.has(id)) { [timeWant, timeNote] = [null, { id, why: timeBroken.get(id) }]; markTime(); return; }
  if (timeView?.id === id || timeBuilding.has(id)) return;
  if (!commit) { timeCannot(id, TIME_NOT_BUILT, 90_000); return; }
  let past = await pastGraph(commit, true);
  // Not ready to show: the stop says it is building, and what was on screen stays. Before a browser
  // has seen a version's pages its tree has them all, and most then leave it
  const building = !!past?.taking;
  if (building) {
    timeBuilding.add(id);
    markTime();
    // As long as the garden says it is on its way, which may be behind another: only a garden that
    // no longer answers ends it
    for (let i = 0, lost = 0; past.taking && lost < TIME_LOST; i++) {
      await new Promise((done) => setTimeout(done, i < 100 ? 1200 : 3000));
      const next = await pastGraph(commit, timeWant === id);
      if (next) [past, lost] = [next, 0];
      else lost++;
    }
    timeBuilding.delete(id);
    if (past.taking) past = null;
  }
  if (!past || !timeSeen(past)) {
    // The garden tries such a version again after a minute. One it gave no answer for may be there sooner
    timeCannot(id, past?.whyNot ?? TIME_NOT_BUILT, past ? 90_000 : 10_000);
    return;
  }
  // Asked for twice, and there since
  if (timeView?.id === id) return;
  // Another stop (or Live) was asked for while this one was on its way, or a page was opened: what is
  // on screen stays, and this one says it is ready (a dot) until it is clicked. One left and come
  // back to is the one asked for
  if (timeWant !== id || (building && mode !== "tree")) { if (building) timeReady.add(id); markTime(); return; }
  timeReady.delete(id);
  if (!timeView) heldGraph = graph;
  timeView = { id, commit, when, label: dayText(when), ago: timeAgo(when) };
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
// The reel under the tree: the stops, oldest first, the newest being Live. It says the same as
// their rows in Changes
let timeWant = null, timeGo = 0, timeNote = null;
function timeStopAt() {
  const i = timeStops.findIndex((stop) => stop.id === (timeWant ?? timeView?.id));
  if (i >= 0 || !timeView) return i < 0 ? timeStops.length - 1 : i;
  // The one on screen has given its place to another since: where it stood
  return Math.max(0, timeStops.findLastIndex((stop) => Date.parse(stop.when) <= Date.parse(timeView.when)));
}
// Whether the tree is at a stop, or on its way there. Not where one that was replaced is on screen,
// or this one was made ready while the person was elsewhere: a click goes to it
const timeAt = (id) => timeStops[timeStopAt()]?.id === id && !timeReady.has(id) && (timeWant === id || !timeView || timeView.id === id);
function drawTimeSlider() {
  const box = $("timeSlider"), range = $("timeRange"), said = $("timeSaid");
  const on = timeStops.length > 1 && !narrow();
  if (box.hidden === on) {
    box.hidden = !on;
    app.toggleAttribute("data-time-slider", on);
    measureFree();
    if (mode === "tree" && !userMovedCamera) flyTo(treeView);
  }
  const i = timeStopAt(), stop = timeStops[i], id = stop?.id, live = i === timeStops.length - 1;
  const building = !live && timeBuilding.has(id), missed = timeNote && timeStops.find((one) => one.id === timeNote.id), broken = missed && `${dayText(missed.when)}: ${timeNote.why}`;
  const ready = !live && timeReady.has(id) && !building && !timeAsking;
  // Loading: from the pick until the tree has finished moving into that version, said the same by
  // the node, its row in Changes and the line beside its card
  const busy = !!id && !broken && !ready && (building || timeAsking || timeSettling);
  markStops(busy ? id : null);
  // Beside an open page the list says which version of the page is shown (changes.js)
  if (mode === "replay" && !wholeShown()) markPageVersion();
  else {
    for (const li of $("changesList").children) li.classList.toggle("at-time", on && li.dataset.id === id);
    timeRail.classList.toggle("is-loading", busy);
    placeTimeRail();
  }
  if (!on) return;
  drawTimeReel(i);
  timeFetchNear();
  // One being built turns the node itself; only a screen reader is told in words
  said.textContent = broken ? broken : ready ? "Show this version" : "";
  if ($("timeTold").textContent !== said.textContent) $("timeTold").textContent = said.textContent;
  range.classList.toggle("is-building", busy);
  range.classList.toggle("is-live", live);
  range.toggleAttribute("aria-busy", busy);
  said.title = broken || "";
  said.classList.toggle("ready", ready);
  said.disabled = !ready;
  range.setAttribute("aria-valuemax", String(timeStops.length - 1));
  range.setAttribute("aria-valuenow", String(i));
  range.setAttribute("aria-valuetext", [live ? STOP_WORDS.live : building ? `${STOP_WORDS.building}…` : said.textContent || (timeView?.id === id ? STOP_WORDS.viewing : ""), live ? "" : [dayText(stop.when), timeHour(i)].filter(Boolean).join(", ")].filter(Boolean).join(" "));
}
// The stop picked, or an open page's version, as one straight line down from its farmer beside its card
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
  // Cards opening and pictures coming in move what the line runs beside
  const moved = new ResizeObserver(placeTimeRail);
  for (const part of [changesScroller(), $("changesList"), $("changesReading")]) moved.observe(part);
}
// How far back a past day is: "2d", "4m" from a month, "1y" from a year. The trunk says "ago" under
// it (carveAppTag, app-tag.js)
function timeAgo(when, now = new Date()) {
  const d = new Date(when);
  const months = (now.getFullYear() - d.getFullYear()) * 12 + now.getMonth() - d.getMonth() - (now.getDate() < d.getDate() ? 1 : 0);
  if (months >= 12) return `${Math.floor(months / 12)}y`;
  return months ? `${months}m` : `${Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / DAY)}d`;
}
// Every change listed, the five and those made since, each in a place of its own, all of them in
// view: only the node moves, to the one picked. The line widens as changes are added, as far as
// there is room (viewer.css); past that they stand closer, and a date with no room is left out
const timeItems = new Map();
let timePointed = null;
// On a day it shares with the change before it, a change is told apart by its time
const timeHour = (i) => (i > 0 && dayOf(timeStops[i].when) === dayOf(timeStops[i - 1].when) ? new Date(timeStops[i].when).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : null);
function drawTimeReel(at) {
  const reel = $("timeDays"), kept = new Set(), n = timeStops.length;
  $("timeSlider").style.setProperty("--stops", n);
  $("timeRange").style.setProperty("--at", at);
  timeStops.forEach(({ id, when }, i) => {
    let item = timeItems.get(id);
    if (!item) {
      item = el("span", "time-day");
      item.setAttribute("aria-hidden", "true");
      item.append(el("span", "time-tick"), el("span", "time-date"));
      timeItems.set(id, item);
      reel.append(item);
    }
    kept.add(id);
    item.dataset.id = id;
    const newest = i === n - 1, hour = timeHour(i);
    item.lastChild.textContent = newest ? STOP_WORDS.live : hour ?? dayText(when);
    item.title = newest ? "" : [dayText(when), hour].filter(Boolean).join(", ");
    item.classList.toggle("newest", newest);
    item.style.setProperty("--i", i);
    item.classList.toggle("on", i === at);
  });
  for (const [id, item] of timeItems) if (!kept.has(id)) { item.remove(); timeItems.delete(id); }
  timeDates();
}
// Which dates are written: none over another. The one pointed at has its room first, then the one
// shown, Live, the first, the days from the newest back, and the times
const DATE_GAP = 8;
function timeDates() {
  const n = timeStops.length, wide = $("timeRange").clientWidth;
  if (!wide || n < 2) return;
  const at = timeStopAt(), rank = (i) => (timeStops[i].id === timePointed ? 0 : i === at ? 1 : i === n - 1 ? 2 : i === 0 ? 3 : timeHour(i) ? 5 : 4);
  const items = timeStops.map((stop) => timeItems.get(stop.id)), widths = items.map((item) => item.lastChild.offsetWidth), taken = [];
  for (const i of items.map((_, i) => i).sort((a, b) => rank(a) - rank(b) || b - a)) {
    // The one shown is written larger (viewer.css)
    const half = (widths[i] * (i === at ? 1.14 : 1) + DATE_GAP) / 2, mid = ((i + .5) * wide) / n;
    const room = taken.every(([from, to]) => mid + half <= from || mid - half >= to);
    if (room) taken.push([mid - half, mid + half]);
    items[i].classList.toggle("unsaid", !room);
  }
}
{
  new ResizeObserver(timeDates).observe($("timeRange"));
  document.fonts?.ready.then(timeDates);
  const point = (id) => { if (id !== timePointed) { timePointed = id; timeDates(); } };
  $("timeDays").addEventListener("pointerover", (e) => point(e.target.closest(".time-day")?.dataset.id ?? null));
  $("timeDays").addEventListener("pointerleave", () => point(null));
}
// A stop picked is said at once (the reel snaps to it, the rail in Changes) and the tree goes to it
// a moment after, so those passed with the arrow keys aren't each drawn
const TIME_KEPT_WAIT = 40, TIME_WAIT = 120;
let timeDue = null;
function timePick(i, { atOnce = false, row = true } = {}) {
  const stop = timeStops[i];
  if (!stop) return;
  const newest = i === timeStops.length - 1;
  // Whatever was on its way for another is left (timeWant): the tree never goes to a stop already left
  clearTimeout(timeGo);
  timeDue = null;
  timeWant = stop.id;
  timeNote = null;
  if (row) showStopRow(stop.id);
  const ask = ++timeAsk;
  // Back on the one the tree is already at: nothing to go to
  timeAsking = stop.id !== (timeView?.id ?? timeStops.at(-1).id);
  if (timeAsking) {
    timeDue = async () => {
      timeDue = null;
      try { await (newest ? timeLive() : timeTo(stop)); }
      finally {
        if (ask === timeAsk) { timeAsking = false; drawTimeSlider(); }
      }
    };
  }
  drawTimeSlider();
  if (atOnce) timeDue?.();
  else if (timeDue) timeGo = setTimeout(timeDue, newest || timeKept.has(stop.commit) ? TIME_KEPT_WAIT : TIME_WAIT);
}
// The other versions are fetched ahead where the garden has them, so a click on one is at once. Asking never starts one being built: the garden has its own order (src/host/stops.mjs)
let timeAhead = 0, timeNear = null;
function timeFetchNear() {
  const i = timeStopAt(), near = timeStops.slice(0, -1).filter((stop, k) => k !== i && stop.commit && stopOf(stop)?.state === "ready" && !stopOf(stop).why && !timeKept.has(stop.commit));
  const key = near.map((stop) => stop.id).join();
  if (key === timeNear) return;
  timeNear = key;
  clearTimeout(timeAhead);
  timeAhead = setTimeout(() => {
    for (const { commit } of near) fetch(`${LIVE.timeUrl}?at=${encodeURIComponent(commit)}&stored=1`, { cache: "no-store" }).then(async (r) => { if (r.ok) timeKeep(commit, await r.text()); }).catch(() => {});
  }, 300);
}
// A row clicked in Changes
function timeChoose(id) {
  const i = timeStops.findIndex((stop) => stop.id === id);
  if (i >= 0) timePick(i, { atOnce: true, row: false });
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
// After a version is drawn: busy until the tree is at rest (no longer than a few seconds)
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
  const at = timeStopAt(), held = (i) => Math.min(timeStops.length - 1, Math.max(0, i)), step = Math.sign(by);
  // Past one that couldn't be built, where there is another beyond it
  let next = held(at + by);
  while (timeBroken.has(timeStops[next]?.id) && timeStops[next + step]) next += step;
  if (next !== at) timePick(next);
};
function changesScroller() { return $("changesList").parentElement; }
// The row of a stop picked on the reel, in view. The list's own scroll moves nothing but the list
function showStopRow(id) {
  if (id === timeStops.at(-1)?.id) { changesFoot?.to({ again: true }); return; }
  changesFoot?.leave(600);
  changeRow(id)?.scrollIntoView({ block: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
}
// A date clicked is picked; the arrows step
const timeReel = $("timeRange");
timeReel.addEventListener("click", (e) => {
  const i = timeStops.findIndex((stop) => stop.id === e.target.closest(".time-day")?.dataset.id);
  if (i >= 0) timePick(i, { atOnce: true });
});
timeReel.addEventListener("keydown", (e) => {
  const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, Home: -Infinity, End: Infinity }[e.key];
  if (!by) return;
  e.preventDefault();
  timeStep(by);
});
// The tree's own gestures stay out of it, but for a scroll, which is the camera's here too
for (const type of ["pointerdown", "pointermove", "pointerup", "click", "dblclick", "keydown"]) $("timeSlider").addEventListener(type, (e) => e.stopPropagation());
$("timeSaid").addEventListener("click", () => { const stop = timeStops[timeStopAt()]; if (stop) timeTo(stop); });
addEventListener("resize", () => drawTimeSlider());
// The stops as the list has them, the one picked lit, and what came after it set back
function markTime() {
  timeStops = LIVE?.timeUrl ? [...(changesHeld.stops ?? [])].reverse().map(({ id, commit }) => ({ id, commit, when: allChanges().find((c) => c.id === id).at })) : [];
  // A stop picked that is one no more: where the tree stands says
  if (timeWant && !timeStop(timeWant)) timeWant = null;
  drawTimeSlider();
  // Over an open page the bar names the day in Live's place, and no live app
  const bar = $("liveMark");
  if (timeView) { bar.hidden = false; bar.textContent = `${STOP_WORDS.viewing} ${timeView.label}`; bar.classList.add("past"); }
  else if (bar.classList.contains("past")) { bar.classList.remove("past"); bar.textContent = STOP_WORDS.live; markLive(); }
  const after = new Set(timeView ? timeStops.slice(timeStopAt() + 1).map((stop) => stop.id) : []);
  for (const li of $("changesList").children) li.classList.toggle("after-time", mode === "tree" && after.has(li.dataset.id));
}
// Back to Live from the bar
$("treeBack").addEventListener("click", () => (timeStops.length ? timePick(timeStops.length - 1, { atOnce: true }) : timeLive()));
