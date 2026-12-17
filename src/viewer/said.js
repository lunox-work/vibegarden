// ---------- What changed, in lines ------------------------------------------------------------------
// The host says what differs between the two pages of a change, part by part
// (src/change-match.mjs): each container with its lines, each line with its
// places on both. Over the pages a line lights its own places and a click
// brings them into view; in the card of the change (changes.js) a container
// that changed the same on several pages is one line
// (docs/specs/2026-12-16-named-changes-design.md). The rules a change made
// another stand beside them, read from the code and drawn nowhere
const SAID_LINES = 5, SAID_GROUPS = 6, SAID_WIDE = 3, SAID_MANY = 12, SAID_IN_CARD = 8;
const calm = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
// A pane scrolled so that a part of it is in view, a quarter down
const bringIntoView = (pane, part) => pane.scrollTo({ top: pane.scrollTop + part.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientHeight / 4, behavior: calm() ? "auto" : "smooth" });

// ---- Over the two pages ----
// surfaces: { before, after }, each what a side's marks are laid on, or null.
// A container has a quiet outline, what changed in it a strong one; a line
// with places all over, or about the whole page, has them only while it is
// pointed at
function drawSaid(groups, surfaces) {
  const lay = (cls, side, [x, y, w, h], key = null) => {
    if (!surfaces[side]) return;
    const mark = el("span", cls);
    mark.setAttribute("aria-hidden", "true");
    if (key) mark.dataset.said = key;
    Object.assign(mark.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    surfaces[side].append(mark);
  };
  for (const side of ["before", "after"]) for (const [g, group] of groups.entries()) {
    if (group[side] && group.name !== PAGE_NAME) lay("changed-around", side, group[side]);
    for (const [l, line] of group.lines.entries()) for (const box of line[side]) lay(`changed-mark${line[side].length > SAID_MANY ? " quiet" : mostOf(surfaces[side], box) ? " quiet whole" : ""}`, side, box, `${g}.${l}`);
  }
}
const mostOf = (surface, [, , w, h]) => !!surface && w * h > 0.4 * parseFloat(surface.style.width) * parseFloat(surface.style.height);
// What the host calls the page itself
const PAGE_NAME = "Page";
function saidPanel(groups, frame) {
  const panel = el("div", "changed-said");
  const marksOf = (key) => frame.querySelectorAll(`.changed-mark[data-said="${key}"]`);
  // held: the one clicked or in focus, lit while the pointer is elsewhere
  let lit = null, held = null;
  const light = (key) => {
    if (lit) for (const mark of marksOf(lit)) mark.classList.remove("lit");
    lit = key;
    if (key) for (const mark of marksOf(key)) mark.classList.add("lit");
    frame.classList.toggle("pointing", !!key && marksOf(key).length > 0);
  };
  function lineButton({ text }, key) {
    const item = el("li"), button = el("button", "changed-line", text);
    button.type = "button";
    button.onpointerenter = () => light(key);
    button.onpointerleave = () => light(held);
    button.onfocus = () => light(held = key);
    button.onblur = () => light(held = null);
    button.onclick = () => {
      light(held = key);
      const first = [...marksOf(key)].sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top))[0];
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
  function groupOf(group, g) {
    const box = el("section", "changed-group"), list = el("ul");
    const items = group.lines.map((line, l) => lineButton(line, `${g}.${l}`));
    box.append(el("h3", null, group.name), list);
    // Never "1 more" where it would have fitted
    const most = items.length > SAID_LINES + 1 ? SAID_LINES : items.length;
    list.append(...items.slice(0, most));
    if (most < items.length) {
      const item = el("li");
      item.append(moreButton(`${items.length - most} more`, () => { item.replaceWith(...items.slice(most)); items[most].firstChild.focus({ preventScroll: true }); }));
      list.append(item);
    }
    return box;
  }
  const boxes = groups.map(groupOf), most = boxes.length > SAID_GROUPS + 1 ? SAID_GROUPS : boxes.length;
  panel.append(...boxes.slice(0, most));
  if (most < boxes.length) panel.append(moreButton(`${boxes.length - most} more places`, (button) => { button.replaceWith(...boxes.slice(most)); boxes[most].querySelector("button").focus({ preventScroll: true }); }));
  return panel;
}

// ---- The rules ----
// No browser saw one, so a rule has no outline and says where it comes from
const RULES_FROM = "From the code";
function ruleLine({ name, before, after }) {
  const line = el("p", "rule-line", `${name}: `), was = el("span", "rule-was", before), now = el("b", null, after);
  line.append(was, " → ", now);
  return line;
}
// Over the two pages of one it is on
function rulesPanel(rules) {
  const box = el("section", "changed-group changed-rules");
  box.append(el("h3", null, RULES_FROM), ...rules.map(ruleLine));
  return box;
}
// In the card: the first at rest, all of them opened, with their pages
function rulesInCard(c, open) {
  const rules = changedRules(c);
  if (!rules.length) return null;
  if (!open) {
    const line = ruleLine(rules[0]);
    line.classList.add("change-said");
    line.append(`, ${RULES_FROM.toLowerCase()}`, ...(rules.length > 1 ? [` and ${rules.length - 1} more`] : []));
    return line;
  }
  const box = el("div", "change-said-all");
  box.append(el("p", "eyebrow change-eyebrow", `Rules, ${RULES_FROM.toLowerCase()}`), ...rules.map((rule) => {
    const line = ruleLine(rule), on = rule.pages.filter((path) => shownPages(c).includes(path));
    line.classList.add("change-said");
    if (on.length && shownPages(c).length > 1) line.append(`, on ${on.length > 2 ? `${on.length} pages` : on.map((path) => pageForChange(path)?.label ?? path).join(" and ")}`);
    return line;
  }));
  return box;
}

// ---- In the card of the change ----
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
function saidLine(c, { name, text, paths }, alone) {
  const line = el("p", "change-said"), label = pageForChange(paths[0])?.label ?? paths[0], many = `${paths.length} pages`;
  const where = name === PAGE_NAME ? (paths.length > 1 ? many : label) : paths.length > 1 ? `${name}, on ${many}` : alone ? name : `${name}, on ${label}`;
  line.append(el("b", null, where), `: ${text}`);
  return line;
}
// At rest the first of them
function saidAtRest(c) {
  const [first] = changeSaid(c);
  return first ? saidLine(c, first, openPages(c).length < 2) : null;
}
// Opened, all of them
function saidInFull(c) {
  const lines = changeSaid(c).map((x) => saidLine(c, x, openPages(c).length < 2));
  if (!lines.length) return null;
  const box = el("div", "change-said-all"), most = lines.length > SAID_IN_CARD + 1 ? SAID_IN_CARD : lines.length;
  box.append(el("p", "eyebrow change-eyebrow", "What changed"), ...lines.slice(0, most));
  if (most < lines.length) {
    const more = el("button", "changed-more", `${lines.length - most} more`);
    more.type = "button";
    more.onclick = () => more.replaceWith(...lines.slice(most));
    box.append(more);
  }
  return box;
}
