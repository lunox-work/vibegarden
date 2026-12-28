// ---------- What changed, in lines ------------------------------------------------------------------
// The host says what differs between the two pages of a change, part by part
// (src/change-match.mjs): each container with its lines, each line with its
// places on both. Over the pages a line lights its own places and a click
// brings them into view; the card of the change (changes.js) says none of it,
// and folds the pages that only changed as several others did
// (docs/specs/2026-12-16-named-changes-design.md). The rules a change made
// another stand beside them, read from the code (rule-views.js)
const SAID_FIRST = 5, SAID_WIDE = 3, SAID_MANY = 12;
// A place this small on the page, in its pixels, is shown larger beside it while it is pointed at
const CLOSE = { most: 40, zoom: 5, each: 2 };
const calm = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
// A pane scrolled so that a part of it is in view, a quarter down
const bringIntoView = (frame, part) => { const pane = frame.closest(".changed-page") ?? frame; pane.scrollTo({ top: pane.scrollTop + part.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientHeight / 4, behavior: calm() ? "auto" : "smooth" }); };

// ---- Over the two pages ----
// windows: { before, after }, each the window a side's page is in, or null.
// What changed is lifted off the page: a veil over the rest, cut open round
// each place, and an outline standing over it. Laid over the window and not in
// the scaled page, so the lines are as fine at any size. With lines over the
// pages, every place of each is outlined in the line's own colour and the pages
// stand clear, until a line is pointed at: then its places alone, under the veil.
// With none, a place about the whole page waits
let saidVeils = 0;
// The colours of the lines, in their order, one after another as unlike as can be and seen on a
// light page and a dark one; round again after the last
const SAID_COLOURS = ["#5a5fe0", "#c2410c", "#0b7f7b", "#d02f66", "#946200", "#0a76a4", "#9c36b5", "#4f7a0b"];
function saidColours(groups) {
  const colours = new Map();
  for (const [g, group] of groups.entries()) for (const [l, line] of group.lines.entries()) if (line.before.length + line.after.length) colours.set(`${g}.${l}`, SAID_COLOURS[colours.size % SAID_COLOURS.length]);
  return colours;
}
const svgEl = (name, attributes = {}) => { const e = document.createElementNS("http://www.w3.org/2000/svg", name); for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, v); return e; };
// A place too small to see at the size the pages are shown: the page again,
// larger, in a round glass beside it. Its page comes with the first look
function closeUp(page, box, width, height) {
  const [x, y, w, h] = box, glass = el("span", "changed-close"), across = (x + w / 2) / width, down = (y + h / 2) / height;
  glass.box = box;
  glass.style.cssText = `--x:${across * 100}%;--y:${down * 100}%`;
  if (across > 0.5) glass.classList.add("left");
  glass.fill = () => { if (!glass.firstChild) glass.append(closeLook(page, box)); };
  return glass;
}
// What a glass holds: a page (its .changed-surface), larger, with a box of it in the middle
function closeLook(page, [x, y, w, h]) {
  const again = el("iframe"), { zoom } = CLOSE;
  again.setAttribute("sandbox", "");
  again.tabIndex = -1;
  again.srcdoc = page.querySelector("iframe").srcdoc;
  again.style.cssText = `width:${page.style.width};height:${page.style.height};transform:translate(${-(x + w / 2) * zoom}px,${-(y + h / 2) * zoom}px) scale(${zoom})`;
  return again;
}
const tiny = ([, , w, h]) => Math.max(w, h) <= CLOSE.most;
// The large under the small, and an edge that runs along another's a step inside it, so that every
// outline is seen whole. Two steps at most, about the room round a place: a thin one keeps its size
function nestSaid(drawn, layer) {
  const edges = ([x, y, w, h]) => [x, y, x + w, y + h];
  drawn.sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3]);
  const glass = layer.querySelector(".changed-close");
  for (const [i, { box, mark, hole, small }] of drawn.entries()) {
    layer.insertBefore(mark, glass);
    if (small) continue;
    const e = edges(box), under = drawn.slice(0, i).map((other) => edges(other.box)).filter((o) => o[0] < e[2] && e[0] < o[2] && o[1] < e[3] && e[1] < o[3]);
    for (let k = 0; k < 4; k++) {
      const along = under.filter((o) => Math.abs(o[k] - e[k]) <= 8).length;
      if (along) for (const part of [mark, hole]) part.style.setProperty(`--n${k}`, `${Math.min(2, along) * 3.5}px`);
    }
  }
}
// lined: the groups' lines stand over the pages
function drawSaid(groups, windows, lined = false) {
  const layers = [];
  const colours = lined ? saidColours(groups) : null;
  for (const side of ["before", "after"]) {
    const page = windows[side]?.querySelector(".changed-surface");
    if (!page) continue;
    const width = parseFloat(page.style.width), height = parseFloat(page.style.height), id = `saidVeil${saidVeils++}`;
    const layer = el("div", "changed-marks"), veil = svgEl("svg", { class: "changed-veil" }), mask = svgEl("mask", { id, maskUnits: "userSpaceOnUse", x: 0, y: 0, width: "100%", height: "100%" });
    layer.setAttribute("aria-hidden", "true");
    mask.append(svgEl("rect", { width: "100%", height: "100%", fill: "#fff" }));
    veil.append(mask, svgEl("rect", { class: "changed-dim", width: "100%", height: "100%", mask: `url(#${id})` }));
    layer.append(veil);
    const place = (part, [x, y, w, h]) => { for (const [k, v] of Object.entries({ "--l": x / width, "--t": y / height, "--r": 1 - (x + w) / width, "--b": 1 - (y + h) / height })) part.style.setProperty(k, `${v * 100}%`); return part; };
    const drawn = [];
    for (const [g, group] of groups.entries()) {
      if (!lined && group[side] && group.name !== PAGE_NAME) layer.append(place(el("span", "changed-around"), group[side]));
      for (const [l, line] of group.lines.entries()) {
        const key = `${g}.${l}`, small = line[side].every(tiny);
        for (const box of line[side]) {
          const how = lined ? " own" : line[side].length > SAID_MANY || box[2] * box[3] > 0.4 * width * height ? " quiet" : "";
          const mark = place(el("span", `changed-mark${how}`), box), hole = place(svgEl("rect", { class: `changed-hole${how}` }), box);
          mark.dataset.said = hole.dataset.said = key;
          if (small) mark.classList.add("small");
          if (lined) {
            mark.style.setProperty("--lift", colours.get(key));
            drawn.push({ box, mark, hole, small });
          }
          mask.append(hole);
          layer.append(mark);
        }
        if (small) for (const box of line[side].slice(0, CLOSE.each)) {
          const glass = closeUp(page, box, width, height);
          glass.dataset.said = key;
          if (lined) glass.style.setProperty("--lift", colours.get(key));
          layer.append(glass);
        }
      }
    }
    nestSaid(drawn, layer);
    windows[side].append(layer);
    layers.push(layer);
  }
  // A side with none of its own is veiled too, so both compare alike. With lines, or
  // nothing lifted on either, the pages stand clear until a line is pointed at
  if (lined || !layers.some((layer) => layer.querySelector(".changed-mark:not(.quiet)"))) for (const layer of layers) layer.classList.add("clear");
}
const higher = (a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top;
// What the host calls the page itself
const PAGE_NAME = "Page";
// What the person asked for on a page, in their own words, over what was seen on
// that part (src/change-asked.mjs). say: a line in place of what was found
const ASKED_WORDS = { seen: "Seen on the page", rest: "Also changed", same: "This page looks the same.", behind: "This page looks the same. What changed behind it is below." };
function askedItem({ text, part }, say = null) {
  const box = el("section", "changed-group changed-asked"), words = el("p", "asked-words", text);
  words.append(" ", el("small", null, part));
  box.append(words);
  if (say) box.append(el("p", "changed-message", say));
  return box;
}
// ---- What was asked, as the agent understood it ----
// Its own lines of the request, each with what the garden found for it itself
// (src/change-understood.mjs): never in place of the person's words, and never
// "not done"
const UNDERSTOOD_WORDS = {
  title: "As your agent understood it", stays: "stays",
  seen: "Seen on the page", code: "In the code", agent: "Your agent says so", same: "This page looks the same",
  unknown: "Couldn’t be checked", closed: "Couldn’t be checked: its page didn’t open", phone: "Couldn’t be checked: only on a phone",
  other: ({ is, not }) => `Now ${is}, not ${not}`, moved: ({ is }) => `Asked to stay. Now ${is}`,
};
function understoodSaid(item) {
  if (item.state === "unknown") return item.coming ? null : UNDERSTOOD_WORDS[item.closed ? "closed" : item.phone ? "phone" : "unknown"];
  const words = UNDERSTOOD_WORDS[item.state];
  return typeof words === "function" ? words(item) : words;
}
// lineOf(item): the line it found on the pages, as a button. brief: without
// what was found, as the card has it
function understoodItem(item, { lineOf = null, brief = false } = {}) {
  const box = el("div", "understood-item"), words = el("p", "understood-words", item.name), said = understoodSaid(item);
  if (item.stays || item.want) words.append(": ", el("b", null, item.stays ? UNDERSTOOD_WORDS.stays : item.want));
  box.append(words);
  if (said) box.append(el("p", `understood-said ${item.state}`, said));
  if (brief) return box;
  const line = lineOf?.(item);
  if (line) { const list = el("ul"); list.append(line); box.append(list); }
  // One found in the code alone has a line of code: that it is there is said, the line never shown
  else if (item.line && item.state !== "code") box.append(el("p", "rule-line", item.line));
  for (const rule of item.found ?? []) {
    // One that looks the same, with what the agent says of it all the same
    if (rule.kind === "agent" && !["agent", "unknown"].includes(item.state)) box.append(el("p", "understood-said agent", UNDERSTOOD_WORDS.agent));
    const its = el("div", "rule-item");
    its.append(sqlLineOf(rule));
    box.append(its);
  }
  return box;
}
// One the browser saw needs no word of the agent's beside it
const understoodFound = (items) => items.map((item) => (["seen", "other"].includes(item.state) && item.line ? { ...item, found: [] } : item));
function understoodBox(items, given) {
  const box = el("section", "changed-group understood");
  box.append(el("h3", null, UNDERSTOOD_WORDS.title), ...understoodFound(items).map((item) => understoodItem(item, given)));
  return box;
}
// The same with nothing found on the pages to point at, where it stands alone
function understoodAlone(items) {
  const box = el("div", "changed-said changed-understood");
  box.append(understoodBox(items));
  return box;
}
// The rules with those that stand under what was asked left out. One with its
// tag on the pages stays, for its tag
function rulesBeside(rules, items) {
  const drawn = new Set(items.filter((item) => item.found?.length && !(["seen", "other"].includes(item.state) && item.line)).map((item) => item.k));
  return rules.filter((rule) => rule.pins || !rule.asked?.some((k) => drawn.has(k)));
}
// All of a change's, each as it came out in the journey its page is shown in
function understoodOf(c) {
  const held = compared?.held?.[c.id] ?? {};
  return (compared?.understood?.[c.id] ?? []).map((given, k) => {
    const item = { ...given, k };
    if (item.kind !== "visual" || !item.page) return item;
    const role = (changedNode(c, item.page) ?? removedPage(c, item.page))?.role, all = Object.values(held[role] ?? {}).map((at) => at[k]).filter(Boolean);
    const best = ["seen", "other", "same"].map((state) => all.find((one) => one.state === state)).find(Boolean), state = changedPageState(c, item.page);
    return best ? { ...item, ...best } : { ...item, ...(state === "none" && !wholeWhy(c) ? { closed: true } : state === "coming" ? { coming: true } : {}) };
  });
}
// Away from its page, a request says which one it is of
function understoodThere(item) { return item.page ? { ...item, name: `${pageForChange(item.page)?.label ?? item.page} · ${item.name}` } : item; }
// On the card: each with how it came out, what was found being over its pages. null: none
function understoodCard(c) {
  const items = understoodOf(c);
  if (!items.length) return null;
  const box = el("div", "change-understood");
  box.append(el("p", "eyebrow change-eyebrow", UNDERSTOOD_WORDS.title));
  return withMore(box, items.map((item) => understoodItem(understoodThere(item), { brief: true })), "more");
}
// asked: the edits pinned on this page, each with its lines (found: [group, line])
// understood: what its agent took the person to ask for there, each with the line at
function saidPanel(groups, frame, asked = [], understood = []) {
  const panel = el("div", "changed-said");
  const marksOf = (key) => frame.querySelectorAll(`.changed-mark[data-said="${key}"]`);
  const placesOf = (key) => frame.querySelectorAll(`.changed-marks [data-said="${key}"]`);
  // held: the one clicked or in focus, lit while the pointer is elsewhere
  let lit = null, held = null;
  const buttons = new Map(), colours = saidColours(groups);
  const light = (key) => {
    if (lit) for (const part of [buttons.get(lit), ...placesOf(lit)]) part.classList.remove("lit");
    lit = key;
    if (key) for (const part of [buttons.get(key), ...placesOf(key)]) { part.fill?.(); part.classList.add("lit"); }
    frame.classList.toggle("pointing", !!key && marksOf(key).length > 0);
  };
  // A small place on the page lights its line as the line does it
  for (const mark of frame.querySelectorAll(".changed-mark.small")) {
    mark.onpointerenter = () => light(mark.dataset.said);
    mark.onpointerleave = () => light(held);
  }
  function lineButton({ text }, key) {
    // Its outline, small and in its colour, stands before a line that has one on the pages
    const item = el("li"), button = el("button", `changed-line${marksOf(key).length ? " placed" : ""}`, text);
    button.type = "button";
    if (colours.has(key)) button.style.setProperty("--lift", colours.get(key));
    buttons.set(key, button);
    button.onpointerenter = () => light(key);
    button.onpointerleave = () => light(held);
    button.onfocus = () => light(held = key);
    button.onblur = () => light(held = null);
    button.onclick = () => {
      light(held = key);
      const first = [...marksOf(key)].sort(higher)[0];
      if (first) bringIntoView(frame, first);
    };
    item.append(button);
    return item;
  }
  // The rest in place of the button that stood for them
  const moreButton = (words, add) => {
    const button = el("button", "changed-more", words);
    button.type = "button";
    button.onclick = () => add(button);
    return button;
  };
  // What was asked for first, with all that was seen on its part. Nothing seen
  // there is not said: the garden may have missed it
  const under = new Set(asked.flatMap(({ found }) => found.map((at) => at.join("."))));
  for (const edit of asked) {
    const box = askedItem(edit);
    if (edit.found.length) {
      const list = el("ul");
      list.append(...edit.found.map(([g, l]) => lineButton(groups[g].lines[l], `${g}.${l}`)));
      box.append(el("h3", null, ASKED_WORDS.seen), list);
    }
    panel.append(box);
  }
  // One whose line stands under the person's own words is said there
  const items = understood.filter(({ at }) => !at || !under.has(at.join("."))), given = new Set();
  if (items.length) panel.append(understoodBox(items, { lineOf: ({ at }) => { const key = at?.join("."); if (!at || given.has(key)) return null; given.add(key); return lineButton(groups[at[0]].lines[at[1]], key); } }));
  for (const key of given) under.add(key);
  // The two pages come first: a few lines over them, in the host's order,
  // and the rest when asked for. Never "1 more" where it would have fitted
  const total = groups.reduce((n, group) => n + group.lines.length, 0) - under.size;
  if (asked.length + items.length && total > 0) panel.append(el("h3", "asked-rest", ASKED_WORDS.rest));
  let room = total > SAID_FIRST + 1 ? SAID_FIRST : total;
  const later = [];
  for (const [g, group] of groups.entries()) {
    const box = el("section", "changed-group"), list = el("ul");
    const items = group.lines.flatMap((line, l) => (under.has(`${g}.${l}`) ? [] : [lineButton(line, `${g}.${l}`)])), now = Math.min(items.length, room);
    if (!items.length) continue;
    room -= now;
    box.append(el("h3", null, group.name), list);
    list.append(...items.slice(0, now));
    box.hidden = !now;
    if (now < items.length) later.push({ box, list, rest: items.slice(now) });
    panel.append(box);
  }
  if (later.length) {
    const held = later.reduce((n, { rest }) => n + rest.length, 0);
    panel.append(moreButton(`${held} more`, (button) => {
      for (const { box, list, rest } of later) { list.append(...rest); box.hidden = false; }
      button.remove();
      later[0].rest[0].firstChild.focus({ preventScroll: true });
    }));
  }
  return panel;
}

// ---- Which pages the card of the change names first ----
// What its pages say, each thing once with the pages that say it, what most
// of them say first
function changeSaid(c) {
  const words = compared?.words?.[c.id];
  if (!words) return [];
  const on = new Map();
  for (const path of openPages(c)) {
    const name = changedNode(c, path)?.role ?? removedPage(c, path)?.role;
    for (const at of words.at[name]?.[path] ?? []) (on.get(at) ?? on.set(at, []).get(at)).push(path);
  }
  return [...on].map(([at, paths]) => ({ ...words.lines[at], at, paths })).sort((a, b) => b.paths.length - a.paths.length || a.at - b.at);
}
// The pages with something that isn't on several others: the rest are folded
// under the line that says it for them all
function ownPages(c) {
  const said = changeSaid(c), wide = new Set(said.filter((x) => x.paths.length >= SAID_WIDE).flatMap((x) => x.paths)), own = new Set(said.filter((x) => x.paths.length < SAID_WIDE).flatMap((x) => x.paths));
  return shownPages(c).filter((path) => own.has(path) || !wide.has(path));
}
