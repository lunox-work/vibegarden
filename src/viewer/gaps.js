// ---------- What stands between two changes of the list -----------------------------------------
// The garden makes five changes ready by itself. Once it has, a row between two
// of them says how many others stand there; clicked, it opens to
// a card for each, its outline dotted as nothing of it is built, under the day
// it is of. One alone is that card, with no row to open.
// A click on one builds its day, as the button does that is in the date's place
// while the day is pointed at, and another builds all of the gap. What is built
// is listed like the five, and says Building until it is in: only then does it
// open, where there is something to show (opensNow, ready.js). One whose logic
// changed, as its code says, is in no gap: it stands between them as a card,
// and opens as any other does, in the tree's place (whole-change.js), to its
// logic and a button that looks for what changed on its pages
// (docs/specs/2026-12-30-build-between-design.md and
// 2027-01-02-logic-cards-design.md; the host's side is src/host/stops.mjs)
const GAP_WORDS = {
  many: (n) => `${n} changes between`, all: "Build all", day: "Build",
  builds: (n, day) => `Build the before and after of ${n === 1 ? "the change" : `all ${n} changes`}${day ? ` from ${day}` : " between"}. ${n === 1 ? "It" : "Each"} can take a minute or more.`,
  find: "Find visual changes", takes: "It can take a minute or more.",
  left: (n) => `and ${n} more`, read: "Logic is read from the code: some is missed, and a line can be wrong.",
  wait: "Reading these changes…", unread: "Couldn’t read these changes.", unbuilt: "Couldn’t start. Try again.",
};
// Which are open, by the change at their older end. In this page alone
const gapsOpen = new Set();
// The lines read so far, by both ends: { older, newer, n, rows } newest first, with reading or failed
const gapLines = new Map();
// The changes asked for just now, and what couldn't be last: a change, a day of a gap or a gap
const gapAsked = new Set();
let gapFailed = null;
const gapKey = ({ older, newer }) => `${older} ${newer}`;
// One day of a gap (gapDay)
const dayKey = (gap, day) => `${gapKey(gap)} ${day}`;
// Only a garden that compares builds one: its token goes with what is asked
const gapsListed = () => (LIVE?.changesUrl && LIVE.visual?.token ? changesHeld.gaps : []);
// One that left a gap the person has open parts it: both parts stay open
const logicKnown = new Set();
function logicListed() {
  const list = LIVE?.changesUrl && LIVE.visual?.token ? changesHeld.logic : [];
  for (const { id } of list) {
    if (logicKnown.has(id)) continue;
    logicKnown.add(id);
    if ([...gapLines.values()].some((held) => gapsOpen.has(held.older) && held.rows?.some((c) => c.id === id))) gapsOpen.add(id);
  }
  return list;
}
const logicSays = (c) => JSON.stringify([c, changesDay, gapAsked.has(c.id)]);
// What its row says: drawn again only when this changes
function gapSays(gap) {
  if (gap.rows) return JSON.stringify([gap, changesDay, gapAsked.has(gap.rows[0].id), !!gapFailed?.startsWith(gapKey(gap))]);
  if (!gapsOpen.has(gap.older)) return JSON.stringify(gap);
  const held = gapLines.get(gapKey(gap));
  return JSON.stringify([gap, changesDay, gapFailed?.startsWith(gapKey(gap)) && gapFailed, !held?.rows && held?.reading, held?.failed, held?.rows?.map((c) => [c.id, gapAsked.has(c.id)])]);
}
// was: its row on screen. Only what says something else goes into it: a row
// replaced under the pointer or the keyboard loses the click or the place
function gapRow(gap, was = null) {
  const next = gapMade(gap);
  if (!was || gap.rows || was.className !== next.className) return next;
  const [oldHead, head] = [was, next].map((li) => li.querySelector(".gap-head"));
  if (oldHead.textContent !== head.textContent) oldHead.firstChild.textContent = head.textContent;
  oldHead.onclick = head.onclick;
  // Each day that says the same stays, with what is pointed at or in focus in it
  const held = was.querySelector(".gap-lines"), lines = next.querySelector(".gap-lines");
  if (held && lines) {
    const kept = new Map([...held.children].map((item) => [item.dataset.says, item])), at = held.contains(document.activeElement) ? document.activeElement : null, id = at?.closest("li.change")?.dataset.id;
    placeRows(held, [...lines.children].map((item) => kept.get(item.dataset.says) ?? item));
    // The one in focus says something else now: the keyboard goes on from it
    if (at && !at.isConnected) [...held.querySelectorAll("li.change")].find((li) => li.dataset.id === id)?.querySelector("button").focus({ preventScroll: true });
  }
  // The list itself is never taken out: what is in focus or pointed at in it would be let go of
  const stays = held && lines ? held : null;
  for (const child of [...was.children]) if (child !== oldHead && child !== stays) child.remove();
  const rest = [...next.children].filter((child) => child !== head && !(stays && child === lines));
  if (stays) stays.before(...rest); else was.append(...rest);
  return was;
}
function gapMade(gap) {
  const open = gapsOpen.has(gap.older), li = el("li", open ? "gap open" : "gap"), head = el("button", "gap-head");
  li.dataset.gap = gap.older;
  if (gap.rows) {
    const lines = el("ol", "gap-lines");
    li.className = "gap lone";
    lines.append(gapDay(gap, gap.rows, 0));
    li.append(lines);
    return li;
  }
  head.type = "button";
  head.setAttribute("aria-expanded", String(open));
  head.append(el("span", null, GAP_WORDS.many(gap.n)));
  head.onclick = () => {
    if (open) gapsOpen.delete(gap.older); else gapsOpen.add(gap.older);
    gapFailed = null;
    // Read again where it couldn't be
    const held = gapLines.get(gapKey(gap));
    if (held?.failed) gapLines.delete(gapKey(gap)); else if (held?.stale) held.n = null;
    gapsAgain(gap.older);
    gapAt(gap.older)?.querySelector(".gap-head").focus({ preventScroll: true });
  };
  li.append(head);
  if (!open) return li;
  const held = gapRead(gap);
  if (!held.rows) { const say = el("p", "gap-say", held.failed ? GAP_WORDS.unread : GAP_WORDS.wait); say.setAttribute("role", "status"); li.append(say); return li; }
  const lines = el("ol", "gap-lines"), rows = [...held.rows].reverse();
  // The oldest at the top, as the list
  lines.append(...rows.flatMap((c, i) => (sameMaker(rows[i - 1], c) ? [] : [gapDay(gap, rows, i)])));
  if (gap.n > 1) li.append(buildButton(gap, gapKey(gap), GAP_WORDS.all, held.rows, GAP_WORDS.builds(gap.n)));
  if (gapFailed === gapKey(gap)) li.append(gapUnbuilt());
  li.append(lines);
  return li;
}
const gapAt = (older) => [...$("changesList").children].find((li) => li.dataset.gap === older);
const gapUnbuilt = () => { const say = el("p", "gap-say", GAP_WORDS.unbuilt); say.setAttribute("role", "status"); return say; };
// Under a card of the same maker and day, which says both for the two
const sameMaker = (over, c) => !!over && makerOf(over) === makerOf(c) && dayOf(over.at) === dayOf(c.at);
// What builds some changes of a gap, as a button. key: which (gapBuild)
function buildButton(gap, key, words, rows, title) {
  const button = el("button", "build-b");
  button.dataset.key = key;
  button.type = "button";
  button.innerHTML = VISUAL;
  button.append(el("span", null, words));
  button.title = title;
  button.setAttribute("aria-label", title);
  button.disabled = rows.some((c) => gapAsked.has(c.id));
  button.onclick = () => gapBuild(gap, key, rows);
  return button;
}
// The changes of one maker on one day, from the i-th on: the maker and the day
// once over them, in view as long as they are. In the day's place while any is
// pointed at, what builds that day: every change of it in this gap
function gapDay(gap, rows, i) {
  const c = rows[i], day = dayOf(c.at), end = rows.findIndex((one, k) => k > i && !sameMaker(c, one)), its = rows.slice(i, end < 0 ? rows.length : end), all = rows.filter((one) => dayOf(one.at) === day).reverse();
  const li = el("li", "gap-day"), from = el("p", "change-from"), swap = el("span", "day-swap"), on = el("span", "change-on", dayText(c.at)), cards = el("ol", "gap-cards"), key = dayKey(gap, day), title = GAP_WORDS.builds(all.length, dayText(c.at));
  const button = buildButton(gap, key, all.length > 1 ? `${GAP_WORDS.day} ${all.length}` : GAP_WORDS.day, all, title);
  on.title = new Date(c.at).toLocaleDateString(undefined, { dateStyle: "long" });
  swap.append(on, button);
  from.append(makerMark(makerOf(c)), el("b", null, makerOf(c)), swap);
  cards.append(...its.map((one) => bareCard(one, "unbuilt", true, () => gapBuild(gap, key, all, one), title)));
  li.append(from, ...(gapFailed === key ? [gapUnbuilt()] : []), cards);
  li.dataset.says = JSON.stringify([its, all.length, changesDay, gapFailed === key, all.map((one) => gapAsked.has(one.id))]);
  return li;
}
// The card of a change that isn't built, as the others are: its words, how many
// lines of logic it has and those of who gets in. Asked for, it says Building
// at once, and what may come of it is in grey. same: under one of the same
// maker and day, which says both for the two. onclick, title: what a click does,
// where it isn't to open it
function bareCard(c, cls, same, onclick = () => pickRow(c), title = changeDate(c)) {
  const prompt = c.kind === "prompt", asked = gapAsked.has(c.id), li = el("li", `change ${cls}`), from = el("p", "change-from"), card = el("div", "change-card"), head = el("button", "change-head"), foot = el("div", "change-foot"), chips = el("div", "change-chips"), on = el("span", "change-on", asked ? null : dayText(c.at));
  if (asked) { on.classList.add("stop-on", "is-building"); on.append(el("span", "stop-say", `${STOP_WORDS.building} · ${dayText(c.at)}`)); }
  li.classList.toggle("prompt", prompt);
  li.classList.toggle("follows", same && (!asked || cls === "unbuilt"));
  li.dataset.id = c.id;
  head.type = "button";
  head.title = title;
  on.title = changeDate(c);
  head.append(el("span", prompt ? "change-label prompt-words" : "change-label", prompt ? c.text : c.label));
  head.onclick = onclick;
  li.onclick = (e) => { if (!e.target.closest("button") && !String(getSelection())) onclick(); };
  from.append(makerMark(makerOf(c)), el("b", null, makerOf(c)), on);
  if (!prompt) card.append(head);
  const words = logicWords(c), access = changedRules(c).filter((rule) => rule.access).slice(0, 3);
  if (access.length) { const box = el("div", "found-logic"); box.append(...access.map(ruleLine)); card.append(box); }
  chips.append(...(asked ? [visualCount(c)] : []), ...(words ? [countOf("logic", words)] : []));
  foot.append(chips, changeTime(c));
  card.append(foot);
  li.append(...(prompt ? [head] : []), from, card);
  return li;
}
// The lines of one that is open, asked for once. Those in hand stand while the
// garden says another number of them (one made since that looks the same)
function gapRead(gap) {
  const key = gapKey(gap), held = gapLines.get(key) ?? gapPart(gap);
  if (held && (held.reading || held.failed || (held.n === gap.n))) return held;
  const next = { ...gap, reading: true, rows: held?.rows };
  gapLines.set(key, next);
  askJson(`${LIVE.changesUrl}?${new URLSearchParams({ older: gap.older, newer: gap.newer })}`, { cache: "no-store" })
    .then(({ list }) => gapLines.set(key, { ...gap, rows: list }), (error) => { console.warn(error); gapLines.set(key, held?.rows ? { ...held, n: gap.n, stale: true } : { ...gap, failed: true }); })
    .then(() => gapsAgain(gap.older));
  return next;
}
// One that was part of a gap read before, until a line of it was built: its
// lines are in hand
function gapPart(gap) {
  for (const { older, newer, rows } of gapLines.values()) {
    if (!rows) continue;
    const from = newer === gap.newer ? 0 : rows.findIndex((c) => c.id === gap.newer) + 1, to = older === gap.older ? rows.length : rows.findIndex((c) => c.id === gap.older);
    if ((from || newer === gap.newer) && to >= from) { const part = { ...gap, n: to - from, rows: rows.slice(from, to) }; gapLines.set(gapKey(gap), part); return part; }
  }
  return null;
}
// Drawn again where the person is reading: what they clicked stays where it is
// on screen, and the list doesn't go to its foot. at: finds it, before and after
function listAgain(at) {
  const y = at()?.getBoundingClientRect().top;
  changesFoot?.leave();
  renderChanges({ fly: false, place: false });
  const now = at(), by = now && y !== undefined ? now.getBoundingClientRect().top - y : 0;
  if (by) $("changesList").parentElement.scrollTop += by;
}
const gapsAgain = (older) => listAgain(() => gapAt(older));
const gapPost = (search) => askJson(`${LIVE.changesUrl}?${new URLSearchParams(search)}`, { method: "POST", cache: "no-store", headers: { "x-vibegarden-visual": LIVE.visual.token } });
// So many in one request: each is named in its address
const GAP_POST = 100;
// Asked for, the newest first: the garden builds them after what it is at, and
// each has its card in the list, between the parts of the gap it was in, which
// stay open. at: finds what stays where it is on screen. failed: what
// is said to have failed. Whether they could be
async function gapAskFor(rows, at, failed) {
  const ids = rows.map((c) => c.id), parted = ids.filter((id) => !gapsOpen.has(id) && gapsListed().some((gap) => gapsOpen.has(gap.older) && gapLines.get(gapKey(gap))?.rows?.some((c) => c.id === id)));
  const again = () => { listAgain(at); wholeAgain(); };
  for (const id of ids) gapAsked.add(id);
  for (const id of parted) gapsOpen.add(id);
  gapFailed = null;
  again();
  try {
    let next;
    for (let i = 0; i < ids.length; i += GAP_POST) next = await gapPost(ids.slice(i, i + GAP_POST).map((id) => ["add", id]));
    for (const id of ids) gapAsked.delete(id);
    changesFoot?.leave();
    changesReceive(next);
    return true;
  } catch (error) {
    console.warn(error);
    for (const id of ids) gapAsked.delete(id);
    for (const id of parted) gapsOpen.delete(id);
    gapFailed = failed;
    again();
    return false;
  }
}
// The one that is open, by the button over its logic: the keyboard stays there
async function gapAsk(c) {
  if (gapAsked.has(c.id)) return;
  const reads = () => (wholeShown()?.id === c.id ? wholeShown() : null), asking = gapAskFor([c], () => changeRow(c.id), c.id);
  reads()?.note.focus({ preventScroll: true });
  if (!await asking) reads()?.find?.querySelector("button").focus({ preventScroll: true });
}
// Those of a day, or all of a gap. key: which, where it couldn't be. on: the
// one that was clicked: it is built first, and the keyboard goes on from it
async function gapBuild(gap, key, rows, on = null) {
  if (rows.some((c) => gapAsked.has(c.id))) return;
  const at = () => gapAt(gap.older);
  if (await gapAskFor(on ? [on, ...rows.filter((c) => c !== on)] : rows, at, key)) {
    const li = changeRow((on ?? rows.at(-1)).id);
    li?.querySelector(".change-head").focus({ preventScroll: true });
    if (on) li?.scrollIntoView({ block: "nearest" });
  } else [...at()?.querySelectorAll(".build-b") ?? []].find((b) => b.dataset.key === key)?.focus({ preventScroll: true });
}
