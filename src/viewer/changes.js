// ---------- Changes: the app's history down the left of the tree ----------------------------------
// graph.changes (src/changes.mjs, built by the garden after the tree): every
// change made to the app, newest first, with the prompts that made it.
// A change opens to its prompts and its pages; a page under it opens to what
// the change did on the page and in the code behind it
// (docs/specs/2026-12-14-changes-design.md). The list draws nothing on the
// tree: hovering a page lights its node, as hovering its label does
const CHANGES_KEY = "vibegarden:changes";
// Who a prompt was typed to, by its agent (prompts[].agent): its mark, in
// its own colour, beside the prompt. Claude Code's is Claude's spark
const AGENTS = {
  "claude-code": { name: "Claude Code", mark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#D97757" d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z"/></svg>' },
};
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

// A fresh run (the Dev panel's start from zero): the list goes with the
// tree, and comes back as the history is read again
function clearChanges() {
  changesKey = null;
  changeOpen = changePageOpen = null;
  $("changesList").replaceChildren();
  $("changesToggle").hidden = true;
  setPanel("changesPanel", false);
  renderTrail();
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
      const agent = AGENTS[p.agent];
      if (agent) {
        const mark = el("span", "prompt-agent");
        mark.innerHTML = agent.mark;
        mark.title = agent.name;
        mark.append(el("span", "sr", `${agent.name}: `));
        li.classList.add("by-agent");
        li.append(mark);
      }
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
