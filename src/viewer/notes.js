// ---------- Point and ask -------------------------------------------------------------------------
// A page picture carries a map of its parts (evidence.elements, per size):
// inside a saved file, and in a live garden a file beside the picture
// (evidence.parts), fetched when Edit page opens over it, so no snapshot
// carries every page's parts.
// Pressing Point and ask makes the picture pickable: the smallest part under
// the pointer is outlined and named, a click pins it with a numbered note,
// and the notes strip turns every note into one request, copied or handed
// to an agent. Notes are kept in this browser, with a copy of their part,
// so a reload or a live snapshot keeps them as they were. Over a live page
// the parts are read from the running app instead (frame.js), and a note
// keeps the time it was picked in place of a picture.
// Spec: docs/specs/2026-12-10-point-and-ask-design.md,
// docs/specs/2026-12-12-live-edit-page-design.md
const NOTES_KEY = `vibegarden:${graph.name}:notes`;
let pointing = false;
// The note whose card is open, and the picture's overlay drawn now
let noteOpen = null, partsView = null;
function loadNotes() {
  let kept = [];
  try { kept = JSON.parse(localStorage.getItem(NOTES_KEY) ?? "[]"); } catch {}
  return (Array.isArray(kept) ? kept : []).map((n) => {
    const clean = cleanNote({ ...n, text: n?.text || "…" });
    return clean && Number.isInteger(n.id) ? { ...clean, text: typeof n.text === "string" ? n.text.slice(0, NOTE_TEXT) : "", id: n.id, index: Number.isInteger(n.index) ? n.index : null, label: String(n.label ?? ""), path: String(n.path ?? "") } : null;
  }).filter(Boolean).slice(0, NOTE_LIMIT);
}
let notes = loadNotes();
function saveNotes() {
  try {
    if (notes.length) localStorage.setItem(NOTES_KEY, JSON.stringify(notes));
    else localStorage.removeItem(NOTES_KEY);
  } catch {}
  renderNotesStrip();
}
const notePlace = (n) => notes.indexOf(n) + 1;
// The notes a request carries: those with words, in the order made
const readyNotes = () => notes.map((n) => cleanNote(n)).filter(Boolean);
const notesRequest = () => notesPrompt(promptCtx, readyNotes(), { at: graph.generatedAt });

// The picture a page frame shows at the chosen size, and its parts: those
// it carries, or those fetched from their file (pending until they are)
const partsFetched = new Map();
function partsFor(node) {
  const { shot } = sizedShot(node);
  if (!shot) return null;
  const ev = node.evidence?.find((e) => e.screenshot === shot || Object.values(e.profiles ?? {}).includes(shot));
  const inside = ev?.elements?.[screenSize] ?? null, file = ev?.parts?.[screenSize];
  const fetched = !inside && LIVE && typeof file === "string" && /^shots\/[\w.-]+\.parts\.json$/.test(file) ? file : null;
  return {
    shot, map: cleanElements(inside ?? (fetched ? partsFetched.get(fetched)?.map ?? null : null)),
    pending: fetched && !partsFetched.get(fetched)?.done ? fetched : null,
    why: "No parts were recorded for this picture.",
  };
}
// A picture's parts from their file, once a session: relative to the
// page's base, the garden's media. The view takes them if it still shows
function fetchParts(view) {
  const file = view.pending;
  let got = partsFetched.get(file);
  if (!got) {
    got = { done: false, map: null };
    got.ready = fetch(file).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((raw) => { got.map = cleanElements(raw); got.done = true; });
    partsFetched.set(file, got);
  }
  got.ready.then(() => {
    if (partsView !== view || !view.layer.isConnected) return;
    view.pending = null;
    view.map = got.map;
    if (pointing && !view.map) view.frame.append(el("p", "frame-note parts-note", view.why));
    drawParts(view);
    view.layout();
  });
}

// Where the picture is drawn inside its frame: object-fit contain, pinned
// to the top, with the frame's padding for tablet and phone
function pictureRect(img) {
  const cs = getComputedStyle(img);
  const pt = parseFloat(cs.paddingTop) || 0, pb = parseFloat(cs.paddingBottom) || 0, pl = parseFloat(cs.paddingLeft) || 0, pr = parseFloat(cs.paddingRight) || 0;
  const cw = img.clientWidth - pl - pr, ch = img.clientHeight - pt - pb;
  if (!img.naturalWidth || !img.naturalHeight || cw <= 0 || ch <= 0) return null;
  const s = Math.min(cw / img.naturalWidth, ch / img.naturalHeight);
  const w = img.naturalWidth * s, h = img.naturalHeight * s;
  return { x: img.offsetLeft + pl + (cw - w) / 2, y: img.offsetTop + pt, w, h };
}
const pct = (v, of) => `${(v / of) * 100}%`;
function placeBox(div, box, [vw, vh]) {
  div.style.left = pct(box[0], vw); div.style.top = pct(box[1], vh);
  div.style.width = pct(box[2], vw); div.style.height = pct(box[3], vh);
}

// A view is where parts are drawn: `frame` holds its layer and note card,
// rect() is where the page is drawn inside it, and the map's viewport (or
// vp) is the page's own size. A picture's view or the live frame's
function mountParts(view) {
  const { frame, layer } = view;
  layer.setAttribute("role", "group");
  layer.setAttribute("aria-label", "Parts of this page");
  partsView = view;
  frame.append(layer);
  view.layout = () => {
    const r = view.rect();
    layer.hidden = !r;
    if (!r) return;
    Object.assign(layer.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    placeNoteCard(view);
  };
  const watch = new ResizeObserver(() => { if (layer.isConnected) view.layout(); else if (partsView !== view) watch.disconnect(); });
  watch.observe(frame);
  drawParts(view);
}
const viewSize = (view) => view.map?.viewport ?? view.vp();

// Called by frameFor for a page's picture
function attachParts(frame, img, node) {
  const found = partsFor(node);
  if (!found) return;
  const view = { node, frame, layer: el("div", "parts"), ...found, hover: null, rect: () => pictureRect(img), vp: () => [img.naturalWidth || 1, img.naturalHeight || 1] };
  if (pointing && !found.map && !found.pending) frame.append(el("p", "frame-note parts-note", found.why));
  mountParts(view);
  // Fetched for Edit page, or for a note's Wider part
  if (found.pending && (pointing || notesHere(view).length)) fetchParts(view);
  if (img.complete) requestAnimationFrame(view.layout); else img.addEventListener("load", view.layout, { once: true });
}

const ancestorsOf = (map, index) => {
  const up = [];
  for (let i = map.items[index]?.parent; Number.isInteger(i) && up.length < 4; i = map.items[i]?.parent) up.push(i);
  return up;
};
// A picture's notes are its own; the live page's are those picked live
const notesHere = (view) => notes.filter((n) => n.node === view.node.id && n.size === screenSize && (view.live ? !!n.live && !n.shot : n.shot === view.shot));

function drawParts(view) {
  const { layer, map } = view;
  layer.replaceChildren();
  layer.classList.toggle("pointing", pointing && !!map);
  const vp = viewSize(view);
  if (pointing && map) {
    // One button per part, for the keyboard; the pointer picks the
    // smallest part under it on the layer itself
    map.items.forEach((part, i) => {
      const hit = el("button", "part-hit");
      hit.type = "button";
      hit.setAttribute("aria-label", partLabel(part));
      placeBox(hit, part.box, vp);
      hit.onfocus = () => showHover(view, i);
      hit.onblur = () => showHover(view, null);
      hit.onclick = (e) => { e.stopPropagation(); addNote(view, i); };
      layer.append(hit);
    });
    const outline = el("div", "part-box hover");
    outline.hidden = true;
    const tag = el("span", "part-tag");
    tag.hidden = true;
    tag.setAttribute("aria-hidden", "true");
    layer.append(outline, tag);
    view.outline = outline; view.tag = tag;
    layer.onpointermove = (e) => showHover(view, partAt(view, e));
    layer.onpointerleave = () => showHover(view, null);
    layer.onclick = (e) => { const i = partAt(view, e); if (i !== null) addNote(view, i); };
  } else {
    layer.onpointermove = layer.onpointerleave = layer.onclick = null;
  }
  for (const note of notesHere(view)) {
    const box = el("div", "part-box noted" + (noteOpen === note.id ? " open" : ""));
    placeBox(box, note.part.box, vp);
    const pin = el("button", "note-pin", String(notePlace(note)));
    pin.type = "button";
    pin.setAttribute("aria-label", `Note ${notePlace(note)}: ${partLabel(note.part)}`);
    pin.style.left = pct(note.part.box[0], vp[0]);
    pin.style.top = pct(note.part.box[1], vp[1]);
    pin.onclick = (e) => { e.stopPropagation(); openNote(note.id); };
    layer.append(box, pin);
  }
  view.card?.remove();
  view.card = null;
  const open = notes.find((n) => n.id === noteOpen);
  if (open && notesHere(view).includes(open)) {
    view.card = noteCard(view, open);
    view.frame.append(view.card);
    placeNoteCard(view);
    // At once, so the first keys typed after the click land in the note; a
    // frame still being built takes it once it is on the page
    const card = view.card, focus = () => { if (card.isConnected) card.querySelector("textarea").focus({ preventScroll: true }); };
    if (view.frame.isConnected) focus(); else requestAnimationFrame(focus);
  }
}

// The smallest part under the pointer, by its index in the map
function partAt(view, e) {
  const r = view.layer.getBoundingClientRect(), [vw, vh] = view.map.viewport;
  const x = ((e.clientX - r.left) / r.width) * vw, y = ((e.clientY - r.top) / r.height) * vh;
  let best = null, area = Infinity;
  view.map.items.forEach((p, i) => {
    const [bx, by, bw, bh] = p.box;
    if (x >= bx && x <= bx + bw && y >= by && y <= by + bh && bw * bh < area) { best = i; area = bw * bh; }
  });
  return best;
}
function showHover(view, i) {
  if (!view.outline || view.hover === i) return;
  view.hover = i;
  const part = i === null ? null : view.map.items[i];
  view.outline.hidden = view.tag.hidden = !part;
  view.layer.style.cursor = part ? "pointer" : "";
  if (!part) return;
  placeBox(view.outline, part.box, view.map.viewport);
  view.tag.textContent = partLabel(part);
  const [vw, vh] = view.map.viewport;
  // Above the part when there is room, else inside its top edge
  view.tag.style.left = pct(Math.min(part.box[0], vw * 0.7), vw);
  view.tag.style.top = pct(part.box[1], vh);
  view.tag.classList.toggle("inside", part.box[1] < 26);
}

function addNote(view, index) {
  const part = view.map.items[index];
  const same = notesHere(view).find((n) => n.index === index);
  if (same) { openNote(same.id); return; }
  if (notes.length >= NOTE_LIMIT) { flashStrip(`A request takes up to ${NOTE_LIMIT} notes.`); return; }
  const id = Math.max(0, ...notes.map((n) => n.id)) + 1;
  notes.push({ id, node: view.node.id, ...(view.node.role ? { role: view.node.role } : {}), size: screenSize, part, index, text: "", shot: view.shot, ...(view.live ? { live: new Date().toISOString() } : {}), label: view.node.label, path: view.node.path });
  noteOpen = id;
  saveNotes();
  drawParts(view);
}
function openNote(id) {
  noteOpen = id;
  if (partsView?.layer.isConnected) drawParts(partsView);
}
function closeNote(focusPin = true) {
  const open = notes.find((n) => n.id === noteOpen);
  noteOpen = null;
  // A note left without words is no note
  if (open && !open.text.trim()) notes.splice(notes.indexOf(open), 1);
  saveNotes();
  if (partsView?.layer.isConnected) {
    drawParts(partsView);
    if (focusPin && open) partsView.layer.querySelectorAll(".note-pin")[notesHere(partsView).indexOf(open)]?.focus();
  }
}
function removeNote(id) {
  notes = notes.filter((n) => n.id !== id);
  if (noteOpen === id) noteOpen = null;
  saveNotes();
  if (partsView?.layer.isConnected) drawParts(partsView);
}

function noteCard(view, note) {
  const card = el("div", "note-card");
  card.setAttribute("role", "dialog");
  const title = el("strong", null, `Note ${notePlace(note)}`);
  title.id = `note-title-${note.id}`;
  card.setAttribute("aria-labelledby", title.id);
  card.append(title, el("p", "note-part", partLabel(note.part)), el("p", "note-code", codePlace(note.part)));
  const up = view.map && Number.isInteger(note.index) && view.map.items[note.index] ? ancestorsOf(view.map, note.index) : [];
  if (up.length) {
    const wider = el("div", "note-wider");
    wider.setAttribute("role", "group");
    wider.setAttribute("aria-label", "Wider part");
    wider.append(el("span", null, "Wider part"));
    for (const i of up) {
      const chip = el("button", "chip", partLabel(view.map.items[i]));
      chip.type = "button";
      chip.onclick = () => {
        Object.assign(note, { part: view.map.items[i], index: i });
        saveNotes();
        drawParts(view);
        view.card?.querySelector("textarea")?.focus();
      };
      wider.append(chip);
    }
    card.append(wider);
  }
  const area = el("textarea");
  area.rows = 3;
  area.maxLength = NOTE_TEXT;
  area.placeholder = "What should change here?";
  area.setAttribute("aria-label", "What should change here?");
  area.value = note.text;
  area.oninput = () => { note.text = area.value; saveNotes(); };
  const done = el("button", "copy primary", "Done");
  done.type = "button";
  done.onclick = () => closeNote();
  const remove = el("button", "copy", "Remove");
  remove.type = "button";
  remove.onclick = () => removeNote(note.id);
  const actions = el("div", "note-actions");
  actions.append(remove, done);
  card.append(area, actions);
  card.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.stopPropagation(); closeNote(); }
    else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); closeNote(); }
  });
  card.addEventListener("click", (e) => e.stopPropagation());
  return card;
}
// Under the part when there is room, else over it, inside the frame; a
// phone's frame takes it along its foot
function placeNoteCard(view) {
  const card = view.card, note = notes.find((n) => n.id === noteOpen);
  if (!card || !note) return;
  const r = view.rect();
  if (!r) return;
  const vp = viewSize(view);
  const k = r.w / vp[0], fw = view.frame.clientWidth, fh = view.frame.clientHeight;
  const [bx, by, , bh] = note.part.box.map((v) => v * k);
  const cw = Math.min(320, fw - 16);
  card.style.width = `${cw}px`;
  const ch = card.offsetHeight || 220;
  const left = clamp(r.x + bx, 8, fw - cw - 8);
  const below = r.y + by + bh + 8, above = r.y + by - ch - 8;
  const top = below + ch <= fh - 8 ? below : above >= 8 ? above : clamp(fh - ch - 8, 8, fh);
  card.style.left = `${left}px`;
  card.style.top = `${top}px`;
}

// Edit page over a page's picture, or over the live page
const pointButton = $("pointAsk");
function markPoint(step) {
  // Not while the app is down: a saved picture is not the page to edit
  const show = !appDown && !replay?.change && !!step && step.node.type === "page" && (!!sizedShot(step.node).shot || liveCan(step.node));
  pointButton.hidden = !show;
  pointButton.setAttribute("aria-pressed", String(pointing && show));
  app.classList.toggle("pointing", pointing && show);
  // The strip comes with the mode, not with the first note, so the picture
  // never moves under the pointer
  const strip = notes.length > 0 || (pointing && show);
  if (strip !== !notesStrip.hidden) renderNotesStrip();
}
const stripWanted = () => notes.length > 0 || (pointing && !pointButton.hidden && mode === "replay");
function setPointing(on) {
  pointing = on;
  if (!on) { noteOpen = null; liveFrameRelease(); }
  if (replay) renderSnapshot();
}
pointButton.onclick = () => setPointing(!pointing);
// Esc leaves pointing before it leaves the open page
addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !pointing || mode !== "replay" || /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName)) return;
  e.stopImmediatePropagation();
  setPointing(false);
  pointButton.focus();
});

// The notes strip under the address bar: every note, and what to do with them
const notesStrip = $("notesStrip");
let notesListOpen = false;
function flashStrip(text) {
  const note = notesStrip.querySelector(".notes-say");
  if (note) note.textContent = text;
}
function renderNotesStrip() {
  notesStrip.hidden = !stripWanted();
  if (!notes.length) {
    notesListOpen = false;
    const head = el("div", "notes-head");
    head.append(el("p", "notes-say", "Click a part of the page to add a note."));
    notesStrip.replaceChildren(head);
    return;
  }
  const pages = [...new Set(notes.map((n) => n.label))];
  const head = el("div", "notes-head");
  const toggle = el("button", "notes-toggle");
  toggle.type = "button";
  toggle.setAttribute("aria-expanded", String(notesListOpen));
  toggle.append(el("strong", null, plural(notes.length, "note")), el("span", null, `· ${pages.join(", ")}`));
  toggle.onclick = () => { notesListOpen = !notesListOpen; renderNotesStrip(); };
  const actions = el("div", "notes-actions");
  const ready = readyNotes().length > 0;
  const copy = copyButton(() => notesRequest(), "history-button", "Copy request");
  copy.disabled = !ready;
  actions.append(copy);
  if (LIVE?.agents) {
    const ask = el("button", "history-button", "Ask an agent");
    ask.type = "button";
    ask.disabled = !ready;
    ask.onclick = () => openAgent({ notes: readyNotes(), label: plural(notes.length, "note"), path: pages.join(", ") }, ask);
    actions.append(ask);
  }
  const clear = el("button", "history-button", "Clear notes");
  clear.type = "button";
  clear.onclick = () => {
    if (!confirm(`Clear ${plural(notes.length, "note")}?`)) return;
    notes = []; noteOpen = null;
    saveNotes();
    if (partsView?.layer.isConnected) drawParts(partsView);
  };
  actions.append(clear);
  head.append(toggle, actions);
  const say = el("p", "notes-say");
  say.setAttribute("role", "status");
  notesStrip.replaceChildren(head, say);
  if (!notesListOpen) return;
  const list = el("ol", "notes-list");
  for (const note of notes) {
    const row = el("li");
    const go = el("button", "notes-row");
    go.type = "button";
    go.append(el("b", null, String(notePlace(note))), el("span", null, `${note.label}, ${note.size} · ${partLabel(note.part)}`), el("small", null, note.text || "No words yet"));
    go.onclick = () => openNoteFrom(note);
    row.append(go);
    list.append(row);
  }
  notesStrip.append(list);
}
// A note on another page or size: open that page's picture, then the note
function openNoteFrom(note) {
  const found = pageById(graph, note.node), page = found?.page;
  if (!page) { flashStrip("That page isn't in this garden any more."); return; }
  screenSize = note.size;
  noteOpen = note.id;
  // A live note shows over the live page while Edit page is on
  if (note.live) pointing = true;
  const theirs = note.role ?? found.role;
  if (theirs && theirs !== role && graph.roles.some((r) => r.name === theirs)) setRole(theirs);
  if (replay?.target.id === page.id && replay.steps[replay.i]?.node.id === page.id) renderSnapshot();
  else choose(page.id);
}
renderNotesStrip();
