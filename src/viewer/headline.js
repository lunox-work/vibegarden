// ---------- Headline -----------------------------------------------------------------------------
// The footer says what the garden is doing while it grows, then how many
// pages it drew
// What the footer counts, worked out again for each new graph: a page in
// two journeys is one page
let pageCount = 0;
function deriveHeadline() {
  pageCount = new Set(graph.nodes.filter((n) => n.type === "page").map((n) => n.path)).size;
}
deriveHeadline();

// /vibegarden/#open=<node id> opens that page. A live page may not have the
// node until a later snapshot brings it, so the id waits for applyGraph
// (live.js); an id the graph never has changes nothing
let hashTarget = null;
function openFromHash() {
  const m = /^#open=(.+)$/.exec(location.hash);
  if (!m) return;
  try { hashTarget = decodeURIComponent(m[1]); } catch { return; }
  retryHashOpen();
}
function retryHashOpen() {
  const n = hashTarget && graph.nodes.find((x) => x.id === hashTarget);
  if (!n) return;
  hashTarget = null;
  if (n.role && n.role !== role) setRole(n.role);
  choose(n.id);
}
addEventListener("hashchange", openFromHash);
// The open page stays in the address, so a reload opens it again. Replaced,
// not pushed: Back leaves the garden as it always did
function keepAddress(id) {
  const want = id ? `#open=${encodeURIComponent(id)}` : "";
  if (location.hash === want || (!want && !location.hash)) return;
  try { history.replaceState(history.state, "", location.pathname + location.search + want); } catch {}
}
function renderHeadline() {
  const line = $("headLine");
  line.textContent = "";
  const sep = () => el("span", "sep", " · ");
  // A live garden still growing says what it is doing first
  if (liveNotice) line.append(el("span", "n notice", liveNotice), sep());
  // and no count while it has none yet: "0 pages" under "Reading the code…"
  // would read as an empty app
  if (liveStage) line.append(el("span", "n growing", liveStage), sep());
  if (pageCount || !liveStage) line.append(el("span", "n", plural(pageCount, "page")));
  else line.lastChild?.remove();
  if (graph.source?.guessed) line.append(sep(), el("span", "n guessed", "Pages guessed from paths in the code"));
  renderGrowing();
  // A setting the picture browser left out, named in full on hover
  const unused = graph.settingProblems ?? [];
  if (unused.length) {
    const n = el("span", "n guessed", plural(unused.length, "setting") + " not used");
    n.title = unused.map((p) => `Setting not used: ${p}`).join("\n");
    line.append(sep(), n);
  }
}
renderHeadline();

// The chip at the foot of the tree while the garden grows: what it is
// doing, and how far the pictures have got. A page being pictured says so
// on its own branch instead (markTaking in points.js). On the tree it
// stands for the footer's stage (viewer.css hides that there); beside an
// open page the footer says it
function renderGrowing() {
  // Looked up here: renderHeadline runs before this part has finished
  const growingChip = $("growing"), on = !!liveStage && !takingShown.size;
  // It goes only after a moment without a stage, so the gap between
  // reading the code and the first picture doesn't blink it
  clearTimeout(renderGrowing.off);
  if (!on) { renderGrowing.off = setTimeout(() => growingChip.classList.remove("on"), takingShown.size ? 0 : 400); return; }
  growingChip.classList.add("on");
  growingChip.querySelector("span").textContent = liveStage;
  const p = liveTaking, bar = growingChip.querySelector(".bar");
  const known = !!(p && p.total);
  bar.classList.toggle("unknown", !known);
  bar.firstChild.style.width = known ? `${Math.max(4, Math.round((p.done / p.total) * 100))}%` : "";
}
// Under the ground, at the foot of the trunk, kept in the free area; the
// frame loop moves it with the camera
function placeGrowing() {
  const growingChip = $("growing");
  if (!growingChip.classList.contains("on")) return;
  const g = toScreen(0, 0), half = growingChip.offsetWidth / 2 + 8;
  const x = clamp(g.x, free.x0 + half, Math.max(free.x0 + half, free.x1 - half));
  const y = clamp(g.y + 18, free.y0 + 8, Math.max(free.y0 + 8, free.y1 - growingChip.offsetHeight - 8 - borrowedRoom()));
  growingChip.style.left = `${Math.round(x)}px`;
  growingChip.style.top = `${Math.round(y)}px`;
}
