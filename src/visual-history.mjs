// The visual history: a page before and after a change. Each side is a page of
// one version of the app: the version started from its own worktree
// (change-copy.mjs), the page opened and frozen (change-capture.mjs), and
// what it showed kept (change-store.mjs). By itself the garden compares the
// five changes it shows (change-stops.mjs), in every journey (prefetch), one
// after the other as the host asks (host/stops.mjs), by version rather than by change: a block's versions
// opened the likeliest change's first and then in the history's order, newest
// first, each once with every page its changes want of it, those whose packages are to be installed after the
// rest, once installed beside the walk (change-walk.mjs). The changes of a page's own
// history are compared as they are opened. Three versions in a row that take too long end it. The list shows a change
// once it has something to show and in grey while it is still to be looked
// at (planned). A comparison the person opens (compare) has one deadline from
// the request to the answer. What either found is said to every open page
// (comparisons), with how each change compared beforehand came out. A page another version shows from the very
// same files isn't opened again (change-files.mjs). A page that is new or gone
// with the change is told from the routes of both versions (change-routes.mjs)
// and opened in the one that has it. The rules a change made another are read
// from the code of both (change-code.mjs), and a page one is on is opened
// though it looks alike.
// What the code did, not how it looks, is logic-history.mjs.
//
// A signed-in user's page opens with a demo login first (src/demo/), in the
// way that opened it for the garden, then in others; both sides in the same
// way, so what differs is the change and not how it was opened. Where a
// version stops at a sign-in all the same, both sides are opened again with
// the one saved for that user. With none saved,
// or one that doesn't get in, the page offers Sign in, and once a sign-in is
// saved (signedIn) every comparison stopped so is opened again. A visitor
// sent to sign in is the app as built.
// Specs: docs/specs/2026-12-15-changed-page-comparison-design.md,
// docs/specs/2026-12-23-five-stops-design.md (which are compared ahead),
// docs/specs/2026-12-18-incremental-garden-design.md (on demand), docs/architecture.md (Output files, compare/),
// docs/specs/2026-12-16-named-changes-design.md,
// docs/specs/2026-12-19-walk-history-design.md (the walk)
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { inPage, pageHref } from "./app-base.mjs";
import { launchBrowser } from "./browser.mjs";
import { NO_DATA, areasOf, capture, drawnAlike, pixelsBoth, shotOf, versionAt, viewport, whyNot } from "./change-capture.mjs";
import { PERSON_ALONE, furnishWith, wayNamed } from "./change-demo.mjs";
import { changesBetween, inOneLine, movesBetween } from "./change-match.mjs";
import { createPackages, nearestModules } from "./change-packages.mjs";
import { accountIn } from "./no-refresh.mjs";
import { createRules } from "./change-code.mjs";
import { isFrame } from "./change-replay.mjs";
import { drawnBy, formattingOnly } from "./change-formatting.mjs";
import { editsShown, foundOn } from "./change-asked.mjs";
import { heldOnPage, understoodShown } from "./change-understood.mjs";
import { pinsOf } from "./change-pins.mjs";
import { drawnFrom, undrawn } from "./change-stops.mjs";
import { whoFirst } from "./change-who.mjs";
import { NOT_WARM, clearPrepared, comparisonVersions, createWarmCopies, packagesChanged, setupPrint, sweepCopies, withChangeCopy } from "./change-copy.mjs";
import { createVersionFiles } from "./change-files.mjs";
import { createFit } from "./change-fit.mjs";
import { createOutside } from "./change-outside.mjs";
import { createRoutes, shapeOf } from "./change-routes.mjs";
import { isTaken } from "./routes/packages.mjs";
import { createKept } from "./change-shot.mjs";
import { createGate, installOrder, mayInstall, nextVisit, visitsOf, walkOrder } from "./change-walk.mjs";
import { createStore, digest } from "./change-store.mjs";
import { areaOf, journeyOrder, roleUser } from "./journeys.mjs";
import { everyView, pageIn, pageNodes } from "./pages.mjs";
import { NO_LOG, changeName } from "./work-log.mjs";
import { alive, firstLine, writtenByAnother } from "./util.mjs";

// TABS: a bench may try more (VIBEGARDEN_BENCH_TABS), never set in the garden
const TABS = Number(process.env.VIBEGARDEN_BENCH_TABS) || 4, MAX_ASKED = 40, FRONTS = 2;
// Changes are compared ahead in blocks of this many, each block's pages planned
// and its versions walked before the next
const BLOCK = 20;
// So many changes in a row that take too long, and the machine can't keep up:
// the rest are compared when they are opened. The work log says "Three"
export const LATE_RUN = 3;
// And how many pages of each that no tree has today (removed since, or never
// reachable): a version that named dozens would take the whole deadline
export const ASIDE = 4;
// Compared beforehand, a change's pages this many first, the likeliest to
// show something, then the rest. No more than OVER besides, and all are
// compared at once
export const FIRST_PAGES = 4;
const OVER = 2;
// From the request for a comparison to its answer: looking the change up, its
// versions, an install, opening both sides
const COMPARE_MS = 90000;
export const LATE = "Opening both versions took too long, so the garden stopped.";
// And of the one version still to come where the other was in by then
export const LATE_ONE = "This version took too long to open, so the garden stopped.";
// How long a comparison stopped at its deadline is given to end its version
const ENDING = 5000;
// Where nothing is known yet of which opens the app's pages
export const DEMO_WAYS = ["answers", "inside", "hook"];
const NO_ADDRESS = "The browser has no concrete address for this page.";
// How long the newest changes wait for the journeys' pictures before going on
const LANES_MS = 10 * 60_000;
// Copies of the app kept running: a comparison's two sides, and the version
// whose tree is drawn beside the next comparison
const LANES = 3;
// Each step of a comparison on stderr, with VIBEGARDEN_DEBUG=1 (as src/garden.mjs)
const debug = (...values) => { if (process.env.VIBEGARDEN_DEBUG === "1") console.error("[vibegarden]", "compare:", ...values); };
const secs = (since) => `${((Date.now() - since) / 1000).toFixed(1)} s`;
// Where a journey's browser was sent in place of a page (src/pictures.mjs), or null
function sentFrom(graph, path, role) {
  const page = pageIn(graph, role, path);
  return /^Went to (\S+) instead$/.exec(page?.reason ?? "")?.[1] ?? null;
}
// Why a page a journey is sent away from has no before and after for it
function sentWords(role, to) {
  const user = roleUser(role);
  return `${user}s are sent to ${to}, so there is no before and after for ${user}.`;
}
// The journeys whose newest changes are compared beforehand, in the tree's
// order: every one, Visitor's first. A signed-in journey is opened as main
// opens it (its sign-in, a demo login in the browser); only a copy of the
// app on either side is held back until the person asked a copy for that
// user (copiesAhead, the garden's comparedAhead)
export const journeysAhead = (graph) => journeyOrder(graph?.roles ?? []).map((r) => r.name);
// The user who opens a journey's pages: a context's is the user it belongs
// to, Visitor's nobody
const userOf = (graph, role) => {
  if (role === "guest") return null;
  const r = (graph?.roles ?? []).find((x) => x.name === role);
  return r?.kind === "context" ? String(r.user ?? "member").toLowerCase() : role;
};
// So many of a block's changes planned at once: git and the module graph
// read, no version started
const PLANNING = 4;
// So many of a window's changes read at once to pick those worth comparing
const PICKING = 8;
// Each of list through work, so many at a time, the results in its order
async function inTurns(list, most, work) {
  const results = new Array(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(most, list.length) }, async () => {
    while (next < list.length) { const i = next++; results[i] = await work(list[i]); }
  }));
  return results;
}
// How likely a change is to show something, for the order it is compared in
// within a block: 0 a prompt, a subject that says it changed
// how something looks, or a style sheet; 2 one that says it is upkeep; 1 the rest
const LIKELY = /\b(feat|feature|style|styles|ui|ux|layout|design|redesign|theme)\b/i, UPKEEP = /\b(chore|refactor|test|tests|docs?|lint|format|formatting|prettier|ci|build|deps|types?)\b/i;
const STYLED = /\.(css|scss|sass|less|styl|pcss)$/i;
function likelihood(entry) {
  const words = entry?.subject ?? entry?.label ?? "";
  if (["prompt", "working", "branch"].includes(entry?.kind) || LIKELY.test(words) || (entry?.files ?? []).some((f) => STYLED.test(f.path))) return 0;
  return UPKEEP.test(words) ? 2 : 1;
}
// A journey whose user has no saved sign-in and whose demo login doesn't get
// in opens every page as a visitor does (pictures.mjs: needsSignin,
// role.demo), and so does one no page asks a sign-in of (signin "visitor",
// likeVisitorOf): what Visitor sees of a page Visitor has is what it sees,
// so that page is compared once, as Visitor
function likeVisitor(graph, role) {
  const who = userOf(graph, role);
  if (!who || !(graph?.roles ?? []).some((r) => r.name === "guest")) return false;
  const user = (graph?.roles ?? []).find((r) => r.name === who) ?? (graph?.roles ?? []).find((r) => r.name === role);
  return (user?.signin === "none" || user?.signin === "out" || user?.signin === "visitor") && user?.demo?.state !== "ready";
}
// The journeys that open pages as their own user now, not as a visitor does:
// one that joins them has pages compared only as Visitor so far, so the host
// asks for the comparisons again (due in src/host/stops.mjs)
export const journeysIn = (graph) => journeysAhead(graph).filter((role) => role !== "guest" && !likeVisitor(graph, role)).map((role) => `${role}${signedFor(graph, role)}`);
// Whether a journey's user has a real sign-in that gets in, not a demo login:
// pages the demo couldn't open, or took too long over, are looked at once
// more with it. What the demo did compare is in hand and isn't opened again
const signedFor = (graph, role) => { const who = userOf(graph, role); const r = who ? (graph?.roles ?? []).find((x) => x.name === who) : null; return r?.signin === "ok" ? ` signed in${r.turn ? ` ${r.turn}` : ""}` : ""; };
// The side of a page that isn't in that version, by what the change did to it
const ABSENT = { new: { reason: "Didn’t exist yet", absent: true }, gone: { reason: "No longer a page", absent: true } };
// The clock a change's pages are opened with: the first of its month. One for
// many changes, so what one left is what the next began with, and never ahead
// of the change, when a saved sign-in may have run out
const clockOf = (at) => (Number.isFinite(Date.parse(at)) ? `${new Date(at).toISOString().slice(0, 7)}-01T12:00:00.000Z` : null);
const pause = (ms) => new Promise((done) => { setTimeout(done, ms).unref?.(); });
// Every one has ended before the first failure is passed on: what they work in
// can go then
async function allEnded(work) {
  const broken = (await Promise.allSettled(work)).find((one) => one.status === "rejected");
  if (broken) throw broken.reason;
}
const opened = (sides) => sides.filter((side) => side.html).length;
// A version in words, for the Dev panel
const versionName = ({ rev, files }) => `${rev.slice(0, 8)}${Object.keys(files ?? {}).length ? " and uncommitted files" : ""}`;
const HOW = { signin: "signed in", demo: "with a demo login", visitor: "with no sign-in" };

// Where a page is opened: a pattern's (/blog/:slug) at an address the garden
// has for it, this journey's own first, then any journey's, a demo login's last.
// The pattern itself when it has none
export function addressOf(graph, path, role) {
  if (!/[:*[\]]/.test(path)) return path;
  const pages = everyView(graph).filter((n) => n.path === path);
  const first = [role, ...journeyOrder(graph?.roles ?? []).map((r) => r.name)].map((name) => pages.find((n) => n.role === name)).filter(Boolean);
  const of = (read) => { for (const page of first) { const url = read(page); if (url) return url; } return null; };
  const url = of((n) => n.evidence?.find((e) => e.kind === "browser" && e.url)?.url) ?? of((n) => n.sketch?.url);
  return url ? new URL(url).pathname : path;
}

// The pattern pages (/tools/:id) some journey has an address for now. One it
// learns later, once a signed-in user's pages are pictured, has its changes
// looked at again: until then they have nowhere to be opened
export const addressesIn = (graph) => [...new Set(everyView(graph).filter((n) => /[:*[\]]/.test(n.path ?? "") && (n.sketch?.url || n.evidence?.some((e) => e.kind === "browser" && e.url))).map((n) => n.path))].sort();

// signin(who): the sign-in saved for an account, { cookies, storage, session }, or
// null. ways(who, path, { held }): the ways a demo login is tried in there, best
// first, or PERSON_ALONE (change-demo.mjs). reads(): the requests that read through POST
// (settings.reads). push(): `state` or `comparisons` changed, for every open
// page. ready(): whether there is a tree to compare the pages of: until
// then nothing is. busy(): whether any journey's pictures are being
// taken or are still owed: the newest changes but the very newest wait for
// that to end (lanesMs at most). away(): whether the app isn't answering, its
// journeys' pictures put off: the very newest waits for that too.
// scan(): the app's code as last scanned. history():
// the whole history, waited for. soFar(): the history in hand, { changes, full }
// or null, never waited for; not full, it is the newest changes alone, and of
// those only a commit's recipe is to be trusted. find(id): a change the
// history doesn't list, a commit inside a merge. compareMs: a comparison's
// deadline. appAt(): the running app's address. log: where the Dev panel hears of each version, page and outline
// (src/work-log.mjs). The journeys compared beforehand are the
// host's to pick (journeysAhead). copiesAhead(): the users a page compared
// beforehand may be opened for in a copy of the app, each side its own (the
// garden's comparedAhead), or null for any; a copy for each side of each
// change is the cost, so never unasked. apart(): whether a version's own
// server is told nothing made up (src/demo/apart.mjs). One opened by the person may always
// In the key of a version of an app in a folder: until 0.6.17 both sides ran
// on today's packages of the repository, so what was kept of them is taken anew
const OWN_PACKAGES = "its own packages";
export function createVisualHistory({ ownEnv = () => true, copiesAhead = () => null, history, soFar = () => null, find = async () => null, repo, app, out, appAt = async () => null, compareMs = COMPARE_MS, signin = async () => null, ways = () => DEMO_WAYS, apart = () => false, reads = () => [], notes = () => false, push = () => {}, ready = () => true, busy = () => false, away = () => false, lanesMs = LANES_MS, lanes = LANES, scan = () => null, log = NO_LOG, launch = () => launchBrowser({ installs: false }), packages = process.env.VIBEGARDEN_OLD_PACKAGES === "0" ? null : createPackages(out, { installed: () => nearestModules(join(repo, app ?? "")) }) }) {
  // compare/: the folder's name since 0.6.1, with every page taken so far
  const token = randomUUID(), dir = join(out, "compare"), store = createStore(dir), versionFiles = createVersionFiles(repo, app);
  const pagesOf = createRoutes({ repo, app, out, store }), rulesOf = createRules({ repo, app, out, store, scan, notes, left: (n) => log.count("lines of an agent’s note left out: the change doesn’t hold their code", n) });
  const fit = createFit({ repo, app, out, packages: !!packages });
  // Stops all that is under way. Both begun again once the folder was cleared (clearWith)
  let outside = createOutside(), controller = new AbortController(), { signal } = controller;
  // The folder being cleared, or null; and the comparisons being answered
  let clearing = null, closed = false;
  const answering = new Set();
  // Captures that failed and aren't kept on disk: key → { side, print, tries }
  const failed = new Map();
  // Each being taken now, so nobody takes it twice
  const taking = new Map();
  // The folders versions the person opens run in: lowest free first, so the
  // packages Vite prepared in one serve the next (change-copy.mjs)
  const places = new Set();
  // Copies of the app kept running and switched from version to version: a
  // version starts in one where it can, else in a folder of its own
  let warm = createWarmCopies({ repo, app, out, taken: (path) => isTaken(scan(), path), packages, appAt, lanes, ownEnv });
  const placeOf = () => { let n = 0; while (places.has(n)) n++; places.add(n); return n; };
  // Comparisons the person opened that stopped at a sign-in
  const asked = new Map();
  // A few at a time start versions of the app. The last asked for goes first,
  // and one nobody waits for any more doesn't start
  let opening = 0;
  const asking = [];
  async function inTurn(gone, stop, work) {
    if (opening >= FRONTS) await new Promise((go) => asking.push(go)); else opening++;
    try { return gone() || stop.aborted ? null : await work(); } finally { const next = asking.pop(); if (next) next(); else opening--; }
  }
  // Packages installed for a comparison the person opened take room on disk:
  // gone once none has been for a while
  let idle = null;
  const tidyLater = () => {
    clearTimeout(idle);
    idle = setTimeout(() => { if (answering.size) tidyLater(); else packages?.clear().catch(() => {}); }, 15 * 60_000);
    idle.unref?.();
  };
  let setup = null, reopening = null;
  // Where each comparison looked at stands: change → journey → path → "ready"
  // (both versions, and an area to outline), "same" (they look alike from top
  // to end), "unsure" (nothing to outline, but not all of the page was seen:
  // alike()), "new" or "gone" (the version that has the page is in), "rule"
  // (they look alike, and the code follows another rule), "signin" (a user's
  // sign-in may open it) or "none" (a version can't be opened, so there is no
  // before and after). One not here hasn't been looked at: it is compared
  // when it is opened.
  // why: the sentence for each "none" that is about that journey's page,
  // change → journey → path. whole: the sentence for a change with a version
  // that can't be opened at all (no dev command, other packages, an install
  // that failed), once for the change, whoever looks: change → why.
  // ahead: how each change compared beforehand came out, change →
  // { state, why }: "done", "left" (its packages aren't installed: compared
  // when it is opened), "late" (it took too long) or "failed"; why is the
  // sentence for all but "done".
  // words: what differs on those ready, for the list: change → { lines: each
  // container's as { name, text }, once, at: journey → path → which of them }.
  // rules: change → its rules, each with the pages it is on.
  // later: change → journey → the pages not compared beforehand, another of
  // its pages having shown something: compared when they are opened
  let settled = {}, why = {}, whole = {}, ahead = {}, words = {}, rules = {}, later = {}, frames = {}, partly = {}, understood = {}, held = {}, saidText = "";
  // understood: change → what the person asked for, as the agent put it, each
  // with what the code says of it; held: change → journey → path → how those
  // of a page's looks came out there (src/change-understood.mjs)
  // frames: the pages the steps of an agent's note lead to that show
  // something, change → path → { page, said }; each stands among the change's
  // pages above, by a path of its own (isFrame)
  // The journeys compared as Visitor on the pages Visitor has (likeVisitor)
  let asVisitor = [];

  // Whose it is, where it says (accountIn): a page seen as one person never
  // stands beside the other side of its change seen as another
  const whoseOf = ({ cookies, storage, session = [], account }) => accountIn({ cookies, account, origins: [{ localStorage: storage, sessionStorage: session }] });
  const signinOf = async (who) => {
    const held = who && await signin(who).catch(() => null);
    return held ? { ...held, print: digest([held.cookies, held.storage, ...(held.session?.length ? [held.session] : [])]), whose: whoseOf(held) } : null;
  };
  let prepared = null;
  // Whether each version looked at can be opened here, and with what (change-fit.mjs)
  const fits = new Map(), fitKey = (now, version) => `${now} ${version.key}${version.near ? " near" : ""}`, fitOf = (version) => fits.get(fitKey(setup, version));
  const unfitOf = (version) => version.reason ?? fitOf(version)?.reason ?? null, installs = (version) => !!fitOf(version)?.installs, wholly = (version) => !!fitOf(version)?.whole;
  async function judge(jobs) {
    const left = new Map();
    for (const { versions } of jobs) for (const version of versions) if (version.key && !fitOf(version)) left.set(fitKey(setup, version), version);
    const queue = [...left.values()], now = setup;
    await Promise.all(Array.from({ length: 8 }, async () => { for (let version; (version = queue.shift());) fits.set(fitKey(now, version), await fit(version, now)); }));
  }
  const prepare = () => (prepared ??= Promise.all([store.load(), sweepCopies(repo, out)]));

  // ---- What a comparison is made of ----
  // A version by what is in it, the same for two changes that share it.
  // near: the change left its packages alone, so each side may run on those
  // installed here where they are near enough (change-copy.mjs)
  const versionOf = new Map();
  async function versionsOf(recipe) {
    const key = JSON.stringify(recipe ?? null);
    if (!versionOf.has(key)) {
      const { before, after } = await comparisonVersions(repo, recipe);
      const near = !before.reason && !after.reason && !await packagesChanged(repo, before, after);
      versionOf.set(key, [before, after].map((v) => (v.reason ? v : { ...v, ...(near ? { near } : {}), key: digest([v.rev, Object.entries(v.files ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)), ...(app ? [OWN_PACKAGES] : [])]) })));
    }
    return versionOf.get(key);
  }
  // The pages that are new or gone with a change that today's scan doesn't
  // give it, as addresses: one since removed, or a route added for a page
  // that was there. One at a pattern and no longer in the app has no address
  function pagesBeside(entry, graph, between) {
    const today = new Map(pageNodes(graph).map((n) => [shapeOf(n.path), n.path]));
    return [...between].map(([shape, { path }]) => today.get(shape) ?? (/[:*[\]]/.test(path) ? null : path)).filter((path) => path && !Object.hasOwn(entry.byPage ?? {}, path)).sort();
  }
  // frame: a page the steps of the agent's note lead to (change-replay.mjs), in
  // place of one of the change's pages
  async function jobOf({ entry, path, role, graph, between = null, ruled = [], frame = null }) {
    const address = frame?.address ?? addressOf(graph, path, role), page = frame?.page ?? path;
    const r = (graph?.roles ?? []).find((x) => x.name === role);
    // The account that opens it: a context's is the user it belongs to
    const who = userOf(graph, role);
    const job = { id: entry.id, title: changeName(entry), path, role, who, address, at: clockOf(entry.at), journeys: (graph?.roles ?? []).map((x) => x.name).sort() };
    // Whether the change holds something else since it was asked for (lookAgain)
    const since = heldAs.get(entry.id);
    job.stale = () => heldAs.get(entry.id) !== since && !isNow(entry);
    const pinned = (entry.pinned ?? []).filter((edit) => edit.path === path);
    if (pinned.length) job.pinned = pinned;
    job.kind = between?.get(shapeOf(page))?.kind ?? null;
    job.rules = frame ? [] : ruled.filter((rule) => rule.pages.includes(path));
    if (frame) Object.assign(job, { page, steps: frame.steps, said: frame.said });
    // What was asked of this page, as the agent understood it: k is its place among the change's
    job.asked = rulesOf.asked(ruled).map((a, k) => ({ ...a, k })).filter((a) => a.page === page);
    job.key = digest([job.id, entry.recipe, address, who, job.at, job.kind, ...(entry.notes ? [entry.notes] : []), ...(frame ? [frame.steps] : [])]);
    job.lost = /[:*[\]\\]/.test(address) || address.startsWith("//");
    if (job.lost) {
      // Sent elsewhere in this journey, as its browser saw: that is why
      const to = sentFrom(graph, path, role), reason = to ? sentWords(r ?? { name: role }, to) : NO_ADDRESS;
      job.versions = [job.kind === "new" ? ABSENT.new : { reason }, job.kind === "gone" ? ABSENT.gone : { reason }];
    }
    else {
      const [before, after] = await versionsOf(entry.recipe);
      job.versions = [job.kind === "new" ? ABSENT.new : before, job.kind === "gone" ? ABSENT.gone : after];
    }
    return job;
  }
  const sketching = process.env.VIBEGARDEN_SKETCH !== "0";
  // How a page is opened, in turn while a side stops at a sign-in: { way },
  // a demo login's or null for nobody signed in, then { held }, the person's
  // own. With one saved, a demo login is tried in one way only
  const NOBODY = { way: null, held: null };
  function attempts(job, saved) {
    if (!job.who) return [NOBODY];
    // Steps click, and never as the person
    const held = job.steps ? null : saved;
    // Compared beforehand for a user no copy was asked for: no copy
    const named = sketching ? ways(job.who, job.page ?? job.path, { held: !!held }).filter((way) => !(job.noCopy && wayNamed(way)?.copy)).slice(0, held ? 1 : undefined) : [];
    // No demo login gets in there: straight to the person's own
    if (held && named[0] === PERSON_ALONE) return [{ way: null, held }];
    return [...(named.length ? named.map((way) => ({ way, held: null })) : [NOBODY]), ...(held ? [{ way: null, held }] : [])];
  }
  // Where a version's server is first asked: under the base the app's pages are served at
  const opensAt = (address) => inPage(pageHref(address, "http://localhost", scan()?.base));
  const openedAs = (job, { way, held }) => [job.address, job.at, job.who, job.who ? job.journeys : null, held ? `signin${held.whose ? ` ${held.whose}` : ""}` : way ? `demo ${way}` : sketching && !job.who ? "open" : "visitor", ...(reads().length ? [[...reads()].sort()] : []), ...(job.steps ? [{ steps: job.steps }] : []), ...(ownEnv() ? [] : ["no .env files"])];
  // Worked out once for a comparison, however often it is looked at
  function keysOf(job, version, how) {
    const known = (job.keys ??= new Map()), as = openedAs(job, how), name = `${JSON.stringify(as.slice(4))} ${version.key}`;
    if (!known.has(name)) known.set(name, { key: store.key(version.key, ...as), page: store.key(...as) });
    return known.get(name);
  }
  const keyOf = (job, version, how) => keysOf(job, version, how).key;

  // Where a comparison stands with the sign-in now saved: its two sides, or
  // the captures it still needs. tries: how often one that may pass is taken.
  // own: whether the sides are those opened with the person's own sign-in
  function look(job, held, tries) {
    const need = [];
    const pair = (how) => job.versions.map((version) => {
      if (version.reason) return { reason: version.reason, never: true, ...(version.absent ? { absent: true } : {}) };
      const { held, way } = how, key = keyOf(job, version, how), kept = store.get(key), miss = failed.get(key);
      if (kept && (kept.html || kept.setup === setup)) return kept;
      const reason = unfitOf(version);
      if (reason) return { reason, never: true };
      if (miss && miss.print === (held?.print ?? null) && (!miss.side.retry || miss.tries >= tries(key))) return miss.side;
      need.push({ key, version, job, held, way, page: keysOf(job, version, how).page });
      return null;
    });
    // rows: the best so far was opened with sample rows, which may be all that
    // was wrong with it: what is said is what the next way found
    let sides = null, rows = false, as = null;
    for (const how of attempts(job, held)) {
      // Both sides in it, so what differs is the change, not who looks.
      // Asked for as soon as one stopped, while its version still runs
      const now = pair(how);
      if (!sides || (!need.length && (how.held || (rows && !wayNamed(how.way)?.rows) ? opened(now) >= opened(sides) : opened(now) > opened(sides)))) { sides = now; as = how; rows = !!wayNamed(how.way)?.rows; }
      if (!now.some((s) => s?.signin)) break;
    }
    return { sides, need, own: !!as?.held };
  }

  // ---- Taking captures ----
  // twice: its data failed on two tries one after the other
  async function keep({ key, held, page, version }, { asked = [], ...side }, running = null, twice = false) {
    const tries = (failed.get(key)?.tries ?? 0) + 1;
    failed.delete(key);
    const { retry, ...entry } = side;
    const passing = retry || (held && !side.html);
    if (passing) failed.set(key, { side, print: held?.print ?? null, tries, twice });
    else if (!side.html) await store.set(key, { ...entry, setup });
    else {
      const made = running && await versionFiles.made(version, { ...running, addresses: asked }).catch(() => null);
      const files = made && await store.setFiles(made);
      await store.set(key, { ...side, ...(files ? { page, files, print: await versionFiles.print(version, files, made, setup) } : {}) });
    }
  }
  // A page another version shows from the very same files: the same page
  async function madeAlike({ key, page, version }) {
    for (const kept of store.of(page)) {
      const made = await store.files(kept.files);
      if (!made || await versionFiles.print(version, kept.files, made, setup).catch(() => null) !== kept.print) continue;
      await store.copy(key, kept);
      return true;
    }
    return false;
  }
  // Every wanted page of one version, in one start of it, or none where other
  // versions have shown them all. kept(): a page has come in, this run's or
  // one it waited for; what it gives are pages wanted since, taken in the
  // same start where they are this version's. under: the Dev panel row it is told under. stop: ends
  // it, its version with it
  async function takeVersion(browser, wanted, { kept = () => {}, under = log, stop = signal } = {}) {
    const mine = [], others = [];
    for (const want of wanted) {
      const under = taking.get(want.key);
      if (under) { others.push(under.then(() => kept(want))); continue; }
      mine.push(want);
    }
    const queue = [...mine], asked = new Set(wanted.map((want) => want.key));
    // The next to open
    async function draw() {
      for (;;) {
        stop.throwIfAborted();
        if (!queue.length) return null;
        const want = queue.shift();
        // Another comparison took it meanwhile
        if (taking.has(want.key) || store.get(want.key)?.html) { others.push(Promise.resolve(taking.get(want.key)).then(() => kept(want))); continue; }
        if (!await madeAlike(want)) return want;
        log.count("pages reused");
      }
    }
    const start = await draw();
    if (start) {
      const place = placeOf();
      const row = under.row(`version ${versionName(start.version)}`, { detail: start.job.title });
      let next = start, came = 0, missed = 0, database = null;
      try {
        const at = await appAt(), cold = (run) => withChangeCopy({ repo, app, out, appAt: at, ownEnv: ownEnv(), signal: stop, version: start.version, packages, lane: `opened${place}`, furnish: copied(start) ? furnishWith(start.job.journeys, { samples: !!wayNamed(start.way).rows }) : null, row, first: opensAt(start.job.address) }, run);
        const inWarm = (run) => (copied(start) ? cold(run) : warm.with({ version: start.version, signal: stop, row, first: opensAt(start.job.address) }, run)
          .catch((error) => { if (error !== NOT_WARM) throw error; return cold(run); }));
        await inWarm(async (url, folder, framework, furnished, { loose = false, doubt = () => false } = {}) => {
          // Its own database, made from this version's declarations
          // (src/demo/database.mjs): only a copy furnished for a sign-in has one
          database = furnished?.database ? `on ${furnished.database}` : furnished?.noDatabase ? `no database of its own: ${furnished.noDatabase}` : null;
          row.phase("its pages", "rows");
          const version = versionAt(url, folder, framework, furnished);
          await allEnded(Array.from({ length: Math.min(TABS, queue.length + 1) }, async () => {
            for (;;) {
              const want = next ?? await draw();
              next = null;
              if (!want) return;
              const { job, held, way } = want;
              const page = row.row(`${job.role} ${job.address}`);
              const shoot = () => capture(browser, version, { row: page, address: job.address, at: job.at, role: job.who ?? "guest", journeys: job.journeys, held, way, steps: job.steps ?? null, apart: apart(), reads: reads(), outside, base: scan()?.base ?? "", ahead: true });
              // A version's first page waits for its packages to be prepared:
              // one that ran out of time is opened again while the version
              // still runs
              let twice = false;
              const work = shoot().then(async (side) => {
                if (!side.retry || side.late || stop.aborted || !browser.isConnected()) return side;
                const next = await shoot();
                twice = side.reason === NO_DATA && next.reason === NO_DATA;
                return next;
              })
                .then(async ({ broke, late: _, ...side }) => {
                  if (stop.aborted) return;
                  if (broke && doubt()) side.retry = true;
                  // Opened with packages that may not be the ones it ran with: said with it
                  if (loose && side.html) side = { ...side, loose: true };
                  // Said on the page, and why one that didn't open may not have
                  if (!ownEnv() && !furnished) side = { ...side, noEnv: true };
                  page.phase("keeping it");
                  await keep(want, side, version, twice);
                  if (side.html) came++; else missed++;
                  log.count(side.html ? "pages kept" : "pages that didn't open");
                  page.done(side.reason ?? HOW[side.as] ?? null, side.html ? null : "warn");
                });
              taking.set(want.key, work);
              try { await work; } finally { page.done(); taking.delete(want.key); }
              // Stopped at a sign-in: the next way in is tried on this
              // version while it runs, not in a start of its own later
              for (const more of kept(want) ?? []) {
                if (more.version.key !== start.version.key || startOf(more) !== startOf(start) || asked.has(more.key)) continue;
                asked.add(more.key);
                queue.push(more);
              }
            }
          }));
        });
        row.done([start.job.title, `${came} page${came === 1 ? "" : "s"} kept`, missed && `${missed} didn't open`, database].filter(Boolean).join(" · "));
      } catch (error) {
        stop.throwIfAborted();
        // The version itself didn't start: so for each page still wanted of it
        log.count("versions that didn't start");
        row.done(`${start.job.title ? `${start.job.title} · ` : ""}${whyNot(error).reason}`, "warn");
        for (const want of [...(next ? [next] : []), ...queue]) await keep(want, { ...whyNot(error), whole: true });
      } finally { row.done(); places.delete(place); }
    }
    await Promise.all(others);
  }
  // A version run with made-up settings is a start of its own, and one with
  // sample rows another
  const copied = ({ way }) => !!wayNamed(way)?.copy, startOf = (want) => `${want.version.key}${copied(want) ? ` copy${wayNamed(want.way).rows ? " rows" : ""}` : ""}`;
  const byVersion = (wanted) => {
    const groups = new Map();
    for (const want of wanted) (groups.get(startOf(want)) ?? groups.set(startOf(want), new Map()).get(startOf(want))).set(want.key, want);
    return [...groups.values()].map((group) => [...group.values()]);
  };
  // Pairs that couldn't be compared, said so when they are opened
  const unlike = new Set();
  const outlined = ([{ html: a }, { html: b }]) => !a || !b || unlike.has(`${a} ${b}`) || store.boxes(a, b) !== null;
  // Two versions with nothing to outline, so no before and after: "same", or
  // "unsure" where a change may be in what wasn't seen (data that didn't load,
  // a part out of the picture, two that couldn't be compared). Else null
  const beyond = ([a, b]) => !!a.html && !!b.html && (a.past ?? "") !== (b.past ?? "");
  function alike([a, b]) {
    if (!a.html || !b.html) return null;
    const boxes = store.boxes(a.html, b.html);
    if (boxes?.length) return null;
    return !boxes || a.partial || b.partial || beyond([a, b]) || (a.html !== b.html && (a.cut || b.cut)) ? "unsure" : "same";
  }
  // A kept page as HTML, or null once its files are gone
  const pageOf = (hash) => store.html(hash).catch(async (error) => { if (error.code !== "ENOENT") throw error; await store.drop(hash); return null; });
  // Each page's picture once, however many comparisons it is in
  const shots = createKept(async (hash, browser) => { const html = await pageOf(hash); return html === null ? null : shotOf(typeof browser === "function" ? await browser() : browser, html); });
  async function outline(browser, [{ html: a }, { html: b }], job, under = log) {
    const row = under.row(`outlines ${job.role} ${job.address}`, { detail: job.title });
    const said = (text) => [job.title, text].filter(Boolean).join(" · ");
    try {
      const texts = await Promise.all([pageOf(a), pageOf(b)]);
      if (!texts.includes(null) && drawnAlike(...texts)) {
        await store.setBoxes(a, b, []);
        log.count("outlines without a picture");
        return row.done(said("nothing differs"));
      }
      row.phase("a picture of each side");
      let failure = null;
      const pair = await Promise.all([shots(a, browser), shots(b, browser)]).catch((error) => { failure = error; return null; });
      if (pair?.includes(null)) return row.done(said("its kept page is gone"), "warn");
      row.phase("finding what differs");
      const pixels = pair && pixelsBoth(...pair);
      if (pixels) {
        const areas = areasOf(pixels), parts = areas.length ? await Promise.all([store.parts(a), store.parts(b)]) : [null];
        const known = !parts.includes(null), groups = known ? changesBetween(...parts, { pixels, areas }) : [];
        // Nothing there is a change: an edge the browser smoothed otherwise
        if (known && !groups.length) areas.length = 0;
        await store.setBoxes(a, b, areas, groups);
        log.count("outlines");
        row.done(said(areas.length ? `${areas.length} area${areas.length === 1 ? "" : "s"} differ${areas.length === 1 ? "s" : ""}` : "nothing differs"));
      } else {
        if (browser.isConnected()) unlike.add(`${a} ${b}`);
        row.done(said(failure ? `couldn't be compared: ${whyNot(failure).reason}` : "too unlike to outline"), failure ? "warn" : null);
      }
    } finally { row.done(); }
  }

  // A page that stopped at a sign-in is opened again once one is saved (signedIn)
  function remember(job, sides) {
    if (job.who && !job.steps && sides.some((s) => s.signin)) {
      asked.set(job.key, job);
      if (asked.size > MAX_ASKED) asked.delete(asked.keys().next().value);
    } else asked.delete(job.key);
  }
  // Comparisons the person waits for, each version they need started once:
  // one opened, or those opened again after a sign-in. shown(sides): each
  // time a side of the first has come in, the other still null; installing
  // once a version's own packages are to be installed first. gone(): nobody
  // waits any more. stop: ends it, its versions with it. Comparisons ahead
  // are the walk's (walkPass)
  async function open(jobs, { shown = () => {}, gone = () => false, stop = signal } = {}) {
    const [one] = jobs;
    const row = log.row(jobs.length === 1 ? `opened ${one.role} ${one.address}` : `opened ${jobs.length} pages as ${one.role}`, { detail: one.title });
    row.phase("looking for what is kept");
    let browser = null;
    const shut = () => { browser?.close().catch(() => {}); };
    stop.addEventListener("abort", shut, { once: true });
    try {
      await prepare();
      stop.throwIfAborted();
      setup = await setupPrint(repo, app, packages, ownEnv());
      const helds = new Map(), start = new Map();
      for (const who of new Set(jobs.map((job) => job.who))) helds.set(who, await signinOf(who));
      // One that failed for a passing reason is tried once more each time
      const tries = (key) => (start.has(key) ? start.get(key) : start.set(key, (failed.get(key)?.tries ?? 0) + 1).get(key));
      const looked = () => jobs.map((job) => look(job, helds.get(job.who), tries));
      let now = looked(), installing = false;
      const need = () => now.flatMap((at) => at.need);
      const tell = () => { if (!stop.aborted) shown(look(one, helds.get(one.who), tries).sides, installing); };
      if (need().length) {
        tell();
        row.phase("waiting for its turn", "wait");
        await inTurn(gone, stop, async () => {
          row.phase("its versions", "rows");
          await judge(jobs);
          now = looked();
          installing = need().some((n) => installs(n.version));
          if (installing) { tell(); tidyLater(); }
          for (let round = 0; need().length && round < 3; round++) {
            browser ??= await launch().catch(() => null);
            if (!browser) return;
            await allEnded(byVersion(need()).map((wanted) => takeVersion(browser, wanted, { kept: () => { tell(); return looked().flatMap((at) => at.need); }, under: row, stop })));
            now = looked();
          }
        });
        stop.throwIfAborted();
        if (!browser && need().length && !gone()) { const reason = "The browser for historical pages is unavailable."; return jobs.map(() => ({ sides: [{ reason }, { reason }], boxes: null, alike: null })); }
      }
      const found = [];
      for (const [i, job] of jobs.entries()) {
        const sides = now[i].sides.map((s) => s ?? { reason: "The browser couldn’t finish opening this page.", retry: true });
        if (!outlined(sides)) {
          stop.throwIfAborted();
          browser ??= await launch().catch(() => null);
          unlike.delete(sides.map((s) => s.html).join(" "));
          row.phase("its outlines", "rows");
          if (browser) await outline(browser, sides, job, row);
        }
        remember(job, sides);
        found.push({ sides, boxes: opened(sides) === 2 ? store.boxes(sides[0].html, sides[1].html) : null, groups: opened(sides) === 2 ? store.groups(sides[0].html, sides[1].html) : null, alike: alike(sides) });
      }
      const missing = jobs.length > 1 ? [found.filter((f) => opened(f.sides) < 2 && !f.sides.some((s) => s.absent)).length].filter(Boolean).map((n) => `${n} with a side that didn't open`)
        : (found[0]?.sides ?? []).map((s, i) => (s.html || s.absent ? null : `${i ? "after" : "before"}: ${s.reason}`)).filter(Boolean);
      row.done([one.title, row.ran ? null : "both sides were kept", ...missing].filter(Boolean).join(" · "), missing.length ? "warn" : null);
      return found;
    } finally {
      stop.removeEventListener("abort", shut);
      row.done();
      await browser?.close().catch(() => {});
    }
  }
  // What the viewer is given of a rule: what it says, where it is written,
  // and on a page, its pins (change-pins.mjs) where its part is certain. Never
  // its code: nothing shows it
  const saidRule = ({ kind, about, also, file, name, before, after, plain, means, asked }) => ({ kind, ...(asked ? { asked } : {}), ...(kind === "agent" ? { about, ...(also ? { also } : {}) } : {}), file, name, before, after, ...(plain === false ? { plain } : {}), ...(means ? { means } : {}) });
  async function pinnedRules(rules, sides) {
    const kept = sides.every((s) => s.html) && rules.some((rule) => rule.match) ? await Promise.all(sides.map((s) => store.parts(s.html))) : null;
    return rules.map((rule) => {
      const pins = kept && rule.match ? pinsOf(rule.match, kept) : null;
      return { ...saidRule(rule), ...(pins ? { pins } : {}) };
    });
  }
  // What was asked of a page held against what the browser saw there, by place among the change's
  const pageHeld = async (job, sides, groups) => (opened(sides) < 2 ? job.asked : heldOnPage(job.asked, await Promise.all(sides.map(({ html }) => store.parts(html))), groups, job.steps ? null : alike(sides)));
  const wantedShown = (all) => all.map((a) => ({ ...understoodShown(a, saidRule), ...(a.k === undefined ? {} : { k: a.k }) }));
  // onPart({ viewport, before }) as a side comes in, and after both the pair
  // whole: a side the page already holds says so (shown) in place of its HTML.
  // What it found is said to every open page as well (note)
  async function body(job, given, gone, stop) {
    const onPart = given && ((part) => { if (!stop.aborted) given(part); });
    const said = {};
    let saying = Promise.resolve();
    const side = ({ html, setup: _, never: __, whole: ___, stuck, ...more }, i, page) => {
      const { rev, files } = job.versions[i];
      return { ...(page !== null ? { html: page } : html ? { reason: "The browser couldn’t finish opening this page.", retry: true } : {}), ...more, ...(stuck ? { absent: true } : {}), ...(html && !files ? { revision: rev.slice(0, 8) } : {}) };
    };
    let told = false;
    const shown = onPart && ((sides, installing = false) => {
      if (installing && !told) { told = true; saying = saying.then(() => onPart({ viewport, installing })); }
      for (const [i, now] of sides.entries()) {
        const name = i ? "after" : "before";
        if (now?.absent && !said[name]) {
          said[name] = "absent";
          saying = saying.then(() => onPart({ viewport, kind: job.kind, [name]: side(now, i, null) }));
        }
        // One that didn't open may yet open with a sign-in: told at the end
        if (!now?.html || said[name] === now.html) continue;
        said[name] = now.html;
        saying = saying.then(async () => {
          const page = await pageOf(now.html);
          if (page !== null && said[name] === now.html) onPart({ viewport, [name]: side(now, i, page) });
          else if (said[name] === now.html) delete said[name];
        }).catch(() => { delete said[name]; });
      }
    });
    for (let again = false; ; again = true) {
      const [{ sides, boxes, groups, alike }] = await open([job], { shown, gone, stop });
      await saying;
      const pages = await Promise.all(sides.map(({ html }) => (html ? pageOf(html) : null)));
      // The folder was cleared under it (a reset): taken again, once
      if (!again && sides.some(({ html }, i) => html && pages[i] === null)) continue;
      const [before, after] = sides.map((now, i) => {
        const whole = side(now, i, pages[i]);
        if (!whole.html || said[i ? "after" : "before"] !== now.html) return whole;
        const { html: _, ...rest } = whole;
        return { ...rest, shown: true };
      });
      const kind = job.kind ?? steppedKind(job, sides) ?? (boxes?.length ? "changed" : alike && job.rules.length ? "rule" : null);
      const rules = job.rules.length ? await pinnedRules(job.rules, sides) : null;
      // What the person asked for on this page, each with the lines on its part
      const lined = boxes?.length && groups?.length ? groups : null, on = job.pinned && opened(sides) === 2 ? foundOn(job.pinned, await Promise.all(sides.map(({ html }) => store.parts(html))), lined) : null;
      const asked = on && editsShown(job.pinned).map((edit, i) => ({ ...edit, found: on[i] }));
      const wants = job.asked.length ? wantedShown(await pageHeld(job, sides, lined)) : null;
      if (!gone?.()) { await noted(job, sides); say(); }
      return { viewport, before, after, boxes, ...(lined ? { groups } : {}), ...(asked ? { asked } : {}), ...(wants ? { understood: wants } : {}), ...(rules ? { rules } : {}), ...(kind ? { kind } : {}), ...(alike ? { alike } : {}) };
    }
  }

  // The two pages as pictures, and where each part of the first is on the
  // second: what the viewer turns one into the other with. null where a side
  // didn't open. The browser is started only for a picture not kept
  async function moving(job, gone, stop) {
    const [{ sides }] = await open([job], { gone, stop });
    if (opened(sides) < 2) return null;
    const hashes = sides.map((s) => s.html), parts = await Promise.all(hashes.map((hash) => store.parts(hash)));
    if (parts.includes(null)) return null;
    let coming = null;
    const shut = () => { coming?.then((browser) => browser.close()).catch(() => {}); };
    stop.addEventListener("abort", shut, { once: true });
    try {
      const pictures = await Promise.all(hashes.map((hash) => shots(hash, () => (coming ??= launch()))));
      return pictures.includes(null) ? null : { pictures: pictures.map((png) => `data:image/png;base64,${png.toString("base64")}`), moves: movesBetween(...parts) };
    } finally { stop.removeEventListener("abort", shut); shut(); }
  }

  // ---- For the coding agent's chat (src/host/shots.mjs) ----
  // The pages of a change that are kept and look different, the likeliest
  // first, each once, in the first journey that shows it so: { path, role,
  // kind, as, samples, sides: [the page before, after; null where there was
  // none] }. Opens nothing. own: how many show a difference only as the
  // person signed in, which stays in the garden. need: those not compared
  // yet, [{ path, role }]. why: what kept a version of a page from opening.
  // done: every journey has looked at the change as it is now
  async function pictured(entry, graph) {
    await prepare();
    const found = { pages: [], own: 0, need: [], why: null, done: finished.has(entry.id) && isNow(entry) };
    const versions = await versionsOf(entry.recipe), shut = versions.find((v) => v.reason);
    if (shut) return { ...found, why: shut.reason, done: true };
    const between = await pagesOf.between(versions, signal), all = everyView(graph), weight = (path) => entry.byPage?.[path]?.files?.length ?? 0;
    const paths = [...new Set([...Object.keys(entry.byPage ?? {}), ...pagesBeside(entry, graph, between)])].filter((path) => path.startsWith("/")).sort((a, b) => weight(b) - weight(a) || (a < b ? -1 : 1));
    const helds = new Map();
    for (const path of paths) {
      const there = all.filter((n) => n.path === path).map((n) => n.role), need = [];
      let page = null, own = false;
      for (const role of journeysAhead(graph)) {
        if (there.length ? !there.includes(role) : role !== "guest") continue;
        if (role !== "guest" && there.includes("guest") && likeVisitor(graph, role)) continue;
        const job = await jobOf({ entry, path, role, graph, between });
        if (job.lost) continue;
        job.noCopy = !copyAhead(graph, role);
        if (!helds.has(job.who)) helds.set(job.who, await signinOf(job.who));
        const { sides, own: signed } = look(job, helds.get(job.who), () => 0);
        if (sides.some((side) => !side) || !outlined(sides)) { need.push({ path, role }); continue; }
        const [a, b] = sides, differs = opened(sides) === 2 ? !!store.boxes(a.html, b.html)?.length : (a.absent && !!b.html) || (b.absent && !!a.html);
        if (!differs) { if (opened(sides) < 2) found.why ??= sides.find((side) => !side.html && !side.absent && !side.signin)?.reason ?? null; continue; }
        if (signed) { own = true; continue; }
        page = { path, role, kind: job.kind, as: (a.html ? a : b).as ?? null, samples: sides.some((side) => side.samples), sides: sides.map((side) => side.html ?? null) };
        break;
      }
      if (page) found.pages.push(page);
      else { found.need.push(...need); if (own) found.own++; }
    }
    return found;
  }
  // Kept pages as pictures, null for one whose files are gone. The browser is
  // started only for a picture not in hand
  async function pngsOf(hashes) {
    let coming = null;
    try { return await Promise.all(hashes.map((hash) => shots(hash, () => (coming ??= launch())))); }
    finally { await coming?.then((browser) => browser.close()).catch(() => {}); }
  }

  // ---- What was found, for every open page ----
  const standing = (job, sides) => (job.kind && (job.lost || sides.some((s) => s.html)) ? job.kind : opened(sides) === 2 ? (alike(sides) ? (job.rules.length ? "rule" : alike(sides)) : "ready") : job.who && sides.every((s) => s.html || s.signin || s.absent) ? "signin" : "none");
  // Which of a change's lines a page has: one that several say the same is one
  function linesFor(said, { id }, [a, b]) {
    const groups = store.groups(a.html, b.html) ?? [];
    if (!groups.length) return [];
    const known = said[id] ??= { lines: [], at: {} };
    return groups.map((group) => {
      const line = { name: group.name, text: inOneLine(group) }, at = known.lines.findIndex((x) => x.name === line.name && x.text === line.text);
      return at >= 0 ? at : known.lines.push(line) - 1;
    }).filter((at, i, all) => all.indexOf(at) === i);
  }
  // Where a comparison stands now that it was made. One with a side that may
  // open on another try isn't said to have none: it keeps its button
  // unseen: the changes with something on a page that is in no picture of it
  const unseen = new Set();
  const unopened = new Set(), unopenedKey = (job) => `${job.id} ${job.role} ${job.path}`;
  function leave(job) {
    unopened.add(unopenedKey(job));
    const left = (later[job.id] ??= {})[job.role] ??= [];
    if (!left.includes(job.path)) left.push(job.path);
  }
  // Steps that lead somewhere in one version alone, as the change brought it
  // or took it away: the other says what it had nothing for
  const steppedKind = (job, [a, b]) => (!job.steps ? null : a.stuck && b.html ? "new" : a.html && b.stuck ? "gone" : null);
  // The pages steps lead to are said where they show something, and nothing is
  // said of the rest: the note stands without them
  function noteFrame(job, sides) {
    const state = steppedKind(job, sides) ?? standing(job, sides);
    delete settled[job.id]?.[job.role]?.[job.path];
    delete words[job.id]?.at[job.role]?.[job.path];
    if (!["ready", "new", "gone"].includes(state)) { log.count(["same", "unsure"].includes(state) ? "steps that showed no difference" : "steps that couldn’t be played"); return; }
    ((settled[job.id] ??= {})[job.role] ??= {})[job.path] = state;
    (frames[job.id] ??= {})[job.path] = { page: job.page, said: job.said };
    const lines = state === "ready" ? linesFor(words, job, sides) : [];
    if (lines.length) (words[job.id].at[job.role] ??= {})[job.path] = lines;
  }
  function note(job, sides) {
    if (job.steps) return noteFrame(job, sides);
    if (sides.some((s) => !s.html && !s.absent && s.retry)) {
      leave(job);
      return;
    }
    unopened.delete(unopenedKey(job));
    if (beyond(sides)) unseen.add(job.id);
    const state = standing(job, sides), at = (all) => ((all[job.id] ??= {})[job.role] ??= {});
    at(settled)[job.path] = state;
    delete why[job.id]?.[job.role]?.[job.path];
    // "rule" says that it looks the same: where it wasn't seen whole, that too
    delete partly[job.id]?.[job.role]?.[job.path];
    if (state === "rule" && alike(sides) === "unsure") at(partly)[job.path] = true;
    // Left or late beforehand, and now looked at: that no longer says how it stands
    if (ahead[job.id] && ahead[job.id].state !== "done") delete ahead[job.id];
    delete words[job.id]?.at[job.role]?.[job.path];
    if (state === "none") {
      const shut = sides.find((s) => !s.html && !s.absent), reason = shut?.reason ?? "A version of this page couldn’t be opened.";
      // About the version itself, so about the change whoever looks: said once
      if (!job.lost && (shut?.never || shut?.whole)) whole[job.id] = reason; else at(why)[job.path] = reason;
    } else if (opened(sides) === 2) delete whole[job.id];
    const lines = state === "ready" ? linesFor(words, job, sides) : [];
    if (lines.length) (words[job.id].at[job.role] ??= {})[job.path] = lines;
  }
  const noteRules = (id, ruled) => {
    if (ruled.length) rules[id] = ruled.map((rule) => ({ ...saidRule(rule), pages: rule.pages })); else delete rules[id];
    const wants = rulesOf.asked(ruled);
    if (wants.length) understood[id] = wantedShown(wants); else delete understood[id];
  };
  // Of what was asked, how a page's looks came out: journey → path → its place among them → { state, … }
  async function noteHeld(job, sides, stale) {
    delete held[job.id]?.[job.role]?.[job.path];
    if (!job.asked.some((a) => a.kind === "visual")) return;
    const found = (await pageHeld(job, sides, opened(sides) === 2 ? store.groups(sides[0].html, sides[1].html) : null)).filter((a) => ["seen", "other", "same"].includes(a.state) && a.kind === "visual");
    if (found.length && !stale()) ((held[job.id] ??= {})[job.role] ??= {})[job.path] = Object.fromEntries(found.map(({ k, state, is, not, line }) => [k, { state, ...(is ? { is, not } : {}), ...(line ? { line } : {}) }]));
  }
  // How a page came out. Nothing is said of a change as it was: a branch or a
  // prompt may hold something else by the time a version in hand is through
  async function noted(job, sides, stale = job.stale) {
    if (stale()) return;
    note(job, sides);
    await noteHeld(job, sides, stale);
  }
  // Every open page hears of it, once
  let going = false;
  function say() {
    const text = JSON.stringify([going, [...planned], elsewhere || byHand || !!slow, settled, why, whole, ahead, words, rules, later, asVisitor, frames, partly, understood, held]);
    if (text === saidText) return;
    saidText = text;
    push();
  }

  // ---- The newest changes, compared before anybody opens them ----
  // One process at a time for an app
  const lock = join(dir, "index.lock");
  let holding = false;
  const unlock = async () => { if (holding) { holding = false; await rm(lock, { force: true }).catch(() => {}); } };
  async function locked() {
    const pid = Number(await readFile(lock, "utf8").catch(() => 0));
    // Held by a process that is running, unless that process began after
    // the lock was written: the garden that wrote it ended without giving it
    // back, and its number went to another process
    if (pid && pid !== process.pid && alive(pid) && !await writtenByAnother(lock, pid)) return pid;
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(lock, String(process.pid));
    holding = true;
    return false;
  }
  // What is wanted next, the run under way, and the comparisons a run has
  // looked at: one that failed isn't made again by itself
  let wanted = null, fetching = null;
  const tried = new Set();
  // Whether a journey's pages compared beforehand may run in a copy of the
  // app; a page tried without one is tried again once a copy is asked for
  function copyAhead(graph, role) {
    const who = userOf(graph, role), copies = copiesAhead();
    return !who || !copies || copies.includes(who);
  }
  const triedKey = (job) => `${job.key}${job.who && !job.noCopy ? " copy" : ""}${job.signed ?? ""}`;
  // ---- The walk: comparisons ahead by version, not by change ----
  // A block's changes in every journey are planned (itemOf), then the
  // versions they want are opened the likeliest change's first, then in the
  // history's order, newest first, each once with every page any of them
  // wants of it (walkPass, visitOne). What
  // has both its sides is outlined beside the walk and said as it comes
  // (settle). Packages a version needs are installed one at a time beside it
  // (installFor). docs/specs/2026-12-19-walk-history-design.md

  // A change in a journey, compared ahead: its pages, the first few and the
  // rest (parts), where its change stands among them (place) and how likely it
  // is to show something. open: those of the part under way not said yet;
  // pages: how many were compared; outcome, once it isn't "done"
  async function itemOf(entry, role, graph, { has, inJourney }, place, early) {
    const item = { entry, role, place, likely: likelihood(entry), began: Date.now(), parts: [[], []], part: 0, open: new Set(), settling: new Set(), pages: 0, outcome: null, ended: false, whole: false, waits: false, opens: false, shut: 0 };
    try {
      const versions = await versionsOf(entry.recipe), [between, ruled] = await Promise.all([pagesOf.between(versions, signal), rulesOf.between(entry, versions)]);
      // Of the pages no tree has today, the first few: the rest are
      // compared when they are opened
      const beside = pagesBeside(entry, graph, between).filter(inJourney), since = beside.filter((path) => !has.has(path));
      if (since.length > ASIDE) log.count("pages left: more than a few no longer in the app");
      const paths = [...new Set([
        ...Object.keys(entry.byPage ?? {}).filter((path) => path.startsWith("/") && has.has(path)),
        ...beside.filter((path) => has.has(path) || since.indexOf(path) < ASIDE), ...ruled.flatMap((rule) => rule.pages).filter((path) => has.has(path)),
      ])].sort();
      const jobs = [];
      for (const path of paths) {
        const job = await jobOf({ entry, path, role, graph, between, ruled });
        // Its pictures may yet find it an address: looked at again once they are in
        if (early && job.lost) { item.waits = true; continue; }
        job.noCopy = !copyAhead(graph, role);
        job.signed = signedFor(graph, role);
        if (!tried.has(triedKey(job))) jobs.push(job);
      }
      if (isNow(entry)) noteRules(entry.id, ruled);
      for (const job of jobs) tried.add(triedKey(job));
      // Those likeliest to show something first: a rule's, then the one
      // with the most of the change's files. The rest follow in a pass of
      // their own; where none of the first few opens they are left for a
      // click (comparisons.later). One with no address
      // starts nothing, and is said at once
      const weight = (job) => (job.lost ? 1e6 : 0) + (job.rules.length ? 1000 : 0) + (entry.byPage?.[job.path]?.files?.length ?? 0);
      jobs.sort((a, b) => weight(b) - weight(a) || (a.path < b.path ? -1 : 1));
      // A page or two over isn't worth opening both versions again for
      const lost = jobs.filter((job) => job.lost).length, first = lost + FIRST_PAGES + (jobs.length - lost > FIRST_PAGES + OVER ? 0 : OVER);
      item.parts = [jobs.slice(0, first), jobs.slice(first)];
      // Then the pages its note's steps lead to, in each journey that has the
      // one they start from
      for (const frame of await rulesOf.frames(entry)) {
        if (!inJourney(frame.page)) continue;
        const job = Object.assign(await jobOf({ entry, path: frame.path, role, graph, between, frame }), { noCopy: !copyAhead(graph, role), signed: signedFor(graph, role) });
        if (job.lost || tried.has(triedKey(job))) continue;
        tried.add(triedKey(job));
        item.parts[1].push(job);
      }
    } catch (error) {
      if (signal.aborted) throw error;
      item.outcome = { state: "failed", why: firstLine(error) };
      log.say(`${changeName(entry) || "A change"} couldn’t be compared: ${item.outcome.why}`);
    }
    return item;
  }
  // An item is done with: how it came out is said, and its change is
  // finished once every journey's is
  function conclude(item, run) {
    if (item.ended) return;
    item.ended = true;
    const { entry, role } = item, outcome = item.outcome ?? (item.pages ? { state: "done", why: null } : null);
    if (outcome && !signal.aborted && isNow(entry)) ahead[entry.id] = outcome;
    debug(`prefetch: ${entry.id} “${changeName(entry) || entry.id}” as ${role}: ${item.pages} page${item.pages === 1 ? "" : "s"}, ${secs(item.began)}, ${outcome ? `${outcome.state}${outcome.why ? ` (${outcome.why})` : ""}` : "nothing left to compare"}${outcome?.state === "done" ? ` ${JSON.stringify(settled[entry.id]?.[role] ?? {})}` : ""}`);
    // One that has changed since is looked at again as it is now
    if (item.waits) run.waits.add(entry.id);
    else if (isNow(entry)) { done.add(run.doneKey(entry.id, role)); seen.add(entry.id); }
    const left = (run.unended.get(entry.id) ?? 1) - 1;
    run.unended.set(entry.id, left);
    if (!left && !run.waits.has(entry.id) && isNow(entry)) finish(entry.id);
    say();
  }
  // A page of the item said, or given up for this run. Once none of its part
  // is left: after the first, the rest are the next pass's, whether one showed
  // something or not, so that every page of a change shown is kept before it is
  // a button (docs/specs/2026-12-24-fixed-five-design.md)
  function afterNote(item, run) {
    if (item.ended || item.open.size) return;
    const [, rest] = item.parts;
    if (item.part === 0 && rest.length) {
      // But where none of the first few opened at all: the version is as shut
      // to the rest, and each is a page to wait for
      if (!(item.shut > 1 && !item.opens)) return;
      if (isNow(item.entry)) for (const job of rest) if (!job.steps) ((later[item.entry.id] ??= {})[item.role] ??= []).push(job.path);
    }
    conclude(item, run);
  }
  // The walk's one browser, started when first wanted
  const browserOf = (run) => (run.browser?.isConnected() ? run.browser : (run.launching ??= launch().catch(() => null).then((browser) => { run.browser = browser; run.launching = null; return browser; })));
  // Both sides of a page are in: outlined beside the walk, two at a time,
  // then said
  function settle(job, sides, item, run) {
    if (item.ended || !item.open.has(job) || item.settling.has(job)) return;
    item.settling.add(job);
    if (!job.lost && !job.steps) if (opened(sides) === 2 || (job.kind && opened(sides))) item.opens = true; else item.shut++;
    const work = (async () => {
      if (!outlined(sides)) {
        const release = await run.outlines.take();
        try {
          const browser = signal.aborted ? null : await browserOf(run);
          unlike.delete(sides.map((s) => s.html).join(" "));
          if (browser && !signal.aborted) await outline(browser, sides, job);
        } finally { release(); }
      }
      if (signal.aborted || item.ended) return;
      remember(job, sides);
      await noted(job, sides, () => !isNow(item.entry));
      say();
    })().catch((error) => { if (!signal.aborted) log.say(`A page couldn’t be outlined: ${firstLine(error)}`); })
      .finally(() => { run.outlining.delete(work); item.settling.delete(job); item.open.delete(job); afterNote(item, run); });
    run.outlining.add(work);
  }
  // One visit: every page wanted of one version, under the deadline of one
  // comparison. A copy started on a set, or a version run in a folder of its
  // own, waits its turn with the installs first, outside the deadline, and a
  // copy started has the app's modules built as it starts. up(): the version
  // answers, and the turn it took is given back; kept(want): a page of it is
  // in. Gives null, "late", "no browser", or { failed: why }
  async function visitOne(version, wants, run, { up = () => {}, kept = () => {} } = {}) {
    const cold = copied(wants[0]), starts = cold || !await warm.running(version, { free: true }).catch(() => false);
    const release = starts ? await heavy.take() : null;
    const own = new AbortController(), stop = AbortSignal.any([signal, own.signal]);
    // Nobody waits for this one: twice as long as a click is given, since a
    // version of a Next app on a busy machine is only just up by then
    const timer = setTimeout(() => own.abort(), compareMs * 2);
    try {
      const browser = await browserOf(run);
      if (!browser) return "no browser";
      await inTurn(() => false, stop, async () => {
        if (starts && !cold) { await startCopy(version, stop); release(); }
        if (!cold) up();
        await takeVersion(browser, wants, { stop, kept });
      });
      stop.throwIfAborted();
      return null;
    } catch (error) {
      if (signal.aborted) throw error;
      if (own.signal.aborted) return "late";
      return { failed: firstLine(error) };
    } finally { clearTimeout(timer); release?.(); }
  }
  // A copy of the app started at a version, told in a row of its own
  async function startCopy(version, stop) {
    const row = log.row(`a copy for ${versionName(version)}`);
    try { return await warm.ready(version, stop, { build: true, row }); } finally { row.done(); }
  }
  // While one version's pages are opened, the copy not in use is started at
  // the next where that one needs a start of its own, so the walk doesn't
  // stand still for it. Only the very next: a later one's start could end
  // the copy a version before it would have used. Not while somebody waits for
  // a comparison, which may want that copy, nor after one that took too
  // long or failed (run.opens): one at a time then
  async function startNext(visit, up) {
    if (!visit || answering.size || copied(visit.wants[0]) || (visit.installs && installFailed.has(visit.version.key))) return;
    if (await warm.running(visit.version).catch(() => true)) return;
    // Not behind an install: the walk would wait for that too
    if (heavy.held) return;
    const release = await heavy.take();
    try { await startCopy(visit.version, AbortSignal.any([signal, AbortSignal.timeout(compareMs * 2)])); up(); } catch {} finally { release(); }
  }
  // Asked again with another list, stopped, or the journey's pictures are
  // being taken again: the walk ends before the next version
  function stopping(before) {
    if (!wanted && !signal.aborted && ready()) return false;
    debug(`prefetch: ended before ${before}: ${wanted ? "asked again with another list" : signal.aborted ? "stopped" : "the journey’s pictures are being taken again"}`);
    return true;
  }
  // One pass over a block: the part of each item (0 the first few pages, 1
  // the rest), every version they need opened once in the walk's order
  // (src/change-walk.mjs), up to three times for what may open another way.
  // Gives "ended" where it stopped between two versions, "slow" once LATE_RUN
  // in a row took too long, else null with every page said or given up
  async function walkPass(items, part, run) {
    const jobs = [], itemOfJob = new Map();
    for (const item of items) {
      if (item.ended) continue;
      item.part = part;
      for (const job of item.parts[part]) { item.open.add(job); jobs.push(job); itemOfJob.set(job, item); }
      item.pages += item.parts[part].length;
    }
    if (!jobs.length) return null;
    await prepare();
    signal.throwIfAborted();
    setup = await setupPrint(repo, app, packages, ownEnv());
    const helds = new Map(), takes = new Map();
    for (const who of new Set(jobs.map((job) => job.who))) helds.set(who, await signinOf(who));
    // One that failed for a passing reason is tried once more each time; one
    // whose data failed twice over, only once somebody opens it
    const tries = (key) => (failed.get(key)?.twice ? 0 : takes.has(key) ? takes.get(key) : takes.set(key, (failed.get(key)?.tries ?? 0) + 1).get(key));
    await judge(jobs);
    const live = (job) => { const item = itemOfJob.get(job); return !item.ended && item.open.has(job) && !item.settling.has(job); };
    // What a page still needs; one with both sides is settled
    const needOf = (job) => {
      const { sides, need } = look(job, helds.get(job.who), tries);
      if (!need.length) settle(job, sides.map((s) => s ?? { reason: "The browser couldn’t finish opening this page.", retry: true }), itemOfJob.get(job), run);
      return need;
    };
    // A page that wants a version whose whole workspace would be installed is
    // left until somebody opens it: the walk never installs one
    for (const job of jobs) if (look(job, helds.get(job.who), tries).need.some((n) => wholly(n.version))) {
      const item = itemOfJob.get(job);
      if (isNow(item.entry)) leave(job);
      item.open.delete(job);
      afterNote(item, run);
    }
    // The rounds that have ended: what they had still to install isn't begun
    const over = new Set();
    let current = null;
    try {
      for (let round = 0; round < 3; round++) {
        const wants = jobs.filter(live).flatMap(needOf);
        if (!wants.length) break;
        const queue = current = walkOrder(visitsOf(wants, { startOf, at: (job) => itemOfJob.get(job), installs }));
        // Their packages installed one at a time beside the walk, the
        // likeliest first, once the walk has a copy running (the copy's start
        // goes before them) or has nothing else to visit; a version waiting
        // on its set is walked once it is. Where every one left needs its
        // own, each waits for the one before it to be up (mayInstall)
        const sets = new Set(), up = new Set(), toInstall = installOrder(queue);
        let installing = false, starts = null;
        const install = async () => {
          if (installing) return;
          installing = true;
          for (const [i, visit] of toInstall.entries()) {
            while (!over.has(queue) && !mayInstall(i, toInstall, { queue, up })) await pause(50);
            if (over.has(queue)) return;
            await installFor(visit.version);
            sets.add(visit.start);
            startSoon();
          }
        };
        // The next version started beside the pages of the one being opened
        // (starts: those under way, null between two visits)
        const startSoon = () => {
          const after = starts && run.opens ? nextVisit(queue, sets) : -1;
          if (after < 0) return;
          const next = queue[after];
          starts.push(startNext(next, () => up.add(next.start)));
        };
        if (run.copyUp) install();
        while (queue.length) {
          // A comparison somebody waits for goes first
          while (answering.size && !signal.aborted) await pause(200);
          if (stopping(`version ${versionName(queue[0].version)}`)) return "ended";
          const at = nextVisit(queue, sets);
          if (at < 0) { install(); const [soonest] = installOrder(queue); await installFor(soonest.version); sets.add(soonest.start); continue; }
          const [visit] = queue.splice(at, 1), these = visit.wants.filter((want) => want.jobs.some(live));
          if (!these.length) { up.add(visit.start); continue; }
          // Its packages couldn't be installed: said for each page, nothing started
          const unmade = visit.installs && installFailed.get(visit.version.key);
          if (unmade) {
            up.add(visit.start);
            for (const want of these) await keep(want, { ...whyNot(unmade), whole: true });
            for (const job of visit.jobs) if (live(job)) needOf(job);
            continue;
          }
          await lanesRest([...visit.jobs].some((job) => job.id === run.first));
          if (stopping(`version ${versionName(visit.version)}`)) return "ended";
          starts = [];
          startSoon();
          const began = Date.now(), how = await visitOne(visit.version, these, run, {
            up: () => { up.add(visit.start); if (visit.installs) { run.copyUp = true; install(); } },
            // A page with both its sides is said now, not once the version's
            // last page is in
            kept: (want) => want.jobs.filter(live).flatMap(needOf).map((need) => ({ ...need, jobs: [need.job] })),
          });
          debug(`visited ${versionName(visit.version)}: ${these.length} pages, ${secs(began)}${visit.installs ? ", its own packages" : ""}`);
          const under = starts;
          starts = null;
          await Promise.all(under);
          up.add(visit.start);
          run.opens = how === null;
          run.copyUp = true;
          install();
          const served = [...new Set([...visit.jobs].map((job) => itemOfJob.get(job)))].filter((item) => !item.ended);
          if (how === "late" || how?.failed) {
            for (const item of served) {
              item.outcome = how === "late" ? { state: "late", why: LATE } : { state: "failed", why: how.failed };
              log.say(how === "late" ? `${changeName(item.entry) || "A change"} took too long to compare: it is compared when it is opened.` : `${changeName(item.entry) || "A change"} couldn’t be compared: ${how.failed}`);
              conclude(item, run);
            }
            run.lateRun = how === "late" ? run.lateRun + 1 : 0;
            if (run.lateRun < LATE_RUN) continue;
            slow = changeName(served[0]?.entry) || "A change";
            debug(`prefetch: ended at version ${versionName(visit.version)}, ${LATE_RUN} in a row that took too long`);
            return "slow";
          }
          run.lateRun = 0;
          if (how === "no browser") {
            const reason = "The browser for historical pages is unavailable.";
            for (const job of jobs.filter(live)) settle(job, [{ reason }, { reason }], itemOfJob.get(job), run);
            return null;
          }
          for (const job of visit.jobs) if (live(job)) needOf(job);
        }
        over.add(queue);
      }
      // What still needs a side is given up for this run: it is compared
      // when it is opened
      for (const job of jobs.filter(live)) { const item = itemOfJob.get(job); if (isNow(item.entry)) leave(job); item.open.delete(job); afterNote(item, run); }
      return null;
    } finally {
      over.add(current);
      // Each pass ends with its pages said: the next decides by them
      while (run.outlining.size) await Promise.allSettled([...run.outlining]);
    }
  }
  // The packages of versions to be walked, installed one at a time beside
  // the walk from their package files alone (the warm copies' ahead), kept for
  // the copy that wants them. An install and a copy started on a set take
  // turns (heavy). One that couldn't be installed is said for its pages
  // (installFailed), and its version isn't started
  const heavy = createGate(), installed = new Map(), installFailed = new Map();
  let installing = Promise.resolve();
  function installFor(version) {
    if (!version?.rev) return Promise.resolve();
    if (!installed.has(version.key)) {
      const ran = installing.then(async () => {
        if (closed || signal.aborted) return;
        const release = await heavy.take();
        const row = log.row(`packages for ${versionName(version)}`), began = Date.now();
        row.phase("installing its packages");
        try { await warm.ahead(version, signal, { strict: true }); } catch (error) { if (!signal.aborted) installFailed.set(version.key, error); } finally { row.done(); release(); }
        debug(`installed for ${versionName(version)}: ${secs(began)}`);
      }).catch(() => {});
      installing = ran;
      installed.set(version.key, ran);
    }
    return installed.get(version.key);
  }
  // Settles once no journey's pictures are being taken or owed, or after
  // lanesMs: a version started beside them takes the machine from both. The
  // newest change (first) is the one a person looks at first, so it waits
  // only while the app isn't answering: it is compared once Visitor's
  // pictures are in, beside the next journey's
  async function lanesRest(first = false) {
    const held = first ? away : () => away() || busy();
    if (!held()) return;
    const began = Date.now();
    debug(away() ? "prefetch: waiting while the app isn’t answering" : "prefetch: waiting while a journey’s pictures are taken");
    while (held() && !signal.aborted && Date.now() - began < lanesMs) await pause(250);
    debug(`prefetch: waited ${secs(began)} for the pictures${held() ? ", still being taken: going on" : ""}`);
  }
  // The change that took too long in the run under way, which ended it
  let slow = null;
  // A comparison a person opened ended in Try again not long ago: what its
  // version had built by then (change-copy.mjs) is kept for that next try
  let lateAt = 0;
  const mayRetry = () => Date.now() - lateAt < 10 * 60_000 || [...failed.values()].some((miss) => miss.side?.retry);
  // The changes the list waits on (planned): those the host shows, newest first, and
  // those asked for since. A change leaves it once every journey has
  // looked at it, whatever came of that, or once it can't be compared at all.
  // done: "<change> <journey>" looked at in this folder's life.
  // byHand: the garden takes no pictures, so it compares nothing beforehand
  let planned = new Set(), elsewhere = false, byHand = false;
  // seen: the changes some journey has looked at, however it was then
  const done = new Set(), seen = new Set();
  // A commit that only reformats code, read once: id → whether it does
  const reformatted = new Map();
  function formattingOf(entry) {
    if (!entry?.recipe?.commit) return Promise.resolve(false);
    if (!reformatted.has(entry.id)) reformatted.set(entry.id, versionsOf(entry.recipe).then(([before, after]) => formattingOnly(repo, { before, after }, drawnFrom(entry))).catch(() => false));
    return reformatted.get(entry.id);
  }
  // The changes the host shows have these ids, before anything is compared:
  // the list holds one on its way from the first moment (src/host/stops.mjs)
  function plan(ids) {
    if (byHand || elsewhere) return;
    const next = new Set([...new Set(ids ?? [])].filter((id) => !finished.has(id)));
    if ([...next].join() === [...planned].join()) return;
    planned = next;
    say();
  }
  // Nothing beforehand: the garden takes no pictures (VIBEGARDEN_PICTURES=0,
  // no browser), so Visitor's never come. Every
  // page is a button, compared as it is opened
  function onlyAsOpened() {
    if (byHand) return;
    byHand = true;
    planned.clear();
    say();
  }
  // Before any comparison is asked for (ids, newest first): copies of the app
  // started at the two sides of the newest change that has them, with its
  // modules built, so one opened then takes the time its pages take; then
  // the packages of every version of those changes installed, one at a time, so
  // a version with other packages takes the time its dev server takes to
  // start. Packages copied rather than linked from a store (any manager but
  // pnpm) take room: two sets of those at most
  let warming = null;
  function warmUp(ids) {
    if (warming || closed || !ids?.length) return warming;
    const sidesOf = async (id) => {
      const change = await listedOf(id).catch(() => null);
      return change?.recipe ? Object.values(await comparisonVersions(repo, change.recipe).catch(() => ({}))).filter((v) => v?.rev) : [];
    };
    warming = (async () => {
      for (const id of ids.slice(0, 3)) {
        const sides = await sidesOf(id);
        if (!sides.length) continue;
        // One whose packages couldn't be had: the next
        const ran = await Promise.all(sides.map((v) => warm.ready(v, signal, { build: true }).catch(() => false)));
        if (ran.every(Boolean)) break;
      }
      let copied = 0;
      for (const id of ids) {
        for (const version of await sidesOf(id)) {
          if (closed || signal.aborted) return;
          const manager = await warm.ahead(version, signal).catch(() => null);
          if (manager && manager !== "pnpm" && ++copied >= 2) return;
        }
      }
    })().catch(() => {});
    return warming;
  }
  // Whether all a change does shows only once somebody touches the page (a
  // colour under the pointer, a transition), as its code reads: no reason to
  // say it shows nothing, but one to look at its neighbour first
  const stills = new Map();
  function still(entry) {
    if (!entry?.recipe?.commit) return Promise.resolve(false);
    if (!stills.has(entry.id)) stills.set(entry.id, versionsOf(entry.recipe).then(([before, after]) => formattingOnly(repo, { before, after }, drawnFrom(entry), { rest: true })).catch(() => false));
    return stills.get(entry.id);
  }
  // How much of what is drawn each of these changes' code changed
  // (change-formatting.mjs); one that is no commit, nothing known
  const drawn = (entries) => drawnBy(repo, entries.map((entry) => ({ commit: entry.recipe?.commit, paths: entry.recipe?.commit ? drawnFrom(entry) : [] }))).catch(() => []);
  // A version's app, for the pictures of its tree: the copy a comparison left
  // running at it. NOT_WARM, before run, where none can show it
  const serve = (version, stop, run) => warm.with({ version, signal: AbortSignal.any([signal, stop]), long: true }, run);
  // Nothing more is asked for: what Vite and Next prepared of the versions goes.
  // Not where a comparison goes on, or may be tried again on it
  async function tidy() {
    await fetching;
    if (!closed && !fetching && !answering.size && !mayRetry()) await clearPrepared(out);
  }
  // Changes finished with: every journey has looked, or there is nothing to compare
  const finished = new Set();
  const finish = (id) => { finished.add(id); planned.delete(id); for (const go of looking.get(id) ?? []) go(true); looking.delete(id); };
  // Who waits for a change to be looked at (looked)
  const looking = new Map();
  // Settles once every journey has looked at a change asked for, or the run
  // that was to look ended without: whether they have
  function looked(id) {
    if (!fetching) return Promise.resolve(finished.has(id));
    return new Promise((go) => looking.set(id, [...(looking.get(id) ?? []), go]));
  }
  // What each change held when it was last asked for. A prompt is listed as
  // soon as it is typed, with nothing to compare, and gains its edits while
  // the turn runs: what was said of it as it stood is taken back, and it is
  // looked at again
  const heldAs = new Map(), holds = (entry) => digest([entry.recipe ?? null, entry.notes ?? null]);
  const isNow = (entry) => !heldAs.has(entry.id) || heldAs.get(entry.id) === holds(entry);
  function lookAgain(changes) {
    for (const entry of changes ?? []) {
      // A prompt gains edits while its turn runs; what isn't committed yet
      // changes with every save, and a branch with every commit
      if (!["prompt", "working", "branch"].includes(entry.kind)) continue;
      const was = heldAs.get(entry.id), now = holds(entry);
      heldAs.set(entry.id, now);
      if (was === undefined || was === now) continue;
      finished.delete(entry.id);
      for (const kept of [ruleRead, reformatted, stills]) kept.delete(entry.id);
      for (const keys of [done, unopened]) for (const key of keys) if (key.startsWith(`${entry.id} `)) keys.delete(key);
      for (const said of [settled, why, whole, ahead, words, rules, later, frames, partly, understood, held]) delete said[entry.id];
    }
  }
  // The changes asked for (ids), a block at a time: each block's changes planned in every journey, then walked by version
  // (walkPass), each change's first few pages and then the rest of those where
  // none showed something. A version that
  // needs packages of its own is walked once they are installed beside the
  // walk. LATE_RUN versions in a row that take too long end it. early: the
  // journeys' pictures aren't in, so a page with no address yet waits for them
  async function aheadAll({ graph, changes, ids, role: asked, roles: chosen, full, early = false }) {
    const all = graph.roles ?? [], order = journeyOrder(all).map((r) => r.name);
    const first = order.includes(asked) ? asked : order[0];
    const roles = chosen ? [first, ...order.filter((name) => name !== first && chosen.includes(name))] : [first];
    if (!first) return;
    const pages = everyView(graph), every = new Set(pages.map((n) => n.path));
    const accounts = new Set(all.filter((r) => r.kind !== "context").map((r) => r.name));
    // One that opens pages as a visitor does: only those Visitor doesn't have
    const visitor = new Set(pages.filter((n) => n.role === "guest").map((n) => n.path));
    const alike = new Set(roles.filter((role) => role !== "guest" && likeVisitor(graph, role)));
    asVisitor = [...alike].sort();
    const journey = (role) => {
      const has = new Set(pages.filter((n) => n.role === role && !(alike.has(role) && visitor.has(n.path))).map((n) => n.path));
      // One no longer in the app was in the journeys its address says (graph.mjs)
      const inJourney = (path) => (every.has(path) ? has.has(path) : alike.has(role) ? role === areaOf(path) : !areaOf(path) || !accounts.has(areaOf(path)) || role === areaOf(path));
      return { has, inJourney };
    };
    // Not the whole history: only a commit's recipe is to be trusted
    const usable = (entry) => !!entry?.recipe && (full || !!entry.recipe.commit);
    const listed = new Map((changes ?? []).map((entry) => [entry.id, entry]));
    // What a journey has looked at, and how: a signed-in one looks again once
    // a copy is asked for it, a real sign-in is saved, a page of the change
    // gets an address, or a journey joins the tree
    const known = new Set(addressesIn(graph)), addressed = (id) => { const at = Object.keys(listed.get(id)?.byPage ?? {}).filter((path) => known.has(path)); return at.length ? ` at ${at.sort().join(" ")}` : ""; };
    const doneKey = (id, role) => `${id} ${role}${userOf(graph, role) && copyAhead(graph, role) ? " copy" : ""}${alike.has(role) ? " as visitor" : ""}${signedFor(graph, role)}${addressed(id)}`;
    // A change the others have looked at is looked at again for a journey
    // that hasn't yet, or not with a copy it now has
    const asks = [...new Set(ids)];
    for (const id of asks) {
      if (!finished.has(id) || !seen.has(id) || roles.every((role) => done.has(doneKey(id, role)))) continue;
      finished.delete(id);
      planned.add(id);
    }
    const picked = [], place = new Map(asks.map((id, i) => [id, i]));
    // Each one's entry, and whether it only reformats code, read a few at a
    // time: one after another, each waits for every git process before it
    const open = asks.filter((id) => !finished.has(id));
    const read = new Map(await inTurns(open, PICKING, async (id) => {
      const entry = listed.get(id) ?? await find(id).catch(() => null);
      return [id, { entry, reformats: !!entry && isNow(entry) && !undrawn(entry) && usable(entry) && await formattingOf(entry) }];
    }));
    for (const id of open) {
      if (finished.has(id)) continue;
      const { entry, reformats } = read.get(id);
      // It has changed since this list: the next run has it as it is
      if (entry && !isNow(entry)) continue;
      // Nothing it changed is drawn, or it only reformats code: no version started
      if (entry && undrawn(entry)) finish(id);
      else if (usable(entry) && reformats) { debug(`prefetch: ${id} “${changeName(entry) || id}” only reformats code: nothing compared`); finish(id); }
      else if (usable(entry)) picked.push(entry);
      // A prompt's waits for the whole history; one with no version, or
      // gone from the history, has nothing to compare
      else if (full || (entry && !entry.recipe)) finish(id);
    }
    // Block by block, and in a block those most
    // likely to show something first: the list fills in where something is
    const rank = (entry) => [Math.floor(place.get(entry.id) / BLOCK), likelihood(entry), place.get(entry.id)];
    picked.sort((a, b) => { const [x, y] = [rank(a), rank(b)]; return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
    say();
    debug(`prefetch: as ${roles.join(", ")}; picked ${picked.length} of ${(changes ?? []).length} changes${picked.length ? ` (${picked.map((entry) => entry.id).join(", ")})` : ""}`);
    rulesAhead(picked);
    const blocks = [];
    for (const entry of picked) (blocks[rank(entry)[0]] ??= []).push(entry);
    const run = { browser: null, launching: null, copyUp: false, opens: false, lateRun: 0, outlining: new Set(), outlines: createGate(2), first: picked[0]?.id ?? null, unended: new Map(), waits: new Set(), doneKey };
    try {
      for (const block of blocks.filter(Boolean)) {
        // A comparison somebody waits for goes first
        while (answering.size && !signal.aborted) await pause(200);
        if (stopping(block[0].id)) return;
        // Planned a few at a time
        const pairs = block.flatMap((entry) => roles.filter((role) => !done.has(doneKey(entry.id, role))).map((role) => [entry, role]));
        const items = await inTurns(pairs, PLANNING, ([entry, role]) => itemOf(entry, role, graph, journey(role), place.get(entry.id), early));
        for (const item of items) run.unended.set(item.entry.id, (run.unended.get(item.entry.id) ?? 0) + 1);
        // Nothing to compare, or it couldn't be planned: said at once
        for (const item of items) if (item.outcome || !item.parts[0].length) conclude(item, run);
        say();
        try {
          for (const part of [0, 1]) if (await walkPass(items, part, run)) return;
        } finally {
          // The pages of one a run ended before are looked at by the next
          for (const item of items) if (!item.ended) for (const job of item.parts.flat()) tried.delete(triedKey(job));
        }
      }
    } finally {
      while (run.outlining.size) await Promise.allSettled([...run.outlining]);
      const browser = run.browser ?? await run.launching;
      await browser?.close().catch(() => {});
    }
    return "done";
  }
  // The rules of every picked change read in the background, newest block
  // first, with no version started: a change whose rules changed is listed
  // before its turn to be compared comes. A run asked again starts over
  let ruling = Promise.resolve(), ruleRun = 0;
  const ruleRead = new Set();
  function rulesAhead(entries) {
    const run = ++ruleRun;
    ruling = ruling.then(async () => {
      for (const entry of entries) {
        if (run !== ruleRun || closed || signal.aborted) return;
        if (ruleRead.has(entry.id)) continue;
        const ruled = await versionsOf(entry.recipe).then((versions) => rulesOf.between(entry, versions)).catch(() => null);
        if (run !== ruleRun || closed || signal.aborted) return;
        ruleRead.add(entry.id);
        if (ruled?.length && isNow(entry)) { noteRules(entry.id, ruled); say(); }
      }
    }).catch(() => {});
  }
  // The rules of changes nothing is compared of beforehand, as a garden that
  // takes no pictures has: git and the code alone say them
  async function readRules(entries) {
    await prepare();
    if (closed) return;
    lookAgain(entries);
    rulesAhead(entries.filter((entry) => entry.recipe));
  }
  // What the code alone says of a change that isn't listed
  // (docs/specs/2027-01-01-logic-for-all-design.md): its lines, those of who
  // gets in first; null where it couldn't be read. The agent's own lines are
  // left to its card, which says whose word they are
  async function logicOf(entry) {
    if (closed || !entry?.recipe) return [];
    try {
      await prepare();
      const ruled = await rulesOf.between(entry, await versionsOf(entry.recipe));
      const lines = ruled.filter((rule) => rule.kind !== "agent" && !rule.also && !["sql-unread", "sql-missing"].includes(rule.kind))
        .map(({ kind, name, before, after, plain }) => ({ kind, name, before, after, ...(plain === false ? { plain } : {}) }));
      return whoFirst(ruled, lines);
    } catch { return null; }
  }
  // What the list shows of a change: a prompt always, a commit with a page
  // that opens or a rule it changed (src/viewer/ready.js)
  const SHOWS = ["ready", "rule", "new", "gone"];
  const shows = (entry) => entry.kind === "prompt" || !!rules[entry.id]?.length || Object.values(settled[entry.id] ?? {}).some((at) => Object.values(at).some((state) => SHOWS.includes(state)));
  // Whether a change that has been looked at came to nothing a person sees: it
  // only reformats code, or every page of it looks the same. Not one whose
  // versions couldn't be opened, now or for good
  function unmoved(entry) {
    if (!finished.has(entry.id) || shows(entry) || unseen.has(entry.id) || whole[entry.id] || ["late", "failed"].includes(ahead[entry.id]?.state)) return false;
    const states = Object.values(settled[entry.id] ?? {}).flatMap((at) => Object.values(at));
    return states.every((state) => ["same", "unsure"].includes(state)) && ![...unopened].some((key) => key.startsWith(`${entry.id} `));
  }
  // graph: the tree. changes: the whole history in hand, newest first. ids:
  // those to compare, all of them where none are named. early: before the journeys' pictures are in. role:
  // the journey, the first in order where the tree has no such. full: whether
  // that is the whole history. Does nothing until ready(), and where another
  // process holds this app's comparisons. Asked again while it runs, it goes
  // on with the new list after the change in hand. It always ends
  // roles: the journeys to compare in, after role, those of the tree in their
  // order (all of them, where the host passes them); without it role alone.
  function prefetch({ graph, changes, ids = null, role = "guest", roles = null, full = false, early = false } = {}) {
    ids ??= (changes ?? []).map((entry) => entry.id);
    if (closed || clearing || !graph || !ready()) return fetching ?? Promise.resolve();
    lookAgain(changes);
    if (!byHand) for (const id of ids) if (!finished.has(id)) planned.add(id);
    wanted = { graph, changes, ids, role, roles, full, early };
    fetching ??= (async () => {
      await prepare();
      await store.load({ again: true });
      const other = await locked();
      if (other) { wanted = null; elsewhere = true; planned.clear(); say(); debug(`prefetch: process ${other} holds this app’s comparisons`); log.say(`Process ${other} compares this app’s newest changes: here a page is compared when it is opened.`); return; }
      elsewhere = false;
      // Not while the app is away, its journeys' pictures put off
      await lanesRest(true);
      if (signal.aborted) { await unlock(); return; }
      slow = null;
      going = true;
      say();
      log.say("Comparing the changes shown.");
      try {
        while (wanted && !signal.aborted) {
          const now = wanted;
          wanted = null;
          slow = null;
          await aheadAll(now);
        }
        if (slow && !signal.aborted) { planned.clear(); say(); }
        if (!signal.aborted) log.say(slow ? "Three changes in a row took too long to compare, so the garden stopped comparing ahead. The rest are compared when they are opened." : "The changes shown are compared. Any other is compared when it is opened.");
      } finally {
        going = false;
        await unlock();
      }
    })().catch((error) => { if (!signal.aborted) log.say(`Stopped: ${firstLine(error)}`); }).finally(() => {
      // One asked for as this ended
      const next = wanted;
      [fetching, wanted] = [null, null];
      if (!signal.aborted) say();
      if (next && !signal.aborted) prefetch(next);
      if (fetching) return;
      const waiting = [...looking];
      looking.clear();
      for (const [id, all] of waiting) for (const go of all) go(finished.has(id));
    });
    return fetching;
  }

  // ---- A sign-in saved, or a demo login made ----
  // The garden's own, this browser's, a terminal's: those the person had
  // opened are opened again, and what each now shows is said
  let pending = new Map(), reopened = null;
  async function reopen() {
    const all = new Map(pending), done = [];
    const shown = ({ id, path, role }) => ({ id, path, role });
    const say = () => { reopening = { done: done.length, total: all.size, opened: done.map(shown), waiting: [...all.values()].filter((j) => !done.includes(j)).map(shown) }; push(); };
    say();
    while (pending.size && !signal.aborted) {
      const [key, job] = pending.entries().next().value;
      pending.delete(key);
      all.set(key, job);
      const [found] = await open([job]).catch(() => []);
      if (found && !signal.aborted) await noted(job, found.sides);
      done.push(job);
      say();
    }
  }
  async function signedIn() {
    await clearing;
    await prepare();
    for (const job of [...asked.values()]) {
      const held = await signinOf(job.who);
      if (look(job, held, () => 0).need.length) pending.set(job.key, job);
    }
    if (!pending.size || reopened) return reopened;
    reopened = reopen().finally(() => { reopened = null; reopening = null; });
    return reopened;
  }

  // Runs clear(), which removes the output folder, with nothing here at work
  // in it: the comparisons under way stop first, their servers ended. Those
  // made beforehand are asked for again by whoever cleared
  async function clearWith(clear) {
    let freed;
    clearing = new Promise((free) => { freed = free; });
    try {
      controller.abort();
      pending.clear();
      asked.clear();
      wanted = null;
      while (fetching || reopened || answering.size) await Promise.allSettled([fetching, reopened, ...answering]);
      wanted = null;
      await Promise.all([installing, ruling]);
      await warm.close();
      warm = createWarmCopies({ repo, app, out, taken: (path) => isTaken(scan(), path), packages, appAt, lanes, ownEnv });
      warming = null;
      return await clear();
    } finally {
      // Nothing remembered outlives it
      for (const kept of [failed, unlike, tried, ruleRead, installed, installFailed]) kept.clear();
      pagesOf.clear();
      outside = createOutside();
      [settled, why, whole, ahead, words, rules, later, frames, partly, understood, held] = [{}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}];
      for (const kept of [done, seen, finished, planned, unopened]) kept.clear();
      await store.load({ again: true });
      if (!closed) ({ signal } = controller = new AbortController());
      clearing = null;
      freed();
      if (!closed) say();
    }
  }

  // The change a comparison is asked of, as the history lists it: from what
  // is in hand where that can be trusted, else from the whole, waited for
  async function listedOf(id) {
    // The branch stands beside the list
    if (String(id).startsWith("branch:")) { const { branch } = soFar() ?? {}; return branch?.id === id ? branch : null; }
    const held = soFar(), known = held?.changes?.find((change) => change.id === id);
    if (held?.full || known?.recipe?.commit) return known ?? null;
    return (await history())?.changes.find((change) => change.id === id) ?? null;
  }
  // Settles once work has ended, or after ms
  const within = (work, ms) => new Promise((done) => {
    const timer = setTimeout(done, ms);
    work.then(() => {}, () => {}).then(() => { clearTimeout(timer); done(); });
  });
  let closing = null;

  return {
    token, signedIn, prefetch, looked, pictured, pngsOf, alike: unmoved, plan, onlyAsOpened, warmUp, readRules, logicOf, still, drawn, serve, tidy, clearWith,
    // The comparisons being opened again after a sign-in, or null: { done, total, opened, waiting }
    get state() { return reopening; },
    // What has been found of each comparison looked at (pages, why, words,
    // rules), and whether the newest changes are being compared now (going).
    // whole, a change's reason whoever looks, and prefetch, how each change
    // compared beforehand came out, are there once they say something
    // planned: the changes still to be looked at beforehand, newest first,
    // which the list shows as on their way. asOpened: nothing is compared
    // beforehand here (another process holds this app's comparisons, or the
    // machine couldn't keep up): a page is compared as it is opened
    get comparisons() { return { going, pages: settled, why, ...(planned.size ? { planned: [...planned] } : {}), ...(elsewhere || byHand || slow ? { asOpened: true } : {}), ...(Object.keys(whole).length ? { whole } : {}), ...(Object.keys(ahead).length ? { prefetch: ahead } : {}), ...(asVisitor.length ? { asVisitor } : {}), ...(Object.keys(later).length ? { later } : {}), ...(Object.keys(frames).length ? { frames } : {}), ...(Object.keys(partly).length ? { partly } : {}), ...(Object.keys(understood).length ? { understood, held } : {}), words, rules }; },
    // Settles once all that was under way has ended, its versions with it
    close() {
      closing ??= (async () => {
        closed = true;
        wanted = null;
        controller.abort();
        clearTimeout(idle);
        for (const go of asking.splice(0)) go();
        while (fetching || reopened || answering.size) await Promise.allSettled([fetching, reopened, ...answering]);
        await Promise.all([installing, ruling]);
        await unlock();
        await warm.close();
        await packages?.clear().catch(() => {});
      })();
      return closing;
    },
    // One comparison, made as it is asked for: it never waits for the
    // garden's pictures, and it ends by its deadline, with a side that says
    // so and may be tried again
    async compare({ header, search, graph, onPart, gone }) {
      if (header !== token) return { status: 403, body: {} };
      const id = search.get("id"), path = search.get("path"), role = search.get("role");
      if (!path?.startsWith("/") || /^\/[\\/]/.test(path)) return { status: 404, body: {} };
      const own = new AbortController(), over = Symbol("over"), asked = Date.now();
      // Each step of one a person opened, with VIBEGARDEN_DEBUG, as the newest changes' are
      const told = (what) => debug(`opened: ${id} ${path} as ${role}: ${what}, ${secs(asked)}`);
      let timer = null, begun = false;
      // The sides the page was given as they came in: what it holds at the deadline
      const came = {}, heard = onPart && ((part) => {
        for (const name of ["before", "after"]) if (part?.[name]?.html && !came[name]) { came[name] = true; told(`${name} is in`); }
        if (part?.installing) told("installing a version’s packages");
        onPart(part);
      });
      const late = new Promise((end) => { timer = setTimeout(() => end(over), compareMs); });
      const whole = (async () => {
        const listed = await listedOf(id), has = (change) => Object.hasOwn(change?.byPage ?? {}, path);
        const inside = has(listed) ? null : await find(id), entry = has(inside) ? inside : listed;
        if (!entry) return { status: 404, body: {} };
        await clearing;
        if (own.signal.aborted) return null;
        const stop = AbortSignal.any([signal, own.signal]);
        const answer = (async () => {
          await prepare();
          const versions = await versionsOf(entry.recipe), [between, ruled] = await Promise.all([pagesOf.between(versions, signal), rulesOf.between(entry, versions)]);
          const frame = isFrame(path) ? (await rulesOf.frames(entry)).find((one) => one.path === path) : null;
          if (!frame && !has(entry) && !ruled.some((rule) => rule.pages.includes(path)) && !pagesBeside(entry, graph, between).includes(path)) return null;
          const job = await jobOf({ entry, path, role, graph, between, ruled, frame });
          // A page's own commit says no rule of the change: its rules are the list's
          if (entry !== inside) noteRules(entry.id, ruled);
          return search.has("moving") ? moving(job, gone, stop) : body(job, heard, gone, stop);
        })();
        begun = true;
        answering.add(answer);
        try { const body = await answer; return body ? { status: 200, body } : { status: 404, body: {} }; } finally { answering.delete(answer); }
      })();
      whole.catch(() => {});
      try {
        const first = await Promise.race([whole, late]);
        if (first !== over) { told(first?.status === 200 ? `answered${["before", "after"].map((name) => (first.body?.[name]?.reason ? `, ${name}: ${first.body[name].reason}` : "")).join("")}` : `answered ${first?.status ?? "nothing"}`); return first; }
      } finally { clearTimeout(timer); }
      told(`ran out of its ${Math.round(compareMs / 1000)} s${came.before || came.after ? `, with ${came.before ? "before" : "after"} in` : ""}`);
      // Its version is ended, and it is not remembered: the next try may open
      own.abort();
      lateAt = Date.now();
      if (begun) await within(whole, ENDING);
      // A side that came in stays on the page; the other says it took too long
      const some = came.before || came.after, side = (name) => (came[name] ? { shown: true } : { reason: some ? LATE_ONE : LATE, retry: true });
      return { status: 200, body: { viewport, before: side("before"), after: side("after"), boxes: null } };
    },
  };
}
