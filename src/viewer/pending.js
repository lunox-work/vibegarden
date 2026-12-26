// ---------- A pending page ------------------------------------------------------------------------
// Why a page is pending and what to do about it, in plain words: in the
// page's own frame when it is open (page.js) and on its label (points.js)
// "Pending, couldn’t get in": on its label, and beside its title when open,
// where the live app may cover its frame. Null for a page that was opened.
// One opened from Changes may be in no tree today (removedPage, ready.js).
// A page with a sketch (page.js) was opened, but with a demo login only
const PENDING_WHY = { "source-only": "found in the code, never opened", blocked: "couldn’t get in" };
const pendingText = (p) => (p.removed ? (steppedPath(p.path) ? null : "Not in your app today") : p.status === "observed" ? null : `Pending, ${sketchOf(p) ? "opened only with a demo login" : PENDING_WHY[p.status] ?? p.status}`);

// What to do about a pending page, in one line under why it is pending: a
// command to run, or what to ask the agent for. Null when nothing is. The
// garden pictures Visitor pages, and a signed-in journey's once its sign-in
// is saved (src/pictures.mjs); a page with a :part in its address is opened
// at the first address a pictured page links to
const signinName = (r) => (r.kind === "context" ? String(r.user ?? "member").toLowerCase() : r.name);
// In a live garden the sign-in is a button beside the line (mend.js), so
// the line names no command
const SIGNIN_NEXT = (name) => (LIVE?.preview ? WALL_WORDS.previewNext : LIVE?.mend ? "Sign in once: the garden then pictures this journey's pages." : `Sign in once with vibegarden signin ${name}: the garden then pictures this journey's pages.`);
// A pending page the garden never got to, in a journey whose pictures
// stopped (role.filling, tape.js)
const laneStopped = (node) => !!LIVE && node.status !== "observed" && !node.reason && !node.broken && graph.roles.find((x) => x.name === node.role)?.filling?.state === "stopped";
function nextStep(node) {
  const r = graph.roles.find((x) => x.name === node.role) ?? { name: node.role };
  // Its journey's pictures stopped before this page was tried: said, with
  // Try again beside it in a live garden (mendActions, mend.js), whether or
  // not the journey also needs a sign-in
  if (laneStopped(node)) return FILL_WORDS.stopped(r.filling.why);
  // A journey that needs a sign-in: every pending page of it waits for that
  if (node.status !== "observed" && needsSignin(r)) return SIGNIN_NEXT(signinName(r));
  // No page asks a sign-in of this user yet: Visitor's page is the one to see
  if (node.status !== "observed" && r.signin === "visitor") return FILL_WORDS.likeVisitorNext;
  // Sent on to a page below it, a way in, or another user's page: no
  // sign-in as this one opens it (door, brokenOf in src/pictures.mjs)
  if (sentOnDown(node) || node.door) return null;
  if (node.status !== "observed" && r.signin === "demo") return node.path.includes(":") && !node.reason ? "No page the demo login opened links here yet." : LIVE?.preview ? WALL_WORDS.previewDemo : `Sign in as ${journeyUser(r)} to see it: the demo login couldn’t open it.`;
  // Sent to another page: the Note says where
  if (node.status === "blocked" && node.reason && node.reason !== "Sign-in gate") return null;
  if (node.status === "source-only") {
    // The picture was tried and failed: the Note says why
    if (node.reason) return null;
    // A live garden says where the journey's pictures are (role.filling,
    // tape.js): waiting behind another journey's, stopped and why, or being
    // taken now, when a page with an address of its own has its picture coming
    const filling = LIVE ? r.filling : null;
    if (filling?.state === "queued") return `${FILL_WORDS.queued}.`;
    if (filling?.state === "stopped") return FILL_WORDS.stopped(filling.why);
    if (filling?.state === "taking" && !node.path.includes(":")) return FILL_WORDS.coming;
    if (r.name !== "guest") return SIGNIN_NEXT(signinName(r));
    if (node.path.includes(":")) return "No pictured page links here yet. Ask your agent for a page that does.";
    return "Start your dev server and open /vibegarden: the garden opens this page and takes its picture.";
  }
  if (node.status !== "blocked") return null;
  if (r.name === "guest") return graph.roles.length > 1 ? "Visitors are sent to sign in here. Switch to a signed-in journey to see it." : SIGNIN_NEXT("member");
  // A signed-in journey sent to sign in: the page needs another account,
  // or the saved sign-in has run out
  return LIVE?.mend ? "Ask your agent which account can open it, or sign in again." : `Ask your agent which account can open it, or sign in again with vibegarden signin ${signinName(r)}.`;
}
function nextLine(node, cls = "next") {
  const text = nextStep(node);
  if (!text) return null;
  const p = el("p", cls);
  p.append(el("strong", null, "Next: "), text);
  return p;
}

// The Note, for a page that went elsewhere or failed. "Sign-in gate" is what
// Next says in plain words
function noteLine(node) {
  if (node.status === "observed" || !node.reason || node.reason === "Sign-in gate") return null;
  const p = el("p", "mend-lead");
  p.append(el("strong", null, "Note: "), node.reason);
  return p;
}

// ---------- Behind a sign-in -------------------------------------------------------------------
// A page still shut once the garden has tried every way in it has (a saved
// or dev sign-in, this browser's own, a demo login): its journey still needs
// a sign-in, a demo login shown for it didn't open it, its sign-in doesn't
// get in there, or the app sent the browser to sign in. Never one a demo
// login opened (its sketch is its picture for now), nor a page with no
// address a demo login has nothing to open by, nor a page a visitor opens,
// nor one that sent the demo login on to a page below it, nor a way in
// itself (/auth/callback) or another user's page (door, brokenOf in
// src/pictures.mjs).
// Its frame wears the padlock
// (wallMark, tape.js) and the footer counts its journey's (renderHeadline)
const SIGNIN_STOP = /^Went to \/(?:.*\/)?(?:log-?in|sign-?in|auth)\b/i;
// A page that sends whoever is signed in on to one below it (/ to
// /dashboard, /settings to /settings/profile) was got into: nobody is
// shown it, so no sign-in is asked for on its account
function sentOnDown(n) {
  const to = /^Went to (\/\S*) instead$/.exec(n.reason ?? "")?.[1];
  if (!to || to === n.path || SIGNIN_STOP.test(n.reason)) return false;
  return to.startsWith(n.path === "/" ? "/" : `${n.path}/`);
}
// A signed-in user's page a visitor opens isn't behind a sign-in, however
// its journey stands
const visitorOpens = (path) => pagesOf(graph, "guest").some((g) => g.path === path && g.status === "observed");
function walledOff(n) {
  if (!n || n.status === "observed" || n.removed || n.door || sketchOf(n)) return false;
  if (n.role !== "guest" && visitorOpens(n.path)) return false;
  if (taped(n.role) || n.broken?.why === "signin" || n.reason === "Sign-in gate" || SIGNIN_STOP.test(n.reason ?? "")) return true;
  return graph.roles.find((r) => r.name === n.role)?.signin === "demo" && !sentOnDown(n) && (!n.path.includes(":") || !!n.reason);
}
// What was tried and didn't get in, said once in the frame: a demo login
// that opened none of the journey's pages (the tape says the same)
function wallTried(node) {
  const r = graph.roles.find((x) => x.name === node.role);
  if (!r?.demo || r.demo.state !== "stuck") return null;
  return el("p", "wall-tried", (r.demo.init ? DEMO_WORDS.stuckInit : DEMO_WORDS.stuck)(journeyUser(r)));
}
