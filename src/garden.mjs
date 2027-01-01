// The engine: one app's garden, grown from the code in stages and kept
// current as files change. Everything else is a host around it: the CLI,
// the Vite plugin, the Next route and the proxy.
//
// start() reads the pages and publishes the tree at once (treeDone), with
// the saved sign-ins and saved pictures on it; what else the code says (the
// app's name and icon, when each page last changed, the settings) lands on
// the same graph as each is read, and start() resolves once all of it has.
// The history of changes is never on the graph: `changes` is its newest
// few, listed right after the tree, and historySoFar all of it in hand.
// Before any of that, shell is a graph with no pages for a host to paint
// from. changed(paths) takes file events and publishes the tree again, then
// what changed in the rest. subscribe(fn) gets { seq, stage, graph }
// snapshots: the whole graph, at most four a second, the last one always
// sent.
//
// Once the tree is drawn, and whenever the code changes, pages without a
// current picture are pictured in the background while the app answers at
// appUrl (pictures.mjs); each picture is published as it arrives. A pass
// goes journey by journey, each a lane of its own with every tab: Visitor's
// first, then those with a saved sign-in, then those a demo login may open.
// Each journey says where its lane is (role.filling), and a lane that takes
// too long or keeps failing stops by itself and leaves the others alone.
//
// Every saved sign-in is a journey, beside the role config's; signedIn()
// reads them again after the garden's Sign in button saved one, and takes
// again every page the garden couldn't open (retakePages): the Sign in and
// Try again of a fallen branch (docs/specs/2026-12-12-ground-design.md).
// A sign-in saved or removed anywhere else (a terminal, a lab reset) is
// seen within a second and does the same, so nothing waits on a click.
// A picture that failed for what may pass is tried again by itself, and
// every failed page once more after a change to the code. A page the app
// never answered for (it had stopped) is no try at all: the lane in hand is
// cut and waits its turn again, and every lane runs once the app answers
// (the garden asks; a host that knows sooner says so: appGone, appBack).
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readdir as listDir, mkdir, readFile, rm, stat, utimes } from "node:fs/promises";
import { promisify } from "node:util";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { scanRepository } from "./scan.mjs";
import { buildGraph, routeResolver } from "./graph.mjs";
import { NOT_WARM, withChangeCopy, withChangeTree } from "./change-copy.mjs";
import { createPackages, nearestModules } from "./change-packages.mjs";
import { areaOf, journeyOrder, roleUser } from "./journeys.mjs";
import { SIGNIN_PAGE } from "./signin-words.mjs";
import { everyView, pageIn, pageNodes } from "./pages.mjs";
import { matchesLogic } from "./logic-config.mjs";
import { logicKey } from "./logic-store.mjs";
import { loadSettings } from "./settings.mjs";
import { defaultOut, suitePaths } from "./suite-paths.mjs";
import { keptBrowser, launchBrowser } from "./browser.mjs";
import { inRepo } from "./app-paths.mjs";
import { isTaken } from "./routes/packages.mjs";
import { unheard } from "./source-files.mjs";
import { pageFiles, readChanges, readFirstCommitDate, redirectFree, sharedFiles } from "./last-change.mjs";
import { addressesInCode } from "./code-addresses.mjs";
import { localesInCode } from "./locale.mjs";
import { readAppName } from "./app-name.mjs";
import { readIcon } from "./icon.mjs";
import { COPY, COPY_INSIDE, COPY_ROWS, COPY_ROWS_INSIDE, PERSON_ALONE } from "./change-demo.mjs";
import { DEMO_WAYS } from "./visual-history.mjs";
import { devMade, devPrint, devRefused, dropDev, refuseDev, saveDev, tryDevSignin } from "./dev-signin.mjs";
import { OPENS_LATE, borrowOff, browserIs, demoRoles, demoStopped, dropBorrowed, judgeBorrowed, savedRoles, savedState, sessionsDir, setDemo, stopDemo, withAccount } from "./signin.mjs";
import { accountIn, copyEnds, ranOutAt } from "./no-refresh.mjs";
import { NO_SIGNIN_LOG } from "./signin-report.mjs";
import { LAST_WAYS, NO_LAST_WAYS, lastWays } from "./signin-ways.mjs";
import { canCopy, inCopy, startCopy, sweepDemoCopies } from "./demo/copy.mjs";
import { databaseOf } from "./demo/database.mjs";
import { bossOf, demoWho } from "./demo/account.mjs";
import { withServer, withoutSamples } from "./demo/open.mjs";
import { readDemo } from "./demo/read.mjs";
import { readSupabaseHosts, readMatcher } from "./guard.mjs";
import { planStandIn, previewTakes } from "./stand-in-plan.mjs";
import { standInServer } from "./stand-in-server.mjs";
import { PICTURES_STAGE, applyPictures, borrowAim, bossWanted, doors, dropShots, dropStrayShots, isSketch, keptFrom, keyOf, keyless, needsSignin, noAnswer, noneAsked, notInWith, pictureKey, readPictures, retryable, sentHome, shownNotFound, sketchKey, stoppedAtSignin, brokeOnRows, takePictures as takePicturesInBrowser, visitorAsked, wantedCopies, wantedPictures, wantedSketches, writePictures } from "./pictures.mjs";
import { firstLine, isLocalUrl, listed, writeWhole } from "./util.mjs";
import { allow, allowedIn } from "./allowed.mjs";
import { syncArchive } from "./archive.mjs";
import { inboxIn } from "./inbox.mjs";
import { saveWorking } from "./working-tree.mjs";
import { buildChanges, changesForGraph, mainsPrint, writeChanges } from "./changes.mjs";
import { isNote } from "./change-notes.mjs";
import { createPageHistories } from "./page-history.mjs";
import { promptsPrint } from "./transcripts.mjs";
import { NO_LOG, createWorkLog } from "./work-log.mjs";
import { appPath, pageHref } from "./app-base.mjs";

export const STAGES = { code: "Reading the code…" };
export const SNAPSHOT_MS = 250;

// Addresses for pattern pages from the person's own browsing (the bubble,
// POST /vibegarden/seen): route → path, newest last, kept in the output
// folder
export const ADDRESSES_FILE = "addresses.json";
const MAX_ADDRESSES = 200;

// The files the picture browser's settings are read from (settings.mjs)
const SETTINGS_FILE = /(?:^|\/)\.(?:vibegarden|flow-tree)\/[^/]+\.json$/;
// Files git ignores that still change the app: its environment, and the
// garden's settings
const READ_IF_IGNORED = /(?:^|\/)\.env(?:\.[^/]*)?$|(?:^|\/)\.(?:vibegarden|flow-tree)\//;
// How often a change elsewhere retakes a page that keeps failing the same
// way. An app that writes a file in its folder as it serves would retake it
// for ever; its own code changing retakes it whatever this says
export const STALE_TRIES = 3;

// A page's code saved, its picture retaken once the dev server has had a
// moment to pick the change up; an app not answering is asked again later
export const PICTURE_DELAY_MS = 1000;
export const PICTURE_RETRY_MS = 15000;
// How long one journey's lane may take: a minute, or eight seconds a page
// where that is more. Past it the lane is stopped and says so, and the next
// journey has its turn. A lane whose pass fails the same way this many times
// running stops too, with that reason
export const LANE_MS = 60000, LANE_PAGE_MS = 8000, LANE_FAILS = 3;
export const LANE_LATE = "It took too long, so the garden stopped.";
// How long a stopped lane's browser work is given to end before the next
// lane begins
const LANE_STOP_MS = 5000;
const NO_BROWSER = /Playwright isn't installed|Executable doesn't exist|browserType\.launch/;
const COPY_REST_MS = 60000;
// How often the saved sign-ins are looked at for one saved or removed
// outside the garden
export const SESSIONS_POLL_MS = 1000;
// How often git's HEAD and Claude Code's sessions are looked at for a new
// commit or prompt, which changes the history (src/changes.mjs)
export const HISTORY_POLL_MS = 5000;
// How long the app's files are left alone before what isn't committed is
// saved: a burst of saves is one save, and one comparison
export const WORKING_QUIET_MS = 1500;
// How long a read of the history waits for that save: past it, the read goes
// on with the last one, and a save that says something new reads it again.
// A git whose status is slow (a large repo, a busy disk) never holds up the list
export const WORKING_WAIT_MS = 2000;
// The most pages a pass keeps rows of, for the Dev panel
const MAX_PAGE_ROWS = 240;
// How long the read of the dates that comes after one that timed out may
// take: git status on a large repository or a busy disk
const DATES_AGAIN_MS = 30000;
// The newest changes, read as soon as the tree is out (one short read of git)
export const HEAD_CHANGES = 20;
// How long the read of the whole history may take before the list says it
// failed, and offers to try again
export const HISTORY_MS = 120000;
export const HISTORY_FAILED = "The app’s history couldn’t be read.";
const run = promisify(execFile);
// Of these repository-relative paths, those git ignores (a database the app
// writes as it serves, its logs): no change to the code. None outside git, or
// when git fails or is slow
function gitIgnored(repo, files) {
  return new Promise((done) => {
    let said = "";
    const git = spawn("git", ["-C", repo, "check-ignore", "--stdin", "-z"], { stdio: ["pipe", "pipe", "ignore"] });
    const timer = setTimeout(() => git.kill(), 2000);
    git.stdout.on("data", (chunk) => { said += chunk; });
    git.on("error", () => { clearTimeout(timer); done(new Set()); });
    git.on("close", (code) => { clearTimeout(timer); done(code === 0 ? new Set(said.split("\0").filter(Boolean)) : new Set()); });
    git.stdin.on("error", () => {});
    git.stdin.end(`${files.join("\0")}\0`);
  });
}
const debug = (...values) => { if (process.env.VIBEGARDEN_DEBUG === "1") console.error("[vibegarden]", ...values); };
const answers = (url) => fetch(url, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(3000) }).then(() => true, () => false);
const seconds = (ms) => `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1)} s`;
// Whether git has a commit to read here: an app with none has no history
const hasCommit = (repo) => run("git", ["-C", repo, "rev-parse", "--verify", "--quiet", "HEAD"], { timeout: 10000 }).then(() => true, () => false);
// work, or a failure once ms have passed (the work itself goes on, unheard)
const within = (work, ms) => new Promise((done, fail) => {
  const timer = setTimeout(() => fail(new Error(`not done within ${seconds(ms)}`)), ms);
  timer.unref?.();
  work.then((value) => { clearTimeout(timer); done(value); }, (error) => { clearTimeout(timer); fail(error); });
});

// When each stage of growing began and ended, for working on Vibegarden
// itself (the lab's Dev panel, src/viewer/dev.js). One timeline per start;
// a reset begins a new one (the garden grows again from nothing),
// later work (a code change, a picture pass) adds steps to the current one.
// Times are milliseconds from the timeline's start. A step may hold a log of
// what it did (log(), work-log.mjs: each page of a picture pass), asked for
// by itself (timelineRows), since every snapshot carries the timeline. Past
// MAX_STEPS the oldest go, after those the garden began with
const MAX_STEPS = 120, FIRST_STEPS = 30;
// The time machine: how many old versions' pictures are kept (some 1.5 MB each on an app of 26 pages)
const PAST_KEPT = 90;
export function newTimeline(kind = "start") {
  return { run: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, kind, at: Date.now(), t0: performance.now(), steps: [] };
}
export function timelineStep(tl, id, label, { detail = null, mark = false, onChange = () => {} } = {}) {
  const start = performance.now() - tl.t0;
  const s = { id, n: (tl.count = (tl.count ?? 0) + 1), label, start, end: mark ? start : null, detail, ...(mark ? { mark: true } : {}) };
  tl.steps.push(s);
  if (tl.steps.length > MAX_STEPS) tl.steps.splice(FIRST_STEPS, tl.steps.length - MAX_STEPS);
  onChange();
  return {
    update(text) { s.detail = text; onChange(); },
    done(text = s.detail, state = null) { if (s.end === null) { Object.assign(s, { end: performance.now() - tl.t0, detail: text, ...(state ? { state } : {}) }); onChange(); } },
    get open() { return s.end === null; },
    log(max) { const log = createWorkLog({ max, t0: tl.t0, at: tl.at }); Object.defineProperty(s, "log", { value: log }); return log; },
  };
}
export const timelineView = (tl) => ({ run: tl.run, kind: tl.kind, at: tl.at, now: performance.now() - tl.t0, steps: tl.steps.map((s) => ({ ...s })) });
// What each step that keeps a log did, by the step's n
export const timelineRows = (tl) => ({ run: tl.run, steps: Object.fromEntries(tl.steps.filter((s) => s.log).map((s) => [s.n, s.log.view()])) });

// A positive whole number of pages, else none (every page)
export const pictureLimitOf = (value) => (/^[1-9]\d{0,3}$/.test(String(value ?? "")) ? Number(value) : null);

export function createGarden({
  repo, app = null, out = defaultOut(repo, app), name = basename(repo),
  // The folder its sign-ins are saved for, where that isn't the repository
  // (a run started in an app's own folder)
  signinsOf = repo, configRoles = [], readdir, onStage = () => {}, throttleMs = SNAPSHOT_MS,
  appUrl = null, pictures: takeOwnPictures = process.env.VIBEGARDEN_PICTURES !== "0", sketches = process.env.VIBEGARDEN_SKETCH !== "0", takePictures = takePicturesInBrowser, pictureDelayMs = PICTURE_DELAY_MS, pictureRetryMs = PICTURE_RETRY_MS,
  sessionsPollMs = SESSIONS_POLL_MS, timings = false,
  // Whether old versions are read and pictured before anyone asks for one (versionAhead)
  versionsAhead = takeOwnPictures && process.env.VIBEGARDEN_WARM_PICTURES !== "0",
  // A lane's deadline, where it isn't the usual one (tests), and what
  // launches the one browser the garden keeps: nothing is ever installed
  laneMs = null, launch = () => launchBrowser({ installs: false }),
  // What reads the app's code for a demo login: another in tests
  readDemoLogin = readDemo,
  // The history of changes, kept in the output folder; prompts: read Claude
  // Code's transcripts for it (never in a builder's preview); ownEnv: versions
  // are run with the app's .env files. Unset, as the person said (src/allowed.mjs)
  logic: showLogic = true, history: keepHistory = true, prompts: promptsSet = null, ownEnv: ownEnvSet = null, historyPollMs = HISTORY_POLL_MS,
  // What reads when each page last changed (git): another in tests
  readDates = readChanges,
  // What builds the history of changes, and how long the whole of it may
  // take: others in tests
  buildHistory = buildChanges, historyMs = HISTORY_MS,
  // How long files are left alone before what isn't committed is saved, and
  // how long a read waits for that: others in tests
  workingQuietMs = WORKING_QUIET_MS, workingWaitMs = WORKING_WAIT_MS,
  // What judges a copy of this browser's sign-in kept from before, as the
  // garden starts (judgeBorrowed in src/signin.mjs): another in tests. And
  // the sign-in log, which hears one let go (src/signin-report.mjs)
  judgeBorrowed: judgeKept = judgeBorrowed, signinLog = NO_SIGNIN_LOG,
  // The way that last opened each user's pages as a demo login, kept beside
  // the sign-in log (src/signin-ways.mjs): tried first next time
  lastWays: lastWay = null,
  // At most this many pages pictured for each journey, and as many sketched
  // (the corpus, test/corpus/): unset, every page. A garden inside a dev
  // server, which the corpus can't hand an option, takes it from
  // VIBEGARDEN_PICTURE_LIMIT
  pictureLimit = pictureLimitOf(process.env.VIBEGARDEN_PICTURE_LIMIT),
  // What tries a dev sign-in the person set (tryDevSignin in
  // src/dev-signin.mjs): another in tests
  tryDevSignin: tryDev = tryDevSignin,
} = {}) {
  repo = resolve(repo);
  signinsOf = resolve(signinsOf);
  lastWay ??= out ? lastWays(join(out, LAST_WAYS)) : NO_LAST_WAYS;
  // Read now for demoWaysFor, which can't wait
  lastWay.first("").catch(() => {});
  let scan = null, paths = null, settings = {}, settingProblems = [], changes = null, appName = null, icon = null;
  let firstCommitDate = null;
  // The pages whose code can't redirect: no wait before their picture
  let stillPages = new Set();
  // Addresses for pattern pages in the code, and those tried as guesses
  // that didn't open the page (pictureKey → addresses)
  let codeGuesses = new Map();
  // The languages the app's code lists (src/locale.mjs): an address with
  // one in front is the page itself
  let codeLocales = [];
  const guessesTried = new Map(), guessesLate = new Set();
  // The pages a pass took since the last change to the code: while one with
  // an address is left, another pass follows (wantedPictures' taken)
  const taken = new Set();
  // The role config's journeys, then each saved sign-in it doesn't name
  let journeys = configRoles;
  // The names with a saved sign-in: a signed-in user's journey without one
  // needs it (signinOf in src/pictures.mjs)
  let signedInAs = new Set();
  // Those whose sign-in is a copy of the person's own browser's, and
  // whether the person said not to take it (src/host/take.mjs)
  // and whose the person said this browser's sign-in is (browserIs)
  let borrowedAs = new Set(), borrowingOff = false, browserSaid = null;
  // Those whose sign-in a dev sign-in the person set made (src/dev-signin.mjs),
  // and the dev sign-ins let go this run because they ran out: each is tried
  // once more, not again and again
  let devAs = new Set();
  const devRetried = new Set();
  // Those copies, as a garden starts, until each is judged again: none of
  // their pictures is laid on the tree, nor any page opened with them,
  // before (judgeKept). Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md
  let doubted = new Set();
  // Those the person chose a demo login for, and those whose one they
  // stopped using: any other that works is used too (demoOf in
  // src/pictures.mjs). Shown with one, when theirs works (src/demo/); what the
  // app's code says of it, read once for each reading of the code and only
  // when one is to be tried; and the ways that open its pages
  // sketches: whether demo logins are tried: true, false, or "browser", only
  // in the garden's own browser, never in a copy of the app, and for the apps
  // that can open there (previewTakes): a builder's preview. Known with the
  // code (readTree), and off until then. demosApart: the app's own server is
  // told nothing made up (src/demo/apart.mjs)
  let sketching = sketches === true, demosApart = sketches === "browser";
  let demosOn = new Set(), demosMore = new Set(), demosStopped = new Set(), demoRead = null, demoBroken = false, demoWays = new Map(), demoBoss = null, signsIn = false;
  // Whether a copy of the app may be run for one its own server keeps out
  // (src/demo/copy.mjs), and whether it could at all (runsAsCopy); how many
  // failed, when the last one ended, and what stops the one running now
  // copyRows: whether it has a database of its own, so sample rows in it
  let copyable = false, runsAsCopy = false, copyRows = false, copyFailed = 0, copyEnded = 0, copying = null;
  const demoOf = () => (demoRead ??= !sketching || !scan?.ctx ? Promise.resolve(null) : (async () => {
    const read = withServer(await readDemoLogin(scan.ctx, scan.sources), await planned());
    demoBoss = bossOf(read.shapes);
    return read;
  })().catch((error) => { log(`demo login: ${error.message}`, "warn"); demoBroken = true; return null; }));
  const borrowedOf = (saved) => new Set(saved.filter((s) => s.borrowed).map((s) => s.name));
  const devOf = (saved) => new Set(saved.filter((s) => s.dev).map((s) => s.name));
  const sameSet = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
  // When each saved sign-in was written, as last read: one written since is
  // that journey's alone to take up (signedIn)
  let sessionStamps = new Map();
  // Whose each saved sign-in is, as a print, or null where it doesn't say
  // (accountIn). Kept with each picture taken with it (whose)
  let accounts = new Map();
  const readAccounts = async (saved) => new Map(await Promise.all(saved.map(async (s) => [s.name, accountIn(await savedState(signinsOf, s.name).catch(() => null))])));
  // How many times another person's took its place, on the graph as role.turn:
  // the comparisons made as the last one are made again
  const turns = new Map();
  const stampsOf = async (saved) => new Map(await Promise.all(saved.map(async (s) => [s.name, await stat(s.storageState).then((f) => f.mtimeMs, () => 0)])));
  // When each copy of the person's sign-in is said to have run out
  // (ranOutAt): it holds no refresh token, so from then on the journey is
  // out whatever its pictures say, until a newer one is handed over (F7)
  let copyOut = new Map(), dueTimer = null;
  const dueNow = () => new Set([...copyOut].filter(([, at]) => at !== null && at <= Date.now()).map(([who]) => who));
  async function readCopies(saved) {
    copyOut = new Map(await Promise.all(saved.filter((s) => s.borrowed).map(async (s) => [s.name, ranOutAt(copyEnds(await savedState(signinsOf, s.name).catch(() => null) ?? {}))])));
    // The state turns as the next one falls due, with nothing else to tell it
    clearTimeout(dueTimer);
    const next = Math.min(...[...copyOut.values()].filter((at) => at !== null && at > Date.now()));
    if (Number.isFinite(next)) { dueTimer = setTimeout(() => { if (closed || !graph) return; build(); publish(); }, next - Date.now() + 50); dueTimer.unref?.(); }
  }
  async function readJourneys() {
    const saved = await savedRoles(signinsOf).catch(() => []);
    sessionStamps = await stampsOf(saved);
    accounts = await readAccounts(saved);
    await readCopies(saved);
    signedInAs = new Set(saved.map((s) => s.name));
    borrowedAs = borrowedOf(saved);
    devAs = devOf(saved);
    borrowingOff = await borrowOff(signinsOf).catch(() => false);
    browserSaid = await browserIs(signinsOf).catch(() => null);
    await readDemos();
    journeys = [...configRoles, ...saved.filter((s) => !configRoles.some((c) => c.name === s.name)).map(({ name }) => ({ name }))];
  }
  // Whether the app's dev server can answer for a demo login, for the code
  // as it was last read (src/stand-in-plan.mjs). It is this process's own, so
  // a garden beside the app has none
  let standIn = null, standInOf = null;
  async function planned() {
    const of = scan;
    if (standInOf === of) return standIn;
    const made = await planStandIn({ scan: of, state: standInServer(null, { make: false }) }).catch((error) => { log(`stand-in: ${error.message}`, "warn"); return null; });
    if (scan !== of) return standIn;
    [standIn, standInOf] = [made, of];
    if (made?.server) for (const key of Object.keys(made.server.own)) delete made.server.own[key];
    if (made?.server) Object.assign(made.server.own, made.own);
    return standIn;
  }
  // Pictures asked for again, taken first in the next pass, and the entries
  // they replace, whose files go once the new picture is saved
  const first = new Set(), replaced = new Map();
  // The targets within pictureLimit: a page pictured already may be taken
  // again, a new one only while its journey has room. One with no address
  // yet isn't taken, so it holds no place
  const capped = (targets, sketch = false) => {
    if (pictureLimit == null) return targets;
    const had = new Map(), mine = (role) => had.get(role) ?? had.set(role, new Set()).get(role);
    for (const p of pictures.values()) if (isSketch(p) === sketch) mine(p.role).add(p.path);
    return targets.filter((t) => { if (!t.url) return true; const kept = mine(t.role); if (!kept.has(t.path) && kept.size >= pictureLimit) return false; kept.add(t.path); return true; });
  };
  // Addresses the person's browser opened, for pattern pages no picture has
  // one for (seenPath)
  let addresses = new Map();
  // Pages that failed, wanted again after a change to the code, which may
  // have fixed them
  const stale = new Set();
  // key → { why, n }: how often a change elsewhere retook a failed page that
  // failed the same way each time (STALE_TRIES)
  const staleTries = new Map();
  let graph = null, stage = null, seq = 0, started = null, closed = false;
  // What the last start ended with when it failed: the next change to a file,
  // or the next time the garden is asked for, starts again (begin)
  let failed = null;
  // The tree of the start under way or done: settled once the first graph
  // from the code is published, well before the start itself is (treeDone)
  let treeRun = null;
  // What is read after the tree (readFacts), for the code as last read:
  // never rejects. A picture pass and the history wait for it
  let factsRun = Promise.resolve();
  function begin(tl) {
    const again = !!failed, before = treeRun;
    const tree = treeRun = {};
    tree.promise = new Promise((resolve, reject) => Object.assign(tree, { resolve, reject }));
    tree.promise.catch(() => {});
    // A start a reset dropped before this one began: its tree is this one's
    before?.resolve(tree.promise);
    const run = start(tl, tree);
    started = run;
    failed = null;
    // Tried again after a start that failed: said to whoever heard it fail
    if (again) publish();
    run.catch((error) => {
      tree.reject(error);
      if (started !== run) return;
      failed = error;
      log(`couldn't read the app: ${firstLine(error)}`, "error");
      // Nothing is being read any more: a host already showing the shell
      // hears it, and asks why (failure)
      setStage(null);
    });
    return run;
  }
  // A reset ends the work under way: a picture pass of an older generation
  // stops between pages and its results are dropped
  let generation = 0, timeline = newTimeline("start");
  // What the garden did, newest last: on stderr with VIBEGARDEN_DEBUG=1, and
  // kept for tests
  const logLines = [];
  function log(text, level = "info") {
    debug(text);
    logLines.push({ at: Date.now(), level, text: String(text) });
    if (logLines.length > 200) logLines.splice(0, logLines.length - 200);
  }
  // timings: every step's start and end goes out as a snapshot of its own,
  // so the Dev panel sees a step begin; otherwise they ride along
  const step = (tl, id, label, opts = {}) => timelineStep(tl, id, label, { ...opts, onChange: timings ? () => { if (tl === timeline) publish(); } : undefined });
  // tl: the timeline, or a log of work (a saved file's step), which gets a row
  async function timed(tl, id, label, work, detailOf = () => null) {
    if (!tl) return work();
    const s = tl.row ? tl.row(label) : step(tl, id, label);
    try {
      const value = await work();
      let detail = null;
      try { detail = detailOf(value); } catch {}
      s.done(detail);
      return value;
    } catch (error) { s.done(`failed: ${error.message}`, "warn"); throw error; }
  }
  const subscribers = new Set();
  let lastSent = -Infinity, timer = null;
  // The garden's own pictures: what each page showed, the pass under way,
  // and its progress line, shown in the footer once the stages are done
  let pictures = new Map(), picturing = null, again = false, pictureTimer = null, pictureStage = null, pictureUrl = null, noBrowser = false;
  // Every lane of a pass has ended, once: every page that can be pictured
  // has been. firstLeafed: Visitor's lane has, or it wanted nothing, which
  // is all the first comparisons wait for (src/visual-history.mjs)
  let leafed = false, firstLeafed = false;
  // Visitor's lane has ended: the users no page asks a sign-in of are known
  // now (likeVisitor in build), so the tree is built again with them
  const visitorLeafed = () => { if (firstLeafed) return; firstLeafed = true; if (graph && !closed) build(); };
  // No address for the app, or it didn't answer when last asked: nothing is
  // on its way, so no journey says it is waiting its turn
  let appDown = !appUrl;
  // ---- Lanes ----
  // Where each journey's lane is, by name: { state, done, of, why? }, on the
  // graph as role.filling. queued: its turn is coming. taking: its pages are
  // being pictured, done of them so far. done: its lane ended. stopped: it
  // took too long or kept failing (why), and waits to be asked again
  // (retryJourney, retakePages, a sign-in, a change to the code).
  // needs-signin: nothing opens its pages until the person signs in. Only
  // while pictures can be taken; a state of a user (Owner) has none
  const fillings = new Map();
  // How often a journey's lane failed the same way running ({ why, n }), and
  // until when one that failed is left alone before it is tried again
  const laneFails = new Map(), heldUntil = new Map();
  // A sign-in saved or forgotten for a journey moves its epoch: its lane
  // under way ends and starts again, and no other journey's does
  const epochs = new Map(), epochOf = (who) => epochs.get(who) ?? 0;
  // What a copy of a sign-in is judged by (borrowAim), with the languages
  // the code lists
  const aimOf = (who) => { const aim = borrowAim(graph, pictures, who); return aim && { ...aim, locales: codeLocales }; };
  // The lane in hand ({ role, stop, ended, arm }), and the copy of the app
  // being pictured, while one is
  let lane = null, copyRun = null;
  const browsers = keptBrowser({ launch });
  const fillingOn = () => !!out && takeOwnPictures && !noBrowser && !appDown;
  const stoppedLane = (who) => fillings.get(who)?.state === "stopped";
  // What a journey with no lane to run says: it needs a sign-in, or is done
  const restOf = (who) => { const r = graph?.roles.find((x) => x.name === who); return r && r.name !== "guest" && needsSignin(r) ? "needs-signin" : "done"; };
  // Before a first pass has ended (passed), and while one is due, a journey
  // not yet looked at is waiting its turn
  let passed = false;
  // A journey at rest says afresh which: one the same as Visitor needs a
  // sign-in again once a page stops a visitor, and back
  const fillingOf = (r) => {
    const f = fillings.get(r.name);
    if (!f) return { state: !passed || picturing || pictureTimer ? "queued" : restOf(r.name), done: 0, of: 0 };
    return f.state === "done" || f.state === "needs-signin" ? { ...f, state: restOf(r.name) } : { ...f };
  };
  function fill(who, patch) {
    const next = { done: 0, of: 0, ...fillings.get(who), ...patch };
    if (next.state !== "stopped") delete next.why;
    fillings.set(who, next);
    const r = fillingOn() ? graph?.roles.find((x) => x.name === who && x.kind !== "context") : null;
    if (!r) return;
    // A count alone is written on the graph in hand. Another state or why is
    // another graph: a stream is sent a graph only when it isn't the one it
    // has (src/host/core.mjs), and a lane that stopped with no picture taken
    // builds none by itself
    if (r.filling?.state === next.state && r.filling?.why === next.why) { r.filling = { ...next }; return; }
    graph = { ...graph, roles: graph.roles.map((x) => (x === r ? { ...x, filling: { ...next } } : x)) };
  }
  // A lane begun again from nothing: what it failed with is forgotten, a
  // stopped one waits its turn, and the one in hand ends (by) or is given
  // its whole time again
  function freeLane(who, { end = false } = {}) {
    laneFails.delete(who);
    heldUntil.delete(who);
    if (lane?.role === who) { if (end) lane.stop.abort(); else lane.arm(); }
    if (lane?.role !== who || end) fill(who, { state: "queued" });
  }
  // The journeys whose lane was cut because the app stopped answering: each
  // waits its turn again once it answers
  const cut = new Set();
  // Whether a pass has asked the app yet: what was asked as the garden
  // started says nothing after that
  let appAsked = false;
  function appIs(up) {
    if (appDown === !up) return;
    appDown = !up;
    if (up) answeredAgain();
    if (graph && !closed) { build(); publish(); }
  }
  // The app answers again. What was kept of pages it never answered for
  // goes (no try, and nothing a demo login is judged by), and the lanes cut
  // short or left with such pages wait their turn again, with nothing held
  // against them
  function answeredAgain() {
    const again = new Set(cut);
    cut.clear();
    let dropped = 0;
    for (const [key, p] of pictures) if (noAnswer(p)) { pictures.delete(key); again.add(p.role); dropped++; }
    if (dropped) { log(`the app answers again: ${dropped} page${dropped === 1 ? "" : "s"} it never answered for will be tried afresh`); if (out) writePictures(out, new Map(pictures)).catch(() => {}); }
    for (const who of again) { laneFails.delete(who); heldUntil.delete(who); if (!stoppedLane(who)) fillings.set(who, { done: 0, of: 0, ...fillings.get(who), state: "queued" }); }
  }
  // The pages a journey opened at some time, by pictureKey: kept apart from
  // the pictures, since a page taken again loses its entry first
  const openedOnce = new Set();
  const noteOpened = () => { for (const [key, p] of pictures) if (p.status === "captured" || p.opened) openedOnce.add(key); };
  // Pictures ([key, picture]) gone for good: from the tree, from disk, and
  // from what was opened before
  async function forgetPictures(gone) {
    for (const [key] of gone) { pictures.delete(key); openedOnce.delete(key); replaced.delete(key); }
    if (!out || !gone.length) return;
    await writePictures(out, new Map(pictures));
    for (const [, p] of gone) await dropShots(out, p, null);
  }
  // What was seen as one person, with another's sign-in saved now: never
  // shown as theirs, nor where the first was sent. One that signed out and
  // didn't say who it was (LEFT) is another's too
  const LEFT = "left";
  function othersPictures() {
    const gone = [...pictures, ...replaced].filter(([, p]) => !isSketch(p) && accounts.has(p.role) && (p.whose ?? null) !== accounts.get(p.role));
    for (const who of new Set(gone.map(([, p]) => p.role))) { turns.set(who, (turns.get(who) ?? 0) + 1); log(`${who}'s sign-in is another person's: its pages are opened again`); }
    return forgetPictures(gone).catch((error) => log(`pictures: couldn't save: ${error.message}`, "error"));
  }
  // The lane in hand, for the tree: whose it is (role), the pages being
  // pictured now, every branch's at once (pages, their node ids; page, the
  // latest of them), and that lane's count. Not null from a pass's first
  // lane to its last one's end; null between passes
  let taking = null;

  const shownStage = () => stage ?? pictureStage;
  const snapshot = () => ({ seq, stage: shownStage(), graph, picturing: taking });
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

  // The pages from the code, with the pictures the garden has of them
  function build() {
    const drawn = (roles) => buildGraph({ repoName: name, scan, configRoles: roles, out, lastChanges: changes?.pages, behindChanges: changes?.behind });
    let fresh = drawn(journeys);
    // A visitor stopped at sign-in is a signed-in user seen by the browser:
    // with none found in the code or saved, Member joins, needing a sign-in
    // An area's account (Admin) isn't one: a visitor is stopped outside it
    const areas = new Set((scan?.routes ?? []).map((r) => areaOf(r.path)).filter(Boolean));
    const someone = fresh.roles.some((r) => r.kind === "account" && r.name !== "guest" && !areas.has(r.name));
    // Nor does one who only saw pages that never finished or that broke, in
    // an app with a sign-in: what its check does while nothing answers it
    // A sign-in page that asks is the page itself (visitorAsked)
    const stopsJoin = !someone && ([...pictures.values()].some((p) => p.role === "guest" && (stoppedAtSignin(p) || visitorAsked(p))) || (signsIn && [...pictures.values()].filter((p) => p.role === "guest" && p.waiting).length > 1));
    // An app with a sign-in page of its own where, once Visitor's pictures
    // are done, no page asks for one: Member joins all the same, the same
    // as Visitor (likeVisitorOf in src/pictures.mjs) until a page stops a
    // visitor. Spec: docs/specs/2026-12-20-no-false-signin-design.md
    // A visitor sent home from a page (sentHome in src/pictures.mjs), in an
    // app with a sign-in page of its own, is the same sign: the page is kept
    // for someone, and a sign-in is judged by opening it
    const homeJoin = !someone && !stopsJoin && (scan?.routes ?? []).some((r) => SIGNIN_PAGE.test(r.path)) && [...pictures.values()].some((p) => sentHome(p) || (shownNotFound(p) && (scan?.routes ?? []).some((r) => r.path === p.path)));
    const quietJoin = !someone && !stopsJoin && !homeJoin && firstLeafed && (scan?.routes ?? []).some((r) => SIGNIN_PAGE.test(r.path)) && noneAsked(pictures, (scan?.routes ?? []).filter((r) => !areaOf(r.path)).map((r) => r.path));
    const joined = stopsJoin || homeJoin || quietJoin ? [...journeys, { name: "member" }] : journeys;
    if (joined !== journeys) fresh = drawn(joined);
    // Whoever runs things, where only being turned away tells of them
    const boss = sketching ? bossWanted(fresh, pictures, demoBoss) : null;
    if (boss) fresh = drawn([...(joined.length ? joined : fresh.roles.filter((r) => r.kind === "account").map((r) => ({ name: r.name }))), { name: boss }]);
    const laid = doubted.size ? new Map([...pictures].filter(([, p]) => !doubted.has(p.role) || isSketch(p))) : pictures;
    // The signed-in users that come only from a name in the code, the same
    // as Visitor while no page asks for a sign-in, once Visitor's pictures
    // are done: never one the settings name, one with a saved or a dev
    // sign-in, or one code that checks roles names (src/people.mjs)
    const named = new Set(configRoles.map((r) => r.name));
    const fromName = (name) => { const found = scan?.roles?.find((r) => r.name === name); return found ? !(found.evidence ?? []).some((e) => e.kind === "role-code") : name === "member" && quietJoin; };
    const likeVisitor = firstLeafed ? new Set(fresh.roles.filter((r) => r.kind === "account" && r.name !== "guest" && !named.has(r.name) && !signedInAs.has(r.name) && !settings.devSignin?.[r.name] && fromName(r.name)).map((r) => r.name)) : null;
    graph = applyPictures(fresh, laid, { likeVisitor, saved: signedInAs, borrowed: borrowedAs, due: dueNow(), demos: sketching && takeOwnPictures && !noBrowser && !demoBroken ? demosOn : null, copies: copyable, more: demosMore, stopped: demosStopped, inside: !!standIn?.inside, limit: pictureLimit, settled: firstLeafed, halted: new Map([...fillings].filter(([, f]) => f.state === "stopped").map(([who, f]) => [who, f.why ?? null])) });
    // Addresses that only lead to another page: no pages, and said
    if (scan?.redirects?.length) graph.redirects = scan.redirects.map(({ path, to }) => ({ path, to }));
    if (borrowingOff) graph.borrowing = "off";
    if (browserSaid) graph.browserIs = browserSaid;
    for (const r of graph.roles) if (devAs.has(r.name) && r.signin && r.signin !== "none") r.dev = true;
    // A setting that was left out is said, not only logged: a bad writeHosts
    // would otherwise let the picture browser save without anyone knowing
    if (settingProblems.length) graph.settingProblems = [...settingProblems];
    // The app's own name and icon, for the tag on the trunk, including in a
    // saved report. name stays the folder's: saved notes and the tree's own
    // shape are kept by it
    if (appName) graph.title = appName;
    if (icon) graph.icon = icon;
    if (firstCommitDate) graph.firstCommitDate = firstCommitDate;
    for (const r of graph.roles) if (turns.has(r.name)) r.turn = turns.get(r.name);
    if (fillingOn()) for (const r of graph.roles) if (r.kind !== "context") r.filling = fillingOf(r);
  }
  // A history as the viewer lists it: no recipes, prompts cut
  // (changesForGraph), and on each change the logic examples the settings
  // name for it. Kept for each history until the settings or the app change
  const views = new WeakMap();
  function viewed(history) {
    if (!history) return [];
    const h = history;
    const scenarios = showLogic && settings.behavior?.length ? settings.behavior : null, app = scan?.app || null;
    const kept = views.get(h);
    if (kept && kept.scenarios === scenarios && kept.app === app) return kept.rows;
    const plain = changesForGraph(h);
    const rows = !scenarios ? plain : plain.map((view, i) => {
      const entry = h.changes[i];
      const found = scenarios.filter((scenario) => matchesLogic(entry, scenario, app));
      return found.length ? { ...view, logic: found.map((scenario) => ({
        id: scenario.id, title: scenario.title, key: logicKey([entry.recipe ?? null, scenario]),
      })) } : view;
    });
    views.set(h, { scenarios, app, rows });
    return rows;
  }
  // What the picture browser runs with: a bad value is dropped, logged, and
  // carried on the graph for the summary and the footer
  async function readSettings(tl = null) {
    const of = scan, gen = generation;
    // Whether the graph says something else now (the settings, their problems)
    return timed(tl, "settings", "Reading the browser settings", async () => {
      const found = await suitePaths(repo, out, null, of?.app || null);
      const read = await loadSettings(found);
      // The app's own Supabase, guarded as writeHosts would be, with no
      // setting (guardWrites in src/guard.mjs)
      const ownHosts = await readSupabaseHosts(of?.ctx, of?.sources).catch(() => []);
      if (ownHosts.length) read.settings = { ...read.settings, ownHosts };
      if (of !== scan || gen !== generation) return false;
      // The settings too: the scenarios a change is matched with are among
      // them (viewed)
      const had = JSON.stringify([settings, settingProblems]);
      paths = found;
      settings = read.settings;
      settingProblems = read.problems;
      for (const problem of read.problems) log(`settings: ${problem}`, "warn");
      const differs = had !== JSON.stringify([settings, settingProblems]);
      // The logic examples on each change are the settings' (viewed): the
      // list says so under a new key, with the publish this brings
      if (differs) setChanges();
      return differs;
    }, () => `${Object.keys(settings).length} set`);
  }
  // A copy's dev server makes each page the first time it is asked for,
  // which on a busy machine outlasts a picture's wait: each of a journey's
  // pages is asked for once first, as that journey, a read of the private
  // copy alone, within a minute and a half in all
  async function warmCopy(copy, read, who, targets, signal) {
    const cookie = copy.cookiesFor(demoWho(who, graph.roles.map((r) => r.name), read.shapes)).map((c) => `${c.name}=${c.value}`).join("; ");
    const until = Date.now() + 90000;
    for (const t of targets.filter((x) => x.url)) {
      if (signal.aborted || Date.now() > until) break;
      await fetch(pageHref(t.url, copy.url, scan?.base), { headers: { cookie }, redirect: "manual", signal: AbortSignal.any([signal, AbortSignal.timeout(Math.max(1, until - Date.now()))]) }).then((r) => r.body?.cancel()).catch(() => {});
    }
  }
  // The pages, from the code alone: all the tree needs, with the saved
  // sign-ins and pictures (start). No git here, and no browser. False when a
  // reset began meanwhile, whose own reading it is now
  async function readTree(tl = null) {
    const gen = generation;
    const read = await timed(tl, "routes", "Reading the routes", () => scanRepository(repo, { app, readdir }), (s) => `${s.routes.length} pages · ${s.filesScanned} files`);
    if (gen !== generation) return false;
    scan = read;
    // The app the changes are matched in may be another now
    setChanges();
    // Read again from the new code, its ways tried again
    demoRead = null;
    demoBroken = false;
    demoWays = new Map();
    const pkg = await Promise.resolve(read.ctx?.read("package.json")).then(JSON.parse).catch(() => null);
    if (scan !== read) return false;
    if (sketches === "browser") sketching = previewTakes(pkg);
    demosApart = sketches === "browser" || previewTakes(pkg);
    runsAsCopy = sketches !== "browser" && canCopy(pkg);
    copyable = sketching && runsAsCopy;
    copyRows = runsAsCopy && !!(await databaseOf(read.ctx).catch(() => null));
    copyFailed = 0;
    signsIn = sketching && ((read.routes ?? []).some((r) => /(?:^|\/)(?:log-?in|sign-?in)(?:\/|$)/i.test(r.path)) || Object.keys({ ...pkg?.dependencies }).some((d) => /^(?:@clerk\/|@auth0\/|@supabase\/|firebase$|better-auth$|next-auth$|@convex-dev\/auth$|appwrite$|pocketbase$|@base44\/|@descope\/|@kinde|@stackframe\/|@workos)/.test(d)));
    return true;
  }
  // What else the code says, read once the tree is out and all at once: the
  // app's name and icon, the pages that can't redirect, addresses for pattern
  // pages, the settings, and from git when each page, and the code behind it,
  // last changed. Each lands on the graph by itself, published when the graph
  // says something else for it; one that fails is logged and the rest go on.
  // One read for code since read again, or before a reset, is dropped
  const datesPrint = (c) => JSON.stringify([[...(c?.pages ?? [])], [...(c?.behind ?? [])]]);
  function readFacts(tl = null) {
    const of = scan, gen = generation;
    const live = () => of === scan && gen === generation;
    const land = (redraw) => { if (redraw && graph && !closed && live()) { build(); publish(); } };
    const fact = (id, reading) => reading.then(land, (error) => log(`${id}: ${firstLine(error)}`, "warn"));
    const appDir = of.app ? join(repo, of.app) : repo;
    const landDates = (read) => {
      if (!live()) return read;
      const had = datesPrint(changes);
      // Git too slow or failing: the dates the garden had stay until a read
      // with longer to finish lands
      datesFailed = !!read.failed;
      if (!datesFailed || !changes) changes = read;
      if (datesFailed) datesAgain();
      land(had !== datesPrint(changes));
      return read;
    };
    const landFirstDate = (date) => {
      if (!live() || !date || date === firstCommitDate) return;
      firstCommitDate = date;
      land(true);
    };
    const run = Promise.all([
      fact("name", timed(tl, "name", "Reading the app's name and icon", () => Promise.all([readAppName(appDir).catch(() => null), readIcon(appDir, { out }).catch(() => null)])).then(([named, drawn]) => {
        if (!live()) return false;
        const redraw = named !== appName || JSON.stringify(drawn) !== JSON.stringify(icon);
        [appName, icon] = [named, drawn];
        return redraw;
      })),
      fact("redirects", timed(tl, "redirects", "Finding the pages that can't redirect", () => redirectFree(of), (s) => `${s.size} pictured with no wait for one`).then((still) => { if (live()) stillPages = still; return false; })),
      fact("addresses", timed(tl, "addresses", "Finding addresses for pattern pages", () => Promise.all([localesInCode(of), addressesInCode(of)]), ([, g]) => `${g.size} with one in the code`).then(([locales, guesses]) => { if (live()) [codeLocales, codeGuesses] = [locales, guesses]; return false; })),
      fact("settings", readSettings(tl)),
      fact("git", timed(tl, "git", "Reading git history (last change, code behind)",
        () => Promise.all([Promise.resolve(readDates(of)).then(landDates), readFirstCommitDate(repo).then(landFirstDate)]),
        ([c]) => `${c.pages.size} pages dated · ${c.behind.size} with code behind · ${c.shared.size} with shared code${c.failed ? " · git too slow, read again in the background" : ""}`).then(() => false)),
    ]).then(() => {});
    factsRun = run;
    return run;
  }
  // The dates read once more after a read that failed, published when they
  // land. One at a time: one that finishes for code read since is dropped,
  // and the read starts again for the new code if that failed too. A picture
  // judged current with no dates may be older than its page's code: a pass
  // follows
  let datesFailed = false, datesReading = null;
  function datesAgain() {
    if (datesReading || closed) return;
    const forScan = scan;
    datesReading = Promise.resolve(readDates(forScan, { timeoutMs: DATES_AGAIN_MS })).then((read) => {
      datesReading = null;
      if (closed) return;
      if (forScan !== scan) { if (datesFailed) datesAgain(); return; }
      if (read.failed) { log("git: too slow to date the pages, even with 30 s", "warn"); return; }
      datesFailed = false;
      changes = read;
      if (graph) { build(); publish(); schedulePictures(0); }
    }, (error) => { datesReading = null; log(`git: ${firstLine(error)}`, "warn"); });
  }

  async function start(tl = timeline, tree = treeRun) {
    log(STAGES.code);
    onStage(STAGES.code);
    stage = STAGES.code;
    const gen = generation;
    // A reset began meanwhile: this start's tree is the one that grows now
    // (begin hands it on where the reset hasn't started again yet)
    const dropped = () => { if (treeRun !== tree) tree.resolve(treeRun.promise); return graph; };
    // Beside the scan, which takes the time: the saved sign-ins, so no
    // journey with one is ever drawn as needing it (signinOf in
    // src/pictures.mjs) and none joins later; the saved pictures; and the
    // addresses the person's browsing gave
    const saved = out && takeOwnPictures ? timed(tl, "saved-pictures", "Reading saved pictures", () => readPictures(out).catch(() => new Map()), (p) => `${p.size} kept`) : null;
    // And whether git has a commit: the list of changes says it is being
    // read only where there is something to read. Never waited for
    commitsKnown = false;
    commitsRun = (keepHistory && historyDir() ? hasCommit(repo) : Promise.resolve(false)).then((found) => {
      if (gen !== generation || closed) return false;
      commitsKnown = true;
      historyDue = found;
      tellChanges();
      return found;
    });
    const journeysRead = readJourneys(), addressesRead = out && takeOwnPictures ? readAddresses() : null;
    // And whether the app answers, so the first tree of one that doesn't has
    // no journey waiting its turn. Never waited for: an app that refuses has
    // said so long before the code is read
    appAsked = false;
    if (out && takeOwnPictures && !appDown) appAddress().then((url) => (url ? answers(url) : null)).then((ok) => { if (ok === false && !appAsked && gen === generation && !closed) appIs(false); }, () => {});
    if (!(await readTree(tl))) return dropped();
    await journeysRead;
    doubted = out && takeOwnPictures && !noBrowser ? new Set(borrowedAs) : new Set();
    if (out) sweepDemoCopies(out).catch(() => {});
    const kept = await saved, browsed = await addressesRead;
    if (gen !== generation) return dropped();
    // A page the app never answered for when it was last tried is no try
    if (kept) { for (const [key, p] of kept) if (noAnswer(p)) kept.delete(key); pictures = kept; await othersPictures(); noteOpened(); for (const key of keyless(kept)) stale.add(key); }
    if (browsed) addresses = browsed;
    await timed(tl, "draw", "Building the graph", async () => build(), () => `${graph.nodes.length} nodes`);
    step(tl, "tree", "Tree drawn (pages)", { mark: true });
    setStage(null);
    // The tree is out. The rest lands on it as it is read; the pictures and
    // the history start now, and wait for what they need of it themselves
    const facts = readFacts(tl);
    watchSessions();
    schedulePictures(0);
    routesSeen = routesPrint();
    readHead();
    readHistory();
    watchHistory();
    tree.resolve(graph);
    await facts;
    return graph;
  }

  // ---- The history of changes ----
  // Never on the graph: it is most of what a graph would weigh. The newest
  // HEAD_CHANGES are read as soon as the tree is out (readHead: one short
  // read of git) and listed at once; the whole history follows (readHistory):
  // Claude Code's sessions copied into the output folder's changes/
  // (archive.mjs), then the history from that copy and git (changes.mjs),
  // kept there with its recipes. Hosts read `changes` for how it stands and
  // historySoFar for the changes; a snapshot goes out whenever its key changes.
  // Built again after a commit, a new prompt or a change to the pages; one
  // build at a time, the last asked for always run
  let history = null, historyRun = null, historyAgain = false, historyTimer = null, historySeen = null;
  // The newest changes alone (a limited build: its prompt recipes aren't
  // trusted), and whether it is newer than the whole history in hand
  let head = null, headFresh = false, headRun = null, headAgain = false;
  // Whether git has a commit to read (start), why the whole read failed, and
  // whether it is being tried again; fullSeq counts the histories that read
  // differently from the one before
  let commitsRun = Promise.resolve(false), historyDue = false, historyFailed = null, historyRetrying = false, fullSeq = 0;
  // Whether git has been asked yet if there is a commit: until it has, a
  // garden that keeps a history says it is being read, never that there is
  // none (the first thing a page hears, before anything is read)
  let commitsKnown = false;
  const historyDir = () => (out ? join(out, "changes") : null);
  // What the list of changes says now: { key, list, more, reading, failed, commits }.
  // commits: every commit in hand and its time, for the version a day ended at (time.js).
  // reading: nothing is listed yet and something will be, or a failed read is
  // being tried again. more: older changes exist, or the whole history is
  // still to come. key: new whenever any of it is, or the settings' logic
  // examples, the app, or the whole history in hand
  let changesNow = null;
  function changesOf() {
    const shown = headFresh && head ? head : history ?? head, rows = viewed(shown), commits = shown?.commits ?? [];
    const list = rows.slice(0, HEAD_CHANGES);
    const unasked = !commitsKnown && keepHistory && !!historyDir() && !closed;
    const reading = !historyFailed && (unasked ? !head && !history : historyDue && ((!head && !history) || historyRetrying));
    const more = rows.length > list.length || (shown === head && !!head?.more) || (historyDue && !historyFailed && !history);
    const full = !!history && (historyDue || history.changes.length > 0);
    // The branch as one change, beside the list
    const branch = shown?.branch ? changesForGraph({ changes: [shown.branch] })[0] : null;
    const key = createHash("sha1").update(JSON.stringify([generation, list, branch, commits, more, reading, historyFailed, full, fullSeq, (showLogic && settings.behavior) || null, scan?.app || null])).digest("hex").slice(0, 16);
    return { key, list, more, reading, failed: historyFailed, commits, ...(branch ? { branch } : {}) };
  }
  // Whether it says something else now
  function setChanges() {
    const next = changesOf();
    if (next.key === changesNow?.key) return false;
    changesNow = next;
    return true;
  }
  // And a snapshot when it does, once there is a tree to send it with
  const tellChanges = () => { if (setChanges() && graph && !closed) publish(); };
  function readHead() {
    if (!keepHistory || !historyDir() || closed) return;
    if (headRun) { headAgain = true; return; }
    headRun = (async () => {
      do {
        headAgain = false;
        const gen = generation;
        // A reset meanwhile reads its own
        if (!(await commitsRun) || gen !== generation || closed) continue;
        const reading = timings ? step(timeline, "changes-head", "Reading the newest changes") : null;
        await savedForRead();
        const built = await buildHistory({ app: repo, scan, dir: historyDir(), limit: HEAD_CHANGES }).catch((error) => { reading?.done(`failed: ${error.message}`, "warn"); throw error; });
        reading?.done(`${built.changes.length} changes`);
        if (gen !== generation || closed) continue;
        head = built;
        // Listed while the whole history is still being read, or read again
        headFresh = !history || !!historyRun;
        tellChanges();
      } while (headAgain && !closed);
    })().catch((error) => log(`history: the newest changes: ${firstLine(error)}`, "warn")).finally(() => { headRun = null; });
  }
  // What the person lets it use of theirs, for the app the scan reads. Read
  // once: only allowMore() changes it while the garden runs
  let allowedNow = null, allowedFor = null;
  const appFolder = () => join(repo, scan?.app || app || "");
  function allowed() {
    const at = appFolder();
    if (allowedFor !== at) [allowedFor, allowedNow] = [at, allowedIn(at)];
    return { ...allowedNow, prompts: promptsSet ?? allowedNow.prompts, ownEnv: ownEnvSet ?? allowedNow.ownEnv };
  }
  async function allowMore(next) {
    const was = allowed();
    allow(appFolder(), next);
    allowedFor = null;
    const now = allowed();
    // A day's pictures too: what runs ends, and those taken without the
    // files are taken again (wholeKept)
    if (now.ownEnv !== was.ownEnv) {
      await pastEnded();
      pastStop = new AbortController();
      pastShots.clear();
    }
    if (now.prompts !== was.prompts) readHistory();
  }
  // Whether the app has any .env file, and Claude Code any session of it
  async function allowable() {
    const folders = [...new Set([repo, appFolder()])];
    const files = (await Promise.all(folders.map((folder) => listDir(folder).catch(() => [])))).flat();
    return { prompts: !!(await promptsPrint(repo)), ownEnv: files.some((name) => /^\.env(?:\..+)?$/.test(name) && !/example|sample|template|dist$/i.test(name)) };
  }
  function readHistory() {
    if (!keepHistory || !historyDir() || closed) return historyRun ?? Promise.resolve(history);
    if (historyRun) { historyAgain = true; return historyRun; }
    historyRun = (async () => {
      let gen = generation;
      try {
        do {
          historyAgain = false;
          gen = generation;
          const dir = historyDir();
          const reading = timings ? step(timeline, "history", "Reading the history of changes") : null;
          const parts = reading?.log() ?? null;
          const historyRead = (async () => {
            await timed(parts, "working", "saving what isn't committed", () => savedForRead());
            if (allowed().prompts) await timed(parts, "sessions", "copying Claude Code's sessions", () => syncArchive(repo, dir, { inbox: out ? inboxIn(out) : null })).catch((error) => log(`history: ${error.message}`, "warn"));
            return timed(parts, "changes", "commits and prompts into changes", () => buildHistory({ app: repo, scan, dir, prompts: allowed().prompts }), (h) => `${h.changes.length} changes`);
          })();
          historyRead.then((h) => reading?.done(`${h.changes.length} changes`), (error) => reading?.done(`failed: ${error.message}`));
          // A read that never ends is given up on: the list says so, with
          // what it had, and offers to try again (changesAgain)
          const built = await within(historyRead, historyMs);
          if (gen !== generation || closed) break;
          await writeChanges(dir, built).catch(() => {});
          if (gen !== generation || closed) break;
          const before = history ? JSON.stringify(viewed(history)) : null;
          history = built;
          if (before !== null && before !== JSON.stringify(viewed(built))) fullSeq++;
          historyFailed = null;
          // The newest changes are the whole history's from here, unless
          // another read is already asked for
          if (!historyAgain) { headFresh = false; historyRetrying = false; }
          tellChanges();
        } while (historyAgain && !closed);
      } catch (error) {
        log(`history: ${firstLine(error)}`, "warn");
        // Nothing more is coming: the list keeps what it has and says so
        if (gen === generation && !closed) { historyFailed = HISTORY_FAILED; historyRetrying = false; tellChanges(); }
      } finally { historyRun = null; }
      return history;
    })();
    return historyRun;
  }
  // A read that failed, started again: the list says it is being read
  function changesAgain() {
    if (!historyFailed || closed) return false;
    historyFailed = null;
    historyRetrying = true;
    tellChanges();
    if (!head) readHead();
    readHistory();
    return true;
  }
  // The app as one commit had it, for the time machine (docs/specs/2026-12-21-time-machine-design.md).
  // Kept in <out>/time/<commit>/: tree.json, the routes the commit had, and version.json, the pictures
  // taken of its pages. Made when a change is picked, and ahead for
  // the changes the host shows (versionAhead). A version's pictures are built from a neighbour's where
  // no file of the page changed between them (pastChanged), and a version is run only for the other
  // pages. null for anything that isn't a commit of this repository
  const pastScans = new Map(), pastShots = new Map();
  // Versions whose pictures are to be taken, two at a time, and what each lane is on
  const pastWaiting = [], pastLanes = [null, null];
  // The versions a page of this run has been given: never tidied away under it
  const pastUsed = new Set();
  let pastAsks = 0, pastTidying = null, pastGrown = false;
  // Ends every version being read or run: the garden closing, or starting again from nothing
  let pastStop = new AbortController();
  const pastEnded = async () => { pastStop.abort(); await Promise.allSettled([...[...pastShots.values()].map((job) => job.run), ...pastScans.values(), pastTidying]); };
  // A version with other packages than the ones installed has its own installed first (change-packages.mjs)
  let pastPackagesOf;
  const pastPackages = () => (process.env.VIBEGARDEN_OLD_PACKAGES === "0" ? null : (pastPackagesOf ??= createPackages(out, { installed: () => nearestModules(join(repo, scan?.app ?? "")) })));
  const pastPrefix = (commit) => `time/${commit}/`;
  const pastDir = (commit) => join(out, "time", commit);
  // Whole hashes only, so a commit has one folder
  const isCommit = (commit) => typeof commit === "string" && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(commit);
  const readKept = (commit, file) => readFile(join(pastDir(commit), file), "utf8").then(JSON.parse, () => null);
  const keep = async (commit, file, data) => { await mkdir(pastDir(commit), { recursive: true }); await writeWhole(join(pastDir(commit), file), JSON.stringify(data)); };
  // Used now: what was used longest ago is tidied away first
  const touchPast = (commit) => { const now = new Date(); return utimes(join(pastDir(commit), "version.json"), now, now).catch(() => {}); };
  // The commits of the history, newest first, [sha, ms]: those with no row of their own in the list too
  const pastCommits = () => (history ?? head)?.commits ?? [];
  // Files that change no page's looks: the lockfiles, notes, tests, CI. (The garden says of a change
  // to nothing but these that there is nothing to compare, as here)
  const NOT_LOOKS = /(?:^|\/)(?:pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|package\.json|LICENSE[^/]*|\.gitignore|\.github\/.+|\.husky\/.+|\.vscode\/.+|\.editorconfig|\.prettier[^/]*|\.eslint[^/]*|eslint\.config\.[^/]+|knip\.[^/]+|.+\.md|.+\.(?:test|spec)\.[cm]?[jt]sx?|__tests__\/.+)$/i;
  // Whether a kept version is whole: no picture of it timed out or was cut short (retry), which a later look may do better
  // A picture of a page that said nothing is blank until it has been tried again (again), so a page
  // that really is empty is not tried for ever; a blank one is never borrowed
  const blank = (entry) => entry?.status === "captured" && !String(entry.summary ?? "").trim();
  const needsAgain = (entry) => !!entry?.retry || (blank(entry) && !entry.again);
  // own: false, taken without the app's .env files: again once a version may have them
  const wholeKept = (kept) => !!kept?.done && !(kept.own === false && allowed().ownEnv) && Array.isArray(kept.entries) && kept.entries.every(([, entry]) => !needsAgain(entry));
  // A version whose pictures are all in hand: taken in this run, or kept from an earlier one
  async function readVersion(commit) {
    const now = pastShots.get(commit);
    if (now) return now.done && !now.why && now.entries.size ? now : null;
    const kept = await readKept(commit, "version.json");
    if (!wholeKept(kept)) return null;
    return { entries: new Map(kept.entries), done: true, why: null };
  }
  // The nearest version in the history (either way, within a few dozen commits) whose pictures
  // are in hand to start from, and the pages the two differ in: { job, changed, from }, changed
  // null for every page, as where it can't be told
  async function pastBase(commit) {
    const commits = pastCommits(), at = commits.findIndex(([sha]) => sha === commit);
    if (at < 0) return null;
    for (let d = 1; d <= 60; d++) {
      for (const other of [at + d, at - d]) {
        const id = commits[other]?.[0], job = id && await readVersion(id);
        if (!job) continue;
        await touchPast(id);
        return { job, changed: (await pastChanged(commit, id)) ?? null, from: id };
      }
    }
    return null;
  }
  // The pictures of a version: { entries, done, why, run }, taken when its turn comes. level: 2 for
  // the day a person is on now, 1 for another asked for, 0 for one made ahead
  // serve: the app at a version from a copy already running (visual-history.mjs)
  function pastPictures(commit, found, level = 0, serve = null) {
    const had = pastShots.get(commit);
    if (had) {
      // The day looked at now goes first, as often as it is said; any other keeps the place it has
      if (level > (had.level ?? 2) || level === 2) { had.level = level; had.asked = ++pastAsks; }
      return had;
    }
    const job = { commit, found, level, serve, asked: ++pastAsks, entries: new Map(), done: false, why: null, signal: pastStop.signal };
    job.run = new Promise((done) => { job.ended = done; });
    pastShots.set(commit, job);
    pastWaiting.push(job);
    pastNext();
    return job;
  }
  // The one a person is on, then what was asked for last, then those ahead in their order
  const sooner = (a, b) => (a.level !== b.level ? a.level > b.level : a.level ? a.asked > b.asked : a.asked < b.asked);
  function pastNext() {
    if (pastTidying) return;
    for (const lane of pastLanes.keys()) {
      if (pastLanes[lane] || !pastWaiting.length) continue;
      const job = pastWaiting.reduce((first, other) => (sooner(other, first) ? other : first));
      pastWaiting.splice(pastWaiting.indexOf(job), 1);
      pastLanes[lane] = job;
      takeVersion(job, lane).finally(() => { pastLanes[lane] = null; job.ended(); tidyPast(); pastNext(); });
    }
  }
  async function takeVersion(job, lane) {
    const { commit, found, signal } = job;
    const prefix = pastPrefix(commit), lay = (entry) => ({
      ...entry,
      ...(entry.screenshot ? { screenshot: prefix + entry.screenshot } : {}),
      ...(entry.profiles ? { profiles: Object.fromEntries(Object.entries(entry.profiles).map(([size, file]) => [size, file ? prefix + file : file])) } : {}),
      ...(entry.parts ? { parts: Object.fromEntries(Object.entries(entry.parts).map(([size, file]) => [size, file ? prefix + file : file])) } : {}),
    });
    try {
      signal.throwIfAborted();
      const kept = await readKept(commit, "version.json");
      if (wholeKept(kept)) { job.entries = new Map(kept.entries); return; }
      const graph = buildGraph({ repoName: name, scan: found, configRoles: journeys });
      let targets = wantedPictures(graph, new Map(), { roles: ["guest"] });
      // A neighbour's pictures stand for the pages this commit left alone
      const base = await pastBase(commit);
      if (base) {
        const taking = new Set(targets.map((t) => t.path));
        for (const [key, entry] of base.job.entries) {
          if (!taking.has(entry.path) || blank(entry)) continue;
          if (base.changed && !base.changed.has(entry.path)) { job.entries.set(key, entry); taking.delete(entry.path); }
        }
        targets = targets.filter((t) => taking.has(t.path));
        log(`time machine: ${commit.slice(0, 7)}: ${job.entries.size} pictures from ${base.from.slice(0, 7)}, ${targets.length} to take`);
      }
      if (targets.length) {
        const version = { rev: commit, near: true }, apart = async (run) => withChangeCopy({ repo, app, out, signal, quiet: true, ownEnv: allowed().ownEnv, lane: `time${lane}`, packages: pastPackages(), appAt: await appAddress().catch(() => null), version }, run);
        await (job.serve ? (run) => job.serve(version, signal, run).catch((error) => { if (error !== NOT_WARM) throw error; return apart(run); }) : apart)(async (url) => {
          // A page that timed out (an old version's first compile is slow) is tried once more
          let todo = targets;
          for (let attempt = 0; attempt < 2 && todo.length && !signal.aborted; attempt++) {
            const taken = await takePicturesInBrowser({
              baseUrl: url.origin, base: found.base ?? "", targets: todo, out: pastDir(commit), routes: found.routes ?? [], redirects: found.redirects ?? [],
              settings, journeys: ["guest"], browser: () => browsers.get(), signal,
              onPicture: (entry) => job.entries.set(keyOf(entry), lay(entry)),
            });
            for (const entry of taken ?? []) job.entries.set(keyOf(entry), lay(entry));
            todo = todo.filter((t) => [...job.entries.values()].some((entry) => entry.path === t.path && needsAgain(entry)));
          }
          for (const entry of job.entries.values()) if (blank(entry)) entry.again = true;
        });
      }
      signal.throwIfAborted();
      const seen = [...job.entries.values()].some((entry) => entry.status === "captured");
      if (!seen) { job.why = "None of this version’s pages opened."; log(`time machine: ${commit.slice(0, 7)}: ${job.why}`, "warn"); }
      // What was cut short is not kept, and is tried again when asked a minute on
      if (job.entries.size && seen && [...job.entries.values()].every((entry) => !needsAgain(entry))) await keep(commit, "version.json", { done: true, ...(allowed().ownEnv ? {} : { own: false }), entries: [...job.entries] }).then(() => { pastGrown = true; }, () => {});
      else setTimeout(() => { if (pastShots.get(commit) === job) pastShots.delete(commit); }, 60_000).unref?.();
    } catch (error) {
      job.why = firstLine(error);
      if (signal.aborted) { if (pastShots.get(commit) === job) pastShots.delete(commit); return; }
      setTimeout(() => { if (pastShots.get(commit) === job) pastShots.delete(commit); }, 60_000).unref?.();
      log(`time machine: ${commit.slice(0, 7)}: ${job.why}${error?.why?.detail ? ` (${String(error.why.detail).slice(-300)})` : ""}`, "warn");
    } finally { job.done = true; }
  }
  // Versions nobody has used for a day go once there are more than PAST_KEPT with pictures, the longest
  // unused first, and routes kept for no day. Never one made ahead or given to a page in this run,
  // or a picture another version kept has borrowed. Only while no version is being taken
  function tidyPast() {
    if (!pastGrown || pastTidying || pastWaiting.length || pastLanes.some(Boolean) || closed || !pastCommits().length) return;
    pastGrown = false;
    pastTidying = sweepPast().catch((error) => log(`time machine: tidying: ${firstLine(error)}`, "warn")).finally(() => { pastTidying = null; pastNext(); });
  }
  async function sweepPast() {
    const now = Date.now(), kept = [];
    const when = (...path) => stat(join(out, "time", ...path)).then((s) => s.mtimeMs, () => 0);
    for (const commit of (await listDir(join(out, "time")).catch(() => [])).filter(isCommit)) {
      const text = await readFile(join(pastDir(commit), "version.json"), "utf8").catch(() => null);
      const at = Math.max(...await Promise.all([when(commit), when(commit, "version.json"), when(commit, "tree.json"), when(commit, "shots")]));
      kept.push({ commit, text, at, held: pastUsed.has(commit) || now - at < 86_400_000 });
    }
    kept.sort((a, b) => b.held - a.held || b.at - a.at);
    let room = PAST_KEPT;
    const goes = kept.filter((v) => { const stays = v.held || (v.text !== null && room > 0); if (v.text !== null) room--; return !stays; });
    if (!goes.length) return;
    const going = new Set(goes), borrowed = new Set();
    for (const v of kept) if (!going.has(v)) for (const [path] of (v.text ?? "").matchAll(/time\/[0-9a-f]{40,64}\/[^"\\]+/g)) borrowed.add(path);
    for (const { commit } of goes) {
      pastShots.delete(commit);
      pastScans.delete(commit);
      if (![...borrowed].some((path) => path.startsWith(pastPrefix(commit)))) { await rm(pastDir(commit), { recursive: true, force: true }); continue; }
      for (const file of ["version.json", "tree.json"]) await rm(join(pastDir(commit), file), { force: true });
      for (const file of await listDir(join(pastDir(commit), "shots")).catch(() => [])) if (!borrowed.has(`${pastPrefix(commit)}shots/${file}`)) await rm(join(pastDir(commit), "shots", file), { recursive: true, force: true });
    }
    log(`time machine: ${goes.length} old versions tidied away`);
  }
  // Each page's files as a commit had them, for the pages it shows and what they import (and the
  // app's frame, layouts and styles): { all: [repo-relative paths], pages: { route path: [indexes] } }.
  // What a later version's picture of the page may differ by
  async function pageFileMap(scan) {
    const ctx = scan?.ctx;
    if (!ctx) return null;
    const prefix = scan.app ? `${scan.app}/` : "";
    const owned = await pageFiles(ctx, scan.routes, prefix);
    const shared = await sharedFiles(ctx, owned, []);
    const all = [], at = new Map(), pages = {};
    const id = (file) => { let i = at.get(file); if (i === undefined) { i = all.length; at.set(file, i); all.push(inRepo(scan.app, file)); } return i; };
    for (const route of scan.routes) {
      const set = new Set([...(owned.reach?.get(route.path)?.seen ?? []), ...(owned.get(route.path) ?? []), ...(shared.get(route.path) ?? [])]);
      pages[route.path] = [...set].map(id);
    }
    for (const file of owned.reached ?? []) id(file);
    return { all, pages };
  }
  // The routes a commit had, and the files of each page: kept, else read from its files laid out with
  // nothing started (a tree kept before the files were is read again)
  function pastScan(commit) {
    if (!pastScans.has(commit)) {
      const { signal } = pastStop;
      const read = (async () => {
        const kept = await readKept(commit, "tree.json");
        if (kept?.found && "files" in kept) return kept.found;
        const [found, files] = await withChangeTree({ repo, app, out, version: { rev: commit }, signal }, async (dir, copy) => {
          const scan = await scanRepository(copy, { app, readdir });
          return [scan, await pageFileMap(scan).catch(() => null)];
        });
        await keep(commit, "tree.json", { found, files }).catch(() => {});
        return found;
      })().catch(() => null);
      pastScans.set(commit, read);
      read.then((found) => { if (!found) pastScans.delete(commit); });
    }
    return pastScans.get(commit);
  }
  // The pages whose picture may differ between two versions, or null for every page: those with a changed
  // file among the files they show in either version. A changed file no page shows (the build's config, an
  // entry) may change them all, unless it is one that draws nothing. undefined where either version's
  // pages' files are not known
  async function pastChanged(commit, other) {
    await Promise.all([pastScan(commit), pastScan(other)]);
    const [a, b] = await Promise.all([readKept(commit, "tree.json"), readKept(other, "tree.json")]);
    if (!a?.files || !b?.files) return undefined;
    const names = await run("git", ["-C", repo, "diff", "--name-only", "--no-renames", "--relative", other, commit], { maxBuffer: 64 * 1024 * 1024 }).then(({ stdout }) => stdout.split("\n").filter(Boolean), () => null);
    if (!names) return undefined;
    const known = new Set([...a.files.all, ...b.files.all]), hit = new Set(names);
    if (names.some((f) => !known.has(f) && !NOT_LOOKS.test(f) && isTaken(scan, f))) return null;
    const changed = new Set();
    for (const map of [a.files, b.files]) for (const [path, at] of Object.entries(map.pages)) if (!at.length || at.some((i) => hit.has(map.all[i]))) changed.add(path);
    return changed;
  }
  // before: the commit's own parent. stored: only a version already whole, never the start of one.
  // want: the day a person is on now, whose pictures go before any other's
  async function treeAt(commit, { before = false, stored = false, want = false, serve = null } = {}) {
    if (!isCommit(commit)) return null;
    if (before) {
      commit = await run("git", ["-C", repo, "rev-parse", `${commit}^`]).then(({ stdout }) => stdout.trim(), () => null);
      if (!isCommit(commit)) return null;
    }
    await pastTidying;
    pastUsed.add(commit);
    // A version kept whole is read at once, not in the queue behind pictures being taken
    if (!pastShots.has(commit)) {
      const kept = await readKept(commit, "version.json");
      if (wholeKept(kept) && !pastShots.has(commit)) { pastShots.set(commit, { entries: new Map(kept.entries), done: true, why: null, run: Promise.resolve() }); await touchPast(commit); }
    }
    if (stored && !(await readVersion(commit))) return null;
    const found = await pastScan(commit);
    if (!found) return null;
    const job = pastPictures(commit, found, want ? 2 : 1, serve);
    const graph = buildGraph({ repoName: name, scan: found, configRoles: journeys });
    if (job.entries.size) applyPictures(graph, job.entries);
    return { ...graph, past: commit, taking: !job.done, ...(job.why ? { whyNot: job.why } : {}) };
  }
  // A version made ready before anybody asks (src/host/stops.mjs): its routes and its pictures.
  // want: a person asked for it meanwhile. Settles once it is, with why where it couldn't be
  let pastSwept = false;
  async function versionAhead(commit, { want = false, serve = null } = {}) {
    const past = await treeAt(commit, { want, serve });
    if (!past) return "This version couldn’t be read.";
    const job = pastShots.get(commit);
    await job?.run;
    // What an earlier run left is tidied away once
    if (!pastSwept) { pastSwept = pastGrown = true; tidyPast(); }
    return job?.why ?? null;
  }
  const pageHistories = createPageHistories({ repo, history: async () => { await started; return (historyRun ? await historyRun : null) ?? history; }, scan: () => scan });
  // A commit moves git's HEAD log; a prompt writes its session's transcript
  let gitDir = null;
  async function historyPrint() {
    gitDir ??= await run("git", ["-C", repo, "rev-parse", "--absolute-git-dir"]).then(({ stdout }) => stdout.trim(), () => "");
    const head = gitDir ? await stat(join(gitDir, "logs", "HEAD")).then((s) => `${s.mtimeMs}:${s.size}`, () => "") : "";
    // A turn the Claude Code hook kept (src/turn-end.mjs keepTurn) is written into its folder by a rename
    const kept = historyDir() ? await stat(join(historyDir(), "turns")).then((s) => `${s.mtimeMs}`, () => "") : "";
    // Main moved (a fetch after a merge): the branch checked out stands elsewhere from it
    const mains = gitDir ? await mainsPrint(gitDir) : "";
    return `${head}#${mains}#${allowed().prompts ? await promptsPrint(repo) : ""}#${kept}`;
  }
  // What isn't committed, saved into the archive (src/working-tree.mjs): one
  // save at a time, those asked for meanwhile one more after it, and whether
  // it says something else now
  let savingNow = null, saveAgain = false, workingTimer = null, heardAt = 0;
  function saveWorkingTree() {
    if (!keepHistory || !historyDir() || closed) return Promise.resolve(false);
    if (savingNow) { saveAgain = true; return savingNow; }
    savingNow = (async () => {
      let changed = false;
      do {
        saveAgain = false;
        if (closed) break;
        changed = (await saveWorking(repo, historyDir()).catch((error) => { log(`history: what isn't committed: ${firstLine(error)}`, "warn"); return false; })) || changed;
      } while (saveAgain && !closed);
      return changed;
    })().finally(() => { savingNow = null; });
    return savingNow;
  }
  // A read of the history waits for the save a moment at most (workingWaitMs)
  async function savedForRead() {
    const saving = saveWorkingTree();
    const done = await Promise.race([saving.then(() => true, () => true), new Promise((r) => { setTimeout(r, workingWaitMs).unref?.(); }).then(() => false)]);
    if (!done) saving.then((changed) => { if (changed && !closed) { log("history: an edit not committed yet, saved late"); readHistory(); readHead(); } }, () => {});
  }
  // After the app's files changed: once they are left alone for a moment,
  // what isn't committed is saved, and the history read again where it moved
  function workingSoon() {
    heardAt = Date.now();
    if (!keepHistory || !historyDir() || closed || !historyTimer) return;
    clearTimeout(workingTimer);
    workingTimer = setTimeout(async () => {
      workingTimer = null;
      if (closed) return;
      if (Date.now() - heardAt < workingQuietMs) { workingSoon(); return; }
      if (await saveWorkingTree()) { log("history: an edit not committed yet"); readHistory(); readHead(); }
    }, workingQuietMs);
    workingTimer.unref?.();
  }
  function watchHistory() {
    if (historyTimer || closed || !keepHistory || !historyDir()) return;
    historyPrint().then((print) => { historySeen ??= print; }, () => {});
    historyTimer = setInterval(async () => {
      const print = await historyPrint().catch(() => historySeen);
      // An edit the hosts didn't hear (one in a hidden folder), saved once the files are quiet
      const moved = !workingTimer && Date.now() - heardAt >= workingQuietMs && await saveWorkingTree();
      if (print === historySeen && !moved) return;
      log(print === historySeen ? "history: an edit not committed yet" : "history: a commit or a prompt");
      historySeen = print;
      readHistory();
      readHead();
    }, historyPollMs);
    historyTimer.unref?.();
  }
  // After a change to the code: whether the history would read differently.
  // It does when git's HEAD moved or a prompt was typed (historyPrint), or
  // when the pages are others; a file saved with neither leaves it as it is
  let routesSeen = null;
  const routesPrint = () => JSON.stringify((scan?.routes ?? []).map((r) => r.path));
  async function historyMoved() {
    const routes = routesPrint(), print = await historyPrint().catch(() => historySeen);
    const moved = routes !== routesSeen || (historySeen !== null && print !== historySeen);
    [routesSeen, historySeen] = [routes, print];
    return moved;
  }

  // ---- Sign-ins saved outside the garden ----
  // vibegarden signin in a terminal, a lab reset, a sign-in removed by hand:
  // picked up within a second, as one the garden's own Sign in saved is.
  // What the folder holds, by name and time, is all that is compared
  let sessionsTimer = null, sessionsSeen = null, sessionsLooking = false, signingOut = false;
  async function sessionsPrint() {
    const dir = sessionsDir(signinsOf);
    // A sign-in being written or checked (.tmp, .check) isn't one yet
    const names = (await listDir(dir).catch(() => [])).filter((n) => !/\.(?:tmp|check)$/.test(n)).sort();
    const times = await Promise.all(names.map((n) => stat(join(dir, n)).then((s) => s.mtimeMs, () => 0)));
    return names.map((n, i) => `${n}@${times[i]}`).join("|");
  }
  async function lookAtSessions() {
    if (sessionsLooking || signingOut || closed) return;
    sessionsLooking = true;
    try {
      const print = await sessionsPrint();
      if (print === sessionsSeen) return;
      const first = sessionsSeen === null;
      sessionsSeen = print;
      if (first || !graph) return;
      const saved = await savedRoles(signinsOf).catch(() => []);
      const named = !sameSet(new Set(saved.map((s) => s.name)), signedInAs) || !sameSet(borrowedOf(saved), borrowedAs) || (await borrowOff(signinsOf).catch(() => false)) !== borrowingOff || (await browserIs(signinsOf).catch(() => null)) !== browserSaid || !sameSet(new Set(await demoRoles(signinsOf).catch(() => [])), demosOn);
      // The same names, written again: it matters while a sign-in is wanted
      const wanted = graph.roles.some((r) => r.signin === "out" || r.ranOut) || everyView(graph).some((p) => p.broken?.why === "signin");
      // Another person's, under the same name (vibegarden signin --window)
      const another = async () => [...await readAccounts(saved)].some(([who, whose]) => whose !== (accounts.get(who) ?? null));
      if (!named && !wanted && !await another()) return;
      log("sign-ins changed on disk");
      await signedIn();
    } finally { sessionsLooking = false; }
  }
  function watchSessions() {
    if (sessionsTimer || closed || !out || !takeOwnPictures) return;
    sessionsPrint().then((print) => { sessionsSeen ??= print; }, () => {});
    sessionsTimer = setInterval(() => { lookAtSessions().catch(() => {}); }, sessionsPollMs);
    sessionsTimer.unref?.();
  }

  // ---- The garden's own pictures ----
  const stillTrying = (p) => retryable(p) && !!p.url && (p.role === "guest" || signedInAs.has(p.role)) && !stoppedLane(p.role) && !!pageIn(graph, p.role, p.path);
  // Whether the pass that is scheduled starts at once (not after a hold)
  let pictureSoon = false;
  function schedulePictures(delay) {
    if (closed || !out || !takeOwnPictures || noBrowser) return;
    clearTimeout(pictureTimer);
    pictureSoon = !delay;
    pictureTimer = setTimeout(runPictures, delay);
    pictureTimer.unref?.();
  }
  // The app asked for until it answers, and a pass put off for pages that
  // may load next time: each one step of the timeline, however often it is
  // tried, so a pause says what it is for
  let asking = null, holding = null;
  function holdPictures(tl, why, delay = pictureRetryMs) {
    holding?.done();
    holding = step(tl, "hold", "Waiting before the next pass", { detail: why });
    schedulePictures(delay);
  }
  // What the first pictures waited for is here (the app's address, a
  // browser): they are on their way from now
  function picturesDue() {
    if (closed) return;
    schedulePictures(0);
    if (graph && out && takeOwnPictures) { build(); publish(); }
  }
  async function appAddress() {
    const url = typeof appUrl === "function" ? await appUrl() : (appUrl ?? pictureUrl);
    return url && isLocalUrl(url) ? String(url) : null;
  }
  // One pass: every journey's lane, one at a time and each by itself, with
  // every tab. Visitor's first, and nothing about a sign-in or a demo login
  // is read before it; then the journeys with a saved sign-in, then those a
  // demo login may open, each reading what it needs as its turn comes. What
  // is to be tried again (a page that failed, a lane that did, a copy of
  // the app) comes after every lane has had its first go, so a hold never
  // keeps a journey not yet tried waiting
  async function runPictures() {
    pictureTimer = null;
    pictureSoon = false;
    if (closed || !graph || signingOut) return;
    if (picturing) { again = true; return; }
    const gen = generation, tl = timeline, gone = () => closed || gen !== generation;
    holding?.done();
    holding = null;
    // The steps of this pass still open when it ends, closed with why
    const open = [];
    // The sketches this pass tried: a journey that comes to need a sign-in
    // after its lane (one whose sign-in ran out) is sketched in one more
    // pass, and a page just tried never makes another
    const sketchTried = new Set();
    const moreSketches = () => sketching && !demoBroken && !!graph && capped(wantedSketches(graph, pictures, { by: standIn?.by }), true).some((t) => t.url && !sketchTried.has(sketchKey(t.role, t.path)) && !stoppedLane(t.role));
    // Whether every lane had its turn: false for a pass that ended early
    let whole = false;
    // Where the app was looked for this pass, once it is known
    let baseUrl = null;
    picturing = (async () => {
      // What a pass judges by is read after the tree (readFacts): the dates
      // a kept picture is current or stale by, the settings its browser runs
      // with, the pages it needn't wait at. A pass with none of them would
      // call every kept picture current. The dates' own time limit bounds it
      for (let facts = null; facts !== factsRun;) { facts = factsRun; await facts; }
      if (gone() || !graph) return;
      baseUrl = await appAddress();
      if (!baseUrl) { appIs(false); return; }
      // The app is asked once a lane has something to take, and once a pass
      let answered = false;
      const appAnswers = async () => {
        if (answered) return true;
        appAsked = true;
        if (asking?.tl !== tl) asking = { tl, tries: 0, step: step(tl, "app", "Waiting for the app to answer", { detail: baseUrl }) };
        asking.tries++;
        if (!(await answers(baseUrl))) {
          asking.step.update(`not answering at ${baseUrl}: asked ${asking.tries === 1 ? "once" : `${asking.tries} times`}, every ${seconds(pictureRetryMs)}`);
          log(`pictures: the app isn't answering at ${baseUrl}`, "warn");
          if (!gone()) { appIs(false); schedulePictures(pictureRetryMs); }
          return false;
        }
        asking.step.done(asking.tries === 1 ? baseUrl : `${baseUrl}, the ${asking.tries}th time it was asked`);
        asking = null;
        answered = true;
        if (!gone()) appIs(true);
        return true;
      };
      // An app that wasn't answering is asked before anything is planned:
      // what was kept from while it was down goes first (answeredAgain)
      if (appDown && !(await appAnswers())) return;
      if (gone() || !graph) return;
      // Where the pages being taken are served: the app, then its copy
      // bareCopy: that copy has no sample rows in its lists
      let servedAt = null, bareCopy = false;
      // The addresses guessed from the code this pass, by pictureKey
      const guessing = new Map();
      let writing = Promise.resolve(), writeWaiting = false;
      const drops = [];
      const lapsText = (list, done, total) => {
        if (!list.length) return `${done} of ${total}`;
        const sum = list.reduce((a, l) => a + l.ms, 0), slow = list.reduce((a, l) => (l.ms > a.ms ? l : a));
        return `${done} of ${total} · ${seconds(sum / list.length)} each · slowest ${slow.path} ${seconds(slow.ms)}`;
      };
      let launching = null;
      // Each page of the lane in hand, with what it spent its time on
      let rows = null;
      const pages = timings ? { ...NO_LOG, row: (...said) => (rows ?? NO_LOG).row(...said) } : NO_LOG;
      // The page in progress in each tab of the lane in hand; it stays named
      // until that tab's next one starts, so the tree doesn't blink between
      // them
      const inFlight = new Map();
      // The lanes that ran, with how each ended
      const ran = [];
      // The saved sign-ins, read again before each lane that may use one: one
      // saved or removed since the tree was drawn (vibegarden signin in a
      // terminal) is on the tree before its lane begins
      let savedNow = [];
      const readSaved = async () => {
        savedNow = await savedRoles(signinsOf);
        if (gone()) return;
        if (savedNow.length !== signedInAs.size || savedNow.some((r) => !signedInAs.has(r.name)) || !sameSet(borrowedOf(savedNow), borrowedAs) || !sameSet(devOf(savedNow), devAs)) { signedInAs = new Set(savedNow.map((r) => r.name)); borrowedAs = borrowedOf(savedNow); devAs = devOf(savedNow); build(); publish(); }
      };
      // A copy of this browser's sign-in kept from before, judged as a new
      // one is (src/host/take.mjs). One that never held a sign-in is let
      // go: the copy, and every picture taken with it, so its pages go back
      // to pending. One that gets in, or that can't be judged now, has its
      // pictures laid on the tree. Whether it was kept
      const judgeDoubted = async (who) => {
        const saved = savedNow.find((r) => r.name === who);
        const verdict = saved?.borrowed ? await Promise.resolve().then(() => judgeKept({ who, file: saved.storageState, aim: aimOf(who), app: baseUrl, settings, browser: () => browsers.get() })).catch(() => null) : null;
        if (gone() || !graph) return true;
        doubted.delete(who);
        if (verdict !== false) { build(); publish(); return true; }
        await writing;
        await dropBorrowed(signinsOf, who);
        const lost = [...pictures].filter(([, p]) => p.role === who && !isSketch(p));
        await forgetPictures(lost);
        signinLog.say(who, "browser", "no", "forgotten", "it never held a sign-in");
        log(`this browser's sign-in for ${who}: forgotten, it never held a sign-in`, "warn");
        if (sessionsTimer) sessionsSeen = await sessionsPrint().catch(() => sessionsSeen);
        await readJourneys();
        savedNow = await savedRoles(signinsOf).catch(() => savedNow);
        build();
        publish();
        return false;
      };
      // A dev sign-in the person set for who (src/dev-signin.mjs), tried
      // before its lane, after a saved sign-in and before anything else: a
      // saved one of its own is kept while its setting stays the same and
      // it gets in, and let go once the setting changes or goes, or it ran
      // out (tried again once). One that gets in is saved, and the lane
      // takes its pages with it; one that doesn't is logged and not tried
      // again until its setting changes. Whether the sign-ins changed
      const devFor = (who) => settings.devSignin?.[who] ?? null;
      const devStep = async (who) => {
        const how = devFor(who), print = how ? devPrint(who, how) : null, saved = savedNow.find((r) => r.name === who);
        const role = graph?.roles.find((r) => r.name === who && r.kind !== "context");
        if (!role) return false;
        const changed = async () => {
          if (sessionsTimer) sessionsSeen = await sessionsPrint().catch(() => sessionsSeen);
          await readJourneys();
          savedNow = await savedRoles(signinsOf).catch(() => savedNow);
          build();
          publish();
          return true;
        };
        if (saved?.dev) {
          const was = await devMade(signinsOf, who);
          const ranOut = role.signin === "out" && !devRetried.has(`${who} ${print}`);
          if (how && was === print && !ranOut) return false;
          if (ranOut) devRetried.add(`${who} ${print}`);
          await dropDev(signinsOf, who);
          log(`dev sign-in for ${who}: let go, ${!how ? "its setting is gone" : ranOut ? "it no longer gets in" : "its setting changed"}`);
          if (!how) { signinLog.say(who, "dev", "no", "forgotten", "its setting is gone"); return changed(); }
          await changed();
        } else if (saved || !how) return false;
        if (await devRefused(signinsOf, who) === print) return false;
        const aim = aimOf(who), tried = [];
        const said = how.open ? `opening ${new URL(how.open, "http://localhost").pathname}` : `setting the cookie ${how.cookie}`;
        const attempt = signinLog.begin(who, "dev", said, tried);
        if (!aim) { attempt.done("off", "no page to judge it by", "no page has stopped a visitor at a sign-in yet"); return false; }
        const got = await Promise.resolve().then(() => tryDev({ who, how, app: baseUrl, aim, settings, roles: scan?.roles ?? [], browser: () => browsers.get() }))
          .catch((error) => ({ opened: null, why: firstLine(error), tried: [] }));
        tried.push(...(got.tried ?? []));
        if (gone() || !graph) return false;
        if (got.opened === null) { attempt.done("off", got.why === OPENS_LATE ? "took too long" : "not tried", got.why ?? null); return false; }
        const other = got.opened && got.is ? graph.roles.find((r) => r.name === got.is) : null;
        if (!got.opened || other) {
          attempt.done("no", other ? `is a ${roleUser(other)}'s` : "didn't get in", other ? "the app says so: set the one for this user" : got.why ?? null);
          log(`dev sign-in for ${who}: ${other ? `the app says it is ${got.is}'s` : `didn't get in (${got.why})`}`, "warn");
          await refuseDev(signinsOf, who, print);
          if (sessionsTimer) sessionsSeen = await sessionsPrint().catch(() => sessionsSeen);
          return false;
        }
        await saveDev(signinsOf, who, await withAccount(got.state, baseUrl), print);
        attempt.done("in", "got in", [tried.length ? `opened ${tried.at(-1).path}` : null, got.is === who ? "the app says it is theirs" : null].filter(Boolean).join("; ") || null);
        log(`dev sign-in for ${who}: got in`);
        return changed();
      };
      // Whose turn is next: Visitor, then each journey with a saved sign-in
      // or a dev sign-in set, then those a demo login may open, then the rest (which only say
      // where they are), in the tree's order. Never one that had its turn
      // this pass, one that stopped, or one that failed a moment ago
      const went = new Set();
      // What Visitor's lane counted when it is taken up once more
      let guestCarry = null;
      const nextRole = () => {
        const free = (graph?.roles ?? []).filter((r) => r.kind !== "context" && !went.has(r.name) && !stoppedLane(r.name) && !(heldUntil.get(r.name) > Date.now()));
        const demoed = (r) => sketching && (needsSignin(r) || r.signin === "demo");
        return (free.find((r) => r.name === "guest") ?? free.find((r) => signedInAs.has(r.name) || devFor(r.name)) ?? free.find(demoed) ?? free[0])?.name ?? null;
      };
      // What a journey's lane takes: its pages with no current picture,
      // where it is a visitor's or has a saved sign-in, then its sketches
      // where it needs a sign-in (src/demo/), for which the demo login is
      // read here, at its own turn, and never before Visitor's lane
      const planLane = async (who) => {
        const sketchy = () => { const r = graph?.roles.find((x) => x.name === who); return !!r && who !== "guest" && sketching && (needsSignin(r) || r.signin === "demo"); };
        const saved = who === "guest" ? null : savedNow.find((r) => r.name === who) ?? null;
        // When its sign-in was saved: a page stopped at sign-in before it
        // (a sign-in saved while the garden was down) is wanted again
        const sessionAt = saved ? { [who]: await stat(saved.storageState).then((s) => s.mtimeMs, () => 0) } : {};
        let demo = null;
        if (sketchy()) {
          await planned();
          if (gone() || !graph) return null;
          if (capped(wantedSketches(graph, pictures, { by: standIn?.by }), true).some((t) => t.role === who)) demo = await demoOf();
        }
        if (gone() || !graph || !graph.roles.some((r) => r.name === who && r.kind !== "context")) return null;
        const wantedNow = () => (who === "guest" || saved ? capped(wantedPictures(graph, pictures, { roles: [who], again: stale, sessionAt, shared: changes?.shared, addresses, guesses: codeGuesses, tried: guessesTried, taken })) : []);
        const wanted = wantedNow();
        const demoWanted = sketchy() ? capped(wantedSketches(graph, pictures, { by: standIn?.by }), true).filter((t) => t.role === who) : [];
        // Tried, with or without a demo login to try them with
        for (const t of demoWanted) sketchTried.add(sketchKey(t.role, t.path));
        const asked = (t) => Number(!first.has(pictureKey(t.role, t.path)));
        const targets = [...wanted.sort((a, b) => asked(a) - asked(b)).map((t) => ({ ...t, wait: !stillPages.has(t.path) })), ...(demo ? demoWanted : [])];
        return { targets, wanted, wantedNow, sessions: saved ? { [who]: saved.storageState } : {}, demo };
      };
      // One lane: one call for its pages, in the garden's one browser, ended
      // by its signal. How it ended: "done"; "stopped" (too long, or the
      // same failure LANE_FAILS times running); "failed" (tried again after
      // a hold); "outdated" (its sign-in changed: it runs again); "cancelled"
      // (the copy it was served from was stopped); "down" (what served it
      // stopped answering: nothing it didn't get is held against it); "gone".
      // carry: what an earlier go of the same lane counted ({ done, of }),
      // for one taken up again straight after (Visitor's pages that failed)
      const runLane = async (who, { targets, sessions = {}, demo = null }, { at = baseUrl, ways = demoWays, cancel = null, carry = null } = {}) => {
        const total = targets.filter((t) => t.url).length;
        const user = who === "guest" ? null : graph.roles.find((r) => r.name === who)?.user ?? who;
        const ms = laneMs ?? Math.max(LANE_MS, LANE_PAGE_MS * targets.length);
        const stop = new AbortController(), whose = accounts.get(who) ?? null, epoch = epochOf(who), outdated = () => epoch !== epochOf(who);
        const me = { role: who, stop, late: false, down: false, copy: at !== baseUrl, over: false, arm: null, ended: null };
        let timer = null;
        me.arm = () => { clearTimeout(timer); timer = setTimeout(() => { me.late = true; stop.abort(); }, ms); timer.unref?.(); };
        me.arm();
        const cancelled = () => stop.abort();
        cancel?.addEventListener("abort", cancelled, { once: true });
        if (cancel?.aborted) stop.abort();
        lane = me;
        const live = () => !gone() && !me.over;
        // Each picture's time, from the one before it (or the lane's start)
        let desktop = null, lap = null;
        const laps = [];
        if (!launching) { launching = step(tl, "browser", "Starting the browser"); open.push(launching); }
        inFlight.clear();
        const takingNow = (done, of) => ({ role: who, page: [...inFlight.values()].at(-1) ?? null, pages: [...inFlight.values()], done, total: of });
        taking = takingNow(0, total);
        // The pages that answered, whatever they showed: all the journey
        // counts as done. One that didn't load is still to come
        const answeredPages = new Set();
        const counted = (of) => ({ done: (carry?.done ?? 0) + answeredPages.size, of: carry?.of ?? Math.max(of, total) });
        fill(who, { state: "taking", ...counted(total) });
        // A page that got no answer at all is held until what served it has
        // been asked (one ask at a time, each page's own). Not answering: the
        // lane is cut there, and none of them is kept. Answering: a picture
        // is kept as any that failed for what may pass; a sketch is not, and
        // its lane ends as one that failed, to be tried again after a hold
        const unanswered = [], unreached = [];
        let probing = null;
        const serves = () => (probing ??= answers(at).then((ok) => { probing = null; return ok; }));
        const cutShort = () => {
          if (me.down) return;
          me.down = true;
          log(`pictures: ${me.copy ? "the copy of the app" : "the app"} stopped answering at ${at} during ${who}'s pages`, "warn");
          if (!me.copy) { answered = false; appIs(false); }
          stop.abort();
        };
        publish();
        log(`pictures: ${who}, ${targets.length} pages at ${at}: ${targets.map((t) => `${t.sketch ? "sketch " : ""}${t.url ?? `${t.path} (no address yet)`}`).join(", ")}`);
        const options = {
          baseUrl: at, base: scan?.base ?? "", targets, out, root: scan?.app ? [repo, join(repo, scan.app)] : repo, settings, sessions, borrowed: [...borrowedAs], routes: scan?.routes ?? [], redirects: scan?.redirects ?? [], locales: codeLocales,
          demo, apart: demosApart, ways, journeys: graph.roles.map((r) => r.name), log: pages,
          // A copy of the app has a short order of its own: nothing to remember
          ...(at === baseUrl ? { lastWay } : {}),
          browser: () => browsers.get(), signal: stop.signal,
          stopped: () => !live() || stop.signal.aborted || outdated(),
          onTaking: ({ role, path, tab = role }) => {
            if (!live()) return;
            const page = path == null ? null : pageIn(graph, role, path)?.id ?? null;
            // Moved to the end, so page names the latest to start
            inFlight.delete(tab);
            if (page) inFlight.set(tab, page);
            taking = takingNow(taking?.done ?? 0, taking?.total ?? total);
            publish();
          },
          onProgress: (done, of) => {
            if (!live()) return;
            // Named until the last lane has ended: only the pages go
            if (done >= of) inFlight.clear();
            taking = takingNow(done, of);
            fill(who, counted(of));
            if (!desktop) {
              launching.done();
              desktop = step(tl, "desktop", user ? `Pictures at desktop size: ${user}` : "Pictures at desktop size", { detail: `0 of ${of}` });
              rows = timings ? desktop.log(MAX_PAGE_ROWS) : null;
              open.push(desktop);
              lap = performance.now();
            } else desktop.update(lapsText(laps, done, of));
            pictureStage = done < of ? PICTURES_STAGE(done, of, user) : null;
            publish();
          },
          onPicture: (entry) => {
            if (!live() || me.down) return;
            if (!noAnswer(entry)) { keep(entry); return; }
            unanswered.push(serves().then((ok) => {
              if (!live() || me.down) return;
              if (!ok) cutShort();
              else if (isSketch(entry)) unreached.push(entry);
              else keep(entry);
            }, () => {}));
          },
        };
        function keep(entry) {
          if (servedAt) entry = { ...entry, copy: true, ...(bareCopy ? { bare: true } : {}), ...(entry.url ? { url: entry.url.replace(servedAt, new URL(baseUrl).origin) } : {}) };
          // Taken with a sign-in that has since been replaced: its files go
          if (outdated()) { if (out) writing = writing.then(() => dropShots(out, entry, null)).catch(() => {}); return; }
          if (lap !== null) { const now = performance.now(); laps.push({ path: entry.path, ms: now - lap }); lap = now; }
          log(`picture ${entry.role} ${entry.path}: ${entry.status}${entry.reason ? ` (${entry.reason})` : entry.landed ? ` to ${entry.landed}` : ""}`, entry.status === "failed" ? "warn" : "info");
          if (isSketch(entry) && standIn?.by) entry = { ...entry, by: standIn.by };
          const key = keyOf(entry), before = pictures.get(key), was = replaced.get(key);
          // A page came in: a slow lane that still gets somewhere has its
          // whole time again, and only one that stands still is stopped
          if (!me.late) me.arm();
          // A signed-in user's page still loading when its time was up, with
          // nothing said of its session: a slow app or a busy machine looks
          // just so, and says nothing against a sign-in that was seen to get
          // in. Tried again as a page that didn't load is, and only the last
          // try stands as a wait (signinOf)
          if (entry.waiting && !isSketch(entry) && entry.role !== "guest" && !entry.renewal && !entry.expired) {
            const again = { role: entry.role, path: entry.path, status: "failed", reason: "Was still loading", retry: true, url: entry.url, at: entry.at };
            if (retryable({ ...again, tries: (before?.status === "failed" && before.retry ? before.tries ?? 1 : 0) + 1 })) { drops.push([entry, null]); entry = again; }
          }
          // A page a demo login opened before and that didn't load this
          // time: what the browser saw there stays, with no reason to
          // take it back, and the page is tried again another time
          if (isSketch(entry) && entry.retry && !entry.screenshot && before?.screenshot) { log(`sketch ${entry.role} ${entry.path}: kept as it was`); return; }
          replaced.delete(key);
          // An address guessed from the code that didn't open the page:
          // no trace, and the next guess in a later pass
          const guessed = guessing.get(key);
          if (guessed && entry.status !== "captured") {
            // One the app had no time for says nothing of the address: once more
            if (entry.status === "failed" && entry.retry && !guessesLate.has(`${key} ${guessed}`)) { guessesLate.add(`${key} ${guessed}`); log(`guess ${guessed} for ${entry.role} ${entry.path} didn't load: once more`); return; }
            if (!guessesTried.has(key)) guessesTried.set(key, new Set());
            guessesTried.get(key).add(guessed);
            log(`guess ${guessed} for ${entry.role} ${entry.path} didn't open it`);
            return;
          }
          // A page this journey opened once and is stopped at sign-in now:
          // its sign-in ran out (signinOf)
          if (entry.status === "captured" && !entry.waiting) openedOnce.add(key);
          const opened = stoppedAtSignin(entry) && openedOnce.has(key) ? { opened: true } : {};
          // A failure that may pass: counted, so it is tried a few times only
          const tries = entry.status === "failed" && entry.retry ? { tries: (before?.status === "failed" && before.retry ? before.tries ?? 1 : 0) + 1 } : {};
          if (entry.status !== "failed" && !(isSketch(entry) && entry.retry && !entry.screenshot)) answeredPages.add(key);
          else answeredPages.delete(key);
          fill(who, { done: counted(0).done });
          pictures.set(key, { ...entry, ...opened, ...tries, ...(whose && !isSketch(entry) ? { whose } : {}), profiles: entry.profiles && { ...entry.profiles }, outcomes: entry.outcomes && { ...entry.outcomes } });
          // The same sign-in form at more than one address is the app's
          // door, not its pages: each counts as stopped at sign-in
          for (const door of doors(pictures, entry)) { drops.push([pictures.get(door), null]); const { role, path, at } = pictures.get(door); pictures.set(door, { role, path, status: "gate", at }); }
          // The page pictured for real: its sketch goes, with its file
          const sketched = entry.status === "captured" ? pictures.get(sketchKey(entry.role, entry.path)) : null;
          if (sketched) { pictures.delete(sketchKey(entry.role, entry.path)); drops.push([sketched, null]); }
          build();
          publish();
          // Saved as one write for every picture that came in meanwhile,
          // then the files the replaced pictures no longer need go
          if (before && before.screenshot !== entry.screenshot) drops.push([before, entry]);
          if (was && was.screenshot !== entry.screenshot) drops.push([was, entry]);
          if (!writeWaiting) {
            writeWaiting = true;
            writing = writing.then(async () => {
              writeWaiting = false;
              if (gone()) return;
              await writePictures(out, new Map(pictures));
              for (const [was, now] of drops.splice(0)) await dropShots(out, was, now);
            }).catch((error) => log(`pictures: couldn't save: ${error.message}`, "error"));
          }
        }
        let error = null;
        const take = Promise.resolve().then(() => takePictures(options)).then(() => {}, (e) => { error = e ?? new Error("the pictures failed"); });
        // A lane whose signal went is given a moment for its browser work to
        // end (its contexts close), and is left behind if that never does
        me.ended = (async () => {
          await Promise.race([take, new Promise((done) => stop.signal.addEventListener("abort", done, { once: true }))]);
          if (stop.signal.aborted) await Promise.race([take, new Promise((done) => { const t = setTimeout(done, Math.min(LANE_STOP_MS, ms)); t.unref?.(); })]);
        })();
        await me.ended;
        // The pages held for an answer from the app have theirs, each within
        // the few seconds one ask takes
        while (unanswered.length) await unanswered.shift();
        clearTimeout(timer);
        cancel?.removeEventListener("abort", cancelled);
        me.over = true;
        if (lane === me) lane = null;
        rows = null;
        inFlight.clear();
        const end = (state, said = undefined, level = undefined) => { desktop?.done(said ?? lapsText(laps, laps.length, laps.length), level); return state; };
        if (gone()) return end("gone");
        // The app stopped answering: nothing of a sign-in or a demo login is
        // read off pages that got no answer. Its turn comes again once the
        // app answers (answeredAgain); meanwhile no journey says where it is
        if (me.down) {
          if (!me.copy) cut.add(who);
          fill(who, { state: "queued" });
          publish();
          return end("down", "stopped: the app stopped answering", "warn");
        }
        // Sketches the app gave no answer for, though it answers: the lane's
        // own failure, tried again after a hold and stopped after a few
        if (!error && !me.late && unreached.length) error = new Error(unreached[0].reason);
        if (me.late) {
          log(`pictures: ${who}'s took longer than ${seconds(ms)}: stopped`, "warn");
          fill(who, { state: "stopped", why: LANE_LATE });
          publish();
          return end("stopped", `stopped: longer than ${seconds(ms)}`, "warn");
        }
        if (outdated()) { fill(who, { state: "queued" }); publish(); return end("outdated", "stopped: its sign-in changed"); }
        if (cancel?.aborted) { fill(who, { state: restOf(who) }); publish(); return end("cancelled"); }
        if (error) {
          // No browser on this machine is every lane's trouble: the pass's
          if (NO_BROWSER.test(String(error.message))) { end("failed"); throw error; }
          const why = String(error.message ?? error).split("\n")[0], n = (laneFails.get(who)?.why === why ? laneFails.get(who).n : 0) + 1;
          log(`pictures: ${who}'s stopped: ${why}${n > 1 ? ` (${n} times running)` : ""}`, "error");
          laneFails.set(who, { why, n });
          if (n >= LANE_FAILS) { fill(who, { state: "stopped", why }); publish(); return end("stopped", `stopped: ${why}`, "warn"); }
          heldUntil.set(who, Date.now() + pictureRetryMs);
          fill(who, { state: "queued" });
          publish();
          return end("failed", `failed: ${why}`, "warn");
        }
        laneFails.delete(who);
        fill(who, { state: restOf(who) });
        publish();
        return end("done");
      };

      for (;;) {
        if (gone() || !graph) return;
        // Nothing of a sign-in is read before Visitor's lane
        let who = nextRole();
        if (who && who !== "guest") { await readSaved(); if (gone() || !graph) return; who = nextRole(); }
        if (!who) break;
        // A dev sign-in the person set: tried, or its saved one kept or let go
        if (who !== "guest" && !signingOut && (devFor(who) || devAs.has(who))) {
          if (!(await appAnswers())) return;
          if (gone() || !graph) return;
          await devStep(who);
          if (gone() || !graph) return;
        }
        // A copy of this browser's sign-in kept from before: judged again,
        // after Visitor's lane has taken what it is judged by
        if (doubted.has(who)) {
          if (!(await appAnswers())) return;
          if (gone() || !graph) return;
          const kept = await judgeDoubted(who);
          if (gone() || !graph) return;
          if (!kept) { went.add(who); again = true; continue; }
        }
        went.add(who);
        // Its hold ends with its turn: a lane that fails again is held again
        heldUntil.delete(who);
        const epoch = epochOf(who);
        // What a lane reads before its first page (its demo login) is on
        // its own time too: one that never comes stops that journey alone
        const late = Symbol("late"), planning = planLane(who);
        planning.catch(() => {});
        const plan = await Promise.race([planning, new Promise((done) => { const t = setTimeout(() => done(late), laneMs ?? LANE_MS); t.unref?.(); planning.then(() => clearTimeout(t), () => clearTimeout(t)); })]);
        if (gone() || !graph) return;
        if (plan === late) {
          log(`pictures: ${who}'s took longer than ${seconds(laneMs ?? LANE_MS)} before its first page: stopped`, "warn");
          fill(who, { state: "stopped", why: LANE_LATE });
          if (who === "guest") visitorLeafed();
          publish();
          continue;
        }
        // Every sign-in is being forgotten: no signed-in user's page is
        // opened meanwhile. The pass that follows takes them
        if (signingOut && who !== "guest") continue;
        if (epoch !== epochOf(who)) { went.delete(who); continue; }
        if (!plan?.targets.some((t) => t.url)) {
          // Nothing to take: it says where it is, and why where it needs a sign-in
          if (plan) { if (who === "guest") visitorLeafed(); fill(who, { state: restOf(who) }); publish(); }
          continue;
        }
        if (!(await appAnswers())) return;
        if (gone() || !graph) return;
        if (signingOut && who !== "guest") continue;
        // Forgotten, start to end, while the app was asked: what was planned
        // was planned with a sign-in that is gone, so it is planned again
        if (epoch !== epochOf(who)) { went.delete(who); continue; }
        for (const t of plan.wanted) if (t.url) taken.add(pictureKey(t.role, t.path));
        for (const t of plan.targets) if (t.guess) guessing.set(pictureKey(t.role, t.path), t.url);
        // Asked for, and wanted again after a change: this lane's now. One
        // kept observed while it is taken again (retakePages) is asked for
        // again where the lane is cut before its new picture comes
        const askedAgain = [], laneAt = new Date().toISOString();
        for (const set of [first, stale]) for (const key of [...set]) if (key.startsWith(`${who} `)) { set.delete(key); askedAgain.push(key); }
        const end = await runLane(who, plan, { carry: who === "guest" ? guestCarry : null });
        if (end === "down" || end === "outdated") for (const key of askedAgain) if (pictures.get(key)?.status === "captured" && pictures.get(key).at < laneAt) stale.add(key);
        ran.push({ ...plan, role: who, end });
        if (end === "gone") return;
        // Cut short by the app stopping: what it didn't get is wanted as it
        // was, and the pass ends here. The app is asked again after a hold,
        // or as soon as a host says it is back (appBack)
        if (end === "down") {
          for (const t of plan.wanted) { const key = pictureKey(t.role, t.path); if (!pictures.has(key)) taken.delete(key); else if (pictures.get(key).status === "failed") stale.add(key); }
          schedulePictures(pictureRetryMs);
          // What was pictured before it stopped is saved before the pass ends
          await writing;
          return;
        }
        // Visitor's pages that didn't load are taken once more straight
        // after its lane, before any other journey's first go: the first
        // tree isn't left with holes for as long as every other lane takes
        if (who === "guest" && end === "done" && !guestCarry && [...pictures.values()].some((p) => p.role === "guest" && stillTrying(p))) {
          log("pictures: Visitor's pages that didn't load, once more");
          guestCarry = { ...fillings.get("guest") };
          went.delete("guest");
          continue;
        }
        // A sign-in saved during its lane: what is left is taken with the
        // new one, in this pass
        if (end === "outdated") { for (const t of plan.wanted) if (!pictures.has(pictureKey(t.role, t.path))) taken.delete(pictureKey(t.role, t.path)); went.delete(who); }
        else if (who === "guest") { visitorLeafed(); publish(); }
      }
      if (gone() || !graph) return;
      whole = !signingOut;

      // Pages only a copy of the app opens, for the journeys asked for,
      // after every lane: a changed one waits a minute from the last copy,
      // so an agent at work doesn't start one after another
      let copies = sketching && !signingOut ? capped(wantedCopies(graph, pictures, demosOn, { more: demosMore, rows: copyRows }), true).filter((t) => !stoppedLane(t.role)) : [];
      const resting = copyEnded + COPY_REST_MS - Date.now();
      if (copies.some((t) => t.url) && resting > 0 && !graph.roles.some((r) => r.demo?.state === "making" || r.demo?.opening)) { copies = []; schedulePictures(resting); }
      if (!ran.length && !copies.some((t) => t.url)) { leafed = true; asking?.step.done("nothing left to picture"); asking = null; step(tl, "pictures-none", "Pictures: every page has a current one", { mark: true }); return; }
      if (copies.some((t) => t.url)) {
        if (!(await appAnswers())) return;
        if (gone() || !graph) return;
      }
      if (copies.some((t) => t.url) && !signingOut) {
        const starting = step(tl, "copy", "Starting a copy of the app for the demo login");
        open.push(starting);
        const stop = copying = new AbortController();
        let copy = null, done = null;
        copyRun = new Promise((resolve) => { done = resolve; });
        try {
          const read = await demoOf();
          if (!read) throw new Error("the code couldn’t be read");
          // With sample rows where it has a database of its own, then once
          // more with its lists empty, for the pages that broke on one alone
          for (const samples of copyRows ? [true, false] : [false]) {
            const left = copies.filter((t) => t.url && (samples || !copyRows || (!t.path.includes(":") && brokeOnRows(pictures.get(sketchKey(t.role, t.path))))));
            if (gone() || stop.signal.aborted || !left.length) break;
            const row = copy ? step(tl, "copy", "Starting a copy of the app with its lists empty") : starting;
            if (row !== starting) open.push(row);
            await copy?.close();
            copy = await startCopy({ repo, app: scan?.app ?? null, out, ctx: scan.ctx, sources: scan.sources, demo: read, journeys: graph.roles.map((r) => r.name), samples, signal: stop.signal });
            // On a database of its own (src/demo/database.mjs), or why not
            // and the sessions it made for its made-up people
            const where = copy.database ? `on ${copy.database}` : copy.noDatabase ? `with no database of its own: ${copy.noDatabase}` : null;
            row.done([where, copy.sessions ? `sessions made up: ${copy.sessions}` : null].filter(Boolean).join("; ") || undefined);
            copyFailed = 0;
            servedAt = copy.url;
            bareCopy = !copy.sampled;
            // A lane for each journey here too, one at a time
            for (const who of [...new Set(left.map((t) => t.role))]) {
              if (gone() || stop.signal.aborted) break;
              const targets = (samples || !copyRows ? copies : left).filter((t) => t.role === who);
              if (!targets.some((t) => t.url)) continue;
              await warmCopy(copy, read, who, targets, stop.signal);
              const end = await runLane(who, { targets, sessions: {}, demo: inCopy(read, copy) }, { at: copy.url, ways: new Map(), cancel: stop.signal });
              if (end === "gone") break;
              if (end === "down") throw new Error("the copy of the app stopped answering");
            }
          }
        } catch (error) {
          if (NO_BROWSER.test(String(error.message))) throw error;
          starting.done(`stopped: ${error.message.split("\n")[0]}`);
          // A busy machine may only have been slow: tried twice, then not
          // offered again until the code changes, unless the person stopped it
          if (!stop.signal.aborted && !gone()) { log(`demo login: ${error.message.split("\n")[0]}`, "warn"); if (++copyFailed > 1) copyable = false; else again = true; }
        } finally {
          servedAt = null;
          copying = null;
          copyEnded = Date.now();
          await copy?.close();
          copyRun = null;
          done();
        }
        // One the copy didn't let in either is no longer asked for
        if (!gone()) {
          build();
          for (const r of graph.roles) if (demosOn.has(r.name) && r.demo?.state === "stuck") await setDemo(signinsOf, r.name, false);
          await readDemos();
          build();
          publish();
          // Versions of those pages before and after a change may open so too
          for (const heard of signinHeard) heard();
        }
      }
      // What follows judges the lanes that ran to their end
      const ended = ran.filter((l) => l.end === "done");
      // A link one journey followed gives its address to the same pattern
      // page in a journey that had none: one more pass takes it there
      const gotAddress = ended.some((l) => l.targets.some((t) => !t.url && !pictures.has(pictureKey(t.role, t.path)) && [...pictures.values()].some((p) => p.path === t.path && p.status === "captured" && p.url)));
      if (gotAddress && !gone()) { log("pictures: a pattern page has an address from another journey"); again = true; }
      // A guess that didn't open its page: the next one, while any are left
      else if (!gone() && ended.some((l) => l.targets.some((t) => t.guess && !pictures.has(pictureKey(t.role, t.path))))) again = true;
      // More pages than a lane takes: the next ones, until every page with
      // an address was taken once
      else if (!gone() && ended.some((l) => l.wantedNow().some((t) => t.url && !t.guess && !taken.has(pictureKey(t.role, t.path))))) { log("pictures: more pages than one pass takes, the next ones"); again = true; }
      const saving = writeWaiting ? step(tl, "saving", "Saving the last pictures") : null;
      await writing;
      saving?.done();
      if (!gone()) { leafed = true; step(tl, "pictures-done", "Pictures done", { mark: true }); }
    })().catch((error) => {
      // No browser on this machine: no pictures this session, and no install
      log(`pictures stopped: ${error.message.split("\n")[0]}`, "error");
      for (const s of open) s.done(`stopped: ${error.message.split("\n")[0]}`, "warn");
      // Nothing more is on its way: no journey is left waiting its turn
      whole = true;
      if (NO_BROWSER.test(error.message)) { noBrowser = true; doubted.clear(); if (gen === generation && graph) { build(); publish(); } }
    }).finally(() => {
      for (const s of open) s.done(gen !== generation ? "stopped by a reset" : undefined);
      picturing = null;
      lane = null;
      if (gen === generation) passed = true;
      // A journey whose turn never came this pass has nothing on its way:
      // it says where it is. Not before a pass that follows at once
      if (gen === generation && !closed && whole && !again && graph) {
        for (const r of graph.roles) if (r.kind !== "context" && !heldUntil.has(r.name) && (fillings.get(r.name)?.state ?? "queued") === "queued") fill(r.name, { state: restOf(r.name) });
        publish();
      }
      if (pictureStage || taking) { pictureStage = null; taking = null; publish(); }
      // A lane that failed is tried again, whether its hold is still running
      // or ran out while the lanes after it were taken: it is held until its
      // next turn begins, not until a time. Only what is left of the hold is
      // waited for
      const heldFor = gen === generation ? [...heldUntil].filter(([who]) => !stoppedLane(who) && graph?.roles.some((r) => r.name === who)) : [];
      const held = heldFor.map(([who]) => who), heldLeft = Math.max(0, Math.min(...heldFor.map(([, until]) => until)) - Date.now());
      if (again) { again = false; schedulePictures(0); }
      // Pages that failed for what may pass: another pass in a moment, for
      // a page still in the tree, of a journey the garden pictures, with an
      // address to open (else nothing would try it, and the passes would
      // never end)
      else if (gen === generation && !noBrowser && [...pictures.values()].some(stillTrying)) {
        const trying = [...pictures.values()].filter(stillTrying);
        holdPictures(timeline, `${seconds(pictureRetryMs)}, then ${trying.length === 1 ? "one page that" : `${trying.length} pages that`} didn't load: ${trying.slice(0, 3).map((p) => `${p.path} (${p.reason})`).join(", ")}${trying.length > 3 ? " and more" : ""}`);
      }
      // And a lane that failed: tried again after the same hold
      else if (held.length && !noBrowser) holdPictures(timeline, `${seconds(heldLeft)}, then ${held.join(", ")} again: ${laneFails.get(held[0])?.why ?? "it failed"}`, heldLeft);
      // The app isn't answering: whatever is still wanted, it is asked
      // again after the hold set where that was found (or set here, for a
      // pass a host's appGone found with no lane in hand), or as soon as a
      // host says it is back. Never at once: a pass that only asks would
      // follow itself for as long as the app is away
      else if (gen === generation && appDown) { if (baseUrl && !pictureTimer) schedulePictures(pictureRetryMs); }
      else if (gen === generation && moreSketches()) schedulePictures(0);
    });
    return picturing;
  }

  // File events, merged while an update runs. A settings file reads the
  // settings again; anything else in the app reads it all again (a few tens
  // of milliseconds on a typical app)
  let queued = null, running = null;
  function changed(changedPaths) {
    // Before start() there is no garden to keep current; after one that
    // failed, the change may be its fix
    if (!started) return Promise.resolve(graph);
    if (failed) return begin().then(() => graph);
    const heard = [];
    for (const p of changedPaths) {
      const rel = (isAbsolute(p) ? relative(repo, p) : p).split(sep).join("/");
      // Dependencies, version control and build output never change it (unheard)
      if (!rel || rel.startsWith("../") || unheard(rel, scan?.app ?? app)) continue;
      queued ??= { files: [] };
      queued.files.push(rel);
      heard.push(rel);
    }
    if (heard.length) log(`files: ${heard.slice(0, 5).join(", ")}${heard.length > 5 ? ` and ${heard.length - 5} more` : ""}`);
    if (heard.length) workingSoon();
    if (queued && !running) running = drain();
    return running ?? Promise.resolve(graph);
  }
  async function drain() {
    try {
      await started;
      while (queued && !closed) {
        const work = queued;
        queued = null;
        const ignored = await gitIgnored(repo, work.files.filter((f) => !READ_IF_IGNORED.test(f)));
        const files = work.files.filter((f) => !ignored.has(f));
        if (ignored.size) log(`files git ignores, not read again: ${listed([...ignored])}`);
        if (!files.length) continue;
        work.settings = files.some((f) => SETTINGS_FILE.test(f));
        work.code = files.some((f) => !SETTINGS_FILE.test(f) && !isNote(f));
        // An agent's note is read with the history (workingSoon), and changes no page
        if (!work.settings && !work.code) continue;
        const tl = timeline, gen = generation, allowed = [];
        // A dev sign-in set or changed is tried in a pass of its own
        const devWas = JSON.stringify(settings.devSignin ?? null);
        const what = [work.code && "code", work.settings && "browser settings"].filter(Boolean).join(", ");
        const update = step(tl, "update", `Changed: ${what}`, { detail: files.slice(0, 3).join(", ") });
        const parts = timings ? update.log() : null;
        log(`changed: ${what}`);
        if (work.code) {
          // The tree first, as when the garden began: then what else the
          // code says, each published when the graph says something else
          const read = await readTree(parts);
          // A reset meanwhile grows its own garden
          if (!read || gen !== generation) { update.done("dropped: a reset began"); break; }
          taken.clear();
          // The change may be what a stopped lane was waiting for
          for (const [who, f] of fillings) if (f.state === "stopped") freeLane(who);
          await timed(parts, "draw", "Building the graph", async () => build());
          publish();
          await readFacts(parts);
          if (gen !== generation) { update.done("dropped: a reset began"); break; }
          // The change may have fixed a page that failed
          retryFailed();
        } else {
          await readSettings(parts);
          if (gen !== generation) { update.done("dropped: a reset began"); break; }
          await timed(parts, "draw", "Building the graph", async () => build());
          publish();
        }
        // A request the guard dropped from a page may be let through now
        const read = work.settings && readMatcher(settings.reads);
        for (const [key, p] of read ? pictures : []) if (p.dropped?.some((d) => { const [method, path] = d.split(" "); return path.startsWith("/") && read(method, path); })) allowed.push(key);
        update.done(`${listed(files)}: garden read again`);
        if (allowed.length) retakePages(allowed);
        if (!work.code && JSON.stringify(settings.devSignin ?? null) !== devWas) schedulePictures(0);
        if (work.code) {
          schedulePictures(pictureDelayMs);
          if (await historyMoved() && gen === generation) { readHistory(); readHead(); }
        }
      }
      return graph;
    } finally {
      running = null;
    }
  }

  // The change may have fixed a page that failed: each gets another try,
  // up to STALE_TRIES while it fails the same way with the same code
  function retryFailed() {
    for (const key of staleTries.keys()) if (pictures.get(key)?.status !== "failed") staleTries.delete(key);
    for (const [key, p] of pictures) {
      // One that waits for its retake already: this change is seen by the same one
      if (p.status !== "failed" || stale.has(key)) continue;
      const page = pageIn(graph, p.role, p.path);
      const why = JSON.stringify([p.reason, page?.lastChange?.at, page?.behind?.at]);
      const tries = staleTries.get(key);
      const n = tries?.why === why ? tries.n + 1 : 1;
      if (n > STALE_TRIES) continue;
      staleTries.set(key, { why, n });
      stale.add(key);
    }
  }

  // Ends the work under way: the picture pass stops between pages, a file
  // update finishes. Timed on tl when there was something to wait for
  // (the history being read included: the output folder may be cleared next)
  async function settle(tl) {
    clearTimeout(pictureTimer);
    pictureTimer = null;
    queued = null;
    again = false;
    const building = historyRun;
    if (!picturing && !running && !building) return;
    const waiting = step(tl, "stop", "Stopping the work under way", { detail: [picturing && "a picture pass", running && "a file update", building && "the history"].filter(Boolean).join(", ") });
    await Promise.allSettled([picturing, running, building]);
    waiting.done();
  }

  // Working on Vibegarden: the garden grows again from nothing, as when the
  // dev server started, on a new timeline. clean(step) runs in between, with
  // nothing else running, to remove what the garden saved (dev-tools.mjs)
  async function reset({ kind = "all", clean = null } = {}) {
    if (closed) return graph;
    generation++;
    copying?.abort();
    lane?.stop.abort();
    leafed = firstLeafed = false;
    log(`reset: ${kind}`);
    // Gone from the snapshots at once, so the new timeline never travels
    // with the old tree
    graph = null;
    // And the list of changes with it: back where it began, under a new key
    // Still being read where there was a commit to read: said so, never as
    // an app with no history, which a page would take for an empty list
    history = head = null;
    [headFresh, historyFailed, historyRetrying, fullSeq, routesSeen] = [false, null, false, 0, null];
    setChanges();
    stage = STAGES.code;
    const tl = timeline = newTimeline(kind);
    await settle(tl);
    // Past days too: their files may go with the output folder
    await pastEnded();
    pastStop = new AbortController();
    pastScans.clear();
    pastShots.clear();
    pastUsed.clear();
    if (clean) await clean((id, label, opts) => step(tl, id, label, opts));
    scan = paths = changes = graph = firstCommitDate = null;
    settings = {};
    settingProblems = [];
    pictures = new Map();
    addresses = new Map();
    guessesTried.clear();
    guessesLate.clear();
    openedOnce.clear();
    stale.clear();
    // The sign-ins may have gone with it
    sessionsSeen = null;
    replaced.clear();
    staleTries.clear();
    taken.clear();
    pictureStage = null;
    noBrowser = false;
    fillings.clear();
    laneFails.clear();
    heldUntil.clear();
    cut.clear();
    passed = false;
    setChanges();
    begin(tl);
    // The pages aren't read yet: an empty snapshot says so (stage, no graph)
    publish();
    return started;
  }

  // The pages keyed (pictureKey) taken again, first, in the next pass: their
  // kept entries go, so they are wanted again; a page observed stays so
  // until its new picture comes, wanted again all the same (F7). A pass
  // under way finishes first. The lanes of the journeys named begin again:
  // one that stopped waits its turn, what it failed with is forgotten, and
  // one under way has its whole time again. Returns how many were asked for
  function retakePages(keys) {
    if (closed || !graph) return 0;
    let n = 0;
    const named = new Set();
    for (const key of keys) {
      const page = everyView(graph).find((p) => pictureKey(p.role, p.path) === key);
      if (!page) continue;
      const kept = pictures.get(key);
      if (kept?.status === "captured" && !notInWith(kept)) { stale.add(key); first.add(key); named.add(page.role); n++; continue; }
      if (pictures.has(key)) replaced.set(key, pictures.get(key));
      pictures.delete(key);
      first.add(key);
      named.add(page.role);
      n++;
    }
    if (!n) return 0;
    log(`retaking ${n} page${n === 1 ? "" : "s"}: ${[...keys].slice(0, 5).join(", ")}`);
    if (out && takeOwnPictures) for (const who of named) freeLane(who);
    build();
    publish();
    schedulePictures(0);
    return n;
  }
  // A journey's lane begun again, whatever it kept: one that stopped before
  // any picture has no page to ask for (retakePages). Its pages that failed
  // are tried again with it. False for a journey the tree doesn't have, or
  // where no pictures are taken
  function retryJourney(who) {
    if (closed || !graph || !out || !takeOwnPictures) return false;
    if (!graph.roles.some((r) => r.name === who && r.kind !== "context")) return false;
    log(`trying ${who}'s pictures again`);
    // A demo login that was never read, or couldn't be, is read again
    if (stoppedLane(who) && who !== "guest") { demoRead = null; demoBroken = false; }
    for (const [key, p] of pictures) if (p.role === who && p.status === "failed") stale.add(key);
    freeLane(who);
    publish();
    schedulePictures(0);
    return true;
  }
  // A sign-in was saved: its journey joins (or keeps) the garden, its lane
  // alone begins again with it, and every page the garden couldn't open, in
  // every journey, is taken again. renewed: the journey whose copy was only
  // renewed, the same person's same session with a later end (take.mjs):
  // what its lane took, and is taking, with the copy before stays, and only
  // its pages that copy didn't get into are taken again (F7)
  const signinHeard = new Set();
  async function signedIn({ renewed = null } = {}) {
    if (closed) return;
    await started;
    // What the sign-ins folder holds now is seen: the poll doesn't take the
    // same sign-in for another
    if (sessionsTimer) sessionsSeen = await sessionsPrint().catch(() => sessionsSeen);
    const before = sessionStamps;
    await readJourneys();
    // The journeys whose sign-in is another now, or came or went: each one's
    // lane begins again with it, and no other journey's is touched
    for (const who of new Set([...before.keys(), ...sessionStamps.keys()])) {
      if (before.get(who) === sessionStamps.get(who)) continue;
      if (who === renewed && before.has(who) && sessionStamps.has(who)) continue;
      epochs.set(who, epochOf(who) + 1);
      freeLane(who, { end: true });
      if (!sessionStamps.has(who)) for (const p of pictures.values()) if (p.role === who && !isSketch(p) && !p.whose) p.whose = LEFT;
    }
    othersPictures();
    build();
    // And every page of a signed-in user's journey its sign-in didn't get into (notInWith)
    const broken = everyView(graph).filter((p) => (renewed ? p.role === renewed && notInWith(pictures.get(pictureKey(p.role, p.path))) : p.broken || (p.role !== "guest" && notInWith(pictures.get(pictureKey(p.role, p.path)))))).map((p) => pictureKey(p.role, p.path));
    log(renewed ? `renewed: ${renewed}` : `signed in: ${graph.roles.map((r) => r.name).join(", ")}`);
    if (!renewed) for (const heard of signinHeard) heard();
    if (!retakePages(broken)) { publish(); schedulePictures(0); }
  }

  // Working on Vibegarden: every sign-in forgotten, by clean(), with no
  // picture being taken; and with them what was seen signed in, the pictures
  // and sketches of every user but Visitor. The tree and Visitor's stay
  async function signedOut(clean) {
    if (closed) return null;
    signingOut = true;
    let result;
    try {
      copying?.abort();
      await started;
      // Every signed-in user's lane ends, the one in hand at once: a
      // visitor's goes on, and is never waited for
      for (const r of graph?.roles ?? []) if (r.name !== "guest") { epochs.set(r.name, epochOf(r.name) + 1); if (lane?.role === r.name) lane.stop.abort(); }
      while ((lane && lane.role !== "guest") || copyRun) await (copyRun ?? lane.ended);
      result = await clean();
      const gone = [...pictures].filter(([, p]) => p.role !== "guest");
      await forgetPictures(gone);
      for (const key of [...openedOnce]) if (!key.startsWith("guest ")) openedOnce.delete(key);
      // And what a page in flight left when its journey was stopped
      if (out) await dropStrayShots(out, (graph?.roles ?? []).filter((r) => r.name !== "guest").map((r) => r.name), pictures);
      if (sessionsTimer) sessionsSeen = await sessionsPrint().catch(() => sessionsSeen);
      await readJourneys();
      // Each begins again from nothing: where it is, is worked out afresh
      for (const who of [...fillings.keys()]) if (who !== "guest") { fillings.delete(who); laneFails.delete(who); heldUntil.delete(who); }
    } finally { signingOut = false; }
    log("sign-ins forgotten");
    build();
    publish();
    for (const heard of signinHeard) heard();
    schedulePictures(0);
    return result;
  }

  // A journey shown with its demo login, or no longer: what it opened is
  // kept already, so the tree changes at once. Only one that works is
  // turned on. Returns whether it was done
  async function readDemos() { demosOn = new Set(await demoRoles(signinsOf).catch(() => [])); demosMore = new Set(await demoRoles(signinsOf, { more: true }).catch(() => [])); demosStopped = new Set(await demoStopped(signinsOf).catch(() => [])); }
  // more: the pages it didn't open here too, in a private copy of the app
  async function useDemo(who, on, { more = false } = {}) {
    if (closed || !graph) return false;
    const role = graph.roles.find((r) => r.name === who);
    if (!role || (on && !["ready", "copy"].includes(role.demo?.state)) || (more && !role.demo?.more)) return false;
    if (!on) copying?.abort();
    // Stopped by the person: kept off, though it works
    if (!on) await stopDemo(signinsOf, who);
    else await setDemo(signinsOf, who, on, { more: more || demosMore.has(who) || (!role.demo?.copy && [...pictures.values()].some((p) => isSketch(p) && p.role === who && p.copy && p.screenshot)) });
    if (sessionsTimer) sessionsSeen = await sessionsPrint().catch(() => sessionsSeen);
    await readDemos();
    log(`demo login for ${who}: ${on ? (more ? "on, and a copy of the app for the rest" : "on") : "off"}`);
    build();
    publish();
    // What its own server lets in here, earlier versions may now too (demoWaysFor)
    if (on && runsAsCopy && role.demo?.appData) for (const heard of signinHeard) heard();
    schedulePictures(0);
    return true;
  }

  // The ways a demo login is tried in for a page before or after a change
  // (src/visual-history.mjs), best first: the one that opened it here, then
  // those that opened this journey's others, most first. One whose server
  // takes only a copy's is opened so once the person has asked for one. A
  // page this user was turned away from is tried once. The app's own server
  // answered for (server) is this one's alone: a version of it that needs as
  // much is run with made-up settings, as a copy is, once the person uses it.
  // None where demo logins are off (a builder's preview of an app whose
  // server draws its pages): a before and after goes by the same rule.
  // held: the person's own sign-in is saved for this user, and tried next. A
  // page the app's server keeps from a visitor, for a user only that server
  // has ever let a demo login in for, can't be opened with one in a version
  // (PERSON_ALONE): trying cost a version slow to build the time its real
  // sign-in needed
  function demoWaysFor(who, path, { held = false } = {}) {
    if (!sketching) return [];
    const mine = [...pictures.values()].filter((p) => isSketch(p) && p.role === who), kept = pictures.get(sketchKey(who, path));
    // With sample rows first, then its lists empty, unless they broke it here
    const inCopies = copyRows && !kept?.bare ? [COPY_ROWS, COPY_ROWS_INSIDE, COPY, COPY_INSIDE] : [COPY, COPY_INSIDE];
    if (demosOn.has(who) && runsAsCopy && kept?.screenshot && kept.way === "server") return inCopies;
    const copied = demosOn.has(who) && mine.some((p) => p.copy && p.screenshot);
    if (copied && (kept ? kept.copy : !mine.some((p) => p.screenshot && !p.copy))) return kept && !kept.screenshot ? [COPY] : inCopies;
    const worked = new Map();
    for (const p of mine) if (p.screenshot && p.way && p.way !== "server" && !p.copy) worked.set(p.way, (worked.get(p.way) ?? 0) + 1);
    const first = kept?.screenshot && !kept.copy && kept.way !== "server" ? [kept.way] : [], most = [...worked].sort(([a, n], [b, m]) => m - n || (a < b ? -1 : 1)).map(([way]) => way);
    if (held && !worked.size && lastWay.known?.(who) === "server" && everyView(graph).some((n) => n.role === "guest" && n.path === path && n.status === "blocked")) return [PERSON_ALONE];
    const best = [...new Set([...first, ...most, ...DEMO_WAYS])].filter(Boolean);
    if (kept?.away && !kept.screenshot) return best.slice(0, 1);
    // A version that breaks on a sample row is opened with its lists empty next
    return [...new Set(best.slice(0, DEMO_WAYS.length).flatMap((way) => [way, withoutSamples(way)]))];
  }

  // The signed-in journeys whose newest changes are compared beforehand, as
  // Visitor's are (src/visual-history.mjs): those whose demo login is on and
  // for which the person asked for a copy of the app, in the tree's order.
  // A copy for each side of each change is the cost, so never unasked
  function comparedAhead() {
    if (!graph || !sketching) return [];
    return journeyOrder(graph.roles).map((r) => r.name).filter((who) => who !== "guest" && demosOn.has(who)
      && (demosMore.has(who) || [...pictures.values()].some((p) => isSketch(p) && p.role === who && p.copy && p.screenshot)));
  }

  // ---- Addresses from the person's own browsing ----
  async function readAddresses() {
    try {
      const kept = JSON.parse(await readFile(join(out, ADDRESSES_FILE), "utf8"));
      return new Map(Object.entries(kept ?? {}).filter(([route, path]) => typeof route === "string" && typeof path === "string" && route.includes(":") && path.startsWith("/")));
    } catch { return new Map(); }
  }
  let addressesWrite = Promise.resolve();
  function writeAddresses() {
    const text = JSON.stringify(Object.fromEntries(addresses)) + "\n", file = join(out, ADDRESSES_FILE);
    addressesWrite = addressesWrite.then(() => mkdir(out, { recursive: true })).then(() => writeWhole(file, text)).catch((error) => log(`addresses: couldn't save: ${error.message}`, "error"));
    return addressesWrite;
  }
  // A page the person opened in their own browser (the bubble): its path
  // is kept when it fills a pattern page of the tree that no picture has
  // an address for, in any journey, and the next pass takes it. Returns
  // whether it was kept
  function seenPath(path) {
    if (closed || !graph || !scan || !out || !takeOwnPictures || typeof path !== "string") return false;
    if (!path.startsWith("/") || path.startsWith("//") || path.length > 2000 || /[?#\s]/.test(path)) return false;
    // The bubble says where the browser is: under the app's base, the
    // app's own path is what follows it (src/app-base.mjs)
    const at = scan.base && !scan.base.endsWith("#") ? appPath(`http://localhost${path}`, scan.base) : path.replace(/\/+$/, "") || "/";
    const route = routeResolver(scan.routes, codeLocales)(at);
    if (route === at || !route.includes(":") || addresses.get(route) === at) return false;
    if (!pageNodes(graph).some((n) => n.path === route)) return false;
    if ([...pictures.values()].some((p) => p.path === route && p.status === "captured")) return false;
    addresses.delete(route);
    addresses.set(route, at);
    while (addresses.size > MAX_ADDRESSES) addresses.delete(addresses.keys().next().value);
    log(`address seen: ${at} for ${route}`);
    writeAddresses();
    schedulePictures(0);
    return true;
  }

  return {
    start() { return !started || failed ? begin() : started; },
    // A graph to paint from before the code is read: this app's name, a
    // visitor's journey and no pages. No I/O; name is every later graph's
    get shell() { return { ...buildGraph({ repoName: name, scan: { routes: [], roles: [{ name: "guest", kind: "account" }] }, configRoles }), shell: true }; },
    // The first graph from the code, once it is published: every journey's
    // pages, with the saved sign-ins and pictures. start() goes on to what
    // else the code says. Starts the garden if nothing has. Rejects when the
    // code can't be read
    treeDone() { if (!started || failed) begin(); return treeRun.promise; },
    // Why the last start failed, in one line, or null
    get failure() { return failed ? firstLine(failed) : null; },
    seenPath,
    retakePages,
    retryJourney,
    // The one browser the garden keeps, for its pictures and for whoever
    // else looks at the app for it (a sign-in check, src/host/take.mjs):
    // launched when first asked for, closed with the garden
    browser: () => browsers.get(),
    signedIn,
    signedOut,
    // fn runs each time a sign-in was saved, for what else waits on one
    // (the historical pages, src/visual-history.mjs)
    onSignedIn(fn) { signinHeard.add(fn); },
    changed,
    subscribe(fn) {
      subscribers.add(fn);
      if (graph) fn(snapshot());
      return () => subscribers.delete(fn);
    },
    // The app's address, when the host learns it after the garden began
    // (a dev server listening, a first request): pictures start then
    appAt(url) {
      if (!url || pictureUrl === String(url)) return;
      pictureUrl = String(url);
      // Said at once, on the first tree where the address came before it:
      // every journey is waiting its turn from now, though the pictures
      // themselves wait for what else the code says
      if (!closed && appDown) { appDown = false; if (graph && out && takeOwnPictures) { build(); publish(); } }
      if (started) started.then(picturesDue, () => {});
    },
    // A host that watches the app itself says when it stopped answering and
    // when it answers again (the proxy's health check), sooner than the
    // garden would find out. Gone: the lane in hand is cut, with nothing it
    // didn't get held against its journey, and no journey says it is waiting
    // its turn. Back: the app is asked, and every lane has its turn again.
    // Said before the garden began, the first tree already knows
    appGone() {
      if (closed) return;
      if (lane && !lane.copy) { lane.down = true; lane.stop.abort(); }
      appIs(false);
      if (started && !picturing && !pictureTimer) schedulePictures(pictureRetryMs);
    },
    appBack() {
      if (closed || !started || !appDown) return;
      schedulePictures(0);
    },
    // Where the app answers, for the live frame (src/host/frame.mjs): only an
    // address on this machine, else null
    appAddress,
    // The journey this browser's own sign-in would go to and the pages it
    // is judged by ({ who, paths }), or null (borrowAim in pictures.mjs)
    borrowAim: (who = null) => (graph && !closed ? aimOf(who) : null),
    // The pages a visitor was stopped at, for judging a sign-in
    keptFrom: () => keptFrom(pictures),
    useDemo,
    demoWaysFor,
    get demosApart() { return demosApart; },
    comparedAhead,
    reset,
    // The picture browser was made ready after the garden began (the
    // person's own command installed it): a garden that found none takes
    // its pictures now
    browserReady() {
      if (closed || !noBrowser) return;
      noBrowser = false;
      if (started) started.then(picturesDue, () => {});
    },
    // When each stage began and ended (see newTimeline)
    get timeline() { return timelineView(timeline); },
    // And what each did, piece by piece (timelineRows), with timings only
    get timelineRows() { return timelineRows(timeline); },
    get log() { return logLines.slice(); },
    // The picture pass under way, for tests and hosts that wait on it
    get picturing() { return picturing; },
    // Whether a journey's pictures are being taken or are still owed: a pass
    // under way or about to begin, or lanes put off while the app isn't
    // answering. What waits for the lanes (the newest changes' before and
    // after) waits for this
    get lanesPending() { return !closed && !!out && takeOwnPictures && !noBrowser && !!started && (!!picturing || appDown || (!!pictureTimer && pictureSoon)); },
    // Whether the app isn't answering, its journeys' pictures put off
    get appAway() { return !closed && !!out && takeOwnPictures && !noBrowser && !!started && appDown; },
    // Every lane has ended, once; and Visitor's has, or wanted nothing
    get leafed() { return leafed; },
    get firstLeafed() { return firstLeafed; },
    // No picture will be taken (turned off, or no browser here): Visitor's
    // never come, so nothing waits on them (src/host/core.mjs)
    get picturesOff() { return !takeOwnPictures || noBrowser; },
    // There is no browser here to take them with
    get noBrowser() { return noBrowser; },
    // Whether its dev server can answer for a demo login, or why not
    standIn: () => (scan?.ctx ? planned() : Promise.resolve(null)),
    // What each page showed, by pictureKey and sketchKey, for the Dev panel
    get pictures() { return pictures; },
    get graph() { return graph; },
    get stage() { return shownStage(); },
    get state() { return { scan, settings, paths, lastChanges: changes?.pages, behindChanges: changes?.behind, sharedChanges: changes?.shared, addresses: new Map(addresses) }; },
    // The history of changes as last built, and the build under way, for the
    // CLI's saved file and for tests
    get history() { return history; },
    // The list of changes for a host: its newest, and whether more exist,
    // are being read or couldn't be ({ key, list, more, reading, failed })
    get changes() { return (changesNow ??= changesOf()); },
    // Only where the garden takes pictures: a day shows what a browser saw of it
    treeAt: takeOwnPictures && out ? treeAt : undefined,
    // The same version made ahead, for a host that shows it: not in a
    // builder's preview, whose machine is small
    versionAhead: versionsAhead && takeOwnPictures && out ? versionAhead : undefined,
    // The whole list as the viewer has it, for a saved file: the whole
    // history when it is read, else its newest changes
    changesList: () => viewed(history ?? head),
    changesAgain,
    // What the person lets it use of theirs, and what there is of it (src/host/allow.mjs)
    get allowed() { return allowed(); },
    allow: allowMore,
    allowable,
    // The history in hand with its recipes, never waited for: the whole one
    // (full), else the newest changes, whose prompt recipes aren't to be
    // trusted, else null
    // fresh: with the whole one in hand, the newest changes read since
    // branch: the one checked out as one change, as the newest read has it
    historySoFar: () => {
      const { branch = null } = (headFresh && head ? head : history ?? head) ?? {}, own = branch ? { branch } : {};
      return history ? { changes: history.changes, full: true, ...(headFresh && head ? { fresh: head.changes } : {}), ...own } : head ? { changes: head.changes, full: false, ...own } : null;
    },
    // Read again now, what isn't committed and the prompt being worked on with
    // it: settles once the list has them (src/host/shots.mjs)
    historyNow: () => readHistory(),
    // Where the history is kept, or null
    get historyDir() { return historyDir(); },
    // Waits for the tree, which starts the read: never null while one is due
    historyDone: async () => {
      for (let tree = null; tree !== treeRun;) { tree = treeRun; await tree.promise.catch(() => {}); }
      return historyRun ?? history;
    },
    // Each page's own, read when one is asked for (page-history.mjs)
    pageHistories,
    // Settles once a history build under way has stopped writing to out
    // and the browser has closed, the lane in hand ended under it
    close() { closed = true; clearTimeout(dueTimer); copying?.abort(); lane?.stop.abort(); clearTimeout(timer); clearTimeout(pictureTimer); clearInterval(sessionsTimer); clearInterval(historyTimer); clearTimeout(workingTimer); timer = null; subscribers.clear(); return Promise.all([historyRun, savingNow?.catch(() => {}), copying && picturing, pastEnded(), browsers.close()]).then(() => {}); },
  };
}
