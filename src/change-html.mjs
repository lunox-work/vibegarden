// A page before and after a change. Each side is a page of one version of the
// app: the version started from its own worktree (change-copy.mjs), the page
// opened and frozen (change-capture.mjs), and what it showed kept
// (change-store.mjs). The index takes them all in the background once the
// tree has its leaves, a version at a time; one the person opens first is
// taken at once, by the same code.
//
// A signed-in user's page opens without a sign-in first, as a sketch does
// (stand-in.mjs). Where a version stops at a sign-in all the same, both
// sides are opened again with the one saved for that user. With none saved,
// or one that doesn't get in, the page offers Sign in, and once a sign-in is
// saved (signedIn) every comparison stopped so is opened again, those the
// person had opened first. A visitor sent to sign in is the app as built.
// Specs: docs/specs/2026-12-15-changed-page-comparison-design.md,
// docs/specs/2026-12-16-history-index-design.md
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { launchBrowser } from "./browser.mjs";
import { capture, regions, versionAt, viewport, whyNot } from "./change-capture.mjs";
import { createPackages } from "./change-packages.mjs";
import { comparisonVersions, setupPrint, sweepCopies, withChangeCopy } from "./change-copy.mjs";
import { createStore, digest } from "./change-store.mjs";
import { journeyOrder } from "./journeys.mjs";

const TABS = 4, TRIES = 2, MAX_ASKED = 40;
const NO_ADDRESS = "The browser has no concrete address for this page.";
const pause = (ms) => new Promise((done) => { setTimeout(done, ms).unref?.(); });
const opened = (sides) => sides.filter((side) => side.html).length;

// Where a page is opened: a pattern's (/blog/:slug) at an address the garden
// has for it, this journey's own first, then any journey's, a sketch's last.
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
// null. push(): `state` or `indexing` changed, for every open page. ready():
// whether the index may work now (no picture pass under way)
export function createChangeHtml({ history, repo, app, out, signin = async () => null, push = () => {}, ready = () => true, packages = process.env.VIBEGARDEN_OLD_PACKAGES === "1" ? createPackages(out) : null }) {
  const token = randomUUID(), dir = join(out, "compare"), store = createStore(dir);
  const controller = new AbortController();
  const { signal } = controller;
  // Captures that failed and aren't kept on disk: key → { side, print, tries }
  const failed = new Map();
  // Each being taken now, so nobody takes it twice
  const taking = new Map();
  // Comparisons the person opened that stopped at a sign-in
  const asked = new Map();
  // Comparisons the person is waiting for: the index gives way
  let fronts = 0;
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
    const job = { id: entry.id, path, role, who, address, at: entry.at, journeys: (graph?.roles ?? []).map((x) => x.name).sort() };
    job.key = digest([job.id, entry.recipe, address, who, job.at]);
    if (/[:*[\]\\]/.test(address) || address.startsWith("//")) job.versions = [{ reason: NO_ADDRESS }, { reason: NO_ADDRESS }];
    else job.versions = await versionsOf(entry.recipe);
    return job;
  }
  const sketching = process.env.VIBEGARDEN_SKETCH !== "0";
  const keyOf = (job, version, held) => store.key(version.key, job.address, job.at, job.who, job.who ? job.journeys : null, held ? "signin" : sketching ? "open" : "visitor");

  // Where a comparison stands with the sign-in now saved: its two sides, or
  // the captures it still needs. tries: how often one that may pass is taken
  function look(job, held, tries) {
    const need = [];
    const pair = (held) => job.versions.map((version) => {
      if (version.reason) return { reason: version.reason };
      const key = keyOf(job, version, held), kept = store.get(key), miss = failed.get(key);
      if (kept && (kept.html || kept.setup === setup)) return kept;
      if (miss && miss.print === (held?.print ?? null) && (!miss.side.retry || miss.tries >= tries(key))) return miss.side;
      need.push({ key, version, job, held });
      return null;
    });
    let sides = pair(null);
    if (!need.length && job.who && held && sides.some((s) => s.signin)) {
      // Both sides with it, so what differs is the change, not who looks
      const again = pair(held);
      if (!need.length && opened(again) >= opened(sides)) sides = again;
    }
    return { sides, need };
  }

  // ---- Taking captures ----
  async function keep({ key, held }, side) {
    const tries = (failed.get(key)?.tries ?? 0) + 1;
    failed.delete(key);
    const { retry, ...entry } = side;
    const passing = retry || (held && !side.html);
    if (!passing) await store.set(key, side.html ? side : { ...entry, setup });
    else failed.set(key, { side, print: held?.print ?? null, tries });
  }
  // Every wanted page of one version, in one start of it. turn(): settles
  // when the next page may be taken
  async function takeVersion(browser, wanted, { quiet = false, turn = async () => {} } = {}) {
    const mine = [], others = [];
    for (const want of wanted) {
      const under = taking.get(want.key);
      if (under) { others.push(under); continue; }
      mine.push(want);
    }
    const queue = [...mine];
    if (queue.length) {
      try {
        await withChangeCopy({ repo, app, out, signal, version: queue[0].version, quiet, packages }, async (url, folder) => {
          const version = await versionAt(url, folder);
          await Promise.all(Array.from({ length: Math.min(TABS, queue.length) }, async () => {
            for (;;) {
              await turn();
              signal.throwIfAborted();
              const want = queue.shift();
              if (!want) return;
              // The person's own comparison took it meanwhile
              if (taking.has(want.key) || store.get(want.key)?.html) { others.push(taking.get(want.key)); continue; }
              const { job, held } = want;
              const work = capture(browser, version, { address: job.address, at: job.at, role: job.who ?? "guest", journeys: job.journeys, held }).then((side) => (signal.aborted ? null : keep(want, side)));
              taking.set(want.key, work);
              try { await work; } finally { taking.delete(want.key); }
            }
          }));
        });
      } catch (error) {
        signal.throwIfAborted();
        // The version itself didn't start: so for each page still wanted of it
        for (const want of queue) await keep(want, whyNot(error));
      }
    }
    await Promise.all(others);
  }
  const byVersion = (wanted) => {
    const groups = new Map();
    for (const want of wanted) (groups.get(want.version.key) ?? groups.set(want.version.key, new Map()).get(want.version.key)).set(want.key, want);
    return [...groups.values()].map((group) => [...group.values()]);
  };
  // Pairs that couldn't be compared, said so when they are opened
  const unlike = new Set();
  const outlined = ([{ html: a }, { html: b }]) => !a || !b || unlike.has(`${a} ${b}`) || store.boxes(a, b) !== null;
  // A kept page as HTML, or null once its files are gone
  const pageOf = (hash) => store.html(hash).catch(async (error) => { if (error.code !== "ENOENT") throw error; await store.drop(hash); return null; });
  async function outline(browser, [{ html: a }, { html: b }]) {
    const [before, after] = [await pageOf(a), await pageOf(b)];
    if (before === null || after === null) return;
    const areas = await regions(browser, before, after).catch(() => null);
    if (areas) await store.setBoxes(a, b, areas);
    else if (browser.isConnected()) unlike.add(`${a} ${b}`);
  }

  // One comparison, for the person waiting for it
  async function open(job) {
    fronts++;
    let browser = null;
    const shut = () => { browser?.close().catch(() => {}); };
    signal.addEventListener("abort", shut, { once: true });
    try {
      await prepare();
      setup = await setupPrint(repo, app, packages);
      const held = await signinOf(job.who), start = new Map();
      // One that failed for a passing reason is tried once more each time
      const tries = (key) => (start.has(key) ? start.get(key) : start.set(key, (failed.get(key)?.tries ?? 0) + 1).get(key));
      let now = look(job, held, tries);
      for (let round = 0; now.need.length && round < 3; round++) {
        browser ??= await launchBrowser({ installs: false }).catch(() => null);
        if (!browser) { const reason = "The browser for historical pages is unavailable."; return { sides: [{ reason }, { reason }], boxes: null }; }
        await Promise.all(byVersion(now.need).map((wanted) => takeVersion(browser, wanted)));
        now = look(job, held, tries);
      }
      const sides = now.sides.map((s) => s ?? { reason: "The browser couldn’t finish opening this page.", retry: true });
      if (!outlined(sides)) {
        browser ??= await launchBrowser({ installs: false }).catch(() => null);
        unlike.delete(sides.map((s) => s.html).join(" "));
        if (browser) await outline(browser, sides);
      }
      if (job.who && sides.some((s) => s.signin)) {
        asked.set(job.key, job);
        if (asked.size > MAX_ASKED) asked.delete(asked.keys().next().value);
      } else asked.delete(job.key);
      return { sides, boxes: opened(sides) === 2 ? store.boxes(sides[0].html, sides[1].html) : null };
    } finally {
      signal.removeEventListener("abort", shut);
      fronts--;
      await browser?.close().catch(() => {});
    }
  }
  async function body(job) {
    for (let again = false; ; again = true) {
      const { sides, boxes } = await open(job);
      const pages = await Promise.all(sides.map(({ html }) => (html ? pageOf(html) : null)));
      // The folder was cleared under it (a reset): taken again, once
      if (!again && sides.some(({ html }, i) => html && pages[i] === null)) continue;
      const [before, after] = sides.map(({ html, setup: _, ...side }, i) => {
        const { rev, files } = job.versions[i];
        return { ...(pages[i] !== null ? { html: pages[i] } : html ? { reason: "The browser couldn’t finish opening this page.", retry: true } : {}), ...side, ...(html && !files ? { revision: rev.slice(0, 8) } : {}) };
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
    if (pid && pid !== process.pid) try { process.kill(pid, 0); return true; } catch (error) { if (error.code === "EPERM") return true; }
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
  const turn = async () => { while (!signal.aborted && (fronts || !ready())) await pause(200); };
  async function build(graph) {
    await prepare();
    await store.load({ again: true });
    if (await locked()) return;
    const jobs = await plan(graph);
    let browser = null;
    const shut = () => { browser?.close().catch(() => {}); };
    signal.addEventListener("abort", shut);
    try {
      while (!signal.aborted && !wantedAgain) {
        await turn();
        setup = await setupPrint(repo, app, packages);
        const helds = new Map();
        for (const who of new Set(jobs.map((j) => j.who))) helds.set(who, await signinOf(who));
        const stands = jobs.map((job) => look(job, helds.get(job.who), () => TRIES));
        const next = stands.find((s) => s.need.length), drawn = stands.filter((s) => !s.need.length);
        const plain = drawn.filter((s) => !outlined(s.sides));
        tell(drawn.length - plain.length, jobs.length);
        if (!next && !plain.length) {
          const keys = new Set(), pairs = [];
          for (const job of jobs) for (const version of job.versions) if (version.key) for (const held of [null, helds.get(job.who)]) keys.add(keyOf(job, version, held));
          for (const { sides: [a, b] } of stands) if (a.html && b.html) pairs.push([a.html, b.html]);
          if (jobs.length && !fronts) await store.sweep(keys, pairs);
          // Every page they were for is kept
          await packages?.clear();
          break;
        }
        browser ??= await launchBrowser({ installs: false }).catch(() => null);
        if (!browser?.isConnected()) { if (!browser) break; browser = null; continue; }
        if (plain.length) {
          // Two pages alike in two comparisons are compared once
          const pairs = new Map(plain.map((s) => [`${s.sides[0].html} ${s.sides[1].html}`, s.sides]));
          const queue = [...pairs.values()];
          await Promise.all(Array.from({ length: 2 }, async () => {
            for (let sides; (await turn(), sides = queue.shift());) {
              if (signal.aborted) return;
              await outline(browser, sides);
            }
          }));
          continue;
        }
        const { key } = next.need[0].version;
        const wanted = byVersion(stands.flatMap((s) => s.need)).find((group) => group[0].version.key === key);
        await takeVersion(browser, wanted, { quiet: true, turn });
      }
    } finally {
      signal.removeEventListener("abort", shut);
      await browser?.close().catch(() => {});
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
        await build(now).catch(() => {});
      }
    })().finally(() => { running = null; if (!signal.aborted) tell(0, 0, true); });
    return running;
  }

  // ---- A sign-in saved ----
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
      if (held && look(job, held, () => 0).need.length) pending.set(job.key, job);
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
    close() { controller.abort(); unlock(); packages?.clear().catch(() => {}); },
    async compare({ header, search, graph }) {
      if (header !== token) return { status: 403, body: {} };
      const id = search.get("id"), path = search.get("path"), role = search.get("role");
      const entry = (await history())?.changes.find((change) => change.id === id);
      if (!entry || !Object.hasOwn(entry.byPage ?? {}, path) || !path?.startsWith("/") || /^\/[\\/]/.test(path)) return { status: 404, body: {} };
      return { status: 200, body: await body(await jobOf({ entry, path, role, graph })) };
    },
  };
}
