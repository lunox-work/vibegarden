// `vibegarden before <test>` and `vibegarden after`: one feature change
// recorded as a pair. Before freezes one saved test and records it on the app
// as it is; after records the same frozen test on the changed app. Each side is staged,
// checked, then published under the output lock, so an interrupted finish
// leaves the baseline readable. Pairs live under <out>/pairs and never touch
// the full-run files (flow.json, history/, shots/, clips/)
import { copyFile, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { join, relative, resolve, isAbsolute, sep, posix } from "node:path";
import { randomBytes } from "node:crypto";
import { findApp } from "./routes/detect.mjs";
import { defaultOut, isDir, START_PLACEHOLDER, startCommand, suitePaths } from "./suite-paths.mjs";
import { loadTests } from "./tests/load.mjs";
import { fingerprint } from "./history.mjs";
import { physicalPath, withOutputLock } from "./output.mjs";
import { contextOptions } from "./browser.mjs";
import { CHANGE_ID, RECORDING_FILE } from "./pairs.mjs";
import { isLocalUrl } from "./util.mjs";
import { publicFailure, roleLabel } from "./tests/plain.mjs";
import { problemKey } from "./tests/run.mjs";
import { startApp, startCopy, sweepCopies, resolveCommit } from "./copy.mjs";
import { journeyRoles } from "./signin.mjs";

export const BEFORE_USAGE = 'vibegarden before <test> [--name "FEATURE"] [--url http://localhost:PORT] [--seed TEXT] [--reset <command>] [--allow-writes] [--config roles.json] [--out DIR] [--app DIR] [--tests FILE] [--at REV [--start "<command with {port}>"] [--install "<command>"]]';
export const AFTER_USAGE = "vibegarden after [--again] [--id CHANGE_ID] [--url http://localhost:PORT] [--reset <command>] [--allow-writes] [--config roles.json] [--out DIR]";
export const MANIFEST_VERSION = 1;
const FLAGS = {
  before: { "--name": "name", "--url": "url", "--out": "out", "--app": "app", "--tests": "tests", "--config": "config", "--reset": "reset", "--seed": "seed", "--at": "at", "--start": "start", "--install": "install" },
  after: { "--id": "id", "--url": "url", "--out": "out", "--config": "config", "--reset": "reset" },
};
const SIDES = ["before", "after"];

// `before <test>` and `after`, run in the app's folder. The journey comes
// from the test, the name from its title, the address from the running app
export function parseChangeArgs(argv, action) {
  const opt = { action, repo: ".", test: null, allowWrites: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") opt.help = true;
    else if (arg === "--allow-writes") opt.allowWrites = true;
    else if (action === "after" && arg === "--again") opt.again = true;
    else if (Object.hasOwn(FLAGS[action], arg)) {
      const value = argv[++i];
      if (value === undefined || value.startsWith("--")) throw new Error(`${arg} needs a value`);
      opt[FLAGS[action][arg]] = value;
    } else if (action === "before" && !arg.startsWith("-") && !opt.test) opt.test = arg;
    else throw new Error(`unknown argument ${arg}\nusage: ${action === "before" ? BEFORE_USAGE : AFTER_USAGE}`);
  }
  if (opt.help) return opt;
  if (action === "before" && !opt.test?.trim()) throw new Error(`before needs the id of the test to record\nusage: ${BEFORE_USAGE}`);
  if (opt.name !== undefined && !opt.name.trim()) throw new Error("--name needs the feature's name");
  if (opt.url !== undefined) {
    const url = new URL(opt.url);
    if (!isLocalUrl(url.href) || !["http:", "https:"].includes(url.protocol)) throw new Error("a change is recorded on a local URL only");
    opt.url = url.href;
  }
  if (opt.id && !CHANGE_ID.test(opt.id)) throw new Error(`${opt.id} is not a change id`);
  if (opt.reset !== undefined && !opt.reset.trim()) throw new Error("--reset needs a command");
  // A reset command says tests may save data
  if (opt.reset !== undefined) opt.allowWrites = true;
  // The Before side from a copy at an earlier commit. Commands come from the
  // command line only, like --reset; without --start, a Vite or Next app's
  // own command runs it (begin)
  if (opt.at !== undefined) {
    if (opt.start !== undefined && !opt.start.trim()) throw new Error("--start needs a command");
  } else if (opt.start !== undefined || opt.install !== undefined) throw new Error("--start and --install go with --at");
  if (opt.install !== undefined && !opt.install.trim()) throw new Error("--install needs a command");
  return opt;
}

// "Pricing annual savings" → pricing-annual-savings-3f9a
export function changeId(name, random = randomBytes(2).toString("hex")) {
  const slug = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48).replace(/-+$/, "");
  return `${slug || "change"}-${random}`;
}

// A clean git revision tells two versions of the app apart; a dirty one or
// none does not
export const reliable = (revision) => typeof revision === "string" && !!revision && !revision.endsWith("+dirty");

async function outFolder(opt, repo) {
  const out = await physicalPath(resolve(opt.out || defaultOut(opt.repo)));
  const fromRepo = relative(repo, out);
  if (!fromRepo || (!isAbsolute(fromRepo) && fromRepo !== ".." && !fromRepo.startsWith(`..${sep}`))) throw new Error("output must be outside the scanned repository");
  return out;
}

const readPair = async (dir) => {
  try { return JSON.parse(await readFile(join(dir, "pair.json"), "utf8")); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
};
async function writeJson(path, data) {
  const temp = `${path}.${process.pid}.${randomBytes(3).toString("hex")}`;
  await writeFile(temp, JSON.stringify(data, null, 2) + "\n");
  await rename(temp, path);
}
// The lock is held for a few renames; a pair command waits its turn rather
// than failing, so two finishes at once settle on one after side
async function locked(out, work, waitMs = 15000) {
  const end = Date.now() + waitMs;
  for (;;) {
    try { return await withOutputLock(out, work); }
    catch (error) {
      if (!/already being published/.test(error.message) || Date.now() > end) throw error;
      await new Promise((r) => setTimeout(r, 50));
    }
  }
}
const exists = (path) => stat(path).then((s) => s.size > 0, () => false);
const relPath = (side, path) => (path ? posix.join(side, path) : null);

// Runs the frozen test once into a staging folder and says whether the
// evidence is whole. A failed check is evidence; a missing file is not
async function recordSide({ pair, out, baseUrl, roles, reset, allowWrites, runner, revision, seed, say = () => {}, side: name, fromCopy = false }) {
  say(`Recording ${pair.frozen.test.id} ${name} the change…`);
  const root = join(out, "pairs");
  await mkdir(root, { recursive: true });
  const stage = await mkdtemp(join(root, ".stage-"));
  const info = {}, started = performance.now();
  // For the bubble, while the test runs
  const mark = join(root, RECORDING_FILE);
  await writeJson(mark, { id: pair.id, name: pair.name, side: name, at: new Date().toISOString(), pid: process.pid });
  try {
    const [result] = await runner({ baseUrl, tests: [pair.frozen.test], roles, out: stage, allowWrites, retry: false, settings: pair.frozen.settings, reset, info });
    const ms = Math.round(performance.now() - started);
    const incomplete = [];
    if (result.status === "not-run") incomplete.push(result.reason ?? "The test didn't run.");
    else if (!result.clip) incomplete.push(`No clip was recorded${result.clipError ? `: ${result.clipError}` : "."}`);
    else {
      for (const part of ["video", "captions"]) if (!(await exists(join(stage, result.clip[part])))) incomplete.push(`The clip's ${part === "video" ? "video" : "captions"} file is missing.`);
    }
    for (const [i, step] of result.steps.entries()) {
      if (!Number.isFinite(step.at)) continue;
      if (!step.screenshot || !(await exists(join(stage, step.screenshot)))) incomplete.push(`No screenshot was saved for step ${i + 1}.`);
    }
    const side = {
      revision, ...(fromCopy ? { fromCopy: true } : {}), seed: seed ?? null, at: new Date().toISOString(), ms, browser: info.browser ?? null,
      status: result.status, reason: result.reason ?? null, complete: !incomplete.length, incomplete,
      steps: result.steps, expect: result.expect, broken: result.broken, clip: result.clip, visits: result.visits, clipError: result.clipError ?? null,
      problems: result.problems ?? [],
    };
    return { stage, side };
  } catch (error) {
    await rm(stage, { recursive: true, force: true });
    throw error;
  } finally {
    await rm(mark, { force: true });
  }
}

// What the after side's page reported that the before side's didn't: page
// errors, console errors, failing requests. Null when there is nothing to
// compare; { known: false } when the before side is incomplete (or was
// recorded before problems were kept), so what is new can't be told
export function newProblems(pair) {
  const { before, after } = pair;
  if (!before || !after || after.status === "not-run") return null;
  if (!before.complete || !Array.isArray(before.problems)) return { known: false };
  const seen = new Set(before.problems.map(problemKey));
  const fresh = (after.problems ?? []).filter((p) => !seen.has(problemKey(p)));
  return { known: true, errors: fresh.filter((p) => p.kind !== "request"), requests: fresh.filter((p) => p.kind === "request") };
}
// POST /rest/v1/plans (500); a request with no answer has no status
export const requestText = (p, { status = true } = {}) => `${p.method} ${p.path}${status && p.status ? ` (${p.status})` : ""}`;

// The staged side's paths, once it sits at <pair>/<name>/
function placeSide(side, name) {
  return {
    ...side,
    steps: side.steps.map((step) => ({ ...step, screenshot: relPath(name, step.screenshot) })),
    clip: side.clip ? Object.fromEntries(Object.entries(side.clip).map(([k, v]) => [k, relPath(name, v)])) : null,
  };
}

// One file to open: the manifest plus every flat file's bytes, so a person
// picks or drops one file instead of a folder's worth. Written beside the
// folder by rename, so an interrupted write leaves the previous one readable
const MEDIA = { png: "image/png", webm: "video/webm", vtt: "text/vtt" };
export const oneFileName = (id) => `${id}.vibegarden.json`;
async function writeOneFile(folder, manifest, path) {
  const files = {};
  for (const name of (await readdir(folder)).sort()) {
    const type = MEDIA[name.split(".").at(-1)];
    if (type) files[name] = { type, data: (await readFile(join(folder, name))).toString("base64") };
  }
  const temp = `${path}.${process.pid}.${randomBytes(3).toString("hex")}`;
  try {
    await writeFile(temp, JSON.stringify({ ...manifest, files }) + "\n");
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
  return (await stat(path)).size;
}
// 4.2 MB, 620 KB
export const fileSize = (bytes) => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);
const sizeOf = (path) => stat(path).then((s) => s.size, () => null);

// The portable copy a viewer opens: one manifest and flat, unique file
// names, as a folder and as one file beside it. Nothing private goes in: no
// absolute path, URL, session, raw error or command
export async function writeEvidence(dir, pair) {
  const temp = join(dir, `.evidence-${randomBytes(3).toString("hex")}`);
  await mkdir(temp);
  const copy = async (from, name) => {
    if (!from || !(await exists(join(dir, from)))) return null;
    await copyFile(join(dir, from), join(temp, name));
    return name;
  };
  const exportSide = async (name, side) => {
    if (!side) return null;
    const stem = `${pair.id}.${name}`;
    const steps = [];
    for (const [i, step] of side.steps.entries()) steps.push({ text: step.text, at: step.at ?? null, ms: step.ms ?? null, screenshot: await copy(step.screenshot, `${stem}.step-${i + 1}.png`) });
    const video = side.clip ? await copy(side.clip.video, `${stem}.webm`) : null;
    const captions = side.clip ? await copy(side.clip.captions, `${stem}.vtt`) : null;
    return {
      revision: side.revision, ...(side.fromCopy ? { fromCopy: true } : {}), at: side.at, ms: side.ms, status: side.status, reason: side.reason, complete: side.complete, incomplete: side.incomplete,
      steps,
      checks: side.expect.map((check) => ({ text: check.text, held: check.held, saw: check.saw ? publicFailure(check) : null, at: check.at ?? null, ms: check.ms ?? null })),
      broken: side.broken ? { step: side.broken.step, expect: side.broken.expect, saw: publicFailure(side.broken) } : null,
      clip: video ? { video, captions, poster: steps.map((s) => s.screenshot).filter(Boolean).at(-1) ?? null } : null,
      // Counts and request lines only: console text can hold addresses and
      // tokens, so it stays in pair.json
      problems: Array.isArray(side.problems) ? { errors: side.problems.filter((p) => p.kind !== "request").length, requests: side.problems.filter((p) => p.kind === "request").map((p) => requestText(p)) } : null,
    };
  };
  const news = newProblems(pair);
  const { frozen } = pair, view = contextOptions(frozen.settings).viewport;
  const manifest = {
    vibegarden: "evidence", version: MANIFEST_VERSION, kind: "change",
    id: pair.id, name: pair.name, role: frozen.test.role, page: frozen.test.page,
    test: { id: frozen.test.id, label: frozen.test.title },
    steps: pair.lines.steps, checks: pair.lines.checks, seed: pair.seed ?? null, drift: pair.drift ?? null,
    capture: { profile: "desktop", viewport: view, deviceScaleFactor: 1, touch: false, mobile: false, browser: pair.before?.browser ?? null },
    before: await exportSide("before", pair.before), after: await exportSide("after", pair.after),
    newProblems: news && (news.known ? { known: true, errors: news.errors.length, requests: news.requests.map((p) => requestText(p)) } : { known: false }),
  };
  await writeFile(join(temp, oneFileName(pair.id)), JSON.stringify(manifest, null, 2) + "\n");
  try {
    await writeOneFile(temp, manifest, join(dir, oneFileName(pair.id)));
  } catch (error) {
    await rm(temp, { recursive: true, force: true });
    throw error;
  }
  await rm(join(dir, "evidence"), { recursive: true, force: true });
  await rename(temp, join(dir, "evidence"));
  return join(dir, "evidence");
}

async function context(opt) {
  const repo = await realpath(resolve(opt.repo));
  const out = await outFolder(opt, repo);
  // A copy a killed begin --at left behind goes first
  await sweepCopies(out);
  const roles = await journeyRoles(repo, opt.config);
  const reset = opt.reset ? (await import("./cli.mjs")).resetRunner(opt.reset, repo, opt.say ?? (() => {})) : null;
  const revision = await (await import("./cli.mjs")).gitCommit(repo);
  return { repo, out, roles, reset, revision };
}

async function loadSuite(repo, out, { app, tests }) {
  const found = await findApp(repo, app ?? null);
  const paths = await suitePaths(repo, out, tests ?? null, found.rel || null);
  return { paths, appRel: found.rel || "", set: await loadTests({ generatedPath: paths.generated, userPath: paths.user }) };
}

// Stops the copy when the command is interrupted, then exits as it would have
const SIGNALS = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 };
// Synchronous on purpose: Playwright's own handlers exit the process as soon
// as the browser closes, which would cut off any await here
function onInterrupt(stopNow) {
  const handlers = Object.keys(SIGNALS).map((signal) => {
    const handler = () => { stopNow(); process.exit(128 + SIGNALS[signal]); };
    process.once(signal, handler);
    return [signal, handler];
  });
  return () => { for (const [signal, handler] of handlers) process.off(signal, handler); };
}

export async function begin(opt, { runner } = {}) {
  runner ??= (await import("./tests/run.mjs")).runTests;
  const { repo, out, roles, reset, revision: checkoutRevision } = await context(opt);
  const { paths, appRel, set } = await loadSuite(repo, out, opt);
  const test = set.tests.find((t) => t.id === opt.test);
  if (!test) {
    // Ids that have every part of the one asked for: pricing.yearly → pricing.custom.yearly
    const parts = opt.test.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    const near = set.tests.filter((t) => parts.every((part) => t.id.toLowerCase().includes(part))).map((t) => t.id).slice(0, 3);
    throw new Error(`No test with id ${opt.test} in ${[paths.generated, paths.user].filter(Boolean).join(" or ")}${near.length ? `. Did you mean ${near.join(", ")}?` : "."}`);
  }
  // A saved sign-in belongs to the app's own address, and a session kept in
  // localStorage won't apply on the copy's port
  if (opt.at !== undefined && test.role !== "guest") throw new Error("--at records Visitor tests only for now: a saved sign-in belongs to the app's own address.");
  if (opt.at !== undefined) await resolveCommit(repo, opt.at);
  const start = opt.at === undefined ? null : opt.start ?? await startCommand(join(repo, appRel));
  if (start === START_PLACEHOLDER) throw new Error("--at needs --start here: the command that runs the app, with {port} where the port goes.");
  const { source, ...definition } = test;
  const name = (opt.name ?? test.title ?? test.label ?? test.id).trim();
  const pair = {
    version: 1, id: changeId(name), name, createdAt: new Date().toISOString(), seed: opt.seed ?? null,
    // Where the suite was read from, so finish compares against the same files
    suite: { app: opt.app ?? null, tests: opt.tests ? resolve(opt.tests) : null },
    frozen: { test: definition, settings: set.settings, fingerprints: { steps: fingerprint(test.steps), checks: fingerprint(test.expect), settings: fingerprint(set.settings) } },
    lines: null, before: null, after: null, drift: null,
  };
  // From a copy at an earlier commit, or from the app as it runs now
  let copy = null, stopNow = null, recorded;
  const release = opt.at !== undefined ? onInterrupt(() => stopNow?.()) : () => {};
  try {
    if (opt.at !== undefined) {
      copy = await startCopy({ repo, appRel, out, id: pair.id, rev: opt.at, start, installCommand: opt.install ?? null, baseUrl: opt.url, say: opt.say, ...(opt.copyWaitMs ? { waitMs: opt.copyWaitMs } : {}), onStop: (_, now) => { stopNow = now; } });
    }
    recorded = await recordSide({ pair, out, baseUrl: copy?.url ?? opt.url, roles, reset, allowWrites: opt.allowWrites, runner, revision: copy?.short ?? checkoutRevision, seed: opt.seed, say: opt.say, side: "before", fromCopy: !!copy });
  } finally {
    await copy?.stop();
    release();
  }
  const { stage, side } = recorded;
  pair.lines = { steps: side.steps.map((s) => s.text), checks: side.expect.map((c) => c.text) };
  const dir = join(out, "pairs", pair.id);
  try {
    return await locked(out, async () => {
      await mkdir(dir);
      await rename(stage, join(dir, "before"));
      pair.before = placeSide(side, "before");
      await writeJson(join(dir, "pair.json"), pair);
      const evidence = await writeEvidence(dir, pair);
      const file = join(dir, oneFileName(pair.id));
      return { out, dir, evidence, file, bytes: await sizeOf(file), pair, repo };
    });
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

// The current suite against the frozen test: what drifted, said once
function driftOf(pair, set) {
  const now = set.tests.find((t) => t.id === pair.frozen.test.id);
  if (!now) return "The test is no longer in the test files. This change used the steps and checks saved at begin.";
  const f = pair.frozen.fingerprints;
  if (fingerprint(now.steps) !== f.steps || fingerprint(now.expect) !== f.checks || fingerprint(set.settings) !== f.settings) return "The test file changed since begin. This change used the steps and checks saved then.";
  return null;
}

// The one change begun and not finished, for `after` without --id
async function openChange(out) {
  const root = join(out, "pairs");
  const ids = (await readdir(root).catch(() => [])).filter((name) => CHANGE_ID.test(name));
  const open = [];
  for (const id of ids) {
    const pair = await readPair(join(root, id)).catch(() => null);
    if (pair?.before && !pair.after) open.push(pair);
  }
  if (!open.length) throw new Error("No change is waiting for its after side. Start one with vibegarden before <test>.");
  if (open.length > 1) {
    const list = open.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).map((p) => `  ${p.id} · ${p.name}`);
    throw new Error(`${open.length} changes are waiting for their after side. Name one with --id:\n${list.join("\n")}`);
  }
  return open[0].id;
}

// The change begun last, for `after --again` without --id
async function latestChange(out) {
  const root = join(out, "pairs");
  const pairs = [];
  for (const id of (await readdir(root).catch(() => [])).filter((name) => CHANGE_ID.test(name))) {
    const pair = await readPair(join(root, id)).catch(() => null);
    if (pair?.before) pairs.push(pair);
  }
  if (!pairs.length) throw new Error("No change is recorded yet. Start one with vibegarden before <test>.");
  return pairs.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).at(-1).id;
}

// A finished pair asked to finish again
function finished(pair, revision) {
  const after = pair.after.revision;
  if (reliable(revision) && reliable(after) && revision !== after) throw new Error(`Change ${pair.id} already finished with the app at ${after}; it is now at ${revision}. Record it again with vibegarden after --again, or start a new one with vibegarden before ${pair.frozen.test.id}.`);
  const sure = reliable(revision) && revision === after;
  return { saved: true, note: sure ? null : "This change already finished. To record its after side again, run vibegarden after --again." };
}

export async function finish(opt, { runner } = {}) {
  runner ??= (await import("./tests/run.mjs")).runTests;
  const { repo, out, roles, reset, revision } = await context(opt);
  const id = opt.id ?? await (opt.again ? latestChange(out) : openChange(out));
  const dir = join(out, "pairs", id);
  const pair = await readPair(dir);
  if (!pair?.before) throw new Error(`No change ${id} in ${join(out, "pairs")}. Start one with vibegarden before <test>.`);
  const evidence = join(dir, "evidence"), file = join(dir, oneFileName(id));
  // --again records the after side once more: the frozen test is the same,
  // only the app moved on
  if (pair.after && !opt.again) {
    const result = finished(pair, revision);
    // A pair finished before the one file existed gets it now
    if (!(await isDir(evidence)) || !(await exists(file))) await locked(out, () => writeEvidence(dir, pair));
    return { out, dir, evidence, file, bytes: await sizeOf(file), pair, repo, ...result };
  }
  if (reliable(revision) && revision === pair.before.revision) throw new Error(`The app is still at ${revision}, as when this change began. Make or pull the change, then run vibegarden after again.`);
  let drift = null;
  try { drift = driftOf(pair, (await loadSuite(repo, out, { app: opt.app ?? pair.suite?.app, tests: opt.tests ?? pair.suite?.tests })).set); }
  catch { drift = "The test files couldn't be read. This change used the steps and checks saved at begin."; }
  const { stage, side } = await recordSide({ pair, out, baseUrl: opt.url, roles, reset, allowWrites: opt.allowWrites, runner, revision, seed: pair.seed, say: opt.say, side: "after" });
  try {
    return await locked(out, async () => {
      // Read again under the lock: another finish may have won
      const current = await readPair(dir);
      if (current.after && !opt.again) return { out, dir, evidence, file, bytes: await sizeOf(file), pair: current, repo, ...finished(current, revision) };
      // An after folder pair.json doesn't name is an interrupted finish's
      await rm(join(dir, "after"), { recursive: true, force: true });
      await rename(stage, join(dir, "after"));
      const next = { ...current, after: placeSide(side, "after"), drift };
      await writeJson(join(dir, "pair.json"), next);
      await writeEvidence(dir, next);
      return { out, dir, evidence, file, bytes: await sizeOf(file), pair: next, repo, saved: false, note: null };
    });
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

// ---------- What the command prints -------------------------------------------------------------
const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;
const RESULT = { passed: "Works", failed: "Broken", "not-run": "Pending" };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const listed = (items) => `${items.slice(0, 3).join(", ")}${items.length > 3 ? ` and ${items.length - 3} more` : ""}`;
// The After line's part about problems the page reported, or nothing
export function problemsPart(news) {
  if (!news) return [];
  if (!news.known) return ["can't tell what's new: the before side is incomplete"];
  const parts = [];
  if (news.errors.length) parts.push(`${plural(news.errors.length, "new error", "new errors")} in the page`);
  if (news.requests.length) parts.push(`${plural(news.requests.length, "request now fails", "requests now fail")} (${listed(news.requests.map((p) => requestText(p, { status: false })))})`);
  return parts.length ? parts : ["no new errors in the page"];
}
export function sideLine(name, side, news = null) {
  const word = name === "before" ? "Before" : "After";
  if (!side) return `${word}: not recorded yet`;
  const app = side.revision ? `app at ${side.revision}${side.fromCopy ? ", started from a copy" : ""}` : "app revision unknown (not in git)";
  if (!side.complete) return `${word}: incomplete · ${side.incomplete.join(" ")} · ${app}`;
  const failure = side.status === "failed" ? ` · ${publicFailure(side.broken) ?? "didn't hold"}` : "";
  const problems = problemsPart(news).map((part) => ` · ${part}`).join("");
  return `${word}: ${RESULT[side.status]}${failure}${problems} · ${app} · recorded in ${seconds(side.ms)}`;
}

export const fileLine = (file, bytes) => `File: ${file} (${bytes == null ? "" : `${fileSize(bytes)}; `}choose it with Open a change in the garden, or drop it there)`;

export function changeLines({ pair, file, bytes, repo, saved = false, note = null }, opt) {
  const t = pair.frozen.test;
  const lines = [`Change: ${pair.id} · ${pair.name}`, `Test: ${t.title} · ${roleLabel({ name: t.role })} · ${t.page}`];
  if (saved) lines.push("Already finished: these are the saved results.");
  lines.push(sideLine("before", pair.before));
  if (pair.after || opt.action === "after") lines.push(sideLine("after", pair.after, newProblems(pair)));
  if (pair.drift) lines.push(pair.drift);
  if (note) lines.push(note);
  lines.push(fileLine(file, bytes));
  if (!pair.after) lines.push(`Next: ${pair.before?.fromCopy ? "when your app shows the change," : "make the change, then"} run: vibegarden after`);
  return lines;
}

const incomplete = (pair) => SIDES.some((name) => pair[name] && !pair[name].complete);

// The address of a change's page: in the app's own dev server when it serves
// a garden (`vibegarden init`), else in the live garden beside it, else how
// to open one
const LIVE_GARDEN = "http://localhost:5199";
export async function seeLine(id, appUrl, { serves } = {}) {
  serves ??= (await import("./host/proxy.mjs")).servesGarden;
  for (const origin of [new URL(appUrl).origin, LIVE_GARDEN]) if (await serves(origin)) return `See it: ${origin}/vibegarden/change/${id}`;
  return `See it: run vibegarden, then open ${LIVE_GARDEN}/vibegarden/change/${id}`;
}

// `vibegarden before <test>` and `vibegarden after`. With no dev server
// answering, the app is started for the recording and stopped after it
// (startApp); `before --at` records from its copy and needs neither
export async function changeMain(argv, action, { runner, log = console.log, progress = (line) => process.stderr.write(line + "\n"), appWaitMs } = {}) {
  const opt = parseChangeArgs(argv, action);
  if (opt.help) { log(action === "before" ? BEFORE_USAGE : AFTER_USAGE); return; }
  opt.say = progress;
  let temporary = null, stopNow = null, release = () => {}, served = false, result;
  try {
    if (!opt.url) {
      const { configuredPort, runningApp } = await import("./host/proxy.mjs");
      const dir = opt.app ? join(resolve(opt.repo), opt.app) : resolve(opt.repo);
      const found = await runningApp(dir);
      if (found) opt.url = found.href;
      else if (opt.at !== undefined) opt.url = `http://localhost:${(await configuredPort(dir)) ?? 5173}/`;
      else {
        release = onInterrupt(() => stopNow?.());
        temporary = await startApp({ dir, say: progress, ...(appWaitMs ? { waitMs: appWaitMs } : {}), onStop: (_, now) => { stopNow = now; } });
        if (!temporary) throw new Error("Your app isn't running. Start your dev server, or pass --url.");
        opt.url = temporary.url;
      }
    }
    result = action === "before" ? await begin(opt, { runner }) : await finish(opt, { runner });
    // Asked while it is up: once it stops, nothing answers
    if (temporary && result.pair.after) served = await (await import("./host/proxy.mjs")).servesGarden(new URL(opt.url).origin);
  } finally {
    await temporary?.stop();
    release();
  }
  for (const line of changeLines(result, opt)) log(line);
  // Where to watch it. A garden reads the default output folder, so a
  // change written elsewhere has no address
  if (result.pair.after && !opt.out) {
    log(served ? `See it: start your dev server, then open ${new URL(opt.url).origin}/vibegarden/change/${result.pair.id}` : await seeLine(result.pair.id, opt.url));
  }
  if (incomplete(result.pair)) process.exitCode = 1;
  return result;
}

// ---------- The pages file: the last run's pages at each size, portable ----------------------
// Written by every browser run, for a builder's preview, which can't read
// the output folder: the pictures of every page the run opened, flat, with a
// manifest mapping them to journeys and routes. A page the viewer's garden
// doesn't have is said, not dropped
export async function exportPages(opt) {
  const out = await physicalPath(resolve(opt.out || defaultOut(opt.repo)));
  let graph;
  try { graph = JSON.parse(await readFile(join(out, "flow.json"), "utf8")); }
  catch (error) { if (error.code === "ENOENT") throw new Error(`No saved run in ${out}. Run vibegarden test first.`); throw error; }
  const stamp = (graph.run?.commit ?? graph.generatedAt ?? "run").replace(/[^a-z0-9]+/gi, "-").toLowerCase().replace(/^-|-$/g, "");
  const id = `pages-${stamp}`;
  // pages/evidence/ holds the flat pictures and manifest, pages/<id>.vibegarden.json
  // the one file; the whole folder is staged and renamed into place
  const dir = join(out, "pages"), temp = join(out, `.pages-${randomBytes(3).toString("hex")}`), flat = join(temp, "evidence");
  await mkdir(flat, { recursive: true });
  const pages = [];
  try {
    for (const node of graph.nodes.filter((n) => n.type === "page")) {
      const ev = node.evidence?.find((e) => e.profiles);
      if (!ev) continue;
      const key = `${node.role}-${node.id.split(":").at(-1)}`.replace(/[^a-z0-9_.-]/gi, "-");
      const profiles = {}, outcomes = { ...ev.outcomes };
      for (const [name, shot] of Object.entries(ev.profiles)) {
        if (!(await exists(join(out, shot)))) { outcomes[name] = { status: "failed", reason: "The picture is gone from the output folder" }; continue; }
        const file = `${id}.${key}.${name}.png`;
        await copyFile(join(out, shot), join(flat, file));
        profiles[name] = file;
      }
      // The parts of each picture kept, for Point and ask in a builder's preview
      const elements = Object.fromEntries(Object.keys(profiles).filter((name) => ev.elements?.[name]).map((name) => [name, ev.elements[name]]));
      pages.push({ role: node.role, path: node.path, label: node.label, at: new URL(ev.url).pathname, profiles, outcomes, ...(Object.keys(elements).length ? { elements } : {}) });
    }
    const manifest = { vibegarden: "evidence", version: MANIFEST_VERSION, kind: "pages", id, name: `Pages at ${graph.run?.commit ?? "the last run"}`,
      revision: graph.run?.commit ?? null, at: graph.generatedAt ?? null, capture: graph.capture ?? null, pages };
    await writeFile(join(flat, oneFileName(id)), JSON.stringify(manifest, null, 2) + "\n");
    await writeOneFile(flat, manifest, join(temp, oneFileName(id)));
    await rm(dir, { recursive: true, force: true });
    await rename(temp, dir);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
  const slots = pages.length * 3, captured = pages.reduce((n, p) => n + Object.keys(p.profiles).length, 0);
  const file = join(dir, oneFileName(id));
  return { dir, file, bytes: await sizeOf(file), pages, slots, captured };
}
