// No background pictures here: pictures.test.mjs covers them
process.env.VIBEGARDEN_PICTURES ??= "0";
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, writeFile, chmod, readdir, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { HELP, TEST_USAGE, USAGE, carryHistory, pagesLine, parseArgs, resetRunner, runJson, shouldOpen, strictFailures, suitePaths, summaryLines, wantsLive } from "../src/cli.mjs";

test("arguments: the repo, value flags, switches and defaults", () => {
  const o = parseArgs(["app", "--url", "http://localhost:5175", "--max-pages", "5", "--allow-writes"], "test");
  assert.equal(o.repo, "app");
  assert.equal(o.url, "http://localhost:5175/");
  assert.equal(o.maxPages, 5);
  assert.equal(o.maxStates, 80);
  assert.equal(o.allowWrites, true);
  assert.equal(o.tests, null);
  assert.equal(o.open, true);
  assert.equal(parseArgs(["app", "--no-open"]).open, false);
  assert.deepEqual([o.retry, o.pace, o.only], [true, 0, null]);
  const focused = parseArgs(["app", "--no-retry", "--pace", "250", "--only", " /items "], "test");
  assert.deepEqual([focused.retry, focused.pace, focused.only], [false, 250, "/items"]);
});

test("the tree opens only for a person at a terminal", () => {
  const tty = { isTTY: true }, pipe = { isTTY: false };
  assert.equal(shouldOpen({ open: true }, { stdout: tty, env: {} }), true);
  assert.equal(shouldOpen({ open: true }, { stdout: pipe, env: {} }), false, "piped");
  assert.equal(shouldOpen({ open: false }, { stdout: tty, env: {} }), false, "--no-open");
  assert.equal(shouldOpen({ open: true }, { stdout: tty, env: { CI: "true" } }), false, "CI");
});

test("piped CLI output never opens a browser", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "vibegarden-open-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const repo = join(temp, "app"), bin = join(temp, "bin"), marks = join(temp, "marks");
  await mkdir(join(repo, "src"), { recursive: true });
  await mkdir(bin); await mkdir(marks);
  await writeFile(join(repo, "src", "routes.ts"), 'export const paths = { home: "/" };\n');
  // Stand-ins for every opener: each leaves a mark if called
  for (const name of ["open", "xdg-open", "cmd"]) { await writeFile(join(bin, name), `#!/bin/sh\ntouch "${marks}/${name}"\n`); await chmod(join(bin, name), 0o755); }
  const child = spawn(process.execPath, [join(process.cwd(), "bin/vibegarden.mjs"), repo, "--out", join(temp, "out")], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CI: "", PATH: `${bin}:${process.env.PATH}` } });
  let stdout = "";
  child.stdout.on("data", (c) => { stdout += c; });
  assert.equal(await new Promise((r) => child.on("close", r)), 0);
  assert.match(stdout, /Tests: 0 work · 0 broken · 0 pending/, "a first run draws only tests that exist");
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(await readdir(marks), []);
});

test("the summary names each broken test with what went wrong", () => {
  const page = { id: "p", type: "page", role: "member", path: "/items", label: "Items" };
  const t = (status, extra) => ({ type: "test", role: "member", page: "p", path: "/items", label: "Saving works", status, ...extra });
  const graph = { roles: [{ name: "member", label: "Signed in", status: "observed" }], testProblems: [], nodes: [page, t("passed"), t("failed", { broken: { saw: "Couldn't find the “Save” button after 10 s" } }), t("missing"), t("not-run")] };
  assert.deepEqual(summaryLines({ out: "/o", graph }).slice(2), ["Journeys: Member: Signed in", "Tests: 1 work · 1 broken · 2 pending", "Broken:", "  - Items (/items): Saving works — Couldn't find the “Save” button after 10 s"]);
  const raw = "locator.click: Target page, context or browser has been closed";
  graph.nodes.find((n) => n.status === "failed").broken = { saw: `Something went wrong: ${raw}`, raw };
  assert.equal(summaryLines({ out: "/o", graph }).at(-1), "  - Items (/items): Saving works — Something went wrong.");
  // A test with recorded steps is named as the garden names it, here and under "Since your last prompt"
  Object.assign(graph.nodes.find((n) => n.status === "failed"), { id: "t-save", steps: [{ text: "Go to /items" }, { text: "Click Save" }], expect: [{ text: "The text “Saved” shows" }] });
  Object.assign(graph, { run: { full: true, comparedWith: 1 }, changes: [{ kind: "broke", nodeId: "t-save", role: "member", page: "/items", label: "Saving works" }, { kind: "removed", role: "member", page: "/items", label: "Old test" }] });
  const named = summaryLines({ out: "/o", graph });
  assert.deepEqual(named.slice(2, 5), ["Since your last prompt:", "  - Broke · When a member clicks “Save”, they see “Saved” · /items · Signed in", "  - Removed · Old test · /items · Signed in"]);
  assert.equal(named.at(-1), "  - Items (/items): When a member clicks “Save”, they see “Saved” — Something went wrong.");
  delete graph.run; delete graph.changes;
  // Journeys grouped by who, as the viewer's picker shows them
  const roles = [{ name: "guest", status: "observed" }, { name: "owner", kind: "context", status: "blocked", reason: "No start path" }, { name: "member", status: "observed" }, { name: "newcomer", user: "New account", state: "Signed in", status: "observed" }];
  assert.equal(summaryLines({ out: "/o", graph: { ...graph, roles } })[2], "Journeys: Visitor · Member: Signed in, Owner (couldn't get in: No start path) · New account: Signed in");
  // A host the app saved to that the guard doesn't cover is named, with the setting
  assert.equal(summaryLines({ out: "/o", graph: { ...graph, guard: { uncovered: ["abc.supabase.co"], crawlStopped: [] } } })[2], "This app sent saves to abc.supabase.co, which the guard doesn't cover. Add it to settings.writeHosts in the test file.");
  assert.equal(summaryLines({ out: "/o", graph: { ...graph, guard: { uncovered: ["a.example.com", "b.example.com", "c.example.com"], crawlStopped: [] } } })[2], "This app sent saves to a.example.com, b.example.com and c.example.com, which the guard doesn't cover. Add them to settings.writeHosts in the test file.");
  graph.testProblems.push("One test has no route");
  assert.match(summaryLines({ out: "/o", graph })[3], /1 test file problem \(see COVERAGE\.md\)$/);
});

test("help needs no repo, and -h is never taken for one", () => {
  assert.equal(parseArgs(["--help"]).help, true);
  assert.equal(parseArgs(["-h"]).repo, null);
  assert.equal(parseArgs(["-v"]).version, true);
});

test("with no folder named, a run reads the one it was started from", () => {
  assert.equal(parseArgs([]).repo, ".");
  assert.equal(parseArgs(["--no-open"]).repo, ".");
  assert.equal(parseArgs(["--url", "http://localhost:5173"], "test").repo, ".");
});

test("help names every command, and every option of a run", () => {
  for (const command of ["test", "signin", "before", "after", "init", "traffic"]) assert.match(HELP, new RegExp(`^  vibegarden ${command}\\b`, "m"), command);
  for (const gone of ["dev", "auth", "change", "pages", "changes"]) assert.doesNotMatch(HELP, new RegExp(`^  vibegarden ${gone}\\b`, "m"), gone);
  const flags = [...`${USAGE} ${TEST_USAGE}`.matchAll(/--[a-z-]+/g)].map(([flag]) => flag);
  for (const flag of flags) assert.ok(HELP.includes(flag), flag);
});

test("a test's flags say where they go", () => {
  assert.throws(() => parseArgs(["--url", "http://localhost:5173"]), /^Error: --url goes with vibegarden test$/);
  assert.throws(() => parseArgs(["--strict"]), /^Error: --strict goes with vibegarden test$/);
  assert.throws(() => parseArgs(["--live"], "test"), /unknown argument --live/);
  assert.throws(() => parseArgs(["app", "--scenarios", "mine.json"]), /unknown argument --scenarios/);
});

test("bad arguments are refused with a reason", () => {
  assert.throws(() => parseArgs(["app", "--url"], "test"), /--url needs a value/);
  assert.throws(() => parseArgs(["app", "--nope"]), /unknown argument --nope/);
  assert.throws(() => parseArgs(["app", "extra-repo"]), /unknown argument extra-repo/);
  assert.throws(() => parseArgs(["app", "--max-states", "0"], "test"), /positive integers/);
  assert.throws(() => parseArgs(["app", "--pace", "-1"], "test"), /whole number of milliseconds/);
  assert.throws(() => parseArgs(["app", "--pace", "1.5"], "test"), /whole number of milliseconds/);
  assert.throws(() => parseArgs(["app", "--only", "--no-retry"], "test"), /--only needs a value/);
  assert.throws(() => parseArgs(["app", "--only", " "], "test"), /--only needs text/);
  assert.throws(() => parseArgs(["app", "--url", "https://example.com"], "test"), /local URL/);
});

test("--strict and --reset, which lets tests save data", () => {
  const o = parseArgs(["app", "--strict", "--reset", "npm run db:reset"], "test");
  assert.deepEqual([o.strict, o.open, o.reset, o.allowWrites], [true, false, "npm run db:reset", true]);
  const plain = parseArgs(["app"], "test");
  assert.deepEqual([plain.strict, plain.reset, plain.allowWrites], [false, null, false]);
  assert.throws(() => parseArgs(["app", "--reset", "--strict"], "test"), /--reset needs a value/);
  assert.throws(() => parseArgs(["app", "--reset", "  "], "test"), /--reset needs a command/);
});

test("the suite is read from the app's .vibegarden folder, else the output folder", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "vibegarden-suite-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const repo = join(temp, "app"), out = join(temp, "out");
  await mkdir(join(repo, ".vibegarden"), { recursive: true });
  assert.deepEqual(await suitePaths(repo, out), { generated: join(out, "tests.generated.json"), inRepo: false, user: null });
  await writeFile(join(repo, ".vibegarden", "tests.generated.json"), "{}");
  await writeFile(join(repo, ".vibegarden", "tests.json"), "{}");
  assert.deepEqual(await suitePaths(repo, out), { generated: join(repo, ".vibegarden", "tests.generated.json"), inRepo: true, user: join(repo, ".vibegarden", "tests.json") });
  assert.equal((await suitePaths(repo, out, join(temp, "mine.json"))).user, join(temp, "mine.json"), "--tests still wins");
});

test("--app picks the app in a monorepo, and guessed pages are said in the summary", () => {
  assert.equal(parseArgs(["repo", "--app", "apps/web"]).app, "apps/web");
  const graph = { source: { guessed: true }, roles: [{ name: "guest", label: "Visitor", status: "observed" }], testProblems: [], nodes: [] };
  assert.ok(summaryLines({ out: "/o", graph }).includes("Pages guessed from paths in the code."));
  assert.ok(!summaryLines({ out: "/o", graph: { ...graph, source: { guessed: false, frameworks: ["next"] } } }).some((l) => l.startsWith("Pages guessed")));
});

test("an app's old .flow-tree folder is read until it has a .vibegarden one", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "vibegarden-suite-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const repo = join(temp, "app"), out = join(temp, "out"), old = join(repo, ".flow-tree");
  await mkdir(old, { recursive: true });
  await writeFile(join(old, "tests.generated.json"), "{}");
  await writeFile(join(old, "tests.json"), "{}");
  assert.deepEqual(await suitePaths(repo, out), { generated: join(old, "tests.generated.json"), inRepo: true, user: join(old, "tests.json") });
  await mkdir(join(repo, ".vibegarden"));
  assert.deepEqual(await suitePaths(repo, out), { generated: join(out, "tests.generated.json"), inRepo: false, user: null }, "a .vibegarden folder, even empty, takes over");
});

test("run history moves from the old output folder once, by copy", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "vibegarden-history-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const old = join(temp, "old"), out = join(temp, "new");
  assert.equal(await carryHistory(out, old), false, "nothing to carry");
  await mkdir(join(old, "history", "clips"), { recursive: true });
  await writeFile(join(old, "history", "history.json"), "{\"version\":1}");
  await writeFile(join(old, "history", "clips", "a.webm"), "clip");
  assert.equal(await carryHistory(out, old), true);
  assert.equal(await readFile(join(out, "history", "clips", "a.webm"), "utf8"), "clip");
  assert.equal(await readFile(join(old, "history", "history.json"), "utf8"), "{\"version\":1}", "the old folder is left as it was");
  await writeFile(join(old, "history", "history.json"), "{\"version\":2}");
  assert.equal(await carryHistory(out, old), false, "a folder with its own history keeps it");
  assert.equal(await readFile(join(out, "history", "history.json"), "utf8"), "{\"version\":1}");
});

test("a suite under the old scenario file names is still read, and the new names win", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "vibegarden-suite-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const repo = join(temp, "app"), out = join(temp, "out"), folder = join(repo, ".vibegarden");
  await mkdir(folder, { recursive: true });
  await mkdir(out, { recursive: true });
  await writeFile(join(out, "scenarios.generated.json"), "{}");
  assert.equal((await suitePaths(repo, out)).generated, join(out, "scenarios.generated.json"));
  await writeFile(join(folder, "scenarios.generated.json"), "{}");
  await writeFile(join(folder, "scenarios.json"), "{}");
  assert.deepEqual(await suitePaths(repo, out), { generated: join(folder, "scenarios.generated.json"), inRepo: true, user: join(folder, "scenarios.json") });
  await writeFile(join(folder, "tests.generated.json"), "{}");
  await writeFile(join(folder, "tests.json"), "{}");
  assert.deepEqual(await suitePaths(repo, out), { generated: join(folder, "tests.generated.json"), inRepo: true, user: join(folder, "tests.json") });
});

test("a strict run fails on broken, retried, changed checks, file problems, stopped journeys and partial runs", () => {
  const t = (extra) => ({ type: "test", role: "guest", page: "p", status: "passed", ...extra });
  const clean = { nodes: [t(), t({ status: "missing" }), t({ status: "not-run" })], changes: [{ kind: "broke" }], testProblems: [], run: { full: true } };
  assert.deepEqual(strictFailures({ graph: clean }), [], "pending never fails it");
  const bad = { nodes: [t({ status: "failed" }), t({ flaky: true })], changes: [{ kind: "check-changed" }, { kind: "check-changed" }], testProblems: ["x"], run: { full: false } };
  assert.deepEqual(strictFailures({ graph: bad, stopped: ["Signed in"] }), ["1 broken", "1 failed once, then passed", "2 checks changed", "1 test file problem", "Signed in couldn't get in", "partial run"]);
});

test("the summary says where the tests came from and which passed only on retry", () => {
  const page = { id: "p", type: "page", role: "guest", path: "/items", label: "Items" };
  const graph = { roles: [{ name: "guest", label: "Visitor", status: "observed" }], testProblems: [], nodes: [page, { type: "test", role: "guest", page: "p", path: "/items", label: "Saving works", status: "passed", flaky: true }] };
  const lines = summaryLines({ out: "/o", graph, suite: "Tests from: .vibegarden/tests.generated.json" });
  assert.equal(lines[2], "Tests from: .vibegarden/tests.generated.json");
  assert.deepEqual(lines.slice(-2), ["Failed once, then passed:", "  - Items (/items): Saving works"]);
});

test("--reset runs in the app's folder and fails with the command's last lines", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "vibegarden-reset-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const said = [];
  const ok = resetRunner("pwd > where.txt", temp, (line) => said.push(line));
  await ok(); await ok();
  assert.equal((await readFile(join(temp, "where.txt"), "utf8")).trim(), await realpath(temp));
  assert.deepEqual(said, ["Resetting data with: pwd > where.txt"], "said once");
  await assert.rejects(resetRunner("echo one; echo two >&2; exit 3", temp)(), /--reset exited with 3:\none\ntwo/);
});

test("--json prints the run as data; the app's .vibegarden folder is only read", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "vibegarden-strict-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const repo = join(temp, "app");
  await mkdir(join(repo, "src"), { recursive: true });
  await mkdir(join(repo, ".vibegarden"));
  await writeFile(join(repo, "src", "routes.ts"), 'export const paths = { home: "/" };\n');
  const suite = JSON.stringify({ version: 1, tests: [{ id: "home.happy", page: "/", role: "guest", kind: "happy" }] });
  await writeFile(join(repo, ".vibegarden", "tests.generated.json"), suite);
  const child = spawn(process.execPath, [join(process.cwd(), "bin/vibegarden.mjs"), repo, "--out", join(temp, "out"), "--json"], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CI: "" } });
  let stdout = "";
  child.stdout.on("data", (c) => { stdout += c; });
  assert.equal(await new Promise((r) => child.on("close", r)), 0);
  const data = JSON.parse(stdout);
  assert.equal(data.tree, join(await realpath(temp), "out", "index.html"));
  assert.equal(data.tests.problems, 1);
  assert.equal(data.run.full, false);
  assert.equal(data.pages, null);
  assert.deepEqual(await readdir(join(repo, ".vibegarden")), ["tests.generated.json"]);
  assert.equal(await readFile(join(repo, ".vibegarden", "tests.generated.json"), "utf8"), suite);
});

test("--reset is stopped at its time limit, with what it started", async () => {
  const began = Date.now();
  await assert.rejects(resetRunner("echo start; sleep 5; echo done", tmpdir(), () => {}, 300)(), /^Error: --reset stopped after 0\.3 s:\nstart$/);
  assert.ok(Date.now() - began < 2000, `took ${Date.now() - began} ms`);
});

test("a bare run goes live for a person at a terminal, or when --live asks", () => {
  const tty = { isTTY: true }, pipe = { isTTY: false };
  assert.equal(wantsLive(parseArgs([]), { stdout: tty, env: {} }), true);
  assert.equal(wantsLive(parseArgs([]), { stdout: pipe, env: {} }), false, "an agent's pipe exits");
  assert.equal(wantsLive(parseArgs([]), { stdout: tty, env: { CI: "1" } }), false, "CI exits");
  assert.equal(wantsLive(parseArgs(["--json"]), { stdout: tty, env: {} }), false, "--json is for an agent");
  assert.equal(wantsLive(parseArgs(["--live"]), { stdout: pipe, env: { CI: "1" } }), true, "unless it asks");
  assert.equal(wantsLive(parseArgs([], "test"), { stdout: tty, env: {} }), false, "a test run exits");
  assert.equal(parseArgs(["--port", "5300"]).port, 5300);
  assert.throws(() => parseArgs(["--port", "0"]), /--port needs a port number/);
  assert.equal(parseArgs(["--json"]).open, false, "--json opens nothing");
  assert.equal(parseArgs(["--json", "--open"]).open, "always", "unless asked");
});

test("the JSON run and the pages line say what the summary says", () => {
  const page = { id: "p", type: "page", role: "guest", path: "/items", label: "Items" };
  const t = (status, extra) => ({ type: "test", role: "guest", page: "p", path: "/items", test: `items.${status}`, label: "Saving works", status, ...extra });
  const graph = { roles: [{ name: "guest", label: "Visitor", status: "observed" }], testProblems: [], repoTests: { unplaced: [1, 2] },
    nodes: [page, t("passed", { flaky: true }), t("failed", { broken: { saw: "Couldn't find the “Save” button after 10 s" } }), t("missing")], run: { full: true }, changes: [{ kind: "broke" }] };
  const data = runJson({ out: "/o", graph, stopped: [] }, { file: "/o/pages/pages-abc.vibegarden.json" });
  assert.deepEqual(data.tests, { works: 1, broken: 1, pending: 1, unplaced: 2, problems: 0 });
  assert.deepEqual(data.broken, [{ id: "items.failed", test: "Saving works", name: "Saving works", page: "Items", path: "/items", journey: "Visitor", why: "Couldn't find the “Save” button after 10 s" }]);
  assert.deepEqual(data.failedOnce.map((x) => x.id), ["items.passed"]);
  assert.deepEqual([data.pages, data.changes], ["/o/pages/pages-abc.vibegarden.json", [{ kind: "broke" }]]);
  assert.equal(pagesLine({ file: "/o/pages/p.vibegarden.json", bytes: 1_200_000 }), "Pages: /o/pages/p.vibegarden.json (1.2 MB; for a builder's preview, choose it with Open a change)");
});

test("--open opens the tree from a pipe; --strict still never does", () => {
  assert.equal(shouldOpen(parseArgs(["--open"]), { stdout: { isTTY: false }, env: {} }), true);
  assert.equal(shouldOpen(parseArgs(["--open", "--strict"], "test"), { stdout: { isTTY: true }, env: {} }), false);
});

test("the app is looked for first where its setup says it serves", async (t) => {
  const { configuredPort, findApp } = await import("../src/host/proxy.mjs");
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-port-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  assert.equal(await configuredPort(dir), null);
  await writeFile(join(dir, "package.json"), JSON.stringify({ scripts: { "dev:web": "vite --port 4123", build: "vite build --port 9" } }));
  assert.equal(await configuredPort(dir), 4123);
  await writeFile(join(dir, "vite.config.ts"), 'export default defineConfig({\n  server: { host: "127.0.0.1", port: 5210, strictPort: true },\n});\n');
  assert.equal(await configuredPort(dir), 5210, "vite.config wins");
  assert.equal((await findApp("http://127.0.0.1:4000", dir)).port, "4000", "--url always wins");
});

test("the running app is the one on the port its setup names, never another app's", async (t) => {
  const { runningApp } = await import("../src/host/proxy.mjs");
  const { createServer } = await import("node:http");
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-running-"));
  const server = createServer((req, res) => res.end("ok"));
  await new Promise((r) => server.listen(0, "localhost", r));
  t.after(async () => { await new Promise((r) => server.close(r)); await rm(dir, { recursive: true, force: true }); });
  assert.equal(await runningApp(dir), null, "no package.json, no app to look for");
  const port = server.address().port;
  await writeFile(join(dir, "package.json"), JSON.stringify({ scripts: { dev: `vite --port ${port}` } }));
  assert.equal((await runningApp(dir)).port, String(port));
  await writeFile(join(dir, "package.json"), JSON.stringify({ scripts: { dev: "vite --port 1" } }));
  assert.equal(await runningApp(dir), null, "the named port is the only one tried");
});

test("signin names a journey; every saved sign-in becomes one, and the role config wins", async (t) => {
  const { journeyRoles, parseSigninArgs, savedRoles, sessionsDir } = await import("../src/signin.mjs");
  assert.equal(parseSigninArgs([]).who, "member");
  assert.deepEqual([parseSigninArgs(["admin", "--url", "http://localhost:5210"]).who, parseSigninArgs(["admin", "--url", "http://localhost:5210"]).url], ["admin", "http://localhost:5210"]);
  assert.throws(() => parseSigninArgs(["Admin User"]), /can't name a sign-in/);
  assert.throws(() => parseSigninArgs(["guest"]), /can't name a sign-in/, "a visitor has nothing to sign in to");
  assert.throws(() => parseSigninArgs(["a", "b"]), /unknown argument b/);
  const temp = await mkdtemp(join(tmpdir(), "vibegarden-sessions-"));
  const before = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = temp;
  t.after(async () => { if (before === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = before; await rm(temp, { recursive: true, force: true }); });
  const repo = join(temp, "work", "shop");
  assert.equal(sessionsDir(repo), join(temp, "shop"));
  assert.deepEqual(await savedRoles(repo), [], "none saved yet");
  await mkdir(join(temp, "shop"), { recursive: true });
  for (const name of ["member", "admin", "Not A Name"]) await writeFile(join(temp, "shop", `${name}.json`), "{}");
  await writeFile(join(temp, "shop", "notes.txt"), "");
  assert.deepEqual(await savedRoles(repo), [{ name: "admin", storageState: join(temp, "shop", "admin.json") }, { name: "member", storageState: join(temp, "shop", "member.json") }]);
  const config = join(temp, "roles.json");
  await writeFile(config, JSON.stringify({ roles: [{ name: "owner", storageState: "/s/owner.json", startPaths: ["/a/1"], verifyText: "Publish" }, { name: "member", storageState: "/s/mine.json" }] }));
  assert.deepEqual((await journeyRoles(repo, config)).map((r) => [r.name, r.storageState]), [["owner", "/s/owner.json"], ["member", "/s/mine.json"], ["admin", join(temp, "shop", "admin.json")]]);
  await writeFile(config, JSON.stringify({ roles: [{ name: "admin", user: "Editor" }] }));
  assert.deepEqual((await journeyRoles(repo, config))[0], { name: "admin", user: "Editor", storageState: join(temp, "shop", "admin.json") }, "a config role keeps the saved sign-in it names");
});
