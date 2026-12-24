// ---------- A change, every page of it before and after ------------------------------------------
// A change's card clicked in Changes: in the tree's place, each page it
// changed before and after, one under another in the order of the card's own
// buttons. One of those buttons narrows it to that page (visual.js), and the
// same button again brings them all back. The list beside it stays the app's.
// It is held as an open page is (`replay`, page.js), of no page: its target
// has no path, and its change has parts, a comparison each. One is asked for
// as it comes near, a few at a time: a change may touch every page there is
const WHOLE_WORDS = {
  title: "Before and after", line: "In change", wait: "Getting its pages ready…", more: "Getting the other pages ready…",
  none: "There is no before and after of this change.", pages: "No pages changed", same: "No visible changes",
};
const WHOLE_AT_ONCE = 2;
const wholeShown = () => (mode === "replay" && replay?.change?.whole ? replay.change : null);
// behind: only what changed on none of its pages, the pages put away until it
// is asked for again
function openWhole(c, behind = false) {
  lightChangedPage(null);
  if (narrow()) openPanel("changesPanel", false);
  const shown = wholeShown();
  if (shown?.id === c.id) {
    if (!!shown.behind === behind) return;
    shown.behind = behind;
    changedChipsAgain();
    wholeAgain();
    shown.frame?.scrollTo({ top: 0 });
    return;
  }
  // One still being made ready goes before the others (want, src/host/stops.mjs)
  const stop = stopOf(c);
  if (stop?.state === "building" && stop.commit && LIVE.timeUrl) pastSaid(stop.commit, true).catch(() => {});
  const target = { id: `change:${c.id}`, type: "change", role, path: null, label: WHOLE_WORDS.title, status: "observed", evidence: [], whole: true };
  choose(target.id, { page: target, change: { id: c.id, whole: true, behind, role, parts: [] } });
}
// Its part of the page: a comparison for each page there is one of
function fillWhole(change, frame, asking) {
  Object.assign(change, { parts: [], queue: [], going: 0, asking, list: el("div", "changed-list"), note: el("p", "changed-message changed-note"), rules: null });
  change.note.setAttribute("role", "status");
  frame.append(change.note, change.list);
  change.near = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      change.near.unobserve(target);
      const part = change.parts.find((one) => one.frame === target);
      if (part) change.queue.push(part);
    }
    askWhole(change);
  }, { root: frame, rootMargin: "600px 0px" });
  asking.signal.addEventListener("abort", () => change.near.disconnect(), { once: true });
  wholeAgain();
}
function askWhole(change) {
  while (change.going < WHOLE_AT_ONCE && change.queue.length) {
    const part = change.queue.shift();
    if (!part.frame.isConnected) continue;
    change.going++;
    part.ask().then(() => { change.going--; askWhole(change); });
  }
}
function wholePart(change, c, path, n) {
  const box = el("section", "changed-part"), head = el("h2", "changed-name"), go = el("button", null, n.label);
  const part = { id: c.id, path, role: n.role, frame: box };
  go.type = "button";
  go.title = `${seeWords()}: ${path}`;
  go.onclick = () => openChangedPage(changedNode(c, path) ?? removedPage(c, path) ?? n, c);
  head.append(go);
  if (n.label !== path) head.append(el("code", null, path));
  box.append(head);
  part.ask = compareIn(part, box, change.asking, { whole: true });
  return part;
}
// One tried again, in its place
function wholeReopen(change, part) {
  for (const child of [...part.frame.children].slice(1)) child.remove();
  part.ask = compareIn(part, part.frame, change.asking, { whole: true });
  change.queue.push(part);
  askWhole(change);
}
// The pages it has now, as the host finds them: one comes in at its place, and
// one found to have nothing to show goes
function wholeAgain() {
  const change = wholeShown() ?? null, c = change?.list && changeById(change.id);
  if (!c) return;
  const were = new Map(change.parts.map((part) => [`${part.role} ${part.path}`, part])), paths = chipOrder(c);
  change.parts = openPages(c).length ? paths.filter((path) => changedPageState(c, path) === "open").map((path) => {
    const n = changedNode(c, path) ?? removedPage(c, path);
    return n && (were.get(`${n.role} ${path}`) ?? wholePart(change, c, path, n));
  }).filter(Boolean) : [];
  placeRows(change.list, change.parts.map((part) => part.frame));
  const known = new Set(were.values());
  for (const part of change.parts) if (!known.has(part)) change.near.observe(part.frame);
  const some = change.parts.length > 0, coming = paths.some((path) => changedPageState(c, path) === "coming") || (!some && changeState(c) === "coming");
  change.note.textContent = coming ? (some ? WHOLE_WORDS.more : WHOLE_WORDS.wait) : some ? ""
    : stopOf(c)?.why ?? (!changedPages(c).length ? WHOLE_WORDS.pages : !touchedPages(c).length ? WHOLE_WORDS.same : WHOLE_WORDS.none);
  // What changed behind no page there is one of, here
  const rules = some ? pagelessRules(c) : changedRules(c), key = JSON.stringify(rules);
  const alone = !!change.behind && some && rules.length > 0;
  change.list.hidden = change.note.hidden = alone;
  change.frame?.classList.toggle("behind-alone", alone);
  if (change.rules?.dataset.key === key || (!change.rules && !rules.length)) return;
  change.rules?.remove();
  change.rules = null;
  if (!rules.length) return;
  change.rules = el("div", "changed-said");
  change.rules.dataset.key = key;
  change.rules.append(rulesPanel(rules, null));
  change.list.before(change.rules);
}
