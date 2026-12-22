// ---------- Room in a builder's preview ---------------------------------------------------------
// In an app builder's preview (Lovable, Bolt, Replit) the builder's chat
// stands left of the garden, with its own history and its own prompt box. So
// the garden adds no second left panel and no second prompt box: its column
// waits folded while the preview is narrow and comes back by itself once
// there is room, unless the person chose with the column's button (shell.js).
// Once per project a tip shows how to make that room: hide the builder's
// chat. It goes when the person says Got it, or by itself, glad, the moment
// the preview grows. Nothing here runs outside a builder's preview.
// Spec: docs/specs/2026-12-22-builder-room-design.md
const ROOM_TIP_KEY = "vibegarden:room-tip";
const BUILDER_NAMES = { lovable: "Lovable", bolt: "Bolt", replit: "Replit" };
const ROOM_WORDS = {
  title: "Give your garden the whole window",
  body: (who) => (who
    ? `Hide ${who}’s chat with the panel button at its top. Your changes then show here, with pictures.`
    : "Hide the chat beside this preview. Your changes then show here, with pictures."),
  made: "Room to grow",
  madeBody: "Your changes are down the left now.",
  shared: "Shared preview",
};
const ROOM_TIP_WAIT_MS = 1600, ROOM_MADE_MS = 2600;
let roomWas = null, roomTimer = 0;
// The tip is for a preview in a builder's page, beside its chat: a preview
// opened in a tab of its own has nothing beside it to hide
function framed() { try { return window.top !== window; } catch { return true; } }
let roomSeenHere = false;
function roomTipSeen() { try { return localStorage.getItem(ROOM_TIP_KEY) === "seen" || roomSeenHere; } catch { return roomSeenHere; } }
function markRoomTipSeen() { roomSeenHere = true; try { localStorage.setItem(ROOM_TIP_KEY, "seen"); } catch {} }
// The person's own choice from the column's button, kept as changes.js keeps it
function columnChosen() { try { return localStorage.getItem(CHANGES_KEY) ?? changesChoice; } catch { return changesChoice; } }

function showRoomTip() {
  const tip = $("roomTip");
  if (!PREVIEW || !tip.hidden || roomy() || roomTipSeen() || !(LIVE?.builder || framed())) return;
  tip.dataset.state = "ask";
  $("roomTipTitle").textContent = ROOM_WORDS.title;
  $("roomTipBody").textContent = ROOM_WORDS.body(BUILDER_NAMES[BUILDER]);
  tip.classList.remove("going");
  tip.hidden = false;
  $("roomEdge").hidden = false;
  app.setAttribute("data-room-tip", "ask");
  roomRefit();
}
// The tree is framed clear of the tip while it shows (measureFree), and
// takes the room back when it goes
function roomRefit() {
  measureFree();
  if (mode === "tree" && !userMovedCamera) flyTo(treeView);
}
function hideRoomTip() {
  const tip = $("roomTip");
  clearTimeout(roomTimer);
  markRoomTipSeen();
  $("roomEdge").hidden = true;
  if (tip.hidden) return;
  const gone = () => { if (tip.hidden) return; tip.hidden = true; tip.classList.remove("going"); app.removeAttribute("data-room-tip"); roomRefit(); };
  // Focus inside goes back to the page, not to nowhere
  if (tip.contains(document.activeElement)) stage.focus?.({ preventScroll: true });
  if (reduceMotion) { gone(); return; }
  tip.classList.add("going");
  tip.addEventListener("animationend", gone, { once: true });
  roomTimer = setTimeout(gone, 400);
}
// The room was made while the tip asked for it: it says so, then goes
function roomMade() {
  const tip = $("roomTip");
  if (tip.hidden || tip.dataset.state !== "ask") return;
  markRoomTipSeen();
  tip.dataset.state = "made";
  app.setAttribute("data-room-tip", "made");
  $("roomEdge").hidden = true;
  $("roomTipTitle").textContent = ROOM_WORDS.made;
  $("roomTipBody").textContent = ROOM_WORDS.madeBody;
  clearTimeout(roomTimer);
  roomTimer = setTimeout(hideRoomTip, ROOM_MADE_MS);
}
// The preview grew or shrank past the line: the column follows, unless the
// person chose
function followRoom() {
  const now = roomy();
  if (now === roomWas) return;
  roomWas = now;
  if (now) roomMade();
  if (columnChosen() || narrow()) return;
  placeHistory();
  placeChanges({ fly: false });
  measureFree();
  if (mode === "tree" && !userMovedCamera) flyTo(treeView);
}
function setupRoom() {
  if (!PREVIEW) return;
  app.setAttribute("data-preview", "");
  if (BUILDER) app.dataset.builder = BUILDER;
  roomWas = roomy();
  addEventListener("resize", followRoom);
  $("roomTipOk").onclick = hideRoomTip;
  $("roomTip").addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); hideRoomTip(); } });
  // After the tree has begun to grow, so the two don't arrive at once
  setTimeout(showRoomTip, LIVE?.waits?.roomTip ?? ROOM_TIP_WAIT_MS);
}
