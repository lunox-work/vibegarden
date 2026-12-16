// A change opens in the ordinary page view with two read-only HTML frames.
function renderChangedPage() {
  const change = replay.change;
  $("sizes").hidden = true;
  $("url").textContent = change.path;
  markPoint(replay.steps[replay.i]);
  const view = $("view");
  if (view.firstElementChild === change.frame) return;
  const frame = el("div", "frame changed-page");
  change.frame = frame;
  showFrame(frame, view.firstElementChild);
  markLive();

  const message = el("p", "changed-message");
  message.setAttribute("role", "status");
  const grid = el("div", "changed-grid");
  frame.append(...[changedBy(change)].filter(Boolean), message, grid);
  message.textContent = "Opening both versions…";
  // The two frames at once, empty, since opening both takes a while
  grid.append(...["Before", "After"].map((label) => {
    const side = el("figure", "changed-side waiting"), empty = el("div", "changed-window");
    empty.setAttribute("aria-hidden", "true");
    side.append(el("figcaption", null, label), empty);
    return side;
  }));
  const query = new URLSearchParams({ id: change.id, path: change.path, role: change.role });
  fetch(`${LIVE.compare.url}?${query}`, { method: "POST", headers: { "X-Vibegarden-Compare": LIVE.compare.token } })
    .then(async (response) => {
      if (response.status === 409) {
        message.textContent = "Another comparison is opening. Try again in a moment.";
        grid.replaceChildren();
        const retry = el("button", "history-button", "Try again");
        retry.onclick = () => { if (replay?.change === change) { change.frame = null; renderChangedPage(); } };
        frame.append(retry);
        return;
      }
      if (!response.ok) throw new Error();
      const { before, after, viewport, boxes } = await response.json();
      if (!frame.isConnected) return;
      message.textContent = before.html && after.html
        ? boxes === null ? "The visible changes couldn’t be highlighted."
          : boxes.length ? "Outlines show the visible changes." : "No visible changes in this view."
        : "Both versions must open to highlight visible changes.";
      grid.replaceChildren(changeSide("Before", before), changeSide("After", after));

      function changeSide(label, side) {
        const figure = el("figure", "changed-side");
        const caption = el("figcaption", null, label);
        if (side.revision) caption.append(el("code", null, side.revision));
        figure.append(caption);
        if (!side.html) {
          figure.append(el("p", "changed-message", side.reason));
          return figure;
        }
        const wrap = el("div", "changed-window"), surface = el("div", "changed-surface");
        const iframe = el("iframe");
        iframe.title = `${label} the change`;
        iframe.setAttribute("sandbox", "");
        iframe.tabIndex = -1;
        iframe.srcdoc = side.html;
        surface.style.width = `${viewport.width}px`;
        surface.style.height = `${viewport.height}px`;
        surface.append(iframe);
        for (const { x, y, w, h } of boxes ?? []) {
          const mark = el("span", "changed-mark");
          mark.setAttribute("aria-hidden", "true");
          Object.assign(mark.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
          surface.append(mark);
        }
        wrap.append(surface);
        figure.append(wrap);
        const resize = new ResizeObserver(() => {
          if (!figure.isConnected) { resize.disconnect(); return; }
          const scale = wrap.clientWidth / viewport.width;
          wrap.style.height = `${viewport.height * scale}px`;
          surface.style.transform = `scale(${scale})`;
        });
        resize.observe(wrap);
        return figure;
      }
    })
    .catch(() => { message.textContent = "The historical pages couldn’t be opened."; grid.replaceChildren(); });
}

// Which change this is: who made it and when, its words, and its other pages
function changedBy({ id, path }) {
  const c = graph.changes?.find((x) => x.id === id);
  if (!c) return null;
  const box = el("div", "changed-by"), top = el("p", "changed-who"), ago = el("span", "ago", agoText(c.at));
  ago.dataset.at = c.at;
  ago.dataset.bare = "";
  ago.title = changeDate(c);
  top.append(el("b", null, makerOf(c)), ago);
  const words = el("p", "changed-words", c.kind === "prompt" ? c.text : c.label);
  words.title = words.textContent;
  box.append(makerMark(makerOf(c)), top, words);
  if (changedPages(c).length > 1) {
    const chips = el("div", "change-chips");
    for (const other of changedPages(c)) {
      const chip = pageChip(c, other);
      if (other === path) chip.setAttribute("aria-current", "page");
      chips.append(chip);
    }
    box.append(chips);
  }
  return box;
}
