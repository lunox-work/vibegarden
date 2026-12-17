// The visual history: a page before and after a change. Each side is a page of
// one version of the app: the version started from its own worktree
// (change-copy.mjs), the page opened and frozen (change-capture.mjs), and
// what it showed kept (change-store.mjs). The index takes in the background every comparison both
// of whose versions can be opened here (change-fit.mjs): those of the newest
// changes while the tree still gets its leaves, then the rest, a few versions
// at a time, those on the person's screen first, and none that another version
// shows from the same files (change-files.mjs). One the person opens is taken
// at once, by the same code. A page that is new or gone with the change is
// told from the routes of both versions (change-routes.mjs) and opened in the
// one that has it. The rules a change made another are read from the code of
// both (change-code.mjs), and a page one is on is opened though it looks alike.
// What the code did, not how it looks, is logic-history.mjs.
//
// A signed-in user's page opens with a demo login first (src/demo/), in the
// way that opened it for the garden, then in others; both sides in the same
// way, so what differs is the change and not how it was opened. Where a
// version stops at a sign-in all the same, both sides are opened again with
// the one saved for that user. With none saved,
// or one that doesn't get in, the page offers Sign in, and once a sign-in is
// saved (signedIn) every comparison stopped so is opened again, those the
// person had opened first. A visitor sent to sign in is the app as built.
// Specs: docs/specs/2026-12-15-changed-page-comparison-design.md,
// docs/specs/2026-12-16-history-index-design.md,
// docs/specs/2026-12-16-named-changes-design.md
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { availableParallelism, totalmem } from "node:os";
import { join } from "node:path";
import { launchBrowser } from "./browser.mjs";
import { areasOf, capture, pixelsBoth, shotOf, versionAt, viewport, whyNot } from "./change-capture.mjs";
import { furnishWith, wayNamed } from "./change-demo.mjs";
import { changesBetween, inOneLine } from "./change-match.mjs";
import { createPackages } from "./change-packages.mjs";
import { createRules } from "./change-code.mjs";
import { pinsOf } from "./change-pins.mjs";
import { clearPrepared, comparisonVersions, setupPrint, sweepCopies, withChangeCopy } from "./change-copy.mjs";
import { createVersionFiles } from "./change-files.mjs";
import { createFit } from "./change-fit.mjs";
import { createOutside } from "./change-outside.mjs";
import { createRoutes, shapeOf } from "./change-routes.mjs";
import { createKept } from "./change-shot.mjs";
import { createStore, digest } from "./change-store.mjs";
import { areaOf, journeyOrder } from "./journeys.mjs";
import { NO_LOG, changeName } from "./work-log.mjs";

const TABS = 4, TRIES = 2, MAX_ASKED = 40, MAX_FIRST = 60, MAX_SEEN = 200, MAX_HISTORIES = 12, FRONTS = 2, PAGES = 5, VERSIONS = 2, OUTLINES = 2;
// While the tree still gets its leaves: how many of the newest changes are
// taken, and how many versions run for them
const EARLY = 5, EARLY_VERSIONS = 2;
// How many changes have the routes of their versions read at once
const READERS = 4;
// For every three cores and four gigabytes the index has five pages open, and
// two versions running: one is got ready while others are looked at
const lanesHere = () => Math.max(1, Math.min(4, Math.floor(availableParallelism() / 3), Math.floor(totalmem() / 4e9)));
// Where nothing is known yet of which opens the app's pages
export const DEMO_WAYS = ["answers", "inside", "hook"];
const NO_ADDRESS = "The browser has no concrete address for this page.";
// The side of a page that isn't in that version, by what the change did to it
const ABSENT = { new: { reason: "Didn’t exist yet", absent: true }, gone: { reason: "No longer a page", absent: true } };
// The clock a change's pages are opened with: the first of its month. One for
// many changes, so what one left is what the next began with, and never ahead
// of the change, when a saved sign-in may have run out
export const clockOf = (at) => (Number.isFinite(Date.parse(at)) ? `${new Date(at).toISOString().slice(0, 7)}-01T12:00:00.000Z` : null);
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
  const pages = (graph?.nodes ?? []).filter((n) => n.type === "page" && n.path === path);
  const first = [role, ...journeyOrder(graph?.roles ?? []).map((r) => r.name)].map((name) => pages.find((n) => n.role === name)).filter(Boolean);
  const of = (read) => { for (const page of first) { const url = read(page); if (url) return url; } return null; };
  const url = of((n) => n.evidence?.find((e) => e.kind === "browser" && e.url)?.url) ?? of((n) => n.sketch?.url);
  return url ? new URL(url).pathname : path;
}

// signin(who): the sign-in saved for an account, { cookies, storage }, or
// null. ways(who, path): the ways a demo login is tried in there, best first
// (change-demo.mjs). reads(): the requests that read through POST
// (settings.reads). push(): `state` or `indexing` changed, for every open
// page. ready(): whether the tree has its leaves (no picture pass under way):
// until then the index takes the newest changes alone. scan(): the app's code
// as last scanned. find(id): a change the history doesn't list, a commit
// inside a merge. pageChanges(path): every change on one page's own history,
// as find has each. log: where the Dev panel hears of each version, page and
// outline (src/work-log.mjs)
export function createVisualHistory({ history, find = async () => null, pageChanges = async () => [], repo, app, out, lanes = lanesHere(), signin = async () => null, ways = () => DEMO_WAYS, reads = () => [], push = () => {}, ready = () => true, scan = () => null, log = NO_LOG, packages = process.env.VIBEGARDEN_OLD_PACKAGES === "0" ? null : createPackages(out) }) {
  // compare/: the folder's name since 0.6.1, with every page taken so far
  const token = randomUUID(), dir = join(out, "compare"), store = createStore(dir), versionFiles = createVersionFiles(repo, app);
  const pagesOf = createRoutes({ repo, app, out, store }), rulesOf = createRules({ repo, app, out, store, scan });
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
  // Pages being taken in some version: page → a promise that it is kept. The
  // index waits for one before it takes it in another, which may be the same
  const showing = new Map();
  // The folders versions the person opens run in: lowest free first, so the
  // packages Vite prepared in one serve the next (change-copy.mjs)
  const places = new Set();
  const placeOf = () => { let n = 0; while (places.has(n)) n++; places.add(n); return n; };
  // How many pages the index may open now, and who waits to
  let seats = lanes * PAGES;
  const waiting = [];
  const seat = async () => { if (seats > 0) seats--; else await new Promise((sit) => waiting.push(sit)); };
  const leave = () => { const next = waiting.shift(); if (next) next(); else seats++; };
  // The changes on the person's screen, and the journey: the index's first
  let first = { role: null, path: null, ids: new Set() };
  // The pages whose own history the person opened, the latest last: the
  // index takes the commits inside merges on them as well, on those pages
  // alone, so each is a button on that history once it is in
  const histories = new Set();
  // Comparisons the person opened that stopped at a sign-in
  const asked = new Map();
  // Those the person opened that the index doesn't take itself (a commit
  // inside a merge), kept when it tidies up
  const seen = new Map();
  // Comparisons the person is waiting for: the index gives way
  let fronts = 0;
  // A few at a time start versions of the app. The last asked for goes first,
  // and one nobody waits for any more doesn't start
  let opening = 0;
  const asking = [];
  async function inTurn(gone, work) {
    if (opening >= FRONTS) await new Promise((go) => asking.push(go)); else opening++;
    try { return gone() || signal.aborted ? null : await work(); } finally { const next = asking.pop(); if (next) next(); else opening--; }
  }
  // Packages installed for a comparison the person opened take room on disk:
  // gone once none has been for a while. The index clears its own as it ends
  let idle = null;
  const tidyLater = () => {
    clearTimeout(idle);
    idle = setTimeout(() => { if (running) tidyLater(); else packages?.clear().catch(() => {}); }, 15 * 60_000);
    idle.unref?.();
  };
  let setup = null, reopening = null, indexing = null;
  // Where each comparison stands once nothing more is wanted of it: change →
  // journey → path → "ready" (both versions, and an area to outline), "same"
  // (they look alike from top to end), "unsure" (nothing to outline, but not
  // all of the page was seen: alike()),
  // "new" or "gone" (the version that has the page is in),
  // "rule" (they look alike, and the code follows another rule),
  // "signin" (a user's sign-in may open it) or "none" (a version can't be
  // opened, so there is no before and after). One not here is on its way.
  // words: what differs on those ready, for the list: change → { lines: each
  // container's as { name, text }, once, at: journey → path → which of them }.
  // rules: change → its rules, each with the pages it is on
  // off: the index can't run here, so one is taken when it is opened
  let settled = {}, words = {}, rules = {}, settledText = "", off = false;

  const signinOf = async (who) => {
    const held = who && await signin(who).catch(() => null);
    return held ? { ...held, print: digest([held.cookies, held.storage]) } : null;
  };
  let prepared = null;
  // Whether each version looked at can be opened here, and with what (change-fit.mjs)
  const fits = new Map(), fitOf = (version) => fits.get(`${setup} ${version.key}`);
  const unfitOf = (version) => version.reason ?? fitOf(version)?.reason ?? null, installs = (version) => !!fitOf(version)?.installs;
  async function judge(jobs) {
    const left = new Map();
    for (const { versions } of jobs) for (const version of versions) if (version.key && !fitOf(version)) left.set(version.key, version);
    const queue = [...left.values()], now = setup;
    await Promise.all(Array.from({ length: 8 }, async () => { for (let version; (version = queue.shift());) fits.set(`${now} ${version.key}`, await fit(version, now)); }));
  }
  const prepare = () => (prepared ??= Promise.all([store.load(), sweepCopies(repo, out)]));

  // ---- What a comparison is made of ----
  // A version by what is in it, the same for two changes that share it
  const versionOf = new Map();
  async function versionsOf(recipe) {
    const key = JSON.stringify(recipe ?? null);
    if (!versionOf.has(key)) {
      const { before, after } = await comparisonVersions(repo, recipe);
      versionOf.set(key, [before, after].map((v) => (v.reason ? v : { ...v, key: digest([v.rev, Object.entries(v.files ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))]) })));
    }
    return versionOf.get(key);
  }
  // The pages that are new or gone with a change that today's scan doesn't
  // give it, as addresses: one since removed, or a route added for a page
  // that was there. One at a pattern and no longer in the app has no address
  function pagesBeside(entry, graph, between) {
    const today = new Map((graph?.nodes ?? []).filter((n) => n.type === "page").map((n) => [shapeOf(n.path), n.path]));
    return [...between].map(([shape, { path }]) => today.get(shape) ?? (/[:*[\]]/.test(path) ? null : path)).filter((path) => path && !Object.hasOwn(entry.byPage ?? {}, path)).sort();
  }
  async function jobOf({ entry, path, role, graph, between = null, ruled = [] }) {
    const address = addressOf(graph, path, role);
    const r = (graph?.roles ?? []).find((x) => x.name === role);
    // The account that opens it: a context's is the user it belongs to
    const who = role === "guest" ? null : r?.kind === "context" ? String(r.user ?? "member").toLowerCase() : role;
    const job = { id: entry.id, title: changeName(entry), path, role, who, address, at: clockOf(entry.at), journeys: (graph?.roles ?? []).map((x) => x.name).sort() };
    job.kind = between?.get(shapeOf(path))?.kind ?? null;
    job.rules = ruled.filter((rule) => rule.pages.includes(path));
    job.key = digest([job.id, entry.recipe, address, who, job.at, job.kind]);
    job.lost = /[:*[\]\\]/.test(address) || address.startsWith("//");
    if (job.lost) job.versions = [{ reason: NO_ADDRESS }, { reason: NO_ADDRESS }];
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
  function attempts(job, held) {
    if (!job.who) return [NOBODY];
    const named = sketching ? ways(job.who, job.path).slice(0, held ? 1 : undefined) : [];
    return [...(named.length ? named.map((way) => ({ way, held: null })) : [NOBODY]), ...(held ? [{ way: null, held }] : [])];
  }
  const openedAs = (job, { way, held }) => [job.address, job.at, job.who, job.who ? job.journeys : null, held ? "signin" : way ? `demo ${way}` : sketching && !job.who ? "open" : "visitor", ...(reads().length ? [[...reads()].sort()] : [])];
  // Worked out once: every pass of the index asks for them all
  function keysOf(job, version, how) {
    const known = (job.keys ??= new Map()), as = openedAs(job, how), name = `${JSON.stringify(as.slice(4))} ${version.key}`;
    if (!known.has(name)) known.set(name, { key: store.key(version.key, ...as), page: store.key(...as) });
    return known.get(name);
  }
  const keyOf = (job, version, how) => keysOf(job, version, how).key;

  // Where a comparison stands with the sign-in now saved: its two sides, or
  // the captures it still needs. tries: how often one that may pass is taken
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
    let sides = null;
    for (const how of attempts(job, held)) {
      // Both sides in it, so what differs is the change, not who looks.
      // Asked for as soon as one stopped, while its version still runs
      const now = pair(how);
      if (!sides || (!need.length && (how.held ? opened(now) >= opened(sides) : opened(now) > opened(sides)))) sides = now;
      if (!now.some((s) => s?.signin)) break;
    }
    return { sides, need };
  }

  // ---- Taking captures ----
  async function keep({ key, held, page, version }, { asked = [], ...side }, running = null) {
    const tries = (failed.get(key)?.tries ?? 0) + 1;
    failed.delete(key);
    const { retry, ...entry } = side;
    const passing = retry || (held && !side.html);
    if (passing) failed.set(key, { side, print: held?.print ?? null, tries });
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
  // versions have shown them all. turn(): settles when the next page may be
  // taken. lane: the index's, which waits for a page another lane is taking.
  // more(): what is wanted of it once those are kept, before it is stopped
  // kept(): a page has come in, this run's or one it waited for. under: the
  // Dev panel row it is told under
  async function takeVersion(browser, wanted, { lane = null, turn = async () => {}, more = async () => [], kept = () => {}, under = log } = {}) {
    const quiet = lane !== null, mine = [], others = [];
    for (const want of wanted) {
      const under = taking.get(want.key);
      if (under) { others.push(under.then(kept)); continue; }
      mine.push(want);
    }
    const queue = [...mine];
    // The next to open, its page held for it until done() is called
    async function draw() {
      for (;;) {
        await turn();
        signal.throwIfAborted();
        if (!queue.length) return null;
        const free = quiet ? queue.findIndex((w) => !showing.has(w.page)) : 0;
        if (free < 0) { await showing.get(queue[0].page); continue; }
        const [want] = queue.splice(free, 1);
        // The person's own comparison took it meanwhile
        if (taking.has(want.key) || store.get(want.key)?.html) { others.push(taking.get(want.key)); continue; }
        let done = () => {};
        if (quiet) {
          const held = new Promise((free) => { done = () => { showing.delete(want.page); free(); }; });
          showing.set(want.page, held);
        }
        try { if (!await madeAlike(want)) return { want, done }; log.count("pages reused"); } catch (error) { done(); throw error; }
        done();
      }
    }
    const start = await draw();
    if (start) {
      const place = quiet ? null : placeOf();
      const row = under.row(`version ${versionName(start.want.version)}`, { detail: start.want.job.title });
      let next = start, came = 0, missed = 0;
      try {
        await withChangeCopy({ repo, app, out, signal, version: start.want.version, quiet, packages, lane: lane ?? `opened${place}`, furnish: copied(start.want) ? furnishWith(start.want.job.journeys) : null, row }, async (url, folder, framework, furnished) => {
          row.phase("its pages", "rows");
          const version = versionAt(url, folder, framework, furnished);
          const round = () => allEnded(Array.from({ length: Math.min(TABS, queue.length + 1) }, async () => {
            for (;;) {
              const drawn = next ?? await draw();
              next = null;
              if (!drawn) return;
              const { want, done } = drawn, { job, held, way } = want;
              const page = row.row(`${job.role} ${job.address}`);
              if (quiet) { page.phase("waiting for a tab", "wait"); await seat(); }
              const shoot = () => capture(browser, version, { row: page, address: job.address, at: job.at, role: job.who ?? "guest", journeys: job.journeys, held, way, reads: reads(), outside });
              // A version's first page waits for its packages to be prepared. With
              // the person waiting, one that ran out of time is opened again while
              // the version still runs
              const work = shoot().then((side) => (side.retry && !quiet && !signal.aborted && browser.isConnected() ? shoot() : side))
                .then(async (side) => {
                  if (signal.aborted) return;
                  page.phase("keeping it");
                  await keep(want, side, version);
                  if (side.html) came++; else missed++;
                  log.count(side.html ? "pages kept" : "pages that didn't open");
                  page.done(side.reason ?? HOW[side.as] ?? null, side.html ? null : "warn");
                });
              taking.set(want.key, work);
              try { await work; } finally { page.done(); taking.delete(want.key); done(); if (quiet) leave(); }
              kept();
            }
          }));
          do {
            await round();
            await Promise.all(others.splice(0));
            queue.push(...await more());
          } while (queue.length);
        });
        row.done([start.want.job.title, `${came} page${came === 1 ? "" : "s"} kept`, missed && `${missed} didn't open`].filter(Boolean).join(" · "));
      } catch (error) {
        signal.throwIfAborted();
        // The version itself didn't start: so for each page still wanted of it
        log.count("versions that didn't start");
        row.done(`${start.want.job.title ? `${start.want.job.title} · ` : ""}${whyNot(error).reason}`, "warn");
        for (const want of [...(next ? [next.want] : []), ...queue]) await keep(want, whyNot(error));
      } finally { row.done(); next?.done(); places.delete(place); }
    }
    await Promise.all(others);
  }
  // A version run with made-up settings is a start of its own
  const copied = ({ way }) => !!wayNamed(way)?.copy, startOf = (want) => `${want.version.key}${copied(want) ? " copy" : ""}`;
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
  function alike([a, b]) {
    if (!a.html || !b.html) return null;
    const boxes = store.boxes(a.html, b.html);
    if (boxes?.length) return null;
    return !boxes || a.partial || b.partial || (a.html !== b.html && (a.cut || b.cut)) ? "unsure" : "same";
  }
  // A kept page as HTML, or null once its files are gone
  const pageOf = (hash) => store.html(hash).catch(async (error) => { if (error.code !== "ENOENT") throw error; await store.drop(hash); return null; });
  // Each page's picture once, however many comparisons it is in
  const shots = createKept(async (hash, browser) => { const html = await pageOf(hash); return html === null ? null : shotOf(browser, html); });
  async function outline(browser, [{ html: a }, { html: b }], job, under = log) {
    const row = under.row(`outlines ${job.role} ${job.address}`, { detail: job.title });
    const said = (text) => [job.title, text].filter(Boolean).join(" · ");
    try {
      row.phase("a picture of each side");
      let failure = null;
      const pair = await Promise.all([shots(a, browser), shots(b, browser)]).catch((error) => { failure = error; return null; });
      if (pair?.includes(null)) return row.done(said("its kept page is gone"), "warn");
      row.phase("finding what differs");
      const pixels = pair && pixelsBoth(...pair);
      if (pixels) {
        const areas = areasOf(pixels), parts = areas.length ? await Promise.all([store.parts(a), store.parts(b)]) : [null];
        await store.setBoxes(a, b, areas, parts.includes(null) ? [] : changesBetween(...parts, { pixels, areas }));
        log.count("outlines");
        row.done(said(areas.length ? `${areas.length} area${areas.length === 1 ? "" : "s"} differ${areas.length === 1 ? "s" : ""}` : "nothing differs"));
      } else {
        if (browser.isConnected()) unlike.add(`${a} ${b}`);
        row.done(said(failure ? `couldn't be compared: ${whyNot(failure).reason}` : "too unlike to outline"), failure ? "warn" : null);
      }
    } finally { row.done(); }
  }

  // One comparison, for the person waiting for it. shown(sides): each time a
  // side has come in, the other still null; installing once a version's own
  // packages are to be installed first. gone(): nobody waits any more
  async function open(job, shown = () => {}, gone = () => false) {
    fronts++;
    const row = log.row(`opened ${job.role} ${job.address}`, { detail: job.title });
    row.phase("looking for what is kept");
    let browser = null;
    const shut = () => { browser?.close().catch(() => {}); };
    signal.addEventListener("abort", shut, { once: true });
    try {
      await prepare();
      setup = await setupPrint(repo, app, packages);
      const held = await signinOf(job.who), start = new Map();
      // One that failed for a passing reason is tried once more each time
      const tries = (key) => (start.has(key) ? start.get(key) : start.set(key, (failed.get(key)?.tries ?? 0) + 1).get(key));
      const looked = () => look(job, held, tries);
      let now = looked(), installing = false;
      const tell = () => { if (!signal.aborted) shown(looked().sides, installing); };
      if (now.need.length) {
        tell();
        row.phase("waiting for its turn", "wait");
        await inTurn(gone, async () => {
          row.phase("its versions", "rows");
          await judge([job]);
          now = looked();
          installing = now.need.some((n) => installs(n.version));
          if (installing) { tell(); tidyLater(); }
          for (let round = 0; now.need.length && round < 3; round++) {
            browser ??= await launchBrowser({ installs: false }).catch(() => null);
            if (!browser) return;
            await allEnded(byVersion(now.need).map((wanted) => takeVersion(browser, wanted, { kept: tell, under: row })));
            now = looked();
          }
        });
        if (!browser && now.need.length && !gone()) { const reason = "The browser for historical pages is unavailable."; return { sides: [{ reason }, { reason }], boxes: null, alike: null }; }
      }
      const sides = now.sides.map((s) => s ?? { reason: "The browser couldn’t finish opening this page.", retry: true });
      if (!outlined(sides)) {
        browser ??= await launchBrowser({ installs: false }).catch(() => null);
        unlike.delete(sides.map((s) => s.html).join(" "));
        row.phase("its outlines", "rows");
        if (browser) await outline(browser, sides, job, row);
      }
      const missing = sides.map((s, i) => (s.html || s.absent ? null : `${i ? "after" : "before"}: ${s.reason}`)).filter(Boolean);
      row.done([job.title, row.ran ? null : "both sides were kept", ...missing].filter(Boolean).join(" · "), missing.length ? "warn" : null);
      if (job.who && sides.some((s) => s.signin)) {
        asked.set(job.key, job);
        if (asked.size > MAX_ASKED) asked.delete(asked.keys().next().value);
      } else asked.delete(job.key);
      return { sides, boxes: opened(sides) === 2 ? store.boxes(sides[0].html, sides[1].html) : null, groups: opened(sides) === 2 ? store.groups(sides[0].html, sides[1].html) : null, alike: alike(sides) };
    } finally {
      signal.removeEventListener("abort", shut);
      row.done();
      fronts--;
      await browser?.close().catch(() => {});
    }
  }
  // What the viewer is given of a rule: what it says, where it is written,
  // and on a page, its pins (change-pins.mjs) where its part is certain
  const saidRule = ({ kind, file, name, before, after, code, plain }) => ({ kind, file, name, before, after, ...(code ? { code } : {}), ...(plain === false ? { plain } : {}) });
  async function pinnedRules(rules, sides) {
    const kept = sides.every((s) => s.html) && rules.some((rule) => rule.match) ? await Promise.all(sides.map((s) => store.parts(s.html))) : null;
    return rules.map((rule) => {
      const pins = kept && rule.match ? pinsOf(rule.match, kept) : null;
      return { ...saidRule(rule), ...(pins ? { pins } : {}) };
    });
  }
  // onPart({ viewport, before }) as a side comes in, and after both the pair
  // whole: a side the page already holds says so (shown) in place of its HTML
  async function body(job, onPart, gone) {
    const said = {};
    let saying = Promise.resolve();
    const side = ({ html, setup: _, never: __, ...more }, i, page) => {
      const { rev, files } = job.versions[i];
      return { ...(page !== null ? { html: page } : html ? { reason: "The browser couldn’t finish opening this page.", retry: true } : {}), ...more, ...(html && !files ? { revision: rev.slice(0, 8) } : {}) };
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
      const { sides, boxes, groups, alike } = await open(job, shown, gone);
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
      const kind = job.kind ?? (boxes?.length ? "changed" : alike && job.rules.length ? "rule" : null);
      const rules = job.rules.length ? await pinnedRules(job.rules, sides) : null;
      return { viewport, before, after, boxes, ...(boxes?.length && groups?.length ? { groups } : {}), ...(rules ? { rules } : {}), ...(kind ? { kind } : {}), ...(alike ? { alike } : {}) };
    }
  }

  // ---- The index ----
  // One process at a time for an app
  const lock = join(dir, "index.lock");
  let holding = false;
  const unlock = async () => { if (holding) { holding = false; await rm(lock, { force: true }).catch(() => {}); } };
  async function locked() {
    const pid = Number(await readFile(lock, "utf8").catch(() => 0));
    if (pid && pid !== process.pid) try { process.kill(pid, 0); return pid; } catch (error) { if (error.code === "EPERM") return pid; }
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(lock, String(process.pid));
    holding = true;
    return false;
  }
  // Every page of every change in every journey that has it, newest change
  // first, each change with its jobs. unread: which of its pages are new or
  // gone is still to be read, and no page of it is opened before that
  async function plan(graph) {
    const order = journeyOrder(graph.roles).map((r) => r.name), accounts = new Set(graph.roles.filter((r) => r.kind !== "context").map((r) => r.name));
    const has = new Set(graph.nodes.filter((n) => n.type === "page").map((n) => `${n.role} ${n.path}`));
    // One no longer in the app was in the journeys its address says (graph.mjs)
    const journeysOf = (path) => {
      const now = order.filter((role) => has.has(`${role} ${path}`)), area = areaOf(path);
      return now.length ? now : order.filter((role) => !area || !accounts.has(area) || role === area);
    };
    // Two that open alike (an owner's and a member's) are one
    // only: one page of it, for a change on that page's own history alone
    async function jobsOf(entry, between, ruled, only = null) {
      const jobs = new Map(), paths = Object.keys(entry.byPage ?? {}).filter((path) => path.startsWith("/") && order.some((role) => has.has(`${role} ${path}`)));
      const pages = [...new Set([...paths, ...pagesBeside(entry, graph, between ?? new Map()), ...ruled.flatMap((rule) => rule.pages).filter((path) => order.some((role) => has.has(`${role} ${path}`)))])]
        .filter((path) => !only || path === only).sort().map((path) => ({ path, has: journeysOf(path) }));
      for (const role of order) for (const page of pages) {
        if (!page.has.includes(role)) continue;
        const job = await jobOf({ entry, path: page.path, role, graph, between, ruled });
        if (!jobs.has(job.key)) jobs.set(job.key, { ...job, unread: !between, shown: [] });
        // The journeys it stands for, each with the journeys that have the page
        jobs.get(job.key).shown.push({ path: page.path, role, has: page.has });
      }
      return [...jobs.values()];
    }
    const changes = [];
    const planOf = async (entry, only = null) => {
      const versions = await versionsOf(entry.recipe), between = pagesOf.known(versions), ruled = between ? await rulesOf.known(entry, versions) : undefined;
      // A page's own commit says no rule of the change: its rules are the list's
      const own = (rules) => (only ? [] : rules);
      const change = { id: entry.id, versions, unread: !between || !ruled, rules: own(ruled ?? []), jobs: await jobsOf(entry, ruled ? between : null, ruled ?? [], only) };
      change.read = async () => {
        const [between, ruled] = await Promise.all([pagesOf.between(versions, signal), rulesOf.between(entry, versions)]);
        [change.jobs, change.rules] = [await jobsOf(entry, between, ruled, only), own(ruled)];
        change.unread = false;
      };
      changes.push(change);
    };
    const listed = (await history())?.changes ?? [];
    for (const entry of listed) await planOf(entry);
    // The open pages' own histories: what the list's changes don't take of
    // that page, a commit inside a merge most often, after the list's own
    const taken = new Map(listed.map((c) => [c.id, c]));
    for (const path of histories) {
      if (!order.some((role) => has.has(`${role} ${path}`))) continue;
      for (const entry of await pageChanges(path).catch(() => [])) {
        if (!entry?.recipe || Object.hasOwn(taken.get(entry.id)?.byPage ?? {}, path)) continue;
        await planOf(entry, path);
      }
    }
    return changes;
  }
  let running = null, wantedAgain = null, told = 0;
  let untold = false;
  const tell = (done, total, now = false) => {
    const next = done < total ? { done, total } : null, text = JSON.stringify([settled, words, rules]);
    if (JSON.stringify(next) !== JSON.stringify(indexing) || text !== settledText) untold = true;
    [indexing, settledText] = [next, text];
    // One held back goes with the next look, a moment later
    if (!untold || (!now && next && Date.now() - told < 1000)) return;
    untold = false;
    told = Date.now();
    push();
  };
  // Those on the person's screen first, then the rest the list opens from
  // their journey: a page it doesn't have opens in the first that does. With
  // one page's own history open, that page alone is on the screen
  const rank = (job) => (job.shown.some(({ role, has }) => role === (has.includes(first.role) ? first.role : has[0])) ? (first.ids.has(job.id) && (!first.path || job.shown.some(({ path }) => path === first.path)) ? 0 : 1) : 2);
  const standing = (job, sides) => (job.kind && sides.some((s) => s.html) ? job.kind : opened(sides) === 2 ? (alike(sides) ? (job.rules.length ? "rule" : alike(sides)) : "ready") : job.who && sides.every((s) => s.html || s.signin || s.absent) ? "signin" : "none");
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
  function settle(stands, changes) {
    const next = {}, said = {};
    for (const { job, need, sides } of stands) {
      // A picture on its way may bring the page its address
      if (job.unread || need.length || !outlined(sides) || (job.lost && !ready())) continue;
      const state = standing(job, sides), lines = state === "ready" ? linesFor(said, job, sides) : [];
      for (const { role, path } of job.shown) {
        ((next[job.id] ??= {})[role] ??= {})[path] = state;
        if (lines.length) (said[job.id].at[role] ??= {})[path] = lines;
      }
    }
    [settled, words, rules] = [next, said, Object.fromEntries(changes.filter((c) => c.rules.length).map((c) => [c.id, c.rules.map((rule) => ({ ...saidRule(rule), pages: rule.pages }))]))];
  }
  // early: for the newest changes, which don't wait for the tree
  const turn = async (early) => {
    while (!signal.aborted && (fronts || !(early || ready()))) {
      log.say(fronts ? "Giving way to a comparison opened on the page." : "Paused while the garden takes its own pictures.");
      await pause(200);
    }
  };
  // One version can't be opened, so there is nothing to compare the other
  // with. A signed-in user's page may yet open with the sign-in saved
  const hopeless = ({ sides }, held) => sides.some((s) => s && !s.html && !s.absent && (s.never || (!held && !s.signin)));
  // The newest changes that have something to show, or still may, those that
  // wait for an install last
  function newest(stands) {
    const ids = new Set();
    for (const { job, rank, need, sides } of [...stands].sort((a, b) => a.late - b.late)) {
      if (rank === 2 || ids.has(job.id) || (!job.unread && !need.length && outlined(sides) && !["ready", "new", "gone", "rule", "signin"].includes(standing(job, sides)))) continue;
      if (ids.size === EARLY) break;
      ids.add(job.id);
    }
    return ids;
  }
  async function build(graph) {
    await prepare();
    await store.load({ again: true });
    const other = await locked();
    if (other) { off = true; log.say(`Process ${other} holds this app's index: it is built there.`); return; }
    const planned = async (graph) => {
      log.say("Working out what to compare.");
      const row = log.row("working out what to compare");
      try {
        row.phase("reading the history and its versions");
        const changes = await plan(graph);
        row.done(`${changes.reduce((n, c) => n + c.jobs.length, 0)} comparisons in ${changes.length} changes`);
        return changes;
      } finally { row.done(); }
    };
    let changes = await planned(graph);
    const jobsNow = () => changes.flatMap((c) => c.jobs);
    let browser = null, broken = null;
    const shut = () => { browser?.close().catch(() => {}); };
    signal.addEventListener("abort", shut);
    // What is under way: each version in a lane of its own, and outlines
    let ahead = 0;
    let installing = 0;
    const work = new Set(), busy = new Set(), free = Array.from({ length: lanes * VERSIONS }, (_, i) => i), drawing = new Set(), reading = new Set();
    const begin = (run) => {
      const one = run().catch((error) => { broken ??= error; }).finally(() => work.delete(one));
      work.add(one);
    };
    const helds = new Map();
    const survey = async () => {
      const jobs = jobsNow();
      for (const who of new Set(jobs.map((j) => j.who))) helds.set(who, await signinOf(who));
      await judge(jobs);
      return jobs.map((job) => {
        if (job.unread) return { job, rank: rank(job), late: false, sides: [{}, {}], need: [] };
        const held = helds.get(job.who), now = look(job, held, () => TRIES);
        const stand = hopeless(now, held) ? { sides: now.sides.map((s) => s ?? {}), need: [] } : now;
        return { job, rank: rank(job), late: stand.need.some((n) => installs(n.version)), ...stand };
      });
    };
    // What of it may be taken now: all, or the newest until the tree has its leaves
    const inHand = (stands) => {
      if (ready()) return stands;
      const ids = newest(stands);
      return stands.filter((s) => s.rank < 2 && ids.has(s.job.id));
    };
    // A comparison that waits for an install after every one that doesn't
    const ordered = (list) => list.sort((a, b) => a.late - b.late || a.rank - b.rank);
    // The changes in the order they are taken: those on the person's
    // screen, then the newest
    const byTurn = (stands) => {
      const ranked = new Map();
      for (const { job, rank } of stands) ranked.set(job.id, Math.min(rank, ranked.get(job.id) ?? 2));
      return [...changes].sort((a, b) => (ranked.get(a.id) ?? 2) - (ranked.get(b.id) ?? 2));
    };
    // Those that may be read now: until the tree has its leaves, none older
    // than the newest in hand
    const readable = (stands) => {
      const ids = ready() ? null : newest(stands), last = !ids || ids.size < EARLY ? changes.length : changes.findLastIndex((c) => ids.has(c.id)) + 1;
      return new Set(changes.slice(0, last).map((c) => c.id));
    };
    const toRead = (stands) => {
      const now = readable(stands);
      return byTurn(stands).filter((c) => now.has(c.id) && c.unread && !reading.has(c.id));
    };
    // A change waits while one before it is still to be read, so a read that
    // ends sooner doesn't put its pages first
    const waiting = (stands) => {
      const now = readable(stands), held = new Set();
      let behind = false;
      for (const c of byTurn(stands)) { if (behind) held.add(c.id); if (c.unread && now.has(c.id)) behind = true; }
      return held;
    };
    try {
      while (!signal.aborted && !broken) {
        await turn(true);
        // The history moved on: planned again, what runs left running
        if (wantedAgain) {
          const now = wantedAgain;
          wantedAgain = null;
          changes = await planned(now);
        }
        setup = await setupPrint(repo, app, packages);
        const stands = await survey(), leafed = ready(), now = inHand(stands), shown = first, unread = toRead(stands);
        const drawn = stands.filter((s) => !s.job.unread && !s.need.length), plain = drawn.filter((s) => !outlined(s.sides));
        settle(stands, changes);
        tell(drawn.length - plain.length, stands.length);
        log.say(`${drawn.length - plain.length} of ${stands.length} comparisons ready${stands.length > drawn.length ? `, ${stands.length - drawn.length} waiting for a page` : ""}${plain.length ? `, ${plain.length} for outlines` : ""}.`);
        if (leafed && drawn.length === stands.length && !plain.length && !work.size && !unread.length) {
          const keys = new Set(), pairs = [], jobs = jobsNow();
          const versions = new Set(changes.flatMap((c) => c.versions).map((v) => v.key).filter(Boolean));
          for (const job of seen.values()) {
            const held = await signinOf(job.who), { sides: [a, b] } = look(job, held, () => 0);
            for (const version of job.versions) if (version.key) for (const how of attempts(job, held)) keys.add(keyOf(job, version, how));
            for (const { key } of await versionsOf(job.recipe)) if (key) versions.add(key);
            if (a?.html && b?.html) pairs.push([a.html, b.html]);
          }
          for (const job of jobs) for (const version of job.versions) if (version.key) for (const how of attempts(job, helds.get(job.who))) keys.add(keyOf(job, version, how));
          for (const { sides: [a, b] } of stands) if (a.html && b.html) pairs.push([a.html, b.html]);
          if (jobs.length && !fronts) await store.sweep(keys, pairs, versions, rulesOf.kept());
          // Every page they were for is kept
          await packages?.clear();
          const short = stands.filter((s) => s.sides.some((side) => !side.html && !side.absent)).length;
          log.say(`All ${stands.length} comparisons are done${short ? `, ${short} with a side that didn't open` : ""}.`);
          break;
        }
        for (const change of unread.slice(0, Math.max(0, READERS - reading.size))) {
          reading.add(change.id);
          begin(() => change.read().finally(() => reading.delete(change.id)));
        }
        // Nothing to do until the tree has its leaves. What waits for an
        // install waits for the rest to be read too: one of them may not
        const held = waiting(stands);
        const doing = now.filter((s) => (s.need.length || !outlined(s.sides)) && !(s.late && reading.size) && !held.has(s.job.id));
        if (!doing.length && !work.size) {
          while (!signal.aborted && !wantedAgain && first === shown && !ready()) await pause(300);
          continue;
        }
        if (!browser?.isConnected()) {
          browser = await launchBrowser({ installs: false }).catch(() => null);
          off = !browser;
          if (!browser) { log.say("Stopped: no browser could be started."); break; }
        }
        const here = browser;
        // Two pages alike in two comparisons are compared once
        for (const { sides, job } of ordered(doing.filter((s) => !s.need.length))) {
          const pair = `${sides[0].html} ${sides[1].html}`;
          if (drawing.size >= OUTLINES * lanes) break;
          if (drawing.has(pair)) continue;
          drawing.add(pair);
          begin(() => outline(here, sides, job).finally(() => drawing.delete(pair)));
        }
        for (const wanted of byVersion(ordered(doing).flatMap((s) => s.need))) {
          const { version } = wanted[0], key = startOf(wanted[0]), slow = installs(version);
          if (!free.length || (!leafed && ahead >= EARLY_VERSIONS)) break;
          // One place is kept for what needs no install: an install takes minutes
          if (busy.has(key) || (slow && installing >= (leafed ? lanes * VERSIONS : EARLY_VERSIONS) - 1)) continue;
          busy.add(key);
          if (slow) installing++;
          const lane = free.shift();
          const more = async () => (!here.isConnected() ? [] : byVersion(inHand(await survey()).flatMap((s) => s.need)).find((group) => startOf(group[0]) === key) ?? []);
          if (!leafed) ahead++;
          begin(() => takeVersion(here, wanted, { lane, turn: () => turn(!leafed), more }).finally(() => { if (!leafed) ahead--; if (slow) installing--; busy.delete(key); free.unshift(lane); }));
        }
        // A page kept meanwhile may have made a pair to outline
        await Promise.race([...work, pause(400)]);
      }
      await Promise.all(work);
      if (broken) throw broken;
    } finally {
      signal.removeEventListener("abort", shut);
      await browser?.close().catch(() => {});
      await clearPrepared(out);
      await unlock();
    }
  }
  // There is a tree and a history, or one of them moved on
  let indexed = null;
  function index(graph) {
    if (closed || clearing) return Promise.resolve();
    wantedAgain = indexed = graph;
    running ??= (async () => {
      while (wantedAgain && !signal.aborted) {
        const now = wantedAgain;
        wantedAgain = null;
        off = false;
        await build(now).catch((error) => { if (!signal.aborted) log.say(`Stopped: ${String(error?.message ?? error).split("\n")[0]}`); });
      }
    })().finally(() => { running = null; untold = true; if (!signal.aborted) tell(0, 0, true); });
    return running;
  }

  // ---- A sign-in saved, or a demo login made ----
  // The garden's own, this browser's, a terminal's. Those the person had
  // opened are opened again first; the index, asked after it, does the rest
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
      await open(job).catch(() => {});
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
  // in it: the index and the comparisons being opened stop first, their
  // servers ended. The index is asked for again by whoever cleared
  async function clearWith(clear) {
    let done;
    clearing = new Promise((free) => { done = free; });
    try {
      controller.abort();
      pending.clear();
      asked.clear();
      while (running || reopened || answering.size) await Promise.allSettled([running, reopened, ...answering]);
      wantedAgain = null;
      return await clear();
    } finally {
      // Nothing remembered outlives it
      for (const kept of [failed, unlike, seen]) kept.clear();
      pagesOf.clear();
      outside = createOutside();
      [settled, words, rules, indexing] = [{}, {}, {}, null];
      await store.load({ again: true });
      if (!closed) ({ signal } = controller = new AbortController());
      clearing = null;
      done();
      untold = true;
      if (!closed) tell(0, 0, true);
    }
  }

  return {
    token, signedIn, index, clearWith,
    // The comparisons being opened again after a sign-in, or null: { done, total, opened, waiting }
    get state() { return reopening; },
    // How far the index is, or null: { done, total }
    get indexing() { return indexing; },
    // Which comparisons are ready to open (settled), and whether more are on
    // their way; null where the index can't run
    get comparisons() { return off ? null : { going: !!running, pages: settled, words, rules }; },
    close() { closed = true; controller.abort(); clearTimeout(idle); for (const go of asking.splice(0)) go(); unlock(); packages?.clear().catch(() => {}); },
    async compare({ header, search, graph, onPart, gone }) {
      if (header !== token) return { status: 403, body: {} };
      // Not one to open: the changes now on the person's screen, of one page
      // where its own history is open
      if (search.has("first")) {
        first = { role: search.get("role"), path: search.get("path"), ids: new Set(search.get("first").split(",").slice(0, MAX_FIRST)) };
        // A page's own history newly open: its commits are planned too
        if (first.path && !histories.has(first.path)) {
          histories.add(first.path);
          if (histories.size > MAX_HISTORIES) histories.delete(histories.values().next().value);
          if (indexed && !clearing && !closed) { index(indexed); push(); }
        }
        return { status: 200, body: {} };
      }
      const id = search.get("id"), path = search.get("path"), role = search.get("role");
      if (!path?.startsWith("/") || /^\/[\\/]/.test(path)) return { status: 404, body: {} };
      const listed = (await history())?.changes.find((change) => change.id === id), has = (change) => Object.hasOwn(change?.byPage ?? {}, path);
      const inside = has(listed) ? null : await find(id), entry = has(inside) ? inside : listed;
      if (!entry) return { status: 404, body: {} };
      await clearing;
      const answer = (async () => {
        await prepare();
        const versions = await versionsOf(entry.recipe), [between, ruled] = await Promise.all([pagesOf.between(versions, signal), rulesOf.between(entry, versions)]);
        if (!has(entry) && !ruled.some((rule) => rule.pages.includes(path)) && !pagesBeside(entry, graph, between).includes(path)) return null;
        const job = await jobOf({ entry, path, role, graph, between, ruled });
        if (entry === inside) {
          seen.delete(job.key);
          seen.set(job.key, { ...job, recipe: entry.recipe });
          if (seen.size > MAX_SEEN) seen.delete(seen.keys().next().value);
        }
        return body(job, onPart, gone);
      })();
      answering.add(answer);
      try { const body = await answer; return body ? { status: 200, body } : { status: 404, body: {} }; } finally { answering.delete(answer); }
    },
  };
}
