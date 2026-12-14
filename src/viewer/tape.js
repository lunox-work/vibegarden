// ---------- A journey that needs a sign-in ---------------------------------------------------------
// Spec: docs/specs/2026-12-13-sign-in-tape-design.md, changed by
// docs/specs/2026-12-14-one-tree-design.md
// A signed-in user's journey with no sign-in saved, or with one that no
// longer gets in (role.signin "none" or "out", from signinOf in
// src/pictures.mjs), is asked for once. Round the one tree its person
// stands greyed out with a padlock (people.js), and a small Sign in stands
// over the padlock; inside that journey's view the ask stands over the
// tree, with what it needs said under it. Behind it the canvas takes no
// pointer and the labels no focus (input.js); the Sitemap panel still
// opens every page.
const needsSignin = (r) => r?.signin === "none" || r?.signin === "out";
function taped(name) { return needsSignin(graph.roles.find((r) => r.name === name)); }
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
async function tapeWindow(name) {
  const say = tapesBox.querySelector(`.tape:not(.going)[data-role="${name}"] .tape-say`);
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
  const keyOf = (t) => JSON.stringify([t.role, t.user, t.label, graph.roles.find((r) => r.name === t.role)?.signin, !!LIVE?.mend, tapeUses(t.role)]);
  const key = JSON.stringify(trees.map(keyOf));
  // Behind the tape the open tree's labels take no pointer and no focus
  pointsLayer.inert = taped(role);
  app.toggleAttribute("data-taped", taped(role));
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
            if (!answer?.took) mendTell(say, BORROW_WORDS.refused(t.user));
          });
          ask.append(use);
        }
      } else {
        // A saved file or a builder's preview has no window to open
        const command = `vibegarden signin ${t.role}`, line = el("div", "mend-line");
        const code = el("code", "mend-command", command);
        code.title = command;
        line.append(code, copyButton(() => command, "mend-copy", "Copy"));
        ask.append(line);
      }
      ask.append(el("p", "tape-why", tapeWords(t, r)), say);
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
  positionTapes();
}
// Round the tree, over the padlock of each person who needs a sign-in, for
// the journey they stand for; inside a journey's view that needs one, over
// its tree, sized by how wide the tree is on screen
function positionTapes() {
  if (!garden) return;
  for (const box of tapesBox.children) {
    const name = box.dataset.role, p = gardenPerson(name);
    const on = gardenView ? !!p && p.locked && p.role === name : name === role && !!model && !model.empty;
    box.hidden = !on;
    if (!on) continue;
    let mid, w;
    if (gardenView) {
      const at = ringAt(p.a, p.r ?? garden.R), q = toScreen(at.x, at.y + garden.h * (1.12 + p.hov * 0.075) + garden.h * 0.2);
      mid = { x: q.x, y: q.y - 16 };
      w = 140;
    } else {
      const span = model.bounds;
      mid = toScreen((span.minX + span.maxX) / 2, span.maxY * 0.52);
      w = clamp((span.maxX - span.minX) * cam.k * 0.92, 96, 720);
    }
    box.style.setProperty("--w", `${w.toFixed(1)}px`);
    box.style.transform = `translate(${mid.x.toFixed(1)}px,${mid.y.toFixed(1)}px)`;
    box.classList.toggle("small", gardenView || w < 300);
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
