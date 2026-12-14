// ---------- Dev: working on Vibegarden itself ------------------------------------------------------
// Only in a live page with LIVE.devTools: VIBEGARDEN_DEVTOOLS=1 from a
// checkout of the repository (devToolsOn in src/host/dev.mjs), off by
// default, the lab included. A floating bubble at the bottom right, or
// Shift+D, grows into a terminal-like panel for debugging the whole experience: each stage's
// timing as a live waterfall (reading the code, the pictures at each size,
// the history index), and actions under it: start from zero (the output
// folder removed, the garden grown from the code as on a first run),
// restart, retake pictures, the lab's history index, the whole lab reset.
// A reset blanks the tree, and the new run's first graph grows from the
// ground as on a first visit. Never in a saved file or for a vibecoder, so
// its words are a developer's and stay out of the Words people see table.
const DEV_KEYS = { open: "vibegarden:dev-panel" };
const DEV_ACTIONS = [
  { id: "zero", icon: "sprout", label: "start from zero", wipes: true, what: "Remove ~/.vibegarden/<app> (pictures, the history of changes and its copy of the prompts, the saved garden; sign-ins stay), then grow the garden and its history from the code, git and the prompts as on a first run" },
  { id: "restart", icon: "restart", label: "restart", what: "Grow it again from the code, keeping what it saved: a dev server restart" },
  { id: "pictures", icon: "camera", label: "retake pictures", what: "Remove the garden's own pictures and take every page again at all three sizes; the tree stays" },
  { id: "history", icon: "history", label: "rebuild history", lab: true, what: "The lab's history index from nothing: its second clone and its answer removed, every commit read again" },
  { id: "lab", icon: "flask", label: "reset lab", lab: true, wipes: true, what: "npm run lab -- reset: the app back to its pinned commit, output and sign-ins removed, the app restarted" },
];
const DEV_KINDS = { zero: "from zero", pictures: "pictures", restart: "restart", start: "start", history: "history" };
// The panel's icons, 16 px on a 24 grid, drawn in the text's colour
const DEV_ICONS = {
  sprout: '<path d="M12 21v-9"/><path d="M12 12c0-4 3-6.5 7.5-6.5 0 4.5-3 6.5-7.5 6.5Z" fill="currentColor" fill-opacity=".28"/><path d="M12 14.5C12 11 9.5 9 5 9c0 3.5 2.5 5.5 7 5.5Z" fill="currentColor" fill-opacity=".28"/><path d="M7 21h10"/>',
  restart: '<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v4.5h-4.5"/>',
  camera: '<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.6-2.2h5.8L16.5 7h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5Z"/><circle cx="12" cy="13" r="3.4" fill="currentColor" fill-opacity=".28"/>',
  history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 4v4h4"/><path d="M12 8v4.3l2.8 1.8"/>',
  flask: '<path d="M9.5 3.5h5"/><path d="M10.5 3.5v5.2L5.2 18a1.8 1.8 0 0 0 1.6 2.6h10.4a1.8 1.8 0 0 0 1.6-2.6l-5.3-9.3V3.5"/><path d="M7.4 15h9.2l1.7 3.2a.9.9 0 0 1-.8 1.4H6.5a.9.9 0 0 1-.8-1.4Z" fill="currentColor" stroke="none" fill-opacity=".45"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  close: '<path d="m6.5 6.5 11 11M17.5 6.5l-11 11"/>',
  terminal: '<path d="m6 8 4 4-4 4"/><path d="M12.5 16.5H18"/>',
};
function devIcon(name, size = 16) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", width: size, height: size, fill: "none", stroke: "currentColor", "stroke-width": 1.7, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", class: "dev-icon" })) svg.setAttribute(k, v);
  svg.innerHTML = DEV_ICONS[name];
  return svg;
}

// Everything the panel knows, in one place
const dev = {
  run: null, waiting: false, // the timeline's run; a new fresh run blanks the tree until its first graph
  timeline: null, tasks: null, got: 0, // from the last snapshot, and when it came (performance.now)
  state: null, busy: null, note: "", // the output folder, an action under way, and its answer
  tick: null, poll: null,
  ui: null, // the panel's parts, once built
};

// ---- Formatting
const devSec = (ms) => (ms == null ? "" : `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1)} s`);
// A duration as a person reads it: 4 ms, 210 ms, 1.27 s, 17.8 s
const devDur = (ms) => (ms == null ? "" : ms < 1 ? "<1 ms" : ms < 1000 ? `${Math.round(ms)} ms` : devSec(ms));
const devClock = (at) => new Date(at).toLocaleTimeString([], { hour12: false });
const devHome = (path) => String(path ?? "").replace(/^\/(?:Users|home)\/[^/]+/, "~");
const devNow = (tl) => (tl ? tl.now + (performance.now() - dev.got) : 0);
const devRunning = (tl) => !!tl?.steps.some((s) => s.end === null);

// ---- The host
async function devFetch(action, method = "POST") {
  const { url, header, token } = LIVE.devTools;
  const res = await fetch(url + action, { method, headers: { [header]: token } });
  const body = await res.json().catch(() => ({ ok: false, message: `${res.status}` }));
  return { ok: res.ok && body.ok !== false, ...body };
}

// ---- From live.js
// Each snapshot's timelines; a new fresh run blanks the tree
function devReceive(snapshot) {
  if (!LIVE?.devTools || !snapshot.timeline) return;
  if (snapshot.devToken) LIVE.devTools.token = snapshot.devToken; // a restarted host has a new one
  const tl = snapshot.timeline;
  if (dev.run && tl.run !== dev.run && tl.fresh) { dev.waiting = true; stage.classList.add("dev-blank"); clearChanges(); }
  Object.assign(dev, { run: tl.run, timeline: tl, tasks: snapshot.tasks ?? null, got: performance.now() });
  // The closed bubble shows a run under way with a dot
  dev.ui?.button.classList.toggle("running", devRunning(dev.timeline) || devRunning(dev.tasks));
  devRender();
}
const devWantsGraph = () => dev.waiting;
// The first graph of a new run: drawn as a first visit draws it
function devFreshGraph(next) {
  dev.waiting = false;
  stage.classList.remove("dev-blank");
  graph = next;
  liveKey = graphKey(next);
  deriveHeadline();
  promptCtx = promptContext(graph);
  base = baseOf(graph);
  setRole(graph.roles.some((r) => r.name === role) ? role : openingJourney());
  renderHeadline();
  renderChanges();
  if (trafficOn) renderTraffic();
  // As any new graph does: this browser's sign-in, wanted again
  borrowWatch();
}

// ---- Opening, polling, acting
// The panel grows out of the bubble and shrinks back into it (viewer.css):
// closed, it stays in the page, clipped to the bubble, inert and unseen
const devIsOpen = () => !!dev.ui?.panel.classList.contains("open");
function devSetOpen(open) {
  if (!dev.ui) return;
  dev.ui.panel.classList.toggle("open", open);
  dev.ui.panel.inert = !open;
  dev.ui.button.setAttribute("aria-expanded", String(open));
  try { localStorage.setItem(DEV_KEYS.open, open ? "1" : "0"); } catch {}
  clearInterval(dev.poll);
  clearTimeout(dev.tick);
  if (!open) return;
  devRender();
  devRefresh();
  dev.poll = setInterval(devRefresh, 3000);
}
async function devRefresh() {
  try { dev.state = await devFetch("state", "GET"); } catch { dev.state = null; }
  devRender();
}
async function devAct(action) {
  Object.assign(dev, { busy: action, note: "" });
  devRender();
  try {
    const r = await devFetch(action);
    dev.note = r.message ?? (r.ok ? "" : "That didn't work.");
  } catch (error) {
    // The lab reset restarts this server: the stream reconnects by itself
    dev.note = action === "lab" ? "Resetting the lab: the app restarts, and this page picks it up again." : `That didn't work: ${error.message}`;
  }
  dev.busy = null;
  devRefresh();
}
// ---- Small parts
function devButton(label, onClick, { cls = "dev-btn", icon } = {}) {
  const b = el("button", cls);
  b.type = "button";
  if (icon) b.append(devIcon(icon));
  b.append(el("span", "dev-btn-text", label));
  b.addEventListener("click", () => onClick(b));
  return b;
}
// A button that copies what text() gives, and says so for a moment
function devCopy(label, text) {
  return devButton(label, async (b) => {
    const said = b.querySelector(".dev-btn-text");
    let ok = true;
    try { await navigator.clipboard.writeText(text()); } catch { ok = false; }
    said.textContent = ok ? "copied" : "couldn't copy";
    if (ok) b.querySelector(".dev-icon").replaceWith(devIcon("check"));
    setTimeout(() => { said.textContent = label; b.querySelector(".dev-icon").replaceWith(devIcon("copy")); }, 1500);
  }, { icon: "copy", cls: "dev-btn quiet" });
}
const devToolbar = (...buttons) => { const bar = el("div", "dev-toolbar"); bar.append(...buttons); return bar; };

// ---- Timings
function devTimelineText() {
  const rows = [];
  for (const [title, tl] of [["garden", dev.timeline], ["lab", dev.tasks]]) {
    if (!tl) continue;
    rows.push(`${title} · ${DEV_KINDS[tl.kind] ?? tl.kind} · ${devClock(tl.at)}`);
    for (const s of tl.steps) rows.push(s.mark ? `  ◆ ${s.label} at ${devSec(s.start)}` : `  ${s.label.padEnd(48)} ${(s.end === null ? `${devSec(devNow(tl) - s.start)}…` : devSec(s.end - s.start)).padStart(9)}  from ${devSec(s.start)}${s.detail ? `  ${s.detail}` : ""}`);
  }
  return rows.join("\n");
}
// Ticks for a span: about four, on round numbers
function devTicks(span) {
  const step = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 30000, 60000, 120000].find((x) => span / x <= 4) ?? 300000;
  const ticks = [];
  for (let t = 0; t <= span; t += step) ticks.push(t);
  return ticks;
}
// One timeline as a waterfall on one scale: a time axis, a bar per step from
// its start to its end (to now while it runs), and each moment (the tree
// drawn, the pictures done) as a hairline down every track
function devWaterfall(title, tl, { total = true } = {}) {
  const now = devNow(tl), running = devRunning(tl);
  const steps = tl.steps.filter((s) => !s.mark), marks = tl.steps.filter((s) => s.mark);
  const span = Math.max(1, ...tl.steps.map((s) => s.end ?? s.start), running ? now : 0);
  const pct = (ms) => `${(ms / span) * 100}%`;
  const box = el("section", "dev-block");
  const head = el("h3", "dev-h");
  head.append(el("span", "", `${title} · ${DEV_KINDS[tl.kind] ?? tl.kind} · ${devClock(tl.at)}`));
  if (total) head.append(el("span", "dev-h-end", running ? `${devDur(now)}…` : devDur(span)));
  const list = el("ol", "dev-steps");
  const axis = el("li", "dev-axis");
  const ticks = el("span", "dev-ticks");
  for (const t of devTicks(span)) { const tick = el("i", "", t === 0 ? "0" : t < 1000 ? `${t} ms` : `${t / 1000} s`); tick.style.left = pct(t); ticks.append(tick); }
  axis.append(el("span", ""), ticks, el("span", ""));
  list.append(axis);
  const lines = (track) => {
    for (const m of marks) { const line = el("i", "dev-ms"); line.style.left = pct(m.start); track.append(line); }
  };
  for (const s of steps) {
    const end = s.end ?? now, on = s.end === null, ms = end - s.start;
    const row = el("li", `dev-step${on ? " running" : ""}${!on && ms < 10 ? " quick" : ""}`);
    const label = el("span", "dev-label");
    label.append(el("span", "dev-name-text", s.label));
    if (s.detail) label.append(el("small", "", s.detail));
    label.title = `${s.label}${s.detail ? `\n${s.detail}` : ""}`;
    const track = el("span", "dev-track");
    lines(track);
    const bar = el("i", "dev-bar");
    bar.style.left = pct(s.start);
    bar.style.width = `max(2px, ${pct(ms)})`;
    track.append(bar);
    track.title = `from ${devDur(s.start)} to ${on ? "now" : devDur(s.end)}`;
    row.append(label, track, el("span", "dev-time", `${devDur(ms)}${on ? "…" : ""}`));
    list.append(row);
  }
  box.append(head, list);
  if (marks.length) {
    const moments = el("p", "dev-moments");
    for (const m of marks) { const it = el("span", ""); it.append(el("b", "", "◆"), document.createTextNode(` ${m.label} `), el("em", "", devDur(m.start))); moments.append(it); }
    box.append(moments);
  }
  return box;
}
// The moments that matter most, large: when the tree was drawn, when every
// picture was taken, and how long it all took. A run that only retakes
// pictures has no tree to time
const DEV_KPIS = { pictures: ["pictures", "total"], history: ["total"] };
function devKpis(tl) {
  const at = (id) => tl.steps.find((s) => s.id === id)?.start;
  const running = devRunning(tl);
  const value = {
    tree: at("tree"), pictures: at("pictures-done") ?? at("pictures-none"),
    total: running ? devNow(tl) : Math.max(0, ...tl.steps.map((s) => s.end ?? s.start)),
  };
  const kpi = el("div", "dev-kpis");
  for (const name of DEV_KPIS[tl.kind] ?? ["tree", "pictures", "total"]) {
    const ms = value[name], live = name === "total" && running;
    const cell = el("div", `dev-kpi${ms == null ? " waiting" : ""}${live ? " live" : ""}`);
    cell.append(el("strong", "", ms == null ? "…" : `${devDur(ms)}${live ? "…" : ""}`), el("span", "", name));
    kpi.append(cell);
  }
  return kpi;
}
function devTimings() {
  const parts = [];
  if (dev.timeline) parts.push(devKpis(dev.timeline), devWaterfall("garden", dev.timeline, { total: false }));
  else parts.push(el("p", "dev-dim", "No timeline yet: it comes with the next snapshot."));
  if (dev.tasks) parts.push(devWaterfall("lab", dev.tasks));
  parts.push(devToolbar(devCopy("copy timings", devTimelineText)));
  return parts;
}

// ---- Drawing: the status line and actions update in place, the timings redraw
// The output folder in one quiet line: where, then what it holds
function devStatus() {
  const o = dev.state?.output;
  const line = el("p", "dev-status");
  if (!o) { line.append(el("span", "dev-path", "reading the output folder…")); return line; }
  line.append(el("span", "dev-path", devHome(o.out)));
  line.title = o.out;
  const held = o.exists
    ? [[o.files, "files"], [o.size, ""], [o.pictures, "pictures"]].filter(([n]) => n !== 0 && n != null).map(([n, w]) => `${n}${w ? ` ${w}` : ""}`)
    : ["empty"];
  if (o.picturesFile) held.push("pictures.json");
  if (o.savedGarden) held.push("saved garden");
  line.append(el("span", "dev-held", held.join(" · ")));
  return line;
}
function devRender() {
  if (!devIsOpen()) return;
  const { actions, note, view } = dev.ui;
  const status = devStatus();
  dev.ui.status.replaceWith(status);
  dev.ui.status = status;
  const busy = dev.busy ?? dev.state?.busy ?? null;
  for (const b of actions) {
    const a = DEV_ACTIONS.find((x) => x.id === b.dataset.action);
    b.querySelector(".dev-btn-text").textContent = dev.busy === a.id ? `${a.label}…` : a.label;
    b.classList.toggle("busy", busy === a.id);
    b.disabled = !!busy;
  }
  note.textContent = dev.note || (busy ? `busy: ${DEV_ACTIONS.find((a) => a.id === busy)?.label ?? busy}` : "");
  const keep = view.scrollTop;
  view.replaceChildren(...devTimings());
  view.scrollTop = keep;
  // A running step's bar and time keep moving
  clearTimeout(dev.tick);
  if (devRunning(dev.timeline) || devRunning(dev.tasks)) dev.tick = setTimeout(devRender, 200);
}

// ---- Built once
function setupDev() {
  if (!LIVE?.devTools) return;
  const button = el("button", "dev-bubble");
  Object.assign(button, { id: "devOpen", type: "button", title: "Working on Vibegarden: timings and resets (Shift+D)" });
  button.append(devIcon("terminal", 20));
  button.setAttribute("aria-label", "Dev");
  button.setAttribute("aria-controls", "devPanel");
  button.setAttribute("aria-expanded", "false");

  const panel = el("section", "dev-panel");
  Object.assign(panel, { id: "devPanel", inert: true });
  panel.setAttribute("aria-label", "Dev");
  const title = el("div", "dev-title");
  const name = el("span", "dev-name");
  name.append(el("span", "dev-prompt", "❯"), document.createTextNode(" vibegarden dev"));
  const close = el("button", "dev-close");
  close.type = "button";
  close.append(devIcon("close"));
  close.setAttribute("aria-label", "Close dev panel");
  close.addEventListener("click", () => { devSetOpen(false); button.focus(); });
  title.append(name, close);

  const actions = DEV_ACTIONS.filter((a) => !a.lab || LIVE.devTools.lab).map((a) => {
    const b = devButton(a.label, () => devAct(a.id), { cls: `dev-btn${a.wipes ? " wipes" : ""}`, icon: a.icon });
    b.dataset.action = a.id;
    b.title = a.what;
    return b;
  });
  // The output folder and what to do with it sit under the view: read often,
  // acted on now and then
  const foot = el("div", "dev-foot");
  const status = el("p", "dev-status");
  const note = el("p", "dev-note");
  note.setAttribute("role", "status");
  foot.append(note, status, devToolbar(...actions));
  const view = el("div", "dev-view");
  panel.append(title, view, foot);
  app.append(button, panel);
  dev.ui = { panel, button, status, actions, note, view };

  button.addEventListener("click", () => devSetOpen(!devIsOpen()));
  panel.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); devSetOpen(false); button.focus(); } });
  addEventListener("keydown", (e) => {
    if (e.code !== "KeyD" || !e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName)) return;
    e.preventDefault();
    devSetOpen(!devIsOpen());
  });
  try {
    if (localStorage.getItem(DEV_KEYS.open) === "1") devSetOpen(true);
  } catch {}
}
