// ---------- Headline -----------------------------------------------------------------------------
// The footer says what the garden is doing while it grows, and what it is
// unsure of; no count of pages, but for those still behind a sign-in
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
function renderHeadline() {
  const line = $("headLine");
  line.textContent = "";
  // Each thing the line says stands after a dot, but the first. There is no
  // page count: it said little, and the tree shows the pages
  const add = (...nodes) => { if (line.firstChild) line.append(el("span", "sep", " · ")); line.append(...nodes); };
  // A live garden still growing says what it is doing first
  if (liveNotice) add(el("span", "n notice", liveNotice));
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
  // The pages of the journey shown that are still shut once every way in
  // was tried (walledOff, pending.js), counted for a signed-in user, never
  // while the garden is still finding its way in: a press opens the first,
  // its frame saying why and holding what there is to press
  const r = graph.roles.find((x) => x.name === role);
  const walled = r && r.name !== "guest" && !tapeQuiet(r) ? pagesOf(graph, r.name).filter(walledOff) : [];
  if (walled.length) {
    const first = walled.find((n) => !n.path.includes(":")) ?? walled[0];
    const b = el("button", "n wall-count", WALL_WORDS.count(walled.length));
    b.insertAdjacentHTML("afterbegin", '<svg viewBox="0 0 10 13" width="10" height="13" aria-hidden="true"><path d="M3 6.2V4.2a2 2 0 0 1 4 0v2" fill="none" stroke="var(--shackle)" stroke-width="1.4" stroke-linecap="round"/><rect x="1" y="5.6" width="8" height="6.6" rx="1.8" fill="var(--tape)"/></svg>');
    b.type = "button";
    b.title = WALL_WORDS.countTitle(journeyUser(r));
    b.addEventListener("click", (e) => { e.stopPropagation(); choose(first.id); });
    add(b);
  }
}
renderHeadline();

