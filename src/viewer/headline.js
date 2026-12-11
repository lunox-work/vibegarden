// ---------- Headline -----------------------------------------------------------------------------
// The footer counts changes and results across every journey.
// Its counts open short lists, and each row opens its test.
const roleName = (name) => { const r = graph.roles.find((x) => x.name === name); return r?.label ?? roleLabel(r ?? { name }); };
// What the footer counts, worked out again for each new graph
let allTests, brokenTests, pendingTests, manyJourneys, headlineChanges, changeTests;
function deriveHeadline() {
  allTests = graph.nodes.filter((n) => n.type === "test");
  brokenTests = allTests.filter((n) => n.status === "failed");
  pendingTests = allTests.filter(isPending);
  manyJourneys = graph.roles.length > 1;
  headlineChanges = graph.changes ?? [];
  const byId = new Map(allTests.map((node) => [node.id, node]));
  const byKey = new Map(allTests.map((node) => [`${node.role}:${node.test}`, node]));
  changeTests = new Map(Object.keys(CHANGE_TEXT).map((kind) => [
    kind, headlineChanges.filter((change) => change.kind === kind)
      .map((change) => byId.get(change.nodeId) ?? byKey.get(change.key ?? `${change.role}:${change.id}`)).filter(Boolean),
  ]));
}
deriveHeadline();

// Opens a test from anywhere, switching journeys or enabling its result as needed
function openTest(n) {
  closeHeadList();
  const hidden = !model?.byId?.has(n.id);
  if (hidden) markFilter(new Set([...filter, filterFor(n)]));
  if (n.role !== role || hidden) setRole(n.role);
  choose(n.id);
}

// /vibegarden/#open=<node id> opens that test's replay (or that page), as
// a row in a footer list does: the bubble on the app's pages links here. A
// live page may not have the node until a later snapshot brings it, so the
// id waits for applyGraph (live.js); an id the graph never has changes nothing
let hashTarget = null;
function openFromHash() {
  const m = /^#open=(.+)$/.exec(location.hash);
  if (!m) return;
  try { hashTarget = decodeURIComponent(m[1]); } catch { return; }
  retryHashOpen();
}
function retryHashOpen() {
  const n = hashTarget && graph.nodes.find((x) => x.id === hashTarget);
  if (!n) return;
  hashTarget = null;
  if (n.type === "test") { openTest(n); return; }
  closeHeadList();
  if (n.role && n.role !== role) setRole(n.role);
  choose(n.id);
}
addEventListener("hashchange", openFromHash);
function renderHeadline() {
  const line = $("headLine");
  line.textContent = "";
  const works = allTests.filter((n) => n.status === "passed").length;
  const count = (n, text, cls, which) => {
    if (!n) return el("span", "n " + cls, text);
    const b = el("button", "n " + cls, text);
    b.type = "button";
    b.setAttribute("aria-expanded", "false");
    b.setAttribute("aria-controls", "headList");
    b.dataset.list = which;
    b.onclick = (e) => { e.stopPropagation(); toggleHeadList(which, b); };
    return b;
  };
  const sep = () => el("span", "sep", " · ");
  // A live garden still growing says what it is doing first
  if (liveNotice) line.append(el("span", "n notice", liveNotice), sep());
  if (liveStage) line.append(el("span", "n growing", liveStage), sep());
  if (graph.run?.full === false) {
    line.append(count(1, "Only part of the app ran, so nothing was compared", "partial", "partial"));
  } else if (graph.run?.comparedWith != null) {
    const changed = [...changeTests].filter(([, tests]) => tests.length);
    for (const [kind, tests] of changed) {
      if (line.hasChildNodes()) line.append(sep());
      const n = tests.length;
      const text = kind === "check-changed" ? (n === 1 ? "1 check changed" : `${n} checks changed`) : `${n} ${kind}`;
      line.append(count(n, text, kind, kind));
    }
    line.append(changed.length ? " since your last prompt" : headlineChanges.length ? "Tests changed since your last prompt" : "Nothing changed since your last prompt");
  } else {
    // The Sitemap's toggles count just the open journey; this line, every journey
    line.append(el("span", "n", plural(allTests.length, "test") + (manyJourneys ? ` in ${graph.roles.length} journeys` : "")), sep(),
      el("span", "n works", `${works} work${works === 1 ? "s" : ""}`));
  }
  line.append(sep(), count(brokenTests.length, `${brokenTests.length} broken`, "broken", "broken"), sep(),
    count(pendingTests.length, `${pendingTests.length} pending`, "pending", "pending"));
  // After a compared run the totals say they are the whole app's, as the
  // toggles in the Sitemap say theirs are one journey's
  if (manyJourneys && graph.run?.comparedWith != null && graph.run?.full !== false) line.append(el("span", "scope", ` in ${graph.roles.length} journeys`));
  $("filterScope").hidden = !manyJourneys;
  if (graph.source?.guessed) line.append(sep(), el("span", "n guessed", "Pages guessed from paths in the code"));
  const unplaced = graph.repoTests?.unplaced.length ?? 0;
  if (unplaced) line.append(sep(), el("span", "n unplaced", unplaced === 1 ? "1 test isn't tied to a page" : `${unplaced} tests aren't tied to a page`));
}

// The short list above the footer: broken tests one per row, or pending
// tests grouped by page with one Copy for your agent for all
let headListOf = null, headListButton = null;
function toggleHeadList(which, button) {
  if (headListOf === which) { closeHeadList(); return; }
  const box = $("headList");
  box.textContent = "";
  const rowFor = (n, sub) => {
    const b = el("button", "hl-row");
    b.type = "button";
    b.dataset.id = n.id;
    b.append(el("i", "g " + n.status), el("span", null, testName(n)));
    if (sub) b.append(el("small", null, sub));
    b.onclick = () => openTest(n);
    return b;
  };
  const pageName = (n) => graph.nodes.find((p) => p.id === n.page)?.label ?? n.path;
  if (which === "partial") {
    box.append(el("h3", null, "Why only part ran"), el("p", "head-reason", graph.run.reason || "Some tests didn’t run."));
  } else if (which === "changes") {
    box.append(el("h3", null, "Changes"));
    if (recordedChanges === null) box.append(el("p", "head-empty", "Couldn't read the changes. Try again in a moment."));
    else if (!recordedChanges.length) box.append(el("p", "head-empty", "No changes recorded yet. Ask your coding agent for a change."));
    for (const c of recordedChanges ?? []) {
      const a = el("a", "hl-row");
      a.href = new URL(`change/${encodeURIComponent(c.id)}`, new URL(LIVE.status, location.href)).href;
      a.append(el("i", "g " + changeGlyph(c)), el("span", null, c.name), el("small", "long", changeLine(c)));
      box.append(a);
    }
  } else if (changeTests.has(which)) {
    box.append(el("h3", null, CHANGE_TEXT[which]));
    for (const n of changeTests.get(which)) box.append(rowFor(n, `${pageName(n)}${manyJourneys ? ` · ${roleName(n.role)}` : ""}`));
  } else if (which === "broken") {
    box.append(el("h3", null, plural(brokenTests.length, "broken test")));
    for (const n of brokenTests) box.append(rowFor(n, `${pageName(n)}${manyJourneys ? ` · ${roleName(n.role)}` : ""}`));
  } else {
    const top = el("div", "hl-top");
    top.append(el("h3", null, plural(pendingTests.length, "pending test")), copyButton(() => pendingListPrompt(promptCtx, pendingTests)));
    box.append(top);
    const groups = new Map();
    for (const n of pendingTests) { const k = `${n.role} ${n.page}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(n); }
    for (const group of groups.values()) {
      box.append(el("h4", null, `${pageName(group[0])}${manyJourneys ? ` · ${roleName(group[0].role)}` : ""}`));
      for (const n of group) box.append(rowFor(n, n.status === "missing" ? "Not written yet" : "Didn’t run"));
    }
  }
  headListOf = which;
  headListButton = button;
  box.setAttribute("aria-label", which === "partial" ? "Why only part ran" : which === "changes" ? "Changes" : changeTests.has(which) ? CHANGE_TEXT[which] : "Tests");
  box.hidden = false;
  for (const b of document.querySelectorAll("#headLine [data-list], #changesOpen")) b.setAttribute("aria-expanded", String(b === button));
}
function closeHeadList(restoreFocus = false) {
  if (!headListOf) return;
  if (restoreFocus) headListButton?.focus();
  headListOf = null;
  headListButton = null;
  $("headList").hidden = true;
  for (const b of document.querySelectorAll("#headLine [data-list], #changesOpen")) b.setAttribute("aria-expanded", "false");
}
addEventListener("pointerdown", (e) => { if (headListOf && !e.target.closest("#headList,#headLine,#changesOpen")) closeHeadList(); });
addEventListener("keydown", (e) => { if (e.key === "Escape" && headListOf) { e.stopPropagation(); closeHeadList(true); } }, true);
renderHeadline();

// Changes: the changes recorded before and after on this app, newest
// first, from the live host's status file (a saved report has none). Read
// again each time the list opens; null when it couldn't be read
let recordedChanges = [];
const SIDE_WORD = { passed: "Works", failed: "Broken" };
const sideWord = (side) => (side.complete === false ? "incomplete" : SIDE_WORD[side.status] ?? "incomplete");
function changeLine(c) {
  const before = `Before: ${sideWord(c.before)}`;
  if (!c.after) return c.before.complete === false ? before : `${before} · waiting for its after side`;
  return `${before} · After: ${sideWord(c.after)}`;
}
const changeGlyph = (c) => (!c.after ? "missing" : c.after.complete === false ? "not-run" : c.after.status);
if (LIVE?.status) {
  const open = $("changesOpen");
  open.hidden = false;
  open.onclick = async (e) => {
    e.stopPropagation();
    if (headListOf === "changes") { closeHeadList(); return; }
    try {
      const answer = await fetch(LIVE.status, { cache: "no-store" });
      if (!answer.ok) throw new Error(String(answer.status));
      recordedChanges = (await answer.json()).changes ?? [];
    } catch { recordedChanges = null; }
    toggleHeadList("changes", open);
  };
}
