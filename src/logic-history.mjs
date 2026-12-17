import { execFile, fork } from "node:child_process";
import { readdir, realpath, rm } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { randomBytes } from "node:crypto";
import { comparisonVersions, withChangeTree } from "./change-copy.mjs";
import { logicExamples, matchesLogic } from "./logic-config.mjs";
import { logicKey, logicStore } from "./logic-store.mjs";
import { stableJson } from "./archive.mjs";
import { NO_LOG, NO_ROW, changeName } from "./work-log.mjs";

const exec = promisify(execFile);
const worker = fileURLToPath(new URL("./logic-worker.mjs", import.meta.url));
const runner = [2, process.version, process.platform, process.arch];
const HISTORY_LIMIT = 12;
const WORKER_MS = 12000;
const COMPARISON_MS = 100000;
// Examples run side by side, and comparisons asked for at once
const WORKERS = Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2))), ASKED = 4;
const unavailable = (reason) => ({ state: "unavailable", reason });
const ready = (value) => value?.state === "ready";
const same = (a, b) => stableJson(a) === stableJson(b);
const supported = () => process.allowedNodeEnvironmentFlags.has("--allow-net");
const NEEDS_NODE = "Behaviour comparisons need Node.js 25 or later.";
// A version in words, and an answer, for the Dev panel
const versionName = (v) => (v.rev ? `${v.rev.slice(0, 8)}${Object.keys(v.files ?? {}).length ? " and uncommitted files" : ""}` : "no version");
const toldOf = (result) => (ready(result) ? `answered HTTP ${result.status}` : result?.reason ?? null);
const UNSTABLE = unavailable("Repeating this example produced different outcomes.");

function runWorker(dir, copy, input, signal) {
  return new Promise((done) => {
    const child = fork(worker, [], {
      cwd: dir,
      env: { TZ: "UTC", LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8" },
      execArgv: ["--permission", `--allow-fs-read=${worker}`, `--allow-fs-read=${copy}`, "--max-old-space-size=128"],
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      signal, killSignal: "SIGKILL",
    });
    let result;
    const timer = setTimeout(() => { result = unavailable("The handler took too long to answer the example."); child.kill("SIGKILL"); }, WORKER_MS);
    const finish = () => {
      clearTimeout(timer);
      done(result ?? unavailable("The isolated run stopped before it could compare this example."));
    };
    child.once("message", (message) => {
      // Match the stored representation so opening a cached run and replaying
      // it show the same values, even when JSON fields arrived in another order.
      result = ready(message) ? JSON.parse(stableJson(message)) : message;
    });
    child.once("close", finish);
    child.once("error", () => { result ??= unavailable("The isolated run couldn't start or was stopped."); });
    child.send({ ...input, dir }, () => {});
  });
}

// Node follows symlinks in its read allowance. Only links that stay inside
// this detached tree can be used by the historical handler or its imports.
async function removeOutsideLinks(copy) {
  const entries = await readdir(copy, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isSymbolicLink()) continue;
    const path = join(entry.parentPath ?? entry.path, entry.name);
    const target = await realpath(path).catch(() => null);
    if (!target?.startsWith(copy + sep)) await rm(path, { force: true });
  }
}

function observationOf(scenario) {
  return { module: scenario.module, method: scenario.method ?? "GET", path: scenario.path, clock: scenario.clock ?? null,
    observe: scenario.observe.map(({ pointer, source = "response" }) => ({ pointer, source })) };
}

function inputOf(scenario, example) {
  const { title, id, ...input } = example;
  return { ...observationOf(scenario), example: input };
}

function logicCaseKey(scenario, example) {
  return logicKey([scenario.id, example.id, inputOf(scenario, example)]);
}

function formatExample(scenario, { id, title }) {
  return { id, title, observe: scenario.observe.map(({ title, labels }) => ({ title, ...(labels ? { labels } : {}) })) };
}

// log: where the Dev panel hears of each comparison, version and example
// (src/work-log.mjs). push(): what `outcomes` says changed, for every open page
export function createLogicHistory({ repo, out, context, history, log = NO_LOG, push = () => {} }) {
  const token = randomBytes(24).toString("hex");
  const store = logicStore(out);
  // What is being asked for: key → { promise, controller, tell }
  const active = new Map();
  let closed = false, clearing = false;

  // Who runs next: those the person waits for, then the background's
  let free = WORKERS;
  const waiting = [];
  async function inWorker(quiet, work, held = () => {}) {
    if (free > 0 && !(quiet && active.size)) free--;
    else await new Promise((go) => waiting.push({ quiet, go }));
    held();
    try { return await work(); } finally { free++; next(); }
  }
  function next() {
    while (free > 0) {
      const i = waiting.findIndex((w) => !w.quiet), at = i >= 0 ? i : active.size ? -1 : 0;
      if (at < 0 || !waiting.length) return;
      free--;
      waiting.splice(at, 1)[0].go();
    }
  }

  // onResult(i, result): each example as it is known
  async function collect(version, scenario, examples, { app, replay = false, quiet = false, signal, onResult = () => {}, row = NO_ROW }) {
    try { return await collected(version, scenario, examples, { app, replay, quiet, signal, onResult, row }); } finally { row.done(); }
  }
  async function collected(version, scenario, examples, { app, replay, quiet, signal, onResult, row }) {
    const results = examples.map(() => null);
    const say = (i, result) => { results[i] = result; onResult(i, result); };
    const rest = (reason) => { row.done(reason, "warn"); for (const i of results.keys()) if (!results[i]) say(i, unavailable(reason)); return results; };
    if (!version.rev || !supported()) return rest(version.reason ?? NEEDS_NODE);
    const identity = { rev: version.rev, files: version.files ?? {} };
    const keys = examples.map((example) => logicKey([runner, app ?? null, identity, inputOf(scenario, example)]));
    row.phase("looking for kept answers");
    if (!replay) await Promise.all(keys.map(async (key, i) => {
      const result = (await store.read("runs", key))?.result;
      if (ready(result)) say(i, result);
    }));
    const had = results.filter(ready).length;
    if (had === examples.length) { row.done(`${had} kept from before`); return results; }
    try {
      signal.throwIfAborted();
      await withChangeTree({ repo, app, out, version, signal, treeRoot: join(store.dir, "worktrees"), row }, async (dir, copy) => {
        row.phase("removing links that lead outside");
        await removeOutsideLinks(copy);
        row.phase("running its examples", "rows");
        // Every one has ended before the tree goes
        const ended = await Promise.allSettled(examples.map(async (example, i) => {
          if (ready(results[i])) return;
          const input = JSON.parse(stableJson(inputOf(scenario, example)));
          const one = row.row(example.title);
          one.phase("waiting for a process", "wait");
          let begun = false;
          const once = () => inWorker(quiet, async () => { signal.throwIfAborted(); return runWorker(dir, copy, input, signal); }, () => { if (!begun) one.phase("running it twice", "app"); begun = true; });
          const [first, second] = await Promise.all([once(), once()]);
          signal.throwIfAborted();
          const result = !ready(first) ? first : same(first, second) ? first : UNSTABLE;
          one.phase("keeping the answer");
          if (ready(result)) await store.put("runs", keys[i], { runner, version: identity, input, result });
          else if (replay) await store.remove("runs", keys[i]);
          log.count(ready(result) ? "examples run" : "examples with no answer");
          one.done(toldOf(result), ready(result) ? null : "warn");
          say(i, result);
        }));
        const broken = ended.find((e) => e.status === "rejected");
        if (broken) throw broken.reason;
      });
      const missed = results.filter((r) => !ready(r)).length;
      row.done([`${examples.length - had} run`, had && `${had} kept from before`, missed && `${missed} with no answer`].filter(Boolean).join(" · "), missed ? "warn" : null);
    } catch (error) {
      const reason = ["This revision is unavailable.", "This revision has no app folder.", "A saved file is missing.", "A saved file could not be verified.", "A saved file could not be restored.", "A saved file points outside its original folder."].includes(error.message)
        ? error.message : "This version couldn't be prepared for the example.";
      // The page is told it couldn't be prepared; the Dev panel, why
      if (!signal.aborted && reason !== error.message) row.done(`${reason} ${String(error?.message ?? error).split("\n")[0]}`, "warn");
      return rest(signal.aborted ? "The comparison stopped before checking this example." : reason);
    }
    return results;
  }

  // What is said of the examples known so far, the others null. The one to
  // show is picked once no example still running could take its place
  function verdict(scenario, examples, before, after, kept, selected) {
    const states = examples.map((_, i) => (!before[i] || !after[i] ? null : ready(before[i]) && ready(after[i]) ? (same(before[i], after[i]) ? "same" : "changed") : "unavailable"));
    const open = states.indexOf(null), settled = (i) => i >= 0 && (open < 0 || i < open);
    const count = (state) => states.filter((s) => s === state).length;
    const said = {
      examples: examples.map(({ id, title }, i) => ({ id, title, state: states[i] })),
      counts: { changed: count("changed"), same: count("same"), unavailable: count("unavailable") },
    };
    const broken = kept.findIndex((row, i) => row && states[i] === "changed" && same(before[i], row.expected) && !same(after[i], row.expected));
    const chosen = examples.findIndex((item) => item.id === selected?.id), changed = states.indexOf("changed");
    let index;
    if (open < 0) index = [chosen, broken, changed, states.indexOf("unavailable"), kept.findIndex(Boolean), 0].find((i) => i >= 0);
    else if (chosen >= 0) index = states[chosen] ? chosen : -1;
    else if (settled(broken)) index = broken;
    else index = broken < 0 && settled(changed) && !kept.some((row, i) => row && !states[i]) ? changed : -1;
    if (index < 0) return said;
    const expected = kept[index]?.expected;
    return {
      state: states[index], example: formatExample(scenario, examples[index]), before: before[index], after: after[index], ...said,
      ...(expected ? { expected, matches: ready(after[index]) ? same(expected, after[index]) : null } : {}),
    };
  }

  async function compare(versions, app, scenario, replay, selected, signal, { quiet = false, onPart, row = NO_ROW } = {}) {
    const examples = replay && selected ? [selected] : logicExamples(scenario);
    const kept = await Promise.all(examples.map((example) => store.read("kept", logicCaseKey(scenario, example))));
    const sides = [versions.before, versions.after].map(() => examples.map(() => null));
    let told = 0;
    row.phase("its two versions", "rows");
    const [before, after] = await Promise.all([versions.before, versions.after].map((version, s) => collect(version, scenario, examples, {
      app, replay, quiet, signal, row: row.row(`${s ? "after" : "before"} · ${versionName(version)}`),
      onResult(i, result) {
        sides[s][i] = result;
        const done = examples.filter((_, k) => sides[0][k] && sides[1][k]).length;
        if (!onPart || done === told || done === examples.length) return;
        told = done;
        onPart({ done, total: examples.length, ...verdict(scenario, examples, ...sides, kept, selected) });
      },
    })));
    return verdict(scenario, examples, before, after, kept, selected);
  }

  async function timeline(versions, app, scenario, example, entries, signal, { onPart, row = NO_ROW } = {}) {
    const end = versions.after.rev;
    if (!end) return { reason: versions.after.reason, rows: [] };
    if (!supported()) return { reason: NEEDS_NODE, rows: [] };
    const { stdout } = await exec("git", ["-C", repo, "log", "--first-parent", `-${HISTORY_LIMIT + 1}`, "--format=%H%x09%cI%x09%s", end], { signal });
    const revisions = stdout.trimEnd().split("\n").filter(Boolean);
    const byCommit = new Map(entries.filter((e) => e.kind === "commit").map((e) => [e.recipe?.commit, e.id]));
    const lines = revisions.slice(0, HISTORY_LIMIT).reverse().map((line) => line.split("\t"));
    const outcomes = lines.map(() => null);
    // A revision still to be checked is a row with no outcome, and says
    // nothing of those after it until it is known
    const said = () => {
      const rows = [];
      let lastReady = null;
      for (const [i, [rev, date, ...subject]] of lines.entries()) {
        const outcome = outcomes[i];
        const adjacent = lastReady?.index === i - 1;
        const comparable = ready(outcome) && lastReady;
        const changed = comparable && !same(lastReady.outcome, outcome);
        const transition = adjacent && comparable ? changed : null;
        const range = changed && !adjacent ? { from: lastReady.rev, to: rev } : null;
        if (!outcome) lastReady = null;
        else if (ready(outcome)) lastReady = { rev, index: i, outcome };
        rows.push({ rev, date, title: subject.join(" ").slice(0, 200), id: byCommit.get(rev) ?? null, outcome, transition, ...(range ? { range } : {}) });
      }
      return { example: formatExample(scenario, example), rows, older: revisions.length > HISTORY_LIMIT, endsAtBase: Object.keys(versions.after.files ?? {}).length > 0 };
    };
    onPart?.(said());
    row.phase("its revisions", "rows");
    // Newest first: the change looked for is more often a recent one
    const queue = [...lines.keys()].reverse();
    await Promise.all(Array.from({ length: WORKERS }, async () => {
      while (queue.length) {
        const i = queue.shift();
        [outcomes[i]] = await collect({ rev: lines[i][0] }, scenario, [example], { app, signal, row: row.row(`${lines[i][0].slice(0, 8)} ${lines[i].slice(2).join(" ").slice(0, 80)}`) });
        if (outcomes.includes(null)) onPart?.(said());
      }
    }));
    return said();
  }

  async function run({ action, entry, scenario, app, example, side, entries, signal, onPart, row }) {
    row.phase("finding its versions");
    const versions = await comparisonVersions(repo, entry.recipe);
    if (action === "timeline") return timeline(versions, app, scenario, example, entries, signal, { onPart, row });
    if (action === "keep") {
      row.phase("its answer", "rows");
      const [result] = await collect(versions[side], scenario, [example], { app, signal, row: row.row(`${side} · ${versionName(versions[side])}`) });
      if (!ready(result)) return { reason: result.reason };
      signal.throwIfAborted();
      await store.put("kept", logicCaseKey(scenario, example), {
        expected: result, input: inputOf(scenario, example), title: example.title,
        source: { change: entry.id, side, version: versions[side] },
      });
      const [after] = side === "after" ? [result] : await collect(versions.after, scenario, [example], { app, signal, row: row.row(`after · ${versionName(versions.after)}`) });
      return { expected: result, matches: ready(after) ? same(result, after) : null };
    }
    return compare(versions, app, scenario, action === "replay", example, signal, { onPart, row });
  }
  const countsOf = ({ counts } = {}) => (counts ? ["changed", "same", "unavailable"].filter((k) => counts[k]).map((k) => `${counts[k]} ${k}`).join(" · ") : null);

  // ---- In the background ----
  // Every example of every change it matches, newest change first, so that
  // one opened is ready. What the person asks for goes before it
  const tried = new Map();
  let indexing = null, background = null, again = false, told = 0;
  // How each came out: the example's key in the history (garden.mjs) →
  // "changed", "same" or "unavailable". One not here is still to be looked at
  let outcomes = {};
  async function build(signal) {
    const { scenarios, app } = context(), next = {};
    const changes = (await history())?.changes ?? [], wanted = changes.flatMap((entry) => scenarios.filter((s) => matchesLogic(entry, s, app)).map((scenario) => ({ entry, scenario })));
    for (const [i, { entry, scenario }] of wanted.entries()) {
      if (signal.aborted) return;
      log.say(`${i} of ${wanted.length} comparisons ready.`);
      const key = logicKey([entry.recipe ?? null, app, scenario]);
      if (!tried.has(key)) {
        const row = log.row(scenario.title, { detail: changeName(entry) });
        let said;
        try {
          row.phase("finding its versions");
          said = await compare(await comparisonVersions(repo, entry.recipe), app, scenario, false, null, signal, { quiet: true, row });
          const missed = said.counts.unavailable;
          // All of it known from before: counted, no row of its own
          if (!signal.aborted && !missed && !row.deep) { row.discard(); log.count("kept from before"); }
          else {
            row.done(signal.aborted ? "stopped" : [changeName(entry), countsOf(said)].filter(Boolean).join(" · "), missed ? "warn" : null);
            log.count("comparisons made");
          }
        } catch (error) { row.done(`${changeName(entry)} · ${String(error?.message ?? error).split("\n")[0]}`, "warn"); throw error; }
        // An unavailable one isn't kept on disk: not tried again by itself
        if (signal.aborted) return;
        tried.set(key, said.counts.changed ? "changed" : said.counts.unavailable ? "unavailable" : "same");
      }
      const name = logicKey([entry.recipe ?? null, scenario]);
      next[name] = outcomes[name] = tried.get(key);
      if (Date.now() - told >= 1000) { told = Date.now(); push(); }
    }
    outcomes = next;
    log.say(wanted.length ? `All ${wanted.length} comparisons are done.` : "No change in the history touches the files of a logic example.");
  }
  function index() {
    again = true;
    if (closed || clearing || !supported()) return indexing ?? Promise.resolve();
    indexing ??= (async () => {
      while (again && !closed && !clearing) {
        again = false;
        background = new AbortController();
        await build(background.signal).catch((error) => { if (!background.signal.aborted) log.say(`Stopped: ${String(error?.message ?? error).split("\n")[0]}`); });
      }
    })().finally(() => { indexing = background = null; push(); });
    return indexing;
  }
  const abort = () => { background?.abort(); for (const { controller } of active.values()) controller.abort(); };

  return {
    token, index,
    // Why none could run here, or null
    get unsupported() { return supported() ? null : NEEDS_NODE; },
    // How the examples came out, and whether more are being looked at. None
    // can be where Node can't run them
    get outcomes() { return { going: !!indexing, states: outcomes }; },
    close() { closed = true; abort(); },
    async clearWith(clear) {
      clearing = true;
      abort();
      try {
        await Promise.all([indexing, ...[...active.values()].map((a) => a.promise)]);
        tried.clear();
        outcomes = {};
        return await clear();
      } finally { clearing = false; }
    },
    async respond({ header, search, onPart }) {
      if (header !== token || closed) return { status: 403, body: { reason: "Open the local garden to compare behaviour." } };
      const action = search.get("action") ?? "compare", change = search.get("change"), id = search.get("scenario"), side = search.get("side");
      const { scenarios, app } = context();
      const scenario = scenarios.find((item) => item.id === id);
      const entries = (await history())?.changes ?? [];
      const entry = entries.find((item) => item.id === change);
      if (!scenario || !entry || !matchesLogic(entry, scenario, app)) return { status: 404, body: { reason: "This change has no matching example." } };
      const example = logicExamples(scenario).find((item) => item.id === search.get("case"));
      const valid = (["compare", "replay"].includes(action) && (!search.has("case") || example)) || (example && (action === "timeline" || (action === "keep" && ["before", "after"].includes(side))));
      if (!valid) return { status: 400, body: { reason: "Choose an example to continue." } };
      if (closed || clearing) return { status: 409, body: { reason: "The garden is restarting. Try again when it is ready." } };
      const key = logicKey([action, change, entry.recipe ?? null, app, scenario, example ?? null, side]);
      // Asked for twice at once: run once, and both hear of it
      const under = active.get(key);
      if (under) {
        if (onPart) { under.tell.add(onPart); if (under.last) onPart(under.last); }
        return under.promise;
      }
      if (active.size >= ASKED) return { status: 409, body: { reason: "Other behaviour comparisons are running. Try again when they finish." } };
      const controller = new AbortController(), job = { controller, tell: new Set(onPart ? [onPart] : []), last: null };
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(COMPARISON_MS)]);
      active.set(key, job);
      const row = log.row(`${{ compare: "opened", replay: "run again", timeline: "its history", keep: "kept as expected" }[action]} · ${scenario.title}`, { detail: changeName(entry) });
      const promise = job.promise = run({ action, entry, scenario, app, example, side, entries, signal, row, onPart: (part) => { job.last = part; for (const tell of job.tell) tell(part); } }).then(
        (body) => { row.done([changeName(entry), countsOf(body), body.reason].filter(Boolean).join(" · "), body.reason || body.counts?.unavailable ? "warn" : null); return { status: 200, body }; },
        (error) => { row.done(signal.aborted ? "stopped: it took too long, or the garden was cleared" : String(error?.message ?? error).split("\n")[0], "warn"); return { status: 500, body: { reason: "Vibegarden couldn't finish the behaviour comparison." } }; },
      ).finally(() => { active.delete(key); next(); });
      return promise;
    },
  };
}
