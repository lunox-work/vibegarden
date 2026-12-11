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

export function createGarden({
  repo, app = null, out = defaultOut(repo), name = basename(repo), tests = null, configRoles = [], readdir, onStage = () => {}, throttleMs = SNAPSHOT_MS, lastRun: carryLastRun = true,
  appUrl = null, pictures: takeOwnPictures = process.env.VIBEGARDEN_PICTURES !== "0", takePictures = takePicturesInBrowser, pictureDelayMs = PICTURE_DELAY_MS, pictureRetryMs = PICTURE_RETRY_MS,
} = {}) {
  repo = resolve(repo);
  let scan = null, paths = null, testSet = null, placement = null, found = null, reports = new Set(), changes = null;
  let graph = null, stage = null, seq = 0, started = null, closed = false;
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
  async function loadSuite() {
    paths = await suitePaths(repo, out, tests, scan?.app || null);
    testSet = await loadTests({ generatedPath: paths.generated, userPath: paths.user });
  }
  // When each page, and the code behind it, last changed comes from git,
  // read beside the reports
  async function readCode() {
    scan = await scanRepository(repo, { app, readdir });
    [reports, changes] = await Promise.all([
      reportPaths(scan.ctx, scan.app ? `${scan.app}/` : "").then((p) => new Set(p)),
      readChanges(scan),
    ]);
  }

  async function start() {
    onStage(STAGES.code);
    stage = STAGES.code;
    // The suite is in the app's folder, which reading the code finds
    const lastRun = carryLastRun ? readLastRun(out) : null;
    const saved = out && takeOwnPictures ? readPictures(out).catch(() => new Map()) : null;
    await readCode();
    await loadSuite();
    last = await lastRun;
    if (saved) pictures = await saved;
    found = null;
    build();
    setStage(STAGES.tests);
    const discovered = await discoverStage(scan);
    setStage(filesText(discovered.files.length));
    found = placement = await placeStage(scan, discovered);
    build();
    setStage(STAGES.results);
    found = await resultsStage(repo, scan, placement);
    build();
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
    picturing = (async () => {
      const baseUrl = await appAddress();
      if (!baseUrl) return;
      const accounts = new Set(graph.roles.filter((r) => r.kind !== "context").map((r) => r.name));
      const sessions = Object.fromEntries((await savedRoles(repo)).filter((r) => accounts.has(r.name) && r.name !== "guest").map((r) => [r.name, r.storageState]));
      const targets = wantedPictures(graph, pictures, { roles: ["guest", ...Object.keys(sessions)].filter((r) => accounts.has(r) || r === "guest") });
      if (!targets.some((t) => t.url)) return;
      if (!(await answers(baseUrl))) { debug("pictures: the app isn't answering at", baseUrl); schedulePictures(pictureRetryMs); return; }
      debug("pictures:", targets.length, "pages at", baseUrl);
      let writing = Promise.resolve();
      await takePictures({
        baseUrl, targets, out, root: scan?.app ? [repo, join(repo, scan.app)] : repo, settings: testSet?.settings ?? {}, sessions, routes: scan?.routes ?? [],
        stopped: () => closed,
        onProgress: (done, total, phase) => { pictureStage = done < total ? (phase === "sizes" ? SIZES_STAGE : PICTURES_STAGE)(done, total) : null; publish(); },
        onPicture: (entry) => {
          if (closed) return;
          const key = pictureKey(entry.role, entry.path), before = pictures.get(key);
          pictures.set(key, { ...entry, profiles: entry.profiles && { ...entry.profiles }, outcomes: entry.outcomes && { ...entry.outcomes } });
          build();
          publish();
          const kept = new Map(pictures);
          writing = writing.then(() => writePictures(out, kept)).then(() => before && before.screenshot !== entry.screenshot ? dropShots(out, before, entry) : null).catch((error) => debug("pictures: couldn't save", error.message));
        },
      });
      await writing;
    })().catch((error) => {
      // No browser on this machine: no pictures this session, and no install
      debug("pictures stopped:", error.message);
      if (/Playwright isn't installed|Executable doesn't exist|browserType\.launch/.test(error.message)) noBrowser = true;
    }).finally(() => {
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
    for (const p of changedPaths) {
      // A CLI run finishing writes these outside the repository
      if (isAbsolute(p) && lastRunFiles.has(resolve(p))) { if (!carryLastRun) continue; queued ??= { code: false, suite: false, results: false }; queued.lastRun = true; continue; }
      const rel = (isAbsolute(p) ? relative(repo, p) : p).split(sep).join("/");
      if (!rel || rel.startsWith("../") || IGNORED.test(rel)) continue;
      queued ??= { code: false, suite: false, results: false };
      if (reports.has(rel)) queued.results = true;
      else if (SUITE.test(rel)) queued.suite = true;
      else queued.code = true;
    }
    if (queued && !running) running = drain();
    return running ?? Promise.resolve(graph);
  }
  async function drain() {
    try {
      await started;
      while (queued && !closed) {
        const work = queued;
        queued = null;
        if (work.code || work.suite) checks.clear();
        if (work.lastRun) { last = await readLastRun(out); checks.clear(); }
        if (work.code) await readCode();
        if (work.suite || work.code) await loadSuite();
        if (work.code) {
          placement = await placeStage(scan, await discoverStage(scan));
        }
        if (work.code || work.results) found = await resultsStage(repo, scan, placement);
        build();
        publish();
        if (work.code || work.lastRun) schedulePictures(pictureDelayMs);
      }
      return graph;
    } finally {
      running = null;
    }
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
    // The picture pass under way, for tests and hosts that wait on it
    get picturing() { return picturing; },
    get graph() { return graph; },
    get stage() { return shownStage(); },
    get state() { return { scan, repoTests: found, testSet, paths, lastChanges: changes?.pages, behindChanges: changes?.behind }; },
    close() { closed = true; clearTimeout(timer); clearTimeout(pictureTimer); timer = null; subscribers.clear(); },
  };
}
