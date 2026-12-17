// ---------- Dev: working on Vibegarden itself ------------------------------------------------------
// Only in a live page with LIVE.devTools: VIBEGARDEN_DEVTOOLS=1 from a
// checkout of the repository (devToolsOn in src/host/dev.mjs), off by
// default, the lab included. A floating bubble at the bottom right, or
// Shift+D, grows into a terminal-like panel for debugging the whole experience: each stage's
// timing as a live waterfall (reading the code, the pictures at each size),
// each step open to what it did: a page of a picture pass, and the history in
// its two parts, visual (each version and page of it) and logic (each
// example), every one with its phases and why the long ones were long
// (src/work-log.mjs, asked for while the panel is open). Apart from those, at
// the right, lunox: what the app is built on, who uses it, and how the garden
// got in as each of them, try by try (src/app-profile.mjs,
// src/signin-report.mjs). Under it, Reset Vibegarden: all of it (the output
// folder and the sign-ins removed, everything grown as on a first run), the
// tree with its pictures, or the history; and at the right the sign-ins alone. Visual and logic
// are reset together: one pass over the same changes builds both, the second
// waiting on the first. A reset of the tree blanks it, and the new run's first
// graph grows from the ground as on a first visit. Never in a saved file or
// for a vibecoder, so its words are a developer's and stay out of the Words
// people see table.
const DEV_KEYS = { open: "vibegarden:dev-panel", tab: "vibegarden:dev-tab" };
const DEV_TABS = [
  { id: "tree", label: "tree" },
  { id: "history", label: "history" },
  { id: "lunox", label: "lunox", end: true },
];
// The history's two parts, each said on its own
const DEV_HISTORY = [
  { id: "visual", label: "visual", what: "over versions and pages, some side by side", none: "No version has been opened since this garden began. What was kept from before is shown without one." },
  { id: "logic", label: "logic", what: "over versions and examples, some side by side", none: "No example has been run since this garden began." },
];
// Whose time a phase was, by its kind
const DEV_PHASES = { app: "the app answering", wait: "held on purpose", work: "Vibegarden's own work" };
const DEV_ACTIONS = [
  { id: "all", icon: "restart", label: "all", wipes: true, what: "As if Vibegarden had never run on this app: remove ~/.vibegarden/<app> (the pictures, the visual and logic history, the copy of the prompts) and every saved sign-in, then grow all of it again" },
  { id: "tree", icon: "sprout", label: "tree", what: "Remove the garden's own pictures, then grow the tree from the code and take every page again; the history stays" },
  { id: "history", icon: "history", label: "history", what: "Remove the visual and logic history, then build both again from every change; the tree, the copy of the prompts and the outcomes you kept stay" },
  { id: "auth", icon: "key", label: "auth", end: true, what: "Forget every saved sign-in of this app's, the sign-in window's own Chrome profile, and what was seen signed in, then try again from none. This browser's own sign-in isn't touched, so it may be taken again" },
];
const DEV_KINDS = { all: "all reset", tree: "tree reset", start: "start" };
// The panel's icons, 16 px on a 24 grid, drawn in the text's colour
const DEV_ICONS = {
  sprout: '<path d="M12 21v-9"/><path d="M12 12c0-4 3-6.5 7.5-6.5 0 4.5-3 6.5-7.5 6.5Z" fill="currentColor" fill-opacity=".28"/><path d="M12 14.5C12 11 9.5 9 5 9c0 3.5 2.5 5.5 7 5.5Z" fill="currentColor" fill-opacity=".28"/><path d="M7 21h10"/>',
  restart: '<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v4.5h-4.5"/>',
  history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 4v4h4"/><path d="M12 8v4.3l2.8 1.8"/>',
  key: '<circle cx="8" cy="15.5" r="4"/><path d="m11 12.5 8.5-8.5M16 7.5l3 3M13.5 10l2 2"/>',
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
  run: null, waiting: false, // the timeline's run; a new run blanks the tree until its first graph
  timeline: null, got: 0, // from the last snapshot, and when it came (performance.now)
  state: null, busy: null, note: "", // the output folder, an action under way, and its answer
  indexing: false, // the visual history is under way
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
// Each snapshot's timeline; a new run blanks the tree
function devReceive(snapshot) {
  if (!LIVE?.devTools) return;
  if (Object.hasOwn(snapshot, "history")) { dev.indexing = !!snapshot.history; devDot(); }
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
function devDot() { dev.ui?.button.classList.toggle("running", dev.indexing || devRunning(dev.timeline)); }
const devWantsGraph = () => dev.waiting;
// The first graph of a new run: drawn as a first visit draws it
function devFreshGraph(next) {
  dev.waiting = false;
  stage.classList.remove("dev-blank");
  changesFromGraph(next);
  graph = next;
  liveKey = graphKey(next);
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
  tree: () => devTimelineText("tree", dev.timeline, devLogs()),
  history: () => DEV_HISTORY.flatMap(({ id, label }, i) => [...(i ? [""] : []), ...devWorkText(label, dev.work?.[id])]),
  lunox: () => devLunoxText(),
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
  const logs = devLogs(), [start, ...later] = devStretches(tl), pass = tl.steps.findLast((s) => s.id === "desktop" && logs[s.n]);
  const name = (title, at) => `${title} · ${devClock(at)}`;
  return [
    devKpis(tl, start), devTotals(pass && logs[pass.n], "over the pages, some side by side"),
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
// Its two parts one under the other, each with its name over it
const devHistory = () => DEV_HISTORY.map(({ id, label, what, none }) => {
  const part = el("section", "dev-part");
  part.append(el("h2", "dev-part-name", label), ...devWorkView(dev.work?.[id], { what, none }));
  return part;
});

// ---- lunox: the app, its users, and how the garden got in as each
const DEV_WAYS = { saved: "saved sign-in", browser: "this browser's sign-in", window: "sign-in window", demo: "demo login" };
const DEV_STATES = { in: "in", no: "no", demo: "demo", off: "off" };
const devPages = (u) => (u.pages.demo && !u.pages.opened ? `${u.pages.demo} of ${u.pages.all} by demo login` : `${u.pages.opened} of ${u.pages.all} pages${u.pages.demo ? `, ${u.pages.demo} by demo login` : ""}`);
const devTryWhen = (t) => [t.at ? devClock(t.at) : null, t.end && t.end - t.at >= 100 ? devDur(t.end - t.at) : null, t.n > 1 ? `${t.n} times` : null].filter(Boolean).join(" · ");
const devMark = (state) => el("i", `dev-mark${state ? ` s-${DEV_STATES[state] ?? "off"}` : ""}`);
// What stands out, in a sentence
function devLunoxLead({ users }) {
  const own = users.filter((u) => u.kind !== "context" && u.who !== "guest"), named = (state) => own.filter((u) => u.state === state).map((u) => u.name);
  if (!own.length) return "Nobody signs in to this app, as far as its code says.";
  const and = (list) => (list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0]);
  const [got, drawn, none] = [named("in"), named("demo"), named("no")];
  return [got.length && `${and(got)}: the real pages.`, drawn.length && `${and(drawn)}: a demo login opens their pages.`, none.length && `${and(none)}: nothing to see yet.`].filter(Boolean).join(" ");
}
function devBlock(title, end = null) {
  const box = el("section", "dev-block"), head = el("h3", "dev-h");
  head.append(el("span", "", title));
  if (end) head.append(el("span", "dev-h-end", end));
  box.append(head);
  return box;
}
function devFacts(profile) {
  const box = devBlock("the app"), list = el("dl", "dev-facts");
  for (const l of profile.lines) {
    const value = el("dd", l.value ? "" : "unknown", l.value ?? (l.id === "door" ? "none found" : "not found"));
    if (l.value && !l.sure) value.append(el("em", "", " named in package.json, use not seen"));
    if (l.where.length) value.append(el("small", "", l.where.join(", ")));
    list.append(el("dt", "", l.label), value);
  }
  if (profile.problem) box.append(el("p", "dev-dim", `The code couldn't be read: ${profile.problem}`));
  box.append(list);
  return box;
}
// Who the code tells apart, which the users come from
function devPeople(people) {
  if (!people.length) return null;
  const box = devBlock("who the code tells apart"), list = el("dl", "dev-facts");
  for (const p of people) { const value = el("dd", "", p.values.join(", ")); value.append(el("small", "", p.where.join(", "))); list.append(el("dt", "", p.name), value); }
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
  head.append(devMark(u.state), el("strong", "", u.name), el("span", "dev-user-how", u.how), el("span", "dev-user-pages", devPages(u)));
  li.append(head, el("p", "dev-user-sees", u.sees));
  if (!open) return li;
  const body = el("div", "dev-user-body");
  if (u.tried.length) { const tries = el("ol", "dev-tries"); tries.append(...u.tried.toReversed().map(devTry)); body.append(tries); }
  const said = (name, rows) => { if (!rows.length) return; const p = el("p", "dev-user-pages-said"); p.append(el("b", "", name), document.createTextNode(` ${rows.slice(0, 8).join(", ")}${rows.length > 8 ? ` and ${rows.length - 8} more` : ""}`)); body.append(p); };
  said("bare", u.bare.map((s) => `${s.path} (${s.why})`));
  said("may be short of data", u.missing.map((m) => `${m.path} (${m.requests.join(", ")} held back)`));
  li.append(body);
  return li;
}
function devLunox() {
  const said = dev.app;
  if (!said) return [el("p", "dev-dim", "Asking the host…")];
  if (said.status) return [el("p", "dev-doing live", said.status)];
  const users = devBlock("what the person building it sees, as each user"), list = el("ul", "dev-users");
  list.append(...said.users.map(devUser));
  users.append(list);
  return [el("p", "dev-doing", devLunoxLead(said)), users, devFacts(said.profile), devPeople(said.profile.people)].filter(Boolean);
}
function devLunoxText() {
  const said = dev.app;
  if (!said?.users) return [said?.status ?? "Nothing yet."];
  const { profile, users } = said, row = (a, b, c) => `  ${a.padEnd(14)} ${b}${c ? `  (${c})` : ""}`;
  return [
    devLunoxLead(said), "", "the app", ...profile.lines.map((l) => row(l.label, l.value ?? (l.id === "door" ? "none found" : "not found"), l.where.join(", "))),
    ...(profile.people.length ? ["", "who the code tells apart", ...profile.people.map((p) => row(p.name, p.values.join(", "), p.where.join(", ")))] : []),
    "", "what the person building it sees, as each user",
    ...users.flatMap((u) => [`  ${u.name} · ${u.how} · ${devPages(u)}`, `    ${u.sees}`,
      ...u.tried.map((t) => `    ${DEV_WAYS[t.way] ?? t.way}: ${[t.outcome, t.why, devTryWhen(t)].filter(Boolean).join(" · ")}`),
      ...u.bare.map((s) => `    bare: ${s.path} ${s.why}`), ...u.missing.map((m) => `    may be short of data: ${m.path}, ${m.requests.join(", ")} held back`)]),
  ];
}
const DEV_VIEWS = { tree: devTree, history: devHistory, lunox: devLunox };
const devTabRuns = (id) => (id === "lunox" ? false : id === "tree" ? devRunning(dev.timeline) : DEV_HISTORY.some((part) => devWorking(dev.work?.[part.id])));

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
  const status = el("p", "dev-status");
  const note = el("p", "dev-note");
  note.setAttribute("role", "status");
  const resets = devToolbar(...actions), over = el("h3", "dev-h", "reset vibegarden");
  over.id = "devReset";
  resets.setAttribute("role", "group");
  resets.setAttribute("aria-labelledby", over.id);
  foot.append(status, over, resets, note);
  const view = el("div", "dev-view");
  view.addEventListener("pointerdown", () => { dev.held = true; });
  for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => { if (dev.held) setTimeout(() => { dev.held = false; devRender(); }, 0); });
  const tabs = DEV_TABS.map(({ id, label, end }) => {
    const b = el("button", `dev-tab${end ? " end" : ""}`, label);
    b.type = "button";
    b.dataset.tab = id;
    b.addEventListener("click", () => { dev.tab = id; getSelection()?.removeAllRanges(); view.scrollTop = 0; try { localStorage.setItem(DEV_KEYS.tab, id); } catch {} devRender(); devAskApp(); });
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
