// ---------- Changes: the app's history down the left of the tree ----------------------------------
// The app's changes (src/changes.mjs, held in ready.js as they come in): every
// prompt typed to the coding agent, and the commits no prompt explains, as
// a chat under its days: oldest at the top, the newest at the foot over a
// box to type the next prompt in. A prompt is the person's bubble; what was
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
const makerOf = (c) => (c.kind === "prompt" ? AGENTS[c.agent]?.name : c.by) ?? "Someone";
function makerMark(name) {
  const mark = el("span", "maker"), known = Object.values(AGENTS).find((a) => a.name === name);
  mark.setAttribute("aria-hidden", "true");
  if (known) { mark.classList.add("known"); mark.innerHTML = known.mark; }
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
  if (on) { changesToFoot(); wantOlder(); }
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
  const any = hasChanges() || awaitsChanges() || !!changesHeld.failed || comparingOlder(), btn = $("changesToggle");
  const shown = any && mode === "tree";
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
  olderTurn++; catchTurn++;
  older = null;
  changesShown = CHANGES_PAGE;
  changesEmpty();
  renderChanges({ fly: false, place: false });
}

// A change is listed once it has something to show, and as a grey shape
// while it still may (changeState, ready.js): a question always, a dependency
// bump or a change that looks the same never, once the host has looked
// Its pages: by git, those one of its rules or lines is on, and those compared
const changedPages = (c) => [...new Set([...(c.pages ?? []), ...(c.pagesBehind ?? []), ...changedRules(c).flatMap((rule) => rule.pages ?? []), ...Object.values(compared?.pages[c.id] ?? {}).flatMap((at) => Object.keys(at))])];
// None while a reset waits for its first graph: the ones here went with it
const listedChanges = () => (devWantsGraph() ? [] : allChanges().filter(changeState));
// Those that are there to read, none of them on its way
const settledChanges = () => listedChanges().filter((c) => !changeComing(c));

// ---- As they come in ----
// The newest, from the stream (receive, live.js) or asked for again. The rows
// in hand stay; where older pages are held under a head that moved, they are
// read again quietly and swapped in. A message never opens or closes the
// panel, and never moves the camera
const CHANGES_PAGE = 100;
const CHANGES_WORDS = { reading: "Reading the app’s history…", comparing: (found) => `Comparing older changes… ${found} of ${CHANGES_SOUGHT} found`, ready: "Getting your latest changes ready…", loading: "Loading history…", late: "That took too long. Try again.", again: "Try again" };
const askChanges = (query = null) => askJson(`${LIVE.changesUrl}${query ? `?${new URLSearchParams(query)}` : ""}`, { cache: "no-store" }, LIVE?.waits?.changes ?? 20000);
// shell: the garden is on a graph with no pages (it has just started, or
// started again) and has read nothing yet: a list with nothing in it then is
// not a history found empty, and the rows in hand stay
function changesReceive(next, shell = false) {
  if (!next || !Array.isArray(next.list)) return;
  if (shell && !next.list.length && !next.failed && changesHeld.rows.length) return;
  const same = next.key != null && next.key === changesHeld.key;
  if (!same) {
    const held = changesMerge(next);
    renderChanges({ fly: false, place: false });
    historyMoved();
    // Nothing older in hand: nothing of an earlier head is still to come
    if (!held) catchTurn++;
  }
  changesAgainNow();
}
// What waited on the garden is asked again: older rows from before the head
// moved, and a page it couldn't give while it read the history
let changesAsked = 0;
function changesAgainNow() {
  if (changesHeld.stale) catchUpChanges();
  else if (older === "reading") { older = null; olderChanges(); }
}
// The same on any word from the garden, a few seconds apart: the answer may
// be ready though the newest changes, and so their message, stayed the same
function changesNudge() {
  if ((changesHeld.stale || older === "reading") && performance.now() - changesAsked > 4000) changesAgainNow();
}
// Older rows under a head that moved: read again from the head's last as far
// back as they went, then swapped in as one. Until then every row stays
let catchTurn = 0, catching = false;
async function catchUpChanges() {
  const head = changesHeld.head, want = changesHeld.rows.length - head.length, tail = changesHeld.tail;
  if (!LIVE?.changesUrl || !head.length) return;
  const turn = ++catchTurn;
  olderTurn++;
  if (older === "asking") older = null;
  catching = true;
  changesAsked = performance.now();
  try {
    // An id the garden no longer has (404): once more from the head's last
    for (let tries = 0; tries < 2; tries++) {
      const got = [];
      let before = head.at(-1), more = true;
      try {
        while (more && got.length < want && !got.some((c) => c.id === tail)) {
          const page = await askChanges({ before, n: CHANGES_PAGE });
          if (turn !== catchTurn) return;
          // Not read that far yet: asked again when the garden next speaks
          if (page.reading) return;
          got.push(...page.list);
          more = !!page.more && page.list.length > 0;
          before = page.list.at(-1)?.id;
        }
        changesSwap(got, more);
        renderChanges({ fly: false, place: false });
        return;
      } catch (error) {
        if (turn !== catchTurn) return;
        if (error.status !== 404) { console.warn(error); return; }
      }
    }
  } finally {
    if (turn === catchTurn) { catching = false; drawOlder(); wantOlder(); }
  }
}
// ---- Older ones, a page at a time ----
// How many rows are drawn: a long history (a saved garden carries it whole)
// is drawn a page at a time too, as the list is read back
let changesShown = CHANGES_PAGE;
// null; "asking"; "reading", the garden hasn't read that far; "late", the
// answer didn't come
let older = null, olderTurn = 0;
const LOAD_FILL_MS = 4000, LOAD_FILL_HOLD_MS = 450;
async function olderChanges() {
  const before = changesHeld.tail;
  if (!LIVE?.changesUrl || !changesHeld.more || !before || older === "asking" || catching) return;
  const turn = ++olderTurn;
  older = "asking";
  changesAsked = performance.now();
  // A page opening on a list too short to fill the panel asks for older
  // rows at once: the list waits for them (a moment at most) rather than
  // showing a gap and "Loading history…" that the older rows then jump into
  const body = $("changesList").parentElement;
  if (performance.now() < LOAD_FILL_MS && body.clientHeight && body.scrollHeight <= body.clientHeight + 1) {
    body.classList.add("filling");
    setTimeout(() => body.classList.remove("filling"), LOAD_FILL_HOLD_MS);
  }
  drawOlder();
  try {
    const page = await askChanges({ before, n: CHANGES_PAGE });
    if (turn !== olderTurn) return;
    if (page.reading) older = "reading";
    else {
      older = null;
      changesAdd(page);
      changesShown += page.list.length;
    }
  } catch (error) {
    if (turn !== olderTurn) return;
    console.warn(error);
    // The row it was asked from is no longer in the history: the older rows
    // are read again from the head's last, and stay until they are
    if (error.status === 404 && changesHeld.rows.length > changesHeld.head.length) { older = null; changesHeld.stale = true; catchUpChanges(); return; }
    // The newest themselves have moved, and their message is on its way:
    // asked again when it comes
    older = error.status === 404 ? "reading" : "late";
  }
  renderChanges({ fly: false, place: false });
  body.classList.remove("filling");
}
// The history couldn't be read: asked for again, which starts the read
async function historyAgain(button) {
  button.disabled = true;
  try { changesReceive(await askChanges()); }
  catch (error) { console.warn(error); button.disabled = false; }
}
// Near the oldest row drawn: more of what is in hand, else the next page.
// Not before the list has been put at its foot (setupCompose), where it
// starts. A list that doesn't fill the panel is near its oldest row from
// the first: older ones are asked for at once, a page at a time, until it
// does or there are none, with nothing scrolled
function wantOlder() {
  if (!changesFoot || !isOpen("changesPanel") || mode !== "tree" || changesHeld.failed) return;
  const scroller = $("changesList").parentElement;
  if (!scroller.clientHeight || scroller.scrollTop > 320) return;
  if (listedChanges().length > changesShown) { changesShown += CHANGES_PAGE; renderChanges({ fly: false, place: false }); }
  else if (older === null) olderChanges();
}
// The garden goes on comparing further back while fewer than this many of
// the changes show something (SHOWN in src/visual-history.mjs)
const CHANGES_SOUGHT = 10;
// Those listed that show something, a prompt always, as the garden counts them
const changesFound = () => listedChanges().filter((c) => changeState(c) === "open").length;
// The garden is still comparing further back for changes that show
// something (comparisons.going): the list says so, and how many it has
const comparingOlder = () => !!LIVE?.visual && !!compared?.going && changesHeld.rows.length > 0 && !changesHeld.failed && changesFound() < CHANGES_SOUGHT;
// The line over the oldest change drawn: what is on its way, or why it isn't
function drawOlder() {
  const box = $("changesOlder"), { failed, reading } = changesHeld;
  const act = (words, run) => { const b = el("button", "copy mend-b", words); b.type = "button"; b.onclick = () => run(b); return b; };
  const say = failed ? [failed, act(CHANGES_WORDS.again, historyAgain)]
    : older === "late" ? [act(CHANGES_WORDS.late, () => { older = null; olderChanges(); })]
    : older === "reading" || (reading && hasChanges()) ? [CHANGES_WORDS.reading]
    // Over a page of older ones being fetched too, so the line doesn't flicker
    : comparingOlder() ? [CHANGES_WORDS.comparing(Math.min(changesFound(), CHANGES_SOUGHT))]
    // Only while a page of older ones is being fetched: with older changes
    // to come and nothing asked, the scroll does the work and nothing is said
    : older === "asking" && hasChanges() ? [CHANGES_WORDS.loading] : null;
  const key = JSON.stringify([failed, older, say?.length, say?.[0]?.textContent ?? say?.[0]]);
  if (box.dataset.says === key) return;
  box.dataset.says = key;
  box.hidden = !say;
  box.classList.toggle("asks", !!failed || older === "late");
  box.replaceChildren(...(say ?? []));
}

// The day a change is under: "Today", "Yesterday", "Tuesday", "Oct 10"
const dayOf = (at) => new Date(at).toDateString();
// The day, at the right of the maker's name on the first change of each (li.dataset.day)
// A day is a button: the app as that day's last commit left it (time.js)
function dayMark(li, live = false) {
  if (!li.dataset.day) return [];
  // No garden to ask for another day (a saved file), or nothing committed by then: the day, as words
  if (!live && !(LIVE?.timeUrl && dayCommit(li.dataset.when))) { const said = el("span", "change-on", li.dataset.day); said.title = new Date(li.dataset.when).toLocaleDateString(undefined, { dateStyle: "long" }); return [said]; }
  // The newest day while the app answers: one pill, "● Live · Nov 28"
  const b = el("button", live ? "change-on is-live" : "change-on", live ? `Live · ${li.dataset.day}` : li.dataset.day);
  b.type = "button";
  b.dataset.when = li.dataset.when;
  b.dataset.text = b.textContent;
  b.title = b.dataset.title = live ? "Back to the app as it is now" : timeTitle(li.dataset.when);
  // Live is where the garden already is: it does nothing there, and brings back the day left from a past one
  b.onclick = live ? () => { if (timeView || timeWant) timeChoose(li.dataset.when); } : () => timeChoose(li.dataset.when);
  return [b];
}
// The newest change is the app as it runs now: while the app answers, a
// "Live" mark, before the day, or at the foot where the row has no name over it
function liveMark(li) {
  if (!li.classList.contains("last") || !LIVE?.frame || appDown) return null;
  const b = el("button", "live-mark", "Live");
  b.type = "button";
  b.title = "Back to the app as it is now";
  b.onclick = () => timeLive();
  return b;
}
function dayText(at, now = new Date()) {
  const d = new Date(at), days = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / DAY);
  if (days < 1) return "Today";
  if (days < 2) return "Yesterday";
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: "long" });
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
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
const CHANGES_NONE_HERE = "No changes to this page yet.";
// The open page the list is filtered to, past a phone (there an open page has its own sheet, page-history.js)
const changesPage = () => (!narrow() && mode === "replay" ? replay?.target.path ?? null : null);
// The change shown before and after: its card and this page's button on it lit
function markChangeShown() {
  const shown = mode === "replay" && LIVE?.visual ? replay?.change : null;
  for (const li of $("changesList").children) {
    const on = !!shown && li.dataset.id === shown.id;
    li.classList.toggle("on", on);
    for (const chip of li.querySelectorAll(".change-chip[data-path]")) {
      if (on && chip.dataset.path === shown.path) chip.setAttribute("aria-current", "true"); else chip.removeAttribute("aria-current");
    }
  }
}
function renderChanges({ fly = true, place = true } = {}) {
  const entries = listedChanges();
  setLogicFilter(entries);
  // Beside an open page, the ones that changed that page: the same list, filtered
  const here = changesPage();
  const list = (changeLogic ? entries.filter((c) => c.logic?.some((item) => item.id === changeLogic)) : entries).filter((c) => !here || shownPages(c).includes(here));
  changesDay = dayOf(Date.now());
  const { rows: soFar, older: moreComing } = changesSoFar(list.slice(0, changesShown));
  const keyOf = (c) => changeComing(c) ? `${c.id}|coming` : `${c.id}|${c.at}|${c.label ?? c.text}|${c.landed ?? ""}|${c.uncommitted ?? ""}|${c.pages ?? ""}|${c.pagesBehind ?? ""}|${c.logic?.map((item) => item.key) ?? ""}|${changedPages(c).map((path) => `${changedPageState(c, path)} ${changedKind(c, path)} ${pageForChange(path)?.label} ${changedPageState(c, path) === "none" ? noneWhy(c, path) : ""}`)}|${changedLogic(c)}|${JSON.stringify([changeSaid(c), changedRules(c)])}`;
  const keys = new Map(soFar.map((c) => [c, keyOf(c)]));
  const key = [changesDay, changeLogic, here ?? "", awaitsChanges(), moreComing, ...keys.values()].join("\n");
  const moved = here !== changesHere;
  changesHere = here;
  if (key !== changesKey) {
    changesKey = key;
    // A card stays open while the list is filtered to a page it isn't on: back on the app's list it is as it was left
    if (!here && !list.some((c) => c.id === changeOpen)) changeOpen = null;
    $("changesHint").textContent = awaitsChanges() ? CHANGES_WORDS.reading : !soFar.length ? "" : soFar.every(changeComing) ? CHANGES_WORDS.ready : LIVE?.visual ? "Click a page to see it before and after." : "Click a page to open it.";
    const rows = [], last = newestOpen();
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
      const follows = c.kind === "commit" && before?.kind === "commit" && makerOf(before) === makerOf(c), on = due;
      due = "";
      row(c.id, `${keys.get(c)}|${follows}|${c === last}|${on}|${!!on && !!dayCommit(c.at)}|${here ?? ""}|${c === last && !!LIVE?.frame && !appDown}`, () => {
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
    }
    if (here && !rows.length) row("none", CHANGES_NONE_HERE, () => el("li", "story-say", CHANGES_NONE_HERE));
    keepChangesPlace(() => {
      drawOlder();
      placeRows($("changesList"), rows);
    });
    // Another page's, or the app's again: from the newest
    if (moved) changesFoot?.to({ again: true });
    renderTimeline();
  } else drawOlder();
  markChangeShown();
  markTime();
  renderLastPicture();
  showChanges({ fly, place });
  wantOlder();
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
// Older changes come in over what is read: at the foot the list stays at its
// foot, and further up the first change in view stays where it is
function keepChangesPlace(draw) {
  const scroller = $("changesList").parentElement, top = scroller.getBoundingClientRect().top;
  const seen = (changesFoot?.at() ?? true) ? null : [...$("changesList").querySelectorAll(".change")].find((li) => li.getBoundingClientRect().bottom > top);
  const id = seen?.dataset.id, y = seen?.getBoundingClientRect().top;
  draw();
  const now = id && changeRow(id), by = now ? now.getBoundingClientRect().top - y : 0;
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
  let at = true, top = null, away = 0;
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
    // On its way elsewhere (leave), its first steps are still at the foot
    if (scroller.scrollTop === top || performance.now() < away) return;
    at = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 24;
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

const CHIPS = 3;
// Of a page whose versions can't be opened, in the open card and on its name
const noBothFor = (paths, why) => `No before and after for ${paths.length > 3 ? `${paths.length} pages` : paths.map((path) => pageForChange(path)?.label ?? path).join(", ").replace(/, ([^,]*)$/, " and $1")}${why ? `: ${why}` : "."}`;
const noBothWords = (c, path) => noBothFor([path], noneWhy(c, path));
// At rest on the card of a change with a page that has none: one line, with
// why, where a hover's title alone would never be read. One reason for the
// whole change, or for every such page, is said once
function noBothLine(c) {
  const paths = nonePages(c);
  if (!paths.length) return null;
  const whys = new Set(paths.map((path) => noneWhy(c, path) ?? ""));
  const [why] = whys;
  const words = wholeWhy(c) || (paths.length > 1 && whys.size === 1 && why && paths.length === shownPages(c).length) ? `No before and after: ${why || wholeWhy(c)}` : paths.length > 1 && whys.size === 1 && why ? noBothFor(paths, why) : paths.length > 1 && whys.size > 1 ? `${noBothWords(c, paths[0])} ${paths.length - 1} more ${paths.length === 2 ? "page has" : "pages have"} none.` : paths.length > 1 ? `No before and after for ${paths.length} pages.` : noBothWords(c, paths[0]);
  return el("p", "change-alike change-no-both", words);
}
const UNSURE = "Some of it couldn’t be seen, so a change there may be missing here.";
// On the button of a page the change brought or took away
const CHIP_KIND = { new: "New", gone: "Removed" };
// A page it changed, as a button: a click opens it before and after
const SPLIT = '<svg viewBox="0 0 16 12" aria-hidden="true"><rect x=".75" y=".75" width="14.5" height="10.5" rx="2"/><path d="M8 .75h5.25a2 2 0 0 1 2 2v6.5a2 2 0 0 1-2 2H8z"/></svg>';
function pageChip(c, path) {
  const n = changedNode(c, path), state = changedPageState(c, path);
  // Its before and after on its way: the room its button will take, in grey
  if (state === "coming") {
    const chip = comingBar("coming-chip", `${64 + (hash(path) % 40)}px`);
    chip.setAttribute("aria-hidden", "true");
    return chip;
  }
  const chip = el(state === "open" ? "button" : "span", "change-chip");
  const name = el("span", "change-chip-name", n?.label ?? path);
  // A page since removed, or renamed, or one with no before and after:
  // named, with nowhere to go
  if (state !== "open") {
    chip.append(name);
    if (state === "none") chip.title = noBothWords(c, path);
    return chip;
  }
  chip.type = "button";
  chip.dataset.path = path;
  if (LIVE?.visual) chip.innerHTML = SPLIT;
  else chip.classList.add("plain");
  chip.append(name);
  const kind = changedKind(c, path);
  if (kind) chip.append(el("span", "change-chip-kind", CHIP_KIND[kind]));
  chip.title = `${seeWords()}: ${path}`;
  chip.setAttribute("aria-label", `${n?.label ?? path}${kind ? `, ${CHANGED_WORDS.kind[kind].toLowerCase()}` : ""}: ${seeWords().toLowerCase()}`);
  // In the journey open when it is clicked, not when the list was drawn
  chip.onclick = () => openChangedPage(changedNode(c, path) ?? removedPage(c, path) ?? n, c);
  chip.onpointerenter = () => lightChangedPage(path);
  chip.onpointerleave = () => lightChangedPage(null);
  return chip;
}
function pageChips(c, open) {
  // Those that are only named, then those on their way, after those that open
  const named = (path) => ({ open: 0, coming: 2 })[changedPageState(c, path)] ?? 1;
  // Where the pages only say what they all do, one of them stands for it
  const own = new Set(ownPages(c)), first = (path) => Number(!own.has(path)), box = el("div", "change-chips");
  // Beside an open page, that page's button first
  const here = changesPage(), there = (path) => Number(path !== here);
  const paths = shownPages(c).sort((a, b) => there(a) - there(b) || named(a) - named(b) || first(a) - first(b)), most = Math.min(CHIPS, Math.max(1, own.size));
  const shown = open || paths.length <= (own.size === paths.length ? CHIPS + 1 : 1) ? paths : paths.slice(0, most);
  for (const path of shown) box.append(pageChip(c, path));
  if (shown.length < paths.length) {
    const more = el("button", "change-chip change-more", `${paths.length - shown.length} more ${paths.length - shown.length === 1 ? "page" : "pages"}`);
    more.type = "button";
    more.onclick = () => openChange(c.id, true);
    box.append(more);
  }
  return box;
}

// One with no page to open, and an example that comes out otherwise
function logicChip(c) {
  const chip = el("button", "change-chip plain", "Behaviour");
  chip.type = "button";
  chip.onclick = () => openChange(c.id, true);
  return chip;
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
function lastPicture(c) {
  // With a host, not before it has a before and after for that page: a
  // picture that opened nothing would come and go as the host looked
  const path = (LIVE?.visual ? comparedPages(c) : openPages(c))[0], n = path && changedNode(c, path), src = n && pagePeekShot(n);
  const at = n?.evidence?.find((e) => e.screenshot)?.at;
  let shot = src && !(at && Date.parse(at) < Date.parse(c.at)) ? { src, label: n.label } : null;
  if (!shot && path && !n && LIVE?.visual) shot = goneShot(c, path);
  if (!shot) return null;
  const box = el("button", "change-picture"), img = el("img");
  box.type = "button";
  box.dataset.src = shot.src;
  box.setAttribute("aria-label", `${shot.label}: ${seeWords().toLowerCase()}`);
  img.alt = "";
  img.decoding = "async";
  img.src = shot.src;
  img.onerror = () => box.remove();
  box.append(img, el("span", "change-see-both", seeWords()));
  box.onclick = () => openChangedPage(changedNode(c, path) ?? removedPage(c, path) ?? n, c);
  return box;
}
// The garden took it again, or took it at all
function renderLastPicture() {
  const li = $("changesList").querySelector(".change.last"), c = newestOpen();
  if (!li || !c) return;
  const was = li.querySelector(".change-picture"), now = lastPicture(c);
  if (was?.dataset.src === now?.dataset.src) return;
  if (was) was.remove();
  // Over the foot, where fillChange puts it: never in the row of the page buttons
  if (now) li.querySelector(".change-foot").before(now);
  changesToFoot();
}

function fillChange(li, c) {
  const open = changeOpen === c.id, prompt = c.kind === "prompt";
  li.dataset.id = c.id;
  li.classList.toggle("open", open);
  li.classList.toggle("prompt", prompt);
  const head = el("button", "change-head");
  head.type = "button";
  head.title = changeDate(c);
  head.setAttribute("aria-expanded", String(open));
  head.append(el("span", prompt ? "change-label prompt-words" : "change-label", prompt ? c.text : c.label));
  // One that changed no page says so to a screen reader alone
  if (!changedPages(c).length) head.append(el("span", "sr", ". No pages changed"));
  head.onclick = () => openChange(open ? null : c.id, true);
  const from = el("p", "change-from"), card = el("div", "change-card");
  const live = liveMark(li);
  const merged = !!live && !li.classList.contains("follows") && !!li.dataset.day;
  from.append(makerMark(makerOf(c)), el("b", null, makerOf(c)), ...(live && !li.classList.contains("follows") && !merged ? [live] : []), ...dayMark(li, merged));
  const foot = el("div", "change-foot"), picture = li.classList.contains("last") ? lastPicture(c) : null;
  // One whose only change is in a rule no page reaches has no button. One no
  // page of which opens, and an example that comes out otherwise: Behaviour
  const chips = shownPages(c).length ? pageChips(c, open) : el("div", "change-chips");
  if (!openPages(c).length && changedLogic(c) === "open") chips.prepend(logicChip(c));
  // Nothing of it is on a page: said, where its buttons would be (the head
  // says so to a screen reader)
  else if (!changedPages(c).length) { const none = el("span", "change-none", "No pages changed"); none.setAttribute("aria-hidden", "true"); chips.append(none); }
  // A prompt whose pages all look the same: listed all the same, and said
  else if (!shownPages(c).length && !changedLogic(c) && !changedRules(c).length) chips.append(el("span", "change-none", "No visible changes"));
  foot.append(chips, ...(live && li.classList.contains("follows") ? [live] : []), changeTime(c));
  if (!prompt) card.append(head);
  const said = open ? null : saidAtRest(c);
  if (said) card.append(said);
  const rule = open ? null : rulesInCard(c, false);
  if (rule) card.append(rule);
  if (picture) card.append(picture);
  const noBoth = open ? null : noBothLine(c);
  if (noBoth) card.append(noBoth);
  card.append(foot);
  if (open) card.append(changeBody(c));
  li.replaceChildren(...(prompt ? [head] : []), from, card);
  return li;
}
// One open at a time
function openChange(id, focus = false) {
  const was = changeOpen;
  changeOpen = id;
  for (const x of new Set([was, id])) if (x) refillChange(x);
  if (focus) changeRow(id ?? was)?.querySelector(".change-head").focus();
}
const changeRow = (id) => [...$("changesList").children].find((x) => x.dataset.id === id);
function refillChange(id) {
  const c = allChanges().find((x) => x.id === id), li = changeRow(id);
  if (c && li) fillChange(li, c);
}

// The rest: its commit, the files with their lines, the code behind
function changeBody(c) {
  const body = el("div", "change-body");
  const shas = c.kind === "prompt" ? c.landed ?? [] : [c.id.slice("commit:".length)];
  const line = [...shas.map((sha) => `commit ${sha.slice(0, 7)}`), !shas.length || c.uncommitted ? "Not committed yet" : null].filter(Boolean).join(" · ");
  const who = el("p", "change-who", line);
  if (c.url) {
    const see = el("a", "change-see", "See the commit");
    see.href = c.url;
    see.target = "_blank";
    see.rel = "noopener noreferrer";
    who.append(el("span", "mid", "·"), see);
  }
  body.append(who);
  const said = saidInFull(c);
  if (said) body.append(said);
  // An example that was run is stronger than a rule that was read
  if (hasLogic(c)) body.append(logicPanel(c));
  const rules = rulesInCard(c, true);
  if (rules) body.append(rules);
  const shares = changedPages(c).map((path) => c.byPage?.[path] ?? {});
  const paths = [...new Set(shares.flatMap((s) => s.files ?? []))];
  if (paths.length) {
    body.append(el("p", "eyebrow change-eyebrow", "In the code"));
    const files = el("ul", "change-files");
    for (const file of paths) {
      const row = c.files.find((f) => f.path === file), item = el("li");
      const code = el("code");
      file.split("/").forEach((bit, i, all) => { code.append(bit + (i < all.length - 1 ? "/" : "")); if (i < all.length - 1) code.append(el("wbr")); });
      item.append(code);
      if (row) {
        const lines = el("span", "change-lines");
        lines.append(el("span", null, `+${row.added} −${row.removed}`), el("span", "sr", `${row.added} lines added, ${row.removed} removed`));
        lines.firstChild.setAttribute("aria-hidden", "true");
        item.append(lines);
      }
      files.append(item);
    }
    body.append(files);
  }
  // The pages that use what changed and have no before and after
  const alike = alikePages(c).length;
  if (alike) body.append(el("p", "change-alike", `${alike} ${alike === 1 ? "page uses" : "pages use"} this code and ${alike === 1 ? "shows" : "show"} no visible change.${unsurePages(c) ? ` ${UNSURE}` : ""}`));
  // One reason for the whole change is said once, not for each of its pages
  if (wholeWhy(c) && nonePages(c).length > 1) body.append(el("p", "change-alike", `No before and after: ${wholeWhy(c)}`));
  // and one that several share, once for them
  else {
    const byWhy = new Map();
    for (const path of nonePages(c)) { const why = noneWhy(c, path) ?? ""; byWhy.set(why, [...byWhy.get(why) ?? [], path]); }
    for (const [why, paths] of byWhy) body.append(el("p", "change-alike", noBothFor(paths, why)));
  }
  // Each part once, however many of the pages use it; none where the lines
  // above say what each did, with its pages
  const uses = new Set(shares.flatMap((s, i) => (s.parts ?? []).map((p) => behindUses({ through: p }).replace(/^This page/, shares.length > 1 ? pageForChange(changedPages(c)[i])?.label ?? changedPages(c)[i] : "This page"))));
  if (uses.size && !changedRules(c).some((rule) => isBehindLine(rule) || isSqlLine(rule))) {
    body.append(el("p", "eyebrow change-eyebrow", "Code behind it"));
    for (const words of uses) body.append(el("p", "when-file behind-uses", words));
  }
  return body;
}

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
function openChangedPage(n, change) {
  lightChangedPage(null);
  if (narrow()) openPanel("changesPanel", false);
  if (n.role && n.role !== role) setRole(n.role);
  choose(n.id, LIVE?.visual ? { change: { id: change.id, path: n.path, role: n.role }, ...(n.removed ? { page: n } : {}) } : {});
}

// The box for the next prompt, at the foot of the list. Sending is not
// built yet: Send stays blocked and says so
function setupCompose() {
  changesFoot = keepFoot($("changesList"));
  changesToFoot();
  // Read back to the oldest drawn: older ones come in
  const scroller = $("changesList").parentElement;
  scroller.addEventListener("scroll", wantOlder, { passive: true });
  // A list too short to scroll: older ones at once, and again as the panel
  // opens or changes size
  new ResizeObserver(() => wantOlder()).observe(scroller);
  wantOlder();
  const form = $("changesCompose"), box = $("changesPrompt"), soon = $("changesSoon");
  const fit = () => { box.style.height = "auto"; box.style.height = `${Math.min(box.scrollHeight, 140)}px`; };
  box.addEventListener("input", fit);
  box.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    soon.classList.remove("said");
    void soon.offsetWidth;
    soon.classList.add("said");
  });
}
