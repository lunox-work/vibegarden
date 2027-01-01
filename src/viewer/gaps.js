// ---------- What stands between two changes of the list -----------------------------------------
// The garden makes five changes ready by itself. Once it has, a row between two
// of them says how many others stand there; clicked, it opens to a line for
// each, and a line clicked is built like the five: it leaves the gap for the
// list, and says Building until it is in. One whose logic changed, as its code
// says, is in no gap: it stands between them as a card that opens to those
// lines, with a button that looks for what changed on its pages, which is what
// a click on a line does (docs/specs/2026-12-30-build-between-design.md and
// 2027-01-02-logic-cards-design.md; the host's side is src/host/stops.mjs)
const GAP_WORDS = {
  many: (n) => (n === 1 ? "1 change between" : `${n} changes between`), hint: "Click a line to build its before and after. It can take a minute or more.",
  find: "Find visual changes", takes: "It can take a minute or more.",
  left: (n) => `and ${n} more`, read: "Logic is read from the code: some is missed, and a line can be wrong.",
  wait: "Reading these changes…", unread: "Couldn’t read these changes.", unbuilt: "Couldn’t start. Try again.",
};
// Which are open, by the change at their older end. In this page alone
const gapsOpen = new Set();
// The cards of logic that are, by their change
const logicOpen = new Set();
// The lines read so far, by both ends: { older, newer, n, rows } newest first, with reading or failed
const gapLines = new Map();
// The lines asked for just now, and the last that couldn't be
const gapAsked = new Set();
let gapFailed = null;
const gapKey = ({ older, newer }) => `${older} ${newer}`;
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
const logicSays = (c) => JSON.stringify([c, changesDay, logicOpen.has(c.id), gapAsked.has(c.id), gapFailed === c.id]);
// What its row says: drawn again only when this changes
function gapSays(gap) {
  if (!gapsOpen.has(gap.older)) return JSON.stringify(gap);
  const held = gapLines.get(gapKey(gap)), has = (id) => held?.rows?.some((c) => c.id === id);
  return JSON.stringify([gap, changesDay, !held?.rows && held?.reading, held?.failed, held?.rows?.map((c) => c.id), held?.rows?.filter((c) => gapAsked.has(c.id)).map((c) => c.id), has(gapFailed) && gapFailed]);
}
// was: its row on screen. Only what says something else goes into it: a row
// replaced under the pointer or the keyboard loses the click or the place
function gapRow(gap, was = null) {
  const next = gapMade(gap);
  if (!was || was.className !== next.className) return next;
  const [oldHead, head] = [was, next].map((li) => li.querySelector(".gap-head"));
  if (oldHead.textContent !== head.textContent) oldHead.firstChild.textContent = head.textContent;
  oldHead.onclick = head.onclick;
  const held = was.querySelector(".gap-lines"), lines = next.querySelector(".gap-lines");
  if (held && lines) {
    const kept = new Map([...held.children].map((item) => [item.dataset.says, item])), at = held.contains(document.activeElement) ? document.activeElement : null, id = at?.closest("li").dataset.id;
    placeRows(held, [...lines.children].map((item) => kept.get(item.dataset.says) ?? item));
    // The one in focus says something else now: the keyboard goes on from it
    if (at && !at.isConnected) [...held.children].find((li) => li.dataset.id === id)?.querySelector("button").focus({ preventScroll: true });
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
  const lines = el("ol", "gap-lines");
  // The oldest at the top, as the list
  lines.append(...[...held.rows].reverse().map((c) => gapLine(gap, c)));
  li.append(el("p", "gap-say", GAP_WORDS.hint), lines);
  return li;
}
const gapAt = (older) => [...$("changesList").children].find((li) => li.dataset.gap === older);
function gapLine(gap, c) {
  const item = el("li"), line = el("button", "gap-line"), from = el("span", "gap-from");
  line.type = "button";
  line.dataset.line = c.id;
  line.disabled = gapAsked.has(c.id);
  from.append(el("span", null, makerOf(c)), el("span", null, dayText(c.at)));
  from.title = changeDate(c);
  line.append(el("span", "gap-words", c.kind === "prompt" ? c.text : c.label), from);
  line.onclick = () => { gapsOpen.add(c.id); gapAsk(() => gapAt(gap.older), c); };
  item.append(line);
  item.dataset.id = c.id;
  item.dataset.says = JSON.stringify([c, changesDay, gapAsked.has(c.id), gapFailed === c.id]);
  if (gapFailed === c.id) item.append(gapUnbuilt());
  return item;
}
const gapUnbuilt = () => { const say = el("p", "gap-say", GAP_WORDS.unbuilt); say.setAttribute("role", "status"); return say; };
// A change whose logic changed, with nothing of its pages looked at yet: a card
// like the others. Closed, its words, how many lines it has and those of who
// gets in; open, every line, and what looks for a change on its pages.
// same: under a card of the same maker and day, which says both
function logicCard(c, same) {
  const open = logicOpen.has(c.id), prompt = c.kind === "prompt", li = el("li", "change found"), from = el("p", "change-from"), card = el("div", "change-card"), head = el("button", "change-head"), foot = el("div", "change-foot"), chips = el("div", "change-chips"), on = el("span", "change-on", dayText(c.at));
  for (const [name, is] of [["open", open], ["prompt", prompt], ["follows", same]]) li.classList.toggle(name, is);
  li.dataset.id = c.id;
  const turn = () => {
    if (open) logicOpen.delete(c.id); else logicOpen.add(c.id);
    listAgain(() => changeRow(c.id));
    changeRow(c.id)?.querySelector(".change-head").focus({ preventScroll: true });
  };
  head.type = "button";
  head.title = on.title = changeDate(c);
  head.setAttribute("aria-expanded", String(open));
  head.append(el("span", prompt ? "change-label prompt-words" : "change-label", prompt ? c.text : c.label));
  head.onclick = turn;
  card.onclick = (e) => { if (!e.target.closest("button, .found-logic, .found-look") && !String(getSelection())) turn(); };
  from.append(makerMark(makerOf(c)), el("b", null, makerOf(c)), on);
  if (!prompt) card.append(head);
  const lines = open ? c.logic : c.logic.filter((rule) => rule.access).slice(0, 3);
  if (lines.length) {
    const box = el("div", "found-logic"), made = lines.map(ruleLine);
    if (open) withMore(box, made, "more"); else box.append(...made);
    if (open && c.logicLeft) box.append(el("p", "rule-line", GAP_WORDS.left(c.logicLeft)));
    if (open) box.append(el("p", "found-read", GAP_WORDS.read));
    card.append(box);
  }
  if (open) {
    const look = el("div", "found-look"), button = el("button", "copy mend-b", GAP_WORDS.find);
    button.type = "button";
    button.dataset.line = c.id;
    button.disabled = gapAsked.has(c.id);
    button.onclick = () => gapAsk(() => changeRow(c.id), c);
    look.append(button, gapFailed === c.id ? gapUnbuilt() : el("span", "found-takes", GAP_WORDS.takes));
    card.append(look);
  }
  chips.append(countOf("logic", `${c.logic.length + (c.logicLeft ?? 0)} logic`));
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
// One asked for, by its line or its card's button: the garden builds it after
// what it is at. Its card takes the place, between the two parts of a gap,
// both still open. at: finds what was clicked
async function gapAsk(at, c) {
  if (gapAsked.has(c.id)) return;
  gapAsked.add(c.id);
  gapFailed = null;
  listAgain(at);
  try {
    const next = await askJson(`${LIVE.changesUrl}?${new URLSearchParams({ add: c.id })}`, { method: "POST", cache: "no-store", headers: { "x-vibegarden-visual": LIVE.visual.token } });
    gapAsked.delete(c.id);
    changesFoot?.leave();
    changesReceive(next);
    const head = changeRow(c.id)?.querySelector(".change-head");
    head?.focus({ preventScroll: true });
    head?.closest(".change").scrollIntoView({ block: "nearest" });
  } catch (error) {
    console.warn(error);
    gapAsked.delete(c.id);
    if (!logicOpen.has(c.id)) gapsOpen.delete(c.id);
    gapFailed = c.id;
    listAgain(at);
    at()?.querySelector(`[data-line="${CSS.escape(c.id)}"]`)?.focus({ preventScroll: true });
  }
}
