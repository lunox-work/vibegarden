// ---------- What stands between two changes of the list -----------------------------------------
// The garden makes five changes ready by itself. Once it has, a row between two
// of them says how many others stand there; clicked, it opens to a line for
// each, and a line clicked is built like the five: it leaves the gap for the
// list, and says Building until it is in. One whose logic changed, as its code
// says, is a card that opens to those lines, with a button that looks for what
// changed on its pages: the same as a click on a line
// (docs/specs/2026-12-30-build-between-design.md and
// 2027-01-02-logic-cards-design.md; the host's side is src/host/stops.mjs)
const GAP_WORDS = {
  many: (n) => (n === 1 ? "1 change between" : `${n} changes between`), hint: "Click a line to build its before and after. It can take a minute or more.",
  find: "Find visual changes", takes: "It can take a minute or more.",
  logic: (n) => `${n} changed logic`, left: (n) => `and ${n} more`, read: "Logic is read from the code: some is missed, and a line can be wrong.", who: "Who gets in, read from the code:",
  wait: "Reading these changes…", unread: "Couldn’t read these changes.", unbuilt: "Couldn’t start. Try again.",
};
// Which are open, by the change at their older end. In this page alone
const gapsOpen = new Set();
// The cards in them that are, by their change
const gapCardsOpen = new Set();
// The lines read so far, by both ends: { older, newer, n, rows } newest first, with reading or failed
const gapLines = new Map();
// The lines asked for just now, and the last that couldn't be
const gapAsked = new Set();
let gapFailed = null;
const gapKey = ({ older, newer }) => `${older} ${newer}`;
// Only a garden that compares builds one: its token goes with what is asked
const gapsListed = () => (LIVE?.changesUrl && LIVE.visual?.token ? changesHeld.gaps : []);
// What its row says: drawn again only when this changes
function gapSays(gap) {
  if (!gapsOpen.has(gap.older)) return JSON.stringify(gap);
  const held = gapLines.get(gapKey(gap)), has = (id) => held?.rows?.some((c) => c.id === id);
  return JSON.stringify([gap, changesDay, !held?.rows && held?.reading, held?.failed, held?.rows?.map((c) => [c.id, c.logic, c.logicLeft]), held?.rows?.filter((c) => gapAsked.has(c.id)).map((c) => c.id), has(gapFailed) && gapFailed, held?.rows?.filter((c) => gapCardsOpen.has(c.id)).map((c) => c.id)]);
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
    // The one in focus says more now: the keyboard goes on from the same place in it
    if (at && !at.isConnected) { const item = [...held.children].find((li) => li.dataset.id === id); (item?.querySelector(`.${at.classList[0]}:not(:disabled)`) ?? item?.querySelector("button"))?.focus({ preventScroll: true }); }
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
  head.append(el("span", null, `${GAP_WORDS.many(gap.n)}${gap.logic ? ` · ${GAP_WORDS.logic(gap.logic)}` : ""}`));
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
  if (!open) {
    // Who gets in is said without opening it
    if (gap.who?.length) li.append(el("span", "gap-rule gap-who", GAP_WORDS.who), ...gapLogic(gap.who, gap.whoLeft));
    return li;
  }
  const held = gapRead(gap);
  if (!held.rows) { const say = el("p", "gap-say", held.failed ? GAP_WORDS.unread : GAP_WORDS.wait); say.setAttribute("role", "status"); li.append(say); return li; }
  const lines = el("ol", "gap-lines");
  // The oldest at the top, as the list
  lines.append(...[...held.rows].reverse().map((c) => gapItem(gap, c)));
  // What a click on a line costs, where there are any
  const says = [held.rows.every((c) => c.logic) ? null : GAP_WORDS.hint, gap.logic ? GAP_WORDS.read : null].filter(Boolean);
  if (says.length) li.append(el("p", "gap-say", says.join(" ")));
  li.append(lines);
  return li;
}
// What the code says of a change, a line each, as its card would say it
const gapLogic = (lines, left = 0) => [...lines.map((rule) => ruleWritten(el("span", "rule-line gap-rule"), rule)), ...(left ? [el("span", "gap-rule", GAP_WORDS.left(left))] : [])];
const gapAt = (older) => [...$("changesList").children].find((li) => li.dataset.gap === older);
function gapItem(gap, c) {
  const item = c.logic ? gapCard(gap, c) : gapLine(gap, c);
  item.dataset.id = c.id;
  item.dataset.says = JSON.stringify([c, changesDay, gapAsked.has(c.id), gapFailed === c.id, gapCardsOpen.has(c.id)]);
  if (gapFailed === c.id) { const say = el("p", "gap-say", GAP_WORDS.unbuilt); say.setAttribute("role", "status"); (item.querySelector(".gap-find") ?? item).append(say); }
  return item;
}
// One whose logic changed: closed, its words, how many lines it has and those
// of who gets in; open, every line, and what looks for a change on its pages
function gapCard(gap, c) {
  const item = el("li"), card = el("div", "change-card gap-card"), head = el("button", "change-head"), foot = el("div", "change-foot"), chips = el("div", "change-chips"), from = el("span", "gap-from"), open = gapCardsOpen.has(c.id);
  const turn = () => { if (open) gapCardsOpen.delete(c.id); else gapCardsOpen.add(c.id); gapsAgain(gap.older); };
  head.type = "button";
  head.setAttribute("aria-expanded", String(open));
  head.append(el("span", "change-label", c.kind === "prompt" ? c.text : c.label));
  head.onclick = turn;
  card.onclick = (e) => { if (!e.target.closest("button, .gap-logic, .gap-find") && !String(getSelection())) turn(); };
  card.classList.toggle("open", open);
  card.append(head);
  const lines = open ? c.logic : c.logic.filter((rule) => rule.access);
  if (lines.length) {
    const box = el("div", "gap-logic"), made = lines.map((rule) => ruleWritten(el("p", "rule-line gap-rule"), rule));
    if (open) { withMore(box, made, "more"); if (c.logicLeft) box.append(el("p", "gap-rule", GAP_WORDS.left(c.logicLeft))); } else box.append(...made.slice(0, 3));
    card.append(box);
  }
  if (open) {
    const find = el("div", "gap-find"), button = el("button", "copy mend-b gap-look", GAP_WORDS.find);
    button.type = "button";
    button.dataset.line = c.id;
    button.disabled = gapAsked.has(c.id);
    button.onclick = () => gapAsk(gap, c);
    find.append(button, el("span", "gap-takes", GAP_WORDS.takes));
    card.append(find);
  }
  chips.append(countOf("logic", `${c.logic.length + (c.logicLeft ?? 0)} logic`));
  from.append(el("span", null, makerOf(c)), el("span", null, dayText(c.at)));
  from.title = changeDate(c);
  foot.append(chips, from);
  card.append(foot);
  item.append(card);
  return item;
}
function gapLine(gap, c) {
  const item = el("li"), line = el("button", "gap-line"), from = el("span", "gap-from");
  line.type = "button";
  line.dataset.line = c.id;
  line.disabled = gapAsked.has(c.id);
  from.append(el("span", null, makerOf(c)), el("span", null, dayText(c.at)));
  from.title = changeDate(c);
  line.append(el("span", "gap-words", c.kind === "prompt" ? c.text : c.label), from);
  line.onclick = () => gapAsk(gap, c);
  item.append(line);
  return item;
}
// The lines of one that is open, asked for once. Those in hand stand while the
// garden says another number of them (one made since that looks the same)
function gapRead(gap) {
  const key = gapKey(gap), held = gapLines.get(key) ?? gapPart(gap);
  if (held && (held.reading || held.failed || (held.n === gap.n && (held.logic ?? 0) === (gap.logic ?? 0)))) return held;
  const next = { ...gap, reading: true, rows: held?.rows };
  gapLines.set(key, next);
  askJson(`${LIVE.changesUrl}?${new URLSearchParams({ older: gap.older, newer: gap.newer })}`, { cache: "no-store" })
    .then(({ list }) => gapLines.set(key, { ...gap, rows: list }), (error) => { console.warn(error); gapLines.set(key, held?.rows ? { ...held, n: gap.n, logic: gap.logic, stale: true } : { ...gap, failed: true }); })
    .then(() => gapsAgain(gap.older));
  return next;
}
// One that was part of a gap read before, until a line of it was built: its
// lines are in hand
function gapPart(gap) {
  for (const { older, newer, rows } of gapLines.values()) {
    if (!rows) continue;
    const from = newer === gap.newer ? 0 : rows.findIndex((c) => c.id === gap.newer) + 1, to = older === gap.older ? rows.length : rows.findIndex((c) => c.id === gap.older);
    if ((from || newer === gap.newer) && to >= from) { const part = { ...gap, n: to - from, logic: rows.slice(from, to).filter((c) => c.logic).length, rows: rows.slice(from, to) }; gapLines.set(gapKey(gap), part); return part; }
  }
  return null;
}
// Drawn again where the person is reading: the gap stays where it is on
// screen, and the list doesn't go to its foot
function gapsAgain(older) {
  const y = gapAt(older)?.getBoundingClientRect().top;
  changesFoot?.leave();
  renderChanges({ fly: false, place: false });
  const now = gapAt(older), by = now && y !== undefined ? now.getBoundingClientRect().top - y : 0;
  if (by) $("changesList").parentElement.scrollTop += by;
}
// One line clicked: the garden builds it after what it is at. Its card takes
// the line's place, between the two parts of the gap, both still open
async function gapAsk(gap, c) {
  if (gapAsked.has(c.id)) return;
  gapAsked.add(c.id);
  gapsOpen.add(c.id);
  gapFailed = null;
  gapsAgain(gap.older);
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
    gapsOpen.delete(c.id);
    gapFailed = c.id;
    gapsAgain(gap.older);
    gapAt(gap.older)?.querySelector(`[data-line="${CSS.escape(c.id)}"]`)?.focus({ preventScroll: true });
  }
}
