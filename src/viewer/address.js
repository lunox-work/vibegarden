// ---------- The address -----------------------------------------------------------------------
// Where the viewer is, in its address, so Back and Forward move through it
// and a copied address opens the same place:
//   (no hash)            the initially selected journey
//   #tree=<journey>      that journey's tree
//   #open=<node id>      that page, open, in its own journey: the page's
//                        id with the journey in it (viewId, pages.mjs)
//   #open=<node id>&change=<change id>   that page before and after a change
//   #open=/pricing       that page, by its address, in the open journey
//   #change=<8 characters>   a change, by the start of its prompt's id or its
//                        commit's, as the line at the end of a Claude Code
//                        turn names it (src/turn-end.mjs): its pages, before
//                        and after (whole-change.js), else its card in Changes
// A move the person makes (a page opened, back to the tree,
// another journey) pushes a step onto the browser's history; one
// the viewer makes by itself (a live snapshot took the open page away)
// replaces the step it is on. Any other hash (#signin=, sheet.js) is not
// this part's

// What the address asks for and the graph doesn't have yet: a live page may
// not have the node or the journey until a later snapshot brings it, so it
// waits for applyGraph (live.js); one the graph never has changes nothing.
// While it waits the address is left as it is
let hashTarget = null;
let openingRole = role;
// One write per step, once everything in it has run: a switch of journey on
// the way to a page never shows an address without the page
let addressQueued = false, addressPush = false;
// While the viewer follows the address (Back, Forward, a hash typed in),
// nothing it does pushes: the browser has already moved
let followingAddress = false;

function addressOf() {
  const whole = wholeShown();
  if (whole) return `#change=${encodeURIComponent(whole.id.slice(whole.id.indexOf(":") + 1).slice(0, 8))}`;
  // A page in no tree has an address too, with the change it is open on
  const open = mode === "replay" && (selected ?? (replay?.target.removed ? replay.target.id : null));
  // With the change it is open on, before and after, where a host makes
  // those: a reload comes back to the comparison
  // The page as the open journey sees it (viewId): a copy opens it there
  if (open) return `#open=${encodeURIComponent(role && pageById(graph, open) ? viewId(open, role) : open)}${replay?.change && LIVE?.visual ? `&change=${encodeURIComponent(replay.change.id)}` : ""}`;
  if (graph.roles.length > 1 && role) return `#tree=${encodeURIComponent(role)}`;
  return "";
}
// The view changed: say so in the address once this step is done. push, for
// a move the person made
function noteAddress(push = false) {
  if (push && !followingAddress) { addressPush = true; hashTarget = null; }
  if (addressQueued) return;
  addressQueued = true;
  queueMicrotask(() => {
    addressQueued = false;
    const asPush = addressPush;
    addressPush = false;
    if (hashTarget || (!asPush && location.hash && !/^#(?:open|tree|change)=/.test(location.hash))) return;
    const want = addressOf();
    if (location.hash === want || (!want && !location.hash)) return;
    try { history[asPush ? "pushState" : "replaceState"]({ ...history.state, within: !!inChange() }, "", location.pathname + location.search + want); } catch {}
  });
}

// Go where the address says: at the start, and on Back, Forward or a hash
// set by hand
function followAddress() {
  const h = location.hash;
  const m = /^#(open|tree|change)=(.+)$/.exec(h);
  if (!m && h) return;
  let value = null, change = null;
  if (m) try {
    const at = m[1] === "open" ? m[2].lastIndexOf("&change=") : -1;
    value = decodeURIComponent(at < 0 ? m[2] : m[2].slice(0, at));
    if (at >= 0) change = decodeURIComponent(m[2].slice(at + "&change=".length)) || null;
  } catch { return; }
  followingAddress = true;
  try {
    // One page of a change looked through is that on a reload, and on Back and Forward, too
    hashTarget = m ? { kind: m[1], value, change, within: !!history.state?.within } : null;
    if (m) retryHashOpen();
    // No hash: the journey that was open on arrival.
    else {
      if (mode === "replay") setMode("tree");
      if (role !== openingRole && graph.roles.some((r) => r.name === openingRole)) setRole(openingRole);
    }
  } finally { followingAddress = false; }
}
// The first tree of a live page, in place of the graph with no pages it
// started on: the journey to open on is chosen now, as it would have been at
// the start (openingJourney, core.js), and is the one an address with no
// hash goes back to. Not while a page is open
function arriveOnTree() {
  if (!awaitsTree || graph.shell) return;
  awaitsTree = false;
  if (mode !== "tree") return;
  const name = openingJourney();
  if (!name) return;
  openingRole = name;
  // An address that names a journey or a page has the say (below)
  if (name !== role && !hashTarget) setRole(name);
}
// The address's page or journey, once the graph has it. Called for every
// new graph (applyGraph, live.js)
function retryHashOpen() {
  arriveOnTree();
  const want = hashTarget;
  if (!want) return;
  if (want.kind === "change") { openNamedChange(want); return; }
  if (want.kind === "open") {
    const byPath = want.value.startsWith("/") ? pageIn(graph, role, want.value) ?? pageForChange(want.value) : null;
    const found = byPath ? { page: byPath, role: byPath.role ?? null } : pageById(graph, want.value);
    if (!found) {
      // One in no tree today: known by the change it is open on
      const [, , gone] = /^removed:([^:]*):(.*)$/.exec(want.value) ?? [], c = want.change && changeById(want.change), n = gone && c ? removedPage(c, gone) : null;
      if (n) { hashTarget = null; if (want.within) openChange(c.id); openChangedPage(n, c, false, want.within); }
      return;
    }
    // A page the tree has held back is let on, so that it can be opened
    if (heldPaths()?.has(found.page.path)) { askedPath = found.page.path; applyGraph(graph); return; }
    hashTarget = null;
    if (found.role && found.role !== role && graph.roles.some((r) => r.name === found.role)) setRole(found.role);
    const n = pageIn(graph, role, found.page.path) ?? found.page;
    const change = want.change && LIVE?.visual ? { id: want.change, path: n.path, role, within: want.within } : null;
    if (change?.within) openChange(change.id);
    if (mode !== "replay" || selected !== n.id || (replay?.change?.id ?? null) !== (change?.id ?? null)) choose(n.id, change ? { change } : {});
    return;
  }
  if (!graph.roles.some((r) => r.name === want.value)) return;
  hashTarget = null;
  if (mode === "replay") setMode("tree");
  enterTree(want.value);
}
// The change an address names. Looked for again as changes come in and as
// their pages are compared (renderChanges, changes.js): the garden may not
// have read the turn yet. Its card is shown at once, and its pages as
// soon as there is something to open, unless the person has moved on. One
// that isn't among the changes shown leaves the tree as it is
const CHANGE_COMES_MS = 8000, CHANGE_WAIT_MS = 120000;
function openNamedChange(want) {
  want.since ??= performance.now();
  const waited = performance.now() - want.since;
  const c = [...allChanges(), ...changesHeld.logic, ...[...gapLines.values()].flatMap((held) => held.rows ?? [])].find((x) => [x.id.slice(x.id.indexOf(":") + 1), ...(x.landed ?? [])].some((id) => id.startsWith(want.value)));
  want.timers ??= [CHANGE_COMES_MS, CHANGE_WAIT_MS].map((ms) => setTimeout(() => { if (hashTarget === want) retryHashOpen(); }, ms + 50));
  // One folded between two others: they are read, once, to find it
  if (!c && !want.reads && gapsListed().length) { want.reads = true; for (const gap of gapsListed()) gapRead(gap); }
  if (!c) { if (waited > CHANGE_WAIT_MS) hashTarget = null; return; }
  const path = openPages(c)[0], n = path ? changedNode(c, path) ?? removedPage(c, path) : null;
  // One that isn't built opens without any, and so does one whose pages a person asked for
  if (n || (LIVE?.visual && (foundOf(c.id) || stopOf(c)?.added))) {
    hashTarget = null;
    if (LIVE?.visual) { openChange(c.id); openWhole(c); } else openChangedPage(n, c);
    return;
  }
  if (!want.shown) {
    want.shown = true;
    app.removeAttribute("data-landing");
    if (mode === "replay") setMode("tree");
    openChange(c.id);
    openChanges(true);
    changeRow(c.id)?.scrollIntoView({ block: "center" });
  }
  // Nothing of it is on its way (its last edits had time to be read), or it
  // has taken too long: the card it is
  if (waited > CHANGE_WAIT_MS || waited > CHANGE_COMES_MS && !changedPages(c).some((p) => changedPageState(c, p) === "coming")) hashTarget = null;
}
addEventListener("popstate", followAddress);
addEventListener("hashchange", followAddress);
