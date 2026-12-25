// ---------- What changed, in lines ------------------------------------------------------------------
// The host says what differs between the two pages of a change, part by part
// (src/change-match.mjs): each container with its lines, each line with its
// places on both. Over the pages a line lights its own places and a click
// brings them into view; the card of the change (changes.js) says none of it,
// and folds the pages that only changed as several others did
// (docs/specs/2026-12-16-named-changes-design.md). The rules a change made
// another stand beside them, read from the code (rule-views.js)
const SAID_FIRST = 5, SAID_WIDE = 3, SAID_MANY = 12;
// A place this small on the page, in its pixels, is shown larger beside it
const CLOSE = { most: 40, zoom: 5, each: 2 };
const calm = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
// A pane scrolled so that a part of it is in view, a quarter down
const bringIntoView = (frame, part) => { const pane = frame.closest(".changed-page") ?? frame; pane.scrollTo({ top: pane.scrollTop + part.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientHeight / 4, behavior: calm() ? "auto" : "smooth" }); };

// ---- Over the two pages ----
// windows: { before, after }, each the window a side's page is in, or null.
// What changed is lifted off the page: a veil over the rest, cut open round
// each place, and an outline standing over it. Laid over the window and not in
// the scaled page, so the lines are as fine at any size. A container has a
// quiet outline; a line with places all over, or about the whole page, has
// them only while it is pointed at
let saidVeils = 0;
const svgEl = (name, attributes = {}) => { const e = document.createElementNS("http://www.w3.org/2000/svg", name); for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, v); return e; };
// A place too small to see at the size the pages are shown: the page again,
// larger, in a round glass beside it. Its page comes with the first look
function closeUp(page, [x, y, w, h], width, height) {
  const glass = el("span", "changed-close"), across = (x + w / 2) / width, down = (y + h / 2) / height, { zoom } = CLOSE;
  glass.style.cssText = `--x:${across * 100}%;--y:${down * 100}%`;
  if (across > 0.5) glass.classList.add("left");
  glass.fill = () => {
    if (glass.firstChild) return;
    const again = el("iframe"), from = page.querySelector("iframe");
    again.setAttribute("sandbox", "");
    again.tabIndex = -1;
    again.srcdoc = from.srcdoc;
    again.style.cssText = `width:${width}px;height:${height}px;transform:translate(${-(x + w / 2) * zoom}px,${-(y + h / 2) * zoom}px) scale(${zoom})`;
    glass.append(again);
  };
  return glass;
}
const tiny = ([, , w, h]) => Math.max(w, h) <= CLOSE.most;
// quiet: every place waits for its line to be pointed at or chosen
function drawSaid(groups, windows, quiet = false) {
  const layers = [];
  // Nothing larger to see: the first line's places are shown larger at once
  const all = groups.flatMap((group) => group.lines), small = all.length > 0 && all.every((line) => [...line.before, ...line.after].every(tiny));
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
    for (const [g, group] of groups.entries()) {
      if (!quiet && group[side] && group.name !== PAGE_NAME) layer.append(place(el("span", "changed-around"), group[side]));
      for (const [l, line] of group.lines.entries()) {
        const key = `${g}.${l}`;
        for (const box of line[side]) {
          const how = quiet || line[side].length > SAID_MANY || box[2] * box[3] > 0.4 * width * height ? " quiet" : "";
          const mark = place(el("span", `changed-mark${how}`), box), hole = place(svgEl("rect", { class: `changed-hole${how}` }), box);
          mark.dataset.said = hole.dataset.said = key;
          mask.append(hole);
          layer.append(mark);
        }
        if (line[side].every(tiny)) for (const box of line[side].slice(0, CLOSE.each)) {
          const glass = closeUp(page, box, width, height);
          glass.dataset.said = key;
          if (small && key === "0.0") { glass.classList.add("first"); glass.fill(); }
          layer.append(glass);
        }
      }
    }
    windows[side].append(layer);
    layers.push(layer);
  }
  // A side with none of its own is veiled too, so both compare alike. With
  // nothing lifted on either, the pages stand clear until a line is pointed at
  if (!layers.some((layer) => layer.querySelector(".changed-mark:not(.quiet)"))) for (const layer of layers) layer.classList.add("clear");
}
const higher = (a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top;
// What the host calls the page itself
const PAGE_NAME = "Page";
function saidPanel(groups, frame) {
  const panel = el("div", "changed-said");
  const marksOf = (key) => frame.querySelectorAll(`.changed-mark[data-said="${key}"]`);
  const placesOf = (key) => frame.querySelectorAll(`.changed-marks [data-said="${key}"]`);
  // held: the one clicked or in focus, lit while the pointer is elsewhere
  let lit = null, held = null;
  const buttons = new Map();
  const light = (key) => {
    if (lit) for (const part of [buttons.get(lit), ...placesOf(lit)]) part.classList.remove("lit");
    lit = key;
    if (key) for (const part of [buttons.get(key), ...placesOf(key)]) { part.fill?.(); part.classList.add("lit"); }
    frame.classList.toggle("pointing", !!key && marksOf(key).length > 0);
  };
  function lineButton({ text }, key) {
    // Its outline, small, stands before a line that has one on the pages
    const item = el("li"), button = el("button", `changed-line${marksOf(key).length ? " placed" : ""}`, text);
    button.type = "button";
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
  // The two pages come first: a few lines over them, in the host's order,
  // and the rest when asked for. Never "1 more" where it would have fitted
  const total = groups.reduce((n, group) => n + group.lines.length, 0);
  let room = total > SAID_FIRST + 1 ? SAID_FIRST : total;
  const later = [];
  for (const [g, group] of groups.entries()) {
    const box = el("section", "changed-group"), list = el("ul");
    const items = group.lines.map((line, l) => lineButton(line, `${g}.${l}`)), now = Math.min(items.length, room);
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
