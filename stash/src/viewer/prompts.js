// ---------- Copy for your agent ------------------------------------------------------------------
// Every finding comes with the words to give the agent. The words come from
// src/prompts.mjs, inlined by render.mjs, so the viewer and the CLI say the
// same thing. Copying uses the clipboard; when the browser refuses, the
// text opens in a box, selected, to copy by hand
let promptCtx = promptContext(graph);
const isPending = (n) => n.status === "missing" || n.status === "not-run";
function promptFor(n) {
  if (n.type === "behavior") return behaviorPrompt(promptCtx, n);
  if (shownChange(n) && n.change.kind !== "broke") return changedPrompt(promptCtx, n);
  return n.status === "failed" ? brokenPrompt(promptCtx, n) : pendingPrompt(promptCtx, n);
}
function copyButton(textOf, cls = "", label = "Copy for your agent") {
  const b = el("button", "copy" + (cls ? " " + cls : ""));
  b.type = "button";
  b.append(el("span", null, label));
  b.onclick = (e) => { e.stopPropagation(); copyText(textOf(), b); };
  return b;
}
async function copyText(text, button) {
  try {
    if (!navigator.clipboard?.writeText) throw new Error("no clipboard");
    await navigator.clipboard.writeText(text);
    const span = button?.querySelector("span");
    if (!span) return;
    const was = span.textContent;
    button.classList.add("done");
    span.textContent = "Copied";
    clearTimeout(button._t);
    button._t = setTimeout(() => { span.textContent = was; button.classList.remove("done"); }, 1600);
  } catch { copyBox(text, button); }
}
// The fallback: the text in a read-only box, selected, with a line on how
// to copy it. Esc or Close puts focus back where it was
function copyBox(text, from) {
  let box = $("copyBox");
  if (!box) {
    box = el("div", "copybox");
    box.id = "copyBox";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Copy for your agent");
    const area = el("textarea");
    area.readOnly = true;
    area.setAttribute("aria-label", "The words for your agent");
    const foot = el("div", "copybox-foot");
    const close = el("button", null, "Close");
    close.type = "button";
    foot.append(el("span", null, `Press ${/Mac/.test(navigator.platform) ? "⌘" : "Ctrl"}+C to copy`), close);
    box.append(area, foot);
    close.onclick = () => closeCopyBox();
    box.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); closeCopyBox(); } });
    document.body.append(box);
  }
  box._from = from ?? null;
  const area = box.querySelector("textarea");
  area.value = text;
  box.hidden = false;
  area.focus();
  area.select();
}
function closeCopyBox() {
  const box = $("copyBox");
  if (!box || box.hidden) return;
  box.hidden = true;
  box._from?.focus?.();
}
