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
  kind: { new: "New page", gone: "Page removed" },
  // What the steps of the agent's note lead to (steppedPath, ready.js)
  stepped: { new: "These steps work only after this change.", gone: "These steps worked only before this change." },
  steps: (unsaved) => `The steps are from your agent’s note, played in copies of both versions.${unsaved ? " What they would have saved was stopped, so what follows a save isn’t shown." : ""}`,
  said: (lines) => (!lines ? "Outlines show the visible changes." : matchMedia("(hover:hover)").matches ? "Hover over a change to see it alone." : "Tap a change to see it alone."),
  same: "No visible changes: this page looks the same before and after.",
  unsure: "No visible changes seen. Some of this page couldn’t be seen, so a change there may be missing here.",
  opening: "Opening both versions…",
  late: "Opening both versions took too long, so the garden stopped.",
  installing: "Installing that version’s packages, then opening it. This can take up to a minute and a half.",
  // Where a side didn't open and the host gave no reason
  both: (none) => (none ? "Neither version could be opened, so there is no before and after." : "Only one version could be opened, so changes can’t be highlighted."),
  // A side opened with packages installed from its package.json, its lockfile
  // being out of step (LOOSE_PACKAGES in src/change-packages.mjs, the same words)
  loose: "This version’s packages may differ from the ones it ran with.",
  as: { demo: (user, side) => DEMO_WORDS.line(side), visitor: () => "Opened as a visitor.", signin: (user) => `Opened with ${user}’s sign-in.` },
};
// The comparisons the host is opening again, from a snapshot
let changedAgain = null;
const changedIs = (change) => (c) => c.id === change.id && c.path === change.path && c.role === change.role;
// The comparisons on screen: the page's one, or each part of a whole change
// (whole-change.js)
const shownComparisons = () => replay?.change?.parts ?? (replay?.change ? [replay.change] : []);
function reopenChanged(change) {
  if (!shownComparisons().includes(change)) return;
  if (replay.change !== change) { wholeReopen(replay.change, change); return; }
  change.frame = null;
  renderChangedPage();
}
function changedReceive(state) {
  changedAgain = state && state.done < state.total ? state : null;
  // Its own came in: shown, once for each time it was opened again
  for (const change of shownComparisons()) if (change.asks && state?.opened.some(changedIs(change))) reopenChanged(change);
  changedSay();
}
// The line under the button: the sign-in under way, then the comparisons
// being opened again
function changedSay() { for (const change of shownComparisons()) saySignin(change); }
function saySignin(change) {
  const say = change.frame?.querySelector(".changed-say");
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
    const r = journeyOrder(graph.roles).find((x) => x.kind !== "context" && x.name !== "guest" && !!pageIn(graph, x.name, change.path));
    if (!r) return null;
    const n = pageIn(graph, r.name, change.path);
    box.append(button(`Open as ${journeyUser(r)}`, () => openChangedPage(n, change, false, !!inChange())));
    return box;
  }
  if (stopped.length && LIVE?.mend) {
    const r = graph.roles.find((x) => x.name === change.role) ?? { name: change.role };
    const who = mendWho(r), user = journeyUser(graph.roles.find((x) => x.name === who) ?? { name: who });
    const again = stopped.some((s) => s.as === "signin");
    change.asks = who;
    box.append(el("p", "changed-message", again ? CHANGED_WORDS.again(user) : CHANGED_WORDS.signin(user)), button(again ? "Sign in again" : "Sign in", async (b) => {
      // In the garden where that journey still needs one, else the window
      if (sheetFor(who) && sheetWants(who)) { openSheet(who); return; }
      b.disabled = true;
      mendTell(say, MEND_WORDS.waiting, true);
      const [path, ...paths] = tapeAims(who), answer = await mendCall("signin", { who, path, paths });
      b.disabled = false;
      if (!answer.ok) mendTell(say, answer.message ?? MEND_WORDS.noWindow);
    }));
    // An app whose own server keeps it shut: a demo login made in a copy of
    // it opens its earlier versions as well. So does one on by default whose
    // pages its own server drew, once the person asks (demoWaysFor)
    const made = graph.roles.find((x) => x.name === who);
    if (made?.demo?.state === "copy" || (made?.demo?.more && !made.demo.opening) || (made?.demo?.auto && made.demo.appData)) {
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
  if (!sides.some((s) => s.retry)) return null;
  box.append(button("Try again", () => reopenChanged(change)));
  return box;
}
// The comparison being asked for: let go of once another page or change shows
let changedAsk = null, changedAsked = 0;
function changedLeave() { changedAsk?.abort(); changedAsk = null; }
function renderChangedPage() {
  const change = replay.change;
  $("sizes").hidden = true;
  showAddress(steppedOn(change.path));
  markPoint(replay.steps[replay.i]);
  markAsk(replay.steps[replay.i]);
  const view = $("view");
  if (view.firstElementChild === change.frame) return;
  changedLeave();
  const asking = changedAsk = new AbortController();
  const frame = el("div", "frame changed-page settling");
  change.frame = frame;
  // Its words, its lines and both pages come in together, where they stay.
  // One slow to answer shows how far it is, after a moment
  let settle;
  frame.comes = within(new Promise((done) => { settle = done; }), CHANGED_HOLD_MS).then(() => frame.classList.remove("settling"));
  change.settle = () => pagesIn(frame).then(settle);
  showFrame(frame, view.firstElementChild);
  markLive();
  frame.append(...[changedBy(change)].filter(Boolean));
  cmpSwitch(frame);
  if (change.whole) { fillWhole(change, frame, asking); return; }
  // Moving quickly from change to change asks only where the person stops
  const quick = performance.now() - changedAsked < 700;
  changedAsked = performance.now();
  // Known to look the same: nothing is opened
  if (compared?.pages[change.id]?.[change.role]?.[change.path] === "rule") {
    const rules = (compared.rules?.[change.id] ?? []).filter((rule) => rule.pages?.includes(change.path));
    if (rules.length) { behindAlone(frame, rules, !!compared.partly?.[change.id]?.[change.role]?.[change.path], pinnedOn(changeById(change.id), change.path), understoodOf(changeById(change.id)).filter((item) => item.page === change.path)); settle(); return; }
  }
  const compare = compareIn(change, frame, asking), ask = () => compare().then(change.settle);
  if (quick) setTimeout(ask, 260); else ask();
}
const CHANGED_HOLD_MS = 600;
// Once every page put in box has loaded
const pagesIn = (box) => Promise.all([...box.querySelectorAll(".changed-window.arriving iframe")].map((page) => new Promise((done) => page.addEventListener("load", done, { once: true }))));
// The edits of a change's prompt that were pinned on a page, and what is said
// under them where the page looks the same
const pinnedOn = (c, path) => (c?.pinned ?? []).filter((edit) => edit.path === path);
function askedSame(asked, unsure) {
  const box = el("div", "changed-said changed-asked-same");
  box.append(...asked.map((edit) => askedItem(edit, unsure ? CHANGED_WORDS.unsure : ASKED_WORDS.behind)));
  return box;
}
// A page that looks the same before and after, with something changed behind
// it: what that is, and no pictures, since the two would be one. A rule's
// place on them goes with them. unsure: not all of the page was seen
// asked: the edits the person pinned on it; understood: what its agent took
// them to ask for there
function behindAlone(frame, rules, unsure, asked, understood = []) {
  const box = el("div", "changed-said changed-last");
  const beside = rulesBeside(rules.map(({ pins, ...rule }) => rule), understood);
  if (understood.length) box.append(understoodBox(understood));
  box.append(rulesPanel(beside, null));
  for (const child of [...frame.children]) if (!child.matches(".changed-by, .changed-views")) child.remove();
  frame.append(...(asked.length ? [askedSame(asked, unsure)] : unsure ? [el("p", "changed-message", CHANGED_WORDS.unsure)] : []), box);
  frame.classList.add("behind-alone");
}
// One page before and after a change, drawn in frame: the two empty at once,
// and what is returned asks for them. whole: one among the change's others,
// whose head says the change for them all
function compareIn(change, frame, asking, { whole = false } = {}) {
  const message = el("p", "changed-message"), captioned = whole ? null : change;
  message.setAttribute("role", "status");
  const grid = el("div", "changed-grid");
  frame.append(message, grid);
  const user = journeyUser(graph.roles.find((r) => r.name === change.role) ?? { name: change.role });
  // The two frames at once, empty, for one that is still to be opened. Each
  // page takes its own's place as it comes in, then the outlines both
  const figures = {};
  for (const [name, label] of [["before", "Before"], ["after", "After"]]) {
    const side = figures[name] = el("figure", "changed-side waiting"), empty = el("div", "changed-window");
    empty.setAttribute("aria-hidden", "true");
    side.append(sideCaption(label, null, captioned));
    // The room its line on how it was opened will take
    if (change.role !== "guest") side.append(el("p", "changed-message", "\u00a0"));
    side.append(empty);
    grid.append(side);
  }
  const put = (name, side, viewport) => {
    const figure = changeSide(name === "before" ? "Before" : "After", side, viewport, user, change.role !== "guest", captioned);
    figures[name].replaceWith(figure);
    figures[name] = figure;
    // One that didn't open has nothing to lie over the other. A page that
    // came or went has: nothing itself (compare.js)
    grid.classList.toggle("apart", !!grid.querySelector(".changed-window.unopened"));
  };
  const query = new URLSearchParams({ id: change.id, path: change.path, role: change.role });
  let cameOrWent;
  const stepped = steppedPath(change.path), kinds = stepped ? CHANGED_WORDS.stepped : CHANGED_WORDS.kind;
  return () => {
    if (asking.signal.aborted) return new Promise(() => {});
    // One that is ready comes in before this would be read
    setTimeout(() => { if (!message.textContent) message.textContent = CHANGED_WORDS.opening; }, 250);
    return askInParts(`${LIVE.visual.url}?${query}`, { "X-Vibegarden-Visual": LIVE.visual.token }, (part) => {
    if (!frame.isConnected) return;
    for (const name of ["before", "after"]) if (part[name]) put(name, part[name], part.viewport);
    // A page that came or went has nothing to compare: so it says to the end
    cameOrWent ??= part.kind;
    // What the host is at, in its own words, where it says (part.step)
    const step = typeof part.step === "string" && part.step.trim() ? part.step.trim() : null;
    message.textContent = part.installing ? CHANGED_WORDS.installing : step ?? kinds[cameOrWent] ?? (grid.querySelector(".waiting") ? CHANGED_WORDS.other : CHANGED_WORDS.looking);
  }, asking.signal, LIVE.waits?.compare ?? 100000).then(({ ok, body }) => {
      if (!ok) throw new Error();
      const { before, after, viewport, boxes, groups, rules, alike, kind, asked, understood = [] } = body, sides = { before, after };
      if (!frame.isConnected) return;
      // A side shown with packages that may not be the ones it ran with: said
      // once, under the two pages, with which side where it is only one
      const loose = ["before", "after"].filter((name) => sides[name]?.loose);
      if (loose.length) {
        const note = el("p", "changed-message changed-loose", loose.length === 2 ? CHANGED_WORDS.loose : `${loose[0] === "before" ? "Before" : "After"}: ${CHANGED_WORDS.loose}`);
        grid.after(note);
      }
      // Without the app's .env files: what is missing may be why, not the change
      if (withoutEnv() && ["before", "after"].some((name) => !sides[name]?.absent && (sides[name]?.noEnv || !(sides[name]?.html || sides[name]?.shown)))) {
        const shut = ["before", "after"].every((name) => sides[name]?.absent || !(sides[name]?.html || sides[name]?.shown));
        grid.after(withoutEnvNote(shut));
      }
      if (stepped) grid.after(el("p", "changed-message changed-steps", CHANGED_WORDS.steps(before.unsaved || after.unsaved)));
      // Nothing to outline, known only now that both are in: no before and
      // after, only the page
      if (alike && kind !== "rule") {
        message.textContent = CHANGED_WORDS[alike];
        if (understood.length) grid.before(understoodAlone(understood));
        if (!after.shown) put("after", after, viewport);
        figures.before.remove();
        figures.after.querySelector("figcaption").replaceChildren(el("span", "changed-which", "The page"));
        grid.classList.add("one");
        return;
      }
      // The same, with something changed behind it. Among a change's others it
      // goes, and its lines stand after them all
      if (kind === "rule" && rules?.length) {
        if (whole) wholeBare(change); else behindAlone(frame, rules, alike === "unsure", asked ?? [], understood);
        return;
      }
      // Its HTML came before, and stands
      const there = (side) => side.html || side.shown;
      // A side that didn't open says why once, here over both, and not under
      // each: one reason for both is one sentence
      const failed = ["before", "after"].filter((name) => !there(sides[name]) && !sides[name].absent);
      const whys = failed.filter((name) => sides[name].reason).map((name) => [name === "before" ? "Before" : "After", sides[name].reason]);
      const whyNot = !whys.length ? CHANGED_WORDS.both(failed.length === 2) : whys.length === 2 && whys[0][1] === whys[1][1] ? whys[0][1] : whys.map(([side, why]) => `${side}: ${why}`).join(" ");
      message.textContent = kinds[kind] ?? (there(before) && there(after)
        ? boxes === null ? "The visible changes couldn’t be highlighted."
          : boxes.length ? CHANGED_WORDS.said(!!groups) : "No visible changes in this view."
        : whyNot);
      // Lines that look like what they are, buttons, need no words over them: for a screen reader alone
      if (message.textContent === CHANGED_WORDS.said(true)) message.classList.add("sr");
      if (!groups && understood.length) grid.before(understoodAlone(understood));
      const actions = changedActions(change, [before, after]);
      if (actions) grid.before(actions);
      changedSay();
      // Neither opened: the sentence and its button, with no empty frames
      if (failed.length === 2) { grid.hidden = true; return; }
      const surfaces = {};
      let both = !!boxes?.length;
      for (const name of ["before", "after"]) {
        if (!sides[name].shown) put(name, sides[name], viewport);
        surfaces[name] = figures[name].querySelector(".changed-window:not([aria-hidden], .absent)");
        both &&= !!surfaces[name];
      }
      // The page on one side, and on the other that it isn't there
      const lone = !failed.length && !!before.absent !== !!after.absent;
      if (!both && !lone) grid.classList.add("apart");
      // With no lines for them, the places alone
      const areas = (boxes ?? []).map(({ x, y, w, h }) => [x, y, w, h]);
      if (whole) change.looks = comparisonLooks(body, (name) => figures[name].querySelector("iframe")?.srcdoc);
      // With lines, each has its own colour, there and on both pages; with none,
      // the outlines are all there is
      drawSaid(groups ?? [{ name: PAGE_NAME, lines: areas.map((box) => ({ before: [box], after: [box] })) }], surfaces, !!groups);
      // Among a change's others, a line on several of them stands after them
      // all: here only with its place on these two
      const all = whole ? wholeShown() : null, here = rules?.filter((rule) => rule.pins || !all || !wholeOnce(all, rule)) ?? [];
      if (here.length) drawRulePins(here, surfaces);
      // With no lines, the person's words alone
      if (!groups && asked && both) { const box = el("div", "changed-said"); box.append(...asked.map((edit) => askedItem(edit))); grid.before(box); }
      if (groups) {
        // What the person has scrolled to stays where it is
        const high = frame.scrollHeight;
        grid.before(saidPanel(groups, frame, asked, understood));
        if (frame.scrollTop > 0) frame.scrollTop += frame.scrollHeight - high;
      }
      // What is seen first, and what is behind it last: under the two pages
      if (here.length) {
        const behind = el("div", "changed-said changed-last");
        behind.append(rulesPanel(rulesBeside(here, understood), frame));
        if (behind.childElementCount) (grid.parentElement.querySelector(":scope > .changed-loose") ?? grid).after(behind);
      }
      if (both || lone) cmpReady(grid, both ? query : null);
      // The lines say where to go; with none, to the first place
      if (change.logic) showLogic(frame);
      else if (!groups && !whole) showFirstMark(frame);
    })
    .catch((error) => { if (asking.signal.aborted) return;
      // Neither a part nor an end for too long (askInParts): said, not waited on
      message.textContent = error?.late ? CHANGED_WORDS.late : "The historical pages couldn’t be opened.";
      // The dev server restarted under it, say: the same question again
      const box = el("div", "mend-do changed-do"), again = el("button", "copy mend-b primary", "Try again");
      again.type = "button";
      again.onclick = () => reopenChanged(change);
      box.append(again);
      grid.replaceWith(box);
    });
  };
}
// A change further down the page: brought into view, unless the person has
// begun to scroll
function showFirstMark(frame) {
  // Once the windows have their scale
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const mark = [...frame.querySelectorAll(".changed-mark:not(.quiet)")].sort(higher)[0];
    if (!mark || !frame.isConnected || frame.scrollTop > 0) return;
    const at = mark.getBoundingClientRect(), pane = frame.getBoundingClientRect();
    if (Math.min(at.bottom, at.top + 120) <= pane.bottom) return;
    bringIntoView(frame, mark);
  }));
}
// signedIn: the side beside it has a line on how it was opened
// A side's caption: which it is, the change it is before or after by its
// words and day, and its commit last, small
function sideCaption(label, side, change) {
  const caption = el("figcaption"), c = change ? changeById(change.id) : null;
  caption.append(el("span", "changed-which", label));
  if (c) {
    const words = c.kind === "prompt" ? c.text : c.label, of = el("span", "changed-of", words), day = el("span", "changed-day", dayText(c.at));
    of.title = words;
    day.title = changeDate(c);
    caption.append(of, day);
  }
  if (side?.revision) caption.append(el("code", null, side.revision));
  return caption;
}
function changeSide(label, side, viewport, user, signedIn, change = null) {
  const figure = el("figure", "changed-side");
  figure.append(sideCaption(label, side, change));
  // The page isn't in this version: an empty frame in its place
  if (side.absent) {
    if (signedIn) figure.append(el("p", "changed-message", "\u00a0"));
    const empty = el("div", "changed-window absent");
    empty.append(el("p", null, side.reason));
    figure.append(empty);
    return figure;
  }
  if (side.as && (side.html || side.as === "signin")) figure.append(el("p", "changed-message", CHANGED_WORDS.as[side.as](user, side)));
  // It didn't open: an empty frame in its place. Why is said once, over
  // both sides (renderChangedPage)
  if (!side.html) {
    if (signedIn && !(side.as === "signin")) figure.append(el("p", "changed-message", "\u00a0"));
    const empty = el("div", "changed-window absent unopened");
    empty.setAttribute("aria-hidden", "true");
    figure.append(empty);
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
  // The whole page: it scrolls with the pane, both sides together
  const height = side.height ?? viewport.height;
  surface.style.height = `${height}px`;
  surface.append(iframe);
  wrap.append(surface);
  wrap.style.aspectRatio = `${viewport.width} / ${height}`;
  figure.append(wrap);
  const resize = new ResizeObserver(() => {
    if (!figure.isConnected) { resize.disconnect(); return; }
    surface.style.transform = `scale(${wrap.clientWidth / viewport.width})`;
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
  const chips = changedChips(c, path);
  if (chips) box.append(chips);
  return box;
}
// A change no list held when its comparison was opened (a reload on one
// older than the list's newest): its head, and which change each side is of,
// go in once the page's own history or an older page of changes knows it
function changedByAgain() {
  const change = replay?.change, frame = change?.frame;
  if (!frame?.isConnected || frame.querySelector(":scope > .changed-by")) return;
  const head = changedBy(change);
  if (!head) return;
  frame.prepend(head);
  cmpPlace(frame);
  if (frame.querySelector(".changed-grid.one")) return;
  if (change.whole) { wholeAgain(); return; }
  for (const caption of frame.querySelectorAll(".changed-side figcaption")) {
    const which = caption.querySelector(".changed-which");
    if (!which || caption.querySelector(".changed-of")) continue;
    which.after(...[...sideCaption(which.textContent, null, change).children].slice(1));
  }
}
// A button for each page that looks different, by what happened to it, then one
// for each with a logic change and one for those on no page. The pages in their own
// order, this one marked where it stands, so a chip stays put as one after
// another is opened, every one of them however many. null where there is nowhere
// else to go
function changedChips(c, path) {
  const chips = el("div", "change-chips"), order = chipOrder(c), looks = visualPages(c), behind = logicPages(c);
  const visual = order.filter((other) => looks.includes(other)), logic = order.filter((other) => behind.includes(other));
  if (path && !visual.includes(path) && !logic.includes(path)) visual.unshift(path);
  const onLogic = logic.includes(path) && (!!replay?.change?.logic || !visual.includes(path));
  const loose = visual.length + logic.length > 0 && pagelessRules(c).length > 0;
  if (visual.length + logic.length + Number(loose) < (path ? 2 : 1)) return null;
  const sets = new Map(), add = (name, chip) => sets.set(name, [...sets.get(name) ?? [], chip]);
  for (const [kind, paths, here] of [["visual", visual, !onLogic], ["logic", logic, onLogic]]) {
    for (const other of paths) {
      const chip = pageChip(c, other, kind === "logic");
      if (here && other === path) chip.setAttribute("aria-current", "page");
      add(kind === "logic" ? kind : changedKind(c, other) ?? kind, chip);
    }
  }
  if (loose) {
    const chip = el("button", "change-chip logic");
    chip.type = "button";
    chip.append(el("span", "change-chip-name", RULES_FROM));
    chip.title = `${FACE_WORDS.logic} on no page`;
    const whole = wholeShown();
    if (whole?.id === c.id && whole.behind) chip.setAttribute("aria-current", "true");
    chip.onclick = () => openWhole(c, !chip.hasAttribute("aria-current"));
    add("logic", chip);
  }
  for (const [name, said] of Object.entries(CHIP_SETS)) {
    if (!sets.has(name)) continue;
    const set = el("div", "chip-set"), row = el("div", "chip-row");
    row.append(...sets.get(name));
    // Pages it only changed, and nothing else to tell them from: no name
    if (sets.size > 1 || name !== "visual") {
      const label = el("span", "chip-set-name", said);
      label.setAttribute("aria-hidden", "true");
      set.setAttribute("role", "group");
      set.setAttribute("aria-label", said);
      set.append(label);
    }
    set.append(row);
    chips.append(set);
  }
  return chips;
}
// What changed behind a page: brought into view
function showLogic(frame) {
  const rules = frame?.querySelector(".changed-rules");
  if (rules) bringIntoView(frame, rules);
}
// More of its pages can be opened now
function changedChipsAgain() {
  const change = replay?.change, by = change?.frame?.querySelector(".changed-by"), c = by && changeById(change.id);
  if (!c) return;
  const was = by.querySelector(".change-chips"), now = changedChips(c, change.path);
  if (!was || !now) { was?.remove(); if (now) by.append(now); return; }
  if (now.innerHTML === was.innerHTML) return;
  const at = [...was.querySelectorAll("button")].indexOf(document.activeElement);
  was.replaceWith(now);
  if (at >= 0) now.querySelectorAll("button")[at]?.focus({ preventScroll: true });
}
