// ---------- A journey that needs a sign-in ---------------------------------------------------------
// Spec: docs/specs/2026-12-13-sign-in-tape-design.md, changed by
// docs/specs/2026-12-14-one-tree-design.md
// A signed-in user's journey with no sign-in saved, or with one that no
// longer gets in (role.signin "none" or "out", from signinOf in
// src/pictures.mjs), is asked for once. Round the one tree its person
// stands greyed out with a padlock (people.js). In that journey the ask stands over the
// tree, with what it needs said under it. Behind it the canvas takes no
// pointer (input.js) and the pages keep their names: a press on one leads to
// the ask (points.js), and search still opens every page.
const needsSignin = (r) => r?.signin === "none" || r?.signin === "out";
function taped(name) { return needsSignin(graph.roles.find((r) => r.name === name)); }
// While the garden is still finding a way in by itself, the ask waits: this
// browser's own sign-in is taken with no click (borrow.js), and a demo login
// that opens a page is used with none (demoOf in src/pictures.mjs). A line
// says so and the tree stays open; the ask comes once neither got in, or
// once the garden is at rest with the demo login still untried (a sign-in
// taken back leaves nothing under way to try it)
const tapeQuiet = (r) => !!LIVE?.mend && r?.demo?.state === "trying" && !!(liveStage || liveTaking);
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
  await tapeWindow(name);
  if (go) go.disabled = false;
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
const DEMO_WORDS = {
  use: "Use a demo login",
  make: "Make a demo login",
  trying: "Making a demo login…",
  // data: the app's own server drew some of its pages (role.demo.appData)
  what: (data = false) => `A demo login is a made-up account. It shows your pages ${data ? "over the data your app is running on" : "with none of your data"}, and changes nothing.`,
  copy: "Making one runs a private copy of your app for a minute or so. Your own app and its data stay as they are.",
  making: "A private copy of your app is running to make it. This can take a minute or two.",
  stuck: (user) => `A demo login couldn’t get into ${user}’s pages, so they need a real one.`,
  on: (user, data = false) => `You’re seeing ${user}’s pages with a demo login: a made-up account, ${data ? "over the data your app is running on" : "with none of your data"}.`,
  stop: "Stop using it",
  failed: "Couldn’t turn the demo login on. Try again.",
  quiet: (user) => `Opening ${user}’s pages…`,
  more: (n) => `${n === 1 ? "1 page needs" : `${n} pages need`} your app’s server. A private copy can try, and your own app stays as it is.`,
  open: (n) => (n === 1 ? "Open that page too" : "Open those pages too"),
  opening: "A private copy of your app is running to open the rest. This can take a minute or two.",
  line: (data = false) => `Opened with a demo login: a made-up account, ${data ? "over the data your app is running on" : "with none of your data"}.`,
};
const demoUse = (name, on, more = false) => mendCall("demo", { who: name, on, ...(more ? { more } : {}) });
// The journeys shown with one, each with a line over the lawn that says so
// and the way to a real sign-in
function renderDemoBar() {
  const r = graph.roles.find((x) => x.name === role), on = !!garden && r?.signin === "demo";
  const key = on ? JSON.stringify([r.name, journeyUser(r), !!LIVE?.mend, r.demo?.more ?? 0, !!r.demo?.opening, !!r.demo?.appData]) : "";
  if (demoBar.dataset.key === key) return;
  demoBar.dataset.key = key;
  demoBar.hidden = !on;
  demoBar.replaceChildren();
  if (!on) return;
  demoBar.append(el("p", null, DEMO_WORDS.on(journeyUser(r), r.demo?.appData)));
  if (!LIVE?.mend) return;
  const { more = 0, opening = false } = r.demo ?? {};
  const name = r.name, say = el("p", "tape-say"), buttons = el("div", "demo-do");
  say.setAttribute("aria-live", "polite");
  const button = (text, cls, onclick) => { const b = el("button", `copy mend-b ${cls}`, text); b.type = "button"; b.addEventListener("click", async () => { b.disabled = true; await onclick(); b.disabled = false; }); return b; };
  buttons.append(
    button("Sign in", "", async () => { if (sheetFor(name)) openSheet(name); else await tapeWindow(name, say); }),
    button(DEMO_WORDS.stop, "quiet", () => demoUse(name, false)),
  );
  demoBar.append(buttons);
  if (more) {
    const rest = el("div", "demo-more");
    rest.append(el("p", null, opening ? DEMO_WORDS.opening : DEMO_WORDS.more(more)));
    if (!opening) rest.append(button(DEMO_WORDS.open(more), "", async () => { if (!(await demoUse(name, true, true)).ok) mendTell(say, DEMO_WORDS.failed); }));
    demoBar.append(rest);
  }
  demoBar.append(say);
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
  const stopped = (n) => n.status === "blocked" && (n.reason === "Sign-in gate" || /^Went to \/(?:.*\/)?(?:log-?in|sign-?in|auth)\b/i.test(n.reason ?? ""));
  const pages = graph.nodes.filter((n) => n.type === "page" && n.role === name && !n.path.includes(":"));
  const kept = new Set(graph.nodes.filter((n) => n.type === "page" && n.role === "guest" && stopped(n)).map((n) => n.path));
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
// first signed-in user's once the person said not to use it (it is taken
// with no click otherwise), any other signed-in user's always, since the
// garden can't tell whose the browser's is
const tapeUses = (name) => {
  if (!LIVE?.take) return false;
  if (borrowRole()?.name === name) return graph.borrowing === "off";
  const r = graph.roles.find((x) => x.name === name);
  return !!r && r.kind !== "context" && r.name !== "guest";
};
function renderTapes() {
  const trees = garden ? journeyOrder(graph.roles).filter((r) => taped(r.name)).map((r) => ({ role: r.name, user: journeyUser(r), label: r.label ?? roleLabel(r) })) : [];
  const keyOf = (t) => JSON.stringify([t.role, t.user, t.label, graph.roles.find((r) => r.name === t.role)?.signin, !!LIVE?.mend, tapeUses(t.role), graph.roles.find((r) => r.name === t.role)?.demo?.state ?? null, !!graph.roles.find((r) => r.name === t.role)?.demo?.appData, tapeQuiet(graph.roles.find((r) => r.name === t.role))]);
  const key = JSON.stringify(trees.map(keyOf));
  // Behind the ask the open tree keeps its pages' names, to be read, panned
  // over and searched; a press on one leads to the ask (tapeFocus)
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
      if (LIVE?.mend) {
        const go = el("button", "copy mend-b primary tape-go", "Sign in");
        go.type = "button";
        go.addEventListener("click", (e) => {
          e.stopPropagation();
          // In the garden itself where it can be (sheet.js), else the window
          askSignin(t.role);
        });
        ask.append(go);
        // The person said not to use this browser's sign-in: theirs to turn
        // back on (borrow.js), here
        if (tapeUses(t.role)) {
          const use = el("button", "copy mend-b tape-use", BORROW_WORDS.use);
          use.type = "button";
          use.addEventListener("click", async (e) => {
            e.stopPropagation();
            use.disabled = true;
            const answer = await borrowOffer({ use: true, again: true, who: t.role });
            use.disabled = false;
            if (answer?.is) mendTell(say, MEND_WORDS.other(userNamed(answer.is), t.user));
            else if (!answer?.took) mendTell(say, BORROW_WORDS.refused(t.user));
          });
          ask.append(use);
        }
        if (r.demo && r.demo.state !== "stuck") {
          const ready = r.demo.state === "ready" || r.demo.state === "copy", demo = el("button", "copy mend-b tape-demo", r.demo.state === "copy" ? DEMO_WORDS.make : ready ? DEMO_WORDS.use : DEMO_WORDS.trying);
          demo.type = "button";
          demo.disabled = !ready;
          demo.addEventListener("click", async (e) => {
            e.stopPropagation();
            demo.disabled = true;
            const answer = await demoUse(t.role, true);
            if (!answer.ok) { demo.disabled = false; mendTell(say, DEMO_WORDS.failed); }
          });
          ask.append(demo);
        }
      } else {
        // A saved file or a builder's preview has no window to open
        const command = `vibegarden signin ${t.role}`, line = el("div", "mend-line");
        const code = el("code", "mend-command", command);
        code.title = command;
        line.append(code, copyButton(() => command, "mend-copy", "Copy"));
        ask.append(line);
      }
      ask.prepend(el("p", "tape-lead", tapeWords(t, r)));
      if (LIVE?.mend && r.demo) ask.append(el("p", "tape-why", r.demo.state === "stuck" ? DEMO_WORDS.stuck(t.user) : r.demo.state === "making" ? DEMO_WORDS.making : r.demo.state === "copy" ? `${DEMO_WORDS.what()} ${DEMO_WORDS.copy}` : DEMO_WORDS.what(r.demo.appData)));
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
// A page's name pressed behind the ask (points.js): the ask is what opens
// this journey's pages, so its first button takes the focus
function tapeFocus(name) {
  tapesBox.querySelector(`.tape:not(.going)[data-role="${CSS.escape(name)}"] button`)?.focus();
}
// Position the sign-in prompt over the active journey's tree.
function positionTapes() {
  if (!garden) return;
  for (const box of tapesBox.children) {
    const on = box.dataset.role === role && !!model && !model.empty;
    box.hidden = !on;
    if (!on) continue;
    const span = model.bounds;
    const mid = toScreen((span.minX + span.maxX) / 2, span.maxY * 0.52);
    const w = clamp((span.maxX - span.minX) * cam.k * 0.92, 96, 720);
    box.style.setProperty("--w", `${w.toFixed(1)}px`);
    box.style.transform = `translate(${mid.x.toFixed(1)}px,${mid.y.toFixed(1)}px)`;
    box.classList.toggle("small", w < 300);
    box.classList.remove("tiny");
  }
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
