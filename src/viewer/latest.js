// ---------- The last change, as a message under the Changes button -------------------------------
// While Changes is closed on the tree, a message hangs from its button: who
// made the newest change, when, and the pages it changed by name, or its own
// words where no page of it opens.
// A click opens the change on its page, before and after. Once seen it is
// one quiet line, until a newer change comes in
// (docs/specs/2026-12-16-see-changes-design.md)
const SEEN_KEY = "vibegarden:changes-seen";
let seenChange = null;
try { seenChange = localStorage.getItem(SEEN_KEY); } catch {}
// The newest change with something to open, none on its way; and the newest
// that can be opened, it alone where no newer one changed how a page looks,
// as far as is known: today's picture is what that one left
const lastListed = () => settledChanges().find((c) => openPages(c).length || changedLogic(c) === "open" || changedRules(c).length || c.kind === "prompt") ?? null;
const newestOpen = () => { const c = allChanges().find((x) => changedPages(x).some((path) => !["same", "gone"].includes(changedPageState(x, path)) && !ruledPage(x, path))); return c && openPages(c).length ? c : null; };
function markChangesSeen() {
  const c = lastListed();
  if (!c || c.id === seenChange) return;
  seenChange = c.id;
  try { localStorage.setItem(SEEN_KEY, c.id); } catch {}
}
// How many changes came in since the last one seen. None to count from (a
// first visit, another app on this address): the newest alone is new
function newChanges() {
  const list = settledChanges();
  const at = list.findIndex((c) => c.id === seenChange);
  return at < 0 ? Math.min(1, list.length) : at;
}

let latestKey = null;
// The message and the button's count, as the panel, the mode and the
// history stand
function renderLatest() {
  if (isOpen("changesPanel")) markChangesSeen();
  const box = $("lastChange"), c = lastListed(), fresh = newChanges();
  const on = !!c && mode === "tree" && !$("changesToggle").hidden && !isOpen("changesPanel");
  const count = $("changesNew");
  const counted = count.hidden ? 0 : Number(count.firstChild.textContent), say = fresh < 2 ? 0 : fresh;
  if (say !== counted) {
    count.hidden = !say;
    count.firstChild.textContent = String(say);
    // The button's width moves what stands beside it
    placeLead();
  }
  const was = box.hidden;
  box.hidden = !on;
  // The ask for a sign-in keeps clear of it (tapePlace, tape.js): placed
  // again once the message is there, gone, or another size
  const moved = () => requestAnimationFrame(() => positionTapes());
  if (!on) { if (!was) moved(); return; }
  const key = `${c.id}|${c.at}|${openPages(c).map((path) => [path, changedKind(c, path)])}|${fresh > 0}|${role}`;
  if (key === latestKey) { if (was) moved(); return; }
  latestKey = key;
  box.classList.toggle("quiet", !fresh);
  box.replaceChildren(...latestParts(c, !fresh));
  moved();
}
function latestParts(c, quiet) {
  const paths = openPages(c), first = paths.length ? changedNode(c, paths[0]) ?? removedPage(c, paths[0]) : null;
  // The whole message is one button, under the pages' own
  const open = el("button", "last-open");
  open.type = "button";
  open.onclick = () => openLatest(c, paths[0]);
  const ago = el("span", "ago", agoText(c.at));
  ago.dataset.at = c.at;
  ago.dataset.bare = "";
  // No page of it opens: its own words, and a click shows it in the list
  if (!paths.length) {
    const words = c.kind === "prompt" ? c.text : c.label;
    open.setAttribute("aria-label", `Show in Changes: ${words}`);
    const say = el("p", "last-say last-words", quiet ? makerOf(c) : words);
    // When, before the words: a long one is cut at its end
    if (quiet) { say.append(el("span", "mid", " · "), ago, el("span", "mid", " · "), words); return [open, say]; }
    const top = el("p", "last-top");
    top.append(el("b", null, makerOf(c)), ago);
    return [open, makerMark(makerOf(c)), top, say, latestFold()];
  }
  open.setAttribute("aria-label", `${seeWords()}: ${first?.label ?? paths[0]}`);
  const kinds = new Set(paths.map((path) => changedKind(c, path))), did = kinds.size > 1 ? "Edited" : { new: "Added", gone: "Removed" }[[...kinds][0]] ?? "Edited";
  const say = el("p", "last-say", quiet ? `${makerOf(c)} ${did.toLowerCase()} ` : `${did} `);
  const named = paths.length > 2 ? paths.slice(0, 1) : paths;
  named.forEach((path, i) => {
    if (i) say.append(" and ");
    const page = el("button", "last-page", pageForChange(path)?.label ?? (steppedPath(path) ? steppedLabel(c, path) : path));
    page.type = "button";
    page.onclick = () => openLatest(c, path);
    page.onpointerenter = () => lightChangedPage(path);
    page.onpointerleave = () => lightChangedPage(null);
    say.append(page);
  });
  if (paths.length > named.length) {
    const more = el("button", "last-page", `${paths.length - named.length} more pages`);
    more.type = "button";
    more.onclick = () => { openChange(c.id); openChanges(true); $("changesList").querySelector(".change.open .change-head")?.focus(); };
    say.append(" and ", more);
  }
  if (quiet) {
    say.append(el("span", "mid", " · "), ago);
    return [open, say];
  }
  const top = el("p", "last-top");
  top.append(el("b", null, makerOf(c)), ago);
  const hint = el("p", "last-hint", seeWords());
  hint.setAttribute("aria-hidden", "true");
  return [open, makerMark(makerOf(c)), top, say, hint, latestFold()];
}
function latestFold() {
  const fold = el("button", "last-fold", "×");
  fold.type = "button";
  fold.title = "Fold";
  fold.setAttribute("aria-label", "Fold the last change");
  fold.onclick = () => { markChangesSeen(); renderLatest(); $("lastChange").querySelector(".last-open")?.focus(); };
  return fold;
}
function openLatest(c, path) {
  markChangesSeen();
  const n = path ? changedNode(c, path) ?? removedPage(c, path) : null;
  if (n) openChangedPage(n, c);
  else { openChange(c.id); openChanges(true); }
}
