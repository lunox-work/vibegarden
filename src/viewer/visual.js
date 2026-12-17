// A change opens in the ordinary page view with two read-only HTML frames.
// A side that stopped at a sign-in has a button for one: the app's own
// sign-in over the garden (sheet.js) or the Chrome window (mend.js). Once it
// is saved the host opens every comparison it had stopped again
// (src/visual-history.mjs), and the open page shows its own as it comes in.
const CHANGED_WORDS = {
  make: () => `Or make a demo login: a made-up account, with none of your data. ${DEMO_WORDS.copy}`,
  signin: (user) => `Sign in to open this page as ${user}. Other changes that stopped at a sign-in open again too.`,
  again: (user) => `${user}’s sign-in doesn’t open this version.`,
  saved: "Opening the changes that stopped at a sign-in again…",
  progress: (done, total) => `Opening the changes that stopped at a sign-in again: ${done} of ${total}…`,
  other: "Opening the other version…",
  looking: "Looking for what changed…",
  opening: "Opening both versions…",
  packages: "This version ran with packages that aren’t installed now. Vibegarden can install them apart from your app, for this and other old versions you open.",
  installing: "Installing that version’s packages, then opening it. The first time can take a few minutes…",
  as: { demo: () => DEMO_WORDS.line(), visitor: () => "Opened as a visitor.", signin: (user) => `Opened with ${user}’s sign-in.` },
};
// The comparisons the host is opening again, from a snapshot
let changedAgain = null;
const changedIs = (change) => (c) => c.id === change.id && c.path === change.path && c.role === change.role;
// How many comparisons are ready, at the head of Changes while the host
// takes them (src/visual-history.mjs)
function historyReceive(index) {
  const line = $("changesIndex");
  line.hidden = !index;
  line.textContent = index ? `Getting before and after ready: ${index.done} of ${index.total}` : "";
  // The line takes its room from the list: what is on screen once it has settled
  if (index) { changesToFoot(); wantChangesShown(); }
}
// The changes on screen, in this journey: the host takes them first. Told
// again only once they are others
let changesWantedFirst = "";
// Or, with a page open, its own history: the newest, and the first
function wantChangesShown() {
  if (!LIVE?.visual) return;
  if (mode === "replay") {
    if (!isOpen("historyPanel") || !historyShown?.data.changes.length) return;
    const ids = historyShown.data.changes.map((c) => c.id);
    askFirst([...new Set([ids[0], ...ids.slice(-30).reverse()])], { path: historyShown.path, role: replay.target.role });
    return;
  }
  if (!isOpen("changesPanel")) return;
  const list = $("changesList"), frame = list.parentElement.getBoundingClientRect();
  const ids = [...list.querySelectorAll(".change[data-id]")].filter((li) => { const r = li.getBoundingClientRect(); return r.bottom > frame.top && r.top < frame.bottom; }).map((li) => li.dataset.id);
  askFirst(ids, { role });
}
function askFirst(ids, of) {
  const query = String(new URLSearchParams({ first: ids.join(","), ...of }));
  if (!ids.length || query === changesWantedFirst) return;
  changesWantedFirst = query;
  fetch(`${LIVE.visual.url}?${query}`, { method: "POST", headers: { "X-Vibegarden-Visual": LIVE.visual.token } }).catch(() => {});
}
function reopenChanged(change) {
  if (replay?.change !== change) return;
  change.frame = null;
  renderChangedPage();
}
function changedReceive(state) {
  changedAgain = state && state.done < state.total ? state : null;
  const change = replay?.change;
  if (!change) return;
  // Its own came in: shown, once for each time it was opened again
  if (change.asks && state?.opened.some(changedIs(change))) { reopenChanged(change); return; }
  changedSay();
}
// The line under the button: the sign-in under way, then the comparisons
// being opened again
function changedSay() {
  const change = replay?.change, say = change?.frame?.querySelector(".changed-say");
  if (!say) return;
  const mine = mendLive?.who === change.asks && JSON.stringify(mendLive) !== change.heard ? mendLive : null;
  const going = changedAgain?.waiting.some(changedIs(change));
  const text = going ? CHANGED_WORDS.progress(changedAgain.done, changedAgain.total)
    : !mine ? "" : mine.state === "done" && mine.opens !== false ? CHANGED_WORDS.saved : mendSaid(mine);
  mendTell(say, text, going || mine?.state === "waiting");
  change.frame.querySelector(".changed-do .primary").disabled = !!going;
}
// What to do about a side that didn't open, or null
function changedActions(change, sides) {
  const box = el("div", "mend-do changed-do"), say = el("p", "mend-say changed-say");
  say.setAttribute("aria-live", "polite");
  const button = (label, onclick, primary = true) => { const b = el("button", `copy mend-b${primary ? " primary" : ""}`, label); b.type = "button"; b.onclick = () => onclick(b); return b; };
  const stopped = sides.filter((s) => s.signin);
  change.asks = null;
  // What an earlier sign-in ended with says nothing about this one
  change.heard = mendLive?.state === "waiting" ? null : JSON.stringify(mendLive);
  if (stopped.length && change.role === "guest") {
    // A visitor sent to sign in is the app as built: the page is somebody's
    const r = journeyOrder(graph.roles).find((x) => x.kind !== "context" && x.name !== "guest" && graph.nodes.some((n) => n.type === "page" && n.role === x.name && n.path === change.path));
    if (!r) return null;
    const n = graph.nodes.find((x) => x.type === "page" && x.role === r.name && x.path === change.path);
    box.append(button(`Open as ${journeyUser(r)}`, () => openChangedPage(n, change)));
    return box;
  }
  if (stopped.length && LIVE?.mend) {
    const r = graph.roles.find((x) => x.name === change.role) ?? { name: change.role };
    const who = mendWho(r), user = journeyUser(graph.roles.find((x) => x.name === who) ?? { name: who });
    const again = stopped.some((s) => s.as === "signin");
    change.asks = who;
    box.append(el("p", "changed-message", again ? CHANGED_WORDS.again(user) : CHANGED_WORDS.signin(user)), button(again ? "Sign in again" : "Sign in", async (b) => {
      // In the garden where that journey still needs one, else the window
      if (taped(who) && sheetFor(who)) { openSheet(who); return; }
      b.disabled = true;
      mendTell(say, MEND_WORDS.waiting, true);
      const [path, ...paths] = tapeAims(who), answer = await mendCall("signin", { who, path, paths });
      b.disabled = false;
      if (!answer.ok) mendTell(say, answer.message ?? MEND_WORDS.noWindow);
    }));
    // An app whose own server keeps it shut: a demo login made in a copy of
    // it opens its earlier versions as well
    const made = graph.roles.find((x) => x.name === who);
    if (made?.demo?.state === "copy" || (made?.demo?.more && !made.demo.opening)) {
      box.append(button(DEMO_WORDS.make, async (b) => {
        b.disabled = true;
        const answer = await demoUse(who, true, !!made.demo.more);
        mendTell(say, answer.ok ? DEMO_WORDS.making : DEMO_WORDS.failed, answer.ok);
        if (!answer.ok) b.disabled = false;
      }, false), el("p", "changed-message", CHANGED_WORDS.make()));
    }
    box.append(say);
    return box;
  }
  if (sides.some((s) => s.packages)) {
    box.append(el("p", "changed-message", CHANGED_WORDS.packages), button("Install them and open", () => { packagesWanted = true; reopenChanged(change); }));
    return box;
  }
  if (!sides.some((s) => s.retry)) return null;
  box.append(button("Try again", () => reopenChanged(change)));
  return box;
}
// The person asked for old versions' own packages, on one of them
let packagesWanted = false;
// The comparison being asked for: let go of once another page or change shows
let changedAsk = null, changedAsked = 0;
function changedLeave() { changedAsk?.abort(); changedAsk = null; }
function renderChangedPage() {
  const change = replay.change;
  $("sizes").hidden = true;
  $("url").textContent = change.path;
  markPoint(replay.steps[replay.i]);
  markAsk(replay.steps[replay.i]);
  const view = $("view");
  if (view.firstElementChild === change.frame) return;
  changedLeave();
  const asking = changedAsk = new AbortController();
  const frame = el("div", "frame changed-page");
  change.frame = frame;
  showFrame(frame, view.firstElementChild);
  markLive();

  const message = el("p", "changed-message");
  message.setAttribute("role", "status");
  const grid = el("div", "changed-grid");
  frame.append(...[changedBy(change)].filter(Boolean), message, grid);
  // One that is ready comes in before this would be read
  setTimeout(() => { if (!message.textContent) message.textContent = packagesWanted ? CHANGED_WORDS.installing : CHANGED_WORDS.opening; }, 250);
  const user = journeyUser(graph.roles.find((r) => r.name === change.role) ?? { name: change.role });
  // The two frames at once, empty, for one that is still to be opened. Each
  // page takes its own's place as it comes in, then the outlines both
  const figures = {};
  for (const [name, label] of [["before", "Before"], ["after", "After"]]) {
    const side = figures[name] = el("figure", "changed-side waiting"), empty = el("div", "changed-window");
    empty.setAttribute("aria-hidden", "true");
    side.append(el("figcaption", null, label));
    // The room its line on how it was opened will take
    if (change.role !== "guest") side.append(el("p", "changed-message", "\u00a0"));
    side.append(empty);
    grid.append(side);
  }
  const put = (name, side, viewport) => {
    const figure = changeSide(name === "before" ? "Before" : "After", side, viewport, user);
    figures[name].replaceWith(figure);
    figures[name] = figure;
  };
  const query = new URLSearchParams({ id: change.id, path: change.path, role: change.role, ...(packagesWanted ? { packages: "1" } : {}) });
  // Moving quickly from change to change asks only where the person stops
  const quick = performance.now() - changedAsked < 700;
  changedAsked = performance.now();
  new Promise((go) => { if (quick) setTimeout(go, 260); else go(); }).then(() => (asking.signal.aborted ? new Promise(() => {}) : askInParts(`${LIVE.visual.url}?${query}`, { "X-Vibegarden-Visual": LIVE.visual.token }, (part) => {
    if (!frame.isConnected) return;
    for (const name of ["before", "after"]) if (part[name]) put(name, part[name], part.viewport);
    message.textContent = grid.querySelector(".waiting") ? CHANGED_WORDS.other : CHANGED_WORDS.looking;
  }, asking.signal)))
    .then(({ ok, body }) => {
      if (!ok) throw new Error();
      const { before, after, viewport, boxes } = body, sides = { before, after };
      if (!frame.isConnected) return;
      // Its HTML came before, and stands
      const there = (side) => side.html || side.shown;
      // What only moved is outlined where nothing else changed
      const changes = boxes?.filter((b) => !b.moved) ?? [], lifted = changes.length ? changes : boxes ?? [];
      message.textContent = there(before) && there(after)
        ? boxes === null ? "The visible changes couldn’t be highlighted."
          : !boxes.length ? "No visible changes in this view."
            : !changes.length ? "Outlines show what moved. Nothing else changed in this view."
              : `Outlines show the visible changes.${changes.length < boxes.length ? " Content that only moved isn’t outlined." : ""}`
        : "Both versions must open to highlight visible changes.";
      const actions = changedActions(change, [before, after]);
      if (actions) grid.before(actions);
      changedSay();
      for (const name of ["before", "after"]) {
        if (!sides[name].shown) put(name, sides[name], viewport);
        const shownIn = figures[name].querySelector(".changed-window:not([aria-hidden])"), mine = lifted.filter((b) => !b.on || b.on === name);
        // A side with none of its own is veiled too, so both compare alike
        if (shownIn && lifted.length) shownIn.append(changeMarks(mine, viewport));
      }
    })
    .catch(() => { if (asking.signal.aborted) return; message.textContent = "The historical pages couldn’t be opened.";
      // The dev server restarted under it, say: the same question again
      const box = el("div", "mend-do changed-do"), again = el("button", "copy mend-b primary", "Try again");
      again.type = "button";
      again.onclick = () => reopenChanged(change);
      box.append(again);
      grid.replaceWith(box);
    });
}
// The changes lifted off the page: a veil over the rest, cut open round each
// one, and an outline standing over it. Laid over the window and not in the
// scaled page, so the lines are as fine at any size
let changeVeils = 0;
function changeMarks(boxes, viewport) {
  const layer = el("div", "changed-marks"), id = `changedVeil${changeVeils++}`;
  layer.setAttribute("aria-hidden", "true");
  const svg = (name, attributes = {}) => { const e = document.createElementNS("http://www.w3.org/2000/svg", name); for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, v); return e; };
  const veil = svg("svg", { class: "changed-veil" }), mask = svg("mask", { id, maskUnits: "userSpaceOnUse", x: 0, y: 0, width: "100%", height: "100%" });
  mask.append(svg("rect", { width: "100%", height: "100%", fill: "#fff" }));
  veil.append(mask, svg("rect", { class: "changed-dim", width: "100%", height: "100%", mask: `url(#${id})` }));
  layer.append(veil);
  for (const { x, y, w, h } of boxes) {
    const mark = el("span", "changed-mark"), hole = svg("rect", { class: "changed-hole" });
    const place = { "--l": x / viewport.width, "--t": y / viewport.height, "--r": 1 - (x + w) / viewport.width, "--b": 1 - (y + h) / viewport.height };
    for (const [k, v] of Object.entries(place)) for (const e of [mark, hole]) e.style.setProperty(k, `${v * 100}%`);
    mask.append(hole);
    layer.append(mark);
  }
  return layer;
}
function changeSide(label, side, viewport, user) {
  const figure = el("figure", "changed-side");
  const caption = el("figcaption", null, label);
  if (side.revision) caption.append(el("code", null, side.revision));
  figure.append(caption);
  if (side.as && (side.html || side.as === "signin")) figure.append(el("p", "changed-message", CHANGED_WORDS.as[side.as](user)));
  if (!side.html) {
    figure.append(el("p", "changed-message", side.reason));
    return figure;
  }
  const wrap = el("div", "changed-window arriving"), surface = el("div", "changed-surface");
  const iframe = el("iframe");
  iframe.title = `${label} the change`;
  iframe.setAttribute("sandbox", "");
  iframe.tabIndex = -1;
  iframe.onload = () => wrap.classList.remove("arriving");
  iframe.srcdoc = side.html;
  surface.style.width = `${viewport.width}px`;
  surface.style.height = `${viewport.height}px`;
  surface.append(iframe);
  wrap.append(surface);
  figure.append(wrap);
  const resize = new ResizeObserver(() => {
    if (!figure.isConnected) { resize.disconnect(); return; }
    const scale = wrap.clientWidth / viewport.width;
    wrap.style.height = `${viewport.height * scale}px`;
    surface.style.transform = `scale(${scale})`;
  });
  resize.observe(wrap);
  return figure;
}

// Which change this is: who made it and when, its words, and its other pages
function changedBy({ id, path }) {
  const c = changeById(id);
  if (!c) return null;
  const box = el("div", "changed-by"), top = el("p", "changed-who"), ago = el("span", "ago", agoText(c.at));
  ago.dataset.at = c.at;
  ago.dataset.bare = "";
  ago.title = changeDate(c);
  top.append(el("b", null, makerOf(c)), ago);
  const words = el("p", "changed-words", c.kind === "prompt" ? c.text : c.label);
  words.title = words.textContent;
  box.append(makerMark(makerOf(c)), top, words);
  if (changedPages(c).length > 1) {
    // This page first. A change to something every page shows names a few,
    // and the rest when asked
    const paths = [path, ...changedPages(c).filter((other) => other !== path)], chips = el("div", "change-chips");
    const chipOf = (other) => {
      const chip = pageChip(c, other);
      if (other === path) chip.setAttribute("aria-current", "page");
      return chip;
    };
    const shown = paths.length <= CHIPS + 2 ? paths.length : CHIPS + 1;
    chips.append(...paths.slice(0, shown).map(chipOf));
    if (shown < paths.length) {
      const more = el("button", "change-chip change-more", `${paths.length - shown} more pages`);
      more.type = "button";
      more.onclick = () => { const rest = paths.slice(shown).map(chipOf); more.replaceWith(...rest); rest[0].focus(); };
      chips.append(more);
    }
    box.append(chips);
  }
  return box;
}
