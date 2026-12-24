// ---------- Signing in without leaving the garden -----------------------------------------------
// The tape's Sign in, for the journey this browser's own sign-in goes to
// (borrow.js): the app's own sign-in page, at its own address, in a frame
// over the garden. The person signs in as they usually do, in their own
// browser; the garden types nothing. Once the frame is back on the app, the
// sign-in it now holds is handed over as any other is (borrowOffer), and
// when it gets in the sheet closes and the pictures start. No window, no tab.
//
// A sign-in that leaves the app (Google refuses a frame) or that the app
// won't show in one can't be shown here: one button opens it in a tab of
// this browser, which closes by itself once it is signed in. "Use a
// separate window" is the Chrome window, as before (mend.js).
// Spec: docs/specs/2026-12-13-sign-in-tape-design.md
const SHEET_WORDS = {
  title: (user) => `Sign in to see ${user}’s pages`,
  live: "This is your app, live: sign in as you usually do.",
  window: "Use a separate window",
  close: "Close sign-in",
  away: "This sign-in can’t be shown here.",
  tab: "Sign in in a new tab",
  tabbed: "Sign in in the tab that just opened…",
};
// Only where the garden can take what the browser then holds, and only for
// the journey it would go to: another account signs in in its own window
function sheetFor(name) { return !!LIVE?.take && !!LIVE?.mend && /^https?:$/.test(location.protocol) && borrowRole()?.name === name; }
let sheet = null;
function openSheet(name) {
  if (sheet) closeSheet();
  const r = graph.roles.find((x) => x.name === name);
  if (!r) return;
  const user = journeyUser(r), [path] = tapeAims(name);
  const box = el("div", "sheet");
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", SHEET_WORDS.title(user));
  box.dataset.role = name;
  const head = el("div", "sheet-head"), words = el("div", "sheet-words");
  words.append(el("h2", null, SHEET_WORDS.title(user)), el("p", null, SHEET_WORDS.live));
  const close = el("button", "close", "×");
  close.type = "button";
  close.setAttribute("aria-label", SHEET_WORDS.close);
  close.addEventListener("click", () => closeSheet());
  head.append(words, close);
  // A page a visitor is stopped at: the app sends the frame to its own
  // sign-in, and back there once signed in
  const body = el("div", "sheet-body"), frame = el("iframe", "sheet-frame");
  frame.title = SHEET_WORDS.title(user);
  frame.src = location.origin + underBase(path);
  body.append(frame);
  const foot = el("div", "sheet-foot"), say = el("p", "sheet-say");
  say.setAttribute("aria-live", "polite");
  const other = el("button", "copy mend-b sheet-window", SHEET_WORDS.window);
  other.type = "button";
  other.addEventListener("click", () => { closeSheet(); tapeWindow(name); });
  foot.append(say, other);
  box.append(head, body, foot);
  // The sheet's own: nothing in it pans the garden, and Esc closes it alone
  for (const type of ["pointerdown", "click", "dblclick", "wheel"]) box.addEventListener(type, (e) => e.stopPropagation());
  box.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); closeSheet(); } });
  app.append(box);
  sheet = { who: name, path, box, body, frame, say, tab: null, busy: false, was: document.activeElement, kept: sheetKept(), timer: setInterval(sheetLook, 1200) };
  frame.addEventListener("load", sheetLook);
  close.focus();
}
// done: signed in, so a tab the sheet opened has nothing left to show
function closeSheet({ done = false } = {}) {
  const s = sheet;
  if (!s) return;
  sheet = null;
  clearInterval(s.timer);
  if (s.tab && !s.tab.closed) { try { s.tab.close(); } catch {} }
  s.box.remove();
  if (!done && s.was?.isConnected) { try { s.was.focus(); } catch {} }
}
// Where the frame (or the tab) is: on the app with no password to type, it
// may be signed in, so what the browser holds is handed over. The host
// keeps it only when it gets in, and doesn't try the same twice
async function sheetLook() {
  const s = sheet;
  if (!s || s.busy) return;
  if (s.tab?.closed) { s.tab = null; mendTell(s.say, ""); }
  const win = s.tab ?? s.frame?.contentWindow;
  if (!win) return;
  let onApp = false, form = false;
  try {
    const at = win.location.href;
    if (at === "about:blank") return;
    onApp = new URL(at).origin === location.origin;
    form = onApp && !!win.document.querySelector("input[type=password]");
  } catch { onApp = false; }
  // Off the app, or a page the browser wouldn't show in a frame
  if (!onApp) { if (!s.tab && s.frame) sheetAway(); return; }
  if (form) { s.asked = true; return; }
  s.busy = true;
  // Past the app's sign-in form, and the check takes a moment: said, so the
  // sheet doesn't look stuck
  const said = s.asked && !s.tab && !s.say.textContent ? setTimeout(() => { if (sheet === s) mendTell(s.say, DEMO_WORDS.quiet(userNamed(s.who)), true); }, 300) : null;
  const answer = await borrowOffer({ use: true });
  clearTimeout(said);
  s.busy = false;
  if (sheet !== s) return;
  if (s.say.classList.contains("waiting") && !s.tab) mendTell(s.say, "");
  // Another user's: kept for them, and the app stays here to sign out of
  if (answer?.is) { mendTell(s.say, MEND_WORDS.other(userNamed(answer.is), userNamed(s.who))); return; }
  if (answer?.took) { closeSheet({ done: true }); return; }
  // A check that took too long wasn't judged: said, and looked at again
  if (answer?.retry && answer.reason) { mendTell(s.say, answer.reason); return; }
  // Signed in here since the sheet opened, judged, and still kept out:
  // said, so the sheet isn't a wait for nothing (said nothing before the
  // person has done anything, or while there is nothing to judge it by)
  if (answer?.ok && answer.who && sheetKept() !== s.kept) mendTell(s.say, MEND_WORDS.stillOut);
}
// The session the browser holds for the app here, to tell a sign-in made
// in the sheet from what was there when it opened (not the app's other
// keys, which its sign-in page may write as it loads)
const sheetKept = () => sessionKept();
// The frame can't show this sign-in: a tab of this browser can, opened by
// the person's own press. A garden on another port than the app's (the
// proxy's) can't read what such a sign-in brings back to the app's own
// port, so there it is the separate window
const sheetElsewhere = () => !!TAKE?.appPort && TAKE.appPort !== (location.port || (location.protocol === "https:" ? "443" : "80"));
function sheetAway() {
  const s = sheet;
  if (!s?.frame) return;
  s.frame.remove();
  s.frame = null;
  const elsewhere = sheetElsewhere();
  const note = el("div", "sheet-away"), go = el("button", "copy mend-b primary", elsewhere ? SHEET_WORDS.window : SHEET_WORDS.tab);
  go.type = "button";
  go.addEventListener("click", () => {
    if (elsewhere) { const who = s.who; closeSheet(); tapeWindow(who); return; }
    if (s.tab && !s.tab.closed) { try { s.tab.focus(); } catch {} return; }
    s.tab = window.open(location.origin + underBase(s.path), "_blank");
    if (s.tab) mendTell(s.say, SHEET_WORDS.tabbed, true);
  });
  note.append(el("p", null, SHEET_WORDS.away), go);
  s.body.append(note);
  go.focus();
}
// Whether a real sign-in is still to be had for a journey: it needs one, or
// is shown with a demo login meanwhile (borrowLacks), which a real one
// always takes the place of
const sheetWants = (name) => borrowLacks(graph.roles.find((r) => r.name === name));
// The journey no longer needs a sign-in (another tab signed in, the
// window did): nothing left to ask. Not one that a demo login came to be
// shown for, or was already: the person may be typing
function sheetWatch() { if (sheet && !sheetWants(sheet.who)) closeSheet({ done: true }); }
// /vibegarden/#signin=member, where `vibegarden signin` sends the default
// browser: taken with no click when this browser is signed in already,
// else the sheet
async function sheetFromHash() {
  const m = /^#signin=([a-z0-9-]+)$/.exec(location.hash);
  if (!m) return;
  try { history.replaceState(history.state, "", location.pathname + location.search); } catch {}
  const name = m[1];
  if (!sheetFor(name) || !sheetWants(name)) return;
  const answer = await (borrowAsking ?? borrowOffer({ use: true }));
  if ((answer?.took && !answer.is) || !sheetWants(name)) return;
  openSheet(name);
}
addEventListener("hashchange", sheetFromHash);
