// ---------- Changes: the app's history down the left of the tree ----------------------------------
// graph.changes (src/changes.mjs, built by the garden after the tree): every
// change made to the app, newest first, with the prompts that made it.
// A change opens to its prompts and its pages; a page under it opens to what
// the change did on the page and in the code behind it
// (docs/specs/2026-12-14-changes-design.md). The list draws nothing on the
// tree: hovering a page lights its node, as hovering its label does
const CHANGES_KEY = "vibegarden:changes";
let changesKey = null, changeOpen = null, changePageOpen = null;
const hasChanges = () => (graph.changes?.length ?? 0) > 0;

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
  if (!fly) return;
  measureFree();
  if (mode === "tree" && !userMovedCamera) flyTo(treeView);
}

function renderChanges({ fly = true } = {}) {
  const list = graph.changes ?? [];
  const key = list.map((c) => `${c.id}|${c.at}|${c.label}|${c.prompts.length}|${c.commit ?? ""}|${c.pages ?? ""}|${c.pagesBehind ?? ""}`).join("\n");
  if (key !== changesKey) {
    changesKey = key;
    if (!list.some((c) => c.id === changeOpen)) changeOpen = changePageOpen = null;
    $("changesList").replaceChildren(...list.map((c) => fillChange(el("li", "change"), c)));
  }
  showChanges({ fly });
}

// "5 min ago · +231 −8 · 3 prompts", its time kept current by when.js
function changeMeta(c) {
  const meta = el("span", "change-meta");
  meta.dataset.fresh = changeFresh(c);
  const ago = el("span", "ago", agoText(c.at));
  ago.dataset.at = c.at;
  ago.dataset.bare = "";
  const lines = el("span", "change-lines");
  lines.append(el("span", null, `+${c.added} −${c.removed}`), el("span", "sr", `${c.added} lines added, ${c.removed} removed`));
  lines.firstChild.setAttribute("aria-hidden", "true");
  meta.append(el("i", "when-dot"), ago, el("span", "mid", " ·\u00a0"), lines);
  const n = c.prompts.length;
  if (n) meta.append(el("span", "mid", " ·\u00a0"), `${n} ${n === 1 ? "prompt" : "prompts"}`);
  return meta;
}

function fillChange(li, c) {
  const open = changeOpen === c.id;
  li.dataset.id = c.id;
  li.classList.toggle("open", open);
  const head = el("button", "change-head");
  head.type = "button";
  head.title = changeDate(c);
  head.setAttribute("aria-expanded", String(open));
  head.append(el("span", "change-label", c.label), changeMeta(c));
  head.onclick = () => {
    const was = changeOpen;
    changeOpen = open ? null : c.id;
    changePageOpen = null;
    if (was && was !== c.id) refillChange(was);
    refillChange(c.id, true);
  };
  li.replaceChildren(head);
  if (open) li.append(changeBody(c));
  return li;
}
function refillChange(id, focus = false) {
  const c = graph.changes?.find((x) => x.id === id);
  const li = [...$("changesList").children].find((x) => x.dataset.id === id);
  if (!c || !li) return;
  fillChange(li, c);
  if (focus) li.firstChild.focus();
}

function changeBody(c) {
  const body = el("div", "change-body");
  if (c.prompts.length) {
    const ol = el("ol", "change-prompts");
    for (const p of c.prompts) {
      const li = el("li", "change-prompt");
      const when = el("span", "ago", agoText(p.at));
      when.dataset.at = p.at;
      when.dataset.bare = "";
      when.title = changeDate(p);
      li.append(when, el("p", "prompt-words", p.text));
      ol.append(li);
    }
    body.append(ol);
    // A long prompt is cut to six lines, the rest a click away
    requestAnimationFrame(() => {
      for (const words of ol.querySelectorAll(".prompt-words")) {
        if (words.scrollHeight <= words.clientHeight + 2) continue;
        const all = el("button", "prompt-all", "Show all");
        all.type = "button";
        all.onclick = () => { words.classList.add("full"); all.remove(); };
        words.after(all);
      }
    });
  }
  // A turn of the coding agent's is Claude Code's, committed or not yet
  const who = c.kind === "turn" ? (c.commit ? "by Claude Code" : "Not committed yet") : c.by ? `by ${c.by}` : null;
  const sha = c.kind === "commit" ? c.id.slice("commit:".length) : c.commit;
  const line = [who, sha && `commit ${sha.slice(0, 7)}`].filter(Boolean).join(" · ");
  if (line) body.append(el("p", "change-who", line));
  const paths = [...new Set([...(c.pages ?? []), ...(c.pagesBehind ?? [])])];
  if (paths.length) {
    body.append(el("p", "eyebrow change-eyebrow", "Pages"));
    const ul = el("ul", "change-pages");
    for (const path of paths) ul.append(changePage(el("li", "change-page"), c, path));
    body.append(ul);
  } else if (c.files.length) body.append(codeLine({ file: c.files[0].path, files: c.files.length }));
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
  if (mode !== "tree" || !model || model.empty || (garden && gardenView)) return;
  const n = path ? model.branches.find((b) => b.page.path === path && !b.page.absent && b.page.role === role) : null;
  setHotSection(n ?? null);
}
function openChangedPage(n) {
  lightChangedPage(null);
  if (narrow()) openPanel("changesPanel", false);
  if (n.role && n.role !== role) setRole(n.role);
  choose(n.id);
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
    go.onclick = () => openChangedPage(n);
    part.append(go);
  }
  li.append(part);
  return li;
}
