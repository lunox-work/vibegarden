// The vibegarden command: scan the source, walk each journey in a browser,
// run the tests, then write flow.json, crawl.json, COVERAGE.md and the
// viewer. Never writes into the scanned repository
import { cp, readFile, mkdir, mkdtemp, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, resolve, join, relative, isAbsolute, sep, posix } from "node:path";
import { homedir } from "node:os";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { createGarden, STAGES } from "./garden.mjs";
import { defaultOut, isDir, isFile, oldOut, suitePaths } from "./suite-paths.mjs";
import { carryBrowser, keptReason, lastResults, lastRoles, readLastRun } from "./last-run.mjs";
import { exploreRole } from "./explore.mjs";
import { captureProfiles } from "./profiles.mjs";
import { buildGraph } from "./graph.mjs";
import { coverageMarkdown, changesLines } from "./coverage.mjs";
import { advance, archiveHistory, fingerprint, loadHistory, saveHistory } from "./history.mjs";
import { physicalPath, publishFiles, sweepMedia, withOutputLock } from "./output.mjs";
import { runTests } from "./tests/index.mjs";
import { blockedText } from "./tests/run.mjs";
import { renderHtml } from "./render.mjs";
import { firstLine, isLocalUrl } from "./util.mjs";
export { suitePaths };
import { journeyOrder, publicFailure, roleLabel, roleState, roleUser, shownTest } from "./tests/plain.mjs";
import { journeyRoles } from "./signin.mjs";
import { testCounts } from "./status.mjs";

export const USAGE = "vibegarden [<folder>] [--live] [--port N] [--json] [--config roles.json] [--out DIR] [--app DIR] [--tests my-tests.json] [--open | --no-open]";
export const TEST_USAGE = "vibegarden test [<folder>] [--url http://localhost:PORT] [--reset <command>] [--allow-writes] [--strict] [--only <text>] [--pace <ms>] [--no-retry] [--json] [--config roles.json] [--out DIR] [--app DIR] [--tests my-tests.json] [--max-pages N] [--max-states N] [--open | --no-open]";

// `vibegarden --help`: every command, then their options
export const HELP = `Vibegarden draws a web app's pages as branches and its tests as leaves.

Usage, in your app's folder:
  vibegarden                  Draw the tree. At a terminal it stays live at /vibegarden while your dev server runs
  vibegarden test             Open the app in a browser and run the tests
  vibegarden signin [who]     Sign in once; every later run walks that journey too
  vibegarden before <test>    Record one test before a change
  vibegarden after            Record it again after the change, and write the file to compare
  vibegarden init             Put /vibegarden in the app's own dev server
  vibegarden traffic <file>   Show measured traffic on the garden

Options:
  --open, --no-open        Open the tree in your browser, or don't (from a terminal it opens)
  --json                   Print the run as JSON instead of the summary
  --live                   Keep the live garden running even when no dev server answers
  --port N                 The live garden's port (5199)
  --out <dir>              Write somewhere other than ~/.vibegarden/<repo>
  --app <dir>              In a monorepo, the app to read
  --tests <file>           Your own test file
  --config <roles.json>    Journeys that start on a page and wait for text on it (owner, collaborator)

Options for test:
  --url <local url>        The app's address, when Vibegarden doesn't find it
  --reset <command>        Put the app's data back before tests that save data, and let them run
  --allow-writes           Let tests that save data run, with no reset command
  --strict                 Exit 1 when the run shouldn't pass a build
  --only <text>            Run only tests whose id or page contains the text
  --pace <ms>              Wait after each action, for a slower clip
  --no-retry               Run each test once
  --max-pages N, --max-states N   Bound the browser's walk (30 and 80)

Each command takes --help. More: https://github.com/lunox-work/vibegarden#readme`;
const exec = promisify(execFile);

const SHARED_VALUES = { "--config": "config", "--out": "out", "--app": "app", "--tests": "tests" };
const TREE_VALUES = { ...SHARED_VALUES, "--port": "port" };
const TEST_VALUES = { ...SHARED_VALUES, "--url": "url", "--max-pages": "maxPages", "--max-states": "maxStates", "--only": "only", "--pace": "pace", "--reset": "reset" };
const TEST_SWITCHES = { "--allow-writes": ["allowWrites", true], "--no-retry": ["retry", false], "--strict": ["strict", true] };

// `vibegarden [<folder>]` (command "tree") and `vibegarden test [<folder>]`
export function parseArgs(argv, command = "tree") {
  const test = command === "test";
  const options = { command, repo: null, url: null, config: null, out: null, app: null, tests: null, allowWrites: false, reset: null, strict: false, retry: true, only: null, pace: 0, maxPages: 30, maxStates: 80, open: true, json: false, live: false, port: 5199, help: false, version: false };
  const values = test ? TEST_VALUES : TREE_VALUES;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (!test && (arg === "--version" || arg === "-v")) options.version = true;
    else if (arg === "--no-open") options.open = false;
    else if (arg === "--open") options.open = "always";
    else if (arg === "--json") options.json = true;
    else if (!test && arg === "--live") options.live = true;
    else if (test && Object.hasOwn(TEST_SWITCHES, arg)) options[TEST_SWITCHES[arg][0]] = TEST_SWITCHES[arg][1];
    else if (Object.hasOwn(values, arg)) {
      const value = argv[++i];
      const key = values[arg];
      if (!value || (["only", "pace", "reset"].includes(key) && value.startsWith("--"))) throw new Error(`${arg} needs a value`);
      options[key] = ["maxPages", "maxStates", "pace", "port"].includes(key) ? Number(value) : value;
    } else if (!arg.startsWith("-") && !options.repo) options.repo = arg;
    else if (!test && (Object.hasOwn(TEST_VALUES, arg) || Object.hasOwn(TEST_SWITCHES, arg))) throw new Error(`${arg} goes with vibegarden test`);
    else throw new Error(`unknown argument ${arg}`);
  }
  if (options.help || options.version) return options;
  // A strict or JSON run is for a build or an agent: it never opens a window
  // unless --open asks
  if (options.strict) options.open = false;
  if (options.json && options.open === true) options.open = false;
  if (options.reset !== null && !options.reset.trim()) throw new Error("--reset needs a command");
  // A reset command says tests may save data
  if (options.reset !== null) options.allowWrites = true;
  // No folder named: the one it was run from, so `npx vibegarden` just works
  options.repo ??= ".";
  if (![options.maxPages, options.maxStates].every((n) => Number.isInteger(n) && n >= 1)) throw new Error("max limits must be positive integers");
  if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) throw new Error("--port needs a port number");
  if (!Number.isSafeInteger(options.pace) || options.pace < 0 || options.pace > 2147483647) throw new Error("--pace needs a whole number of milliseconds between 0 and 2147483647");
  if (options.only !== null) {
    options.only = options.only.trim();
    if (!options.only) throw new Error("--only needs text from a test id or page");
  }
  if (options.url) {
    const u = new URL(options.url);
    if (!isLocalUrl(u.href) || !["http:", "https:"].includes(u.protocol)) throw new Error("browser exploration requires a local URL");
    options.url = u.href;
  }
  return options;
}

// Each journey the scan found or the config names, walked in a browser when
// it can be: guest always, others with a saved session, contexts (owner,
// collaborator) only with start paths and verification text
async function exploreJourneys({ baseUrl, root, scan, configured, out, maxPages, maxStates, settings, say, watch }) {
  if (!baseUrl) return [];
  const names = [...new Set([...scan.roles.map((r) => r.name), ...configured.map((r) => r.name)])];
  const runs = [];
  for (const role of names) {
    const cfg = configured.find((r) => r.name === role);
    const discovered = scan.roles.find((r) => r.name === role);
    if (role !== "guest" && !cfg?.storageState) continue;
    if (discovered?.kind === "context" && (!Array.isArray(cfg?.startPaths) || !cfg.startPaths.length || !cfg?.verifyText)) continue;
    say(`Opening pages · ${roleLabel({ name: role, kind: discovered?.kind, user: cfg?.user, label: cfg?.label })} (${scan.routes.length})…`);
    try {
      runs.push(await exploreRole({ baseUrl, root, role, storageState: cfg?.storageState, startPaths: cfg?.startPaths, verifyText: cfg?.verifyText, out, routes: scan.routes, maxPages, maxStates, settings, watch }));
    } catch (error) {
      runs.push({ role, nodes: [], edges: [], attempted: {}, errors: [firstLine(error)], capped: false });
    }
  }
  return runs;
}

// Progress in plain words, on stderr so a piped summary stays clean. On a
// terminal the test count updates in place; elsewhere only whole lines
function progressLine(stream = process.stderr) {
  let live = false;
  const end = () => { if (live) { stream.write("\n"); live = false; } };
  return {
    say(text) { end(); stream.write(text + "\n"); },
    count(text, last) {
      if (stream.isTTY) { stream.write(`\r${text}`); live = true; if (last) end(); }
      else if (last) stream.write(text + "\n");
    },
  };
}

export async function carryHistory(out, old) {
  if (await isDir(join(out, "history")) || !(await isDir(join(old, "history")))) return false;
  await mkdir(out, { recursive: true });
  await cp(join(old, "history"), join(out, "history"), { recursive: true, errorOnExist: true, force: false });
  return true;
}

export async function gitCommit(repo) {
  const git = (...args) => exec("git", ["--no-optional-locks", "-C", repo, ...args]);
  try {
    const [{ stdout: head }, { stdout: status }] = await Promise.all([
      git("rev-parse", "--short", "HEAD"), git("status", "--porcelain"),
    ]);
    return head.trim() + (status ? "+dirty" : "");
  } catch { return null; }
}

// Compare the definition as well as the caption. For example, a locator's
// match index can change without changing how the caption names it.

function historyTests(graph, tests) {
  const definitions = new Map(tests.map((s) => [`test:${s.role}:${s.id}`, s]));
  return graph.nodes.filter((n) => n.type === "test").map((node) => {
    const definition = definitions.get(node.id);
    if (!definition) return node;
    return { ...node, script: {
      steps: node.steps.map((step) => step.text),
      checks: node.expect.map((check) => check.text),
      fingerprint: { steps: fingerprint(definition.steps), checks: fingerprint(definition.expect) },
    } };
  });
}

// A review run or a flaky attempt should never replace a stable clip that
// a later comparison may need to archive.
async function isolateReviewMedia(stage, graph) {
  const moved = new Map();
  const move = async (path, prefix) => {
    if (!path) return path;
    if (moved.has(path)) return moved.get(path);
    const dest = posix.join(posix.dirname(path), prefix + posix.basename(path));
    await rename(join(stage, path), join(stage, dest));
    moved.set(path, dest);
    return dest;
  };
  for (const node of graph.nodes) {
    if (node.type !== "test" || (graph.run.full && !node.flaky)) continue;
    const prefix = graph.run.full ? "flaky-" : "partial-";
    for (const step of node.steps) step.screenshot = await move(step.screenshot, prefix);
    if (node.clip) {
      for (const part of ["video", "captions", "poster"]) node.clip[part] = await move(node.clip[part], prefix);
    }
  }
}

function applyComparison(graph, comparison) {
  graph.run = comparison.run;
  graph.changes = comparison.changes;
  const changes = new Map(comparison.changes.map((change) => [change.key, change]));
  for (const node of graph.nodes) {
    if (node.type !== "test" || !node.test) continue;
    const key = `${node.role}:${node.test}`;
    node.change = changes.get(key) ?? null;
    if (comparison.worked[key]) node.worked = comparison.worked[key];
    if (comparison.last[key]) node.lastRun = comparison.last[key];
  }
}

// Where the tests came from, for the summary: paths in the app read from
// its root, the fallback in the output folder in full
async function suiteLine(repo, paths) {
  const shown = [];
  for (const path of [paths.generated, paths.user]) {
    if (!path || !(await isFile(path))) continue;
    const rel = relative(repo, path);
    shown.push(!isAbsolute(rel) && !rel.startsWith("..") ? rel : path);
  }
  if (!shown.length) return "Tests from: none written yet";
  const fallback = !paths.inRepo && (await isFile(paths.generated));
  return `Tests from: ${shown.join(" · ")}${fallback ? ` (keep them with the app in ${join(".vibegarden", "tests.generated.json")})` : ""}`;
}

// --reset: the user's command that puts the app's data back, run in the
// app's folder. It comes from the command line only, never from a file in
// the repository, so a committed file can't run commands
const RESET_MS = 120000;
export function resetRunner(command, cwd, say = () => {}, limitMs = RESET_MS) {
  let told = false;
  return () => new Promise((resolvePromise, reject) => {
    if (!told) { say(`Resetting data with: ${command}`); told = true; }
    // Its own process group, so a time limit stops what the shell started too
    const child = spawn(command, { cwd, shell: true, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"] });
    let output = "", settled = false;
    const tail = () => { const t = output.trim().split("\n").slice(-5).join("\n"); return t ? `:\n${t}` : ""; };
    const settle = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error); else resolvePromise();
    };
    const keep = (chunk) => { output = (output + chunk).slice(-4000); };
    child.stdout.on("data", keep); child.stderr.on("data", keep);
    const timer = setTimeout(() => {
      try { process.kill(process.platform === "win32" ? child.pid : -child.pid, "SIGKILL"); } catch {}
      child.stdout.destroy(); child.stderr.destroy();
      settle(new Error(`--reset stopped after ${limitMs / 1000} s${tail()}`));
    }, limitMs);
    child.on("error", (error) => settle(new Error(`--reset couldn't start: ${error.message}`)));
    child.on("close", (code, signal) => settle(code === 0 ? null : new Error(`--reset ${signal ? `was stopped by ${signal}` : `exited with ${code}`}${tail()}`)));
  });
}

export async function run(opt, { progress = progressLine() } = {}) {
  const repo = await realpath(resolve(opt.repo)), name = basename(resolve(opt.repo));
  if (!opt.out && await carryHistory(defaultOut(opt.repo), oldOut(opt.repo))) progress.say(`Carried the run history over from ${oldOut(opt.repo)}`);
  const out = await physicalPath(resolve(opt.out || defaultOut(opt.repo)));
  const fromRepo = relative(repo, out);
  if (!fromRepo || (!isAbsolute(fromRepo) && fromRepo !== ".." && !fromRepo.startsWith(`..${sep}`))) throw new Error("output must be outside the scanned repository");
  const baseUrl = opt.url;
  // The role config's journeys, then every saved sign-in
  const configured = await journeyRoles(opt.repo, opt.config);

  // The engine's stages first: the same deterministic output a live garden
  // starts from. Its stage lines are the progress, without the file count
  // A browser run makes its own results, so the previous run's are not read
  const garden = createGarden({ repo, app: opt.app, out, name, tests: opt.tests, configRoles: configured, lastRun: false,
    onStage: (text) => { if (Object.values(STAGES).includes(text)) progress.say(text); } });
  const [, commit] = await Promise.all([garden.start(), gitCommit(repo)]);
  garden.close();
  const { scan, repoTests, testSet, paths, lastChanges, behindChanges } = garden.state;
  // A run without the browser (a bare `vibegarden`) keeps what the last
  // browser run saw, as the live garden does, instead of writing over it:
  // its pages, pictures, journeys and test results, each result marked
  // "From your last run on 8 Dec". The run is still partial and says so
  const last = baseUrl ? null : await readLastRun(out);
  const lastCrawl = last ? await readFile(join(out, "crawl.json"), "utf8").then(JSON.parse, () => null) : null;
  await mkdir(out, { recursive: true });
  const stage = await mkdtemp(join(out, ".run-"));
  try {
    // The test files stay put. Only generated run artifacts are staged.
    const { settings = {} } = testSet;
    // What the guard stopped and couldn't cover while pages were opened
    const watch = { blocked: [], uncovered: new Set() };
    // Where parts' code paths are read from: the repository, and the app's
    // folder in it, which is the dev server's root
    const codeRoot = opt.app ? [repo, join(repo, opt.app)] : repo;
    const runs = await exploreJourneys({ baseUrl, root: codeRoot, scan, configured, out: stage, maxPages: opt.maxPages, maxStates: opt.maxStates, settings, say: progress.say, watch });
    const capture = await captureProfiles({ runs, routes: scan.routes, configured, out: stage, root: codeRoot, settings, say: progress.say, watch });
    const roles = configured.map((r) => ({ ...r, kind: scan.roles.find((x) => x.name === r.name)?.kind }));
    const reset = opt.reset ? resetRunner(opt.reset, repo, progress.say) : null;
    const testResults = await runTests({ baseUrl, tests: testSet.tests, roles, out: stage, allowWrites: opt.allowWrites, retry: opt.retry, pace: opt.pace, only: opt.only, settings, reset,
      progress: (done, total) => progress.count(`Running tests ${Math.min(done + 1, total)}/${total}…`, done === total) });
    const results = last ? [...new Map([...testResults, ...lastResults(last, testSet)].map((r) => [r.id, r])).values()] : testResults;
    const graph = buildGraph({ repoName: name, scan, configRoles: last ? lastRoles(last, configured) : configured, runs, baseUrl, testSet, testResults: results, repoTests, out, lastChanges, behindChanges });
    if (runs.length) graph.capture = capture;
    // Only when there is something to say, so a run with nothing to report
    // writes the same flow.json as before
    const uncovered = [...new Set([...watch.uncovered, ...testResults.flatMap((r) => r?.uncovered ?? [])])].sort();
    const crawlStopped = [...new Set(watch.blocked.map(blockedText))];
    if (uncovered.length || crawlStopped.length) graph.guard = { uncovered, crawlStopped };
    const suite = await suiteLine(repo, paths);
    const reached = graph.roles.filter((role) => {
      if (role.status !== "observed") return false;
      if (role.name === "guest") return true;
      const attempt = runs.find((r) => r.role === role.name)?.attempted;
      const entries = configured.find((r) => r.name === role.name)?.startPaths ?? [];
      return !["/", ...entries].some((path) => attempt?.[path]?.gate);
    }).map((role) => role.name);
    // Journeys the browser tried and didn't get into: blocked, or stopped at
    // sign-in where they start. A journey nobody gave a session to was never
    // tried, so it is pending, not a failure
    const stopped = runs.filter((r) => !reached.includes(r.role)).map((r) => graph.roles.find((role) => role.name === r.role)?.label ?? r.role);
    const reason = opt.only ? "Only the selected tests ran." : last ? keptReason(last) : !baseUrl ? "This run read the code and existing test reports." :
      !reached.length ? "The browser couldn't open the local app." : null;
    if (last) {
      carryBrowser(graph, last);
      if (last.graph.capture) graph.capture = last.graph.capture;
    }
    const crawl = last && lastCrawl ? { ...lastCrawl, routes: scan.routes } : { baseUrl, routes: scan.routes, capture, runs };
    return await withOutputLock(out, async () => {
      const previous = await loadHistory(out);
      const decision = advance(previous, historyTests(graph, testSet.tests), {
        at: graph.generatedAt, commit, full: !reason, roles: reached, reason,
      });
      graph.run = decision.run;
      // Without the browser nothing new was recorded, and carried results
      // point at the last run's media, which stays where it is
      if (baseUrl) await isolateReviewMedia(stage, graph);
      const comparison = await archiveHistory(out, decision);
      applyComparison(graph, comparison);
      await Promise.all([
        writeFile(join(stage, "flow.json"), JSON.stringify(graph, null, 2) + "\n"),
        writeFile(join(stage, "crawl.json"), JSON.stringify(crawl, null, 2) + "\n"),
        writeFile(join(stage, "COVERAGE.md"), coverageMarkdown(graph, scan, crawl.runs ?? [])),
        writeFile(join(stage, "index.html"), renderHtml(graph)),
      ]);
      const saved = await publishFiles(stage, out, () => saveHistory(out, comparison));
      // Only a full run knows every test's current media; a partial run
      // would sweep the screenshots of tests it left out
      const swept = graph.run.full ? await sweepMedia(out) : [];
      for (const warning of [...saved?.warnings ?? [], ...swept]) progress.say(warning);
      return { out, graph, suite, stopped };
    });
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

// Journeys grouped by who, as the viewer's picker shows them:
// "Visitor · Member: Signed in, Owner · Admin: Signed in"
function journeysLine(roles) {
  const byUser = new Map();
  for (const r of journeyOrder(roles)) {
    const user = r.user ?? roleUser({ name: r.name, kind: r.kind }), state = r.state ?? roleState({ name: r.name, kind: r.kind });
    const blocked = r.status === "blocked" ? ` (couldn't get in${r.reason ? `: ${r.reason}` : ""})` : "";
    byUser.set(user, [...(byUser.get(user) ?? []), { state, blocked }]);
  }
  return [...byUser].map(([user, states]) => states.length === 1 && states[0].state === "Signed out"
    ? `${user}${states[0].blocked}`
    : `${user}: ${states.map((x) => x.state + x.blocked).join(", ")}`).join(" · ");
}

// The summary in the viewer's words: works, broken, pending, and each broken
// test by name with what went wrong
// A host the app sent saves to that the guard neither drops nor knows
const hostList = (hosts) => hosts.length === 1 ? hosts[0] : `${hosts.slice(0, -1).join(", ")} and ${hosts.at(-1)}`;
export function uncoveredLine(graph) {
  const hosts = graph.guard?.uncovered ?? [];
  return hosts.length ? `This app sent saves to ${hostList(hosts)}, which the guard doesn't cover. Add ${hosts.length === 1 ? "it" : "them"} to settings.writeHosts in the test file.` : null;
}

export function summaryLines({ out, graph, suite = null }) {
  const lines = [`Vibegarden: ${join(out, "index.html")}`, `Coverage: ${join(out, "COVERAGE.md")}`];
  if (suite) lines.push(suite);
  const byId = new Map(graph.nodes.map((x) => [x.id, x])), many = graph.roles.length > 1;
  // A test is named as the garden names it; one removed since has only its label
  const changed = (change) => (change.nodeId && byId.has(change.nodeId) ? shownTest(graph, byId.get(change.nodeId)) : change.label);
  if (graph.run && Object.hasOwn(graph.run, "comparedWith")) lines.push(...changesLines(graph, { name: changed }));
  if (graph.source?.guessed) lines.push("Pages guessed from paths in the code.");
  const uncovered = uncoveredLine(graph);
  if (uncovered) lines.push(uncovered);
  lines.push(`Journeys: ${journeysLine(graph.roles)}`);
  const tests = graph.nodes.filter((n) => n.type === "test"), counts = testCounts(graph);
  const problemCount = graph.testProblems.length;
  const problems = problemCount ? ` · ${problemCount} test file problem${problemCount === 1 ? "" : "s"} (see COVERAGE.md)` : "";
  lines.push(`Tests: ${counts.works} work · ${counts.broken} broken · ${counts.pending} pending${problems}`);
  const unplaced = graph.repoTests?.unplaced.length ?? 0;
  if (unplaced) lines.push(`${unplaced === 1 ? "1 test isn't" : `${unplaced} tests aren't`} tied to a page (see COVERAGE.md).`);
  if (graph.run?.full === false && !Object.hasOwn(graph.run, "comparedWith")) lines.push("Partial run.");
  const broken = tests.filter((x) => x.status === "failed");
  if (broken.length) lines.push("Broken:", ...broken.map((x) => {
    const page = byId.get(x.page), who = many ? ` · ${graph.roles.find((r) => r.name === x.role)?.label ?? x.role}` : "";
    return `  - ${page?.label ?? x.path} (${page?.path ?? x.path}${who}): ${shownTest(graph, x)} — ${publicFailure(x.broken) ?? "didn't hold"}`;
  }));
  const retried = tests.filter((x) => x.flaky);
  if (retried.length) lines.push("Failed once, then passed:", ...retried.map((x) => {
    const page = byId.get(x.page), who = many ? ` · ${graph.roles.find((r) => r.name === x.role)?.label ?? x.role}` : "";
    return `  - ${page?.label ?? x.path} (${page?.path ?? x.path}${who}): ${shownTest(graph, x)}`;
  }));
  return lines;
}

// What makes a --strict run fail, in plain words; empty when it passes.
// Pending tests never fail it: they are gaps, shown everywhere already
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export function strictFailures({ graph, stopped = [] }) {
  const tests = graph.nodes.filter((n) => n.type === "test");
  const broken = tests.filter((n) => n.status === "failed").length, retried = tests.filter((n) => n.flaky).length;
  const changed = (graph.changes ?? []).filter((c) => c.kind === "check-changed").length;
  const problems = graph.testProblems?.length ?? 0;
  return [
    broken && `${broken} broken`,
    retried && `${retried} failed once, then passed`,
    changed && count(changed, "check changed", "checks changed"),
    problems && count(problems, "test file problem"),
    ...stopped.map((name) => `${name} couldn't get in`),
    graph.run?.full === false && "partial run",
  ].filter(Boolean);
}

// Opens the tree in the default browser for a person at a terminal: not
// when output is piped, in CI, or with --no-open. --open asks for it anyway,
// as an agent does for the person it works for
export function shouldOpen(opt, { stdout = process.stdout, env = process.env } = {}) {
  return opt.open === "always" || !!(opt.open && stdout.isTTY && !env.CI);
}
// Whether a bare run hands over to the live garden: --live, or a person at a
// terminal (not piped, not CI, not --json). The caller also needs a dev
// server answering unless --live
export function wantsLive(opt, { stdout = process.stdout, env = process.env } = {}) {
  if (opt.command !== "tree" || opt.json) return false;
  return opt.live || !!(stdout.isTTY && !env.CI);
}
// A file path or a URL, in the default browser
export function openFile(file) {
  const [cmd, args] = process.platform === "darwin" ? ["open", [file]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", file]] : ["xdg-open", [file]];
  try { spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref(); } catch {}
}

// The run for an agent: what the summary says, as data
export function runJson({ out, graph, stopped = [] }, pages = null) {
  const tests = graph.nodes.filter((n) => n.type === "test"), byId = new Map(graph.nodes.map((x) => [x.id, x]));
  const journey = (name) => graph.roles.find((r) => r.name === name)?.label ?? name;
  const listed = (x) => ({ id: x.test ?? x.id, test: x.label, name: shownTest(graph, x), page: byId.get(x.page)?.label ?? x.path, path: byId.get(x.page)?.path ?? x.path, journey: journey(x.role) });
  const n = (...st) => tests.filter((x) => st.includes(x.status)).length;
  return {
    tree: join(out, "index.html"), coverage: join(out, "COVERAGE.md"), pages: pages?.file ?? null,
    journeys: graph.roles.map((r) => ({ name: r.name, label: r.label ?? r.name, status: r.status, reason: r.reason ?? null })),
    tests: { works: n("passed"), broken: n("failed"), pending: n("missing", "not-run"), unplaced: graph.repoTests?.unplaced.length ?? 0, problems: graph.testProblems?.length ?? 0 },
    broken: tests.filter((x) => x.status === "failed").map((x) => ({ ...listed(x), why: publicFailure(x.broken) ?? "didn't hold" })),
    failedOnce: tests.filter((x) => x.flaky).map(listed),
    stopped, run: graph.run ?? null, changes: graph.changes ?? [],
  };
}

// The live garden in front of the running app, until stopped. A port that
// already serves a garden is opened, not fought over
async function goLive(opt, dir, out) {
  const { startProxy, servesGarden } = await import("./host/proxy.mjs");
  let proxy;
  try {
    proxy = await startProxy({ dir, url: null, port: opt.port, out, say: (line) => console.log(line) });
  } catch (error) {
    if (error.code !== "EADDRINUSE") throw error;
    const address = `http://localhost:${opt.port}/vibegarden/`;
    if (!(await servesGarden(`http://localhost:${opt.port}`))) throw new Error(`Port ${opt.port} is busy. Choose another with --port.`);
    console.log(`Live garden: ${address} (already open)`);
    if (shouldOpen(opt)) openFile(address);
    return;
  }
  console.log("Stop it with Ctrl-C.");
  if (shouldOpen(opt)) openFile(`${proxy.address}/vibegarden/`);
  const stop = () => proxy.close().then(() => process.exit(0));
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

// `vibegarden` and `vibegarden test`
async function tree(argv, command) {
  const opt = parseArgs(argv, command);
  if (opt.help) { console.log(command === "test" ? TEST_USAGE : HELP); return; }
  if (opt.version) { console.log(JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).version); return; }
  const dir = opt.app ? join(resolve(opt.repo), opt.app) : resolve(opt.repo);
  const { runningApp } = await import("./host/proxy.mjs");
  // The browser run opens the app the live garden would: no app is an
  // error, never a quiet source-only run a --strict build could pass
  if (command === "test" && !opt.url) {
    const found = await runningApp(dir);
    if (!found) throw new Error("Your app isn't running. Start your dev server, or pass --url.");
    opt.url = found.href;
  }
  const result = await run(opt);
  let pages = null;
  if (command === "test") {
    const { exportPages } = await import("./change.mjs");
    pages = await exportPages({ out: result.out }).catch(() => null);
    if (!pages?.pages.length) pages = null;
  }
  if (opt.json) console.log(JSON.stringify(runJson(result, pages), null, 2));
  else {
    for (const line of summaryLines(result)) console.log(line);
    if (pages) console.log(pagesLine(pages));
  }
  if (opt.strict) {
    const failures = strictFailures(result);
    if (!opt.json) console.log(failures.length ? `Strict: failed · ${failures.join(" · ")}` : "Strict: passed");
    if (failures.length) process.exitCode = 1;
  }
  if (wantsLive(opt)) {
    if (opt.live || await runningApp(dir)) return goLive(opt, dir, result.out);
    console.log("Start your dev server and run vibegarden again to keep this tree live at /vibegarden.");
  }
  if (shouldOpen(opt)) openFile(join(result.out, "index.html"));
}

const kb = (bytes) => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);
export const pagesLine = ({ file, bytes }) => `Pages: ${file} (${kb(bytes)}; for a builder's preview, choose it with Open a change)`;

const COMMANDS = {
  test: (argv) => tree(argv, "test"),
  signin: async (argv) => (await import("./signin.mjs")).signin(argv),
  before: async (argv) => { await (await import("./change.mjs")).changeMain(argv, "before"); },
  after: async (argv) => { await (await import("./change.mjs")).changeMain(argv, "after"); },
  init: async (argv) => { await (await import("./init.mjs")).init(argv); },
  traffic: async (argv) => (await import("./traffic/cli.mjs")).importTraffic(argv),
  help: async () => { console.log(HELP); },
};

export async function main(argv) {
  if (Object.hasOwn(COMMANDS, argv[0])) return COMMANDS[argv[0]](argv.slice(1));
  return tree(argv, "tree");
}
