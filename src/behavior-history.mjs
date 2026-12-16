import { execFile, fork } from "node:child_process";
import { readdir, realpath, rm } from "node:fs/promises";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { randomBytes } from "node:crypto";
import { comparisonVersions, withChangeTree } from "./change-copy.mjs";
import { behaviorExamples, matchesBehavior } from "./behavior-config.mjs";
import { behaviorKey, behaviorStore } from "./behavior-store.mjs";
import { stableJson } from "./archive.mjs";

const exec = promisify(execFile);
const worker = fileURLToPath(new URL("./behavior-worker.mjs", import.meta.url));
const runner = [2, process.version, process.platform, process.arch];
const HISTORY_LIMIT = 12;
const WORKER_MS = 12000;
const COMPARISON_MS = 100000;
const unavailable = (reason) => ({ state: "unavailable", reason });
const ready = (value) => value?.state === "ready";
const same = (a, b) => stableJson(a) === stableJson(b);
const supported = () => process.allowedNodeEnvironmentFlags.has("--allow-net");
const NEEDS_NODE = "Behaviour comparisons need Node.js 25 or later.";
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

function behaviorCaseKey(scenario, example) {
  return behaviorKey([scenario.id, example.id, inputOf(scenario, example)]);
}

function formatExample(scenario, { id, title }) {
  return { id, title, observe: scenario.observe.map(({ title, labels }) => ({ title, ...(labels ? { labels } : {}) })) };
}

export function createBehaviorHistory({ repo, out, context, history }) {
  const token = randomBytes(24).toString("hex");
  const store = behaviorStore(out);
  let active = null, closed = false, clearing = false;

  async function collect(version, scenario, examples, { app, replay = false, signal }) {
    if (!version.rev || !supported()) return examples.map(() => unavailable(version.reason ?? NEEDS_NODE));
    const identity = { rev: version.rev, files: version.files ?? {} };
    const keys = examples.map((example) => behaviorKey([runner, app ?? null, identity, inputOf(scenario, example)]));
    const results = replay ? examples.map(() => null) : await Promise.all(keys.map(async (key) => (await store.read("runs", key))?.result ?? null));
    if (results.every(ready)) return results;
    try {
      await withChangeTree({ repo, app, out, version, signal, treeRoot: join(store.dir, "worktrees") }, async (dir, copy) => {
        await removeOutsideLinks(copy);
        for (const [i, example] of examples.entries()) {
          signal.throwIfAborted();
          if (ready(results[i])) continue;
          const input = JSON.parse(stableJson(inputOf(scenario, example)));
          const first = await runWorker(dir, copy, input, signal);
          if (!ready(first)) {
            if (replay) await store.remove("runs", keys[i]);
            results[i] = first;
            continue;
          }
          const second = await runWorker(dir, copy, input, signal);
          const result = same(first, second) ? first : UNSTABLE;
          results[i] = result;
          if (ready(result)) await store.put("runs", keys[i], { runner, version: identity, input, result });
          else if (replay) await store.remove("runs", keys[i]);
        }
      });
    } catch (error) {
      const reason = ["This revision is unavailable.", "This revision has no app folder.", "A saved file is missing.", "A saved file could not be verified.", "A saved file could not be restored.", "A saved file points outside its original folder."].includes(error.message)
        ? error.message : "This version couldn't be prepared for the example.";
      return results.map((value) => value ?? unavailable(signal.aborted ? "The comparison stopped before checking this example." : reason));
    }
    return results;
  }

  async function compare(versions, app, scenario, replay, selected, signal) {
    const examples = replay && selected ? [selected] : behaviorExamples(scenario);
    const before = await collect(versions.before, scenario, examples, { app, replay, signal });
    const after = await collect(versions.after, scenario, examples, { app, replay, signal });
    const kept = await Promise.all(examples.map((example) => store.read("kept", behaviorCaseKey(scenario, example))));
    const states = examples.map((_, i) => (ready(before[i]) && ready(after[i]) ? (same(before[i], after[i]) ? "same" : "changed") : "unavailable"));
    const broken = kept.findIndex((row, i) => row && states[i] === "changed" && same(before[i], row.expected) && !same(after[i], row.expected));
    const index = [examples.findIndex((item) => item.id === selected?.id), broken, states.indexOf("changed"), states.indexOf("unavailable"), kept.findIndex(Boolean), 0].find((i) => i >= 0);
    const expected = kept[index]?.expected;
    return {
      state: states[index], example: formatExample(scenario, examples[index]), before: before[index], after: after[index],
      examples: examples.map(({ id, title }, i) => ({ id, title, state: states[i] })),
      counts: { changed: states.filter((s) => s === "changed").length, same: states.filter((s) => s === "same").length, unavailable: states.filter((s) => s === "unavailable").length },
      ...(expected ? { expected, matches: ready(after[index]) ? same(expected, after[index]) : null } : {}),
    };
  }

  async function timeline(versions, app, scenario, example, entries, signal) {
    const end = versions.after.rev;
    if (!end) return { reason: versions.after.reason, rows: [] };
    if (!supported()) return { reason: NEEDS_NODE, rows: [] };
    const { stdout } = await exec("git", ["-C", repo, "log", "--first-parent", `-${HISTORY_LIMIT + 1}`, "--format=%H%x09%cI%x09%s", end], { signal });
    const revisions = stdout.trimEnd().split("\n").filter(Boolean);
    const rows = [];
    let lastReady = null;
    const byCommit = new Map(entries.filter((e) => e.kind === "commit").map((e) => [e.recipe?.commit, e.id]));
    for (const line of revisions.slice(0, HISTORY_LIMIT).reverse()) {
      const [rev, date, ...subject] = line.split("\t");
      const [outcome] = await collect({ rev }, scenario, [example], { app, signal });
      const adjacent = lastReady?.index === rows.length - 1;
      const comparable = ready(outcome) && lastReady;
      const changed = comparable && !same(lastReady.outcome, outcome);
      const transition = adjacent && comparable ? changed : null;
      const range = changed && !adjacent ? { from: lastReady.rev, to: rev } : null;
      if (ready(outcome)) lastReady = { rev, index: rows.length, outcome };
      rows.push({ rev, date, title: subject.join(" ").slice(0, 200), id: byCommit.get(rev) ?? null, outcome, transition, ...(range ? { range } : {}) });
    }
    return { example: formatExample(scenario, example), rows, older: revisions.length > HISTORY_LIMIT, endsAtBase: Object.keys(versions.after.files ?? {}).length > 0 };
  }

  async function run({ action, entry, scenario, app, example, side, entries, signal }) {
    const versions = await comparisonVersions(repo, entry.recipe);
    if (action === "timeline") return timeline(versions, app, scenario, example, entries, signal);
    if (action === "keep") {
      const [result] = await collect(versions[side], scenario, [example], { app, signal });
      if (!ready(result)) return { reason: result.reason };
      signal.throwIfAborted();
      await store.put("kept", behaviorCaseKey(scenario, example), {
        expected: result, input: inputOf(scenario, example), title: example.title,
        source: { change: entry.id, side, version: versions[side] },
      });
      const [after] = side === "after" ? [result] : await collect(versions.after, scenario, [example], { app, signal });
      return { expected: result, matches: ready(after) ? same(result, after) : null };
    }
    return compare(versions, app, scenario, action === "replay", example, signal);
  }

  return {
    token,
    close() { closed = true; active?.controller.abort(); },
    async clearWith(clear) {
      clearing = true;
      active?.controller.abort();
      try { await active?.promise; return await clear(); }
      finally { clearing = false; }
    },
    async respond({ header, search }) {
      if (header !== token || closed) return { status: 403, body: { reason: "Open the local garden to compare behaviour." } };
      const action = search.get("action") ?? "compare", change = search.get("change"), id = search.get("scenario"), side = search.get("side");
      const { scenarios, app } = context();
      const scenario = scenarios.find((item) => item.id === id);
      const entries = (await history())?.changes ?? [];
      const entry = entries.find((item) => item.id === change);
      if (!scenario || !entry || !matchesBehavior(entry, scenario, app)) return { status: 404, body: { reason: "This change has no matching example." } };
      const example = behaviorExamples(scenario).find((item) => item.id === search.get("case"));
      const valid = (["compare", "replay"].includes(action) && (!search.has("case") || example)) || (example && (action === "timeline" || (action === "keep" && ["before", "after"].includes(side))));
      if (!valid) return { status: 400, body: { reason: "Choose an example to continue." } };
      if (closed || clearing) return { status: 409, body: { reason: "The garden is restarting. Try again when it is ready." } };
      const key = behaviorKey([action, change, entry.recipe ?? null, app, scenario, example ?? null, side]);
      if (active?.key === key) return active.promise;
      if (active) return { status: 409, body: { reason: "Another behaviour comparison is running. Try again when it finishes." } };
      const controller = new AbortController();
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(COMPARISON_MS)]);
      const promise = run({ action, entry, scenario, app, example, side, entries, signal }).then(
        (body) => ({ status: 200, body }),
        () => ({ status: 500, body: { reason: "Vibegarden couldn't finish the behaviour comparison." } }),
      ).finally(() => { active = null; });
      active = { key, promise, controller };
      return promise;
    },
  };
}
