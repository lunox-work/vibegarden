// ---------- Tape: a journey that needs a sign-in ---------------------------------------------------
// Spec: docs/specs/2026-12-13-sign-in-tape-design.md
// A signed-in user's journey with no sign-in saved, or with one that no
// longer gets in (role.signin "none" or "out", from signinOf in
// src/pictures.mjs), is asked for once, round its whole tree: tape in ochre
// and ink strung on four stakes round its foot, on the ground, and one
// Sign in over the tree. It means that and nothing else, and is never drawn
// for anything else.
//
// The cordon is drawn on the canvas with the tree (drawTapeBehind before
// its wood, drawTapeFront after its leaves), so it fades with a neighbour
// and stands in the garden's view as it does inside the tree. The button
// is an element over the tree: in the garden's view on every
// taped tree, inside a tree on the open one alone. Behind the tape the
// canvas takes no pointer and the labels no focus (input.js); the Sitemap
// panel still opens every page.
const needsSignin = (r) => r?.signin === "none" || r?.signin === "out";
function taped(name) { return needsSignin(graph.roles.find((r) => r.name === name)); }
// The cordon, in the tree's own units from its foot: a square on the
// ground set as the garden's cells are, a corner towards the viewer
const TAPE = { reach: 0.19, stake: 0.062, band: 0.36, sag: 0.055 };
function tapeSize() {
  const L = garden?.cell ?? Math.max(model.bounds.maxX - model.bounds.minX, 400);
  const s = L * TAPE.reach, h = L * TAPE.stake;
  return { s, h, back: { x: 0, y: s }, right: { x: 2 * s, y: 0 }, front: { x: 0, y: -s }, left: { x: -2 * s, y: 0 } };
}
const tapeShown = () => !!model && !model.empty && taped(model.role);
// A taped tree's bounds reach its cordon, so the fitted view keeps the
// tape's near corner on screen (fitView, camera.js)
function tapeBounds(b) {
  if (!tapeShown()) return b;
  const g = tapeSize();
  return { minX: Math.min(b.minX, g.left.x - g.h), maxX: Math.max(b.maxX, g.right.x + g.h), minY: Math.min(b.minY, g.front.y - g.h * 0.6), maxY: b.maxY };
}
// How strongly each journey's tape shows: it fades in when a journey comes
// to need a sign-in and out when one gets in, rather than coming and going
// at a stroke. A tree seen for the first time has it as it is
const tapeFade = new Map();
function tapeAlpha() {
  if (!model || model.empty) return 0;
  const on = taped(model.role) ? 1 : 0, now = performance.now();
  let f = tapeFade.get(model.role);
  if (!f) tapeFade.set(model.role, (f = { a: on, t: now }));
  const dt = Math.min(now - f.t, 100);
  f.t = now;
  f.a = reduceMotion ? on : on > f.a ? Math.min(on, f.a + dt / 340) : Math.max(on, f.a - dt / 260);
  if (f.a !== on) treeNeedsPaint = true;
  return f.a;
}
// Runs draw at the tape's strength, if it shows at all
function withTapeAlpha(draw) {
  const a = tapeAlpha();
  if (a <= 0) return;
  if (a >= 1) { draw(); return; }
  ctx.save();
  ctx.globalAlpha *= a;
  try { draw(); } finally { ctx.restore(); }
}
function drawTapeBehind(px) {
  withTapeAlpha(() => {
    const g = tapeSize();
    tapeStake(g.back, g, px);
    tapeRun(g.left, g.back, g, px, true);
    tapeRun(g.back, g.right, g, px, true);
  });
}
function drawTapeFront(px) {
  withTapeAlpha(() => {
    const g = tapeSize();
    tapeStake(g.left, g, px);
    tapeStake(g.right, g, px);
    tapeRun(g.left, g.front, g, px, false);
    tapeRun(g.front, g.right, g, px, false);
    tapeStake(g.front, g, px);
  });
}
// A slim post, its lit side to the right, with a little shade at its foot
function tapeStake(p, g, px) {
  const w = Math.max(g.h * 0.085, 1.4 * px);
  ctx.beginPath();
  ctx.ellipse(p.x - w * 0.5, p.y, w * 2.2, w * 1.1, 0, 0, TAU);
  ctx.fillStyle = col("lawnDark", 0.55); ctx.fill();
  ctx.fillStyle = col("fence"); ctx.fillRect(p.x - w, p.y, w, g.h);
  ctx.fillStyle = col("fenceLit"); ctx.fillRect(p.x, p.y, w, g.h);
  ctx.fillStyle = col("fenceTop"); ctx.fillRect(p.x - w, p.y + g.h, w * 2, Math.max(w * 0.6, px));
}
// One run of tape between two stakes: a band that sags a little, its edges
// in ink, ink stripes leaning across it. The runs behind the tree are in
// its shade
function tapeRun(a, b, g, px, shade) {
  const top = g.h * 0.94, wide = Math.max(g.h * TAPE.band, 3 * px);
  const len = Math.hypot(b.x - a.x, b.y - a.y), sag = len * TAPE.sag;
  const n = 14;
  const at = (t, drop = 0) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) + top - sag * 4 * t * (1 - t) - drop });
  const band = new Path2D();
  for (let i = 0; i <= n; i++) { const p = at(i / n); if (i) band.lineTo(p.x, p.y); else band.moveTo(p.x, p.y); }
  for (let i = n; i >= 0; i--) { const p = at(i / n, wide); band.lineTo(p.x, p.y); }
  band.closePath();
  ctx.fillStyle = col(shade ? "tapeShade" : "tape"); ctx.fill(band);
  // Stripes: each as wide as the band, a band's width apart, leaning
  const step = (wide * 2.2) / len, lean = (wide * 0.9) / len;
  ctx.save();
  ctx.clip(band);
  ctx.beginPath();
  for (let t = -lean; t < 1 + lean; t += step) {
    const p0 = at(t + lean), p1 = at(t + lean + step * 0.45), p2 = at(t + step * 0.45, wide), p3 = at(t, wide);
    ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y); ctx.closePath();
  }
  ctx.fillStyle = col("tapeInk", shade ? 0.78 : 0.92); ctx.fill();
  ctx.restore();
  ctx.lineWidth = Math.max(wide * 0.07, 0.6 * px);
  ctx.strokeStyle = col("tapeInk", 0.7); ctx.stroke(band);
}

// ---------- The button ---------------------------------------------------------------------
// Built again only when the taped journeys change, so a snapshot keeps the
// button and its focus (as the signs are, fence.js)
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
  const trees = garden ? garden.trees.filter((t) => taped(t.role)) : [];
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
        go.addEventListener("click", async (e) => {
          e.stopPropagation();
          // In the garden itself where it can be (sheet.js), else the window
          if (sheetFor(t.role)) { openSheet(t.role); return; }
          go.disabled = true;
          await tapeWindow(t.role);
          go.disabled = false;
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
// Over each taped tree, sized by how wide it is on screen. In the garden's
// view every taped tree has its button; inside a tree, the open one alone
function positionTapes() {
  if (!garden) return;
  const a = anchorAt();
  for (const box of tapesBox.children) {
    const t = gardenTree(box.dataset.role);
    const on = !!t && (gardenView || t.role === role);
    box.hidden = !on;
    if (!on) continue;
    const span = t.role === role ? model.bounds ?? t.span : t.span;
    const mid = toScreen(t.ox - a.x + (span.minX + span.maxX) / 2, t.oy - a.y + span.maxY * 0.52);
    const w = clamp((span.maxX - span.minX) * cam.k * 0.92, 96, 720);
    box.style.setProperty("--w", `${w.toFixed(1)}px`);
    box.style.transform = `translate(${mid.x.toFixed(1)}px,${mid.y.toFixed(1)}px)`;
    box.classList.toggle("small", w < 300);
    // On a phone's garden a button would cover its own tree's sign or the
    // one behind it: the tape on the ground says it there, and the button
    // is in the tree
    box.classList.toggle("tiny", gardenView && w < 150);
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
