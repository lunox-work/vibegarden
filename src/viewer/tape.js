// ---------- A journey that needs a sign-in ---------------------------------------------------------
// Spec: docs/specs/2026-12-13-sign-in-tape-design.md, changed by
// docs/architecture.md (Decisions: one tree with a person round it)
// A signed-in user's journey with no sign-in saved, or with one that no
// longer gets in (role.signin "none" or "out", from signinOf in
// src/pictures.mjs), is asked for once. Round the one tree its person
// stands greyed out with a padlock (people.js). In that journey the ask stands over the
// tree, with what it needs said under it. Behind it the canvas takes no
// pointer (input.js) and the pages keep their names: a press on one opens it
// pending (points.js), and search still opens every page.
const needsSignin = (r) => r?.signin === "none" || r?.signin === "out";
function taped(name) { return needsSignin(graph.roles.find((r) => r.name === name)); }
// A page still shut once every way in has been tried (walledOff, pending.js)
// says so with the journey's own padlock, and the footer counts them. In a
// builder's preview (LIVE.preview) sign-ins are off on purpose, so where a
// saved file names the command, a preview says plainly that it can't
const WALL_WORDS = {
  count: (n) => `${n} ${n === 1 ? "page needs" : "pages need"} a sign-in`,
  countTitle: (user) => `See how to open ${user}’s pages`,
  preview: "Pages behind a sign-in can’t be pictured in this preview yet. Open your app with Vibegarden on your own computer to see them.",
  previewNext: "Open your app with Vibegarden on your own computer and sign in there: pages behind a sign-in can’t be pictured in this preview yet.",
  previewDemo: "The demo login couldn’t open it. Open your app with Vibegarden on your own computer and sign in there to see it.",
};
// The padlock, as round the tree (padlock in people.js): an ochre body lit
// from the right, a metal shackle, an ink keyhole, on a short strip of the
// tape. It settles in as the frame opens, lifts its shackle while Sign in is
// under the pointer, and stays open while a sign-in waits (viewer.css)
function wallMark() {
  const mark = el("div", "wall-mark");
  mark.setAttribute("aria-hidden", "true");
  mark.innerHTML = '<span class="wall-band"></span><svg viewBox="0 0 40 46" width="40" height="46"><g class="wall-shackle"><path d="M12.5 22V14.5a7.5 7.5 0 0 1 15 0V22"/></g><rect class="wall-shade" x="6" y="21" width="28" height="22" rx="5.5"/><rect class="wall-body" x="6" y="19.5" width="28" height="22" rx="5.5"/><rect class="wall-glint" x="22" y="22.5" width="6" height="15.5" rx="2.5"/><circle class="wall-key" cx="20" cy="28.6" r="2.7"/><rect class="wall-key" x="18.9" y="29.6" width="2.2" height="6" rx="1.1"/></svg>';
  return mark;
}
// A journey no page asks a sign-in of yet (role.signin "visitor",
// likeVisitorOf in src/pictures.mjs): set aside, with no tape and no Sign
// in (shownJourneys, core.js)
const sameAsVisitor = (name) => [...graph.roles, ...(graph.alike ?? [])].find((r) => r.name === name)?.signin === "visitor";
// While the garden is still finding a way in by itself, the ask waits: this
// browser's own sign-in is taken with no click (borrow.js), and a demo login
// that opens a page is used with none (demoOf in src/pictures.mjs). A line
// says so and the tree stays open; the ask comes once neither got in, or
// once the garden is at rest with the demo login still untried (a sign-in
// taken back leaves nothing under way to try it)
// The garden pictures one journey at a time and says where each one is
// (role.filling, src/garden.mjs). Only a journey being pictured is still
// finding its way in: one waiting its turn or stopped has its ask, with
// something to press. A graph that doesn't say goes by the pass
const tapeQuiet = (r) => !!(LIVE?.mend || LIVE?.preview) && r?.demo?.state === "trying" && (r.filling ? r.filling.state === "taking" : !!(liveStage || liveTaking));
// A demo login isn't being made for a journey whose pictures aren't being
// taken: its tape has no busy button for one, and no line about one. A
// journey the garden has said nothing of yet (no role.filling: the first
// seconds, where Visitor's go first) goes by the pass under way. Nor for
// one with no page to try it on ("none", demoOf in src/pictures.mjs)
const demoIdle = (r) => r?.demo?.state === "none" || (r?.demo?.state === "trying" && (r.filling ? r.filling.state !== "taking" : !(liveTaking && (!liveTaking.role || liveTaking.role === r.name))));
const FILL_WORDS = {
  queued: "Waiting its turn",
  // Under Next: on a page never tried, while its journey is being pictured
  coming: "The garden is taking this journey’s pictures, this page’s among them.",
  stopped: (why) => (why ? `Stopped: ${why}` : "Stopped"),
  again: "Try again",
  failed: "Couldn’t start again. Try again.",
  // opened and of count only the pages a visitor doesn't see
  partial: (opened, of) => `A demo login opened ${opened} of ${of} ${of === 1 ? "page" : "pages"}.`,
  // role.signin "visitor": no page asks a sign-in of this user yet
  // (likeVisitorOf in src/pictures.mjs), on a page of theirs
  likeVisitorNext: "No page of this app asks for a sign-in yet. Switch to Visitor to see this page.",
};
// A stopped journey's pictures, started again (retry in src/host/mend.mjs,
// which restarts that journey's lane)
function fillAgain(name, say) {
  const b = el("button", "copy mend-b fill-again", FILL_WORDS.again);
  b.type = "button";
  b.addEventListener("click", async (e) => {
    e.stopPropagation();
    b.disabled = true;
    try {
      const answer = await mendCall("retry", { role: name });
      if (!answer.ok && say) mendTell(say, answer.message ?? FILL_WORDS.failed);
    } finally { b.disabled = false; }
  });
  return b;
}
const asked = (name) => taped(name) && !tapeQuiet(graph.roles.find((r) => r.name === name));
// A sign-in asked for: the app's own sign-in over the garden where it can
// (sheet.js), else the Chrome window; a saved file opens the ask, with the
// command to copy
async function askSignin(name) {
  const box = tapesBox.querySelector(`.tape:not(.going)[data-role="${CSS.escape(name)}"]`);
  if (!LIVE?.mend) { box?.classList.toggle("open"); positionTapes(); return; }
  if (sheetFor(name)) { openSheet(name); return; }
  const go = box?.querySelector(".tape-go");
  if (go) go.disabled = true;
  try { await tapeWindow(name); } finally { if (go) go.disabled = false; }
}

// ---------- The button ---------------------------------------------------------------------
// Built again only when the taped journeys change, so a snapshot keeps the
// button and its focus (as the planks are, people.js)
const tapesBox = $("tapes");
// A demo login (src/demo/): a made-up account the garden's own browser is
// given, offered beside Sign in once it has opened a page a visitor can't
// (role.demo, from demoOf in src/pictures.mjs). Nothing is offered that
// wasn't seen to work: until then the button waits, and one that opened
// nothing says so. Spec: docs/specs/2026-12-17-demo-login-design.md
// Whose data its pages show: the app's own (its server drew some of them:
// appData), sample rows the garden made up (samples), or none
const demoData = (d) => (d?.appData ? "over the data your app is running on" : d?.samples ? "with sample data and none of yours" : "with none of your data");
const DEMO_WORDS = {
  use: "Use a demo login",
  make: "Make a demo login",
  trying: "Making a demo login…",
  // d: role.demo, a page's sketch, or a side of a comparison
  what: (d) => `A demo login is a made-up account. It shows your pages ${demoData(d)}, and changes nothing.`,
  copy: "Making one runs a private copy of your app for a minute or so. Your own app and its data stay as they are.",
  making: "A private copy of your app is running to make it. This can take a minute or two.",
  stuck: (user) => `A demo login couldn’t get into ${user}’s pages, so they need a real one.`,
  // role.demo.init: only the garden inside the app's dev server could try
  stuckInit: (user) => `A demo login couldn’t get into ${user}’s pages from beside your app. Run vibegarden init in your app’s folder to put the garden in your app, where it can try again.`,
  on: (user, d) => `You’re seeing ${user}’s pages with a demo login: a made-up account, ${demoData(d)}.`,
  // Its sign-in ran out (role.ranOut): the demo login stands in until a
  // fresh one is handed over
  ranOut: (user, d) => `${user}’s sign-in ran out, so you’re seeing their pages with a demo login meanwhile: a made-up account, ${demoData(d)}.`,
  stop: "Stop using it",
  failed: "Couldn’t turn the demo login on. Try again.",
  quiet: (user) => `Opening ${user}’s pages…`,
  more: (n) => `${n === 1 ? "1 page needs" : `${n} pages need`} your app’s server. A private copy can try, and your own app stays as it is.`,
  open: (n) => (n === 1 ? "Open that page too" : "Open those pages too"),
  opening: "A private copy of your app is running to open the rest. This can take a minute or two.",
  line: (d) => `Opened with a demo login: a made-up account, ${demoData(d)}.`,
};
const demoUse = (name, on, more = false) => mendCall("demo", { who: name, on, ...(more ? { more } : {}) });
// The journeys shown with one, each with a line over the lawn that says so
// and the way to a real sign-in. One that opened only some of the pages
// says how many, and the sign-in is the first thing to press. The same bar
// is where a journey whose pictures stopped says so (role.filling), with
// Try again, and Sign in beside it while it still needs one: a journey
// behind its tape says it there instead (renderTapes).
function renderDemoBar() {
  const r = graph.roles.find((x) => x.name === role), demo = peopleShown() && r?.signin === "demo";
  const stopped = fillingOf(r) === "stopped" && !taped(r.name), on = demo || stopped;
  const part = demo && r.demo && r.demo.opened < r.demo.of ? [r.demo.opened, r.demo.of] : null;
  const key = on ? JSON.stringify([r.name, journeyUser(r), !!LIVE?.mend, demo, !!r.ranOut, r.demo?.more ?? 0, !!r.demo?.opening, demoData(r.demo), part, tapeSecond(r.name), stopped, stopped ? r.filling.why ?? null : null, !!r.demo && !r.demo.opened]) : "";
  if (demoBar.dataset.key === key) return;
  const tall = demoBar.offsetHeight;
  fillDemoBar(r, { key, on, demo, stopped, part });
  // The room it leaves the tree is another: framed again, unless the person
  // moved it, once what is drawing now (a journey switched to) is done
  if (demoBar.offsetHeight !== tall) requestAnimationFrame(() => { if (mode !== "tree") return; measureFree(); if (!userMovedCamera) flyTo(treeView); });
}
function fillDemoBar(r, { key, on, demo, stopped, part }) {
  const focused = demoBar.contains(document.activeElement) ? [...demoBar.querySelectorAll("button")].indexOf(document.activeElement) : -1;
  demoBar.dataset.key = key;
  demoBar.hidden = !on;
  demoBar.replaceChildren();
  if (!on) return;
  demoBar.setAttribute("aria-label", demo ? "Demo login" : FILL_WORDS.stopped());
  if (demo) demoBar.append(el("p", null, (r.ranOut ? DEMO_WORDS.ranOut : DEMO_WORDS.on)(journeyUser(r), r.demo)));
  if (part) demoBar.append(el("p", "demo-part", FILL_WORDS.partial(...part)));
  if (stopped) demoBar.append(el("p", "fill-stopped", FILL_WORDS.stopped(r.filling.why)));
  if (!LIVE?.mend) return;
  const { more = 0, opening = false } = r.demo ?? {};
  const name = r.name, say = el("p", "tape-say"), buttons = el("div", "demo-do");
  say.setAttribute("aria-live", "polite");
  const button = (text, cls, onclick) => { const b = el("button", `copy mend-b ${cls}`, text); b.type = "button"; b.addEventListener("click", async () => { b.disabled = true; try { await onclick(); } finally { b.disabled = false; } }); return b; };
  // Still in need of a sign-in: shown with a demo login, or one that opened
  // nothing. A second account is asked as on its tape (signinChoices, with
  // Try again among them): this browser's own sign-in first, by name
  const asks = demo || (stopped && name !== "guest" && r.demo && !r.demo.opened), second = asks && tapeSecond(name);
  if (second) buttons.append(...signinChoices(name, say));
  else if (stopped) buttons.append(fillAgain(name, say));
  if (asks && !second) buttons.append(button("Sign in", part ? "primary" : "", async () => { if (sheetFor(name)) openSheet(name); else await tapeWindow(name, say); }));
  if (demo) buttons.append(button(DEMO_WORDS.stop, "quiet", () => demoUse(name, false)));
  demoBar.append(buttons);
  if (demo && more) {
    const rest = el("div", "demo-more");
    rest.append(el("p", null, opening ? DEMO_WORDS.opening : DEMO_WORDS.more(more)));
    if (!opening) rest.append(button(DEMO_WORDS.open(more), "", async () => { if (!(await demoUse(name, true, true)).ok) mendTell(say, DEMO_WORDS.failed); }));
    demoBar.append(rest);
  }
  demoBar.append(say);
  if (focused >= 0) demoBar.querySelectorAll("button")[focused]?.focus();
}
const demoBar = $("demoBar");
for (const type of ["pointerdown", "click", "dblclick"]) demoBar.addEventListener(type, (e) => e.stopPropagation());
function tapeWords(t, r) {
  return r.signin === "out" ? `${t.user}’s sign-in ran out.` : `${t.user}’s pages need a sign-in.`;
}
// The pages a sign-in is judged by, the window opening on the first: the
// journey's own that were stopped at sign-in (its sign-in ran out), then
// those a visitor is stopped at, the ones nearest Home first; Home when
// there are none. Never a pattern page, which has no address to open. A
// few, since any one of them may send a signed-in user on elsewhere
function tapeAims(name) {
  const stopped = (n) => n.status === "blocked" && (n.reason === "Sign-in gate" || SIGNIN_STOP.test(n.reason ?? ""));
  const pages = pagesOf(graph, name).filter((n) => !n.path.includes(":"));
  const kept = new Set(pagesOf(graph, "guest").filter((n) => stopped(n)).map((n) => n.path));
  const deep = (p) => p.path.split("/").filter(Boolean).length;
  const aims = [...pages.filter(stopped), ...pages.filter((p) => kept.has(p.path) && !stopped(p)).sort((p, q) => deep(p) - deep(q))].map((p) => p.path);
  return aims.length ? aims.slice(0, 4) : ["/"];
}
// The Chrome window, for a whole journey: opened on the first page its
// sign-in is judged by, and said under the journey's button
async function tapeWindow(name, say = tapesBox.querySelector(`.tape:not(.going)[data-role="${name}"] .tape-say`)) {
  if (say) mendTell(say, MEND_WORDS.waiting, true);
  const [path, ...paths] = tapeAims(name);
  const answer = await mendCall("signin", { who: name, path, paths });
  if (!answer.ok && say) mendTell(say, answer.message ?? MEND_WORDS.noWindow);
  return answer;
}
// Whether a journey's tape offers this browser's sign-in by name: the
// first signed-in user's once the person said not to use it, or said it is
// another user's (graph.browserIs; it is taken with no click otherwise), any
// other signed-in user's always, since the garden can't tell whose the
// browser's is: the person says so by pressing it there
const tapeUses = (name) => {
  if (!LIVE?.take) return false;
  if (borrowRole()?.name === name) return graph.borrowing === "off" || (!!graph.browserIs && graph.browserIs !== name);
  const r = graph.roles.find((x) => x.name === name);
  return !!r && r.kind !== "context" && r.name !== "guest";
};
// What a journey that needs a sign-in has to press, the same on its tape and
// in the frame of any of its pages opened pending (mendActions, mend.js):
// Sign in, this browser's own, Try again where its pictures stopped, a demo
// login where one is on offer. say: the line they report under
// path: the page they stand on, which the sign-in window then opens at
// A second account (tapeSecond) has this browser's sign-in first, the
// person saying whose it is, and the window beside it as Sign in as someone
// else. Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md, D1
const tapeSecond = (name) => tapeUses(name) && borrowRole()?.name !== name;
function signinChoices(name, say, path = null) {
  const r = graph.roles.find((x) => x.name === name) ?? { name }, user = journeyUser(r), out = [], second = tapeSecond(name);
  const go = el("button", `copy mend-b ${second ? "" : "primary "}tape-go`, second ? BORROW_WORDS.other : "Sign in");
  go.type = "button";
  go.addEventListener("click", async (e) => {
    e.stopPropagation();
    // In the garden itself where it can be (sheet.js), else the window
    if (sheetFor(name)) { openSheet(name); return; }
    go.disabled = true;
    try {
      if (!path) { await tapeWindow(name, say); return; }
      mendTell(say, MEND_WORDS.waiting, true);
      const answer = await mendCall("signin", { who: name, path });
      if (!answer.ok) mendTell(say, answer.message ?? MEND_WORDS.noWindow);
    } finally { go.disabled = false; }
  });
  out.push(go);
  // The person said not to use this browser's sign-in: theirs to turn
  // back on (borrow.js), here
  if (tapeUses(name)) {
    const use = el("button", `copy mend-b ${second ? "primary " : ""}tape-use`, BORROW_WORDS.use);
    use.type = "button";
    use.addEventListener("click", async (e) => {
      e.stopPropagation();
      use.disabled = true;
      mendTell(say, DEMO_WORDS.quiet(user), true);
      const ask = () => borrowOffer({ use: true, again: true, who: name });
      // A check the garden cut short is most often a dev server building the
      // page for the first time: once more, now that it has
      let answer = await ask();
      if (answer?.ok && answer.retry) answer = await ask();
      use.disabled = false;
      if (answer?.is) mendTell(say, MEND_WORDS.other(userNamed(answer.is), user));
      // A check that took too long wasn't judged: said, to be pressed again
      // nor was one a busy garden put off
      else if (!answer || answer.busy || answer.retry) mendTell(say, answer?.reason ?? LATE_WORDS);
      else if (!answer?.took) mendTell(say, BORROW_WORDS.refused(user));
    });
    if (second) out.unshift(use); else out.push(use);
  }
  // Its pictures stopped: started again from here, beside the sign-in
  if (fillingOf(r) === "stopped") out.push(fillAgain(name, say));
  // Not one the journey is shown with already
  if (r.demo && r.signin !== "demo" && r.demo.state !== "stuck" && !demoIdle(r)) {
    const ready = r.demo.state === "ready" || r.demo.state === "copy", demo = el("button", "copy mend-b tape-demo", r.demo.state === "copy" ? DEMO_WORDS.make : ready ? DEMO_WORDS.use : DEMO_WORDS.trying);
    demo.type = "button";
    demo.disabled = !ready;
    demo.addEventListener("click", async (e) => {
      e.stopPropagation();
      demo.disabled = true;
      const answer = await demoUse(name, true);
      if (!answer.ok) { demo.disabled = false; mendTell(say, DEMO_WORDS.failed); }
    });
    out.push(demo);
  }
  return out;
}
function renderTapes() {
  const trees = peopleShown() ? journeyOrder(graph.roles).filter((r) => taped(r.name)).map((r) => ({ role: r.name, user: journeyUser(r), label: r.label ?? roleLabel(r) })) : [];
  const keyOf = (t) => JSON.stringify([t.role, t.user, t.label, graph.roles.find((r) => r.name === t.role)?.signin, !!LIVE?.mend, tapeUses(t.role), graph.roles.find((r) => r.name === t.role)?.demo?.state ?? null, demoData(graph.roles.find((r) => r.name === t.role)?.demo), tapeQuiet(graph.roles.find((r) => r.name === t.role)), demoIdle(graph.roles.find((r) => r.name === t.role)), fillingOf(graph.roles.find((r) => r.name === t.role)), graph.roles.find((r) => r.name === t.role)?.filling?.why ?? null]);
  const key = JSON.stringify(trees.map(keyOf));
  // Behind the ask the open tree keeps its pages' names, to be read, panned
  // over and searched; a press on one opens it pending, its frame holding
  // what the ask has to press (mendActions, mend.js)
  app.toggleAttribute("data-taped", asked(role));
  if (tapesBox.dataset.key !== key) {
    tapesBox.dataset.key = key;
    // Each journey's button is built again only when its own words change,
    // without coming in again; one no longer needed fades out
    const had = new Map([...tapesBox.querySelectorAll(":scope > .tape:not(.going)")].map((b) => [b.dataset.role, b]));
    for (const t of trees) {
      const was = had.get(t.role);
      had.delete(t.role);
      if (was?.dataset.key === keyOf(t)) continue;
      const r = graph.roles.find((x) => x.name === t.role);
      const box = el("div", "tape");
      box.dataset.role = t.role;
      box.dataset.key = keyOf(t);
      if (was) box.classList.add("kept");
      // Still finding a way in: said, with nothing to press
      if (tapeQuiet(r)) {
        box.classList.add("quiet");
        const ask = el("div", "tape-ask"), line = el("p", "tape-why tape-wait", DEMO_WORDS.quiet(t.user));
        line.setAttribute("role", "status");
        ask.append(line);
        box.append(ask);
        if (was) was.replaceWith(box); else tapesBox.append(box);
        continue;
      }
      box.setAttribute("role", "group");
      box.setAttribute("aria-label", `${t.label}: needs a sign-in`);
      const ask = el("div", "tape-ask");
      const say = el("p", "tape-say");
      say.setAttribute("aria-live", "polite");
      const filling = fillingOf(r);
      if (LIVE?.mend) {
        ask.append(...signinChoices(t.role, say));
      } else if (LIVE?.preview) {
        // A builder's preview takes no sign-in: said, with no command a
        // vibecoder there has nowhere to run
        ask.append(el("p", "tape-why tape-preview", WALL_WORDS.preview));
      } else {
        // A saved file has no window to open
        const command = `vibegarden signin ${t.role}`, line = el("div", "mend-line");
        const code = el("code", "mend-command", command);
        code.title = command;
        line.append(code, copyButton(() => command, "mend-copy", "Copy"));
        ask.append(line);
      }
      ask.prepend(el("p", "tape-lead", tapeWords(t, r)));
      // The padlock its person stands under, small, over what it needs
      const mark = wallMark();
      mark.classList.add("small");
      ask.prepend(mark);
      // Where its pictures are, under what it needs: waiting behind another
      // journey's, or stopped and why
      if (filling === "queued" || filling === "stopped") ask.querySelector(".tape-lead").after(el("p", `tape-why tape-fill ${filling}`, filling === "queued" ? FILL_WORDS.queued : FILL_WORDS.stopped(r.filling.why)));
      if (LIVE?.mend && r.demo && !demoIdle(r)) ask.append(el("p", "tape-why", r.demo.state === "stuck" ? (r.demo.init ? DEMO_WORDS.stuckInit : DEMO_WORDS.stuck)(t.user) : r.demo.state === "making" ? DEMO_WORDS.making : r.demo.state === "copy" ? `${DEMO_WORDS.what()} ${DEMO_WORDS.copy}` : DEMO_WORDS.what(r.demo)));
      ask.append(say);
      // The ask's own: a press on it never pans the garden or flies into a tree
      for (const type of ["pointerdown", "click", "dblclick"]) ask.addEventListener(type, (e) => e.stopPropagation());
      box.append(ask);
      // In the old one's place: a box moved in the page would come in again
      const focused = was?.contains(document.activeElement);
      if (was) was.replaceWith(box); else tapesBox.append(box);
      if (focused) box.querySelector("button")?.focus();
    }
    for (const gone of had.values()) {
      gone.classList.add("going");
      gone.inert = true;
      setTimeout(() => gone.remove(), reduceMotion ? 0 : 260);
    }
    tapeHeard();
  }
  renderDemoBar();
  positionTapes();
}
// Position the sign-in prompt over the active journey's tree.
function positionTapes() {
  if (!peopleShown()) return;
  for (const box of tapesBox.children) {
    const on = box.dataset.role === role && !!model && !model.empty;
    box.hidden = !on;
    if (!on) continue;
    const mid = tapePlace(box);
    box.style.transform = `translate(${mid.x.toFixed(1)}px,${mid.y.toFixed(1)}px)`;
    box.classList.remove("small", "tiny");
  }
}
// Where the ask stands: in the room the tree leaves (free, panels.js), at
// the place where it covers the fewest of the pages' names and nodes, and
// none where it can: the top corners first, then the sides. It stays where it
// is while that place is clear, so a pan or a new page never makes it jump.
// The last change's message (latest.js) holds the top left while Changes is
// closed: the ask is never under it. A top place it reaches starts below
// it, and it counts as a name would for every other place
const TAPE_EDGE = 16;
function tapePlace(box) {
  const ask = box.querySelector(".tape-ask"), w = ask?.offsetWidth || 264, h = ask?.offsetHeight || 96;
  const x0 = free.x0 + TAPE_EDGE + w / 2, x1 = free.x1 - TAPE_EDGE - w / 2, y0 = free.y0 + TAPE_EDGE + h / 2, y1 = free.y1 - TAPE_EDGE - h / 2;
  const mx = (free.x0 + free.x1) / 2, my = (y0 + y1) / 2;
  const said = $("lastChange"), note = said && !said.hidden && said.offsetWidth ? { x0: said.offsetLeft, x1: said.offsetLeft + said.offsetWidth, y0: said.offsetTop, y1: said.offsetTop + said.offsetHeight } : null;
  // The top, at x: below the message where it would stand under it there
  // (on a phone the message is at the foot, and the top is clear of it)
  const top = (x) => (note && note.x1 > x - w / 2 - 6 && note.x0 < x + w / 2 + 6 && note.y1 > y0 - h / 2 - 6 && note.y0 < y0 + h / 2 + 6 ? Math.max(y0, Math.min(note.y1 + 10 + h / 2, y1)) : y0);
  // No room for a corner (a phone): over the top, in the middle
  if (x1 - x0 < 40) return { x: mx, y: Math.min(top(mx), Math.max(y0, y1)) };
  const spots = [[x1, top(x1)], [x0, top(x0)], [x1, my], [x0, my], [mx, top(mx)], [x1, y1], [x0, y1]];
  // Each shown name's box and each node, on screen (labelPass, points.js)
  const marks = note ? [note] : [];
  for (const n of model.branches) {
    if (!n.el || n.el.hidden) continue;
    const p = toScreen(n.segment.to.x, n.segment.to.y);
    marks.push({ x0: p.x - 8, x1: p.x + 8, y0: p.y - 8, y1: p.y + 8 });
    if (n.el.classList.contains("quiet")) continue;
    const tw = n.tagW || 14 + n.page.label.length * 7, left = n.el.classList.contains("left");
    marks.push(left ? { x0: p.x - LABEL_OFF - tw, x1: p.x - LABEL_OFF, y0: p.y - 11, y1: p.y + 11 } : { x0: p.x + LABEL_OFF, x1: p.x + LABEL_OFF + tw, y0: p.y - 11, y1: p.y + 11 });
  }
  const covers = ([x, y]) => marks.filter((m) => m.x1 > x - w / 2 - 6 && m.x0 < x + w / 2 + 6 && m.y1 > y - h / 2 - 6 && m.y0 < y + h / 2 + 6).length;
  const scores = spots.map(covers), kept = box._spot ?? -1;
  let at = kept >= 0 && scores[kept] === 0 ? kept : scores.indexOf(Math.min(...scores));
  // One as good as the one it is in is no reason to move
  if (kept >= 0 && scores[kept] <= scores[at]) at = kept;
  box._spot = at;
  return { x: spots[at][0], y: spots[at][1] };
}
// A snapshot's word on a sign-in under way (mendReceive, mend.js): said
// under the button of the journey it is for
function tapeHeard() {
  for (const box of tapesBox.children) {
    const say = box.querySelector(".tape-say");
    if (!say) continue;
    const mine = mendLive && mendLive.who === box.dataset.role;
    mendTell(say, mine ? mendSaid(mendLive) : "", mine && mendLive.state === "waiting");
  }
}
