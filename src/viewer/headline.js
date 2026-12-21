// ---------- Headline -----------------------------------------------------------------------------
// The footer says what the garden is doing while it grows, and what it is
// unsure of; no count of pages
// What the footer counts, worked out again for each new graph: a page in
// two journeys is one page
let pageCount = 0;
function deriveHeadline() {
  pageCount = new Set(pageNodes(graph).map((n) => n.path)).size;
}
deriveHeadline();

// A journey's turn before its first picture: what the garden is at, where
// the graph says, in place of a count that stands at "0 of 8". The host's own
// word for it first (role.filling.step), else the demo login being made
const SETUP_WORDS = { demo: (user) => `Making a demo login for ${user}…` };
function laneSetup() {
  const r = liveTaking?.role ? graph.roles.find((x) => x.name === liveTaking.role) : null;
  if (!r || liveTaking.done > 0 || r.filling?.state !== "taking") return null;
  if (typeof r.filling.step === "string" && r.filling.step.trim()) return r.filling.step.trim();
  return r.demo?.state === "trying" || r.demo?.state === "making" ? SETUP_WORDS.demo(journeyUser(r)) : null;
}
// In a builder's preview its sharing notice is a small tag, with the whole
// sentence on hover and for a screen reader (room.js)
function noticeNode(words) {
  const n = el("span", "n notice");
  if (!PREVIEW || !/^Anyone with this preview link/.test(words)) { n.textContent = words; return n; }
  n.classList.add("shared");
  n.title = words;
  n.append(el("span", "", ROOM_WORDS.shared), el("span", "sr", ` (${words})`));
  return n;
}
function renderHeadline() {
  const line = $("headLine");
  line.textContent = "";
  // Each thing the line says stands after a dot, but the first. There is no
  // page count: it said little, and the tree shows the pages
  const add = (...nodes) => { if (line.firstChild) line.append(el("span", "sep", " · ")); line.append(...nodes); };
  // A live garden still growing says what it is doing first
  if (liveNotice) add(noticeNode(liveNotice));
  if (liveStage) add(el("span", "n growing", laneSetup() ?? liveStage));
  if (graph.source?.guessed) add(el("span", "n guessed", "Pages guessed from paths in the code"));
  // The scan ended before the app's last file (src/routes/files.mjs)
  if (graph.source?.fileLimit) add(el("span", "n guessed", `Stopped at ${graph.source.fileLimit.toLocaleString("en-US")} files, so pages may be missing`));
  // A setting the picture browser left out, named in full on hover
  const unused = graph.settingProblems ?? [];
  if (unused.length) {
    const n = el("span", "n guessed", plural(unused.length, "setting") + " not used");
    n.title = unused.map((p) => `Setting not used: ${p}`).join("\n");
    add(n);
  }
}
renderHeadline();

