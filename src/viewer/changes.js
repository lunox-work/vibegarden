// ---------- Changes: the app's history down the left of the tree ----------------------------------
// Five of the app's changes (src/change-stops.mjs, held in ready.js as they
// come in): the first, the latest, and three between, each a prompt typed to
// the coding agent or a commit no prompt explains, as a chat: the first at the
// top, the latest at the foot over a box to type the next prompt in. A click
// on one puts the tree at it (time.js) and opens its card
// (docs/specs/2026-12-23-five-stops-design.md). Beside an open page the list
// is that page's own whole history (page-history.js). A prompt is the person's bubble; what was
// done is its maker's card, with a button for each page it changed that
// opens the page before and after (visual.js). A card opens to the
// rest: who, the commit, the files, the code behind
// (docs/specs/2026-12-16-see-changes-design.md, and for what a change is
// docs/specs/2026-12-14-changes-design.md). The list draws nothing on the
// tree: hovering a page lights its node, as hovering its label does
const CHANGES_KEY = "vibegarden:changes";
// Who a prompt was typed to, by its agent (prompts[].agent), with its mark
// in its own colour. Claude Code's is Claude's spark
const AGENTS = {
  "claude-code": { name: "Claude Code", mark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#D97757" d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z"/></svg>' },
};
// Who made a change, and their mark: an agent's own, else a farmer of their
// own: the same name always grows the same one (farmerOf)
// The branch checked out is a card of its own, after the last
const BRANCH_WORDS = { title: "This branch", commits: (n) => `${n} commits`, since: (of) => `Since ${of}` };
const makerOf = (c) => (c.kind === "branch" ? BRANCH_WORDS.title : c.kind === "prompt" ? AGENTS[c.agent]?.name : c.by) ?? "Someone";
const BRANCH_MARK = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="7" cy="6" r="2.2"/><circle cx="7" cy="18" r="2.2"/><circle cx="17" cy="8" r="2.2"/><path d="M7 8.2v7.6M17 10.2c0 3.6-10 2-10 5.6"/></svg>';
function makerMark(name) {
  const mark = el("span", "maker"), known = Object.values(AGENTS).find((a) => a.name === name);
  mark.setAttribute("aria-hidden", "true");
  if (name === BRANCH_WORDS.title) { mark.classList.add("known"); mark.innerHTML = BRANCH_MARK; }
  else if (known) { mark.classList.add("known"); mark.innerHTML = known.mark; }
  else { mark.classList.add("farmer"); mark.innerHTML = farmerOf(name, mark); }
  return mark;
}
// A farmer's face for a name, as a small SVG: skin, hair, a hat of its own
// kind and band, a beard or a moustache or none, a shirt and bib. Everything
// is picked from the name's hash, so a person keeps their face; the badge
// takes a soft tint of the ground. No reds or greens that mean a result
const FARM_TINTS = ["#e9e2c9", "#dde6d0", "#d8e3ea", "#eadfe6", "#efe1cf", "#e3e0d4"];
const FARM_SKIN = ["#f6dcc4", "#eec8a4", "#e3ad82", "#d29769", "#c08359", "#ad6f4a"];
const FARM_HAIR = ["#2b211b", "#4a3426", "#6e4a2e", "#a8742f", "#8f8a82", "#d9bd7c"];
const FARM_BANDS = ["#35567d", "#6b4b78", "#a8742f", "#2f4858", "#7b8a3a"];
const FARM_SHIRTS = ["#f1ecdc", "#cfe0e8", "#e5d6a8", "#d8cfe0", "#cfdcc0"];
const FARM_BIBS = ["#3f5f86", "#5b7a3d", "#8a6a2e", "#4a5560"];
// Seeded by the letters and digits of the name alone, so "Sat Naing" and
// "satnaing" (a git name and a login, say) are the same face
function farmerOf(name, mark) {
  const r = mulberry32(hash(String(name).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ""))), pick = (a) => a[Math.floor(r() * a.length)];
  const tint = pick(FARM_TINTS), skin = pick(FARM_SKIN), hair = pick(FARM_HAIR), band = pick(FARM_BANDS), shirt = pick(FARM_SHIRTS), bib = pick(FARM_BIBS);
  const hat = Math.floor(r() * 3), face = Math.floor(r() * 4), bald = r() < 0.12;
  const shade = "rgba(40,28,20,.2)", ink = "#3a2f27", straw = "#e2c46c", strawLit = "#f1dc96", weave = "rgba(140,100,40,.32)";
  mark.style.setProperty("--tint", tint);
  // Brows and eyes keep their contrast with the skin: a brow takes the hair's
  // colour only where that is clearly darker than the skin
  const lum = (c) => (0.299 * parseInt(c.slice(1, 3), 16) + 0.587 * parseInt(c.slice(3, 5), 16) + 0.114 * parseInt(c.slice(5, 7), 16)) / 255;
  const browCol = lum(hair) < lum(skin) - 0.3 ? hair : ink;
  // Shoulders, a collar, the bib and its two buttons
  const body = `<path d="M2 32C2 25.4 8 23 16 23s14 2.4 14 9Z" fill="${shirt}"/><path d="M5 27h22M4 30h24" stroke="rgba(60,50,40,.07)" stroke-width="1"/>`
    + `<rect x="14" y="19.4" width="4" height="4.8" rx="1.3" fill="${skin}"/><path d="M14 21.2h4v1.4H14Z" fill="${shade}"/>`
    + `<path d="M13 23.2 16 26l3-2.8Z" fill="${shirt}" stroke="rgba(60,50,40,.18)" stroke-width=".5" stroke-linejoin="round"/>`
    + `<path d="M10.2 32v-5.4c0-.7.5-1.2 1.2-1.2h9.2c.7 0 1.2.5 1.2 1.2V32Z" fill="${bib}"/><path d="M10.8 25.6 9.2 23M21.2 25.6l1.6-2.6" stroke="${bib}" stroke-width="1.8" stroke-linecap="round"/>`
    + `<circle cx="10.8" cy="26.2" r=".8" fill="${strawLit}"/><circle cx="21.2" cy="26.2" r=".8" fill="${strawLit}"/><path d="M13.4 29.2h5.2" stroke="rgba(0,0,0,.2)" stroke-width=".7" stroke-linecap="round"/>`;
  const behind = bald ? "" : `<path d="M9.2 16C8.6 10.4 11.4 8 16 8s7.4 2.4 6.8 8c-.3 1.4-.9 2.4-1.5 2.8l-.1-4.6H10.8l-.1 4.6c-.6-.4-1.2-1.4-1.5-2.8Z" fill="${hair}"/>`;
  const head = `<circle cx="9.8" cy="16" r="1.5" fill="${skin}"/><circle cx="22.2" cy="16" r="1.5" fill="${skin}"/>`
    + `<ellipse cx="16" cy="15.2" rx="6.1" ry="7" fill="${skin}"/>`;
  const beard = face === 3 ? `<path d="M9.8 16.6c.3 5.6 3.1 7.5 6.2 7.5s5.9-1.9 6.2-7.5c-1 2.3-2.5 3.3-6.2 3.3s-5.2-1-6.2-3.3Z" fill="${hair}"/>` : "";
  const brows = `<path d="M11.9 13.4q1.5-.6 2.9-.1M17.2 13.3q1.4-.5 2.9.1" stroke="${browCol}" stroke-width=".8" fill="none" stroke-linecap="round"/>`;
  const eyes = `<circle cx="13.4" cy="15.2" r="1.05" fill="${ink}"/><circle cx="18.6" cy="15.2" r="1.05" fill="${ink}"/><circle cx="13.7" cy="14.9" r=".34" fill="#fff"/><circle cx="18.9" cy="14.9" r=".34" fill="#fff"/>`
    + `<path d="M15.3 17.1q.7.5 1.4 0" stroke="${shade}" stroke-width=".8" fill="none" stroke-linecap="round"/>`;
  const mouth = face === 3 ? `<path d="M14.6 20.7q1.4.9 2.8 0" stroke="${strawLit}" stroke-width=".9" fill="none" stroke-linecap="round"/>`
    : `<path d="M14 19.2q2 1.7 4 0" stroke="${ink}" stroke-width=".9" fill="none" stroke-linecap="round"/>`;
  const stache = face === 1 || face === 3 ? `<path d="M12.4 18.3q1.7-1.8 3.6-.5 1.9-1.3 3.6.5-1.8 1.3-3.6.5-1.8.8-3.6-.5Z" fill="${hair}"/>` : "";
  const hats = [
    // A wide straw hat: the brim dips at its sides, the crown is a soft dome with its band
    `<g transform="translate(16 12.2) scale(.74) translate(-16 -12.2)">` + `<path d="M3.2 8.6C6 6 10.6 5.6 16 5.6s10 .4 12.8 3C26.6 12 21.6 13.4 16 13.4S5.4 12 3.2 8.6Z" fill="${shade}" opacity=".45" transform="translate(0 .9)"/>`
      + `<path d="M2.6 8.2C5.4 5.6 10.4 5.2 16 5.2s10.6.4 13.4 3C27.2 11.6 21.8 12.8 16 12.8S4.8 11.6 2.6 8.2Z" fill="${straw}"/>`
      + `<path d="M5 8.4c3 1.7 7.4 2.3 11 2.3s8-.6 11-2.3M9 7.6c2.2 1 4.6 1.4 7 1.4s4.8-.4 7-1.4" stroke="${weave}" stroke-width=".55" fill="none"/>`
      + `<path d="M9.4 8.4C9 4.2 11.4 2 16 2s7 2.2 6.6 6.4C20.4 9.6 11.6 9.6 9.4 8.4Z" fill="${strawLit}"/>`
      + `<path d="M9.4 7.2c2.2 1.2 11 1.2 13.2 0l.1 1.5c-2.2 1.3-11.2 1.3-13.4 0Z" fill="${band}"/>`
      + `<path d="M12.4 3.4c-.8 1-1.2 2.2-1.3 3.4M19.6 3.4c.8 1 1.2 2.2 1.3 3.4" stroke="${weave}" stroke-width=".5" fill="none"/>` + `</g>`,
    // A cowboy-style straw hat: a creased crown and a brim rolled up at the sides
    `<g transform="translate(16 12.2) scale(.8) translate(-16 -12.2)">` + `<path d="M4.4 9.6C6.6 6.6 10.8 6 16 6s9.4.6 11.6 3.6C25.6 12.6 21 13 16 13s-9.6-.4-11.6-3.4Z" fill="${shade}" opacity=".45" transform="translate(0 .9)"/>`
      + `<path d="M3.6 7.8C4.4 9.6 5 10.6 6 11.2c2.8 1.4 6 1.6 10 1.6s7.2-.2 10-1.6c1-.6 1.6-1.6 2.4-3.4-1.2.8-2.6 1-3.8.4C22.6 6.8 19.6 6.2 16 6.2s-6.6.6-8.6 2c-1.2.6-2.6.4-3.8-.4Z" fill="${straw}"/>`
      + `<path d="M10.2 8.8C9.8 5 11.4 2.6 14 2.8c1 .1 1.5.7 2 .7s1-.6 2-.7c2.6-.2 4.2 2.2 3.8 6-2.6 1.1-9 1.1-11.6 0Z" fill="${strawLit}"/>`
      + `<path d="M10.2 7.4c2.6 1.1 9 1.1 11.6 0l.1 1.6c-2.6 1.2-9.2 1.2-11.8 0Z" fill="${band}"/><path d="M16 3.5v1.4" stroke="${weave}" stroke-width=".6"/>`
      + `<path d="M6.4 9.2c3 1.5 6.6 2 9.6 2s6.6-.5 9.6-2" stroke="${weave}" stroke-width=".5" fill="none"/>` + `</g>`,
    // A plain cloth sun hat: a soft crown and a short brim, stitched
    `<ellipse cx="16" cy="10.9" rx="9.6" ry="2.7" fill="${shade}" opacity=".4"/><ellipse cx="16" cy="10" rx="9.6" ry="2.7" fill="${band}"/>`
      + `<ellipse cx="16" cy="10" rx="8.4" ry="2" fill="none" stroke="rgba(255,255,255,.3)" stroke-width=".5" stroke-dasharray="1 .9"/>`
      + `<path d="M10.2 9.6C9.8 5.2 12.2 3.4 16 3.4s6.2 1.8 5.8 6.2c-2.2 1-9.4 1-11.6 0Z" fill="${band}"/>`
      + `<path d="M10.2 9.6C9.8 5.2 12.2 3.4 16 3.4s6.2 1.8 5.8 6.2c-2.2 1-9.4 1-11.6 0Z" fill="#fff" opacity=".12"/>`
      + `<path d="M10.1 8.2c2.2 1.1 9.6 1.1 11.8 0" stroke="rgba(0,0,0,.2)" stroke-width=".7" fill="none"/><path d="M12.4 4.8c1-.6 2.2-.9 3.6-.9" stroke="rgba(255,255,255,.3)" stroke-width=".7" fill="none" stroke-linecap="round"/>`,
  ];
  // Cropped to the shoulders and hat, so the face fills the badge
  return `<svg viewBox="2.2 2.4 27.6 27.6" aria-hidden="true">${body}${behind}${head}${beard}${brows}${eyes}${stache}${mouth}${hats[hat]}</svg>`;
}
// Before and after needs the local host (src/visual-history.mjs): a saved
// garden and a builder's preview open the page as it is now
const seeWords = () => (LIVE?.visual ? "See before and after" : "Open the page");
let changesKey = null, changeOpen = null;
let changeLogic = "", logicFilterKey = null;
const hasChanges = () => listedChanges().length > 0;
// The garden is still reading the history (src/garden.mjs) and nothing of it
// is in yet: one line says so, and the list fills in place
// Nor has the first answer come in on a live page: the list stands in grey
// meanwhile, for a few seconds at most
const CHANGES_FIRST_WAIT_MS = 6000;
const awaitsChanges = () => !hasChanges() && (changesHeld.reading || (!changesHeld.loaded && !!LIVE && performance.now() < CHANGES_FIRST_WAIT_MS));
setTimeout(() => { if (!changesHeld.loaded) renderChanges({ fly: false }); }, CHANGES_FIRST_WAIT_MS + 50);

// Open the first time on a wide screen, then as the person left it: kept
// in this browser, and in this page where the browser keeps nothing. An open
// page's own changes (page-history.js) are the same list, filtered: one choice
let changesChoice = null;
function changesWanted() {
  let kept = changesChoice;
  try { kept = localStorage.getItem(CHANGES_KEY) ?? kept; } catch {}
  // Past a phone the list is the shell's left column: there until it is
  // folded away from the bar (shell.js). In a builder's preview it waits
  // folded while the preview is narrow, beside the builder's chat (room.js)
  return kept ? kept === "open" : PREVIEW ? roomy() : !narrow();
}
function chooseChanges(on) {
  changesChoice = on ? "open" : "closed";
  try { localStorage.setItem(CHANGES_KEY, changesChoice); } catch {}
}
function openChanges(on) {
  if (!narrow()) chooseChanges(on);
  openPanel("changesPanel", on);
  renderLatest();
  if (on) changesToFoot();
}
// The list is the tree's: it steps aside while a page is open. Its button
// is there whenever there is a history, one being read, or one that couldn't
// be. fly: move the camera to the room left. place: the panel takes its place
// by the person's kept choice, as at the start, on the first tree and back
// from a page. Without it (changes coming in) the button may appear, and the
// panel neither opens nor closes itself while there is something to list
function showChanges(how) {
  placeChanges(how);
  renderLatest();
}
function placeChanges({ fly = true, place = true } = {}) {
  const any = hasChanges() || awaitsChanges() || !!changesHeld.failed, btn = $("changesToggle");
  const shown = any && (mode === "tree" || (narrow() && !!wholeShown()));
  if (btn.hidden === shown) { btn.hidden = !shown; renderTrail(); }
  // On a phone it is a sheet, opened only by its button. Past a phone it is
  // the column's, on the tree and beside an open page alike (shell.js). Not
  // placed (changes coming in): it stays as it is
  const want = narrow() ? shown && isOpen("changesPanel") : !place ? isOpen("changesPanel") : changesWanted();
  markColumn();
  if (want === isOpen("changesPanel")) return;
  setPanel("changesPanel", want);
  if (want) changesToFoot();
  if (!fly) return;
  measureFree();
  if (mode === "tree" && !userMovedCamera) flyTo(treeView);
}

// A fresh run (the Dev panel's start from zero): the list empties with the
// tree, in its place, and fills as the history is read again
function clearChanges() {
  logicViews.clear();
  logicChoices.clear();
  changeLogic = "";
  logicFilterKey = null;
  $("logicFilter")?.remove();
  changesKey = null;
  changeOpen = null;
  changeFaces.clear();
  changesEmpty();
  renderChanges({ fly: false, place: false });
}

// A change is listed once it has something to show, and as a grey shape
// while it still may (changeState, ready.js): a question always, a dependency
// bump or a change that looks the same never, once the host has looked
// Its pages: by git, those one of its rules or lines is on, and those compared
const changedPages = (c) => [...new Set([...(c.pages ?? []), ...(c.pagesBehind ?? []), ...changedRules(c).flatMap((rule) => rule.pages ?? []), ...Object.values(compared?.pages[c.id] ?? {}).flatMap((at) => Object.keys(at))])];
// What is said of one on no page. By git alone a change in code that pages only
// share names none: which they are, its rules say, and they are read as it is
// compared. Until then that isn't known, and never said as if it were. Nor is
// it where nothing compares it beforehand, or that ended without an answer
const NO_PAGES = "No pages changed", NOT_YET = "Not compared yet", NOT_COMPARED = "Not compared";
function noPages(c) {
  if (changedPages(c).length) return null;
  if (!LIVE?.visual) return NO_PAGES;
  // The newest has looked with the addresses in hand: a journey still to come may find one
  const stop = stopOf(c), ended = compared?.prefetch?.[c.id]?.state;
  if (c.kind === "branch" && changesHeld.branch?.state === "building") return NOT_YET;
  if (!compared || compared.planned?.includes(c.id) || (stop?.newest && stop.state === "building")) return NOT_YET;
  return ["late", "failed"].includes(ended) || (compared.asOpened && ended !== "done") ? NOT_COMPARED : NO_PAGES;
}
// None while a reset waits for its first graph: the ones here went with it
const listedChanges = () => (devWantsGraph() ? [] : allChanges().filter(changeState));
// Those that are there to read, none of them on its way
const settledChanges = () => listedChanges().filter((c) => !changeComing(c));

// ---- As they come in ----
// The list whole, from the stream (receive, live.js) or asked for again. A
// message never opens or closes the panel, and never moves the camera
const CHANGES_WORDS = { reading: "Reading the app’s history…", ready: "Getting your latest changes ready…", again: "Try again" };
const askChanges = () => askJson(LIVE.changesUrl, { cache: "no-store" }, LIVE?.waits?.changes ?? 20000);
// shell: the garden is on a graph with no pages (it has just started, or
// started again) and has read nothing yet: a list with nothing in it then is
// not a history found empty, and the rows in hand stay
function changesReceive(next, shell = false) {
  if (!next || !Array.isArray(next.list)) return;
  if (next.key != null && next.key === changesHeld.key) return;
  // Nor is one with fewer that is still being read (a dev server restarted): those stay until it is
  if (!next.failed && next.list.length < changesHeld.rows.length && (next.reading || (shell && !next.list.length))) {
    changesHeld.reading = !!next.reading;
    drawReading();
    return;
  }
  changesReplace(next);
  renderChanges({ fly: false, place: false });
  // Open on the branch, all its pages or one, and it isn't the one checked out
  // any more: back to the tree, which takes the place of its address
  const on = mode === "replay" ? replay?.change?.id : null;
  if (on?.startsWith("branch:") && !changesHeld.reading && !changeById(on)) { noteAddress(); setMode("tree"); }
  wholeAgain();
  historyMoved();
}
// The history couldn't be read: asked for again, which starts the read
async function historyAgain(button) {
  button.disabled = true;
  try { changesReceive(await askChanges()); }
  catch (error) { console.warn(error); button.disabled = false; }
}
// The line over the first change: the rest are still being read, or why they aren't
function drawReading() {
  const box = $("changesReading"), { failed, reading } = changesHeld;
  const say = failed ? [failed, el("button", "copy mend-b", CHANGES_WORDS.again)] : reading && hasChanges() ? [CHANGES_WORDS.reading] : null;
  const key = JSON.stringify([failed, say?.length]);
  if (box.dataset.says === key) return;
  box.dataset.says = key;
  box.hidden = !say;
  box.classList.toggle("asks", !!failed);
  if (failed) Object.assign(say[1], { type: "button", onclick: () => historyAgain(say[1]) });
  box.replaceChildren(...(say ?? []));
}

// The day a change is under: "Today", "Yesterday", "Tuesday", "Oct 10"
const dayOf = (at) => new Date(at).toDateString();
// The day, at the right of the maker's name on the first change of each (li.dataset.day)
function branchMark(c) {
  const said = el("span", "change-on", [changesHeld.branch.state === "building" ? STOP_WORDS.building : null, BRANCH_WORDS.commits(c.ahead)].filter(Boolean).join(" · "));
  said.title = BRANCH_WORDS.since(c.of);
  return [said];
}
function dayMark(li) {
  if (!li.dataset.day) return [];
  const said = el("span", "change-on", li.dataset.day);
  said.title = new Date(li.dataset.when).toLocaleDateString(undefined, { dateStyle: "long" });
  return [said];
}
// A stop's own: which it is, its day, and where it stands (its number is
// kept on it, never shown). It is
// built, on screen or can't be: said here again whenever that changes, the row as it is
const STOP_WORDS = { live: "Live", latest: "Latest", first: "First", building: "Building", viewing: "Viewing" };
function stopMark(c) {
  const mark = el("button", "change-on stop-on");
  mark.type = "button";
  // The date is the tree's: it goes to that version, from the pages of a change too
  mark.onclick = () => { if (mode !== "tree") toTree(); timeChoose(c.id); };
  mark.dataset.n = String(stopOf(c).n);
  mark.append(el("span", "stop-say"));
  return [mark];
}
function markStops(loading = null) {
  for (const li of $("changesList").children) {
    const mark = li.querySelector(".stop-on"), c = mark && allChanges().find((x) => x.id === li.dataset.id), stop = c && stopOf(c);
    if (!stop) continue;
    // Where no app runs behind the list (a saved file, one that has stopped) the newest is the latest, not live
    const live = stop.newest && !!LIVE && !appDown, on = timeOn() && (timeView ? timeView.id === c.id : stop.newest);
    const why = stop.newest || on ? null : timeBroken.get(c.id) ?? stop.why ?? null, building = !why && !on && (stop.state === "building" || timeBuilding.has(c.id) || loading === c.id);
    const day = dayText(c.at), name = stop.newest ? (live ? STOP_WORDS.live : STOP_WORDS.latest) : stop.first ? STOP_WORDS.first : null;
    const waits = building || (stop.newest && stop.state === "building");
    const words = [name, waits ? STOP_WORDS.building : null, on && !stop.newest ? `${STOP_WORDS.viewing} ${day}` : day].filter(Boolean).join(" · ");
    if (mark.lastChild.textContent !== words) mark.lastChild.textContent = words;
    mark.title = why ?? new Date(c.at).toLocaleDateString(undefined, { dateStyle: "long" });
    for (const [name, is] of [["is-live", live], ["is-on", on], ["is-building", waits], ["is-ready", timeReady.has(c.id) && !on], ["is-broken", !!why]]) mark.classList.toggle(name, is);
    const head = li.querySelector(".change-head");
    if (on) head.setAttribute("aria-current", "true"); else head.removeAttribute("aria-current");
    // Why its version can't be shown, on the card, where a title alone would never be read
    const said = li.querySelector(".change-why");
    if (said?.textContent === (why ?? undefined)) continue;
    said?.remove();
    if (why) li.querySelector(".change-foot").before(el("p", "change-alike change-why", why));
  }
}
function dayText(at, now = new Date()) {
  const d = new Date(at), days = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / DAY);
  if (days < 1) return "Today";
  if (days < 2) return "Yesterday";
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: "long" });
  const day = d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
  // A list runs across years: a day not this year says which
  return d.getFullYear() === now.getFullYear() ? day : `${day} ${d.getFullYear()}`;
}
function setLogicFilter(entries) {
  let filter = $("logicFilter");
  const options = new Map();
  if (LIVE?.logic) {
    for (const entry of entries) for (const item of entry.logic ?? []) options.set(item.id, item.title);
  }
  const key = JSON.stringify([...options]);
  if (logicFilterKey === key) return;
  logicFilterKey = key;
  if (!options.has(changeLogic)) changeLogic = "";
  if (!options.size) { filter?.remove(); return; }
  if (!filter) {
    filter = el("select", "logic-filter");
    filter.id = "logicFilter";
    filter.setAttribute("aria-label", "Filter changes by behaviour");
    filter.onchange = () => { changeLogic = filter.value; renderChanges({ fly: false }); };
    const head = $("changesPanel").querySelector(".panel-head");
    head.insertBefore(filter, head.lastElementChild);
  }
  filter.replaceChildren(...[["", "All changes"], ...options].map(([value, label]) => {
    const option = el("option", null, label);
    option.value = value;
    return option;
  }));
  filter.value = changeLogic;
}
// Changes as a chat, oldest first, each under its day: the rows of both lists.
// fill draws one into its row
function chatRows(changes, fill) {
  const rows = [];
  let day = null, before = null, due = "";
  for (const c of changes) {
    // A new day: its first change names its maker again, with the day beside the name
    if (dayOf(c.at) !== day) {
      day = dayOf(c.at);
      before = null;
      due = dayText(c.at);
    }
    const li = el("li", "change");
    // In a row by the same maker: one name over them all
    li.classList.toggle("follows", c.kind === "commit" && before?.kind === "commit" && makerOf(before) === makerOf(c));
    li.dataset.day = due;
    li.dataset.when = c.at;
    const row = fill(li, c);
    // One still on its way is a grey shape: the day waits for the next
    if (row === li) due = "";
    rows.push(row);
    before = c;
  }
  return rows;
}
let changesDay = null, changesHere = null;
const changesHint = (here) => (LIVE?.visual ? (!here && changesHeld.stops && LIVE.timeUrl ? "Click a change to see its pages before and after, or its date to see the app then." : "Click a change to see its pages before and after.") : !here && changesHeld.stops && LIVE?.timeUrl ? "Click a change to see the app then, and its pages." : "Click a change to see its pages.");
// The open page the list is filtered to, past a phone (there an open page has its own sheet, page-history.js)
// and not while a change is looked through page by page, which is still in the app's list (inChange, whole-change.js)
const changesPage = () => (!narrow() && mode === "replay" && !inChange() ? steppedOn(replay?.target.path) || null : null);
// Over the list while a page is open: which page that is, or which change is
// looked through (inChange, whole-change.js), as text to read
function markPageHere(here) {
  const line = $("pageHere"), code = line.querySelector("code"), whole = !narrow() && inChange(), c = whole && changeById(whole.id);
  const name = here ?? (c ? (c.kind === "prompt" ? c.text : c.label) : "");
  line.hidden = !here && !whole;
  line.classList.toggle("of-change", !!whole);
  const word = line.querySelector("span"), words = whole ? WHOLE_WORDS.line : "In page";
  if (word.textContent !== words) word.textContent = words;
  if (code.textContent !== name) code.textContent = code.title = name;
  if (!line.querySelector(".page-mark")) code.before(pageMark());
}
// Which version an open page is showing, on its list as the app's own list says
// it (markStops): the change open before and after, else the past version the
// tree was at when the page was opened, else the page as it is. The last two
// are on the newest change here that is in that version. { li, words }, or null
function pageVersion() {
  const rows = changesPage() ? [...$("changesList").children].filter((li) => li.classList.contains("change") && li.dataset.when) : [];
  const change = LIVE?.visual ? replay?.change : null;
  if (change) {
    const li = rows.find((row) => row.dataset.id === change.id);
    return li ? { li, words: `${STOP_WORDS.viewing} ${dayText(li.dataset.when)}` } : null;
  }
  const li = rows.findLast((row) => !timeView || Date.parse(row.dataset.when) <= Date.parse(timeView.when));
  if (!li) return null;
  return { li, words: timeView ? `${STOP_WORDS.viewing} ${timeView.label}` : `${LIVE && !appDown ? STOP_WORDS.live : STOP_WORDS.latest} · ${dayText(li.dataset.when)}` };
}
function markPageVersion() {
  // With a change looked through the list is the app's: its marks say
  // where the tree is (markTime), which a card clicked doesn't move
  if (mode !== "replay" || inChange()) return;
  const shown = pageVersion();
  for (const li of $("changesList").children) {
    const on = li === shown?.li, from = li.querySelector(".change-from"), day = from?.querySelector(".change-on:not(.page-on)");
    li.classList.toggle("at-time", on);
    let mark = li.querySelector(".page-on");
    if (day) day.hidden = on;
    if (!on) { mark?.remove(); continue; }
    if (!mark) { mark = el("span", "change-on page-on is-on"); mark.append(el("span", "stop-say")); from.append(mark); }
    if (mark.lastChild.textContent !== shown.words) mark.lastChild.textContent = shown.words;
    mark.title = new Date(li.dataset.when).toLocaleDateString(undefined, { dateStyle: "long" });
  }
}
// The change shown before and after: its card lit
function markChangeShown() {
  markPageVersion();
  const shown = mode === "replay" && LIVE?.visual ? replay?.change : null;
  for (const li of $("changesList").children) {
    const on = !!shown && li.dataset.id === shown.id;
    li.classList.toggle("on", on);
    li.querySelector(".change-picture")?.setAttribute("aria-pressed", String(on));
  }
}
// The open page's, newest first: its whole history once it is read, those of
// the app's own that touched it until then. One with nothing to show on this
// page, no before and after of it among them, isn't in it, unless it is the
// one open now
function pageChanges(path) {
  const read = historyShown?.path === path ? [...pageStory().changes].reverse().map((c) => everyChange().find((x) => x.id === c.id) ?? c) : null;
  return (read ?? everyChange()).filter((c) => changeOnPage(c, path) || (changeState(c) && shownPages(c).includes(path)));
}
function renderChanges({ fly = true, place = true } = {}) {
  const entries = listedChanges();
  setLogicFilter(entries);
  // Beside an open page, the ones that changed that page: the same list, filtered
  const here = changesPage();
  markPageHere(here);
  const list = (here ? pageChanges(here) : entries).filter((c) => !changeLogic || c.logic?.some((item) => item.id === changeLogic));
  changesDay = dayOf(Date.now());
  const soFar = changesSoFar(list);
  const asked = (c) => { const stop = stopOf(c); return stop?.added ? stop.state : ""; };
  const keyOf = (c) => changeComing(c) ? `${c.id}|coming` : `${asked(c)}|${opensNow(c)}|${c.id}|${c.at}|${c.label ?? c.text}|${c.landed ?? ""}|${c.uncommitted ?? ""}|${c.pages ?? ""}|${c.pagesBehind ?? ""}|${c.logic?.map((item) => item.key) ?? ""}|${changedPages(c).map((path) => `${changedPageState(c, path)} ${changedKind(c, path)} ${pageForChange(path)?.label}`)}|${changedLogic(c)}|${noPages(c)}|${changeLogic}|${c.url ?? ""}|${JSON.stringify([changeSaid(c), changedRules(c), visualWords(c), logicWords(c)])}`;
  const keys = new Map(soFar.map((c) => [c, keyOf(c)]));
  // The branch stands after the last, once there is one
  const own = here || changeLogic || !soFar.length || devWantsGraph() ? null : changesHeld.branch?.row ?? null;
  const waits = !here && !!changesHeld.stops?.length && changesHeld.stops.every((stop) => stop.state === "building");
  const none = here ? noStoryWords() : null;
  // Not beside an open page, nor in a list filtered to one behaviour: neither has two changes side by side
  const alone = here || changeLogic || !soFar.length, gaps = new Map(alone ? [] : gapsListed().map((gap) => [gap.older, gap])), found = new Map(alone ? [] : logicListed().map((one) => [one.after, one]));
  const key = [changesDay, changeLogic, ...[...gaps.values()].map(gapSays), ...[...found.values()].map(logicSays), here ?? "", list.length ? "" : none, awaitsChanges(), waits, own ? `${keyOf(own)}|${own.ahead}|${changesHeld.branch.state}` : "", ...keys.values()].join("\n");
  const moved = here !== changesHere;
  changesHere = here;
  if (key !== changesKey) {
    changesKey = key;
    // A card stays open while the list is filtered to a page it isn't on: back on the app's list it is as it was left
    if (!here && own?.id !== changeOpen && !list.some((c) => c.id === changeOpen) && !foundOf(changeOpen)) changeOpen = null;
    $("changesHint").textContent = awaitsChanges() ? CHANGES_WORDS.reading : !soFar.length ? "" : waits || soFar.every(changeComing) ? CHANGES_WORDS.ready : changesHint(!!here);
    const rows = [], last = newestOpen(), line = document.activeElement?.closest?.(".gap-cards > li")?.dataset.id;
    // A row that says the same stays the one on screen, with what is open
    // or in focus in it
    const was = rowsDrawn;
    rowsDrawn = new Map();
    const row = (id, says, make) => {
      const kept = was.get(id), next = kept?.says === says ? kept : { says, li: make() };
      rowsDrawn.set(id, next);
      rows.push(next.li);
    };
    let day = null, before = null, due = "";
    // Still being read: the place of the newest, in grey
    if (awaitsChanges()) for (let i = 0; i < COMING_ROWS; i++) row(`coming:${i}`, "", () => comingRow(`coming:${i}`, i % 2 === 0));
    for (const c of [...soFar].reverse()) {
      // On its way: its shape in grey, and the day waits for the next
      if (changeComing(c)) { row(c.id, "coming", () => comingRow(c.id, c.kind === "prompt")); continue; }
      // A new day: its first change names its maker again, with the day beside the name
      if (dayOf(c.at) !== day) {
        day = dayOf(c.at);
        before = null;
        due = dayText(c.at);
      }
      // In a row by the same maker: one name over them all
      const stop = here ? null : stopOf(c), follows = !stop && c.kind === "commit" && before?.kind === "commit" && makerOf(before) === makerOf(c), on = due;
      due = "";
      row(c.id, `${keys.get(c)}|${follows}|${c === last}|${on}|${!!here}|${stop?.n ?? ""}`, () => {
        const li = el("li", "change");
        // Here in grey a moment ago: it comes in
        li.classList.toggle("arrived", was.get(c.id)?.says === "coming");
        li.dataset.day = on;
        li.dataset.when = c.at;
        li.classList.toggle("follows", follows);
        li.classList.toggle("last", c === last);
        return fillChange(li, c);
      });
      before = c;
      // What stands between it and the next: those whose logic changed, each a card, and the rest folded
      for (let at = c.id, over = null; at;) {
        const gap = gaps.get(at), one = found.get(at);
        if (gap) { row(`gap:${gap.older}`, gapSays(gap), () => gapRow(gap, was.get(`gap:${gap.older}`)?.li)); over = null; }
        const same = !!one && sameMaker(over, one);
        if (one) row(`logic:${one.id}`, `${logicSays(one)}${same}`, () => bareCard(one, "found", same));
        at = one?.id;
        over = one;
      }
    }
    if (own) row(own.id, `${keyOf(own)}|${own.ahead}|${changesHeld.branch.state}`, () => fillChange(el("li", "change branch"), own));
    if (here && !rows.length) row("none", none, () => el("li", "story-say", none));
    keepChangesPlace(() => {
      drawReading();
      placeRows($("changesList"), rows);
    });
    // The line in focus is a card of its own by now: the keyboard goes on from that
    if (line && !$("changesList").contains(document.activeElement)) [...$("changesList").querySelectorAll(".change")].find((li) => li.dataset.id === line)?.querySelector(".change-head").focus({ preventScroll: true });
    // Another page's, or the app's again: from the newest
    if (moved) changesFoot?.to({ again: true });
    renderTimeline();
  } else drawReading();
  markChangeShown();
  markTime();
  renderLastPicture();
  showChanges({ fly, place });
  // The change the address names may be in now (address.js)
  if (hashTarget?.kind === "change") retryHashOpen();
}
let rowsDrawn = new Map();
// The rows in their order, moving none that is in its place
function placeRows(list, rows) {
  const stay = new Set(rows);
  for (const li of [...list.children]) if (!stay.has(li)) li.remove();
  let at = list.firstChild;
  for (const li of rows) {
    if (li === at) at = at.nextSibling;
    else list.insertBefore(li, at);
  }
}
// Changes come in over what is read: at the foot the list stays at its
// foot, and further up the first change in view stays where it is
function keepChangesPlace(draw) {
  const scroller = $("changesList").parentElement, top = scroller.getBoundingClientRect().top;
  const seen = (changesFoot?.at() ?? true) ? null : [...$("changesList").querySelectorAll(".change")].find((li) => li.getBoundingClientRect().bottom > top);
  const id = seen?.dataset.id, y = seen?.getBoundingClientRect().top;
  draw();
  const now = id && [...$("changesList").querySelectorAll(".change")].find((li) => li.dataset.id === id), by = now ? now.getBoundingClientRect().top - y : 0;
  // Only where it moved: setting a scroll, even where it is, stops one still on its way
  if (by) scroller.scrollTop += by;
  changesToFoot();
}
// Midnight: "Today" is yesterday
setInterval(() => { if (changesDay && changesDay !== dayOf(Date.now())) { renderChanges({ fly: false }); renderHistory(); } }, 60e3);
// A list keeps to its foot, the newest, as a chat does, until the person
// scrolls up to read; it goes back once they scroll down to it again.
// to: at the foot, if it keeps to it (again: from now on). leave: it doesn't,
// and for ms it isn't taken back while it scrolls away
function keepFoot(list) {
  const scroller = list.parentElement;
  let at = true, top = null, away = 0, last = 0;
  const put = () => { scroller.scrollTop = scroller.scrollHeight; top = scroller.scrollTop; };
  const to = ({ again = false } = {}) => {
    if (again) at = true;
    if (!at) return;
    put();
    requestAnimationFrame(() => { if (at) put(); });
  };
  // A scroll where the list was put (the panel changing size) is not the
  // person's: only one that moves it says where they are
  scroller.addEventListener("scroll", () => {
    const down = scroller.scrollTop > last;
    last = scroller.scrollTop;
    if (performance.now() < away) return;
    // On its way up from the foot (leave), its first steps are still there,
    // however late a busy page takes them: only a way down leads back to it
    const foot = scroller.scrollHeight - last - scroller.clientHeight < 24;
    if (foot && down) at = true;
    else if (!foot && last !== top) at = false;
  }, { passive: true });
  // The panel grows into place as it opens, and the list as its words
  // settle in their font: the foot follows both
  const follow = new ResizeObserver(() => to());
  follow.observe(scroller);
  follow.observe(list);
  return { to, leave: (ms = 0) => { at = false; away = performance.now() + ms; }, at: () => at };
}
let changesFoot = null;
const changesToFoot = () => changesFoot?.to();

// When, beside the day it is under: "5 min ago" within a day, kept current
// by when.js, else the time alone
function changeTime(c) {
  const recent = Date.now() - Date.parse(c.at) < DAY;
  const time = el("span", recent ? "change-time ago" : "change-time", recent ? agoText(c.at) : new Date(c.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }));
  if (recent) { time.dataset.at = c.at; time.dataset.bare = ""; }
  time.title = changeDate(c);
  return time;
}

// ---- Its two lists ----
// What a change did to pages, and what it did behind them, each counted at the
// card's foot. The card opens its pages before and after wherever it is
// clicked; the count of logic also turns it over to a line each (logicList,
// rule-views.js), and back. A change with one of the two shows that one
const FACE_WORDS = { logic: "Logic", example: "Behaviour", note: "Agent’s note", commit: "See the commit" };
// The two kinds, drawn as a pair: one grid, one line, one part filled. An eye
// for what is seen, and a step that leads one way or another for logic
const VISUAL = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z"/><circle class="full" cx="8" cy="8" r="2"/></svg>';
const LOGIC = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="6" width="4" height="4" rx="1.25"/><rect x="10.5" y="1.75" width="4" height="4" rx="1.25"/><rect class="full" x="10.5" y="10.25" width="4" height="4" rx="1.25"/><path d="M5.5 8H8M10.5 3.75H9.75A1.75 1.75 0 0 0 8 5.5v5a1.75 1.75 0 0 0 1.75 1.75h.75"/></svg>';
const COMMIT = '<svg viewBox="0 0 18 12" aria-hidden="true"><circle cx="9" cy="6" r="3"/><path d="M1 6h5M12 6h5"/></svg>';
const changeFaces = new Map();
// An example that came out the same is no logic change; the list filtered to its behaviour shows it all the same
const hasExample = (c) => changedLogic(c) === "open" || (!!changeLogic && hasLogic(c));
function changeFace(c) {
  const logic = changedRules(c).length > 0 || hasExample(c), both = logic && (visualPages(c).length > 0 || looksNow(c));
  return { both, face: both ? changeFaces.get(c.id) ?? "visual" : logic ? "logic" : "visual" };
}
// Its pages that look different: one that looks the same and only follows
// another rule is a logic change alone
const visualPages = (c) => shownPages(c).filter((path) => !(changedRules(c).length && ruledPage(c, path)));
// Its pages with a logic change on them, and what is left on none of those
// One that looks the same is there for its line alone, whatever that is of
const logicPages = (c) => { const on = new Set(logicRules(c).flatMap((rule) => rule.pages ?? [])); return openPages(c).filter((path) => on.has(path) || ruledPage(c, path)); };
const pagelessRules = (c) => { const on = new Set(openPages(c)); return changedRules(c).filter((rule) => !rule.pages?.some((path) => on.has(path))); };
// "4 visual" once each was seen to look different, "4 pages" while
// the code alone says so; null with none, or none in yet
function visualWords(c) {
  const pages = visualPages(c).filter((path) => changedPageState(c, path) !== "coming"), seen = new Set(LIVE?.visual ? comparedPages(c) : []);
  return !pages.length ? null : pages.every((path) => seen.has(path)) ? `${pages.length} visual` : `${pages.length} ${pages.length === 1 ? "page" : "pages"}`;
}
// Those that could be read, and each example that comes out otherwise. With
// none to count, what the list is of
function logicWords(c) {
  const states = compared?.logic?.states ?? {};
  const n = logicRules(c).filter((rule) => !rule.also && !["sql-unread", "sql-missing"].includes(rule.kind)).length + (hasLogic(c) ? c.logic.filter((item) => states[item.key] === "changed").length : 0);
  return n ? `${n + rulesLeft(c)} logic` : logicRules(c).length ? FACE_WORDS.logic : hasExample(c) ? FACE_WORDS.example : changedRules(c).length ? FACE_WORDS.note : null;
}
function countOf(kind, words, onclick) {
  const count = el(onclick ? "button" : "span", `change-count ${kind}`);
  count.innerHTML = kind === "logic" ? LOGIC : VISUAL;
  count.append(el("span", null, words));
  if (onclick) Object.assign(count, { type: "button", onclick });
  return count;
}
function visualCount(c) {
  const words = visualWords(c);
  // None in yet: the room it will take, in grey
  if (!words) {
    const bar = comingBar("coming-chip", "72px");
    bar.setAttribute("aria-hidden", "true");
    return bar;
  }
  const looks = visualPages(c), names = chipOrder(c).filter((path) => looks.includes(path) && changedPageState(c, path) !== "coming").map((path) => (changedNode(c, path) ?? removedPage(c, path))?.label ?? path);
  const count = countOf("visual", words);
  count.title = `${names.slice(0, 5).join(", ")}${names.length > 5 ? ` and ${names.length - 5} more` : ""}`;
  return count;
}
function logicCount(c, { both, face }) {
  const words = logicWords(c);
  if (!words) return null;
  const count = countOf("logic", words, both ? () => {
    // On a phone the pages would take the list's place, and the card with it
    if (face === "visual" && LIVE?.visual && !narrow() && opensNow(c)) { openChange(c.id, true); openWhole(c); }
    turnChange(c.id, face === "logic" ? "visual" : "logic");
  } : null);
  if (both) { count.classList.add("change-turn"); count.setAttribute("aria-pressed", String(face === "logic")); }
  return count;
}
// When, and in its place while it is pointed at, its commit
function changeWhen(c) {
  const box = el("span", "change-when"), acts = el("span", "change-acts");
  box.append(changeTime(c));
  if (c.url) {
    const see = el("a", "change-act change-see");
    see.innerHTML = COMMIT;
    // Its number, as long as the one over Before and After
    const [hash] = c.url.match(/[0-9a-f]{8}(?=[0-9a-f]*$)/i) ?? [];
    if (hash) see.append(el("code", null, hash));
    Object.assign(see, { href: c.url, target: "_blank", rel: "noopener noreferrer", title: FACE_WORDS.commit });
    see.setAttribute("aria-label", hash ? `${FACE_WORDS.commit} ${hash}` : FACE_WORDS.commit);
    acts.append(see);
  }
  if (acts.children.length) box.append(acts);
  return box;
}
// The card turned over: edge on, the other list is put in, and it comes round
const TURN_MS = 150;
function turnChange(id, to) {
  const card = changeRow(id)?.querySelector(".change-card"), way = to === "logic" ? 1 : -1;
  if (!card || changeFace(changeById(id)).face === to) return;
  changeFaces.set(id, to);
  const at = (deg) => ({ transform: `perspective(1000px) rotateY(${deg}deg)` });
  const swap = () => {
    refillChange(id);
    const now = changeRow(id)?.querySelector(".change-card");
    now?.querySelector(".change-turn")?.focus({ preventScroll: true });
    if (!reduceMotion) now?.animate([at(-90 * way), at(0)], { duration: TURN_MS, easing: "ease-out" });
  };
  if (reduceMotion) swap();
  else card.animate([at(0), at(90 * way)], { duration: TURN_MS, easing: "ease-in", fill: "forwards" }).finished.then(swap, swap);
}

const UNSURE = "Part of a page couldn’t be seen, so a change there may be missing here.";
// On the button of a page the change brought or took away
const CHIP_KIND = { new: "New", gone: "Removed" };
// What a change's buttons stand in over before and after (changedChips,
// visual.js), a line each, in this order
const CHIP_SETS = { visual: "Changed", new: CHIP_KIND.new, gone: CHIP_KIND.gone, logic: FACE_WORDS.logic };
// A page it changed, as a button: a click opens it before and after. logic:
// for what changed behind that page, which the click goes to
function pageChip(c, path, logic = false) {
  const n = changedNode(c, path) ?? (steppedPath(path) ? removedPage(c, path) : null), state = changedPageState(c, path);
  // Its before and after on its way: the room its button will take, in grey
  if (state === "coming") {
    const chip = comingBar("coming-chip", `${64 + (hash(path) % 40)}px`);
    chip.setAttribute("aria-hidden", "true");
    return chip;
  }
  const chip = el(state === "open" ? "button" : "span", "change-chip");
  const name = el("span", "change-chip-name", n?.label ?? path);
  // A page since removed, or renamed: named, with nowhere to go
  if (state !== "open") {
    chip.append(name);
    return chip;
  }
  chip.type = "button";
  chip.dataset.path = path;
  chip.classList.add("plain");
  chip.classList.toggle("logic", logic);
  chip.append(name);
  if (logic) {
    chip.title = `${FACE_WORDS.logic}: ${path}`;
    chip.setAttribute("aria-label", `${n?.label ?? path}: ${FACE_WORDS.logic.toLowerCase()}`);
    chip.onclick = () => { if (chip.hasAttribute("aria-current") && openPages(c).length > 1) openWhole(c); else openChangedLogic(c, path); };
    return chip;
  }
  const kind = changedKind(c, path);
  // Over before and after its line says it, once for them all (changedChips, visual.js)
  if (kind && !LIVE?.visual) chip.append(el("span", "change-chip-kind", CHIP_KIND[kind]));
  chip.title = `${seeWords()}: ${steppedPath(path) ? n?.label : path}`;
  chip.setAttribute("aria-label", `${n?.label ?? path}${kind ? `, ${CHANGED_WORDS.kind[kind].toLowerCase()}` : ""}: ${seeWords().toLowerCase()}`);
  // In the journey open when it is clicked, not when the list was drawn. The one open brings back all of the change's
  chip.onclick = () => {
    if (!changeIsOpen(c, path)) openChangedPage(changedNode(c, path) ?? removedPage(c, path) ?? n, c);
    // From what is behind the page to the page itself
    else if (replay.change.logic) { replay.change.logic = false; changedChipsAgain(); replay.change.frame?.scrollTo({ top: 0 }); }
    else if (openPages(c).length > 1) openWhole(c);
  };
  chip.onpointerenter = () => lightChangedPage(path);
  chip.onpointerleave = () => lightChangedPage(null);
  return chip;
}
// A change's pages in the order its buttons stand in, the same wherever they
// are shown and whichever page is open, so a button keeps its place
function chipOrder(c) {
  // Those that are only named, then those on their way, after those that open
  const named = (path) => ({ open: 0, coming: 2 })[changedPageState(c, path)] ?? 1;
  // Those it changed, those it brought, those it took away: a line each over before and after
  const kinds = (path) => ({ new: 1, gone: 2 })[changedKind(c, path)] ?? 0;
  // Where the pages only say what they all do, one of them stands for it
  const own = new Set(ownPages(c)), first = (path) => Number(!own.has(path));
  return shownPages(c).sort((a, b) => named(a) - named(b) || kinds(a) - kinds(b) || first(a) - first(b));
}

// A page the change took out of the app has no picture of today: its picture is from the version
// just before the change, where the time machine already holds one (a card never starts the
// building of a version)
const goneShots = new Map(), goneWaits = new Map();
function goneShot(c, path) {
  const key = `${c.id}|${path}`;
  if (goneShots.has(key)) return goneShots.get(key);
  if (!LIVE?.timeUrl || !c.id.startsWith("commit:")) return null;
  goneShots.set(key, null);
  // Not in hand yet: asked again while the card stands there, less and less often
  const later = () => setTimeout(() => { goneShots.delete(key); goneWaits.set(key, Math.min(300_000, wait * 2)); renderLastPicture(); }, wait), wait = goneWaits.get(key) ?? 10_000;
  fetch(`${LIVE.timeUrl}?${new URLSearchParams({ at: c.id.slice(7), before: "1", stored: "1" })}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((g) => {
    if (g && !g.taking && timeSeen(g)) for (const r of g.roles) {
      const n = pagesOf(g, r.name).find((p) => p.path === path && p.status === "observed"), src = n && pagePeekShot(n);
      if (src) { goneShots.set(key, { src, label: n.label }); renderLastPicture(); return; }
    }
    later();
  }).catch(later);
  return null;
}
// The last change's first page, as it is now. Today's picture is what the
// newest change left, and no older one: so only there, and never a picture
// taken before the change
// Those that didn't load, until the next graph: put in again at each click,
// one came and went, and its card jumped
let brokenShots = { graph: null, srcs: new Set() };
function lastShot(c) {
  // With a host, not before it has a before and after for that page: a
  // picture that opened nothing would come and go as the host looked
  const path = (LIVE?.visual ? comparedPages(c) : openPages(c))[0], n = path && changedNode(c, path), src = n && pagePeekShot(n);
  const at = n?.evidence?.find((e) => e.screenshot)?.at;
  let shot = src && !(at && Date.parse(at) < Date.parse(c.at)) ? { src, label: n.label } : null;
  if (!shot && path && !n && LIVE?.visual) shot = goneShot(c, path);
  if (brokenShots.graph !== graph) brokenShots = { graph, srcs: new Set() };
  return shot && !brokenShots.srcs.has(shot.src) ? { ...shot, path } : null;
}
let lastImg = null;
function lastPicture(c) {
  const shot = lastShot(c);
  if (!shot) return null;
  // Drawn again on another card, it is the same picture, in already
  const box = el("button", "change-picture"), kept = lastImg?.getAttribute("src") === shot.src && lastImg.complete && lastImg.naturalWidth > 0, img = lastImg = kept ? lastImg : el("img");
  box.type = "button";
  box.dataset.src = shot.src;
  box.setAttribute("aria-label", `${shot.label}: ${seeWords().toLowerCase()}`);
  img.alt = "";
  img.onerror = () => { brokenShots.srcs.add(shot.src); box.remove(); };
  if (!kept) {
    // It comes in with its words, once it is there
    box.classList.add("coming-in");
    img.onload = () => box.classList.remove("coming-in");
    img.src = shot.src;
  }
  box.append(img, el("span", "change-see-both", seeWords()));
  box.onclick = () => { if (LIVE?.visual) pickRow(c); else openChangedPage(changedNode(c, shot.path), c); };
  return box;
}
// The garden took it again, or took it at all
function renderLastPicture() {
  const li = $("changesList").querySelector(".change.last"), c = newestOpen();
  if (!li || !c || changeFace(c).face === "logic") return;
  const was = li.querySelector(".change-picture");
  if (was?.dataset.src === lastShot(c)?.src) return;
  if (was) was.remove();
  const now = lastPicture(c);
  // Over the foot, where fillChange puts it: never in the row of the page buttons
  if (now) li.querySelector(".change-foot").before(now);
  changesToFoot();
}

function fillChange(li, c) {
  const open = changeOpen === c.id, prompt = c.kind === "prompt";
  li.dataset.id = c.id;
  li.classList.toggle("open", open);
  li.classList.toggle("prompt", prompt);
  const head = el("button", "change-head"), still = !opensNow(c);
  // Nothing of it to open, or not yet: it stays in the keyboard's way, and says so
  li.classList.toggle("still", still);
  if (still) head.setAttribute("aria-disabled", "true");
  head.type = "button";
  head.title = changeDate(c);
  head.setAttribute("aria-expanded", String(open));
  head.append(el("span", prompt ? "change-label prompt-words" : "change-label", prompt ? c.text : c.label));
  // One that changed no page says so to a screen reader alone
  const none = noPages(c);
  if (none) head.append(el("span", "sr", `. ${none}`));
  head.onclick = () => pickRow(c);
  li.onclick = (e) => { if (!e.target.closest("button, a, .logic-panel") && !String(getSelection())) pickRow(c); };
  const from = el("p", "change-from"), card = el("div", "change-card");
  from.append(makerMark(makerOf(c)), el("b", null, makerOf(c)), ...(c.kind === "branch" ? branchMark(c) : stopOf(c) && !changesPage() ? stopMark(c) : dayMark(li)));
  const foot = el("div", "change-foot"), picture = li.classList.contains("last") ? lastPicture(c) : null;
  const { both, face } = changeFace(c), logic = face === "logic", example = logic && hasExample(c), runs = example && (open || both);
  const chips = el("div", "change-chips"), pages = visualPages(c).length > 0 || looksNow(c);
  // With no host to show them together, an open card has its pages to open
  if (pages && open && !logic && !LIVE?.visual) chips.append(...chipOrder(c).map((path) => pageChip(c, path)));
  else if (pages) chips.append(visualCount(c));
  const count = logicCount(c, { both, face });
  if (count) {
    chips.append(count);
    // A person asked what it changed on its pages: where that is nothing, its card says so beside the logic
    const stop = stopOf(c);
    if (stop?.added && stop.state !== "building" && !stop.why && !pages) chips.append(el("span", "change-none", none ?? (touchedPages(c).length && !shownPages(c).length ? WHOLE_WORDS.none : unsurePages(c) ? "No visible changes seen" : "No visible changes")));
  }
  // Nothing of it to count: said, where its counts would be (the head
  // says so to a screen reader)
  else if (none) { const said = el("span", "change-none", none); said.setAttribute("aria-hidden", "true"); chips.append(said); }
  // One a person asked for that no version of could be opened: said, where
  // the garden's own say nothing on their card
  else if (stopOf(c)?.added && !stopOf(c).why && !shownPages(c).length && touchedPages(c).length && !changedRules(c).length) chips.append(el("span", "change-none", WHOLE_WORDS.none));
  // A prompt whose pages all look the same: listed all the same, and said
  else if (!touchedPages(c).length && !changedLogic(c) && !changedRules(c).length) chips.append(el("span", "change-none", "No visible changes"));
  foot.append(chips, changeWhen(c));
  if (!prompt) card.append(head);
  const wanted = open ? understoodCard(c) : null;
  if (wanted) card.append(wanted);
  if (picture && !logic) card.append(picture);
  if (logic) card.append(...[logicList(c), runs ? logicPanel(c) : null].filter(Boolean));
  card.append(foot);
  const unsure = open && !logic ? unsureLine(c) : null;
  if (unsure) card.append(unsure);
  li.replaceChildren(...(prompt ? [head] : []), from, card);
  return li;
}
// A row clicked: its card opens, and in the tree's place every page it changed
// before and after (whole-change.js). The one looked through, clicked again, is
// let go of: its card folds and the tree is back. (Not on a phone, where the
// list is over its pages and a click goes back to them.) With no host to compare
// them the tree goes to that change, and clicked again there the card folds.
// A card of logic (gaps.js) opens the same way, before anything is compared
function pickRow(c) {
  if (!opensNow(c)) return;
  if (LIVE?.visual) {
    if (!narrow() && inChange()?.id === c.id) { toTree(); openChange(null); changeRow(c.id)?.querySelector(".change-head").focus(); return; }
    // On a phone its pages take the list's place: with none, what it has is on its card, which opens and folds there
    const stays = narrow() && !shownPages(c).length && !foundOf(c.id) && !stopOf(c)?.added;
    openChange(stays && changeOpen === c.id ? null : c.id, true);
    if (!stays) openWhole(c);
    return;
  }
  const there = !stopOf(c) || changesPage() || !timeOn() || timeAt(c.id);
  openChange(there && changeOpen === c.id ? null : c.id, true);
  if (!there) timeChoose(c.id);
}
// One open at a time. One open already stays as it is drawn
function openChange(id, focus = false) {
  const was = changeOpen;
  changeOpen = id;
  if (was !== id) for (const x of [was, id]) if (x) refillChange(x);
  if (focus) changeRow(id ?? was)?.querySelector(".change-head").focus();
}
const changeRow = (id) => [...$("changesList").children].find((x) => x.dataset.id === id);
function refillChange(id) {
  const c = changeById(id), li = changeRow(id);
  if (!c || !li || li.classList.contains("found")) return;
  fillChange(li, c);
  markStops();
  markChangeShown();
}

// Pages that look the same are left out without a word. One that couldn't be
// seen whole may hide a change: said, once the card is open
const unsureLine = (c) => (unsurePages(c) ? el("p", "change-alike", UNSURE) : null);

// A page the change touched, as one journey has it: the open journey's own,
// else the first journey that has the page
let pagesForChange = { graph: null, role: null, at: new Map() };
function pageForChange(path) {
  if (pagesForChange.graph !== graph || pagesForChange.role !== role) {
    const at = new Map(), order = [role, ...journeyOrder(graph.roles).map((r) => r.name)].reverse();
    const byRole = new Map(order.map((name) => [name, []]));
    for (const name of byRole.keys()) byRole.get(name).push(...pagesOf(graph, name));
    for (const name of new Set(order)) for (const n of byRole.get(name)) at.set(n.path, n);
    for (const n of byRole.get(role) ?? []) at.set(n.path, n);
    pagesForChange = { graph, role, at };
  }
  return pagesForChange.at.get(path) ?? null;
}
// Hovering a page in the list lights its node, in a person's view
function lightChangedPage(path) {
  if (mode !== "tree" || !model || model.empty) return;
  const n = path ? model.branches.find((b) => b.page.path === path && !b.page.absent && b.page.role === role) : null;
  setHotSection(n ?? null);
}
// within: come to from the change itself, one of its pages after another
function openChangedPage(n, change, logic = false, within = mode === "replay" && replay?.change?.id === change.id) {
  lightChangedPage(null);
  if (narrow()) openPanel("changesPanel", false);
  if (n.role && n.role !== role) setRole(n.role);
  choose(n.id, LIVE?.visual ? { change: { id: change.id, path: n.path, role: n.role, within, ...(logic ? { logic } : {}) }, ...(n.removed ? { page: n } : {}) } : {});
}

// A page's logic changes: over its two pictures, gone to
function openChangedLogic(c, path) {
  if (!changeIsOpen(c, path)) { openChangedPage(changedNode(c, path) ?? removedPage(c, path), c, true); return; }
  replay.change.logic = true;
  changedChipsAgain();
  showLogic(replay.change.frame);
}

// The list over the box for the next prompt (send.js)
function setupCompose() {
  changesFoot = keepFoot($("changesList"));
  changesToFoot();
  setupSend();
  setupAllow();
}
