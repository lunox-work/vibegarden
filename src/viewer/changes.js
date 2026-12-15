// ---------- Changes: the app's history down the left of the tree ----------------------------------
// graph.changes (src/changes.mjs, built by the garden after the tree): every
// prompt typed to the coding agent, and the commits no prompt explains, as
// a chat: oldest at the top, the newest at the foot over a box to type the
// next prompt in. A prompt is the person's bubble, and under it the agent's
// mark with what its reply changed, or that it changed nothing; a commit is
// its label over its host's mark. One opens to the pages it changed; a page
// under it to what it did on the page and in the code behind it
// (docs/specs/2026-12-14-changes-design.md). The list draws nothing on the
// tree: hovering a page lights its node, as hovering its label does
const CHANGES_KEY = "vibegarden:changes";
// Who a prompt was typed to, by its agent (prompts[].agent): its mark, in
// its own colour, beside the prompt. Claude Code's is Claude's spark
const AGENTS = {
  "claude-code": { name: "Claude Code", mark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#D97757" d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z"/></svg>' },
};
// A commit's mark: GitHub's where the repository lives there, else git's
const HOSTS = {
  github: { name: "GitHub", mark: '<svg viewBox="0 0 98 96" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" clip-rule="evenodd" d="M48.854 0C21.839 0 0 22 0 49.217c0 21.756 13.993 40.172 33.405 46.69 2.427.49 3.316-1.059 3.316-2.362 0-1.141-.08-5.052-.08-9.127-13.59 2.934-16.42-5.867-16.42-5.867-2.184-5.704-5.42-7.17-5.42-7.17-4.448-3.015.324-3.015.324-3.015 4.934.326 7.523 5.052 7.523 5.052 4.367 7.496 11.404 5.378 14.235 4.074.404-3.178 1.699-5.378 3.074-6.6-10.839-1.141-22.243-5.378-22.243-24.283 0-5.378 1.94-9.778 5.014-13.2-.485-1.222-2.184-6.275.486-13.038 0 0 4.125-1.304 13.426 5.052a46.97 46.97 0 0 1 12.214-1.63c4.125 0 8.33.571 12.213 1.63 9.302-6.356 13.427-5.052 13.427-5.052 2.67 6.763.97 11.816.485 13.038 3.155 3.422 5.015 7.822 5.015 13.2 0 18.905-11.404 23.06-22.324 24.283 1.78 1.548 3.316 4.481 3.316 9.126 0 6.6-.08 11.897-.08 13.526 0 1.304.89 2.853 3.316 2.364 19.412-6.52 33.405-24.935 33.405-46.691C97.707 22 75.788 0 48.854 0z"/></svg>' },
  git: { name: "Git", mark: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1 8h4.25M10.75 8H15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="8" r="2.75" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>' },
};
const hostOf = (c) => (/^https:\/\/github\.com\//.test(c.url ?? "") ? "github" : "git");
let changesKey = null, changeOpen = null, changePageOpen = null;
let changeBehavior = "", behaviorFilterKey = null;
const hasChanges = () => listedChanges().length > 0;

// Open the first time on a wide screen, then as the person left it: kept
// in this browser, and in this page where the browser keeps nothing
let changesChoice = null;
function changesWanted() {
  let kept = changesChoice;
  try { kept = localStorage.getItem(CHANGES_KEY) ?? kept; } catch {}
  return kept ? kept === "open" : !medium();
}
function openChanges(on) {
  if (!narrow()) {
    changesChoice = on ? "open" : "closed";
    try { localStorage.setItem(CHANGES_KEY, changesChoice); } catch {}
  }
  openPanel("changesPanel", on);
  if (on) changesToFoot();
}
// The list is the tree's: it steps aside while a page is open. Its button
// is there whenever there is a history. fly: move the camera to the room left
function showChanges({ fly = true } = {}) {
  const any = hasChanges(), btn = $("changesToggle");
  const shown = any && mode === "tree";
  if (btn.hidden === shown) { btn.hidden = !shown; renderTrail(); }
  // On a phone it is a sheet, opened only by its button
  const want = shown && (narrow() ? isOpen("changesPanel") : changesWanted());
  if (want === isOpen("changesPanel")) return;
  setPanel("changesPanel", want);
  if (want) changesToFoot();
  if (!fly) return;
  measureFree();
  if (mode === "tree" && !userMovedCamera) flyTo(treeView);
}

// A fresh run (the Dev panel's start from zero): the list goes with the
// tree, and comes back as the history is read again
function clearChanges() {
  behaviorViews.clear();
  behaviorChoices.clear();
  changeBehavior = "";
  behaviorFilterKey = null;
  $("behaviorFilter")?.remove();
  changesKey = null;
  changeOpen = changePageOpen = null;
  $("changesList").replaceChildren();
  $("changesToggle").hidden = true;
  setPanel("changesPanel", false);
  renderTrail();
}

// The history as the list shows it: every prompt, and the commits that
// changed a page (a dependency bump, a README, a function no page uses are
// left out)
const listedChanges = () => (graph.changes ?? []).filter((c) => c.kind === "prompt" || changedPages(c).length || hasBehavior(c));
function setBehaviorFilter(entries) {
  let filter = $("behaviorFilter");
  const options = new Map();
  if (LIVE?.behavior) {
    for (const entry of entries) for (const item of entry.behavior ?? []) options.set(item.id, item.title);
  }
  const key = JSON.stringify([...options]);
  if (behaviorFilterKey === key) return;
  behaviorFilterKey = key;
  if (!options.has(changeBehavior)) changeBehavior = "";
  if (!options.size) { filter?.remove(); return; }
  if (!filter) {
    filter = el("select", "behavior-filter");
    filter.id = "behaviorFilter";
    filter.setAttribute("aria-label", "Filter changes by behaviour");
    filter.onchange = () => { changeBehavior = filter.value; renderChanges({ fly: false }); };
    const head = $("changesPanel").querySelector(".panel-head");
    head.insertBefore(filter, head.lastElementChild);
  }
  filter.replaceChildren(...[["", "All changes"], ...options].map(([value, label]) => {
    const option = el("option", null, label);
    option.value = value;
    return option;
  }));
  filter.value = changeBehavior;
}
function renderChanges({ fly = true } = {}) {
  const entries = listedChanges();
  setBehaviorFilter(entries);
  const list = changeBehavior ? entries.filter((c) => c.behavior?.some((item) => item.id === changeBehavior)) : entries;
  const key = changeBehavior + "\n" + list.map((c) => `${c.id}|${c.at}|${c.label ?? c.text}|${c.landed ?? ""}|${c.uncommitted ?? ""}|${c.pages ?? ""}|${c.pagesBehind ?? ""}|${c.behavior?.map((item) => item.key) ?? ""}`).join("\n");
  if (key !== changesKey) {
    changesKey = key;
    if (!list.some((c) => c.id === changeOpen)) changeOpen = changePageOpen = null;
    $("changesList").replaceChildren(...[...list].reverse().map((c) => fillChange(el("li", "change"), c)));
    changesToFoot();
  }
  showChanges({ fly });
}
// The list keeps to its foot, the newest, as a chat does, until the person
// scrolls up to read; it goes back once they scroll down to it again
let changesAtFoot = true, changesFootTop = null;
function changesToFoot() {
  if (!changesAtFoot) return;
  const scroller = $("changesList").parentElement;
  const put = () => { scroller.scrollTop = scroller.scrollHeight; changesFootTop = scroller.scrollTop; };
  put();
  requestAnimationFrame(() => { if (changesAtFoot) put(); });
}

// The reply line: the agent's mark (a commit's host's), then "5 min ago ·"
// and the pages it changed as a cut log of the tree's wood with their
// count; its time kept current by when.js. A prompt that changed no page has
// none: its bubble alone
const WOOD_MARK = '<svg viewBox="0 0 22 16" aria-hidden="true"><path class="log-bark" d="M7 2.5h9.5a3.6 5.5 0 0 1 0 11H7z"/><path class="log-grain" d="M10.5 5.6h5.2M9.6 10.2h4.6M14 8h3.4"/><ellipse class="log-face" cx="7" cy="8" rx="4.4" ry="5.5"/><ellipse class="log-ring" cx="7" cy="8" rx="2.7" ry="3.5"/><ellipse class="log-ring" cx="7" cy="8" rx="1.2" ry="1.6"/><circle class="log-pith" cx="7" cy="8" r=".55"/></svg>';
const changedPages = (c) => [...new Set([...(c.pages ?? []), ...(c.pagesBehind ?? [])])];
function changeMeta(c) {
  const n = changedPages(c).length;
  if (!n && !hasBehavior(c)) return null;
  const meta = el("span", "change-meta");
  const mark = c.kind === "prompt" ? markOf(AGENTS[c.agent]) : markOf(HOSTS[hostOf(c)]);
  meta.dataset.fresh = changeFresh(c);
  const ago = el("span", "ago", agoText(c.at));
  ago.dataset.at = c.at;
  ago.dataset.bare = "";
  meta.append(mark ?? el("i", "when-dot"), ago, el("span", "mid", " · "));
  if (!n) { meta.append(el("span", null, "Behaviour")); return meta; }
  const count = el("span", "change-wood");
  count.title = `${n} ${n === 1 ? "page" : "pages"}`;
  const wood = el("span", "change-wood-mark");
  wood.innerHTML = WOOD_MARK;
  count.append(wood, el("span", null, String(n)), el("span", "sr", ` ${n === 1 ? "page" : "pages"}`));
  count.children[1].setAttribute("aria-hidden", "true");
  meta.append(count);
  return meta;
}

// Who a prompt was typed to, or where a commit lives, as its mark: named on
// hover and to a screen reader
function markOf(who) {
  if (!who) return null;
  const mark = el("span", "change-mark");
  mark.innerHTML = who.mark;
  mark.title = who.name;
  mark.append(el("span", "sr", `${who.name}: `));
  return mark;
}

function fillChange(li, c) {
  const open = changeOpen === c.id, prompt = c.kind === "prompt";
  li.dataset.id = c.id;
  li.classList.toggle("open", open);
  li.classList.toggle("prompt", prompt);
  // A prompt that changed no page is quieter: a question, a look around,
  // code no page shows
  li.classList.toggle("quiet", prompt && !changedPages(c).length && !hasBehavior(c));
  const head = el("button", "change-head");
  head.type = "button";
  head.title = changeDate(c);
  head.setAttribute("aria-expanded", String(open));
  head.append(el("span", prompt ? "change-label prompt-words" : "change-label", prompt ? c.text : c.label));
  const meta = changeMeta(c);
  // One that changed no page says so to a screen reader alone
  head.append(meta ?? el("span", "sr", ". No pages changed"));
  head.onclick = () => {
    const was = changeOpen;
    changeOpen = open ? null : c.id;
    changePageOpen = null;
    if (was && was !== c.id) refillChange(was);
    refillChange(c.id, true);
  };
  li.replaceChildren(head);
  if (open && (changedPages(c).length || hasBehavior(c))) li.append(changeBody(c));
  return li;
}
function refillChange(id, focus = false) {
  const c = graph.changes?.find((x) => x.id === id);
  const li = [...$("changesList").children].find((x) => x.dataset.id === id);
  if (!c || !li) return;
  fillChange(li, c);
  if (focus) li.firstChild.focus();
}

// Who made it and its commits, then the pages it changed
function changeBody(c) {
  const body = el("div", "change-body");
  let line;
  if (c.kind === "prompt") {
    const shas = (c.landed ?? []).map((sha) => `commit ${sha.slice(0, 7)}`);
    line = [shas.length ? "by Claude Code" : null, ...shas, !shas.length || c.uncommitted ? "Not committed yet" : null].filter(Boolean).join(" · ");
  } else {
    line = [c.by ? `by ${c.by}` : null, `commit ${c.id.slice("commit:".length, "commit:".length + 7)}`].filter(Boolean).join(" · ");
  }
  body.append(el("p", "change-who", line));
  if (c.url) {
    const see = el("a", "change-see", "See the commit");
    see.href = c.url;
    see.target = "_blank";
    see.rel = "noopener noreferrer";
    body.append(see);
  }
  const paths = changedPages(c);
  if (paths.length) {
    body.append(el("p", "eyebrow change-eyebrow", "Pages"));
    const ul = el("ul", "change-pages");
    for (const path of paths) ul.append(changePage(el("li", "change-page"), c, path));
    body.append(ul);
  }
  if (hasBehavior(c)) body.append(behaviorPanel(c));
  return body;
}

// A page the change touched, as one journey has it: the open journey's own,
// else the first journey that has the page
function pageForChange(path) {
  const pages = graph.nodes.filter((n) => n.type === "page" && n.path === path);
  return pages.find((n) => n.role === role) ?? journeyOrder(graph.roles).map((r) => pages.find((n) => n.role === r.name)).find(Boolean) ?? null;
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
  choose(n.id, { change: { id: change.id, path: n.path, role: n.role } });
}

function changePage(li, c, path) {
  const open = changeOpen === c.id && changePageOpen === path;
  const n = pageForChange(path);
  const head = el("button", "change-page-head");
  head.type = "button";
  head.setAttribute("aria-expanded", String(open));
  head.append(el("span", "change-page-name", n?.label ?? path), el("small", null, path));
  head.onclick = () => {
    changePageOpen = open ? null : path;
    const ul = li.parentElement;
    for (const other of ul.children) if (other !== li && other.classList.contains("open")) changePage(other, c, other.dataset.path);
    changePage(li, c, path);
    li.firstChild.focus();
  };
  head.onpointerenter = () => lightChangedPage(path);
  head.onpointerleave = () => lightChangedPage(null);
  li.dataset.path = path;
  li.classList.toggle("open", open);
  li.replaceChildren(head);
  if (!open) return li;
  const part = el("div", "change-page-body"), share = c.byPage?.[path] ?? {};
  if (share.files?.length) {
    part.append(el("p", "eyebrow change-eyebrow", "On the page"));
    const files = el("ul", "change-files");
    for (const file of share.files) {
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
    part.append(files);
  }
  if (share.parts?.length) {
    part.append(el("p", "eyebrow change-eyebrow", "Code behind it"));
    for (const p of share.parts) part.append(el("p", "when-file behind-uses", behindUses({ through: p })));
  }
  if (n) {
    const go = el("button", "history-button change-open", "Open the page");
    go.type = "button";
    go.onclick = () => openChangedPage(n, c);
    part.append(go);
  }
  li.append(part);
  return li;
}

// The box for the next prompt, at the foot of the list. Sending is not
// built yet: Send stays blocked and says so
function setupCompose() {
  const scroller = $("changesList").parentElement;
  // A scroll where the list was put (the panel changing size) is not the
  // person's: only one that moves it says where they are
  scroller.addEventListener("scroll", () => {
    if (scroller.scrollTop === changesFootTop) return;
    changesAtFoot = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 24;
  }, { passive: true });
  // The panel grows into place as it opens, and the list as its words
  // settle in their font: the foot follows both
  const follow = new ResizeObserver(() => changesToFoot());
  follow.observe(scroller);
  follow.observe($("changesList"));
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
