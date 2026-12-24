// ---------- Send: what the person typed goes to their coding agent ---------------------------------
// The box at the foot of Changes: the edits pinned on pages (notes.js), as
// attachments, then what is typed, and one Send for both. Where it goes is
// beside Send: a Claude Code session open on this app (src/host/send.mjs says
// which there are, on the stream as `send`), else an agent opened with the
// prompt filled in, else the clipboard. A saved garden and a builder's
// preview only copy. What was sent stands over the box until it is done, and
// is then a prompt in the list like any other. The same Send is in the pill
// over an open page (renderNotesStrip).
// Spec: docs/specs/2026-12-24-send-to-agent-design.md
const SEND_KEY = "vibegarden:send-to", DRAFT_KEY = `vibegarden:${graph.name}:draft`;
const SENT_WORDS = { waiting: "Waiting", working: "Working on it", done: "Done", lost: "The session closed" };
// Agents a link opens with the prompt in their box. A link past `max`
// characters may not open: the prompt is then copied alone
const SEND_LINKS = {
  claude: { name: "Claude Code", label: "Claude Code · new terminal", max: 5000, href: (q) => `claude-cli://open?cwd=${encodeURIComponent(LIVE.send.cwd)}&q=${encodeURIComponent(q)}` },
  codex: { name: "Codex", label: "Codex", max: 5000, href: (q) => `codex://new?path=${encodeURIComponent(LIVE.send.cwd)}&prompt=${encodeURIComponent(q)}` },
  cursor: { name: "Cursor", label: "Cursor", max: 5000, href: (q) => `cursor://anysphere.cursor-deeplink/prompt?text=${encodeURIComponent(q)}` },
};
const sendHeld = { sessions: LIVE?.send?.sessions ?? [], sent: LIVE?.send?.sent ?? [], hook: LIVE?.send?.hook ?? false };
let sendBusy = false, sendSaid = null;
// The person's own choice: a way, or one session of several
let sendWay = null, sendSession = null;
try { sendWay = localStorage.getItem(SEND_KEY); } catch {}
const sessionName = (s) => `Claude Code${s.surface ? ` · ${s.surface}` : ""}`;

// Where Send goes now: { way, name, session? }
function sendTarget() {
  if (!LIVE?.send) return { way: "copy" };
  if (sendWay === "copy" || (sendWay === "agents" && LIVE.agents)) return { way: sendWay };
  if (SEND_LINKS[sendWay]) return { way: sendWay, name: SEND_LINKS[sendWay].name };
  const session = sendHeld.sessions.find((s) => s.id === sendSession) ?? sendHeld.sessions[0];
  return session ? { way: "session", session, name: "Claude Code" } : { way: "claude", name: "Claude Code" };
}
const sendVerb = (way) => (way === "copy" ? "Copy prompt" : SEND_LINKS[way] ? "Open" : "Send");
// Over the page, where nothing beside the button says where it goes
const sendVerbWhole = ({ way, name }) => (way === "session" ? `Send to ${name}` : SEND_LINKS[way] ? `Open in ${name}` : way === "agents" ? "Send to agent" : "Copy prompt");

function drawSendTo() {
  const pick = $("composeTo"), at = sendTarget();
  pick.parentElement.hidden = !LIVE?.send;
  const go = $("composeSend");
  go.textContent = sendVerb(at.way);
  go.title = at.way === "session" ? `Send to ${sessionName(at.session)}` : sendVerbWhole(at);
  if (!LIVE?.send) return;
  const seen = {}, options = [];
  // Two of a kind are told apart by their place, the one used last first
  for (const s of sendHeld.sessions) { const n = seen[sessionName(s)] = (seen[sessionName(s)] ?? 0) + 1; options.push(["Open now", `session:${s.id}`, `${sessionName(s)}${n > 1 ? ` (${n})` : ""}`]); }
  for (const [way, link] of Object.entries(SEND_LINKS)) options.push(["Open a new chat", way, link.label]);
  if (LIVE.agents) options.push(["Other ways", "agents", "Lovable, Replit or Bolt"]);
  options.push(["Other ways", "copy", "Copy the prompt"]);
  const key = JSON.stringify(options);
  // Left alone while nothing changed: a menu that is open would close
  if (pick._key !== key) {
    pick._key = key;
    const groups = new Map();
    for (const [group, value, label] of options) {
      if (!groups.has(group)) { const g = el("optgroup"); g.label = group; groups.set(group, g); }
      const option = el("option", null, label);
      option.value = value;
      groups.get(group).append(option);
    }
    pick.replaceChildren(...groups.values());
  }
  pick.value = at.way === "session" ? `session:${at.session.id}` : at.way;
  pick.title = pick.selectedOptions[0]?.textContent ?? "";
}

// ---- What is in the box ----
// Edits still being written (no words yet) wait on their page
const editLine = (n) => `${n.label}, ${partName(n.part)}: ${n.text.trim()}`;
const editsReady = () => notes.filter((n) => cleanNote(n));
const typedWords = () => $("changesPrompt").value.trim();
const anyToSend = () => !!typedWords() || editsReady().length > 0;
// The person's words, as Changes will show them, and the whole of it for an
// agent that isn't told by the host
const wordsToSend = () => [typedWords(), ...editsReady().map(editLine)].filter(Boolean).join("\n");
function promptToSend() {
  const open = mode === "replay" && !wholeShown() ? replay?.target : null;
  return [typedWords(), editsReady().length ? notesRequest() : open && typedWords() ? `The page: ${open.label} (${open.path})` : ""].filter(Boolean).join("\n\n");
}

// One already there is changed in place: only a new one comes in
function drawEdits() {
  const box = $("composeEdits"), ready = editsReady(), were = new Map([...box.children].map((li) => [li._id, li]));
  box.hidden = !ready.length;
  const rows = ready.map((note) => {
    const li = were.get(note.id) ?? el("li");
    const key = JSON.stringify([notePlace(note), note.text, note.label, note.part]);
    if (li._key === key) return li;
    [li._id, li._key] = [note.id, key];
    const go = el("button", "edit-go"), off = el("button", "edit-off", "×");
    go.type = off.type = "button";
    go.title = "Show it on its page";
    go.append(el("b", null, String(notePlace(note))), el("span", null, note.text.trim()), el("small", null, `${note.label} · ${partName(note.part)}`));
    go.onclick = () => openNoteFrom(note);
    off.setAttribute("aria-label", `Remove edit ${notePlace(note)}`);
    off.onclick = () => { removeNote(note.id); $("changesPrompt").focus(); };
    li.replaceChildren(go, off);
    return li;
  });
  if (rows.length !== box.children.length || rows.some((li, i) => li !== box.children[i])) box.replaceChildren(...rows);
}
// The line in the box: what just happened, else what Send will do where that
// isn't plain. Never before there is something to send
function drawSay() {
  const say = $("composeSay"), at = sendTarget();
  const hint = !anyToSend() || !LIVE?.send || at.way !== "claude" || sendWay === "claude" ? null
    : sendHeld.hook ? "No Claude Code session is open here. This opens one with your prompt."
      : "To send to the session you have open, run npx vibegarden init once.";
  const words = sendSaid?.words ?? hint;
  say.hidden = !words;
  if (say.dataset.said === `${words}${!!sendSaid?.clear}`) return;
  say.dataset.said = `${words}${!!sendSaid?.clear}`;
  say.replaceChildren(words ?? "");
  if (!sendSaid?.clear) return;
  const clear = el("button", "say-clear", "Clear the box");
  clear.type = "button";
  clear.onclick = () => { emptyBox(); saySend(null); $("changesPrompt").focus(); };
  say.append(" ", clear);
}
function saySend(words, clear = false) { sendSaid = words ? { words, clear } : null; drawSay(); renderNotesStrip(); }

function drawSent() {
  const list = $("composeSent"), rows = sendHeld.sent;
  const key = JSON.stringify([rows, sendHeld.sessions.length]);
  list.hidden = !rows.length;
  if (list._key === key) return;
  list._key = key;
  list.replaceChildren(...rows.map((p) => {
    const li = el("li", `sent ${p.state}`), words = el("span", "sent-words", p.words);
    words.title = p.words;
    li.append(el("i", "sent-dot"), words, el("small", null, SENT_WORDS[p.state] ?? ""));
    if (p.state === "lost" && sendHeld.sessions.length) {
      const again = el("button", "sent-do", "Send again");
      again.type = "button";
      again.onclick = () => askSend({ action: "again", id: p.id, to: (sendTarget().session ?? sendHeld.sessions[0]).id });
      li.append(again);
    }
    if (p.state !== "working") {
      const off = el("button", "sent-do", "×");
      off.type = "button";
      off.setAttribute("aria-label", p.state === "waiting" ? "Don’t send this" : "Put this away");
      off.onclick = () => askSend({ action: "forget", id: p.id });
      li.append(off);
    }
    return li;
  }));
}
function renderSend() {
  drawSendTo();
  drawEdits();
  drawSay();
  drawSent();
  for (const b of document.querySelectorAll(".send-go")) b.disabled = sendBusy || !anyToSend();
}
// From the stream (receive, live.js)
function sendReceive(next) {
  Object.assign(sendHeld, next);
  renderSend();
  renderNotesStrip();
}

// ---- Sending ----
async function askSend(body) {
  try {
    const { url, token, header } = LIVE.send;
    const response = await fetch(url, { method: "POST", signal: AbortSignal.timeout(10000), headers: { "Content-Type": "application/json", [header]: token }, body: JSON.stringify(body) });
    const answer = await response.json().catch(() => ({}));
    if (response.ok) return true;
    saySend(answer.message ?? "That couldn’t be sent. Try again.");
  } catch (error) { console.warn(error); saySend("The garden didn’t answer. Try again."); }
  return false;
}
function emptyBox() {
  $("changesPrompt").value = "";
  fitBox();
  clearNotes();
}
// Kept through a reload, as edits are: a dev server restarts under it
function fitBox() {
  const box = $("changesPrompt");
  box.style.height = "auto";
  box.style.height = `${Math.min(box.scrollHeight, 140)}px`;
  try { if (box.value) sessionStorage.setItem(DRAFT_KEY, box.value); else sessionStorage.removeItem(DRAFT_KEY); } catch {}
}
async function sendNow() {
  if (sendBusy || !anyToSend()) return;
  const at = sendTarget(), page = mode === "replay" && !wholeShown() ? replay?.target : null;
  saySend(null);
  if (at.way === "session") {
    sendBusy = true;
    renderSend();
    renderNotesStrip();
    const typed = $("changesPrompt").value, sentIds = new Set(editsReady().map((n) => n.id));
    const ok = await askSend({ action: "send", to: at.session.id, words: wordsToSend(), notes: readyNotes(), ...(page ? { page: page.id } : {}) });
    sendBusy = false;
    if (ok) {
      // What was typed or pinned while it went stays
      if ($("changesPrompt").value === typed) $("changesPrompt").value = "";
      fitBox();
      clearNotes(sentIds);
      // The app runs again under the page, to be seen changing
      if (pointing && !notes.length) setPointing(false);
    }
    renderSend();
    renderNotesStrip();
    return;
  }
  if (at.way === "agents") {
    const from = $("composeSend"), ready = readyNotes();
    if (ready.length) openAgent({ notes: ready, label: plural(ready.length, "edit"), path: [...new Set(editsReady().map((n) => n.label))].join(", ") }, from);
    else if (page) openAgent(page, from, typedWords());
    else saySend("Open the page to change first.");
    return;
  }
  const prompt = promptToSend(), link = SEND_LINKS[at.way];
  let copied = false;
  try { await navigator.clipboard.writeText(prompt); copied = true; } catch {}
  if (!link) {
    if (copied) saySend(`Copied. Paste it into ${PREVIEW && BUILDER ? `${BUILDER_NAMES[BUILDER]}’s chat` : "your agent"}.`, true);
    else copyBox(prompt, $("composeSend"));
    return;
  }
  const short = prompt.length <= link.max;
  if (!short && !copied) { copyBox(prompt, $("composeSend")); return; }
  const go = el("a");
  go.href = link.href(short ? prompt : "");
  go.click();
  saySend(short ? `Press Enter in ${link.name} to send it.${copied ? " Nothing opened? It’s copied too." : ""}` : `It’s too long for a link, so it’s copied: paste it into ${link.name}.`, true);
}
function setupSend() {
  const form = $("changesCompose"), box = $("changesPrompt"), pick = $("composeTo");
  try { box.value = sessionStorage.getItem(DRAFT_KEY) ?? ""; } catch {}
  box.addEventListener("input", () => { sendSaid = null; fitBox(); renderSend(); renderNotesStrip(); });
  box.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendNow(); }
  });
  form.addEventListener("submit", (e) => { e.preventDefault(); sendNow(); });
  pick.addEventListener("change", () => {
    const [way, id] = pick.value.split(":");
    sendWay = way;
    sendSession = id ?? null;
    try { localStorage.setItem(SEND_KEY, way); } catch {}
    saySend(null);
    renderSend();
  });
  if (box.value) fitBox();
  renderSend();
  renderNotesStrip();
}
