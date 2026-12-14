// ---------- The address -----------------------------------------------------------------------
// Where the viewer is, in its address, so Back and Forward move through it
// and a copied address opens the same place:
//   (no hash)            the whole garden, or the one tree when there is no garden
//   #tree=<journey>      that journey's tree, inside the garden
//   #open=<node id>      that page, open, in its own journey
// A move the person makes (a page opened, back to the tree, into a tree or
// out of it, another journey) pushes a step onto the browser's history; one
// the viewer makes by itself (a live snapshot took the open page away)
// replaces the step it is on. Any other hash (#signin=, sheet.js) is not
// this part's

// What the address asks for and the graph doesn't have yet: a live page may
// not have the node or the journey until a later snapshot brings it, so it
// waits for applyGraph (live.js); one the graph never has changes nothing.
// While it waits the address is left as it is
let hashTarget = null;
// One write per step, once everything in it has run: a switch of journey on
// the way to a page never shows an address without the page
let addressQueued = false, addressPush = false;
// While the viewer follows the address (Back, Forward, a hash typed in),
// nothing it does pushes: the browser has already moved
let followingAddress = false;

function addressOf() {
  if (mode === "replay" && selected) return `#open=${encodeURIComponent(selected)}`;
  if (graph.roles.length > 1 && !gardenView && role) return `#tree=${encodeURIComponent(role)}`;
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
    if (hashTarget) return;
    const want = addressOf();
    if (location.hash === want || (!want && !location.hash)) return;
    try { history[asPush ? "pushState" : "replaceState"](history.state, "", location.pathname + location.search + want); } catch {}
  });
}

// Go where the address says: at the start, and on Back, Forward or a hash
// set by hand
function followAddress() {
  const h = location.hash;
  const m = /^#(open|tree)=(.+)$/.exec(h);
  if (!m && h) return;
  let value = null;
  if (m) try { value = decodeURIComponent(m[2]); } catch { return; }
  followingAddress = true;
  try {
    hashTarget = m ? { kind: m[1], value } : null;
    if (m) retryHashOpen();
    // No hash: the whole garden, or the tree
    else {
      if (mode === "replay") setMode("tree");
      if (garden && !gardenView) leaveTree();
    }
  } finally { followingAddress = false; }
}
// The address's page or journey, once the graph has it
function retryHashOpen() {
  const want = hashTarget;
  if (!want) return;
  if (want.kind === "open") {
    const n = graph.nodes.find((x) => x.id === want.value);
    if (!n) return;
    hashTarget = null;
    if (n.role && n.role !== role) setRole(n.role);
    if (mode !== "replay" || selected !== n.id) choose(n.id);
    return;
  }
  if (!graph.roles.some((r) => r.name === want.value)) return;
  hashTarget = null;
  if (mode === "replay") setMode("tree");
  if (garden) { if (gardenView || role !== want.value) enterTree(want.value); }
  else if (role !== want.value) setRole(want.value);
}
addEventListener("popstate", followAddress);
addEventListener("hashchange", followAddress);
