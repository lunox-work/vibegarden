// ---------- Before and after, three ways --------------------------------------------------------
// The two pages of a comparison beside each other, one over the other with a
// divider to pull across, or as one that turns from the first into the second.
// One switch by the change's words is for every page of it, and is remembered.
// The pages are the same two frames in all three (compareIn, visual.js): over
// each other they share a cell (viewer.css), so nothing is loaded again.
// Spec: docs/specs/2026-12-25-compare-views-design.md
const CMP_KEY = "vibegarden:compare";
const cmpIcon = (inside) => `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${inside}</svg>`;
const CMP_VIEWS = [
  ["side", "Side by side", cmpIcon('<rect x="1.75" y="3" width="5.25" height="10" rx="1.2"/><rect x="9" y="3" width="5.25" height="10" rx="1.2"/>')],
  ["slider", "Slider", cmpIcon('<rect x="1.75" y="3" width="12.5" height="10" rx="1.4"/><path d="M8 1.5v13M5.6 6.6L4.2 8l1.4 1.4M10.4 6.6L11.8 8l-1.4 1.4"/>')],
  ["morph", "Morph", cmpIcon('<rect x="1.75" y="2.75" width="7" height="7" rx="1.2"/><path d="M11.5 6.25h1.4a1.35 1.35 0 0 1 1.35 1.35v4.3a1.35 1.35 0 0 1-1.35 1.35H8.6a1.35 1.35 0 0 1-1.35-1.35v-.4"/>')],
];
const CMP_ASK = "Show before and after as";
let cmpChosen = null;
function cmpView() {
  if (!cmpChosen) try { cmpChosen = localStorage.getItem(CMP_KEY); } catch {}
  return CMP_VIEWS.some(([id]) => id === cmpChosen) ? cmpChosen : "side";
}
// Put on the pane as it is drawn, unseen until there are two pages to compare
function cmpSwitch(frame) {
  const box = el("div", "changed-views"), open = el("button", "changed-view"), menu = el("div", "changed-menu");
  box.hidden = true;
  open.type = "button";
  // The eye that stands for what is seen (changes.js)
  open.innerHTML = VISUAL;
  open.setAttribute("aria-haspopup", "menu");
  open.setAttribute("aria-expanded", "false");
  menu.popover = "auto";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", CMP_ASK);
  for (const [id, label, icon] of CMP_VIEWS) {
    const item = el("button");
    item.type = "button";
    item.tabIndex = -1;
    item.dataset.view = id;
    item.setAttribute("role", "menuitemradio");
    item.innerHTML = icon;
    item.append(el("span", null, label));
    item.onclick = () => { menu.hidePopover(); cmpChoose(frame, id); };
    menu.append(item);
  }
  open.popoverTargetElement = menu;
  // Under its button, their right edges in line; it doesn't follow the pane, so
  // it closes once that is scrolled
  const shut = () => menu.hidePopover();
  menu.addEventListener("beforetoggle", (e) => {
    if (e.newState !== "open") return;
    const at = open.getBoundingClientRect();
    menu.style.top = `${at.bottom + 6}px`;
    menu.style.right = `${document.documentElement.clientWidth - at.right}px`;
  });
  menu.addEventListener("toggle", (e) => {
    const opened = e.newState === "open";
    open.setAttribute("aria-expanded", String(opened));
    if (opened) { menu.querySelector("[aria-checked=true]").focus({ preventScroll: true }); frame.addEventListener("scroll", shut, { once: true, passive: true }); }
    else frame.removeEventListener("scroll", shut);
  });
  menu.onkeydown = (e) => {
    // The menu's own, not the garden's
    e.stopPropagation();
    if (e.key === "Tab") { shut(); return; }
    const items = [...menu.children], now = items.indexOf(document.activeElement), next = { ArrowDown: now + 1, ArrowUp: now - 1, Home: 0, End: -1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    items.at(next % items.length).focus();
  };
  box.append(open, menu);
  cmpMark(frame, box);
  cmpPlace(frame, box);
}
// The view it is in: on the pane, in the button's name and by the menu's tick
function cmpMark(frame, box = frame.querySelector(".changed-views")) {
  const view = cmpView(), [, label] = CMP_VIEWS.find(([id]) => id === view), open = box?.querySelector(".changed-view");
  frame.dataset.view = view;
  if (!open) return;
  open.title = `${CMP_ASK}: ${label}`;
  open.setAttribute("aria-label", open.title);
  for (const item of box.querySelectorAll(".changed-menu button")) item.setAttribute("aria-checked", String(item.dataset.view === view));
}
// Beside the change's words, or alone where no list knows the change yet
function cmpPlace(frame, box = frame.querySelector(".changed-views")) {
  if (box) (frame.querySelector(":scope > .changed-by") ?? frame).prepend(box);
}
function cmpChoose(frame, view) {
  cmpChosen = view;
  try { localStorage.setItem(CMP_KEY, view); } catch {}
  cmpMark(frame);
  for (const grid of frame.querySelectorAll(".changed-grid.both")) cmpShow(grid);
}
// A comparison with both its pages in. query: what it was asked with, or null
// for a page that came or went: beside the page is an empty frame, as large as
// it when one lies over the other
function cmpReady(grid, query) {
  const frame = grid.closest(".changed-page");
  grid.classList.add("both");
  grid.cmpQuery = query;
  if (!query) {
    grid.classList.add("lone");
    grid.style.setProperty("--shape", grid.querySelector(".changed-window:not(.absent)").style.aspectRatio);
  }
  frame.querySelector(".changed-views")?.removeAttribute("hidden");
  cmpShow(grid);
}
function cmpShow(grid) {
  const view = cmpView();
  if (view === "slider") cmpSlider(grid);
  if (view === "morph") (grid.cmpMorph ??= cmpMorph(grid)).start();
  else grid.cmpMorph?.stop();
}

// ---- One over the other, with a divider ----
// Before at its left and After at its right: pulled left there is more of After.
// At each side of its handle, how many changes are on that side
const cmpCount = (n) => `${n} ${n === 1 ? "change" : "changes"}`;
// Where each change is across the page, from 0 to 100: the middle of its places,
// on both pages together, so each is on one side and the two counts make them all
function cmpMiddles(grid) {
  const all = new Map();
  for (const mark of grid.querySelectorAll(".changed-mark[data-said]")) {
    const from = (name) => parseFloat(mark.style.getPropertyValue(name)), key = mark.dataset.said;
    all.set(key, [...(all.get(key) ?? []), (from("--l") + 100 - from("--r")) / 2]);
  }
  return [...all.values()].map((places) => places.reduce((sum, x) => sum + x, 0) / places.length);
}
function cmpSlider(grid) {
  if (grid.querySelector(":scope > .changed-divide")) return;
  const divide = el("div", "changed-divide"), line = el("div", "changed-divide-line"), knob = el("span", "changed-knob");
  knob.tabIndex = 0;
  for (const [name, value] of Object.entries({ role: "slider", "aria-label": "How much of Before is shown", "aria-valuemin": "0", "aria-valuemax": "100" })) knob.setAttribute(name, value);
  knob.innerHTML = cmpIcon('<path d="M6 4.8L2.8 8 6 11.2M10 4.8L13.2 8 10 11.2"/>');
  const middles = cmpMiddles(grid);
  const counts = middles.length ? ["left", "right"].map((side) => {
    const count = knob.appendChild(el("span", `changed-count ${side}`));
    count.innerHTML = cmpIcon(side === "left" ? '<path d="M13 8H3.5M7 4.25 3.25 8 7 11.75"/>' : '<path d="M3 8h9.5M9 4.25 12.75 8 9 11.75"/>');
    count[side === "left" ? "append" : "prepend"](el("span"));
    return count;
  }) : [];
  let at = 50;
  const to = (next) => {
    at = clamp(next, 0, 100);
    grid.style.setProperty("--cut", `${at}%`);
    knob.setAttribute("aria-valuenow", String(Math.round(at)));
    const left = middles.filter((x) => x < at).length, right = middles.length - left;
    if (counts.length) {
      // Green where there are some. One with no room between the handle and the
      // page's edge isn't cut off but gone
      const wide = divide.clientWidth;
      for (const [i, [n, room]] of [[left, at], [right, 100 - at]].entries()) {
        counts[i].querySelector("span").textContent = cmpCount(n);
        counts[i].classList.toggle("some", n > 0);
        counts[i].classList.toggle("tight", (room / 100) * wide < counts[i].offsetWidth + 6);
      }
    }
    const said = (n) => (middles.length ? ` with ${cmpCount(n)}` : "");
    knob.setAttribute("aria-valuetext", `${Math.round(at)}% Before${said(left)}, ${100 - Math.round(at)}% After${said(right)}`);
  };
  const follow = (e) => { const box = divide.getBoundingClientRect(); to(((e.clientX - box.left) / box.width) * 100); };
  // Anywhere on the page takes hold of it
  grid.addEventListener("pointerdown", (e) => {
    if (cmpView() !== "slider" || e.button || !e.target.closest(".changed-window, .changed-divide")) return;
    e.preventDefault();
    knob.focus({ preventScroll: true });
    grid.setPointerCapture(e.pointerId);
    follow(e);
    const end = () => { grid.removeEventListener("pointermove", follow); for (const name of ["pointerup", "pointercancel"]) grid.removeEventListener(name, end); };
    grid.addEventListener("pointermove", follow);
    for (const name of ["pointerup", "pointercancel"]) grid.addEventListener(name, end);
  });
  knob.onkeydown = (e) => {
    const step = e.shiftKey ? 10 : 2, next = { ArrowLeft: at - step, ArrowDown: at - step, ArrowRight: at + step, ArrowUp: at + step, Home: 0, End: 100 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    to(next);
  };
  line.append(knob);
  divide.append(line);
  grid.append(divide);
  to(at);
  new ResizeObserver(() => to(at)).observe(divide);
}

// ---- One that turns into the other ----
// Rests on each of the two pages, the real ones, and between them is drawn
// from a picture of each: what is on both goes from its place on the first to
// its place on the second (movesBetween, src/change-match.mjs), and the rest
// fades. With no pictures to be had the one page fades into the other, and one
// that came or went comes out of nothing or goes into it
const CMP_REST = 1100, CMP_TURN = 1400;
const cmpLerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
// Where a box of one page is once the box round it has gone from `from` to `to`
const cmpWithin = ([x, y, w, h], from, to) => { const sx = to[2] / from[2], sy = to[3] / from[3]; return [to[0] + (x - from[0]) * sx, to[1] + (y - from[1]) * sy, w * sx, h * sy]; };
// Those that go somewhere the box round them doesn't take them, each with its own
function cmpTiles(moves) {
  const root = { from: [0, 0, 1, 1], to: [0, 0, 1, 1], kids: [] }, tiles = [];
  for (const { from, to, p } of moves) {
    const round = p >= 0 ? tiles[p] : root;
    if (cmpWithin(from, round.from, round.to).every((v, i) => Math.abs(v - to[i]) <= 0.75)) { tiles.push(round); continue; }
    const own = { from, to, kids: [] };
    round.kids.push(own);
    tiles.push(own);
  }
  return root;
}
// The ground a box stands on: the commonest colour just outside its sides. One
// that fills the picture has nothing outside it: the colour just inside, never a
// white that is on neither page
function cmpGround(pixels, [x, y, w, h]) {
  const { data, width, height } = pixels, count = new Map();
  for (const [px, py] of [[x - 3, y + h / 2], [x + w + 2, y + h / 2], [x + w / 2, y - 3], [x + w / 2, y + h + 2], [x - 3, y - 3], [x + w + 2, y + h + 2]]) {
    const [i, j] = [Math.round(px), Math.round(py)];
    if (i < 0 || j < 0 || i >= width || j >= height) continue;
    const at = (j * width + i) * 4, key = `${data[at]},${data[at + 1]},${data[at + 2]}`;
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  if (!count.size) return w > 12 && h > 12 ? cmpGround(pixels, cmpInner([x, y, w, h])) : [255, 255, 255];
  return [...count].sort((p, q) => q[1] - p[1])[0][0].split(",").map(Number);
}
// One whose size changed: stretched, as a chart or a card's border is, or kept as
// it was from one of its edges or its middle, as the words in a wider link are.
// By which its two pictures are the most alike, but for what goes its own way in it
const CMP_FITS = [0, 0.5, 1].flatMap((x) => [0, 0.5, 1].map((y) => [x, y]));
function cmpFit([a, b], { from, to, kids }) {
  if (Math.abs(from[2] - to[2]) < 0.75 && Math.abs(from[3] - to[3]) < 0.75) return null;
  const every = Math.max(1, Math.floor(Math.sqrt((to[2] * to[3]) / 3000))), shade = ({ data, width, height }, x, y) => { const i = Math.round(x), j = Math.round(y); if (i < 0 || j < 0 || i >= width || j >= height) return null; const at = (j * width + i) * 4; return data[at] + data[at + 1] + data[at + 2]; };
  const points = [];
  for (let y = 0; y < to[3]; y += every) for (let x = 0; x < to[2]; x += every) if (!kids.some(({ to: [kx, ky, kw, kh] }) => to[0] + x >= kx && to[1] + y >= ky && to[0] + x < kx + kw && to[1] + y < ky + kh)) points.push([x, y]);
  let best = null, least = Infinity;
  for (const fit of [null, ...CMP_FITS]) {
    let apart = 0, n = 0;
    for (const [x, y] of points) {
      const u = fit ? x - (to[2] - from[2]) * fit[0] : (x * from[2]) / to[2], v = fit ? y - (to[3] - from[3]) * fit[1] : (y * from[3]) / to[3];
      if (u < 0 || v < 0 || u >= from[2] || v >= from[3]) continue;
      const p = shade(a, from[0] + u, from[1] + v), q = shade(b, to[0] + x, to[1] + y);
      if (p !== null && q !== null) { apart += Math.abs(p - q); n++; }
    }
    if (n && apart / n < least - 0.01) { least = apart / n; best = fit; }
  }
  return best;
}
// So that just outside it is just inside the box itself
const cmpInner = ([x, y, w, h]) => [x + 5, y + 5, Math.max(1, w - 10), Math.max(1, h - 10)];
async function cmpScene(query) {
  const asked = new URLSearchParams(query);
  asked.set("moving", "1");
  const { ok, body } = await askInParts(`${LIVE.visual.url}?${asked}`, { "X-Vibegarden-Visual": LIVE.visual.token }, () => {}, null, LIVE.waits?.compare ?? 100000);
  if (!ok || body?.pictures?.length !== 2) throw new Error();
  const pictures = await Promise.all(body.pictures.map(async (src) => { const image = new Image(); image.src = src; await image.decode(); return image; }));
  const root = cmpTiles(body.moves), pixels = pictures.map((image) => {
    const c = Object.assign(el("canvas"), { width: image.naturalWidth, height: image.naturalHeight }), ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, c.width, c.height);
  });
  const colour = (tile) => { for (const kid of tile.kids) { kid.ground = [cmpGround(pixels[0], kid.from), cmpGround(pixels[1], kid.to)]; if ((kid.fit = cmpFit(pixels, kid))) kid.inside = [cmpGround(pixels[0], cmpInner(kid.from)), cmpGround(pixels[1], cmpInner(kid.to))]; colour(kid); } };
  colour(root);
  return { pictures, layers: cmpLayers(root, pictures), root, foot: pixels.map((p) => cmpGround(p, [4, p.height - 1, 1, 1])) };
}
const cmpRgb = ([a, b], t) => `rgb(${cmpLerp(a, b, t).map(Math.round).join()})`;
// How much of the second is seen over the first: what leaves is gone, and what
// comes not yet there, while what is beside it slides over its place
const cmpBlend = (t) => clamp((t - 0.35) / 0.3, 0, 1);
// The two pictures at each depth of tiles, with the ground in place of the
// tiles one deeper: each picture has only its own cleared
function cmpLayers(root, pictures) {
  const layers = [], clear = (tile, deep) => {
    if (!tile.kids.length) return;
    layers[deep] ??= pictures.map((image) => { const c = Object.assign(el("canvas"), { width: image.naturalWidth, height: image.naturalHeight }); c.getContext("2d").drawImage(image, 0, 0); return c; });
    for (const kid of tile.kids) {
      for (const [side, [x, y, w, h]] of [kid.from, kid.to].entries()) {
        const ctx = layers[deep][side].getContext("2d");
        ctx.fillStyle = `rgb(${kid.ground[side].join()})`;
        ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
      }
      clear(kid, deep + 1);
    }
  };
  clear(root, 0);
  return layers;
}
function cmpDraw(canvas, { pictures: [a, b], layers, root, foot }, t) {
  const width = a.naturalWidth, tall = [a.naturalHeight, b.naturalHeight], high = tall[0] + (tall[1] - tall[0]) * t, ctx = canvas.getContext("2d");
  if (canvas.width !== width || canvas.height !== Math.max(...tall)) Object.assign(canvas, { width, height: Math.max(...tall) });
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, high);
  ctx.clip();
  ctx.fillStyle = cmpRgb(foot, t);
  ctx.fillRect(0, 0, width, high);
  // was, now: where the tile's two pictures are drawn. Each is drawn without
  // the parts that go their own way, and those then where they are by now
  const over = cmpBlend(t), draw = (tile, deep, was, now) => {
    const [one, other] = tile.kids.length ? layers[deep] : [a, b];
    ctx.globalAlpha = 1;
    ctx.drawImage(one, ...tile.from, ...was);
    ctx.globalAlpha = over;
    ctx.drawImage(other, ...tile.to, ...now);
    ctx.globalAlpha = 1;
    for (const kid of tile.kids) {
      const at = cmpLerp(kid.from, kid.to, t), own = ([, , w, h]) => (kid.fit ? [at[0] + (at[2] - w) * kid.fit[0], at[1] + (at[3] - h) * kid.fit[1], w, h] : at);
      ctx.save();
      ctx.beginPath();
      ctx.rect(...at);
      if (kid.fit) { ctx.clip(); ctx.fillStyle = cmpRgb(kid.inside, t); ctx.fillRect(...at); }
      draw(kid, deep + 1, own(kid.from), own(kid.to));
      ctx.restore();
    }
  };
  draw({ from: [0, 0, width, tall[0]], to: [0, 0, width, tall[1]], kids: root.kids }, 0, [0, 0, width, tall[0]], [0, 0, width, tall[1]]);
  ctx.restore();
}
// The outlines go along: each place with the one it became, by its line. A small
// one is pointed at as it is on the pages, and its glass turns with it
// hold: told whether one that goes somewhere is pointed at, so that it waits
function cmpRings(grid, over, hold) {
  const panes = ["", " ~ .changed-side"].map((which) => grid.querySelector(`:scope > .changed-side${which} .changed-window`)), sides = panes.map((pane) => {
    const box = pane.getBoundingClientRect(), by = new Map();
    for (const mark of pane.querySelectorAll(".changed-mark:not(.quiet)")) {
      const r = mark.getBoundingClientRect(), key = mark.dataset.said;
      (by.get(key) ?? by.set(key, []).get(key)).push({ mark, at: [r.left - box.left, r.top - box.top, r.width, r.height].map((v) => (v / box.width) * 100) });
    }
    return by;
  });
  const rings = [], add = ({ mark }, from, to, alpha) => {
    const ring = mark.cloneNode(true), goes = Math.hypot(to[0] - from[0], to[1] - from[1]) > 1;
    if (mark.classList.contains("small")) {
      ring.onpointerenter = () => { hold(goes); mark.onpointerenter?.(); };
      ring.onpointerleave = () => { hold(false); mark.onpointerleave?.(); };
    }
    over.append(ring);
    rings.push({ ring, from, to, alpha });
  };
  for (const key of new Set(sides.flatMap((by) => [...by.keys()]))) {
    const [was, now] = sides.map((by) => by.get(key) ?? []);
    if (was.length === now.length) was.forEach((one, i) => add(one, one.at, now[i].at, null));
    else { for (const one of was) add(one, one.at, one.at, 1); for (const one of now) add(one, one.at, one.at, 0); }
  }
  const glasses = cmpGlasses(panes, over);
  return (t) => {
    glasses(t);
    for (const { ring, from, to, alpha } of rings) {
      const [x, y, w, h] = cmpLerp(from, to, t);
      ring.style.cssText += `;left:${x}cqw;top:${y}cqw;width:${w}cqw;height:${h}cqw;right:auto;bottom:auto;animation:none;transition:none`;
      if (alpha !== null) ring.style.opacity = alpha ? 1 - cmpBlend(t) : cmpBlend(t);
    }
  };
}
// The glasses of the small places: each has both pages in it, the second over
// the first as far as it has come. A place on one page alone is looked for on both
function cmpGlasses(panes, over) {
  const pages = panes.map((pane) => pane.querySelector(".changed-surface")), all = [];
  if (!pages.every(Boolean)) return () => {};
  const wide = pages.map((page) => parseFloat(page.style.width)), middle = ([x, y, w, h], side) => [((x + w / 2) / wide[side]) * 100, ((y + h / 2) / wide[side]) * 100];
  const sides = panes.map((pane) => [...pane.querySelectorAll(".changed-close")]);
  for (const key of new Set(sides.flat().map((glass) => glass.dataset.said))) {
    const [was, now] = sides.map((glasses) => glasses.filter((glass) => glass.dataset.said === key));
    const pairs = was.length === now.length ? was.map((one, i) => [one, now[i]]) : [...was, ...now].map((one) => [one, one]);
    for (const [one, other] of pairs) {
      const glass = el("span", "changed-close"), boxes = [one.box, other.box];
      glass.dataset.said = key;
      glass.style.setProperty("--lift", one.style.getPropertyValue("--lift"));
      // light() fills it as it does those on the pages; one already lit as this is made has had its call
      glass.fill = () => { if (!glass.firstChild) glass.append(...pages.map((page, side) => closeLook(page, boxes[side]))); };
      if (one.classList.contains("lit")) { glass.classList.add("lit"); glass.fill(); }
      over.append(glass);
      all.push({ glass, at: boxes.map(middle) });
    }
  }
  return (t) => {
    for (const { glass, at: [from, to] } of all) {
      const [x, y] = cmpLerp(from, to, t);
      glass.style.setProperty("--x", `${x}cqw`);
      glass.style.setProperty("--y", `${y}cqw`);
      glass.style.setProperty("--come", cmpBlend(t).toFixed(3));
      glass.classList.toggle("left", x > 50);
    }
  };
}
function cmpMorph(grid) {
  const stage = el("div", "changed-turn"), canvas = el("canvas"), over = el("div", "changed-marks changed-rings"), bar = el("div", "changed-play"), range = el("input");
  stage.setAttribute("aria-hidden", "true");
  stage.append(canvas, over);
  Object.assign(range, { type: "range", min: "0", max: "1000", value: "0" });
  range.setAttribute("aria-label", "From before to after");
  bar.append(range);
  grid.append(stage, bar);
  // at: 0 on the first page, 1 on the second. heading: where it goes. rest: until when it stays
  let scene = null, state = "none", rings = null, at = 0, heading = 1, playing = !reduceMotion, single = false, rest = 0, last = 0, frame = 0, seen = false, holding = false;
  const on = () => cmpView() === "morph" && grid.isConnected;
  function show() {
    const t = at * at * (3 - 2 * at), moving = at > 0 && at < 1;
    grid.dataset.at = at <= 0 ? "before" : at >= 1 ? "after" : scene ? "moving" : "fading";
    grid.style.setProperty("--fade", t.toFixed(3));
    if (moving && scene) { rings ??= cmpRings(grid, over, (on) => { holding = on; }); cmpDraw(canvas, scene, t); rings(t); }
    range.value = String(Math.round(at * 1000));
    range.style.setProperty("--at", String(at));
    range.setAttribute("aria-valuetext", at <= 0 ? "Before" : at >= 1 ? "After" : `${Math.round(at * 100)}% of the way to After`);
  }
  const waiting = () => bar.classList.toggle("coming", state === "coming");
  function step(now) {
    frame = 0;
    if (!on() || !seen || (!playing && !single)) return;
    if (now >= rest && state !== "coming" && (single || !holding)) {
      at = clamp(at + (heading * clamp(now - last, 0, 50)) / CMP_TURN, 0, 1);
      // There: not at the end it is only now leaving
      if (at === (heading > 0 ? 1 : 0)) {
        if (single) { single = false; show(); return; }
        heading = -heading;
        rest = now + CMP_REST;
      }
      show();
    }
    last = now;
    frame = requestAnimationFrame(step);
  }
  const go = () => { if (!frame) { last = performance.now(); frame = requestAnimationFrame(step); } };
  async function load() {
    if (state !== "none") return;
    state = "coming";
    waiting();
    // None to be had, or to ask for: faded, as it says at the top
    scene = grid.cmpQuery ? await cmpScene(grid.cmpQuery).catch(() => null) : null;
    state = scene ? "ready" : "faded";
    rest = performance.now() + CMP_REST / 2;
    waiting();
    show();
    go();
  }
  // Taken hold of, it stops there; Morph chosen again sets it going
  range.oninput = () => { playing = single = false; at = Number(range.value) / 1000; show(); };
  range.onkeydown = (e) => e.stopPropagation();
  // A press on the page goes over to the other, and stays there
  grid.addEventListener("click", (e) => {
    if (!on() || !e.target.closest(".changed-window, .changed-turn")) return;
    playing = false;
    heading = single ? -heading : at < 0.5 ? 1 : -1;
    single = !reduceMotion;
    rest = 0;
    if (reduceMotion) at = heading > 0 ? 1 : 0;
    show();
    go();
  });
  // Only what is in view moves, or asks for its pictures
  const near = new IntersectionObserver(([entry]) => {
    if (!grid.isConnected) { near.disconnect(); return; }
    seen = entry.isIntersecting;
    if (seen && on()) { load(); go(); }
  }, { rootMargin: "80px 0px" });
  near.observe(grid);
  return {
    start() { playing = !reduceMotion; single = holding = false; heading = at >= 1 ? -1 : 1; show(); if (seen) { load(); go(); } },
    stop() { delete grid.dataset.at; },
  };
}
