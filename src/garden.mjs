// The engine: one app's garden, grown from the code in stages and kept
// current as files change. Everything else is a host around it: the CLI,
// the Vite plugin, the Next route and the proxy.
//
// start() reads the pages, then finds the tests, then reads their reports,
// publishing a snapshot after each stage so pages appear before leaves.
// changed(paths) takes file events and publishes one snapshot per change.
// subscribe(fn) gets { seq, stage, graph } snapshots: the whole graph, at
// most four a second, the last one always sent. act() is the action channel
// for updating the live graph after an agent verification.
//
// Once the tree is drawn, and whenever the code changes, pages without a
// current picture are pictured in the background while the app answers at
// appUrl (pictures.mjs); each picture is published as it arrives.
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { scanRepository } from "./scan.mjs";
import { discoverStage, placeStage, reportPaths, resultsStage } from "./found/index.mjs";
import { buildGraph } from "./graph.mjs";
import { loadTests } from "./tests/load.mjs";
import { defaultOut, suitePaths } from "./suite-paths.mjs";
import { carryBrowser, lastResults, lastRoles, readLastRun } from "./last-run.mjs";
import { readChanges } from "./last-change.mjs";
import { savedRoles } from "./signin.mjs";
import { PICTURES_STAGE, SIZES_STAGE, applyPictures, dropShots, pictureKey, readPictures, takePictures as takePicturesInBrowser, wantedPictures, writePictures } from "./pictures.mjs";
import { isLocalUrl } from "./util.mjs";

export const STAGES = { code: "Reading the code…", tests: "Finding tests…", results: "Reading test results…" };
export const SNAPSHOT_MS = 250;
const filesText = (n) => `${STAGES.tests} ${n} ${n === 1 ? "file" : "files"}`;

// Paths that never change the garden: dependencies, version control and
// build output. Reports can sit under coverage/ or reports/, so those stay
const IGNORED = /(?:^|\/)(?:node_modules|\.git|dist|build|\.next|\.nuxt|\.svelte-kit|\.output|\.turbo|\.vercel|\.cache)(?:\/|$)/;
const SUITE = /(?:^|\/)\.(?:vibegarden|flow-tree)\/[^/]+\.json$/;

// A page's code saved, its picture retaken once the dev server has had a
// moment to pick the change up; an app not answering is asked again later
export const PICTURE_DELAY_MS = 1000;
export const PICTURE_RETRY_MS = 15000;
const debug = (...values) => { if (process.env.VIBEGARDEN_DEBUG === "1") console.error("[vibegarden]", ...values); };
const answers = (url) => fetch(url, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(3000) }).then(() => true, () => false);
const seconds = (ms) => `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1)} s`;

// When each stage of growing began and ended, for working on Vibegarden
// itself (the lab's Dev panel, src/viewer/dev.js). One timeline per start;
// a reset begins a new one (fresh: the garden grows again from nothing),
// later work (a code change, a picture pass) adds steps to the current one.
// Times are milliseconds from the timeline's start
const MAX_STEPS = 120;
export function newTimeline(kind = "start", { fresh = true } = {}) {
  return { run: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, kind, fresh, at: Date.now(), t0: performance.now(), steps: [] };
}
export function timelineStep(tl, id, label, { detail = null, mark = false, onChange = () => {} } = {}) {
  const start = performance.now() - tl.t0;
  const s = { id, label, start, end: mark ? start : null, detail, ...(mark ? { mark: true } : {}) };
  tl.steps.push(s);
  if (tl.steps.length > MAX_STEPS) tl.steps.splice(0, tl.steps.length - MAX_STEPS);
  onChange();
  return {
    update(text) { s.detail = text; onChange(); },
    done(text = s.detail) { if (s.end === null) { s.end = performance.now() - tl.t0; s.detail = text; onChange(); } },
    get open() { return s.end === null; },
  };
}
export const timelineView = (tl) => ({ run: tl.run, kind: tl.kind, fresh: tl.fresh, at: tl.at, now: performance.now() - tl.t0, steps: tl.steps.map((s) => ({ ...s })) });

export function createGarden({
  repo, app = null, out = defaultOut(repo), name = basename(repo), tests = null, configRoles = [], readdir, onStage = () => {}, throttleMs = SNAPSHOT_MS, lastRun: carryLastRun = true,
  appUrl = null, pictures: takeOwnPictures = process.env.VIBEGARDEN_PICTURES !== "0", takePictures = takePicturesInBrowser, pictureDelayMs = PICTURE_DELAY_MS, pictureRetryMs = PICTURE_RETRY_MS,
  timings = false,
} = {}) {
  repo = resolve(repo);
  let scan = null, paths = null, testSet = null, placement = null, found = null, reports = new Set(), changes = null;
  let graph = null, stage = null, seq = 0, started = null, closed = false;
  // A reset ends the work under way: a picture pass of an older generation
  // stops between pages and its results are dropped
  let generation = 0, timeline = newTimeline("start");
  // What the garden did, newest last, for the Dev panel's Log; also on
  // stderr with VIBEGARDEN_DEBUG=1
  const logLines = [];
  function log(text, level = "info") {
    debug(text);
    logLines.push({ at: Date.now(), level, text: String(text) });
    if (logLines.length > 200) logLines.splice(0, logLines.length - 200);
  }
  // timings: every step's start and end goes out as a snapshot of its own,
  // so the Dev panel sees a step begin; otherwise they ride along
  const step = (tl, id, label, opts = {}) => timelineStep(tl, id, label, { ...opts, onChange: timings ? () => { if (tl === timeline) publish(); } : undefined });
  async function timed(tl, id, label, work, detailOf = () => null) {
    if (!tl) return work();
    const s = step(tl, id, label);
    try {
      const value = await work();
      let detail = null;
      try { detail = detailOf(value); } catch {}
      s.done(detail);
      return value;
    } catch (error) { s.done(`failed: ${error.message}`); throw error; }
  }
  const checks = new Map();
  // The last CLI run in the output folder: its results for the agent's
  // suite and what its browser saw (last-run.mjs)
  let last = null;
  const lastRunFiles = out ? new Set([join(out, "flow.json"), join(out, "history", "history.json")].map((p) => resolve(p))) : new Set();
  const subscribers = new Set();
  let lastSent = -Infinity, timer = null;
  // The garden's own pictures: what each page showed, the pass under way,
  // and its progress line, shown in the footer once the stages are done
  let pictures = new Map(), picturing = null, again = false, pictureTimer = null, pictureStage = null, pictureUrl = null, noBrowser = false;

  const shownStage = () => stage ?? pictureStage;
  const snapshot = () => ({ seq, stage: shownStage(), graph });
  function send() {
    timer = null;
    lastSent = Date.now();
    const s = snapshot();
    for (const fn of subscribers) fn(s);
  }
  // Snapshots go out at most every SNAPSHOT_MS; one waiting is replaced by
  // the next, so the last one always goes
  function publish() {
    seq++;
    if (closed || timer) return;
    const wait = lastSent + throttleMs - Date.now();
    if (wait <= 0) send();
    else timer = setTimeout(send, wait);
  }
  function setStage(text) {
    if (text) log(text);
    stage = text;
    onStage(text);
    publish();
  }

  // The first output's graph: no browser run, so no run to compare
  function build() {
    // A check run here is newer than the last run's result for the same test
    const results = new Map([...lastResults(last, testSet), ...checks.values()].map((r) => [r.id, r]));
    const next = buildGraph({ repoName: name, scan, configRoles: lastRoles(last, configRoles), testSet, testResults: [...results.values()], repoTests: found, out, lastChanges: changes?.pages, behindChanges: changes?.behind });
    delete next.run;
    graph = applyPictures(carryBrowser(next, last), pictures);
  }
  async function loadSuite(tl = null) {
    await timed(tl, "suite", "Loading the test files", async () => {
      paths = await suitePaths(repo, out, tests, scan?.app || null);
      testSet = await loadTests({ generatedPath: paths.generated, userPath: paths.user });
    }, () => `${testSet?.tests?.length ?? 0} tests written`);
  }
  // When each page, and the code behind it, last changed comes from git,
  // read beside the reports
  async function readCode(tl = null) {
    scan = await timed(tl, "routes", "Reading the routes", () => scanRepository(repo, { app, readdir }), (s) => `${s.routes.length} pages · ${s.filesScanned} files`);
    [reports, changes] = await Promise.all([
      timed(tl, "reports", "Finding test reports", () => reportPaths(scan.ctx, scan.app ? `${scan.app}/` : "").then((p) => new Set(p)), (r) => `${r.size} found`),
      timed(tl, "git", "Reading git history (last change, code behind)", () => readChanges(scan), (c) => `${c?.pages?.size ?? 0} pages dated · ${c?.behind?.size ?? 0} with code behind`),
    ]);
  }

  async function start(tl = timeline) {
    log(STAGES.code);
    onStage(STAGES.code);
    stage = STAGES.code;
    const gen = generation;
    // The suite is in the app's folder, which reading the code finds
    const lastRun = carryLastRun ? timed(tl, "last-run", "Reading the last CLI run", () => readLastRun(out), (r) => (r ? "found" : "none")) : null;
    const saved = out && takeOwnPictures ? timed(tl, "saved-pictures", "Reading saved pictures", () => readPictures(out).catch(() => new Map()), (p) => `${p.size} kept`) : null;
    await readCode(tl);
    await loadSuite(tl);
    last = await lastRun;
    if (saved) pictures = await saved;
    if (gen !== generation) return graph;
    found = null;
    build();
    step(tl, "tree", "Tree drawn (pages)", { mark: true });
    setStage(STAGES.tests);
    const discovered = await timed(tl, "discover", "Finding test files", () => discoverStage(scan), (d) => `${d.files.length} files`);
    setStage(filesText(discovered.files.length));
    found = placement = await timed(tl, "place", "Putting tests on pages", () => placeStage(scan, discovered));
    if (gen !== generation) return graph;
    build();
    setStage(STAGES.results);
    found = await timed(tl, "results", "Reading test results", () => resultsStage(repo, scan, placement));
    if (gen !== generation) return graph;
    build();
    step(tl, "leaves", "Leaves drawn (tests)", { mark: true });
    setStage(null);
    schedulePictures(0);
    return graph;
  }

  // ---- The garden's own pictures ----
  function schedulePictures(delay) {
    if (closed || !out || !takeOwnPictures || noBrowser) return;
    clearTimeout(pictureTimer);
    pictureTimer = setTimeout(runPictures, delay);
    pictureTimer.unref?.();
  }
  async function appAddress() {
    const url = typeof appUrl === "function" ? await appUrl() : (appUrl ?? pictureUrl);
    return url && isLocalUrl(url) ? String(url) : null;
  }
  async function runPictures() {
    pictureTimer = null;
    if (closed || !graph) return;
    if (picturing) { again = true; return; }
    const gen = generation, tl = timeline, gone = () => closed || gen !== generation;
    // The steps of this pass still open when it ends, closed with why
    const open = [];
    picturing = (async () => {
      const baseUrl = await appAddress();
      if (!baseUrl) return;
      const accounts = new Set(graph.roles.filter((r) => r.kind !== "context").map((r) => r.name));
      const sessions = Object.fromEntries((await savedRoles(repo)).filter((r) => accounts.has(r.name) && r.name !== "guest").map((r) => [r.name, r.storageState]));
      const targets = wantedPictures(graph, pictures, { roles: ["guest", ...Object.keys(sessions)].filter((r) => accounts.has(r) || r === "guest") });
      if (!targets.some((t) => t.url)) { step(tl, "pictures-none", "Pictures: every page has a current one", { mark: true }); return; }
      const asking = step(tl, "app", "Waiting for the app to answer", { detail: baseUrl });
      if (!(await answers(baseUrl))) { asking.done(`not answering at ${baseUrl}: trying again in ${seconds(pictureRetryMs)}`); log(`pictures: the app isn't answering at ${baseUrl}`, "warn"); schedulePictures(pictureRetryMs); return; }
      asking.done();
      log(`pictures: ${targets.length} pages at ${baseUrl}: ${targets.map((t) => `${t.role} ${t.url ?? `${t.path} (no address yet)`}`).join(", ")}`);
      let writing = Promise.resolve();
      // Each picture's time, from the one before it (or the phase's start)
      let phase = null, lap = 0;
      const laps = { pages: [], sizes: [] };
      const lapsText = (list, done, total) => {
        if (!list.length) return `${done} of ${total}`;
        const sum = list.reduce((a, l) => a + l.ms, 0), slow = list.reduce((a, l) => (l.ms > a.ms ? l : a));
        return `${done} of ${total} · ${seconds(sum / list.length)} each · slowest ${slow.path} ${seconds(slow.ms)}`;
      };
      const launching = step(tl, "browser", "Starting the browser");
      open.push(launching);
      let desktop = null, sizes = null;
      await takePictures({
        baseUrl, targets, out, root: scan?.app ? [repo, join(repo, scan.app)] : repo, settings: testSet?.settings ?? {}, sessions, routes: scan?.routes ?? [],
        stopped: gone,
        onProgress: (done, total, kind) => {
          if (gone()) return;
          if (kind === "pages" && !desktop) { launching.done(); desktop = step(tl, "desktop", "Pictures at desktop size", { detail: `0 of ${total}` }); open.push(desktop); phase = "pages"; lap = performance.now(); }
          else if (kind === "sizes" && !sizes) { desktop?.done(lapsText(laps.pages, laps.pages.length, laps.pages.length)); sizes = step(tl, "sizes", "Pictures at tablet and phone sizes", { detail: `0 of ${total}` }); open.push(sizes); phase = "sizes"; lap = performance.now(); }
          else (kind === "sizes" ? sizes : desktop)?.update(lapsText(laps[kind], done, total));
          pictureStage = done < total ? (kind === "sizes" ? SIZES_STAGE : PICTURES_STAGE)(done, total) : null;
          publish();
        },
        onPicture: (entry) => {
          if (gone()) return;
          if (phase) { const now = performance.now(); laps[phase].push({ path: entry.path, ms: now - lap }); lap = now; }
          if (phase === "pages") log(`picture ${entry.role} ${entry.path}: ${entry.status}${entry.reason ? ` (${entry.reason})` : entry.landed ? ` to ${entry.landed}` : ""}`, entry.status === "failed" ? "warn" : "info");
          else if (phase === "sizes") { const missed = Object.entries(entry.outcomes ?? {}).filter(([, o]) => o.status !== "captured"); if (missed.length) log(`picture ${entry.role} ${entry.path}: ${missed.map(([size, o]) => `${size} ${o.status}${o.reason ? ` (${o.reason})` : ""}`).join(", ")}`, "warn"); }
          const key = pictureKey(entry.role, entry.path), before = pictures.get(key);
          pictures.set(key, { ...entry, profiles: entry.profiles && { ...entry.profiles }, outcomes: entry.outcomes && { ...entry.outcomes } });
          build();
          publish();
          const kept = new Map(pictures);
          writing = writing.then(() => (gone() ? null : writePictures(out, kept))).then(() => before && before.screenshot !== entry.screenshot ? dropShots(out, before, entry) : null).catch((error) => log(`pictures: couldn't save: ${error.message}`, "error"));
        },
      });
      desktop?.done(lapsText(laps.pages, laps.pages.length, laps.pages.length));
      sizes?.done(lapsText(laps.sizes, laps.sizes.length, laps.sizes.length));
      await writing;
      if (!gone()) step(tl, "pictures-done", "Pictures done", { mark: true });
    })().catch((error) => {
      // No browser on this machine: no pictures this session, and no install
      log(`pictures stopped: ${error.message.split("\n")[0]}`, "error");
      for (const s of open) s.done(`stopped: ${error.message.split("\n")[0]}`);
      if (/Playwright isn't installed|Executable doesn't exist|browserType\.launch/.test(error.message)) noBrowser = true;
    }).finally(() => {
      for (const s of open) s.done(gen !== generation ? "stopped by a reset" : undefined);
      picturing = null;
      if (pictureStage) { pictureStage = null; publish(); }
      if (again) { again = false; schedulePictures(0); }
    });
    return picturing;
  }

  // File events, merged while an update runs. A report reads results again;
  // a suite file reloads the suite; anything else in the app reads it all
  // again (a few tens of milliseconds on a typical app)
  let queued = null, running = null;
  function changed(changedPaths) {
    // Before start() there is no garden to keep current
    if (!started) return Promise.resolve(graph);
    const heard = [];
    for (const p of changedPaths) {
      // A CLI run finishing writes these outside the repository
      if (isAbsolute(p) && lastRunFiles.has(resolve(p))) { if (!carryLastRun) continue; queued ??= { code: false, suite: false, results: false }; queued.lastRun = true; continue; }
      const rel = (isAbsolute(p) ? relative(repo, p) : p).split(sep).join("/");
      if (!rel || rel.startsWith("../") || IGNORED.test(rel)) continue;
      queued ??= { code: false, suite: false, results: false };
      heard.push(rel);
      if (reports.has(rel)) queued.results = true;
      else if (SUITE.test(rel)) queued.suite = true;
      else queued.code = true;
    }
    if (heard.length) log(`files: ${heard.slice(0, 5).join(", ")}${heard.length > 5 ? ` and ${heard.length - 5} more` : ""}`);
    if (queued && !running) running = drain();
    return running ?? Promise.resolve(graph);
  }
  async function drain() {
    try {
      await started;
      while (queued && !closed) {
        const work = queued;
        queued = null;
        const tl = timeline, gen = generation;
        const what = [work.code && "code", work.suite && "test files", work.results && "test reports", work.lastRun && "last CLI run"].filter(Boolean).join(", ");
        const update = step(tl, "update", `Changed: ${what}`);
        log(`changed: ${what}`);
        if (work.code || work.suite) checks.clear();
        if (work.lastRun) { last = await readLastRun(out); checks.clear(); }
        if (work.code) await readCode();
        if (work.suite || work.code) await loadSuite();
        if (work.code) {
          placement = await placeStage(scan, await discoverStage(scan));
        }
        if (work.code || work.results) found = await resultsStage(repo, scan, placement);
        // A reset meanwhile grows its own garden
        if (gen !== generation) { update.done("dropped: a reset began"); break; }
        build();
        update.done("garden read again");
        publish();
        if (work.code || work.lastRun) schedulePictures(pictureDelayMs);
      }
      return graph;
    } finally {
      running = null;
    }
  }

  // Ends the work under way: the picture pass stops between pages, a file
  // update finishes. Timed on tl when there was something to wait for
  async function settle(tl) {
    clearTimeout(pictureTimer);
    pictureTimer = null;
    queued = null;
    again = false;
    if (!picturing && !running) return;
    const waiting = step(tl, "stop", "Stopping the work under way", { detail: [picturing && "a picture pass", running && "a file update"].filter(Boolean).join(", ") });
    await Promise.allSettled([picturing, running]);
    waiting.done();
  }

  // Working on Vibegarden: the garden grows again from nothing, as when the
  // dev server started, on a new timeline. clean(step) runs in between, with
  // nothing else running, to remove what the garden saved (dev-tools.mjs)
  async function reset({ kind = "restart", clean = null } = {}) {
    if (closed) return graph;
    generation++;
    log(`reset: ${kind}`);
    // Gone from the snapshots at once, so the new timeline never travels
    // with the old tree
    graph = null;
    stage = STAGES.code;
    const tl = timeline = newTimeline(kind);
    await settle(tl);
    if (clean) await clean((id, label, opts) => step(tl, id, label, opts));
    scan = paths = testSet = placement = found = changes = last = graph = null;
    reports = new Set();
    pictures = new Map();
    checks.clear();
    pictureStage = null;
    noBrowser = false;
    started = start(tl);
    // The pages aren't read yet: an empty snapshot says so (stage, no graph)
    publish();
    return started;
  }
  // The pictures alone, taken again from nothing on a timeline of their own;
  // the tree stays. clean(step) removes the saved ones first
  async function retakePictures({ clean = null } = {}) {
    if (closed) return;
    await started;
    generation++;
    const tl = timeline = newTimeline("pictures", { fresh: false });
    log("retaking the pictures");
    await settle(tl);
    if (clean) await clean((id, label, opts) => step(tl, id, label, opts));
    pictures = new Map();
    pictureStage = null;
    noBrowser = false;
    build();
    publish();
    schedulePictures(0);
  }

  return {
    start() { started ??= start(); return started; },
    changed,
    subscribe(fn) {
      subscribers.add(fn);
      if (graph) fn(snapshot());
      return () => subscribers.delete(fn);
    },
    async act(name, { check, result } = {}) {
      if (name !== "record-check" || !check?.test || !result) return { ok: false, error: `“${name}” isn't available yet` };
      const test = testSet?.tests?.find((item) => item.id === check.test.id);
      if (JSON.stringify(test) !== JSON.stringify(check.test)) return { ok: false, error: "The test changed." };
      const { id, status, reason, broken, expect } = result;
      checks.set(id, { id, status, reason, broken, expect, steps: (result.steps ?? []).map(({ screenshot, ...step }) => step) });
      build();
      publish();
      return { ok: true };
    },
    // The app's address, when the host learns it after the garden began
    // (a dev server listening, a first request): pictures start then
    appAt(url) {
      if (!url || pictureUrl === String(url)) return;
      pictureUrl = String(url);
      if (started) started.then(() => schedulePictures(0), () => {});
    },
    reset,
    retakePictures,
    // When each stage began and ended (see newTimeline)
    get timeline() { return timelineView(timeline); },
    get log() { return logLines.slice(); },
    // The picture pass under way, for tests and hosts that wait on it
    get picturing() { return picturing; },
    get graph() { return graph; },
    get stage() { return shownStage(); },
    get state() { return { scan, repoTests: found, testSet, paths, lastChanges: changes?.pages, behindChanges: changes?.behind }; },
    close() { closed = true; clearTimeout(timer); clearTimeout(pictureTimer); timer = null; subscribers.clear(); },
  };
}
