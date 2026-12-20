// ---------- Dev: working on Vibegarden itself ------------------------------------------------------
// Only in a live page with LIVE.devTools: VIBEGARDEN_DEVTOOLS=1 from a
// checkout of the repository (devToolsOn in src/host/dev.mjs), off by
// default, the lab included. A floating bubble at the bottom right, or
// Shift+D, grows into a terminal-like panel for debugging the whole experience: each stage's
// timing as a live waterfall, latest on top, its slow steps alone (reading the code, the pictures at each size),
// each step open to what it did: a page of a picture pass, and the history in
// its two parts, visual (each version and page of it) and logic (each
// example), every one with its phases and why the long ones were long
// (src/work-log.mjs, asked for while the panel is open). Apart from those, at
// the right, settings: what the app is built on, who uses it, and how the garden
// got in as each of them, try by try (src/app-profile.mjs,
// src/signin-report.mjs). Under it, Reset Vibegarden: all of it (the output
// folder and the sign-ins removed, everything grown as on a first run), the
// tree with its pictures, or the history; and at the right the sign-ins alone. Visual and logic
// are reset together: one pass over the same changes builds both, the second
// waiting on the first. A reset of the tree blanks it, and the new run's first
// graph grows from the ground as on a first visit. Never in a saved file or
// for a vibecoder, so its words are a developer's and stay out of the Words
// people see table.
// Lean: a step quicker than this is only counted, not drawn
const DEV_SLOW_MS = 100;
const DEV_KEYS = { open: "vibegarden:dev-panel", tab: "vibegarden:dev-tab" };
const DEV_TABS = [
  { id: "tree", label: "tree", icon: "tree" },
  { id: "history", label: "history", icon: "history" },
  // Its id stays lunox: the tab kept in the browser and the host call
  { id: "lunox", label: "settings", icon: "settings", end: true },
];
// The history's two parts, each said on its own
const DEV_HISTORY = [
  { id: "visual", label: "visual", what: "over versions and pages, some side by side", none: "No version has been opened since this garden began. What was kept from before is shown without one." },
  { id: "logic", label: "logic", what: "over versions and examples, some side by side", none: "No example has been run since this garden began." },
];
const DEV_ACTIONS = [
  { id: "all", icon: "restart", label: "all", wipes: true, what: "As if Vibegarden had never run on this app: remove ~/.vibegarden/<app> (the pictures, the visual and logic history, the copy of the prompts) and every saved sign-in, then grow all of it again" },
  { id: "tree", icon: "tree", label: "tree", what: "Remove the garden's own pictures, then grow the tree from the code and take every page again; the history stays" },
  { id: "history", icon: "history", label: "history", what: "Remove the visual and logic history, then build both again from every change; the tree, the copy of the prompts and the outcomes you kept stay" },
  { id: "auth", icon: "key", label: "auth", end: true, what: "Forget every saved sign-in of this app's, the sign-in window's own Chrome profile, and what was seen signed in, then try again from none. This browser's own sign-in isn't touched, so it may be taken again" },
];
const DEV_KINDS = { all: "all reset", tree: "tree reset", start: "start" };
// The panel's icons, 16 px on a 24 grid, drawn in the text's colour
// Filled, on a 24 grid, as Chrome's DevTools draws them: the panel's own
// buttons, and the states a line can be in (devState), each in its colour
const DEV_ICONS = {
  restart: '<path d="M12 20q-3.35 0-5.675-2.325T4 12q0-3.35 2.325-5.675T12 4q1.725 0 3.3.712T18 6.75V4h2v7h-7V9h4.2q-.8-1.4-2.187-2.2T12 6Q9.5 6 7.75 7.75T6 12q0 2.5 1.75 4.25T12 18q1.925 0 3.475-1.1T17.65 14h2.1q-.7 2.65-2.85 4.325T12 20Z"/>',
  history: '<path d="M12 21q-3.45 0-6.012-2.287T3.05 13H5.1q.35 2.6 2.313 4.3T12 19q2.925 0 4.963-2.037T19 12q0-2.925-2.037-4.962T12 5q-1.725 0-3.225.8T6.25 8H9v2H3V4h2v2.35q1.275-1.6 3.113-2.475T12 3q1.875 0 3.513.713t2.85 1.924q1.212 1.213 1.925 2.85T21 12q0 1.875-.712 3.513t-1.925 2.85q-1.213 1.212-2.85 1.925T12 21Zm2.8-4.8L11 12.4V7h2v4.6l3.2 3.2Z"/>',
  key: '<path fill-rule="evenodd" d="M7 18q-2.5 0-4.25-1.75T1 12q0-2.5 1.75-4.25T7 6q1.675 0 3.038.825T12.2 9H21l3 3-4.5 4.5-2-1.5-2 1.5-2.125-1.5H12.2q-.8 1.35-2.163 2.175T7 18Zm0-4q.825 0 1.413-.587T9 12q0-.825-.587-1.412T7 10q-.825 0-1.412.588T5 12q0 .825.588 1.413T7 14Z"/>',
  close: '<path d="M6.4 19 5 17.6l5.6-5.6L5 6.4 6.4 5l5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6Z"/>',
  terminal: '<path fill-rule="evenodd" d="M4 20q-.825 0-1.412-.587T2 18V6q0-.825.588-1.412T4 4h16q.825 0 1.413.588T22 6v12q0 .825-.587 1.413T20 20Zm3.4-3 5-5-5-5L6 8.4l3.6 3.6L6 15.6Zm4.6 0h6v-2h-6Z"/>',
  // The tabs: a tree, a clock-back (history, above), a cog
  tree: '<path d="M12 2 6.5 10h3L5 17h5.25v5h3.5v-5H19l-4.5-7h3Z"/>',
  settings: '<path fill-rule="evenodd" d="m19.43 12.98.04-.98-.04-.98 2.11-1.65a.5.5 0 0 0 .12-.64l-2-3.46a.5.5 0 0 0-.61-.22l-2.49 1a7.3 7.3 0 0 0-1.69-.98l-.38-2.65A.49.49 0 0 0 14 2h-4a.49.49 0 0 0-.49.42l-.38 2.65c-.61.25-1.17.59-1.69.98l-2.49-1a.5.5 0 0 0-.61.22l-2 3.46a.5.5 0 0 0 .12.64l2.11 1.65-.04.98.04.98-2.11 1.65a.5.5 0 0 0-.12.64l2 3.46c.13.22.39.31.61.22l2.49-1c.52.4 1.08.73 1.69.98l.38 2.65c.03.24.24.42.49.42h4c.25 0 .46-.18.49-.42l.38-2.65c.61-.25 1.17-.59 1.69-.98l2.49 1c.23.09.49 0 .61-.22l2-3.46a.5.5 0 0 0-.12-.64ZM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z"/>',
  // States
  error: '<path fill-rule="evenodd" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1 5h2v7h-2Zm0 9h2v2h-2Z"/>',
  warning: '<path fill-rule="evenodd" d="M12 2.5 1 21.5h22Zm-1 7h2v6h-2Zm0 8h2v2h-2Z"/>',
  info: '<path fill-rule="evenodd" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1 8h2v7h-2Zm0-4h2v2h-2Z"/>',
  success: '<path fill-rule="evenodd" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1.4 14.6-4.3-4.3 1.4-1.4 2.9 2.9 6.3-6.3 1.4 1.4Z"/>',
  running: '<path fill-rule="evenodd" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-2 5.5 6 4.5-6 4.5Z"/>',
  off: '<path fill-rule="evenodd" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM7 11h10v2H7Z"/>',
};
function devIcon(name, size = 16) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", width: size, height: size, fill: "currentColor", "aria-hidden": "true", class: "dev-icon" })) svg.setAttribute(k, v);
  svg.innerHTML = DEV_ICONS[name];
  return svg;
}
// A line's state, in its colour: error, warning, info, success, running, off
function devState(kind, size = 13) {
  const svg = devIcon(kind, size);
  svg.setAttribute("class", `dev-icon dev-state s-${kind}`);
  return svg;
}
// A count that says something went wrong is a warning
const devBad = (name) => /didn.t|couldn.t|not |fail|stuck|broke|error/i.test(name);

// Everything the panel knows, in one place
const dev = {
  run: null, waiting: false, // the timeline's run; a new run blanks the tree until its first graph
  timeline: null, got: 0, // from the last snapshot, and when it came (performance.now)
  state: null, busy: null, note: "", // the output folder, an action under way, and its answer
  work: null, workPrint: null, workGot: 0, asking: false, // what each step did, as last drawn, when it came, and a question for it out
  app: null, appPrint: null, askingApp: false, // the app and its users, for lunox, asked for while it is shown
  tab: "tree", opened: new Map(), // the tab shown, and the rows opened or closed by hand
  held: false, // a press under way in the view: it isn't redrawn under the pointer
  tick: null, poll: null,
  ui: null, // the panel's parts, once built
};

// ---- Formatting
const devSec = (ms) => (ms == null ? "" : `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1)} s`);
// A duration as a person reads it: 4 ms, 210 ms, 1.27 s, 17.8 s
const devDur = (ms) => (ms == null ? "" : ms < 1 ? "<1 ms" : ms < 1000 ? `${Math.round(ms)} ms` : devSec(ms));
const devClock = (at) => new Date(at).toLocaleTimeString([], { hour12: false });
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
// Each snapshot's timeline; a new run blanks the tree
function devReceive(snapshot) {
  if (!LIVE?.devTools) return;
  if (!snapshot.timeline) return;
  if (snapshot.devToken) LIVE.devTools.token = snapshot.devToken; // a restarted host has a new one
  const tl = snapshot.timeline;
  if (dev.run && tl.run !== dev.run) {
    dev.waiting = true;
    stage.classList.add("dev-blank");
    // An open page goes with the tree it was on, and its history with it
    if (mode === "replay") toTree();
    clearChanges();
  }
  Object.assign(dev, { run: tl.run, timeline: tl, got: performance.now() });
  devDot();
  devRender();
}
// The closed bubble shows a run under way with a dot
function devDot() { dev.ui?.button.classList.toggle("running", devRunning(dev.timeline)); }
const devWantsGraph = () => dev.waiting;
// The first graph of a new run: drawn as a first visit draws it
function devFreshGraph(next) {
  dev.waiting = false;
  stage.classList.remove("dev-blank");
  changesFromGraph(next);
  graph = shownJourneys(linkViews(next));
  liveKey = graphKey(linkViews(next));
  deriveHeadline();
  promptCtx = promptContext(graph);
  base = baseOf(graph);
  setRole(graph.roles.some((r) => r.name === role) ? role : openingJourney());
  renderHeadline();
  renderChanges();
  // The list went with the old run: the newest again, should their message
  // have come before it did
  if (LIVE?.changesUrl && !allChanges().length) askChanges().then(changesReceive, (error) => console.warn(error));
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
  devAskApp();
  dev.poll = setInterval(() => { devAskWork(); devAskApp(); if (++n % 3 === 0) devRefresh(); }, 1000);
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
async function devAskApp() {
  if (dev.askingApp || dev.tab !== "lunox") return;
  dev.askingApp = true;
  let news = false;
  try {
    const said = await devFetch("app", "GET");
    const print = JSON.stringify(said);
    if (said.ok && print !== dev.appPrint) { news = true; Object.assign(dev, { app: said, appPrint: print }); }
  } catch {} finally { dev.askingApp = false; }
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
    dev.note = `That didn't work: ${error.message}`;
  }
  dev.busy = null;
  devRefresh();
  devAskApp();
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
const devToolbar = (...buttons) => { const bar = el("div", "dev-toolbar"); bar.append(...buttons); return bar; };

// ---- What was done, row by row
// A row's longest phase, where one stands out: why it took as long as it did
function devWhy(row, now) {
  const phases = row.phases ?? [];
  if (row.end === null) { const p = row.phases?.at(-1); return p ? `${p.name}…` : null; }
  const of = (p) => (p.end ?? now) - p.start, long = phases.reduce((a, p) => (!a || of(p) > of(a) ? p : a), null);
  return long && long.kind !== "rows" && of(long) >= 500 ? `mostly ${long.name}, ${devDur(of(long))}${long.note ? ` (${long.note})` : ""}` : null;
}
const devLogs = () => (dev.work?.garden && dev.work.garden.run === dev.timeline?.run ? dev.work.garden.steps : {});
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
  const name = el("span", "dev-name-text", label);
  if (warn) name.prepend(devState("warning"));
  else if (on) name.prepend(devState("running"));
  said.append(name);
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
  // Lean: a row's line under it only with the row opened
  const out = [devLine({ label: row.label, small: open ? small : null, start: row.start, end: row.end, now, scale, bars: row.phases, lines, depth, key: has ? name : null, open, warn: row.state === "warn" })];
  if (!open) return out;
  const own = { from: row.start, span: Math.max(1, (row.end ?? now) - row.start) };
  // Newest first, as in the history tab; what wasn't kept is older still
  const under = () => [...(row.rows ?? []).toReversed().flatMap((r) => devWorkRow(r, { now, scale: own, key, depth: depth + 1, byItself })), ...(row.dropped ? [devSaid(`${row.dropped} earlier ones not kept`, depth + 1)] : [])];
  let placed = false;
  for (const p of row.phases ?? []) {
    out.push(devLine({ label: p.name, small: p.note, start: p.start, end: p.end, now, scale: own, bars: [p], depth: depth + 1, cls: "phase" }));
    if (p.kind === "rows" && !placed) { placed = true; out.push(...under()); }
  }
  if (!placed) out.push(...under());
  return out;
}
function devSaid(text, depth = 0) { const li = el("li", "dev-said"); li.append(devState("info", 12), document.createTextNode(text)); li.style.setProperty("--depth", depth); return li; }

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
  const steps = all.filter((s) => !s.mark);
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
  // Lean: no lines for the moments (the big numbers say them)
  const lines = [];
  // A reverse waterfall: the step that began last on top, as the history tab
  // has its newest first
  const latest = steps.map((s, i) => [s, i]).sort((a, b) => b[0].start - a[0].start || b[1] - a[1]).map(([s]) => s);
  // Only the slow steps, a running one or one that went wrong: the quick
  // ones are counted under them
  const slow = (s) => s.end === null || s.state === "warn" || s.end - s.start >= DEV_SLOW_MS;
  const quick = latest.filter((s) => !slow(s)).length;
  for (const s of latest.filter(slow)) {
    const log = logs[s.n], key = log?.rows.length ? `${tl.run}:${s.n}` : null, open = !!key && devIsRowOpen(key, false);
    list.append(devLine({ label: s.label, start: s.start, end: s.end, now, scale, lines, key, open, warn: s.state === "warn" }));
    if (!open) continue;
    // An opened step's rows newest first, as in the history tab
    for (const r of log.rows.toReversed()) list.append(...devWorkRow(r, { now: devWorkNow(log), scale, key, depth: 1, lines }));
    if (log.dropped) list.append(devSaid(`${log.dropped} earlier ones not kept`, 1));
  }
  if (quick) list.append(devSaid(`+ ${quick} quick ${quick === 1 ? "step" : "steps"}`));
  box.append(head, list);
  return box;
}
function devKpiRow(cells) {
  const kpi = el("div", "dev-kpis");
  for (const { name, value, live = false, waiting = false } of cells) {
    const cell = el("div", `dev-kpi${waiting ? " waiting" : ""}${live ? " live" : ""}`);
    const big = el("strong", "", value);
    if (devBad(name) && Number(value) > 0) { cell.classList.add("bad"); big.prepend(devState("warning", 16)); }
    cell.append(big, el("span", "", name));
    kpi.append(cell);
  }
  return kpi;
}
// The moments that matter most, large: when the tree was drawn, when every
// picture was taken, and how long it all took
function devKpis(tl, all) {
  const at = (id) => tl.steps.find((s) => s.id === id)?.start;
  const running = all.some((s) => s.end === null);
  const value = {
    tree: at("tree"), pictures: at("pictures-done") ?? at("pictures-none"),
    total: running ? devNow(tl) : Math.max(0, ...all.map((s) => s.end ?? s.start)),
  };
  return devKpiRow(["tree", "pictures", "total"].map((name) => {
    const ms = value[name], live = name === "total" && running;
    return { name, live, waiting: ms == null, value: ms == null ? "…" : `${devDur(ms)}${live ? "…" : ""}` };
  }));
}
// The tree growing, then what came later, newest first
function devTree() {
  const tl = dev.timeline;
  if (!tl?.steps.length) return [el("p", "dev-dim", "No timeline yet: it comes with the next snapshot.")];
  const logs = devLogs(), [start, ...later] = devStretches(tl);
  const name = (title, at) => `${title} · ${devClock(at)}`;
  return [
    devKpis(tl, start),
    devWaterfall(name(`tree · ${DEV_KINDS[tl.kind] ?? tl.kind}`, tl.at), tl, start, { total: false, logs }),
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
  if (log.status) parts.push(devDoing(log.status, running ? "running" : devBad(log.status) ? "warning" : /\b(done|complete|finished|up to date)\b/i.test(log.status) ? "success" : "info", !!running));
  const counts = Object.entries(log.counts);
  if (counts.length || running) parts.push(devKpiRow([...(running ? [{ name: "under way", value: String(running), live: true }] : []), ...counts.map(([name, n]) => ({ name, value: String(n) }))]));
  // Lean: what it is at and what came of it
  if (!rows.length && !log.status) parts.push(el("p", "dev-dim", none));
  return parts;
}
// Its two parts one under the other, each with its name over it
const devHistory = () => DEV_HISTORY.map(({ id, label, what, none }) => {
  const part = el("section", "dev-part");
  part.append(el("h2", "dev-part-name", label), ...devWorkView(dev.work?.[id], { what, none }));
  return part;
});

// ---- lunox: the app, its users, and how the garden got in as each
const DEV_WAYS = { saved: "saved sign-in", dev: "dev sign-in", browser: "this browser's sign-in", window: "sign-in window", demo: "demo login" };
const DEV_STATES = { in: "in", no: "no", demo: "demo", off: "off" };
const devPages = (u) => (u.pages.demo && !u.pages.opened ? `${u.pages.demo} of ${u.pages.all} by demo login` : `${u.pages.opened} of ${u.pages.all} pages${u.pages.demo ? `, ${u.pages.demo} by demo login` : ""}`);
// Pages seen, as a fraction: 18/22, with a demo login's marked
const devPagesShort = (u) => `${u.pages.opened || u.pages.demo}/${u.pages.all}${u.pages.demo && !u.pages.opened ? " demo" : ""}`;
const devTryWhen = (t) => [t.at ? devClock(t.at) : null, t.end && t.end - t.at >= 100 ? devDur(t.end - t.at) : null, t.n > 1 ? `${t.n} times` : null].filter(Boolean).join(" · ");
// In as them, nothing to see, a demo login, or not tried: DevTools' marks
const DEV_MARKS = { in: "success", no: "error", demo: "warning", off: "off" };
const devMark = (state) => { const svg = devState(DEV_MARKS[DEV_STATES[state]] ?? "off", 13); svg.classList.add("dev-mark"); return svg; };
// The line over a view, with its state in front
function devDoing(text, kind, live = false) {
  const p = el("p", `dev-doing${live ? " live" : ""}`);
  p.append(devState(kind, 14), el("span", "", text));
  return p;
}
function devBlock(title, end = null) {
  const box = el("section", "dev-block"), head = el("h3", "dev-h");
  head.append(el("span", "", title));
  if (end) head.append(el("span", "dev-h-end", end));
  box.append(head);
  return box;
}
// At a glance: what was found, one line each, where it was found on hover;
// what wasn't, together on one dim line
function devFacts(profile) {
  const box = devBlock("app"), list = el("dl", "dev-facts"), missing = [];
  for (const l of profile.lines) {
    if (!l.value) { missing.push(l.label); continue; }
    const value = el("dd", "", l.value);
    if (!l.sure) value.append(el("em", "", " (unused?)"));
    value.title = [l.where.join(", "), l.sure ? "" : "named in package.json, use not seen"].filter(Boolean).join("\n");
    list.append(el("dt", "", l.label), value);
  }
  if (missing.length) list.append(el("dt", "", "none"), el("dd", "unknown", missing.join(", ")));
  if (profile.problem) box.append(devDoing(`The code couldn't be read: ${profile.problem}`, "error"));
  box.append(list);
  return box;
}
// Who the code tells apart, which the users come from
function devPeople(people) {
  if (!people.length) return null;
  const box = devBlock("roles in the code"), list = el("dl", "dev-facts");
  for (const p of people) { const value = el("dd", "", p.values.join(", ")); value.title = p.where.join(", "); list.append(el("dt", "", p.name), value); }
  box.append(list);
  return box;
}
function devTry(t) {
  const li = el("li", "dev-try"), said = el("span", "dev-try-said");
  said.append(el("b", "", DEV_WAYS[t.way] ?? t.way), document.createTextNode(` ${t.outcome}`));
  if (t.why) said.append(el("small", "", t.why));
  li.append(devMark(t.state), said, el("span", "dev-try-when", devTryWhen(t)));
  return li;
}
function devUser(u) {
  const key = `user:${u.who}`, has = !!(u.tried.length || u.bare.length || u.missing.length), open = has && devIsRowOpen(key, u.state === "no");
  const li = el("li", "dev-user"), head = el(has ? "button" : "div", `dev-user-head${has ? " dev-opens" : ""}`);
  if (has) {
    head.type = "button";
    head.dataset.key = key;
    head.setAttribute("aria-expanded", String(open));
    head.addEventListener("click", () => { dev.opened.set(key, !open); devRender(); });
  }
  // One line: their mark, who, how the garden got in, pages seen; what they
  // see in words on hover
  head.append(devMark(u.state), el("strong", "", u.name), el("span", "dev-user-how", u.how), el("span", "dev-user-pages", devPagesShort(u)));
  head.title = `${devPages(u)}\n${u.sees}`;
  li.append(head);
  if (!open) return li;
  const body = el("div", "dev-user-body");
  if (u.tried.length) { const tries = el("ol", "dev-tries"); tries.append(...u.tried.toReversed().map(devTry)); body.append(tries); }
  const said = (name, rows) => { if (!rows.length) return; const p = el("p", "dev-user-pages-said"); p.append(el("b", "", name), document.createTextNode(` ${rows.slice(0, 8).join(", ")}${rows.length > 8 ? ` and ${rows.length - 8} more` : ""}`)); body.append(p); };
  said("bare", u.bare.map((s) => `${s.path} (${s.why})`));
  said("may be short of data", u.missing.map((m) => `${m.path} (${m.requests.join(", ")} held back)`));
  li.append(body);
  return li;
}
// Each user's dev sign-in, by name only (a path without its query, a
// cookie's name), the door the code shows, and, for those with none, the
// setting to copy, or for an app with no door what to ask a coding agent
function devSignins(d) {
  if (!d) return null;
  const box = devBlock("dev sign-in"), list = el("dl", "dev-facts dev-signins");
  if (d.door) { const value = el("dd", "", d.door.names); value.title = d.door.where.join(", "); list.append(el("dt", "", "in the code"), value); }
  for (const u of d.users) list.append(el("dt", "", u.name), el("dd", u.set ? "" : "unknown", u.set ? (u.set.way === "open" ? `opens ${u.set.at}` : `cookie ${u.set.at}`) : "none set"));
  for (const who of d.stray) list.append(el("dt", "", who), el("dd", "unknown", "set, but no such user is drawn"));
  box.append(list);
  const say = (lead, text) => { const p = el("p", "dev-user-pages-said"); p.append(el("b", "", lead), document.createTextNode(` ${text}`)); box.append(p); };
  if (d.prompt) say("no door in the code: ask your coding agent", d.prompt);
  if (d.copy) say("in .vibegarden/tests.json", d.copy);
  return box;
}
function devLunox() {
  const said = dev.app;
  if (!said) return [el("p", "dev-dim", "Asking the host…")];
  if (said.status) return [devDoing(said.status, "running", true)];
  // The marks say who got in, so no sentence over them
  const users = devBlock("users"), list = el("ul", "dev-users");
  list.append(...said.users.map(devUser));
  users.append(list);
  return [users, devSignins(said.dev), devFacts(said.profile), devPeople(said.profile.people)].filter(Boolean);
}
const DEV_VIEWS = { tree: devTree, history: devHistory, lunox: devLunox };
const devTabRuns = (id) => (id === "lunox" ? false : id === "tree" ? devRunning(dev.timeline) : DEV_HISTORY.some((part) => devWorking(dev.work?.[part.id])));

// ---- Drawing: the actions update in place, the timings redraw
// timings: false, for the actions alone
function devRender({ timings = true } = {}) {
  if (!devIsOpen()) return;
  const { actions, note, view } = dev.ui;
  const busy = dev.busy ?? dev.state?.busy ?? null;
  for (const b of actions) {
    const a = DEV_ACTIONS.find((x) => x.id === b.dataset.action);
    b.querySelector(".dev-btn-text").textContent = dev.busy === a.id ? `${a.label}…` : a.label;
    b.classList.toggle("busy", busy === a.id);
    b.disabled = !!busy;
  }
  note.textContent = dev.note || (busy ? `resetting: ${busy}` : "");
  for (const b of dev.ui.tabs) {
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

  const actions = DEV_ACTIONS.map((a) => {
    const b = devButton(a.label, () => devAct(a.id), { cls: `dev-btn${a.wipes ? " wipes" : ""}${a.end ? " end" : ""}`, icon: a.icon });
    b.dataset.action = a.id;
    b.title = a.what;
    return b;
  });
  // The output folder and what resets it sit under the view: read often,
  // acted on now and then
  const foot = el("div", "dev-foot");
  const note = el("p", "dev-note");
  note.setAttribute("role", "status");
  const resets = devToolbar(...actions), over = el("h3", "dev-h", "reset vibegarden");
  over.id = "devReset";
  resets.setAttribute("role", "group");
  resets.setAttribute("aria-labelledby", over.id);
  // Lean: the output folder's line is kept out of the panel
  foot.append(over, resets, note);
  const view = el("div", "dev-view");
  view.addEventListener("pointerdown", () => { dev.held = true; });
  for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => { if (dev.held) setTimeout(() => { dev.held = false; devRender(); }, 0); });
  const tabs = DEV_TABS.map(({ id, label, icon, end }) => {
    const b = el("button", `dev-tab${end ? " end" : ""}`);
    b.append(devIcon(icon, 14), el("span", "", label));
    b.type = "button";
    b.dataset.tab = id;
    b.addEventListener("click", () => { dev.tab = id; getSelection()?.removeAllRanges(); view.scrollTop = 0; try { localStorage.setItem(DEV_KEYS.tab, id); } catch {} devRender(); devAskApp(); });
    return b;
  });
  const bar = el("div", "dev-tabs");
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", "What to look at");
  bar.append(...tabs);
  panel.append(title, bar, view, foot);
  app.append(button, panel);
  dev.ui = { panel, button, actions, note, view, tabs };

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
