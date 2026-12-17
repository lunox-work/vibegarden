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

function renderHeadline() {
  const line = $("headLine");
  line.textContent = "";
  const sep = () => el("span", "sep", " · ");
  // A live garden still growing says what it is doing first
  if (liveNotice) line.append(el("span", "n notice", liveNotice), sep());
  // and no count while it has none yet: "0 pages" under "Reading the code…"
  // would read as an empty app
  if (liveStage) line.append(el("span", "n growing", liveStage), sep());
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

