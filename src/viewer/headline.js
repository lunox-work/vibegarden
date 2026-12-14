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
  // A setting the picture browser left out, named in full on hover
  const unused = graph.settingProblems ?? [];
  if (unused.length) {
    const n = el("span", "n guessed", plural(unused.length, "setting") + " not used");
    n.title = unused.map((p) => `Setting not used: ${p}`).join("\n");
    line.append(sep(), n);
  }
}
renderHeadline();

