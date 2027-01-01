// ---------- A change, every page of it before and after ------------------------------------------
// A change's card clicked in Changes: in the tree's place, each page it
// changed before and after, one under another in the order of the card's own
// buttons. One of those buttons narrows it to that page (visual.js), and the
// same button again brings them all back. The list beside it stays the app's
// all the while (inChange).
// It is held as an open page is (`replay`, page.js), of no page: its target
// has no path, and its change has parts, a comparison each. One is asked for
// as it comes near, a few at a time: a change may touch every page there is
const WHOLE_WORDS = {
  title: "Before and after", line: "In change", wait: "Getting its pages ready…", look: "Looking for visual changes… It can take a minute or more.", more: "Getting the other pages ready…",
  none: "There is no before and after of this change.", same: "No visible changes",
};
const WHOLE_AT_ONCE = 2;
const wholeShown = () => (mode === "replay" && replay?.change?.whole ? replay.change : null);
// The change being looked through: all of its pages, or one of them come to by
// its button (within, openChangedPage in changes.js). The list beside it stays
// the app's from page to page, this change marked in it; on a phone an open
// page has a list of its own
const inChange = () => (mode === "replay" && (replay?.change?.whole || (replay?.change?.within && !narrow())) ? replay.change : null);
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
  Object.assign(change, { parts: [], bare: new Set(), queue: [], going: 0, asking, list: el("div", "changed-list"), note: el("p", "changed-message changed-note"), rules: null, asked: null });
  change.note.setAttribute("role", "status");
  change.note.tabIndex = -1;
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
    part.ask().then(() => { change.going--; wholeShared(change); askWhole(change); });
  }
  // Those in view are in, or there are none to wait for
  if (!change.going) change.settle?.();
}
// What a frozen page shows, to tell whether another shows the same: its main
// content, with any heading or dialog outside it. A menu around it marks the
// page it is on, so it doesn't count; a page that names no main content is
// taken whole. What nobody sees (ids, labels, addresses) is left out. null
// where there is nothing to go by
function contentOf(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const node of doc.querySelectorAll("script, style, link, meta, noscript")) node.remove();
  const filled = (node) => !!node && (!!node.textContent.trim() || !!node.querySelector("img, svg, video, canvas, input"));
  const main = [...doc.querySelectorAll("main, [role=main]")].find(filled) ?? doc.body;
  if (!filled(main)) return null;
  const beside = [...doc.querySelectorAll("h1, h2, dialog, [role=dialog], [role=alertdialog]")].filter((node) => !main.contains(node));
  for (const top of [main, ...beside]) for (const node of [top, ...top.querySelectorAll("*")]) {
    for (const { name } of [...node.attributes]) if (/^(id|for|name|title|aria-.*|data-.*)$/.test(name) || (name === "href" && node.localName === "a")) node.removeAttribute(name);
  }
  return [main, ...beside].map((node) => node.outerHTML.replace(/\s+/g, " ")).join("\n");
}
// All that a comparison says and shows, in one string: null for one with a
// side that didn't open, which is said for each page
function comparisonLooks({ before, after, kind, boxes, groups, rules, asked }, htmlOf) {
  const sides = [["before", before], ["after", after]].map(([name, side]) => {
    if (side.absent) return "absent";
    const html = side.html ?? htmlOf(name), content = html && contentOf(html);
    return content ? [content, side.as, !!side.loose] : null;
  });
  return sides.includes(null) ? null : JSON.stringify([kind, sides, boxes, groups, rules, asked]);
}
// The one name for pages that all stand under one address, "/docs/*": null
// where they share no start, or the change has another page there that isn't
// one of them
function sharedUnder(paths, all) {
  const split = (path) => path.split("/").filter(Boolean), [one, ...rest] = paths.map(split);
  let n = 0;
  while (n < one.length && rest.every((parts) => parts[n] === one[n])) n++;
  if (!n) return null;
  const under = `/${one.slice(0, n).join("/")}`;
  return all.some((path) => !paths.includes(path) && (path === under || path.startsWith(`${under}/`))) ? null : `${under}/*`;
}
// Pages that came out the same stand once, under one name or all of theirs, at
// the first one's place: a check before every page, say, that stopped each at
// one screen. Each keeps its button over the pages
function wholeShared(change) {
  const firsts = new Map(), all = change.parts.map((part) => part.path);
  for (const part of change.parts) {
    const first = part.looks ? firsts.get(part.looks) : null;
    if (first) first.push(part); else firsts.set(part.looks ?? part, [part]);
  }
  for (const [first, ...others] of firsts.values()) {
    const paths = [first, ...others].map((part) => part.path), under = others.length ? sharedUnder(paths, all) : null;
    const key = others.length ? [under ?? "", ...paths].join("\n") : "", was = first.frame.querySelector(":scope > .changed-shared"), own = first.frame.firstElementChild;
    first.frame.hidden = false;
    for (const part of others) part.frame.hidden = true;
    own.hidden = !!under;
    if ((was?.dataset.key ?? "") === key) continue;
    was?.remove();
    if (!others.length) continue;
    const box = el("div", "changed-shared");
    box.dataset.key = key;
    if (under) { const name = el("h2", "changed-name"), words = el("span"); words.append(pageMark(), under); name.append(words); name.title = paths.join("\n"); box.append(name); }
    else box.append(...others.map((part) => part.name()));
    own.after(box);
  }
}
function wholePart(change, c, path, n) {
  const box = el("section", "changed-part"), part = { id: c.id, path, role: n.role, frame: box };
  part.name = () => {
    const head = el("h2", "changed-name"), go = el("button"), on = steppedOn(path);
    go.append(pageMark(), n.label);
    go.type = "button";
    go.title = `${seeWords()}: ${on}`;
    go.onclick = () => openChangedPage(changedNode(c, path) ?? removedPage(c, path) ?? n, c);
    head.append(go);
    if (n.label !== on) head.append(el("code", null, on));
    return head;
  };
  box.append(part.name());
  part.ask = compareIn(part, box, change.asking, { whole: true });
  return part;
}
// One tried again, in its place
function wholeReopen(change, part) {
  for (const child of [...part.frame.children].slice(1)) child.remove();
  part.looks = null;
  wholeShared(change);
  part.ask = compareIn(part, part.frame, change.asking, { whole: true });
  change.queue.push(part);
  askWhole(change);
}
// A page that looks the same has no place among them, only its lines after
// them all: known from the host, or once its own comparison is in
const wholeKey = (n, path) => `${n.role} ${path}`;
function sameInWhole(change, n, path) {
  const state = compared?.pages[change.id]?.[n.role]?.[path];
  return state ? state === "rule" && changedRules(change).some((rule) => rule.pages?.includes(path)) : change.bare.has(wholeKey(n, path));
}
function wholeBare(part) {
  const change = wholeShown();
  if (change?.id !== part.id) return;
  change.bare.add(wholeKey(part, part.path));
  wholeAgain();
}
// What was asked for on a page that isn't here because it looks the same: with
// the page's name, over the lines of what changed behind it
function wholeAsked(change, c) {
  const alike = (path) => { const state = changedPageState(c, path); return ALIKE.includes(state) || ruledPage(c, path) || sameInWhole(change, changedNode(c, path) ?? { role }, path); };
  const edits = (c.pinned ?? []).filter(({ path }) => alike(path)), unsure = ({ path }) => changedPageState(c, path) === "unsure" || partlySeen(c, path);
  const say = (edit) => (unsure(edit) ? CHANGED_WORDS.unsure : changedRules(c).some((rule) => rule.pages?.includes(edit.path)) ? ASKED_WORDS.behind : ASKED_WORDS.same);
  const named = edits.map((edit) => [{ ...edit, part: `${pageForChange(edit.path)?.label ?? edit.path} · ${edit.part}` }, say(edit)]), key = JSON.stringify(named);
  if ((change.asked?.dataset.key ?? "[]") === key) return;
  change.asked?.remove();
  change.asked = null;
  if (!edits.length) return;
  change.asked = el("div", "changed-said changed-last changed-asked-same");
  change.asked.dataset.key = key;
  change.asked.append(...named.map(([edit, words]) => askedItem(edit, words)));
  change.list.after(change.asked);
}
// What its agent took the person to ask for, of the pages that aren't here and of none
function wholeUnderstood(change, items) {
  const key = JSON.stringify(items);
  if ((change.understood?.dataset.key ?? "[]") === key) return;
  change.understood?.remove();
  change.understood = null;
  if (!items.length) return;
  change.understood = understoodAlone(items);
  change.understood.classList.add("changed-last");
  change.understood.dataset.key = key;
  (change.asked ?? change.list).after(change.understood);
}
// A line on several of its pages, a menu's in the layout round them, say:
// once, after them all, with the pages it is on. Settled when first asked, so
// none goes or stands twice as pages come in. One found for what was asked
// stands under that, on its page
function wholeOnce(change, { file, name, asked }) {
  const c = changeById(change.id), key = `${file}\n${name}`, known = (change.once ??= new Map());
  if (!c || asked?.length) return false;
  if (!known.has(key)) {
    const rule = changedRules(c).find((one) => one.file === file && one.name === name);
    if (!rule) return false;
    known.set(key, touchedPages(c).filter((path) => rule.pages?.includes(path)).length > 1);
  }
  return known.get(key);
}
// One between whose pages nobody has looked at: what looks at
// them, where they will stand. asks: it is there
function wholeFind(change, c, asks) {
  const key = asks ? JSON.stringify([c.id, gapFailed === c.id]) : "";
  if ((change.find?.dataset.key ?? "") === key) return;
  change.find?.remove();
  change.find = null;
  if (!asks) return;
  const box = change.find = el("div", "changed-find"), button = el("button", "build-b go"), says = el("span", "changed-takes", gapFailed === c.id ? GAP_WORDS.unbuilt : GAP_WORDS.takes);
  box.dataset.key = key;
  button.type = "button";
  button.innerHTML = VISUAL;
  button.append(el("span", null, GAP_WORDS.find));
  button.onclick = () => gapAsk(c);
  if (gapFailed === c.id) says.setAttribute("role", "status");
  box.append(button, says);
  change.note.before(box);
}
// None of its pages in yet: the shape of one before and after, in grey
function wholeComing(change, on) {
  if (!!change.shape === on) return;
  change.shape?.remove();
  change.shape = null;
  if (!on) return;
  const box = change.shape = el("div", "changed-coming"), sides = el("div", "changed-coming-sides");
  box.setAttribute("aria-hidden", "true");
  for (const width of ["54px", "42px"]) {
    const side = el("div");
    side.append(comingBar("coming-line", width), comingBar("changed-coming-page"));
    sides.append(side);
  }
  box.append(comingBar("coming-line changed-coming-name"), sides);
  change.note.after(box);
}
// The pages it has now, as the host finds them: one comes in at its place, and
// one found to have nothing to show goes
function wholeAgain() {
  const change = wholeShown() ?? null, c = change?.list && (foundOf(change.id) ?? changeById(change.id));
  if (!c) return;
  const looking = looksNow(c), finds = !looking && !!foundOf(c.id);
  const were = new Map(change.parts.map((part) => [wholeKey(part, part.path), part])), paths = chipOrder(c);
  change.parts = !finds && openPages(c).length ? paths.filter((path) => changedPageState(c, path) === "open").map((path) => {
    const n = changedNode(c, path) ?? removedPage(c, path);
    return n && !sameInWhole(change, n, path) && (were.get(wholeKey(n, path)) ?? wholePart(change, c, path, n));
  }).filter(Boolean) : [];
  placeRows(change.list, change.parts.map((part) => part.frame));
  const known = new Set(were.values());
  for (const part of change.parts) if (!known.has(part)) change.near.observe(part.frame);
  wholeShared(change);
  if (!change.parts.length) change.settle?.();
  const some = change.parts.length > 0, coming = !finds && (paths.some((path) => changedPageState(c, path) === "coming") || (!some && (looking || changeState(c) === "coming")));
  // Said once: what is in its place already isn't read out again
  const say = coming ? (some ? WHOLE_WORDS.more : looking ? WHOLE_WORDS.look : WHOLE_WORDS.wait) : some || finds ? ""
    : stopOf(c)?.why ?? (!changedPages(c).length ? noPages(c) : !touchedPages(c).length || openPages(c).length ? (unsurePages(c) ? UNSURE : WHOLE_WORDS.same) : WHOLE_WORDS.none);
  if (change.note.textContent !== say) change.note.textContent = say;
  wholeFind(change, c, finds);
  wholeAsked(change, c);
  // What changed behind no page there is one of here, or behind several, after
  // all of the pages: each line says the pages it is on. behind: only those on none
  const drawn = new Set(change.parts.map((part) => part.path)), loose = change.behind ? pagelessRules(c) : [];
  const wanted = understoodOf(c).filter((item) => !drawn.has(item.page)).map(understoodThere), alone = loose.length > 0;
  wholeUnderstood(change, wanted);
  const rules = alone ? loose : rulesBeside(changedRules(c).filter((rule) => wholeOnce(change, rule) || !rule.pages?.some((path) => drawn.has(path))), wanted).map((rule) => ({ ...rule, on: rulePages(c, rule) })), key = JSON.stringify([rules, rulesLeft(c), !!c.lines]);
  wholeComing(change, coming && !some && !alone);
  change.list.hidden = change.note.hidden = alone;
  for (const part of [change.asked, change.understood]) if (part) part.hidden = alone;
  change.frame?.classList.toggle("behind-alone", alone);
  if (change.rules?.dataset.key === key || (!change.rules && !rules.length)) return;
  change.rules?.remove();
  change.rules = null;
  if (!rules.length) return;
  change.rules = el("div", "changed-said changed-last");
  change.rules.dataset.key = key;
  change.rules.append(rulesPanel(rules, null));
  if (rulesLeft(c)) change.rules.append(el("p", "changed-read", GAP_WORDS.left(rulesLeft(c))));
  if (c.lines) change.rules.append(el("p", "changed-read", GAP_WORDS.read));
  (change.understood ?? change.asked ?? change.list).after(change.rules);
}
