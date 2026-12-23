// ---------- Mending a page on the ground ----------------------------------------------------------
// A page the garden couldn't open lies fallen on the ground, and a page no
// link leads to grows as a sapling by the trunk (ground.js). A fallen page
// has a card on hover and focus. A sapling has one on keyboard focus.
// Unlike the peek, the card takes the pointer and
// the keyboard: it stays while the pointer is on it, and it sits right
// after the label in the tab order. The same buttons are in an open
// page's empty frame, under Next, for a screen nothing hovers on.
//
// - Sent to sign in, in a signed-in journey whose sign-in gets into the
//   rest: Sign in again and Sign in as someone else. The host opens a
//   Chrome window on this machine, on the page (src/host/mend.mjs); the
//   person signs in there, and the garden takes every page that failed
//   again. A visitor sent to sign in is the app as built, and a journey
//   with no sign-in that gets in is asked once, round its tree (tape.js):
//   neither has a card.
// - No picture: Try again, and Ask an agent where agents are on.
// - A saved file has no window to open: the card gives the command, with
//   Copy. A builder's preview takes no sign-in, and says so plainly.
// - On a sapling (no link to it): Ask an agent, asking for a link to it, where
//   agents are on; otherwise what to ask for.
// Spec: docs/specs/2026-12-12-ground-design.md
const MEND_SHOW_MS = 160, MEND_HIDE_MS = 320;
const MEND_WORDS = {
  waiting: "Sign in in the Chrome window that just opened…",
  done: "Signed in. Taking the pictures again…",
  stillOut: "Signed in, but this account still can’t open it.",
  other: (is, user) => `That’s ${is}’s sign-in, so it’s kept for ${is}. Sign in again as ${user}.`,
  noWindow: "Couldn’t open the sign-in window.",
  retrying: "Taking its picture again…",
};
// The sign-in under way or last finished, from the host: { who, path,
// state, opens, is, message }
let mendLive = null;
const mendCard = el("div", "mend");
mendCard.setAttribute("role", "group");
// mendQuiet: a card closed with Escape stays closed while its page is
// still the one hovered or focused
let mendOn = null, mendTimer = 0, mendOver = false, mendQuiet = null;

// A page on a sapling (ground.js): pictured, no link to it, and nothing to
// mend; up close (sapling.js) every page of the young tree
const onSapling = (n) => !!n && !n.page.broken && !!saplingOf(n);
// The page a card is for: a page that couldn't be opened, or one on a sapling
const mendable = (n) => ((n?.page?.broken || onSapling(n) || stuckRoot(n)) && mode === "tree" ? n : null);
// Whether a sign-in is waiting for a page on fallen branch f
function groundBusy(f) {
  if (mendLive?.state !== "waiting") return false;
  return offUnder(f).some((n) => n.page.path === mendLive.path);
}

// The line under the buttons: what is happening. While a sign-in waits it
// carries a soft beat (viewer.css), so the card is plainly still working.
// While the Chrome window waits, Cancel sits beside it and closes the window
function mendTell(say, text, waiting = false) {
  say.textContent = text;
  say.classList.toggle("waiting", waiting && !!text);
  const was = say.nextElementSibling?.classList.contains("mend-cancel") ? say.nextElementSibling : null;
  const want = waiting && text === MEND_WORDS.waiting && !!LIVE?.mend;
  if (!want) { was?.remove(); return; }
  if (was) return;
  const cancel = el("button", "copy mend-b quiet mend-cancel", "Cancel");
  cancel.type = "button";
  cancel.onclick = async (e) => {
    e.stopPropagation();
    // Focus goes back to the box's first button, not to the page
    const held = document.activeElement === cancel;
    cancel.disabled = true;
    const answer = await mendCall("cancel", {});
    // One that took too long says so, and can be pressed again
    if (!answer.ok) { cancel.disabled = false; if (answer.late) { say.textContent = answer.message; say.classList.remove("waiting"); } return; }
    mendTell(say, "");
    if (held) say.parentElement?.querySelector("button:not(:disabled)")?.focus();
  };
  say.after(cancel);
}

// One the host doesn't answer in LIVE.waits.mend is let go of: its answer
// then is that it took too long, as a message for the line under the button
async function mendCall(action, body) {
  const m = LIVE?.mend;
  if (!m) return { ok: false };
  try {
    const r = await fetch(m.url + action, { method: "POST", headers: { "content-type": "application/json", [m.header]: m.token }, body: JSON.stringify(body), signal: AbortSignal.timeout(LIVE.waits?.mend ?? 30000) });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, ...data };
  } catch (error) { return error?.name === "TimeoutError" ? { ok: false, late: true, message: LATE_WORDS } : { ok: false }; }
}

// The account a journey signs in as: its own name, or for a context
// (owner, collaborator) the user it belongs to
const mendWho = (r) => signinName(r);

// A signed-in journey's page never opened: no sign-in is saved for it yet,
// so the garden hasn't tried it. In a live garden its first sign-in is a
// button where the command would be. So is a pending page of a journey
// whose sign-in ran out (tape.js): the journey's trouble, not the page's
const firstSignin = (page) => !page.broken && page.role !== "guest" && !sameAsVisitor(page.role) && ((page.status === "source-only" && !page.reason) || (page.status !== "observed" && taped(page.role)));

// What mends page n, as an element: its buttons and a line saying how it
// goes. For the card and an open page's empty frame
function mendActions(n) {
  const page = n.page ?? n, b = page.broken;
  const first = !b && !!LIVE?.mend && firstSignin(page);
  // Its journey's pictures stopped before it was tried: Try again starts them
  const stopped = !b && !!LIVE?.mend && laneStopped(page);
  // A page the journey's demo login couldn't open, behind the padlock: its
  // frame says to sign in, so it has what to press
  const walled = !b && !!LIVE?.mend && page.role !== "guest" && walledOff(page);
  if (!b && !first && !stopped && !walled) return null;
  const box = el("div", "mend-do");
  const say = el("p", "mend-say");
  say.setAttribute("aria-live", "polite");
  const r = graph.roles.find((x) => x.name === page.role) ?? { name: page.role };
  // A journey that needs a sign-in: what its ask has, the same buttons
  // (signinChoices, tape.js), Try again among them where it stopped
  if (walled || (first && taped(page.role))) { box.classList.add("mend-choices"); box.append(...signinChoices(mendWho(r), say, page.path), say); return box; }
  if (stopped && !first) { box.append(fillAgain(page.role, say), say); return box; }
  const button = (label, onclick, cls = "") => { const x = el("button", "copy mend-b" + (cls ? " " + cls : ""), label); x.type = "button"; x.onclick = (e) => { e.stopPropagation(); onclick(x); }; return x; };
  const signIn = async (who, from) => {
    // A journey that needs a sign-in signs in in the garden where it can (sheet.js)
    if (first && sheetFor(who)) { openSheet(who); return; }
    from.disabled = true;
    mendTell(say, MEND_WORDS.waiting, true);
    const answer = await mendCall("signin", { who, path: page.path });
    from.disabled = false;
    if (!answer.ok) mendTell(say, answer.message ?? MEND_WORDS.noWindow);
  };
  if (first || (b.why === "signin" && LIVE?.mend)) {
    const who = mendWho(r);
    box.append(button(first ? "Sign in" : "Sign in again", (x) => signIn(who, x), "primary"));
    if (stopped) box.append(fillAgain(page.role, say));
    if (!first) {
      const other = button("Sign in as someone else", () => {
        other.hidden = true;
        const form = el("form", "mend-other");
        const name = el("input");
        Object.assign(name, { value: who === "admin" ? "" : "admin", spellcheck: false, autocomplete: "off" });
        name.setAttribute("aria-label", "Who signs in");
        const go = el("button", "copy mend-b primary", "Sign in");
        go.type = "submit";
        form.onsubmit = (e) => { e.preventDefault(); const w = name.value.trim().toLowerCase(); if (w) signIn(w, go); };
        form.append(name, go);
        box.insertBefore(form, say);
        name.focus();
      }, "quiet");
      box.append(other);
    }
  } else if (b.why === "signin" && LIVE?.preview) {
    // A builder's preview takes no sign-in: said, with no command
    box.append(el("p", "mend-lead mend-preview", WALL_WORDS.preview));
  } else if (b.why === "signin") {
    const command = `vibegarden signin ${mendWho(r)}`;
    const line = el("div", "mend-line");
    const code = el("code", "mend-command", command);
    code.title = command;
    line.append(code, copyButton(() => command, "mend-copy", "Copy"));
    box.append(line);
  } else if (LIVE?.mend) {
    box.append(button("Try again", async (x) => {
      x.disabled = true;
      mendTell(say, MEND_WORDS.retrying, true);
      // The page, and every page under it that couldn't be opened either
      const node = model.info.get(page.id), paths = (node ? offUnder(node).map((k) => k.page) : [page]).filter((p) => p.broken).map((p) => p.path);
      const answer = await mendCall("retry", { role: page.role, paths });
      x.disabled = false;
      if (!answer.ok) mendTell(say, answer.late ? answer.message : "");
    }, "primary"));
    const ask = agentButton(page);
    if (ask) { ask.classList.add("mend-b"); box.append(ask); }
  }
  // A sign-in under way, or just finished, for this page
  const live = !!mendLive && mendLive.path === page.path;
  // Nothing to do here (a saved file's page with no picture): no block,
  // so the card ends with its note rather than a rule over nothing
  if (!box.children.length && !live) return null;
  box.append(say);
  // Once the line is in the block, so Cancel can sit beside it
  if (live) mendTell(say, mendSaid(mendLive), mendLive.state === "waiting");
  return box;
}
const userNamed = (name) => journeyUser(graph.roles.find((x) => x.name === name) ?? { name });
function mendSaid(s) {
  if (s.state === "waiting") return MEND_WORDS.waiting;
  if (s.state === "failed") return s.message ?? MEND_WORDS.noWindow;
  if (s.is) return MEND_WORDS.other(userNamed(s.is), userNamed(s.who));
  return s.opens === false ? MEND_WORDS.stillOut : MEND_WORDS.done;
}

function fillMend(n) {
  const page = n.page, b = page.broken;
  if (onSapling(n)) return fillSapling(n);
  mendCard.setAttribute("aria-label", `${page.label}: stuck page`);
  const head = el("p", "mend-head");
  head.append(el("span", "mend-why", "Stuck page"), el("strong", null, page.label));
  // In plain words (turf.js), then what the browser saw, for the agent
  const why = b?.reason ? el("p", "mend-note mend-saw", b.reason) : null;
  mendCard.replaceChildren(...[head, el("p", "mend-note", stuckWhy(page)), why, mendActions(n)].filter(Boolean));
}
// A page on a sapling, a helper page (turf.js): no page links to it, so a
// person can't click their way there. An agent can add the link
function fillSapling(n) {
  const page = n.page;
  mendCard.setAttribute("aria-label", `${page.label}: helper page`);
  const head = el("p", "mend-head sapling");
  head.append(el("span", "mend-why", "Helper page"), el("strong", null, page.label));
  const box = el("div", "mend-do");
  const ask = agentButton(page, "Ask an agent", `Add a link to ${page.label} (${page.path}) from the page where people would look for it.`);
  if (ask) { ask.classList.add("mend-b", "primary"); box.append(el("p", "mend-next", "Want people to find it?"), ask); }
  else box.append(el("p", "mend-next", "Want people to find it? Ask your agent to add a link to it."));
  mendCard.replaceChildren(head, el("p", "mend-note", helperWhy(bedGroupOf(n), true)), box);
}
// Beside the label, on the side away from the stem, inside the free area.
// A fallen page's card hangs below the grass, clear of the wood lying
// there, so the whole branch stays in view; with no room below, it goes
// above the label
function placeMend() {
  const n = mendOn;
  const anchor = n?.el?.firstChild;
  if (!anchor?.isConnected) return;
  const s = stage.getBoundingClientRect(), r = anchor.getBoundingClientRect();
  // The label with the line under it (its status and address), which
  // hangs below the label's own box
  const more = anchor.querySelector(".more");
  const a = { left: r.left, right: r.right, top: r.top, bottom: Math.max(r.bottom, more ? more.getBoundingClientRect().bottom + 3 : r.bottom) };
  const w = mendCard.offsetWidth, h = mendCard.offsetHeight, left = n.el.classList.contains("left");
  // A sapling's card stands beside its label, away from its stem and clear
  // of the young tree below, where there is room
  if (onSapling(n)) {
    const x = left ? a.left - s.left - 12 - w : a.right - s.left + 12;
    if (x >= free.x0 + 8 && x + w <= free.x1 - 8) {
      const y = clamp(a.top - s.top - 10, free.y0 + 8, free.y1 - 8 - h);
      mendCard.classList.remove("above");
      mendCard.classList.toggle("beside-left", left);
      mendCard.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
      return;
    }
  }
  mendCard.classList.remove("beside-left");
  let x = left ? a.right - s.left - w : a.left - s.left;
  const below = a.bottom - s.top + 6;
  let y = stuckRoot(n) ? Math.max(below + 2, toScreen(0, 0).y + 14) : below + 2;
  // Short of room, it slides up towards the label before it jumps above it
  y = Math.max(below, Math.min(y, free.y1 - 8 - h));
  let above = y + h > free.y1 - 8;
  // Over the label would be over the tree: past a fallen piece's far end
  // first, where there is room
  const far = above && stuckRoot(n) ? Math.max(a.right - s.left, more ? more.getBoundingClientRect().right - s.left : 0, ...offUnder(n).map((k) => toScreen(k.pos.x, k.pos.y).x)) + 16 : Infinity;
  if (far + w <= free.x1 - 8) { above = false; x = far; y = clamp(a.top - s.top - 10, free.y0 + 8, free.y1 - 8 - h); }
  if (above) y = a.top - s.top - 8 - h;
  x = Math.max(free.x0 + 8, Math.min(x, free.x1 - 8 - w));
  y = Math.max(free.y0 + 8, y);
  mendCard.classList.toggle("above", above);
  mendCard.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
}
function showMend(n) {
  clearTimeout(mendTimer);
  if (n === mendOn) { placeMend(); return; }
  mendTimer = setTimeout(() => {
    if (onSapling(n) && n !== focusSec) return;
    mendOn = n;
    fillMend(n);
    // Right after its label, so Tab goes from the label to its buttons
    n.el.after(mendCard);
    mendCard.classList.add("on");
    placeMend();
    hidePeek();
  }, mendOn ? 0 : MEND_SHOW_MS);
}
function hideMend(now = false) {
  clearTimeout(mendTimer);
  const go = () => {
    if (!now && (mendOver || mendCard.contains(document.activeElement))) return;
    mendOn = null;
    mendOver = false;
    mendCard.classList.remove("on");
    mendCard.remove();
  };
  if (now) go(); else mendTimer = setTimeout(go, MEND_HIDE_MS);
}
// The pointer over a page's wood or label (sections.js), or keyboard focus
// on its label (points.js)
function mendHover(n, keyboard = false) {
  if (!keyboard && onSapling(n)) n = null;
  if (!n && onSapling(focusSec)) return;
  if (n && n === mendQuiet) return;
  mendQuiet = null;
  if (mendable(n)) showMend(n);
  else if (mendOn) hideMend();
  else clearTimeout(mendTimer);
}
// Whether the pointer at client (x, y) is on its way to the open card: in
// the box that holds both its label and the card. A fallen page's card
// hangs below the grass, so the way there crosses other wood (the trunk,
// other fallen pages): that wood neither lights nor takes the card, and
// the card stays for the pointer to reach its buttons (input.js)
function mendPath(x, y) {
  const a = mendOn?.el?.firstChild;
  if (!a?.isConnected || !mendCard.isConnected || !mendCard.classList.contains("on")) return false;
  const r = a.getBoundingClientRect(), c = mendCard.getBoundingClientRect(), pad = 10;
  return x >= Math.min(r.left, c.left) - pad && x <= Math.max(r.right, c.right) + pad && y >= Math.min(r.top, c.top) - pad && y <= Math.max(r.bottom, c.bottom) + pad;
}
// Focus leaving a label for anywhere but its card
function mendBlur(id, to) {
  if (mendOn?.page.id === id && !mendCard.contains(to) && (onSapling(mendOn) || hotSec !== mendOn)) hideMend();
}
mendCard.addEventListener("pointerenter", () => { mendOver = true; clearTimeout(mendTimer); });
mendCard.addEventListener("pointerleave", () => { mendOver = false; if (hotSec !== mendOn) hideMend(); });
mendCard.addEventListener("focusout", (e) => { if (!mendCard.contains(e.relatedTarget) && e.relatedTarget !== mendOn?.el) hideMend(); });
mendCard.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  e.stopPropagation();
  const back = mendOn;
  mendQuiet = back;
  hideMend(true);
  back?.el?.focus();
});
// The card's own: a press on it never starts a drag of the tree
for (const type of ["pointerdown", "click", "wheel", "dblclick"]) mendCard.addEventListener(type, (e) => e.stopPropagation());

// A snapshot's word on the sign-in (live.js)
function mendReceive(s) {
  const was = mendLive;
  mendLive = s && typeof s === "object" ? s : null;
  if (JSON.stringify(was) === JSON.stringify(mendLive)) return;
  treeNeedsPaint = true;
  tapeHeard();
  for (const say of document.querySelectorAll(".mend-say")) {
    const page = say.closest(".mend") ? mendOn?.page : selectedPage();
    if (page && mendLive?.path === page.path) mendTell(say, mendSaid(mendLive), mendLive.state === "waiting");
    // A sign-in that ended with nothing to say (Cancel) clears its line
    else if (page && !mendLive && was?.path === page.path) mendTell(say, "");
  }
}
