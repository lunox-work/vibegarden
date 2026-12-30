// ---------- What stands between two changes of the list -----------------------------------------
// The garden makes five changes ready by itself. Once it has, a row between two
// of them says how many others stand there; clicked, it opens to a line for
// each, and a line clicked is built like the five: it leaves the gap for the
// list, and says Building until it is in. A line never looks like a card: a card
// opens at once, a line takes a minute
// (docs/specs/2026-12-30-build-between-design.md; the host's side is
// src/host/stops.mjs)
const GAP_WORDS = {
  many: (n) => (n === 1 ? "1 change between" : `${n} changes between`), hint: "Click one to build its before and after. It can take a minute or more.",
  wait: "Reading these changes…", unread: "Couldn’t read these changes.", unbuilt: "Couldn’t start. Try again.",
};
// Which are open, by the change at their older end. In this page alone
const gapsOpen = new Set();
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
  if (!gapsOpen.has(gap.older)) return `${gap.newer}|${gap.n}`;
  const held = gapLines.get(gapKey(gap)), has = (id) => held?.rows?.some((c) => c.id === id);
  return JSON.stringify([gap, changesDay, held?.reading, held?.failed, held?.rows?.map((c) => c.id), held?.rows?.filter((c) => gapAsked.has(c.id)).map((c) => c.id), has(gapFailed) && gapFailed]);
}
function gapRow(gap) {
  const open = gapsOpen.has(gap.older), li = el("li", open ? "gap open" : "gap"), head = el("button", "gap-head");
  li.dataset.gap = gap.older;
  head.type = "button";
  head.setAttribute("aria-expanded", String(open));
  head.append(el("span", null, GAP_WORDS.many(gap.n)));
  head.onclick = () => {
    if (open) gapsOpen.delete(gap.older); else gapsOpen.add(gap.older);
    gapFailed = null;
    // Read again where it couldn't be
    if (gapLines.get(gapKey(gap))?.failed) gapLines.delete(gapKey(gap));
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
  line.onclick = () => gapAsk(gap, c);
  item.append(line);
  if (gapFailed === c.id) { const say = el("p", "gap-say", GAP_WORDS.unbuilt); say.setAttribute("role", "status"); item.append(say); }
  return item;
}
// The lines of one that is open, asked for once. Those in hand stand while the
// garden says another number of them (one made since that looks the same)
function gapRead(gap) {
  const key = gapKey(gap), held = gapLines.get(key) ?? gapPart(gap);
  if (held && (held.reading || held.failed || held.n === gap.n)) return held;
  const next = { ...gap, reading: true, rows: held?.rows };
  gapLines.set(key, next);
  askJson(`${LIVE.changesUrl}?${new URLSearchParams({ older: gap.older, newer: gap.newer })}`, { cache: "no-store" })
    .then(({ list }) => gapLines.set(key, { ...gap, rows: list }), (error) => { console.warn(error); gapLines.set(key, held?.rows ? { ...held, n: gap.n } : { ...gap, failed: true }); })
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
