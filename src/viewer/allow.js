// ---------- Privacy -----------------------------------------------------------------------------
// What the garden may use of the person's own (src/allowed.mjs): their Claude
// Code prompts, and the app's .env files in older versions. A box under the
// head of Changes with a switch for each, open by itself only for somebody who
// hasn't answered (they have Vibegarden because the repository does), and from
// then on by Privacy: in the menu under the app's name, and on a phone, which
// has no such menu, in the head of Changes. A switch is there only where there
// is something to use. Spec: docs/specs/2027-01-01-asked-first-design.md
const ALLOW_WORDS = {
  ask: "Off until you turn it on", now: "What the garden uses of yours", later: "Not now", done: "Done",
  rows: {
    prompts: ["Save my Claude Code prompts", "Shows what you asked for beside each change. Your prompts, commands and edits for this app are copied, on this computer only."],
    ownEnv: ["Use my .env files in older versions", "Before and after runs older versions of this app on this computer. Some pages don’t open without your keys."],
  },
  fixed: { prompts: "Set by VIBEGARDEN_PROMPTS.", ownEnv: "Set by VIBEGARDEN_OLD_ENV." },
  working: "Saving…", again: "Starting the before and after again…", failed: "That couldn’t be saved. Try again.",
  without: "Opened without your .env files, so it may look emptier than it was.",
  unopened: "It ran without your .env files, which it may need.",
};
const ALLOW_NAMES = ["prompts", "ownEnv"];
const allowHas = () => ALLOW_NAMES.filter((name) => LIVE?.allow?.there?.[name]);
const allowAsks = () => !LIVE.allow.answered && allowHas().some((name) => !LIVE.allow[name] && !LIVE.allow.fixed.includes(name));
// Versions run without .env files the app has: said where one shows
const withoutEnv = () => !!LIVE?.allow?.there?.ownEnv && !LIVE.allow.ownEnv;
let allowOpen = false, allowSays = "", allowBusy = false;

function renderAllow() {
  const box = $("allowBox"), toggle = $("allowToggle"), names = allowHas();
  toggle.hidden = $("appMenuPrivacy").hidden = !names.length;
  const open = allowOpen && names.length > 0;
  box.hidden = !open;
  toggle.setAttribute("aria-expanded", String(open));
  if (!open) return;
  const focused = box.contains(document.activeElement) ? document.activeElement.name : null;
  const rows = names.map((name) => {
    const [title, more] = ALLOW_WORDS.rows[name], fixed = LIVE.allow.fixed.includes(name);
    const row = el("label", "allow-row"), input = el("input"), words = el("span", "allow-words");
    Object.assign(input, { type: "checkbox", name, checked: LIVE.allow[name], disabled: fixed || allowBusy });
    input.setAttribute("role", "switch");
    input.onchange = () => allowSend({ [name]: input.checked });
    words.append(el("span", "allow-title", title), el("span", "allow-more", fixed ? ALLOW_WORDS.fixed[name] : more));
    row.append(words, input);
    return row;
  });
  const asks = allowAsks(), foot = el("div", "allow-foot"), say = el("span", "allow-say", allowSays), close = el("button", "copy mend-b", asks ? ALLOW_WORDS.later : ALLOW_WORDS.done);
  say.setAttribute("role", "status");
  Object.assign(close, { type: "button", name: "close", disabled: allowBusy, onclick: async () => {
    // "Not now" is an answer: kept, so it isn't asked at the next visit
    if (asks && !(await allowSend({}))) return;
    allowOpen = false;
    renderAllow();
    (narrow() ? toggle : $("appMenuToggle")).focus();
  } });
  foot.append(say, close);
  box.replaceChildren(el("h3", "allow-head", asks ? ALLOW_WORDS.ask : ALLOW_WORDS.now), ...rows, foot);
  if (focused) box.querySelector(`[name="${focused}"]`)?.focus();
}
async function allowSend(next) {
  // A switch that is off while it is saved lets go of the focus: given back after
  const box = $("allowBox"), held = box.contains(document.activeElement) ? document.activeElement.name : null;
  allowBusy = true;
  allowSays = Object.hasOwn(next, "ownEnv") ? ALLOW_WORDS.again : ALLOW_WORDS.working;
  renderAllow();
  let ok = true;
  try {
    // Turning .env on or off waits for the versions running to end
    allowReceive(await askJson(LIVE.allow.url, { method: "POST", cache: "no-store", headers: { "content-type": "application/json", [LIVE.allow.header]: LIVE.allow.token }, body: JSON.stringify(next) }, LIVE.waits?.allow ?? 60000));
    allowSays = "";
  } catch (error) { console.warn(error); ok = false; allowSays = ALLOW_WORDS.failed; }
  allowBusy = false;
  renderAllow();
  if (held && document.activeElement === document.body) box.querySelector(`[name="${held}"]`)?.focus();
  return ok;
}
// How it stands, from an answer or said to every open page
function allowReceive(next) {
  if (!LIVE?.allow || !next?.there) return;
  const { prompts, ownEnv, fixed, answered, there } = next;
  Object.assign(LIVE.allow, { prompts, ownEnv, fixed, answered, there });
  if (!allowBusy) renderAllow();
}
// The box, with the list it stands over brought out where that is put away
function openAllow() {
  $("appMenu").hidePopover?.();
  allowOpen = true;
  allowSays = "";
  openChanges(true);
  renderAllow();
  $("allowBox").querySelector("input:not(:disabled), button")?.focus();
}
// Under a before and after: that it was made without the files, and the way to them
function withoutEnvNote(shut) {
  const note = el("p", "changed-message changed-loose", shut ? ALLOW_WORDS.unopened : ALLOW_WORDS.without);
  // On a phone the list isn't beside an open page
  if (!narrow()) {
    const go = el("button", "copy mend-b quiet", "Privacy");
    Object.assign(go, { type: "button", onclick: openAllow });
    note.append(" ", go);
  }
  return note;
}
function setupAllow() {
  $("allowMenu").onclick = openAllow;
  $("allowToggle").onclick = () => { allowOpen = !allowOpen; allowSays = ""; renderAllow(); };
  allowOpen = !!LIVE?.allow && allowAsks();
  renderAllow();
}
