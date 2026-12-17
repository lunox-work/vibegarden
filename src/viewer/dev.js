// ---------- Dev: working on Vibegarden itself ------------------------------------------------------
// Only in a live page with LIVE.devTools: VIBEGARDEN_DEVTOOLS=1 from a
// checkout of the repository (devToolsOn in src/host/dev.mjs), off by
// default, the lab included. A floating bubble at the bottom right, or
// Shift+D, grows into a terminal-like panel for debugging the whole experience: each stage's
// timing as a live waterfall (reading the code, the pictures at each size,
// the history index), each step open to what it did: a page of a picture
// pass, a version and a page of the before and after index, a behaviour
// example, every one with its phases and why the long ones were long
// (src/work-log.mjs, asked for while the panel is open). Actions under it: start from zero (the output
// folder removed, the garden grown from the code as on a first run),
// restart, retake pictures, the lab's history index, the whole lab reset.
// A reset blanks the tree, and the new run's first graph grows from the
// ground as on a first visit. Never in a saved file or for a vibecoder, so
// its words are a developer's and stay out of the Words people see table.
const DEV_KEYS = { open: "vibegarden:dev-panel", tab: "vibegarden:dev-tab" };
const DEV_TABS = [
  { id: "garden", label: "garden" },
  { id: "compare", label: "before and after" },
  { id: "behavior", label: "behaviour" },
  { id: "lab", label: "lab" },
];
// Whose time a phase was, by its kind
const DEV_PHASES = { app: "the app answering", wait: "held on purpose", work: "Vibegarden's own work" };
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
  indexing: false, // the before and after index is under way
  work: null, workPrint: null, workGot: 0, asking: false, // what each step did, as last drawn, when it came, and a question for it out
  tab: "garden", opened: new Map(), // the tab shown, and the rows opened or closed by hand
  held: false, // a press under way in the view: it isn't redrawn under the pointer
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
const devWorkNow = (log) => (log ? log.now + (performance.now() - dev.workGot) : 0);
const devWorking = (log) => !!log?.rows.some((r) => r.end === null);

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
  if (!LIVE?.devTools) return;
  if (Object.hasOwn(snapshot, "history")) { dev.indexing = !!snapshot.history; devDot(); }
  if (!snapshot.timeline) return;
  if (snapshot.devToken) LIVE.devTools.token = snapshot.devToken; // a restarted host has a new one
  const tl = snapshot.timeline;
  if (dev.run && tl.run !== dev.run && tl.fresh) {
    dev.waiting = true;
    stage.classList.add("dev-blank");
    // An open page goes with the tree it was on, and its history with it
    if (mode === "replay") toTree();
    clearChanges();
  }
  Object.assign(dev, { run: tl.run, timeline: tl, tasks: snapshot.tasks ?? null, got: performance.now() });
  devDot();
  devRender();
}
// The closed bubble shows a run under way with a dot
function devDot() { dev.ui?.button.classList.toggle("running", dev.indexing || devRunning(dev.timeline) || devRunning(dev.tasks)); }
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
  devAskWork();
  // What was done every second, the folder, which takes a walk, every third
  let n = 0;
  dev.poll = setInterval(() => { devAskWork(); if (++n % 3 === 0) devRefresh(); }, 1000);
}
async function devAskWork() {
  if (dev.asking) return;
  dev.asking = true;
  let news = false;
  try {
    const work = await devFetch("work", "GET");
    if (work.ok) {
      // Redrawn for what it says, not for the time it was said at
      const print = JSON.stringify(work, (key, value) => (key === "now" ? undefined : value));
      news = print !== dev.workPrint;
      Object.assign(dev, { work, workPrint: print, workGot: performance.now() });
    }
  } catch {} finally { dev.asking = false; }
  if (news) devRender();
}
async function devRefresh() {
  try { dev.state = await devFetch("state", "GET"); } catch { dev.state = null; }
  devRender({ timings: false });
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

// ---- What was done, row by row
// A row's longest phase, where one stands out: why it took as long as it did
function devWhy(row, now) {
  const phases = row.phases ?? [];
  if (row.end === null) { const p = row.phases?.at(-1); return p ? `${p.name}…` : null; }
  const of = (p) => (p.end ?? now) - p.start, long = phases.reduce((a, p) => (!a || of(p) > of(a) ? p : a), null);
  return long && long.kind !== "rows" && of(long) >= 500 ? `mostly ${long.name}, ${devDur(of(long))}${long.note ? ` (${long.note})` : ""}` : null;
}
const devRowText = (row, now, depth = 1) => {
  const pad = "  ".repeat(depth), line = (name, ms, more, on) => `${pad}${name.padEnd(Math.max(8, 56 - pad.length))} ${`${devDur(ms)}${on ? "…" : ""}`.padStart(9)}${more ? `  ${more}` : ""}`;
  const phases = (row.phases ?? []).map((p) => `  ${line(`- ${p.name}`, (p.end ?? now) - p.start, p.note, p.end === null)}`);
  return [line(row.label, (row.end ?? now) - row.start, row.detail, row.end === null), ...phases, ...(row.rows ?? []).flatMap((r) => devRowText(r, now, depth + 2))];
};
function devTimelineText(title, tl, logs = {}) {
  if (!tl) return [];
  const rows = [`${title} · ${DEV_KINDS[tl.kind] ?? tl.kind} · ${devClock(tl.at)}`];
  for (const s of tl.steps) {
    rows.push(s.mark ? `  ◆ ${s.label} at ${devSec(s.start)}` : `  ${s.label.padEnd(48)} ${(s.end === null ? `${devSec(devNow(tl) - s.start)}…` : devSec(s.end - s.start)).padStart(9)}  from ${devSec(s.start)}${s.detail ? `  ${s.detail}` : ""}`);
    const log = logs[s.n];
    if (log) rows.push(...log.rows.flatMap((r) => devRowText(r, devWorkNow(log), 2)));
  }
  return rows;
}
function devWorkText(title, log) {
  if (!log) return [];
  return [`${title} · ${log.status ?? ""}`, ...Object.entries(log.counts).map(([name, n]) => `  ${n} ${name}`), "", "where the time went, added up", ...log.totals.map((p) => `  ${p.name.padEnd(48)} ${devDur(p.ms).padStart(9)}  ${p.n} times, ${devDur(p.ms / p.n)} each`), "",
    ...log.rows.flatMap((r) => [devClock(log.at + r.start), ...devRowText(r, devWorkNow(log))])];
}
const devLogs = () => (dev.work?.garden && dev.work.garden.run === dev.timeline?.run ? dev.work.garden.steps : {});
const DEV_TEXT = {
  garden: () => devTimelineText("garden", dev.timeline, devLogs()),
  compare: () => devWorkText("before and after", dev.work?.compare),
  behavior: () => devWorkText("behaviour", dev.work?.behavior),
  lab: () => devTimelineText("lab", dev.tasks),
};
// Ticks for a span: about four, on round numbers
function devTicks(span) {
  const step = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 30000, 60000, 120000].find((x) => span / x <= 4) ?? 300000;
  const ticks = [];
  for (let t = 0; t <= span; t += step) ticks.push(t);
  return ticks;
}
// Whether a row is open: as left by hand, else as it opens by itself
const devIsRowOpen = (key, byItself) => dev.opened.get(key) ?? byItself;
// One line of a waterfall: what, its bars from scale.from over scale.span, how long.
// bars: [{ start, end, kind }]; lines: the moments down every track.
// key: the line opens and closes, under that name
function devLine({ label, small = null, start, end, now, scale, bars = null, lines = [], depth = 0, key = null, open = false, cls = "", warn = false }) {
  const on = end === null, ms = (end ?? now) - start, pct = (t) => `${((t - scale.from) / scale.span) * 100}%`, wide = (t) => `${(t / scale.span) * 100}%`;
  const row = el("li", `dev-step${cls ? ` ${cls}` : ""}${on ? " running" : ""}${!on && ms < 10 ? " quick" : ""}${warn ? " warn" : ""}`);
  const said = key ? el("button", "dev-label dev-opens") : el("span", "dev-label");
  if (key) {
    said.type = "button";
    said.dataset.key = key;
    said.setAttribute("aria-expanded", String(open));
    said.addEventListener("click", () => { dev.opened.set(key, !open); devRender(); });
  }
  said.style.setProperty("--depth", depth);
  said.append(el("span", "dev-name-text", label));
  if (small) said.append(el("small", "", small));
  said.title = `${label}${small ? `\n${small}` : ""}`;
  const track = el("span", "dev-track");
  for (const at of lines) { const line = el("i", "dev-ms"); line.style.left = pct(at); track.append(line); }
  for (const b of bars?.length ? bars : [{ start, end }]) {
    const bar = el("i", `dev-bar${b.kind ? ` p-${b.kind}` : ""}${b.end === null ? " on" : ""}`);
    bar.style.left = pct(b.start);
    bar.style.width = `max(${bars?.length ? 1 : 2}px, ${wide((b.end ?? now) - b.start)})`;
    track.append(bar);
  }
  track.title = `from ${devDur(start - scale.from)} to ${on ? "now" : devDur(end - scale.from)}`;
  row.append(said, track, el("span", "dev-time", `${devDur(ms)}${on ? "…" : ""}`));
  return row;
}
// One row of a log and, opened, its phases and the rows under it, on a scale
// of its own. byItself(row): whether it opens without being asked
function devWorkRow(row, { now, scale, key, depth = 0, lines = [], clock = null, byItself = () => false }) {
  const name = `${key}/${row.id}`, has = !!(row.phases?.length || row.rows?.length), open = has && devIsRowOpen(name, byItself(row));
  const small = [clock === null ? null : devClock(clock + row.start), row.detail, devWhy(row, now)].filter(Boolean).join(" · ");
  const out = [devLine({ label: row.label, small, start: row.start, end: row.end, now, scale, bars: row.phases, lines, depth, key: has ? name : null, open, warn: row.state === "warn" })];
  if (!open) return out;
  const own = { from: row.start, span: Math.max(1, (row.end ?? now) - row.start) };
  const under = () => [...(row.dropped ? [devSaid(`${row.dropped} earlier ones not kept`, depth + 1)] : []), ...(row.rows ?? []).flatMap((r) => devWorkRow(r, { now, scale: own, key, depth: depth + 1, byItself }))];
  let placed = false;
  for (const p of row.phases ?? []) {
    out.push(devLine({ label: p.name, small: p.note, start: p.start, end: p.end, now, scale: own, bars: [p], depth: depth + 1, cls: "phase" }));
    if (p.kind === "rows" && !placed) { placed = true; out.push(...under()); }
  }
  if (!placed) out.push(...under());
  return out;
}
function devSaid(text, depth = 0) { const li = el("li", "dev-said", text); li.style.setProperty("--depth", depth); return li; }
// Where the time went, phase by phase, over everything a log saw
function devTotals(log, what) {
  const all = log?.totals.filter((p) => p.ms >= 1) ?? [], sum = all.reduce((n, p) => n + p.ms, 0);
  if (!sum) return null;
  const box = el("section", "dev-block"), head = el("h3", "dev-h");
  head.append(el("span", "", "where the time went"), el("span", "dev-h-end", `${devDur(sum)} ${what}`));
  const bar = el("div", "dev-share");
  for (const kind of Object.keys(DEV_PHASES)) for (const p of all.filter((x) => x.kind === kind)) { const i = el("i", `p-${kind}`); i.style.flexGrow = p.ms; i.title = `${p.name} · ${devDur(p.ms)}`; bar.append(i); }
  const list = el("ul", "dev-shares");
  const item = (kind, name, ms, each) => {
    const li = el("li", "");
    li.append(el("i", `dev-dot${kind ? ` p-${kind}` : ""}`), el("span", "", name), el("em", "", `${devDur(ms)}${each ? ` · ${each} each` : ""}`));
    li.title = DEV_PHASES[kind] ?? "";
    list.append(li);
  };
  for (const p of all.slice(0, 8)) item(p.kind, p.name, p.ms, p.n > 1 ? devDur(p.ms / p.n) : null);
  if (all.length > 8) item("", "the rest", all.slice(8).reduce((n, p) => n + p.ms, 0));
  const key = el("p", "dev-moments");
  for (const [kind, name] of Object.entries(DEV_PHASES)) { const it = el("span", ""); it.append(el("i", `dev-dot p-${kind}`), document.createTextNode(` ${name}`)); key.append(it); }
  box.append(head, bar, list, key);
  return box;
}

// ---- Timings
// A timeline in stretches: a save an hour later doesn't squeeze the start
// into nothing. A new one begins after five quiet seconds
function devStretches(tl) {
  const all = [], now = devNow(tl);
  let end = -Infinity;
  for (const s of tl.steps) {
    if (s.start > end + 5000) all.push([]);
    all.at(-1).push(s);
    end = Math.max(end, s.end ?? now);
  }
  return all;
}
// One stretch as a waterfall on one scale: a time axis, a bar per step from
// its start to its end (to now while it runs), and each moment (the tree
// drawn, the pictures done) as a hairline down every track. logs: what each
// step did, by its n
function devWaterfall(title, tl, all, { total = true, logs = {} } = {}) {
  const now = devNow(tl), running = all.some((s) => s.end === null), from = all[0] === tl.steps[0] ? 0 : all[0].start;
  const steps = all.filter((s) => !s.mark), marks = all.filter((s) => s.mark);
  const span = Math.max(1, ...all.map((s) => s.end ?? s.start), running ? now : 0) - from || 1, scale = { from, span };
  const box = el("section", "dev-block");
  const head = el("h3", "dev-h");
  head.append(el("span", "", title));
  if (total) head.append(el("span", "dev-h-end", running ? `${devDur(now - from)}…` : devDur(span)));
  const list = el("ol", "dev-steps");
  if (steps.length) {
    const axis = el("li", "dev-axis");
    const ticks = el("span", "dev-ticks");
    for (const t of devTicks(span)) { const tick = el("i", "", t === 0 ? "0" : t < 1000 ? `${t} ms` : `${t / 1000} s`); tick.style.left = `${(t / span) * 100}%`; ticks.append(tick); }
    axis.append(el("span", ""), ticks, el("span", ""));
    list.append(axis);
  }
  const lines = marks.map((m) => m.start);
  for (const s of steps) {
    const log = logs[s.n], key = log?.rows.length ? `${tl.run}:${s.n}` : null, open = !!key && devIsRowOpen(key, s.id === "desktop");
    list.append(devLine({ label: s.label, small: s.detail, start: s.start, end: s.end, now, scale, lines, key, open, warn: s.state === "warn" }));
    if (!open) continue;
    if (log.dropped) list.append(devSaid(`${log.dropped} earlier ones not kept`, 1));
    for (const r of log.rows) list.append(...devWorkRow(r, { now: devWorkNow(log), scale, key, depth: 1, lines }));
  }
  box.append(head, list);
  if (marks.length) {
    const moments = el("p", "dev-moments");
    for (const m of marks) { const it = el("span", ""); it.append(el("b", "", "◆"), document.createTextNode(` ${m.label} `), el("em", "", devDur(m.start - from))); moments.append(it); }
    box.append(moments);
  }
  return box;
}
function devKpiRow(cells) {
  const kpi = el("div", "dev-kpis");
  for (const { name, value, live = false, waiting = false } of cells) {
    const cell = el("div", `dev-kpi${waiting ? " waiting" : ""}${live ? " live" : ""}`);
    cell.append(el("strong", "", value), el("span", "", name));
    kpi.append(cell);
  }
  return kpi;
}
// The moments that matter most, large: when the tree was drawn, when every
// picture was taken, and how long it all took. A run that only retakes
// pictures has no tree to time
const DEV_KPIS = { pictures: ["pictures", "total"], history: ["total"] };
function devKpis(tl, all) {
  const at = (id) => tl.steps.find((s) => s.id === id)?.start;
  const running = all.some((s) => s.end === null);
  const value = {
    tree: at("tree"), pictures: at("pictures-done") ?? at("pictures-none"),
    total: running ? devNow(tl) : Math.max(0, ...all.map((s) => s.end ?? s.start)),
  };
  return devKpiRow((DEV_KPIS[tl.kind] ?? ["tree", "pictures", "total"]).map((name) => {
    const ms = value[name], live = name === "total" && running;
    return { name, live, waiting: ms == null, value: ms == null ? "…" : `${devDur(ms)}${live ? "…" : ""}` };
  }));
}
// The garden growing, then what came later, newest first
function devGarden() {
  const tl = dev.timeline;
  if (!tl?.steps.length) return [el("p", "dev-dim", "No timeline yet: it comes with the next snapshot.")];
  const logs = devLogs(), [start, ...later] = devStretches(tl), pass = tl.steps.findLast((s) => s.id === "desktop" && logs[s.n]);
  const name = (title, at) => `${title} · ${devClock(at)}`;
  return [
    devKpis(tl, start), devTotals(pass && logs[pass.n], "over the pages, some side by side"),
    devWaterfall(name(`garden · ${DEV_KINDS[tl.kind] ?? tl.kind}`, tl.at), tl, start, { total: false, logs }),
    ...later.reverse().map((all) => devWaterfall(name("later", tl.at + all[0].start), tl, all, { logs })),
  ].filter(Boolean);
}
// Work done in the background or when it was asked for: what it is at, what
// came of it, where its time went, then each piece, newest first. Each is on
// a scale of its own, its bar beside the longest one's
function devWorkView(log, { what, none }) {
  if (!log) return [el("p", "dev-dim", "Asking the host…")];
  const now = devWorkNow(log), rows = log.rows.toReversed(), running = rows.filter((r) => r.end === null).length;
  const parts = [];
  if (log.status) parts.push(el("p", `dev-doing${running ? " live" : ""}`, log.status));
  const counts = Object.entries(log.counts);
  if (counts.length || running) parts.push(devKpiRow([...(running ? [{ name: "under way", value: String(running), live: true }] : []), ...counts.map(([name, n]) => ({ name, value: String(n) }))]));
  const totals = devTotals(log, what);
  if (totals) parts.push(totals);
  if (!rows.length) { parts.push(el("p", "dev-dim", none)); return parts; }
  const box = el("section", "dev-block"), head = el("h3", "dev-h"), list = el("ol", "dev-steps");
  head.append(el("span", "", "newest first"), el("span", "dev-h-end", log.dropped ? `${log.dropped} earlier ones not kept` : ""));
  const longest = Math.max(1, ...rows.map((r) => (r.end ?? now) - r.start));
  for (const r of rows) list.append(...devWorkRow(r, { now, scale: { from: r.start, span: longest }, key: what, clock: log.at, byItself: (row) => row.end === null && !!row.rows?.length }));
  box.append(head, list);
  parts.push(box);
  return parts;
}
const DEV_VIEWS = {
  garden: devGarden,
  compare: () => devWorkView(dev.work?.compare, { what: "over versions and pages, some side by side", none: "No version has been opened since this garden began. What was kept from before is shown without one." }),
  behavior: () => devWorkView(dev.work?.behavior, { what: "over versions and examples, some side by side", none: "No example has been run since this garden began." }),
  lab: () => devStretches(dev.tasks).reverse().map((all) => devWaterfall(`lab · ${DEV_KINDS[dev.tasks.kind] ?? dev.tasks.kind} · ${devClock(dev.tasks.at + all[0].start)}`, dev.tasks, all)),
};
const devTabIs = (id) => (id === "lab" ? !!dev.tasks : true);
const devTabRuns = (id) => ({ garden: devRunning(dev.timeline), compare: devWorking(dev.work?.compare), behavior: devWorking(dev.work?.behavior), lab: devRunning(dev.tasks) })[id];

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
// timings: false, for the status line and the actions alone
function devRender({ timings = true } = {}) {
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
  if (!devTabIs(dev.tab)) dev.tab = "garden";
  for (const b of dev.ui.tabs) {
    b.hidden = !devTabIs(b.dataset.tab);
    b.setAttribute("aria-pressed", String(b.dataset.tab === dev.tab));
    b.classList.toggle("running", !!devTabRuns(b.dataset.tab));
  }
  if (!timings) return;
  // A running step's bar and time keep moving
  clearTimeout(dev.tick);
  if (devTabRuns(dev.tab)) dev.tick = setTimeout(devRender, 250);
  // Not under a press or a selection: a click would miss what it began on
  const chosen = getSelection();
  if (dev.held || (chosen && !chosen.isCollapsed && view.contains(chosen.anchorNode))) return;
  const keep = view.scrollTop, focused = view.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  view.replaceChildren(...DEV_VIEWS[dev.tab]());
  view.scrollTop = keep;
  if (focused) [...view.querySelectorAll("[data-key]")].find((b) => b.dataset.key === focused)?.focus({ preventScroll: true });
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
  view.addEventListener("pointerdown", () => { dev.held = true; });
  for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => { if (dev.held) setTimeout(() => { dev.held = false; devRender(); }, 0); });
  const tabs = DEV_TABS.map(({ id, label }) => {
    const b = el("button", "dev-tab", label);
    b.type = "button";
    b.dataset.tab = id;
    b.addEventListener("click", () => { dev.tab = id; getSelection()?.removeAllRanges(); view.scrollTop = 0; try { localStorage.setItem(DEV_KEYS.tab, id); } catch {} devRender(); });
    return b;
  });
  const bar = el("div", "dev-tabs");
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", "What to look at");
  bar.append(...tabs, devCopy("copy", () => DEV_TEXT[dev.tab]().join("\n")));
  panel.append(title, bar, view, foot);
  app.append(button, panel);
  dev.ui = { panel, button, status, actions, note, view, tabs };

  button.addEventListener("click", () => devSetOpen(!devIsOpen()));
  panel.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); devSetOpen(false); button.focus(); } });
  addEventListener("keydown", (e) => {
    if (e.code !== "KeyD" || !e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName)) return;
    e.preventDefault();
    devSetOpen(!devIsOpen());
  });
  try {
    const tab = localStorage.getItem(DEV_KEYS.tab);
    if (DEV_TABS.some((x) => x.id === tab)) dev.tab = tab;
    if (localStorage.getItem(DEV_KEYS.open) === "1") devSetOpen(true);
  } catch {}
}
