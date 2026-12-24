// ---------- Welcome -----------------------------------------------------------------------------
// The first time a browser opens an app's garden, the garden says what it is
// without being asked. Light climbs the tree, the "Your whole app" card
// (turf.js) opens out of the app's tag on the trunk to the middle of the
// view, its words coming in one after another. Once there has been time to
// read it, it drifts down like a leaf to its own place beside the trunk,
// rests, and goes back into the tag, which glints: where to find it again.
// It takes no pointer and holds nothing up: a click, a key or a scroll does
// what it always does and sends the card home at once. Its time is counted
// in frames drawn, so none of it passes in a tab nobody is looking at.
// Spec: docs/specs/2026-12-24-welcome-design.md
const WELCOME_KEY = `vibegarden:${graph.name}:welcomed`;
// When each part starts, in ms from the light setting off
const WELCOME = { open: 650, opened: 1650, fall: 9000, land: 10500, home: 13500, end: 14200 };
// Nothing moves with reduced motion: the card stands in its place this long
const WELCOME_STILL_MS = 12000, WELCOME_WAIT_MS = 400;
const welcome = {
  on: false, c: 0, t: 0, pose: null, from: null,
  // A browser driven by a program (a test, a picture of the garden) has nobody to tell
  done: navigator.webdriver === true || (() => { try { return localStorage.getItem(WELCOME_KEY) === "1"; } catch { return false; } })(),
};
const welcomeCard = () => welcome.on && (reduceMotion || welcome.c >= WELCOME.open);
const welcomeHolds = () => mode === "tree" && !!model && !model.empty && !bedOpen && !bedFx && !timeView && !taped(role) && !appTagInfo.matches(":popover-open");

// Once a frame, before the card is drawn
function welcomeTick(now) {
  if (welcome.done) return;
  const dt = clamp(now - welcome.t, 0, 64);
  welcome.t = now;
  if (!welcome.on) {
    // Once the tree is grown and still, with nothing in hand
    const due = inHand() && welcomeHolds() && !camAnim && !hotSec && !focusSec && !bedHot && !drag && $("roomTip").hidden;
    welcome.c = due ? welcome.c + dt : 0;
    if (welcome.c < WELCOME_WAIT_MS) return;
    welcome.on = true; welcome.c = 0;
    setGardenHot(frontPerson());
    stage.classList.toggle("welcoming", !reduceMotion);
    return;
  }
  if (!welcomeHolds()) { welcomeEnd(); return; }
  // Ends a frame after its time is up, so it is always drawn home
  const over = welcome.c >= WELCOME.end;
  welcome.c += dt;
  if (reduceMotion) { if (welcome.c >= WELCOME_STILL_MS) welcomeEnd(); return; }
  if (welcome.c >= WELCOME.fall) stage.classList.remove("welcoming");
  // A phone has no room for it beside the trunk: straight home
  if (narrow() && welcome.c >= WELCOME.fall) welcome.c = Math.max(welcome.c, WELCOME.home);
  if (welcome.c >= WELCOME.land && welcome.c < WELCOME.home) {
    // On the trunk by then, the person has the card in hand: it stays theirs
    if (trunkHot) { welcomeEnd(); return; }
    if (hotSec || focusSec || bedHot) welcome.c = WELCOME.home;
  }
  if (over) { welcomeEnd(); appTag.classList.add("found"); }
}
function welcomeEnd() {
  // Put away before its card was out, it wasn't seen: the next visit has it
  if (welcomeCard()) try { localStorage.setItem(WELCOME_KEY, "1"); } catch {}
  welcome.on = false; welcome.done = true;
  stage.classList.remove("welcoming");
  if (!trunkHot && gardenHot === frontPerson()) setGardenHot(null);
}
appTag.addEventListener("animationend", (e) => { if (e.animationName === "app-tag-found") appTag.classList.remove("found"); });
for (const type of ["pointerdown", "keydown", "wheel"]) addEventListener(type, (e) => {
  if (!welcome.on || /^(Shift|Control|Alt|Meta)$/.test(e.key)) return;
  if (reduceMotion || !welcomeCard()) welcomeEnd();
  else welcome.c = Math.max(welcome.c, WELCOME.home);
}, { capture: true, passive: true });

// Its words, each in a box of its own so they can come in one by one
function welcomeWords(note) {
  let i = 0;
  const walk = document.createTreeWalker(note, NodeFilter.SHOW_TEXT), texts = [];
  while (walk.nextNode()) texts.push(walk.currentNode);
  for (const text of texts) text.replaceWith(...text.data.split(/(\s+)/).filter(Boolean).map((word) => {
    if (!word.trim()) return word;
    const box = el("span", "welcome-word", word);
    box.style.setProperty("--i", i++);
    return box;
  }));
}
// Where the card (w by h) is now, its own place being (x, y): its middle,
// its size and how far it leans
function welcomePose(x, y, w, h) {
  const { c } = welcome, home = { x: x + w / 2, y: y + h / 2, s: 1, lean: 0 };
  const stem = model.root.segment, p = bez(stem, TAG_AT), at = toScreen(p.x, p.y), tag = { ...at, s: 0.02, lean: 0 };
  const fw = free.x1 - free.x0, fh = free.y1 - free.y0;
  const big = { x: (free.x0 + free.x1) / 2, y: free.y0 + fh * 0.42, s: Math.min(1.6, (fw - 28) / w, (fh - 28) / h), lean: 0 };
  const between = (a, b, e, s = e) => ({ x: lerp(a.x, b.x, e), y: lerp(a.y, b.y, e), s: lerp(a.s, b.s, s), lean: lerp(a.lean, b.lean, e) });
  const part = (from, to) => clamp((c - from) / (to - from), 0, 1);
  if (c >= WELCOME.home) {
    // Home from wherever it was, drawn in faster as it nears
    welcome.from ??= welcome.pose ?? home;
    const t = part(WELCOME.home, WELCOME.end);
    return between(welcome.from, tag, t ** 3, t * t);
  }
  if (c >= WELCOME.fall) {
    // A leaf's way down: from side to side, less and less
    const t = part(WELCOME.fall, WELCOME.land), pose = between(big, home, easeInOutCubic(t)), swing = Math.sin(t * TAU * 1.5) * Math.sin(t * Math.PI);
    return { ...pose, x: pose.x + swing * 26, lean: swing * -4 };
  }
  const t = part(WELCOME.open, WELCOME.opened);
  return between(tag, big, easeOutCubic(t), easeOutBack(t));
}
function welcomePlace(note, x, y, w, h) {
  const p = welcome.pose = welcomePose(x, y, w, h);
  note.style.transform = `translate(${(p.x - w / 2).toFixed(2)}px,${(p.y - h / 2).toFixed(2)}px) rotate(${p.lean.toFixed(3)}deg) scale(${p.s.toFixed(4)})`;
}
