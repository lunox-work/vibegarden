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
  if (timeView) { if (graph.taking) add(el("span", "n growing", "Opening this version…")); else if (graph.whyNot) add(el("span", "n notice", graph.whyNot)); }
  else if (liveStage) add(el("span", "n growing", laneSetup() ?? liveStage));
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
  renderWallLine();
}
renderHeadline();


// The pages of the journey shown that are still shut once every way in was
// tried (walledOff, pending.js), counted for a signed-in user on a line of
// their own beside the footer's, never while the garden is still finding its
// way in: a press opens the first, its frame saying why and holding what
// there is to press
function renderWallLine() {
  const line = $("wallLine");
  const r = graph.roles.find((x) => x.name === role);
  // The bar past a phone has room for one line: what the garden is doing
  const busy = !narrow() && !!$("headLine").querySelector(".growing");
  const walled = r && r.name !== "guest" && !busy && !tapeQuiet(r) ? pagesOf(graph, r.name).filter(walledOff) : [];
  const key = walled.length ? JSON.stringify([r.name, walled.length, walled[0].id]) : "";
  if (line.dataset.key === key) return;
  line.dataset.key = key;
  line.replaceChildren();
  line.hidden = !walled.length;
  if (!walled.length) return;
  const first = walled.find((n) => !n.path.includes(":")) ?? walled[0];
  const b = el("button", "wall-count");
  b.type = "button";
  // "10 pages" over "need a sign-in" where it takes two lines (viewer.css)
  const words = el("span"), [, pages, need] = /^(.*?) (need.*)$/.exec(WALL_WORDS.count(walled.length));
  words.append(el("span", null, pages), " ", el("span", null, need));
  b.append(words);
  b.title = WALL_WORDS.countTitle(journeyUser(r));
  b.insertAdjacentHTML("afterbegin", '<svg viewBox="0 0 10 13" width="10" height="13" aria-hidden="true"><path d="M3 6.2V4.2a2 2 0 0 1 4 0v2" fill="none" stroke="var(--shackle)" stroke-width="1.4" stroke-linecap="round"/><rect x="1" y="5.6" width="8" height="6.6" rx="1.8" fill="var(--tape)"/></svg>');
  b.addEventListener("click", (e) => { e.stopPropagation(); choose(first.id); });
  line.append(b);
}
