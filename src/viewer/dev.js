// ---------- Dev: working on Vibegarden itself ------------------------------------------------------
// Only in a live page with LIVE.devTools: VIBEGARDEN_DEVTOOLS=1 from a
// checkout of the repository (devToolsOn in src/host/dev.mjs), off by
// default, the lab included. A Dev button in the footer, or Shift+D, opens a
// terminal-like panel for debugging the whole experience:
//   - actions: start from zero (the output folder removed, the garden grown
//     from the code as on a first run), restart, retake pictures, the lab's
//     history index, the whole lab reset
//   - timings: each stage as a live waterfall: reading the code, finding
//     tests, the pictures at each size, the history index
//   - log: what the engine did (stages, file events, each picture's outcome)
//   - inspect: the graph's counts, the viewer's state, the snapshots, the
//     open page or test as JSON, and a way to forget this browser's state
// A reset blanks the tree, and the new run's first graph grows from the
// ground as on a first visit. Never in a saved file or for a vibecoder, so
// its words are a developer's and stay out of the Words people see table.
const DEV_KEYS = { open: "vibegarden:dev-panel", tab: "vibegarden:dev-tab" };
const DEV_TABS = ["timings", "log", "inspect"];
const DEV_ACTIONS = [
  { id: "zero", label: "start from zero", wipes: true, what: "Remove ~/.vibegarden/<app> (pictures, runs, history, recorded changes; sign-ins stay), then grow the garden from the code as on a first run" },
  { id: "restart", label: "restart", what: "Grow it again from the code, keeping what it saved: a dev server restart" },
  { id: "pictures", label: "retake pictures", what: "Remove the garden's own pictures and take every page again at all three sizes; the tree stays" },
  { id: "history", label: "rebuild history", lab: true, what: "The lab's history index from nothing: its second clone and its answer removed, every commit read again" },
  { id: "lab", label: "reset lab", lab: true, wipes: true, what: "npm run lab -- reset: the app back to its pinned commit, output and sign-ins removed, the app restarted" },
];
const DEV_KINDS = { zero: "from zero", pictures: "pictures", restart: "restart", start: "start", history: "history" };

// Everything the panel knows, in one place
const dev = {
  run: null, waiting: false, // the timeline's run; a new fresh run blanks the tree until its first graph
  timeline: null, tasks: null, log: [], got: 0, // from the last snapshot, and when it came (performance.now)
  state: null, busy: null, note: "", // the output folder, an action under way, and its answer
  tab: "timings",
  stats: { count: 0, bytes: 0, at: 0, graphs: 0 }, // the event stream
  tick: null, poll: null,
  ui: null, // the panel's parts, once built
};

// ---- Formatting
const devSec = (ms) => (ms == null ? "" : `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1)} s`);
// A duration as a person reads it: 4 ms, 210 ms, 1.27 s, 17.8 s
const devDur = (ms) => (ms == null ? "" : ms < 1 ? "<1 ms" : ms < 1000 ? `${Math.round(ms)} ms` : devSec(ms));
const devClock = (at) => new Date(at).toLocaleTimeString([], { hour12: false });
const devKB = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`);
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
// Every message on the event stream, counted
function devSeen(text) {
  const s = dev.stats;
  s.count++;
  s.bytes = text.length;
  s.at = Date.now();
  if (text.includes('"graph":{')) s.graphs++;
}
// Each snapshot's timelines and log; a new fresh run blanks the tree
function devReceive(snapshot) {
  if (!LIVE?.devTools || !snapshot.timeline) return;
  if (snapshot.devToken) LIVE.devTools.token = snapshot.devToken; // a restarted host has a new one
  const tl = snapshot.timeline;
  if (dev.run && tl.run !== dev.run && tl.fresh) { dev.waiting = true; stage.classList.add("dev-blank"); }
  Object.assign(dev, { run: tl.run, timeline: tl, tasks: snapshot.tasks ?? null, log: snapshot.log ?? dev.log, got: performance.now() });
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
  if (trafficOn) renderTraffic();
}

// ---- Opening, polling, acting
const devIsOpen = () => !!dev.ui && !dev.ui.panel.hidden;
function devSetOpen(open) {
  if (!dev.ui) return;
  dev.ui.panel.hidden = !open;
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
function devSetTab(tab) {
  dev.tab = DEV_TABS.includes(tab) ? tab : "timings";
  try { localStorage.setItem(DEV_KEYS.tab, dev.tab); } catch {}
  devRender();
}

// ---- Small parts
function devButton(label, onClick, cls = "dev-btn") {
  const b = el("button", cls, label);
  b.type = "button";
  b.addEventListener("click", () => onClick(b));
  return b;
}
// A button that copies what text() gives, and says so for a moment
function devCopy(label, text) {
  return devButton(label, async (b) => {
    try { await navigator.clipboard.writeText(text()); b.textContent = "copied"; } catch { b.textContent = "couldn't copy"; }
    setTimeout(() => { b.textContent = label; }, 1500);
  });
}
function devFacts(title, rows) {
  const box = el("section", "dev-block");
  const dl = el("dl", "dev-facts");
  for (const [k, v] of rows) if (v != null && v !== "") dl.append(el("dt", "", k), el("dd", "", String(v)));
  box.append(el("h3", "dev-h", title), dl);
  return box;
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
// drawn, the leaves drawn) as a hairline down every track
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
// The moments that matter most, large: when the tree and the leaves were
// drawn, when every picture was taken, and how long it all took. A run that
// only retakes pictures has no tree or leaves to time
const DEV_KPIS = { pictures: ["pictures", "total"], history: ["total"] };
function devKpis(tl) {
  const at = (id) => tl.steps.find((s) => s.id === id)?.start;
  const running = devRunning(tl);
  const value = {
    tree: at("tree"), leaves: at("leaves"), pictures: at("pictures-done") ?? at("pictures-none"),
    total: running ? devNow(tl) : Math.max(0, ...tl.steps.map((s) => s.end ?? s.start)),
  };
  const kpi = el("div", "dev-kpis");
  for (const name of DEV_KPIS[tl.kind] ?? ["tree", "leaves", "pictures", "total"]) {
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

// ---- Log, newest first
function devLogView() {
  if (!dev.log.length) return [el("p", "dev-dim", "Nothing logged yet.")];
  const list = el("ol", "dev-log");
  for (const line of dev.log.slice().reverse()) {
    const row = el("li", `dev-line ${line.level}`);
    row.append(el("time", "", devClock(line.at)), el("span", "dev-level", line.level), el("span", "", line.text));
    list.append(row);
  }
  return [list, devToolbar(devCopy("copy log", () => dev.log.map((l) => `${devClock(l.at)} ${l.level.padEnd(5)} ${l.text}`).join("\n")))];
}

// ---- Inspect
function devInspect() {
  const nodes = graph.nodes ?? [];
  const count = (f) => nodes.filter(f).length;
  const pages = (f) => count((n) => n.type === "page" && f(n));
  const src = graph.source ?? {};
  const s = dev.stats;
  const node = selected && model?.byId?.get(selected) ? nodes.find((n) => n.id === selected) : null;
  const bubble = el("label", "dev-check");
  const box = el("input");
  box.type = "checkbox";
  try { box.checked = localStorage.getItem("vibegarden:bubble") === "show"; } catch {}
  box.addEventListener("change", () => { try { if (box.checked) localStorage.setItem("vibegarden:bubble", "show"); else localStorage.removeItem("vibegarden:bubble"); } catch {} });
  bubble.append(box, document.createTextNode(" show the bubble under automation (Playwright, Cypress)"));
  const parts = [
    devFacts("graph", [
      ["name", graph.name],
      ["source", `${(src.frameworks ?? []).join(", ") || "no framework"}${src.guessed ? " (pages guessed)" : ""} · ${src.filesScanned ?? 0} files${src.app ? ` · app in ${src.app}` : ""}`],
      ["journeys", (graph.roles ?? []).map((r) => `${r.label ?? r.name}${r.status === "blocked" ? " (blocked)" : ""}`).join(", ")],
      ["pages", `${pages(() => true)} · ${pages((n) => n.status === "observed")} opened · ${pages((n) => n.status === "source-only")} code only · ${pages((n) => n.status === "blocked")} blocked`],
      ["pictures", `${pages((n) => n.evidence?.some((e) => e.live))} from the garden · ${pages((n) => n.evidence?.some((e) => e.kind === "browser" && !e.live))} from a CLI run`],
      ["tests", `${count((n) => n.type === "test")} · ${count((n) => n.status === "passed")} work · ${count((n) => n.status === "failed")} broken · ${count((n) => n.type === "test" && (n.status === "missing" || n.status === "not-run"))} pending`],
      ["changed", `${pages((n) => n.lastChange)} dated · ${pages((n) => n.behind)} with code behind`],
      ["last cli run", graph.lastRun?.at ? new Date(graph.lastRun.at).toLocaleString() : "none"],
      ["edges", (graph.edges ?? []).length],
      ["test problems", (graph.testProblems ?? []).length || null],
    ]),
    devFacts("viewer", [
      ["mode", mode], ["journey", role], ["selected", selected], ["zoomed in", focused],
      ["camera", `x ${cam.x.toFixed(0)} · y ${cam.y.toFixed(0)} · zoom ${cam.k.toFixed(2)}${userMovedCamera ? " · moved by hand" : ""}`],
      ["stage", liveStage ?? "done"], ["notice", liveNotice],
    ]),
    devFacts("stream", [
      ["received", `${s.count} messages · ${s.graphs} with a graph`],
      ["last", s.at ? `${Math.round((Date.now() - s.at) / 1000)} s ago · ${devKB(s.bytes)}` : "none yet"],
    ]),
    devToolbar(
      devCopy("copy graph", () => JSON.stringify(graph, null, 2)),
      devButton("download graph", () => {
        const a = el("a");
        a.href = URL.createObjectURL(new Blob([JSON.stringify(graph, null, 2)], { type: "application/json" }));
        a.download = `${graph.name}-graph.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }),
      devButton("status.json", () => open(LIVE.status, "_blank")),
      devButton("forget this browser", () => {
        // First-visit behaviour again: the bubble's greeting, the theme, the
        // journey, notes, the last change seen; the panel stays open
        for (const store of [localStorage, sessionStorage]) for (const k of Object.keys(store)) if (k.startsWith("vibegarden") && !Object.values(DEV_KEYS).includes(k)) store.removeItem(k);
        location.reload();
      }),
    ),
    bubble,
  ];
  const json = el("section", "dev-block");
  json.append(el("h3", "dev-h", node ? `${node.type} · ${node.id}` : "open a page or test to see it as JSON"));
  if (node) {
    const pre = el("pre", "dev-json", JSON.stringify(node, null, 2));
    json.append(pre, devToolbar(devCopy("copy node", () => pre.textContent)));
  }
  parts.push(json);
  return parts;
}
const DEV_VIEWS = { timings: devTimings, log: devLogView, inspect: devInspect };

// ---- Drawing: the status line and actions update in place, the view redraws
// The output folder in one quiet line: where, then what it holds
function devStatus() {
  const o = dev.state?.output;
  const line = el("p", "dev-status");
  if (!o) { line.append(el("span", "dev-path", "reading the output folder…")); return line; }
  line.append(el("span", "dev-path", devHome(o.out)));
  line.title = o.out;
  const held = o.exists
    ? [[o.files, "files"], [o.size, ""], [o.pictures, "pictures"], [o.runShots, "run shots"], [o.clips, "clips"], [o.changes, "changes"]].filter(([n]) => n !== 0 && n != null).map(([n, w]) => `${n}${w ? ` ${w}` : ""}`)
    : ["empty"];
  if (o.lastRun) held.push("last run");
  if (o.history) held.push("run history");
  line.append(el("span", "dev-held", held.join(" · ")));
  return line;
}
function devRender() {
  if (!devIsOpen()) return;
  const { actions, note, tabs, view } = dev.ui;
  const status = devStatus();
  dev.ui.status.replaceWith(status);
  dev.ui.status = status;
  const busy = dev.busy ?? dev.state?.busy ?? null;
  for (const b of actions) {
    const a = DEV_ACTIONS.find((x) => x.id === b.dataset.action);
    b.textContent = dev.busy === a.id ? `${a.label}…` : a.label;
    b.disabled = !!busy;
  }
  note.textContent = dev.note || (busy ? `busy: ${DEV_ACTIONS.find((a) => a.id === busy)?.label ?? busy}` : "");
  for (const t of tabs) {
    const on = t.dataset.tab === dev.tab;
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
  }
  const keep = view.scrollTop;
  view.replaceChildren(...DEV_VIEWS[dev.tab]());
  view.scrollTop = keep;
  // A running step's bar and time keep moving
  clearTimeout(dev.tick);
  if (dev.tab === "timings" && (devRunning(dev.timeline) || devRunning(dev.tasks))) dev.tick = setTimeout(devRender, 200);
}

// ---- Built once
function setupDev() {
  if (!LIVE?.devTools) return;
  const button = el("button", "dev-open", "Dev");
  Object.assign(button, { id: "devOpen", type: "button", title: "Working on Vibegarden: reset, timings, log, inspect (Shift+D)" });
  button.setAttribute("aria-controls", "devPanel");
  button.setAttribute("aria-expanded", "false");
  $("changesOpen").parentElement.prepend(button);

  const panel = el("section", "dev-panel");
  Object.assign(panel, { id: "devPanel", hidden: true });
  panel.setAttribute("aria-label", "Dev");
  const title = el("div", "dev-title");
  const name = el("span", "dev-name");
  name.append(el("span", "dev-prompt", "❯"), document.createTextNode(" vibegarden dev"));
  const tabList = el("div", "dev-tabs");
  tabList.setAttribute("role", "tablist");
  const tabs = DEV_TABS.map((id) => {
    const t = devButton(id, () => devSetTab(id), "dev-tab");
    t.dataset.tab = id;
    t.setAttribute("role", "tab");
    return t;
  });
  // Arrow keys move between tabs, as in any tab list
  tabList.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = DEV_TABS[(DEV_TABS.indexOf(dev.tab) + step + DEV_TABS.length) % DEV_TABS.length];
    devSetTab(next);
    tabs.find((t) => t.dataset.tab === next).focus();
  });
  tabList.append(...tabs);
  const close = devButton("×", () => devSetOpen(false), "dev-close");
  close.setAttribute("aria-label", "Close dev panel");
  title.append(name, tabList, close);

  const actions = DEV_ACTIONS.filter((a) => !a.lab || LIVE.devTools.lab).map((a) => {
    const b = devButton(a.label, () => devAct(a.id), `dev-btn${a.wipes ? " wipes" : ""}`);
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
  $("summary").append(panel);
  dev.ui = { panel, button, status, actions, note, tabs, view };

  button.addEventListener("click", () => devSetOpen(panel.hidden));
  panel.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); devSetOpen(false); button.focus(); } });
  addEventListener("keydown", (e) => {
    if (e.code !== "KeyD" || !e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName)) return;
    e.preventDefault();
    devSetOpen(panel.hidden);
  });
  // The open page or test, as it changes, in inspect
  addEventListener("click", (e) => { if (dev.tab === "inspect" && devIsOpen() && !panel.contains(e.target)) setTimeout(devRender, 400); });
  try {
    const tab = localStorage.getItem(DEV_KEYS.tab);
    if (DEV_TABS.includes(tab)) dev.tab = tab;
    if (localStorage.getItem(DEV_KEYS.open) === "1") devSetOpen(true);
  } catch {}
}
