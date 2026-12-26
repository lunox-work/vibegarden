// ---------- The open page ------------------------------------------------------------------------
// Choosing a page opens its picture: the one the garden took at the chosen
// screen size, or a plain note saying there is none (never a made-up page).
// The open page is held as `replay`, a walk of one step, in the shape the
// stashed test replay used (stash/src/viewer/replay.js), so notes and the
// rest read it the same way when that comes back
const shotOf = (n) => n.evidence?.find((e) => e.screenshot)?.screenshot ?? null;
// Desktop is pictured; tablet and phone are the live frame's (frame.js),
// or an older picture taken at that size
const SIZES = { desktop: "Desktop", tablet: "Tablet", phone: "Phone" };
const NO_SIZE = "Start your app to see it at tablet and phone sizes.";
let screenSize = "desktop";
// An open page while the app isn't answering (appDown, core.js)
const SAVED_WORDS = { name: "Saved picture", none: "No picture", now: APP_DOWN_WORDS, note: "This is the picture the garden saved." };
const sizedOf = (n) => n.evidence?.find((e) => e.profiles) ?? null;
const hasSizes = (n) => n?.type === "page" && Object.keys(sizedOf(n)?.profiles ?? {}).some((size) => size !== "desktop");
// The picture at the chosen size, or why there is none
function sizedShot(n) {
  if (screenSize === "desktop") return { shot: shotOf(n) };
  const ev = sizedOf(n), shot = ev?.profiles?.[screenSize];
  if (shot) return { shot };
  const why = ev?.outcomes?.[screenSize]?.reason;
  return { shot: null, note: why ? `No ${SIZES[screenSize].toLowerCase()} picture: ${why}.` : NO_SIZE };
}
// The app's address without its scheme, for the address bar: where the host
// says it is now (liveApp, core.js), else where the graph was read from
const baseOf = (g) => String(liveApp ?? g.baseUrl ?? "").replace(/\/$/, "").replace(/^https?:\/\//, "");
let base = baseOf(graph);
// Where the app serves a page: under the base its config or router names
// (graph.base: "/app/", "/docs", or "/app/#" for a hash router), as
// pageHref in src/app-base.mjs does. The page keeps the app's own path
function underBase(path) {
  const b = typeof graph?.base === "string" ? graph.base : "";
  if (!b || typeof path !== "string") return path;
  if (b.endsWith("#")) return b + (path.startsWith("/") ? path : `/${path}`);
  return path === "/" ? b : b.replace(/\/+$/, "") + path;
}
const urlOf = (path) => base + (path === "/" && base && !graph?.base ? "" : underBase(path));
// The address shows the page's path, as the app's own links name it; the
// whole address is its tooltip
function showAddress(path) {
  const url = $("url");
  url.textContent = path;
  url.title = path && (urlOf(path) || path);
  // A change's pages together have no one address
  app.toggleAttribute("data-no-address", !path);
}
function buildReplay(id, removed = null) {
  const page = removed ?? pageOfNode(model.byId.get(id));
  liveFrameReset();
  return { target: page, steps: [{ node: page, page }], i: 0 };
}
// A sketch: the page as the garden's own browser opened it with a demo
// login (src/demo/) nobody chose yet: the page stays pending, and its frame
// says so over it. One in a journey shown with its demo login is the page's
// picture, under the same line
const demoShot = (n) => (n?.type === "page" && n.evidence?.find((e) => e.demo)) || null;
const sketchOf = (n) => (n?.type === "page" && n.status !== "observed" && n.sketch?.screenshot ? n.sketch : null);
const noteOf = (n) => n.status === "blocked" ? "Pending: the browser couldn’t get in." : n.status === "source-only" ? "Pending: found in the code, never opened." : "The browser opened this page but saved no picture.";
// The page's frame: the live app over its picture (frame.js), or its
// picture with its parts over it (notes.js), or the note
const frameFor = (step) => withLiveFrame(pictureFrame(step), step.node);
function pictureFrame(step) {
  const { node } = step;
  const f = el("div", `frame page ${node.status}`);
  f.dataset.node = node.id;
  const sized = sizedShot(node);
  if (screenSize !== "desktop") f.classList.add(`size-${screenSize}`);
  const noShot = (missing = false) => {
    const empty = el("div", "noshot");
    // Still shut after every way in: the padlock over it, as round the tree
    const wall = !sized.note && walledOff(node);
    if (wall) { empty.classList.add("wall"); empty.append(wallMark()); }
    const where = el("code", null, node.path);
    where.prepend(pageMark());
    empty.append(where, el("h3", null, node.label));
    const note = sized.note ?? (missing && hasSizes(node) && screenSize !== "desktop" ? `The ${SIZES[screenSize].toLowerCase()} picture is missing.` : null) ?? noteOf(node);
    empty.append(el("p", null, note));
    if (!sized.note) empty.append(...[noteLine(node), nextLine(node), wall ? wallTried(node) : null].filter(Boolean));
    // The sign-in or Try again it names, as buttons in a live garden (mend.js)
    const mend = sized.note ? null : mendActions(node);
    if (mend) empty.append(mend);
    return [empty];
  };
  // The app isn't answering: what is here is the picture the garden saved,
  // said over it, and never the page as it is now
  const down = appDown ? el("p", "frame-note app-down-note", sized.shot ? `${APP_DOWN_WORDS} ${SAVED_WORDS.note}` : APP_DOWN_WORDS) : null;
  if (down) { f.classList.add("app-down"); down.setAttribute("role", "status"); f.append(down); }
  if (sized.shot) {
    if (demoShot(node)) { f.classList.add("demo"); const note = el("div", "sketch-note"); note.append(el("p", null, DEMO_WORDS.line(demoShot(node)))); f.append(note); }
    // A picture that has gone missing falls back to the note
    const img = el("img");
    img.alt = `Picture of ${node.label}`;
    // (and with it what was said of a picture)
    img.onerror = () => { img.replaceWith(...noShot(true)); if (down) down.textContent = APP_DOWN_WORDS; };
    img.src = sized.shot;
    f.append(img);
    attachParts(f, img, node);
  } else if (screenSize === "desktop" && sketchOf(node)) f.append(...sketchFrame(f, node, noShot));
  else f.append(...noShot());
  return f;
}
// A pending page's sketch, under its line and the sign-in that would show
// it for real; no parts, so Edit page has nothing to point at
function sketchFrame(f, node, noShot) {
  f.classList.add("sketched");
  const note = el("div", "sketch-note");
  note.append(el("p", null, DEMO_WORDS.line(node.sketch)));
  const mend = mendActions(node);
  // What the buttons do, where there are none (a saved file)
  note.append(...[noteLine(node), mend ?? nextLine(node)].filter(Boolean));
  const img = el("img");
  const r = graph.roles.find((x) => x.name === node.role) ?? { name: node.role };
  img.alt = `${journeyUser(r)}’s ${node.label}, opened with a demo login`;
  img.onerror = () => { note.remove(); img.replaceWith(...noShot(true)); };
  img.src = node.sketch.screenshot;
  return [note, img];
}
function renderReplay() {
  if (!replay) return;
  $("replayTitle").textContent = replay.target.label;
  renderSnapshot();
}
function renderSnapshot() {
  const pending = pendingText(replay.steps[replay.i].node);
  $("replayPending").textContent = pending ?? "";
  $("replayPending").hidden = !pending;
  if (replay.change) { renderChangedPage(); return; }
  changedLeave();
  const step = replay.steps[replay.i];
  // A page with no other size to show opens at desktop
  if (screenSize !== "desktop" && !hasSizes(step.node) && !liveCan(step.node)) screenSize = "desktop";
  const f = frameFor(step), was = $("view").firstElementChild;
  // A live frame kept at another size stays where it is: moving it reloads it
  if (f !== was) showFrame(f, was);
  markReplayStep();
}
// What is on screen stays there, over the next page, until that one has
// something to show (its `comes`: the live app drawn, a picture decoded, a
// before and after in), then fades off it: never an empty pane between two
// pages, nor a picture on its way to the live app. The same page drawn again
// takes its own place at once, but for a new picture of it, which is waited for
const LEAVE_MS = reduceMotion ? 0 : 200;
const within = (promise, ms) => Promise.race([promise, new Promise((done) => setTimeout(done, ms))]).catch(() => {});
function showFrame(f, was) {
  const view = $("view"), turn = (showFrame.turn = {});
  const img = f.querySelector(":scope > img"), old = was?.querySelector?.(":scope > img");
  const same = !!was?.dataset.node && was.dataset.node === f.dataset.node;
  const retaken = same && was.className === f.className && !!img && !!old && !img.complete && old.getAttribute("src") !== img.getAttribute("src");
  if (!f.comes && img && !img.complete && (retaken || !same)) f.comes = within(img.decode(), 1500);
  // Still over one that never got to show
  const held = view.querySelector(":scope > .leaving:not(.gone)"), over = held ?? (same && !retaken ? null : was);
  for (const one of [...view.children]) if (one !== over) one.remove();
  view.prepend(f);
  if (!over) return;
  over.classList.add("leaving");
  over.inert = true;
  over.setAttribute("aria-hidden", "true");
  f.classList.add("under");
  Promise.resolve(f.comes).then(() => {
    if (showFrame.turn !== turn) return;
    over.classList.add("gone");
    setTimeout(() => { over.remove(); f.classList.remove("under"); }, LEAVE_MS);
  });
}
// Desktop, Tablet and Phone over a page pictured at those sizes, or live
function markSizes(s) {
  const show = !replay.change && (hasSizes(s.node) || liveCan(s.node));
  $("sizes").hidden = !show;
  if (!show) return;
  const names = Object.keys(SIZES), next = SIZES[names[(names.indexOf(screenSize) + 1) % names.length]];
  for (const b of $("sizes").querySelectorAll("button")) {
    const on = b.dataset.size === screenSize;
    b.setAttribute("aria-pressed", String(on));
    // Past a phone the one chosen is the only button, and a click moves on
    b.title = on && !narrow() ? `${SIZES[b.dataset.size]}: click for ${next.toLowerCase()}` : SIZES[b.dataset.size];
  }
}
// Past a phone one button stands for the three: a click on the size shown
// moves to the next (viewer.css hides the other two)
for (const b of $("sizes").querySelectorAll("button")) b.onclick = () => {
  if (!replay) return;
  const names = Object.keys(SIZES), same = screenSize === b.dataset.size;
  if (same && narrow()) return;
  screenSize = same ? names[(names.indexOf(screenSize) + 1) % names.length] : b.dataset.size;
  // The live app's frame grows or narrows to the size; a picture of the page
  // cross-fades to the one at that size
  const wrap = liveFrame.wrap;
  wrap?.classList.add("resizing");
  clearTimeout(wrap?.resizing);
  if (wrap) wrap.resizing = setTimeout(() => wrap.classList.remove("resizing"), 600);
  markSizes(replay.steps[replay.i]);
  if (wrap?.isConnected) renderSnapshot(); else morph(renderSnapshot);
  if (same) $("sizes").querySelector(`[data-size="${screenSize}"]`)?.focus();
};
// Ask an agent for the open page, where agents are on (agent-actions.js)
const pageAsk = $("pageAsk");
// With a change shown before and after, the way back to the page as it is
function markAsk(s) {
  pageAsk.hidden = !LIVE?.agents || !!replay.change || s.node.type !== "page";
  $("backLive").hidden = !replay.change || !!replay.change.whole || !LIVE?.visual || narrow();
}
$("backLive").onclick = () => pickChange(null);
pageAsk.onclick = () => openAgent(replay.steps[replay.i].node, pageAsk);
function markReplayStep() {
  const s = replay.steps[replay.i];
  markSizes(s);
  markPoint(s);
  markAsk(s);
  showAddress(steppedOn(replay.change?.path ?? s.page.path));
  markLive();
}
