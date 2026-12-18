// ---------- Headline -----------------------------------------------------------------------------
// The footer says what the garden is doing while it grows, then how many
// pages it drew
// What the footer counts, worked out again for each new graph: a page in
// two journeys is one page
let pageCount = 0;
function deriveHeadline() {
  pageCount = new Set(graph.nodes.filter((n) => n.type === "page").map((n) => n.path)).size;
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
  const sep = () => el("span", "sep", " · ");
  // A live garden still growing says what it is doing first
  if (liveNotice) line.append(el("span", "n notice", liveNotice), sep());
  // and no count while it has none yet: "0 pages" under "Reading the code…"
  // would read as an empty app
  if (liveStage) line.append(el("span", "n growing", laneSetup() ?? liveStage), sep());
  if (pageCount || !liveStage) line.append(el("span", "n", plural(pageCount, "page")));
  else line.lastChild?.remove();
  if (graph.source?.guessed) line.append(sep(), el("span", "n guessed", "Pages guessed from paths in the code"));
  // The scan ended before the app's last file (src/routes/files.mjs)
  if (graph.source?.fileLimit) line.append(sep(), el("span", "n guessed", `Stopped at ${graph.source.fileLimit.toLocaleString("en-US")} files, so pages may be missing`));
  // A setting the picture browser left out, named in full on hover
  const unused = graph.settingProblems ?? [];
  if (unused.length) {
    const n = el("span", "n guessed", plural(unused.length, "setting") + " not used");
    n.title = unused.map((p) => `Setting not used: ${p}`).join("\n");
    line.append(sep(), n);
  }
}
renderHeadline();

