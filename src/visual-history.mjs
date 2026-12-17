// The visual history: a page before and after a change. Each side is a page of
// one version of the app: the version started from its own worktree
// (change-copy.mjs), the page opened and frozen (change-capture.mjs), and
// what it showed kept (change-store.mjs). A comparison is made when the person
// opens it (compare), with one deadline from the request to the answer. By
// itself the garden makes only those of the newest few changes of one journey
// (prefetch), once that journey has its pictures, one change at a time, and
// none whose version needs packages of its own installed. What either found is
// said to every open page (comparisons), and a page of a change that isn't
// there hasn't been looked at. A page another version shows from the very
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
// docs/specs/2026-12-16-history-index-design.md,
// docs/specs/2026-12-16-named-changes-design.md
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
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

const TABS = 4, MAX_ASKED = 40, FRONTS = 2;
// How many of the newest changes are compared before anybody opens them
export const PREFETCH = 5;
// From the request for a comparison to its answer: looking the change up, its
// versions, an install, opening both sides
export const COMPARE_MS = 90000;
export const LATE = "Opening both versions took too long, so the garden stopped.";
// How long a comparison stopped at its deadline is given to end its version
const ENDING = 5000;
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
// (settings.reads). push(): `state` or `comparisons` changed, for every open
// page. ready(): whether the journey compared beforehand has its pictures:
// until then nothing is. scan(): the app's code as last scanned. history():
// the whole history, waited for. soFar(): the history in hand, { changes, full }
// or null, never waited for; not full, it is the newest changes alone, and of
// those only a commit's recipe is to be trusted. find(id): a change the
// history doesn't list, a commit inside a merge. compareMs: a comparison's
// deadline. log: where the Dev panel hears of each version, page and outline
// (src/work-log.mjs)
export function createVisualHistory({ history, soFar = () => null, find = async () => null, repo, app, out, compareMs = COMPARE_MS, signin = async () => null, ways = () => DEMO_WAYS, reads = () => [], push = () => {}, ready = () => true, scan = () => null, log = NO_LOG, packages = process.env.VIBEGARDEN_OLD_PACKAGES === "0" ? null : createPackages(out) }) {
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
  // The folders versions the person opens run in: lowest free first, so the
  // packages Vite prepared in one serve the next (change-copy.mjs)
  const places = new Set();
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
  // why: the sentence for each "none", change → journey → path.
  // words: what differs on those ready, for the list: change → { lines: each
  // container's as { name, text }, once, at: journey → path → which of them }.
  // rules: change → its rules, each with the pages it is on
  let settled = {}, why = {}, words = {}, rules = {}, saidText = "";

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
  // Worked out once for a comparison, however often it is looked at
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
  // versions have shown them all. kept(): a page has come in, this run's or
  // one it waited for. under: the Dev panel row it is told under. stop: ends
  // it, its version with it
  async function takeVersion(browser, wanted, { kept = () => {}, under = log, stop = signal } = {}) {
    const mine = [], others = [];
    for (const want of wanted) {
      const under = taking.get(want.key);
      if (under) { others.push(under.then(kept)); continue; }
      mine.push(want);
    }
    const queue = [...mine];
    // The next to open
    async function draw() {
      for (;;) {
        stop.throwIfAborted();
        if (!queue.length) return null;
        const want = queue.shift();
        // Another comparison took it meanwhile
        if (taking.has(want.key) || store.get(want.key)?.html) { others.push(taking.get(want.key)); continue; }
        if (!await madeAlike(want)) return want;
        log.count("pages reused");
      }
    }
    const start = await draw();
    if (start) {
      const place = placeOf();
      const row = under.row(`version ${versionName(start.version)}`, { detail: start.job.title });
      let next = start, came = 0, missed = 0;
      try {
        await withChangeCopy({ repo, app, out, signal: stop, version: start.version, packages, lane: `opened${place}`, furnish: copied(start) ? furnishWith(start.job.journeys) : null, row }, async (url, folder, framework, furnished) => {
          row.phase("its pages", "rows");
          const version = versionAt(url, folder, framework, furnished);
          await allEnded(Array.from({ length: Math.min(TABS, queue.length + 1) }, async () => {
            for (;;) {
              const want = next ?? await draw();
              next = null;
              if (!want) return;
              const { job, held, way } = want;
              const page = row.row(`${job.role} ${job.address}`);
              const shoot = () => capture(browser, version, { row: page, address: job.address, at: job.at, role: job.who ?? "guest", journeys: job.journeys, held, way, reads: reads(), outside });
              // A version's first page waits for its packages to be prepared:
              // one that ran out of time is opened again while the version
              // still runs
              const work = shoot().then((side) => (side.retry && !stop.aborted && browser.isConnected() ? shoot() : side))
                .then(async (side) => {
                  if (stop.aborted) return;
                  page.phase("keeping it");
                  await keep(want, side, version);
                  if (side.html) came++; else missed++;
                  log.count(side.html ? "pages kept" : "pages that didn't open");
                  page.done(side.reason ?? HOW[side.as] ?? null, side.html ? null : "warn");
                });
              taking.set(want.key, work);
              try { await work; } finally { page.done(); taking.delete(want.key); }
              kept();
            }
          }));
        });
        row.done([start.job.title, `${came} page${came === 1 ? "" : "s"} kept`, missed && `${missed} didn't open`].filter(Boolean).join(" · "));
      } catch (error) {
        stop.throwIfAborted();
        // The version itself didn't start: so for each page still wanted of it
        log.count("versions that didn't start");
        row.done(`${start.job.title ? `${start.job.title} · ` : ""}${whyNot(error).reason}`, "warn");
        for (const want of [...(next ? [next] : []), ...queue]) await keep(want, whyNot(error));
      } finally { row.done(); places.delete(place); }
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

  // Comparisons, each version they need started once: one, for the person
  // waiting for it, or a change's pages of one journey. shown(sides): each
  // time a side of the first has come in, the other still null; installing
  // once a version's own packages are to be installed first. gone(): nobody
  // waits any more. stop: ends it, its versions with it. installs: false
  // where no packages are installed for it: a comparison that needs some is
  // left alone, null in what is given back. apace: one version at a time, so
  // a page the first showed from the same files isn't opened in the next
  async function open(jobs, { shown = () => {}, gone = () => false, stop = signal, installs: may = true, apace = false } = {}) {
    const [one] = jobs;
    const row = log.row(jobs.length === 1 ? `opened ${one.role} ${one.address}` : `opened ${jobs.length} pages as ${one.role}`, { detail: one.title });
    row.phase("looking for what is kept");
    let browser = null;
    const shut = () => { browser?.close().catch(() => {}); };
    stop.addEventListener("abort", shut, { once: true });
    try {
      await prepare();
      stop.throwIfAborted();
      setup = await setupPrint(repo, app, packages);
      const helds = new Map(), start = new Map(), left = new Set();
      for (const who of new Set(jobs.map((job) => job.who))) helds.set(who, await signinOf(who));
      // One that failed for a passing reason is tried once more each time
      const tries = (key) => (start.has(key) ? start.get(key) : start.set(key, (failed.get(key)?.tries ?? 0) + 1).get(key));
      const looked = () => jobs.map((job) => look(job, helds.get(job.who), tries));
      let now = looked(), installing = false;
      const need = () => now.flatMap((at, i) => (left.has(jobs[i]) ? [] : at.need));
      const tell = () => { if (!stop.aborted) shown(look(one, helds.get(one.who), tries).sides, installing); };
      if (need().length) {
        tell();
        row.phase("waiting for its turn", "wait");
        await inTurn(gone, stop, async () => {
          row.phase("its versions", "rows");
          await judge(jobs);
          now = looked();
          if (!may) for (const [i, at] of now.entries()) if (at.need.some((n) => installs(n.version))) left.add(jobs[i]);
          installing = need().some((n) => installs(n.version));
          if (installing) { tell(); tidyLater(); }
          for (let round = 0; need().length && round < 3; round++) {
            browser ??= await launchBrowser({ installs: false }).catch(() => null);
            if (!browser) return;
            const starts = byVersion(need()), take = (wanted) => takeVersion(browser, wanted, { kept: tell, under: row, stop });
            if (apace) for (const wanted of starts) await take(wanted); else await allEnded(starts.map(take));
            now = looked();
          }
        });
        stop.throwIfAborted();
        if (!browser && need().length && !gone()) { const reason = "The browser for historical pages is unavailable."; return jobs.map((job) => (left.has(job) ? null : { sides: [{ reason }, { reason }], boxes: null, alike: null })); }
      }
      const found = [];
      for (const [i, job] of jobs.entries()) {
        if (left.has(job)) { found.push(null); continue; }
        const sides = now[i].sides.map((s) => s ?? { reason: "The browser couldn’t finish opening this page.", retry: true });
        if (!outlined(sides)) {
          stop.throwIfAborted();
          browser ??= await launchBrowser({ installs: false }).catch(() => null);
          unlike.delete(sides.map((s) => s.html).join(" "));
          row.phase("its outlines", "rows");
          if (browser) await outline(browser, sides, job, row);
        }
        if (job.who && sides.some((s) => s.signin)) {
          asked.set(job.key, job);
          if (asked.size > MAX_ASKED) asked.delete(asked.keys().next().value);
        } else asked.delete(job.key);
        found.push({ sides, boxes: opened(sides) === 2 ? store.boxes(sides[0].html, sides[1].html) : null, groups: opened(sides) === 2 ? store.groups(sides[0].html, sides[1].html) : null, alike: alike(sides) });
      }
      const missing = jobs.length > 1 ? [found.filter((f) => f && opened(f.sides) < 2 && !f.sides.some((s) => s.absent)).length].filter(Boolean).map((n) => `${n} with a side that didn't open`)
        : found[0].sides.map((s, i) => (s.html || s.absent ? null : `${i ? "after" : "before"}: ${s.reason}`)).filter(Boolean);
      row.done([one.title, row.ran ? null : "both sides were kept", left.size ? `${left.size} left for when they are opened: their packages aren't installed` : null, ...missing].filter(Boolean).join(" · "), missing.length ? "warn" : null);
      return found;
    } finally {
      stop.removeEventListener("abort", shut);
      row.done();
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
  // whole: a side the page already holds says so (shown) in place of its HTML.
  // What it found is said to every open page as well (note)
  async function body(job, given, gone, stop) {
    const onPart = given && ((part) => { if (!stop.aborted) given(part); });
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
      const kind = job.kind ?? (boxes?.length ? "changed" : alike && job.rules.length ? "rule" : null);
      const rules = job.rules.length ? await pinnedRules(job.rules, sides) : null;
      if (!gone?.()) { note(job, sides); say(); }
      return { viewport, before, after, boxes, ...(boxes?.length && groups?.length ? { groups } : {}), ...(rules ? { rules } : {}), ...(kind ? { kind } : {}), ...(alike ? { alike } : {}) };
    }
  }

  // ---- What was found, for every open page ----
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
  // Where a comparison stands now that it was made. One with a side that may
  // open on another try isn't said to have none: it keeps its button
  function note(job, sides) {
    if (sides.some((s) => !s.html && !s.absent && s.retry)) return;
    const state = standing(job, sides), at = (all) => ((all[job.id] ??= {})[job.role] ??= {});
    at(settled)[job.path] = state;
    delete why[job.id]?.[job.role]?.[job.path];
    delete words[job.id]?.at[job.role]?.[job.path];
    if (state === "none") at(why)[job.path] = sides.find((s) => !s.html && !s.absent)?.reason ?? "A version of this page couldn’t be opened.";
    const lines = state === "ready" ? linesFor(words, job, sides) : [];
    if (lines.length) (words[job.id].at[job.role] ??= {})[job.path] = lines;
  }
  const noteRules = (id, ruled) => { if (ruled.length) rules[id] = ruled.map((rule) => ({ ...saidRule(rule), pages: rule.pages })); else delete rules[id]; };
  // Every open page hears of it, once
  let going = false;
  function say() {
    const text = JSON.stringify([going, settled, why, words, rules]);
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
    if (pid && pid !== process.pid) try { process.kill(pid, 0); return pid; } catch (error) { if (error.code === "EPERM") return pid; }
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(lock, String(process.pid));
    holding = true;
    return false;
  }
  // What is wanted next, the run under way, and the comparisons a run has
  // looked at: one that failed isn't made again by itself
  let wanted = null, fetching = null;
  const tried = new Set();
  // A change's pages of one journey, each of its versions started once, under
  // the deadline of one comparison
  async function aheadOf(entry, role, graph, { has, inJourney }) {
    const own = new AbortController(), stop = AbortSignal.any([signal, own.signal]);
    const timer = setTimeout(() => own.abort(), compareMs);
    try {
      const versions = await versionsOf(entry.recipe), [between, ruled] = await Promise.all([pagesOf.between(versions, signal), rulesOf.between(entry, versions)]);
      const paths = [...new Set([
        ...Object.keys(entry.byPage ?? {}).filter((path) => path.startsWith("/") && has.has(path)),
        ...pagesBeside(entry, graph, between).filter(inJourney), ...ruled.flatMap((rule) => rule.pages).filter((path) => has.has(path)),
      ])].sort();
      const jobs = [];
      for (const path of paths) {
        const job = await jobOf({ entry, path, role, graph, between, ruled });
        if (!tried.has(job.key)) jobs.push(job);
      }
      noteRules(entry.id, ruled);
      for (const job of jobs) tried.add(job.key);
      if (jobs.length) for (const [i, found] of (await open(jobs, { stop, installs: false, apace: true })).entries()) if (found) note(jobs[i], found.sides);
    } catch (error) {
      if (signal.aborted) throw error;
      log.say(own.signal.aborted ? `${changeName(entry) || "A change"} took too long to compare, so the garden stopped.` : `${changeName(entry) || "A change"} couldn’t be compared: ${String(error?.message ?? error).split("\n")[0]}`);
    } finally {
      clearTimeout(timer);
      say();
    }
  }
  // The first few changes that can be compared and have a page of the journey
  async function ahead({ graph, changes, role: asked, full }) {
    const roles = graph.roles ?? [], order = journeyOrder(roles).map((r) => r.name), role = order.includes(asked) ? asked : order[0];
    if (!role) return;
    const pages = (graph.nodes ?? []).filter((n) => n.type === "page"), all = new Set(pages.map((n) => n.path)), has = new Set(pages.filter((n) => n.role === role).map((n) => n.path));
    const accounts = new Set(roles.filter((r) => r.kind !== "context").map((r) => r.name));
    // One no longer in the app was in the journeys its address says (graph.mjs)
    const inJourney = (path) => (all.has(path) ? has.has(path) : !areaOf(path) || !accounts.has(areaOf(path)) || role === areaOf(path));
    // Not the whole history: only a commit's recipe is to be trusted
    const usable = (entry) => !!entry?.recipe && (full || !!entry.recipe.commit);
    const picked = (changes ?? []).filter((entry) => usable(entry) && Object.keys(entry.byPage ?? {}).some((path) => path.startsWith("/") && has.has(path))).slice(0, PREFETCH);
    for (const entry of picked) {
      // A comparison somebody waits for goes first
      while (answering.size && !signal.aborted) await pause(200);
      // Asked for again, with another list; or the journey's pictures are being taken again
      if (wanted || signal.aborted || !ready()) return;
      await aheadOf(entry, role, graph, { has, inJourney });
    }
  }
  // graph: the tree. changes: the whole history in hand, newest first. role:
  // the journey, the first in order where the tree has no such. full: whether
  // that is the whole history. Does nothing until ready(), and where another
  // process holds this app's comparisons. Asked again while it runs, it goes
  // on with the new list after the change in hand. It always ends
  function prefetch({ graph, changes, role = "guest", full = false } = {}) {
    if (closed || clearing || !graph || !ready()) return fetching ?? Promise.resolve();
    wanted = { graph, changes, role, full };
    fetching ??= (async () => {
      await prepare();
      await store.load({ again: true });
      const other = await locked();
      if (other) { wanted = null; log.say(`Process ${other} compares this app’s newest changes: here a page is compared when it is opened.`); return; }
      going = true;
      say();
      log.say("Comparing the newest changes.");
      try {
        while (wanted && !signal.aborted) {
          const now = wanted;
          wanted = null;
          await ahead(now);
        }
        if (!signal.aborted) log.say("The newest changes are compared. Any other is compared when it is opened.");
      } finally {
        going = false;
        if (!answering.size) await clearPrepared(out);
        await unlock();
      }
    })().catch((error) => { if (!signal.aborted) log.say(`Stopped: ${String(error?.message ?? error).split("\n")[0]}`); }).finally(() => {
      // One asked for as this ended
      const next = wanted;
      [fetching, wanted] = [null, null];
      if (signal.aborted) return;
      say();
      if (next) prefetch(next);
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
      if (found && !signal.aborted) note(job, found.sides);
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
    let done;
    clearing = new Promise((free) => { done = free; });
    try {
      controller.abort();
      pending.clear();
      asked.clear();
      wanted = null;
      while (fetching || reopened || answering.size) await Promise.allSettled([fetching, reopened, ...answering]);
      wanted = null;
      return await clear();
    } finally {
      // Nothing remembered outlives it
      for (const kept of [failed, unlike, tried]) kept.clear();
      pagesOf.clear();
      outside = createOutside();
      [settled, why, words, rules] = [{}, {}, {}, {}];
      await store.load({ again: true });
      if (!closed) ({ signal } = controller = new AbortController());
      clearing = null;
      done();
      if (!closed) say();
    }
  }

  // The change a comparison is asked of, as the history lists it: from what
  // is in hand where that can be trusted, else from the whole, waited for
  async function listedOf(id) {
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
    token, signedIn, prefetch, clearWith,
    // The comparisons being opened again after a sign-in, or null: { done, total, opened, waiting }
    get state() { return reopening; },
    // What has been found of each comparison looked at (pages, why, words,
    // rules), and whether the newest changes are being compared now (going)
    get comparisons() { return { going, pages: settled, why, words, rules }; },
    // Settles once all that was under way has ended, its versions with it
    close() {
      closing ??= (async () => {
        closed = true;
        wanted = null;
        controller.abort();
        clearTimeout(idle);
        for (const go of asking.splice(0)) go();
        while (fetching || reopened || answering.size) await Promise.allSettled([fetching, reopened, ...answering]);
        await unlock();
        await packages?.clear().catch(() => {});
      })();
      return closing;
    },
    // One comparison, made as it is asked for: it never waits for the
    // garden's pictures, and it ends by its deadline, with a side that says
    // so and may be tried again
    async compare({ header, search, graph, onPart, gone }) {
      if (header !== token) return { status: 403, body: {} };
      // Not one to open: the changes on the person's screen, which nothing
      // is done with since no comparison is made for being on it
      if (search.has("first")) return { status: 200, body: {} };
      const id = search.get("id"), path = search.get("path"), role = search.get("role");
      if (!path?.startsWith("/") || /^\/[\\/]/.test(path)) return { status: 404, body: {} };
      const own = new AbortController(), over = Symbol("over");
      let timer = null, begun = false;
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
          if (!has(entry) && !ruled.some((rule) => rule.pages.includes(path)) && !pagesBeside(entry, graph, between).includes(path)) return null;
          const job = await jobOf({ entry, path, role, graph, between, ruled });
          // A page's own commit says no rule of the change: its rules are the list's
          if (entry !== inside) noteRules(entry.id, ruled);
          return body(job, onPart, gone, stop);
        })();
        begun = true;
        answering.add(answer);
        try { const body = await answer; return body ? { status: 200, body } : { status: 404, body: {} }; } finally { answering.delete(answer); }
      })();
      whole.catch(() => {});
      try { const first = await Promise.race([whole, late]); if (first !== over) return first; } finally { clearTimeout(timer); }
      // Its version is ended, and it is not remembered: the next try may open
      own.abort();
      if (begun) await within(whole, ENDING);
      const side = { reason: LATE, retry: true };
      return { status: 200, body: { viewport, before: side, after: side, boxes: null } };
    },
  };
}
