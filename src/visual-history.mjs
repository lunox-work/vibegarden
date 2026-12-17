// The visual history: a page before and after a change. Each side is a page of
// one version of the app: the version started from its own worktree
// (change-copy.mjs), the page opened and frozen (change-capture.mjs), and
// what it showed kept (change-store.mjs). The index takes them all in the
// background once the tree has its leaves, a few versions at a time, those on
// the person's screen first, and none that another version shows from the same
// files (change-files.mjs); one the person opens is taken at once, by the same
// code. What the code did, not how it looks, is logic-history.mjs.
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
// docs/specs/2026-12-16-history-index-design.md
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { availableParallelism, totalmem } from "node:os";
import { join } from "node:path";
import { launchBrowser } from "./browser.mjs";
import { areasOf, capture, shotOf, versionAt, viewport, whyNot } from "./change-capture.mjs";
import { furnishWith, wayNamed } from "./change-demo.mjs";
import { createPackages } from "./change-packages.mjs";
import { OTHER_PACKAGES, clearPrepared, comparisonVersions, setupPrint, sweepCopies, withChangeCopy } from "./change-copy.mjs";
import { createVersionFiles } from "./change-files.mjs";
import { createOutside } from "./change-outside.mjs";
import { createKept } from "./change-shot.mjs";
import { createStore, digest } from "./change-store.mjs";
import { journeyOrder } from "./journeys.mjs";
import { NO_LOG, changeName } from "./work-log.mjs";

const TABS = 4, TRIES = 2, MAX_ASKED = 40, MAX_FIRST = 60, MAX_SEEN = 200, FRONTS = 2, PAGES = 5, VERSIONS = 2, OUTLINES = 2;
// For every three cores and four gigabytes the index has five pages open, and
// two versions running: one is got ready while others are looked at
const lanesHere = () => Math.max(1, Math.min(4, Math.floor(availableParallelism() / 3), Math.floor(totalmem() / 4e9)));
// Where nothing is known yet of which opens the app's pages
export const DEMO_WAYS = ["answers", "inside", "hook"];
const NO_ADDRESS = "The browser has no concrete address for this page.";
// The clock a change's pages are opened with: the first of its month. One for
// many changes, so what one left is what the next began with, and never ahead
// of the change, when a saved sign-in may have run out
export const clockOf = (at) => (Number.isFinite(Date.parse(at)) ? `${new Date(at).toISOString().slice(0, 7)}-01T12:00:00.000Z` : null);
const pause = (ms) => new Promise((done) => { setTimeout(done, ms).unref?.(); });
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
// (change-demo.mjs). push(): `state` or `indexing` changed, for every open page.
// ready(): whether the index may work now (no picture pass under way). log:
// where the Dev panel hears of each version, page and outline (src/work-log.mjs)
export function createVisualHistory({ history, find = async () => null, repo, app, out, lanes = lanesHere(), signin = async () => null, ways = () => DEMO_WAYS, push = () => {}, ready = () => true, log = NO_LOG, packages = process.env.VIBEGARDEN_OLD_PACKAGES === "1" ? createPackages(out) : null }) {
  // compare/: the folder's name since 0.6.1, with every page taken so far
  const token = randomUUID(), dir = join(out, "compare"), store = createStore(dir), versionFiles = createVersionFiles(repo, app);
  // Ended and begun again by a reset (clearWith), for good by close()
  let outside = createOutside(), controller = new AbortController(), { signal } = controller, closed = false;
  // The comparisons being opened now
  const opens = new Set();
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
  // An old version's own packages, where the person asked for them on an open
  // comparison (VIBEGARDEN_OLD_PACKAGES asks for every version's)
  let wantedPackages = null;
  let idle = null;
  const packagesAsked = () => {
    clearTimeout(idle);
    // They take room on disk: gone once nobody has asked for a while
    idle = setTimeout(() => { wantedPackages?.clear().catch(() => {}); }, 15 * 60_000);
    idle.unref?.();
    return packages ?? (wantedPackages ??= createPackages(out));
  };
  let setup = null, reopening = null, indexing = null;

  const signinOf = async (who) => {
    const held = who && await signin(who).catch(() => null);
    return held ? { ...held, print: digest([held.cookies, held.storage]) } : null;
  };
  let prepared = null;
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
  async function jobOf({ entry, path, role, graph }) {
    const address = addressOf(graph, path, role);
    const r = (graph?.roles ?? []).find((x) => x.name === role);
    // The account that opens it: a context's is the user it belongs to
    const who = role === "guest" ? null : r?.kind === "context" ? String(r.user ?? "member").toLowerCase() : role;
    const job = { id: entry.id, title: changeName(entry), path, role, who, address, at: clockOf(entry.at), journeys: (graph?.roles ?? []).map((x) => x.name).sort() };
    job.key = digest([job.id, entry.recipe, address, who, job.at]);
    if (/[:*[\]\\]/.test(address) || address.startsWith("//")) job.versions = [{ reason: NO_ADDRESS }, { reason: NO_ADDRESS }];
    else job.versions = await versionsOf(entry.recipe);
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
  const openedAs = (job, { way, held }) => [job.address, job.at, job.who, job.who ? job.journeys : null, held ? "signin" : way ? `demo ${way}` : sketching && !job.who ? "open" : "visitor"];
  // Worked out once: every pass of the index asks for them all
  function keysOf(job, version, how) {
    const known = (job.keys ??= new Map()), as = openedAs(job, how), name = `${as.at(-1)} ${version.key}`;
    if (!known.has(name)) known.set(name, { key: store.key(version.key, ...as), page: store.key(...as) });
    return known.get(name);
  }
  const keyOf = (job, version, how) => keysOf(job, version, how).key;

  // Where a comparison stands with the sign-in now saved: its two sides, or
  // the captures it still needs. tries: how often one that may pass is taken.
  // install: a version that had other packages is taken with those
  function look(job, held, tries, install = false) {
    const need = [];
    const pair = (how) => job.versions.map((version) => {
      if (version.reason) return { reason: version.reason };
      const { held, way } = how, key = keyOf(job, version, how), kept = store.get(key), miss = failed.get(key);
      if (kept && (kept.html || (kept.setup === setup && !(install && kept.reason === OTHER_PACKAGES)))) return kept;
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
  async function alike({ key, page, version }) {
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
  // kept(): a page has come in, this run's or one it waited for
  // from: what installs a version's own packages, where that is asked for
  async function takeVersion(browser, wanted, { from = packages, lane = null, turn = async () => {}, more = async () => [], kept = () => {}, under = log } = {}) {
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
        try { if (!await alike(want)) return { want, done }; log.count("pages reused"); } catch (error) { done(); throw error; }
        done();
      }
    }
    const start = await draw();
    if (start) {
      const place = quiet ? null : placeOf();
      const row = under.row(`version ${versionName(start.want.version)}`, { detail: start.want.job.title });
      let next = start, came = 0, missed = 0;
      try {
        await withChangeCopy({ repo, app, out, signal, version: start.want.version, quiet, packages: from, lane: lane ?? `opened${place}`, furnish: copied(start.want) ? furnishWith(start.want.job.journeys) : null, row }, async (url, folder, framework, furnished) => {
          row.phase("its pages", "rows");
          const version = versionAt(url, folder, framework, furnished);
          const round = () => Promise.all(Array.from({ length: Math.min(TABS, queue.length + 1) }, async () => {
            for (;;) {
              const drawn = next ?? await draw();
              next = null;
              if (!drawn) return;
              const { want, done } = drawn, { job, held, way } = want;
              const page = row.row(`${job.role} ${job.address}`);
              if (quiet) { page.phase("waiting for a tab", "wait"); await seat(); }
              const shoot = () => capture(browser, version, { row: page, address: job.address, at: job.at, role: job.who ?? "guest", journeys: job.journeys, held, way, outside });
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
      const areas = pair && areasOf(...pair);
      if (areas) {
        await store.setBoxes(a, b, areas);
        log.count("outlines");
        row.done(said(areas.length ? `${areas.length} area${areas.length === 1 ? "" : "s"} differ${areas.length === 1 ? "s" : ""}` : "nothing differs"));
      } else {
        if (browser.isConnected()) unlike.add(`${a} ${b}`);
        row.done(said(failure ? `couldn't be compared: ${whyNot(failure).reason}` : "too unlike to outline"), failure ? "warn" : null);
      }
    } finally { row.done(); }
  }

  // One comparison, for the person waiting for it. shown(sides): each time a
  // side has come in, the other still null. gone(): nobody waits any more
  function open(job, shown, how) {
    const one = openNow(job, shown, how).finally(() => opens.delete(one));
    opens.add(one);
    return one;
  }
  async function openNow(job, shown = () => {}, { gone = () => false, install = false } = {}) {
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
      const looked = () => look(job, held, tries, install);
      let now = looked();
      const tell = () => { if (!signal.aborted) shown(looked().sides); };
      if (now.need.length) {
        tell();
        row.phase("waiting for its turn", "wait");
        await inTurn(gone, async () => {
          row.phase("its versions", "rows");
          now = looked();
          for (let round = 0; now.need.length && round < 3; round++) {
            browser ??= await launchBrowser({ installs: false }).catch(() => null);
            if (!browser) return;
            await Promise.all(byVersion(now.need).map((wanted) => takeVersion(browser, wanted, { kept: tell, under: row, ...(install ? { from: packagesAsked() } : {}) })));
            now = looked();
          }
        });
        if (!browser && now.need.length && !gone()) { const reason = "The browser for historical pages is unavailable."; return { sides: [{ reason }, { reason }], boxes: null }; }
      }
      const sides = now.sides.map((s) => s ?? { reason: "The browser couldn’t finish opening this page.", retry: true });
      if (!outlined(sides)) {
        browser ??= await launchBrowser({ installs: false }).catch(() => null);
        unlike.delete(sides.map((s) => s.html).join(" "));
        row.phase("its outlines", "rows");
        if (browser) await outline(browser, sides, job, row);
      }
      const missing = sides.map((s, i) => (s.html ? null : `${i ? "after" : "before"}: ${s.reason}`)).filter(Boolean);
      row.done([job.title, row.ran ? null : "both sides were kept", ...missing].filter(Boolean).join(" · "), missing.length ? "warn" : null);
      if (job.who && sides.some((s) => s.signin)) {
        asked.set(job.key, job);
        if (asked.size > MAX_ASKED) asked.delete(asked.keys().next().value);
      } else asked.delete(job.key);
      return { sides, boxes: opened(sides) === 2 ? store.boxes(sides[0].html, sides[1].html) : null };
    } finally {
      signal.removeEventListener("abort", shut);
      row.done();
      fronts--;
      await browser?.close().catch(() => {});
    }
  }
  // onPart({ viewport, before }) as a side comes in, and after both the pair
  // whole: a side the page already holds says so (shown) in place of its HTML
  async function body(job, onPart, how) {
    const said = {};
    let saying = Promise.resolve();
    const side = ({ html, setup: _, ...more }, i, page) => {
      const { rev, files } = job.versions[i];
      return { ...(page !== null ? { html: page } : html ? { reason: "The browser couldn’t finish opening this page.", retry: true } : {}), ...more, ...(more.reason === OTHER_PACKAGES && !packages ? { packages: true } : {}), ...(html && !files ? { revision: rev.slice(0, 8) } : {}) };
    };
    const shown = onPart && ((sides) => {
      for (const [i, now] of sides.entries()) {
        const name = i ? "after" : "before";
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
      const { sides, boxes } = await open(job, shown, how);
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
      return { viewport, before, after, boxes };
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
  // first. Two that open alike (an owner's and a member's) are one
  async function plan(graph) {
    const jobs = new Map(), order = journeyOrder(graph.roles).map((r) => r.name);
    const has = new Set(graph.nodes.filter((n) => n.type === "page").map((n) => `${n.role} ${n.path}`));
    for (const entry of (await history())?.changes ?? []) {
      for (const role of order) for (const path of Object.keys(entry.byPage ?? {}).sort()) {
        if (!path.startsWith("/") || !has.has(`${role} ${path}`)) continue;
        const job = await jobOf({ entry, path, role, graph });
        if (!jobs.has(job.key)) jobs.set(job.key, job);
      }
    }
    return [...jobs.values()];
  }
  let running = null, wantedAgain = null, told = 0;
  const tell = (done, total, now = false) => {
    const next = done < total ? { done, total } : null;
    if (JSON.stringify(next) === JSON.stringify(indexing)) return;
    indexing = next;
    if (!now && next && Date.now() - told < 1000) return;
    told = Date.now();
    push();
  };
  // Those on the person's screen first, then the rest of their journey's
  const rank = (job) => (job.role !== first.role ? 2 : first.ids.has(job.id) && (!first.path || first.path === job.path) ? 0 : 1);
  const turn = async () => {
    while (!signal.aborted && (fronts || !ready())) {
      log.say(fronts ? "Giving way to a comparison opened on the page." : "Paused while the garden takes its own pictures.");
      await pause(200);
    }
  };
  async function build(graph) {
    await prepare();
    await store.load({ again: true });
    const other = await locked();
    if (other) { log.say(`Process ${other} holds this app's index: it is built there.`); return; }
    const planned = async (graph) => {
      log.say("Working out what to compare.");
      const row = log.row("working out what to compare");
      try {
        row.phase("reading the history and its versions");
        const jobs = await plan(graph);
        row.done(`${jobs.length} comparisons in ${new Set(jobs.map((j) => j.id)).size} changes`);
        return jobs;
      } finally { row.done(); }
    };
    let jobs = await planned(graph);
    let browser = null, broken = null;
    const shut = () => { browser?.close().catch(() => {}); };
    signal.addEventListener("abort", shut);
    // What is under way: each version in a lane of its own, and outlines
    const work = new Set(), busy = new Set(), free = Array.from({ length: lanes * VERSIONS }, (_, i) => i), drawing = new Set();
    const begin = (run) => {
      const one = run().catch((error) => { broken ??= error; }).finally(() => work.delete(one));
      work.add(one);
    };
    const helds = new Map();
    const survey = async () => {
      for (const who of new Set(jobs.map((j) => j.who))) helds.set(who, await signinOf(who));
      return jobs.map((job) => ({ job, rank: rank(job), ...look(job, helds.get(job.who), () => TRIES) }));
    };
    const ordered = (list) => list.sort((a, b) => a.rank - b.rank);
    try {
      while (!signal.aborted && !broken) {
        await turn();
        // The history moved on: planned again, what runs left running
        if (wantedAgain) {
          const now = wantedAgain;
          wantedAgain = null;
          jobs = await planned(now);
        }
        setup = await setupPrint(repo, app, packages);
        const stands = await survey();
        const drawn = stands.filter((s) => !s.need.length), plain = drawn.filter((s) => !outlined(s.sides));
        tell(drawn.length - plain.length, jobs.length);
        log.say(`${drawn.length - plain.length} of ${jobs.length} comparisons ready${stands.length > drawn.length ? `, ${stands.length - drawn.length} waiting for a page` : ""}${plain.length ? `, ${plain.length} for outlines` : ""}.`);
        if (drawn.length === stands.length && !plain.length && !work.size) {
          const keys = new Set(), pairs = [];
          for (const job of seen.values()) {
            const held = await signinOf(job.who), { sides: [a, b] } = look(job, held, () => 0);
            for (const version of job.versions) if (version.key) for (const how of attempts(job, held)) keys.add(keyOf(job, version, how));
            if (a?.html && b?.html) pairs.push([a.html, b.html]);
          }
          for (const job of jobs) for (const version of job.versions) if (version.key) for (const how of attempts(job, helds.get(job.who))) keys.add(keyOf(job, version, how));
          for (const { sides: [a, b] } of stands) if (a.html && b.html) pairs.push([a.html, b.html]);
          if (jobs.length && !fronts) await store.sweep(keys, pairs);
          // Every page they were for is kept
          await packages?.clear();
          const short = stands.filter((s) => opened(s.sides) < 2).length;
          log.say(`All ${jobs.length} comparisons are done${short ? `, ${short} with a side that didn't open` : ""}.`);
          break;
        }
        if (!browser?.isConnected()) {
          browser = await launchBrowser({ installs: false }).catch(() => null);
          if (!browser) { log.say("Stopped: no browser could be started."); break; }
        }
        const here = browser;
        // Two pages alike in two comparisons are compared once
        for (const { sides, job } of ordered(plain)) {
          const pair = `${sides[0].html} ${sides[1].html}`;
          if (drawing.size >= OUTLINES * lanes) break;
          if (drawing.has(pair)) continue;
          drawing.add(pair);
          begin(() => outline(here, sides, job).finally(() => drawing.delete(pair)));
        }
        for (const wanted of byVersion(ordered(stands).flatMap((s) => s.need))) {
          const key = startOf(wanted[0]);
          if (!free.length) break;
          if (busy.has(key)) continue;
          busy.add(key);
          const lane = free.shift();
          const more = async () => (!here.isConnected() ? [] : byVersion((await survey()).flatMap((s) => s.need)).find((group) => startOf(group[0]) === key) ?? []);
          begin(() => takeVersion(here, wanted, { lane, turn, more }).finally(() => { busy.delete(key); free.unshift(lane); }));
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
  // The tree has its leaves, or the graph or the history moved on
  function index(graph) {
    wantedAgain = graph;
    running ??= (async () => {
      while (wantedAgain && !signal.aborted) {
        const now = wantedAgain;
        wantedAgain = null;
        await build(now).catch((error) => { if (!signal.aborted) log.say(`Stopped: ${String(error?.message ?? error).split("\n")[0]}`); });
      }
    })().finally(() => { running = null; if (!signal.aborted) tell(0, 0, true); });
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
    await prepare();
    for (const job of [...asked.values()]) {
      const held = await signinOf(job.who);
      if (look(job, held, () => 0).need.length) pending.set(job.key, job);
    }
    if (!pending.size || reopened) return reopened;
    reopened = reopen().finally(() => { reopened = null; reopening = null; });
    return reopened;
  }

  return {
    token, signedIn, index,
    // The comparisons being opened again after a sign-in, or null: { done, total, opened, waiting }
    get state() { return reopening; },
    // How far the index is, or null: { done, total }
    get indexing() { return indexing; },
    // clear() removes what was saved, with nothing of this running: what is
    // under way stops first, and nothing remembered outlives it
    async clearWith(clear) {
      controller.abort();
      for (const go of asking.splice(0)) go();
      wantedAgain = null;
      while (running || reopened || opens.size) await Promise.allSettled([running, reopened, ...opens]);
      try { return await clear(); } finally {
        for (const kept of [failed, unlike, asked, seen, pending]) kept.clear();
        outside = createOutside();
        await store.load({ again: true });
        indexing = null;
        if (!closed) { controller = new AbortController(); ({ signal } = controller); }
        push();
      }
    },
    close() { closed = true; controller.abort(); clearTimeout(idle); for (const go of asking.splice(0)) go(); unlock(); for (const set of [packages, wantedPackages]) set?.clear().catch(() => {}); },
    async compare({ header, search, graph, onPart, gone }) {
      if (header !== token) return { status: 403, body: {} };
      // Not one to open: the changes now on the person's screen, of one page
      // where its own history is open
      if (search.has("first")) {
        first = { role: search.get("role"), path: search.get("path"), ids: new Set(search.get("first").split(",").slice(0, MAX_FIRST)) };
        return { status: 200, body: {} };
      }
      const id = search.get("id"), path = search.get("path"), role = search.get("role");
      const listed = (await history())?.changes.find((change) => change.id === id);
      const entry = Object.hasOwn(listed?.byPage ?? {}, path) ? listed : await find(id);
      if (!entry || !Object.hasOwn(entry.byPage ?? {}, path) || !path?.startsWith("/") || /^\/[\\/]/.test(path)) return { status: 404, body: {} };
      const job = await jobOf({ entry, path, role, graph });
      if (entry !== listed) {
        seen.delete(job.key);
        seen.set(job.key, job);
        if (seen.size > MAX_SEEN) seen.delete(seen.keys().next().value);
      }
      return { status: 200, body: await body(job, onPart, { gone, install: search.get("packages") === "1" }) };
    },
  };
}
