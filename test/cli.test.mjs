// No background pictures here: pictures.test.mjs covers them
process.env.VIBEGARDEN_PICTURES ??= "0";
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, writeFile, chmod, readdir, readFile, realpath, rm, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { spawn } from "node:child_process";
import { HELP, USAGE, journeysLine, main, outFor, parseArgs, runJson, savedLine, setAsideText, shouldOpen, summaryLines, wantsLive } from "../src/cli.mjs";
import { defaultOut, suitePaths } from "../src/suite-paths.mjs";
import { removeFolder } from "./fixtures/folder.mjs";
import { oldShape } from "./fixtures/old-shape.mjs";

test("arguments: the repo, value flags, switches and defaults", () => {
  const o = parseArgs(["app", "--out", "/tmp/o", "--config", "roles.json"]);
  assert.deepEqual([o.repo, o.out, o.config, o.app], ["app", "/tmp/o", "roles.json", null]);
  assert.deepEqual([o.open, o.json, o.live, o.port], [true, false, false, 5199]);
  assert.equal(parseArgs(["app", "--no-open"]).open, false);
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
  assert.match(stdout, /^Vibegarden: .*index\.html$/m);
  assert.match(stdout, /^Journeys: Visitor$/m);
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(await readdir(marks), []);
});

test("the summary says where the tree is and names the journeys by who", () => {
  const graph = { roles: [{ name: "member", label: "Signed in", status: "source-only" }], nodes: [{ type: "page", role: "member", path: "/", evidence: [{ kind: "source", file: "app/page.tsx", line: 1 }] }] };
  assert.deepEqual(summaryLines({ out: "/o", graph }), ["Vibegarden: /o/index.html", "Journeys: Member: Signed in"]);
  // Journeys grouped by who, as the viewer's picker shows them
  const roles = [{ name: "guest" }, { name: "owner", kind: "context" }, { name: "member" }, { name: "newcomer", user: "New account", state: "Signed in" }];
  assert.equal(summaryLines({ out: "/o", graph: { ...graph, roles } })[1], "Journeys: Visitor · Member: Signed in, Owner · New account: Signed in");
  // The room old versions' packages take of the output folder, only where there are any
  assert.deepEqual(summaryLines({ out: "/o", graph }, { packages: 1.234e9 }), ["Vibegarden: /o/index.html", "Journeys: Member: Signed in", "Old versions’ packages: 1.2 GB, cleared past 2 GB"]);
  assert.equal(summaryLines({ out: "/o", graph }, { packages: 431e6 }).at(-1), "Old versions’ packages: 431 MB, cleared past 2 GB");
  assert.equal(summaryLines({ out: "/o", graph }, { packages: 20e3 }).at(-1), "Old versions’ packages: 1 MB, cleared past 2 GB");
});

test("the summary never calls a journey Signed in when nobody is: it says what the browser shows, and names the saved file only once it is written", () => {
  const roles = [{ name: "guest", kind: "account" }, { name: "member", kind: "account", signin: "none" }, { name: "owner", kind: "context" }, { name: "admin", kind: "account", signin: "out" }];
  assert.equal(journeysLine(roles), "Visitor · Member: needs a sign-in, Owner · Admin: needs a sign-in");
  // A sign-in that gets in, and a demo login under its own name
  assert.equal(journeysLine([{ name: "guest" }, { name: "member", signin: "ok" }, { name: "admin", signin: "demo", state: "Demo login" }]), "Visitor · Member: Signed in · Admin: Demo login");
  // No page asks a sign-in of it yet (likeVisitorOf in src/pictures.mjs): never "needs a sign-in"
  assert.equal(journeysLine([{ name: "guest" }, { name: "member", signin: "visitor", state: "Same as Visitor", filling: { state: "done" } }]), "Visitor · Member: Same as Visitor");
  // Where its pictures are, as its plank says; a journey that needs a sign-in keeps that
  assert.equal(journeysLine([{ name: "guest", filling: { state: "done" } }, { name: "member", signin: "ok", filling: { state: "stopped", why: "It took too long, so the garden stopped." } }, { name: "admin", signin: "ok", filling: { state: "queued" } }, { name: "staff", signin: "none", filling: { state: "stopped" } }]),
    "Visitor · Member: Stopped · Admin: Waiting its turn · Staff: needs a sign-in");
  assert.equal(journeysLine([{ name: "guest", filling: { state: "stopped" } }, { name: "member", state: "Paid plan", signin: "none" }]), "Visitor: Stopped · Member: Paid plan (needs a sign-in)");
  // A run that takes no pictures itself (it found this app's garden already open) says nothing of lanes that will never run
  const waiting = [{ name: "guest", filling: { state: "queued" } }, { name: "member", signin: "ok", filling: { state: "stopped" } }, { name: "admin", signin: "none", filling: { state: "queued" } }];
  assert.equal(journeysLine(waiting), "Visitor: Waiting its turn · Member: Stopped · Admin: needs a sign-in");
  assert.equal(journeysLine(waiting, { lanes: false }), "Visitor · Member: Signed in · Admin: needs a sign-in");
  assert.deepEqual(summaryLines({ out: "/o", graph: { name: "a", roles: waiting } }, { saved: false, lanes: false }), ["Journeys: Visitor · Member: Signed in · Admin: needs a sign-in"]);
  // A live run's summary leaves the file's line to the moment it is saved
  const graph = { roles, nodes: [{ type: "page", role: "guest", path: "/", evidence: [{ kind: "source", file: "a.tsx", line: 1 }] }] };
  assert.deepEqual(summaryLines({ out: "/o", graph }, { saved: false }), ["Journeys: Visitor · Member: needs a sign-in, Owner · Admin: needs a sign-in"]);
  assert.equal(savedLine("/o"), "Vibegarden: /o/index.html");
  assert.equal(summaryLines({ out: "/o", graph })[0], savedLine("/o"));
});

test("help needs no repo, and -h is never taken for one", () => {
  assert.equal(parseArgs(["--help"]).help, true);
  assert.equal(parseArgs(["-h"]).repo, null);
  assert.equal(parseArgs(["-v"]).version, true);
});

test("with no folder named, a run reads the one it was started from", () => {
  assert.equal(parseArgs([]).repo, ".");
  assert.equal(parseArgs(["--no-open"]).repo, ".");
});

test("help names every command, and every option of a run", () => {
  for (const command of ["signin", "init", "traffic", "shots"]) assert.match(HELP, new RegExp(`^  vibegarden ${command}\\b`, "m"), command);
  // Set aside in stash/ with the tests and before-and-after they belong to
  for (const gone of ["test", "before", "after", "dev", "auth", "change", "pages", "changes"]) assert.doesNotMatch(HELP, new RegExp(`^  vibegarden ${gone}\\b`, "m"), gone);
  const flags = [...USAGE.matchAll(/--[a-z-]+/g)].map(([flag]) => flag);
  for (const flag of flags) assert.ok(HELP.includes(flag), flag);
});

test("bad arguments are refused with a reason", () => {
  assert.throws(() => parseArgs(["app", "--out"]), /--out needs a value/);
  assert.throws(() => parseArgs(["app", "--nope"]), /unknown argument --nope/);
  assert.throws(() => parseArgs(["app", "extra-repo"]), /unknown argument extra-repo/);
  // A test run's flags went to stash/ with it
  for (const flag of ["--url", "--strict", "--reset", "--allow-writes", "--only"]) assert.throws(() => parseArgs(["app", flag]), new RegExp(`unknown argument ${flag}`), flag);
});

// So `vibegarden test` in an app with a test/ folder never draws that folder
// as the app, and an old note's `before`/`after` says what happened
test("the set-aside commands are refused by name", async () => {
  for (const verb of ["test", "before", "after"]) await assert.rejects(main([verb, "x"]), { message: setAsideText(verb) }, verb);
  assert.equal(setAsideText("test"), "vibegarden test is set aside for now. Run vibegarden to draw the tree.");
});

test("a setting the picture browser left out is said in the summary", () => {
  const graph = { roles: [{ name: "guest", kind: "account" }], nodes: [], settingProblems: ["tests.json: settings.writeHosts must be a list of host names"] };
  assert.ok(summaryLines({ out: "/o", graph }).includes("Setting not used: tests.json: settings.writeHosts must be a list of host names"));
});

test("the app's settings are read from its .vibegarden folder, else the output folder", async (t) => {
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

test("a scan that stopped at its limit is said in the summary and in --json", () => {
  const graph = { source: { guessed: false, fileLimit: 20000 }, roles: [{ name: "guest", label: "Visitor", kind: "account" }], nodes: [] };
  assert.ok(summaryLines({ out: "/o", graph }).includes("Stopped at 20,000 files, so pages may be missing."));
  assert.equal(runJson({ out: "/o", graph }).fileLimit, 20000);
});

test("--app picks the app in a monorepo, and guessed pages are said in the summary", () => {
  assert.equal(parseArgs(["repo", "--app", "apps/web"]).app, "apps/web");
  const graph = { name: "shop", source: { guessed: true }, roles: [{ name: "guest", label: "Visitor", status: "source-only" }], nodes: [{ type: "page", role: "guest", path: "/pricing", evidence: [{ kind: "source", file: "src/App.tsx", line: 3 }] }] };
  assert.ok(summaryLines({ out: "/o", graph }).includes("Pages guessed from paths in the code."));
  assert.ok(!summaryLines({ out: "/o", graph: { ...graph, source: { guessed: false, frameworks: ["next"] } } }).some((l) => l.startsWith("Pages guessed")));
  // No page at all: said plainly, with where to run it instead
  const none = summaryLines({ out: "/o", graph: { ...graph, nodes: [{ type: "page", role: "guest", path: "/", evidence: [] }] } });
  assert.ok(none.includes("No pages found in shop. Run vibegarden in your app's folder, or pass --app."), none.join("\n"));
  assert.ok(!none.some((l) => l.startsWith("Pages guessed")));
});

test("a folder that isn't there is said so, not as a file system error", async (t) => {
  const temp = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-nofolder-")));
  t.after(() => rm(temp, { recursive: true, force: true }));
  await assert.rejects(main([join(temp, "nothing"), "--no-open", "--out", join(temp, "out")]), { message: `no folder at ${join(temp, "nothing")}` });
  await writeFile(join(temp, "a-file"), "x");
  await assert.rejects(main([join(temp, "a-file"), "--no-open", "--out", join(temp, "out")]), { message: `no folder at ${join(temp, "a-file")}` });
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
  assert.deepEqual(data.pages.map((p) => [p.path, p.journey, p.status]), [["/", "Visitor", "source-only"]]);
  assert.deepEqual(data.journeys, [{ name: "guest", label: "Visitor" }]);
  assert.equal(data.guessed, true);
  assert.deepEqual(await readdir(join(repo, ".vibegarden")), ["tests.generated.json"]);
  assert.equal(await readFile(join(repo, ".vibegarden", "tests.generated.json"), "utf8"), suite);
});

test("a bare run goes live for a person at a terminal, or when --live asks", () => {
  const tty = { isTTY: true }, pipe = { isTTY: false };
  assert.equal(wantsLive(parseArgs([]), { stdout: tty, env: {} }), true);
  assert.equal(wantsLive(parseArgs([]), { stdout: pipe, env: {} }), false, "an agent's pipe exits");
  assert.equal(wantsLive(parseArgs([]), { stdout: tty, env: { CI: "1" } }), false, "CI exits");
  assert.equal(wantsLive(parseArgs(["--json"]), { stdout: tty, env: {} }), false, "--json is for an agent");
  assert.equal(wantsLive(parseArgs(["--live"]), { stdout: pipe, env: { CI: "1" } }), true, "unless it asks");
  assert.equal(parseArgs(["--port", "5300"]).port, 5300);
  assert.throws(() => parseArgs(["--port", "0"]), /--port needs a port number/);
  assert.equal(parseArgs(["--json"]).open, false, "--json opens nothing");
  assert.equal(parseArgs(["--json", "--open"]).open, "always", "unless asked");
});

test("the JSON run lists the pages, each with its journey and when it last changed", () => {
  const page = (path, extra) => ({ id: `p:guest:${path}`, type: "page", role: "guest", path, label: path === "/" ? "Home" : "Items", status: "source-only", ...extra });
  const graph = { roles: [{ name: "guest", label: "Visitor" }], nodes: [page("/"), page("/items", { status: "observed", lastChange: { at: "2026-12-08T10:00:00.000Z" } })] };
  assert.deepEqual(runJson({ out: "/o", graph }), { tree: "/o/index.html", guessed: false, journeys: [{ name: "guest", label: "Visitor" }], pages: [
    { path: "/", name: "Home", journey: "Visitor", status: "source-only", changed: null },
    { path: "/items", name: "Items", journey: "Visitor", status: "observed", changed: "2026-12-08T10:00:00.000Z" }] });
});

test("--open opens the tree from a pipe", () => {
  assert.equal(shouldOpen(parseArgs(["--open"]), { stdout: { isTTY: false }, env: {} }), true);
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

test("the running app is the server working in its folder, on any port, never another app's", async (t) => {
  const { runningApp } = await import("../src/host/proxy.mjs");
  const { createServer } = await import("node:http");
  const { realpath } = await import("node:fs/promises");
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-running-"));
  const listen = async (handler) => { const s = createServer(handler); await new Promise((r) => s.listen(0, "127.0.0.1", r)); return s; };
  const page = await listen((req, res) => { res.setHeader("content-type", "text/html"); res.end("<!doctype html>"); });
  const frame = await listen((req, res) => { res.statusCode = 421; res.end(); });
  t.after(async () => { for (const s of [page, frame]) await new Promise((r) => s.close(r)); await rm(dir, { recursive: true, force: true }); });
  const home = await realpath(dir);
  const at = (s) => s.address().port;
  assert.equal(await runningApp(dir, { servers: [] }), null, "no package.json, no app to look for");
  await writeFile(join(dir, "package.json"), JSON.stringify({ scripts: { dev: "vite --port 1" } }));

  const own = [{ pid: 1, port: at(frame), cwd: home, command: "node vite" }, { pid: 1, port: at(page), cwd: join(home, "web"), command: "node vite" }];
  assert.equal((await runningApp(dir, { servers: own })).port, String(at(page)), "its own server, whatever port the setup names, and the port that answers with a page");
  const garden = [{ pid: 2, port: at(page), cwd: home, command: "node /x/node_modules/.bin/vibegarden --live" }];
  assert.equal(await runningApp(dir, { servers: garden }), null, "a live garden's own proxy is never the app");

  await writeFile(join(dir, "package.json"), JSON.stringify({ scripts: { dev: `vite --port ${at(page)}` } }));
  assert.equal((await runningApp(dir, { servers: null })).port, String(at(page)), "where processes can't be read, the named port");
  const other = [{ pid: 3, port: at(page), cwd: "/elsewhere/other-app", command: "node vite" }];
  assert.equal(await runningApp(dir, { servers: other }), null, "a port whose owner works in another folder is never taken");
  const docker = [{ pid: 4, port: at(page), cwd: "/Applications/Docker.app", command: "com.docker.backend" }];
  assert.equal((await runningApp(dir, { servers: docker })).port, String(at(page)), "a container's forwarded port says nothing against it");
});

test("the app is asked at the address its own server is bound to when another process listens on the same port", async (t) => {
  const { originOf, runningApp } = await import("../src/host/proxy.mjs");
  const mine = (host, port = 6000) => ({ pid: 1, port, host, cwd: "/a", command: "node vite" }), other = (host, port = 6000) => ({ pid: 2, port, host, cwd: "/b", command: "node next dev" });
  const at = (own, servers) => originOf(6000, own, [...own, ...servers]);
  assert.equal(at([mine("127.0.0.1")], []), "http://localhost:6000", "alone on its port: the name the person's browser uses");
  assert.equal(at([mine("[::1]")], []), "http://localhost:6000");
  assert.equal(at([mine("127.0.0.1")], [other("*", 6001)]), "http://localhost:6000", "another port is no one's business");
  assert.equal(at([mine("127.0.0.1")], [other("*")]), "http://127.0.0.1:6000", "localhost may reach the other one");
  assert.equal(at([mine("[::1]")], [other("127.0.0.1")]), "http://[::1]:6000");
  assert.equal(at([mine("*")], [other("[::1]")]), "http://127.0.0.1:6000", "on every interface: the loopback address the other doesn't hold");
  assert.equal(at([mine("*")], [other("127.0.0.1")]), "http://[::1]:6000");
  assert.equal(at([mine("*")], [other("*")]), "http://localhost:6000", "nothing tells them apart");
  assert.equal(at([{ pid: 1, port: 6000, cwd: "/a" }], [{ pid: 2, port: 6000, cwd: "/b" }]), "http://localhost:6000", "where the addresses aren't known");

  // And so it is found, ranked and returned there
  const { createServer } = await import("node:http");
  const dir = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-bound-")));
  await writeFile(join(dir, "package.json"), JSON.stringify({ scripts: { dev: "vite" } }));
  const asked = [];
  const app = createServer((req, res) => { asked.push(req.headers.host); res.setHeader("content-type", "text/html"); res.end("<!doctype html>"); });
  await new Promise((r) => app.listen(0, "127.0.0.1", r));
  t.after(async () => { await new Promise((r) => app.close(r)); await rm(dir, { recursive: true, force: true }); });
  const port = app.address().port;
  const servers = [{ pid: 1, port, host: "127.0.0.1", cwd: dir, command: "node vite" }, { pid: 2, port, host: "*", cwd: "/elsewhere/other-app", command: "node next dev" }];
  assert.equal((await runningApp(dir, { servers })).origin, `http://127.0.0.1:${port}`);
  assert.deepEqual(asked, [`127.0.0.1:${port}`], "its home was asked there too");
  assert.equal((await runningApp(dir, { servers: servers.slice(0, 1) })).origin, `http://localhost:${port}`);
});

test("a dev server started in the app's folder on an unnamed port is found from its process", async (t) => {
  const { listeners } = await import("../src/host/listeners.mjs");
  if (!(await listeners())) return t.skip("this machine doesn't say which process serves a port");
  const { runningApp } = await import("../src/host/proxy.mjs");
  const { spawn } = await import("node:child_process");
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-process-"));
  await writeFile(join(dir, "package.json"), JSON.stringify({ scripts: { dev: "vite --port 1" } }));
  const child = spawn(process.execPath, ["-e", 'const s=require("http").createServer((q,r)=>{r.setHeader("content-type","text/html");r.end("<p>")});s.listen(0,"127.0.0.1",()=>console.log(s.address().port))'], { cwd: dir });
  t.after(async () => { child.kill(); await rm(dir, { recursive: true, force: true }); });
  const port = await new Promise((done) => child.stdout.once("data", (d) => done(String(d).trim())));
  assert.equal((await runningApp(dir)).port, port);
});

test("listening ports are read from lsof and ss, loopback and every interface only", async () => {
  const { parseLsof, parseSs, parseCwds } = await import("../src/host/listeners.mjs");
  assert.deepEqual(parseLsof("p42\nf12\nn127.0.0.1:5240\nf13\nn[::1]:5240\np7\nf3\nn192.168.1.4:22\nf4\nn*:3000\n"),
    [{ pid: 42, port: 5240, host: "127.0.0.1" }, { pid: 42, port: 5240, host: "[::1]" }, { pid: 7, port: 3000, host: "*" }]);
  assert.deepEqual(parseSs('LISTEN 0 511 127.0.0.1:5173 0.0.0.0:* users:(("node",pid=42,fd=20))\nLISTEN 0 4096 [::]:8080 [::]:*\nLISTEN 0 5 10.0.0.2:22 0.0.0.0:* users:(("sshd",pid=1,fd=3))\n'),
    [{ pid: 42, port: 5173, host: "127.0.0.1" }]);
  assert.deepEqual(parseSs('LISTEN 0 511 [::1]:5173 [::]:* users:(("node",pid=42,fd=20))\nLISTEN 0 511 *:3000 *:* users:(("node",pid=43,fd=20))\nLISTEN 0 511 [::]:3001 [::]:* users:(("node",pid=44,fd=20))\n'),
    [{ pid: 42, port: 5173, host: "[::1]" }, { pid: 43, port: 3000, host: "*" }, { pid: 44, port: 3001, host: "*" }]);
  assert.deepEqual([...parseCwds("p42\nfcwd\nn/home/me/app\np7\nfcwd\nn/\n")], [[42, "/home/me/app"], [7, "/"]]);
});

test("two projects in folders of the same name keep their own output and sign-in folders; the first keeps the plain name, and a moved one keeps its own", async (t) => {
  const { homeName } = await import("../src/suite-paths.mjs");
  const { sessionsDir, profileDir } = await import("../src/signin.mjs");
  const temp = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-names-")));
  const before = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = join(temp, "sessions");
  t.after(async () => { if (before === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = before; await rm(temp, { recursive: true, force: true }); });
  const name = `shop${process.pid}`;
  const first = join(temp, "work", name), second = join(temp, "clients", name);
  for (const dir of [first, second]) await mkdir(dir, { recursive: true });
  assert.equal(homeName(first), name);
  assert.match(homeName(second), new RegExp(`^${name}-[0-9a-f]{8}$`));
  assert.equal(homeName(second), homeName(second), "the same name each time");
  assert.notEqual(defaultOut(first), defaultOut(second));
  assert.equal(basename(defaultOut(second)), homeName(second));
  assert.equal(sessionsDir(second), join(temp, "sessions", homeName(second)));
  assert.equal(profileDir(second), join(temp, "sessions", ".chrome", homeName(second)));
  assert.equal(sessionsDir(first), join(temp, "sessions", name));
  assert.match(defaultOut(second, "apps/web"), new RegExp(`${homeName(second)}-apps-web$`));
  // A project whose folder is gone leaves the name to the next
  const moved = join(temp, "moved", `cafe${process.pid}`), gone = join(temp, "old", `cafe${process.pid}`);
  await mkdir(moved, { recursive: true });
  await mkdir(join(temp, "sessions", ".owners"), { recursive: true });
  await writeFile(join(temp, "sessions", ".owners", `cafe${process.pid}`), `${gone}\n`);
  assert.equal(homeName(moved), `cafe${process.pid}`);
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

test("going live readies the picture browser, and a garden that found none takes its pictures then", async () => {
  const { readyPictures } = await import("../src/cli.mjs");
  const said = [], ready = [];
  const garden = { browserReady: () => ready.push("ready") };
  let closed = 0;
  await readyPictures(garden, { say: (l) => said.push(l), launch: async ({ say }) => { say("Installing Chromium for the browser run (once)…"); return { close: async () => { closed++; } }; } });
  assert.deepEqual(ready, ["ready"]);
  assert.equal(closed, 1, "the browser it launched to check is closed");
  assert.deepEqual(said, ["Installing Chromium for the browser run (once)…"]);
  said.length = 0;
  await readyPictures(garden, { say: (l) => said.push(l), launch: async () => { throw new Error("Couldn't install Chromium: the installer exited with 1.\n  no space"); } });
  assert.deepEqual(ready, ["ready"], "not ready after a failure");
  assert.deepEqual(said, ["Couldn't get the browser ready: Couldn't install Chromium: the installer exited with 1. The garden has no pictures until it is: stop it and run vibegarden again to try once more."]);
});

test("the running app is its own server whatever its home answers, never a port that serves no pages", async (t) => {
  const { runningApp } = await import("../src/host/proxy.mjs");
  const { createServer } = await import("node:http");
  const dir = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-status-")));
  const listen = async (status) => { const s = createServer((req, res) => { res.statusCode = status; res.end(); }); await new Promise((r) => s.listen(0, "127.0.0.1", r)); return s; };
  // The app names a port that `others` below holds for another app, so no port
  // is asked for real: with none named, the usual ones are, and a port freed
  // here for it can be taken by another test before it is asked
  await writeFile(join(dir, "package.json"), JSON.stringify({ scripts: { dev: "next dev -p 5173" } }));
  const servers = { missing: await listen(404), broken: await listen(500), signin: await listen(401), frame: await listen(421), socket: await listen(426), fine: await listen(204) };
  t.after(async () => { for (const s of Object.values(servers)) await new Promise((r) => s.close(r)); await rm(dir, { recursive: true, force: true }); });
  const at = (name) => servers[name].address().port;
  // Whatever really runs on this machine's usual ports is another app's
  const others = [5173, 3000, 4321, 8080, 8000, 5174].map((port) => ({ pid: 2, port, cwd: "/elsewhere/another-app", command: "node vite" }));
  const own = (...names) => names.map((name) => ({ pid: 1, port: at(name), cwd: dir, command: "node next dev" }));
  for (const name of ["missing", "broken", "signin"]) assert.equal((await runningApp(dir, { servers: own(name) }))?.port, String(at(name)), `a home that answers ${name} is still the app`);
  assert.equal((await runningApp(dir, { servers: own("frame", "missing") })).port, String(at("missing")));
  assert.equal((await runningApp(dir, { servers: own("missing", "fine") })).port, String(at("fine")), "a good answer comes first");
  assert.equal(await runningApp(dir, { servers: [...own("frame", "socket"), ...others] }), null, "a live frame's port and a websocket's are not the app");
  // The folder is still what decides: the same answer from another app's folder is not taken
  assert.equal(await runningApp(dir, { servers: [...others, { pid: 1, port: at("missing"), cwd: "/elsewhere/other-app", command: "node next dev" }] }), null);
  assert.equal(await runningApp(dir, { servers: [...others, { pid: 1, port: at("missing"), cwd: `${dir}-other`, command: "node next dev" }] }), null, "nor from a folder that only begins with the same name");
});

// ---------- init and a next.config whose export is wrapped ------------------------------------------
const OWN = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).version;
async function nextApp(t, config, more = {}) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-next-init-")));
  t.after(() => removeFolder(dir));
  const files = {
    "package.json": JSON.stringify({ name: "wrapped", dependencies: { next: "15" }, devDependencies: { vibegarden: `^${OWN}` } }, null, 2) + "\n",
    "node_modules/vibegarden/package.json": JSON.stringify({ name: "vibegarden", version: OWN, exports: { "./package.json": "./package.json" } }),
    "tsconfig.json": "{}", "next.config.ts": config,
    "app/page.tsx": "export default function Page() { return null; }\n",
    "app/layout.tsx": "export default function RootLayout({ children }: { children: React.ReactNode }) {\n  return (\n    <html>\n      <body>{children}</body>\n    </html>\n  );\n}\n",
    ...more,
  };
  for (const [name, text] of Object.entries(files)) { await mkdir(join(dir, name, ".."), { recursive: true }); await writeFile(join(dir, name), text); }
  return dir;
}
// What init writes for the coding agent in an app with neither
const NOTED = [".vibegarden/.gitignore", "AGENTS.md", "CLAUDE.md"];
// The route 0.6.23 and older wrote: an app that has one keeps that setup
const ROUTE_AT = "app/vibegarden/[[...path]]/route.ts";
const ROUTE = 'export const dynamic = "force-dynamic";\n\nexport async function GET(request: Request) {\n  if (process.env.NODE_ENV !== "development") return new Response(null, { status: 404 });\n  const handler = await import("vibegarden/next");\n  return handler.GET(request);\n}\n\nexport const HEAD = GET;\nexport const POST = GET;\n';
const initIn = async (dir) => {
  const { init } = await import("../src/init.mjs");
  const said = [];
  const done = await init([], { cwd: dir, say: (l) => said.push(l), browser: async () => {}, open: async () => assert.fail("init opened a window in a test"), running: async () => null, serves: async () => true, run: () => assert.fail("nothing to install") });
  return { said, changed: done.changed.map((path) => path.slice(dir.length + 1)).sort() };
};

test("init sets up a next.config whose export is wrapped: withX(config), withX(options)(config), plugins.reduce(fn, config)", async (t) => {
  const { withNextExternal } = await import("../src/init.mjs");
  const shapes = {
    "withX(config)": 'import withMDX from "@next/mdx";\nimport type { NextConfig } from "next";\n\nconst nextConfig: NextConfig = {\n  reactStrictMode: true,\n};\n\nexport default withMDX(nextConfig);\n',
    "withX(options)(config)": 'import analyzer from "@next/bundle-analyzer";\n\nconst nextConfig = {\n  images: { unoptimized: true },\n};\n\nexport default analyzer({ enabled: process.env.ANALYZE === "true" })(nextConfig);\n',
    "plugins.reduce(fn, config)": 'import withA from "a";\nimport withB from "b";\n\nconst plugins = [withA, withB];\nconst nextConfig = {\n  poweredByHeader: false,\n};\n\nexport default plugins.reduce((config, plugin) => plugin(config), nextConfig);\n',
  };
  for (const [shape, config] of Object.entries(shapes)) {
    // The config alone: no route, and the layout as it was
    const alone = await nextApp(t, config), done = await initIn(alone);
    assert.deepEqual(done.changed, [...NOTED, "next.config.ts"], shape);
    assert.ok(done.said.includes("Set up next.config.ts for Vibegarden"), shape);
    const made = await readFile(join(alone, "next.config.ts"), "utf8");
    assert.match(made, /\.withVibegarden\(appConfig, \{ bubble: true \}\)\(phase, context\) : appConfig;\n$/, shape);
    assert.doesNotMatch(made, /serverExternalPackages/, `${shape}: nothing of ours for Next to bundle`);
    for (const line of config.split("\n").filter((l) => l && !/^export default/.test(l))) assert.ok(made.includes(line), `${shape}: ${line}`);
    assert.deepEqual((await initIn(alone)).changed, [], `${shape}: a second run changes nothing`);

    const dir = await nextApp(t, config, { [ROUTE_AT]: ROUTE });
    const first = await initIn(dir);
    const after = await readFile(join(dir, "next.config.ts"), "utf8");
    assert.match(after, /const nextConfig(?:: NextConfig)? = \{\n {2}serverExternalPackages: \["vibegarden"\],\n/, `${shape}: the line is in the object the wrapper is handed`);
    assert.ok(!first.said.some((l) => /Couldn't change/.test(l)), first.said.join("\n"));
    assert.ok(first.said.includes("Set up next.config.ts for Vibegarden"), shape);
    assert.deepEqual(first.changed, [...NOTED, "app/layout.tsx", "next.config.ts"], shape);
    assert.doesNotMatch(after, /bubble/, `${shape}: its layout has the bubble`);
    // What the app wrote is all still there, wrappers and all
    for (const line of config.split("\n").filter((l) => l && !/^export default|^const nextConfig/.test(l))) assert.ok(after.includes(line), `${shape}: ${line}`);
    assert.deepEqual((await initIn(dir)).changed, [], `${shape}: a second run changes nothing`);
  }
  // Wrappers inside wrappers, a config written where it is handed over, and Next 14's key
  assert.equal(withNextExternal('module.exports = withA(withB({ images: {} }), { silent: true });\n', "next.config.js"), 'module.exports = withA(withB({\n  serverExternalPackages: ["vibegarden"], images: {} }), { silent: true });\n');
  assert.equal(withNextExternal('const c = { experimental: { ppr: true } };\nmodule.exports = withA(c);\n', "next.config.js", { legacy: true }), 'const c = { experimental: { serverComponentsExternalPackages: ["vibegarden"], ppr: true } };\nmodule.exports = withA(c);\n');
  // A wrapper's own options are never taken for the config
  // Something spread in is read through where it is written there, and only then
  assert.equal(withNextExternal('export default withA({ ...(process.env.HOSTS ? { allowedDevOrigins: [] } : {}), images: {} });\n', "next.config.ts"), 'export default withA({\n  serverExternalPackages: ["vibegarden"], ...(process.env.HOSTS ? { allowedDevOrigins: [] } : {}), images: {} });\n');
  assert.equal(withNextExternal('export default { ...(process.env.X && { serverExternalPackages: ["sharp"] }) };\n', "next.config.ts"), null);
  assert.equal(withNextExternal('import base from "./base";\nexport default { ...base };\n', "next.config.ts"), null);
  assert.equal(withNextExternal('import config from "./config";\nexport default withA(config, { silent: true });\n', "next.config.ts"), null);
  assert.equal(withNextExternal('import config from "./config";\nexport default withA({ enabled: true })(config);\n', "next.config.ts"), null);
  assert.equal(withNextExternal('const a = b;\nconst b = a;\nexport default withA(a);\n', "next.config.ts"), null);
});

test("the line init writes round a next.config.ts export passes the app's strict type-check; a JavaScript config keeps the short one", async (t) => {
  const { withNextStandIn } = await import("../src/init.mjs");
  const typed = 'process.env.NODE_ENV === "development" ? async (phase: string, context: { defaultConfig: unknown }) => (await import("vibegarden/next/config")).withVibegarden(nextConfig)(phase, context) : nextConfig';
  const source = 'import type { NextConfig } from "next";\n\nconst nextConfig: NextConfig = {\n  reactStrictMode: true,\n};\n\nexport default nextConfig;\n';
  const made = withNextStandIn(source, "next.config.ts");
  assert.equal(made, source.replace("export default nextConfig;", `export default ${typed};`));
  assert.equal(withNextStandIn(source, "next.config.mts"), made, "a .mts config too");
  assert.match(withNextStandIn("const nextConfig = {};\nexport default nextConfig;\n", "next.config.mjs"), /async \(\.\.\.args\) => .*\(\.\.\.args\) : nextConfig/);
  assert.doesNotMatch(made, /\.\.\.args/);

  // And through init, checked as the app's own tsc would under strict
  const dir = await nextApp(t, source);
  await initIn(dir);
  const written = await readFile(join(dir, "next.config.ts"), "utf8");
  const asking = typed.replace("(nextConfig)", "(nextConfig, { bubble: true })");
  assert.equal(withNextStandIn(source, "next.config.ts", { bubble: true }), source.replace("export default nextConfig;", `export default ${asking};`));
  assert.ok(written.includes(asking), written);
  const ts = (await import("typescript")).default;
  const types = join(dir, "types.d.ts");
  await writeFile(types, 'declare module "next" { export interface NextConfig { reactStrictMode?: boolean; serverExternalPackages?: string[] } }\ndeclare const process: { env: Record<string, string | undefined> };\n');
  const options = { strict: true, noEmit: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, skipLibCheck: true, types: [],
    paths: { "vibegarden/next/config": [join(process.cwd(), "src/host/next-config.d.ts")] } };
  const check = (file) => { const program = ts.createProgram([file, types], options); return ts.getPreEmitDiagnostics(program).map((d) => `TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`); };
  assert.deepEqual(check(join(dir, "next.config.ts")), [], "the written config type-checks under strict");
  // The check is a real one: the untyped line fails it as it did in the app
  const loose = join(dir, "loose.config.ts");
  await writeFile(loose, written.replace(/async \(phase: string, context: \{ defaultConfig: unknown \}\)/, "async (...args)").replace("(phase, context)", "(...args)"));
  assert.ok(check(loose).some((d) => d.startsWith("TS7019")), check(loose).join("\n"));
});

test("the garden's own requests are kept out of next dev's request log, where Next knows the setting and the app hasn't chosen otherwise", async () => {
  const { createRequire } = await import("node:module");
  const { quietLog } = createRequire(import.meta.url)("../src/host/next-config.cjs");
  const made = quietLog({ reactStrictMode: true }, [15, 2]);
  const [ignore] = made.logging.incomingRequests.ignore;
  assert.equal(made.reactStrictMode, true);
  for (const url of ["/vibegarden", "/vibegarden/", "/vibegarden/events", "/vibegarden/signin/take", "/vibegarden?x=1"]) assert.ok(ignore.test(url), url);
  for (const url of ["/", "/vibegardens", "/app/vibegarden", "/pricing"]) assert.ok(!ignore.test(url), url);
  // The app's own choices stay, and its own patterns come first
  const own = /^\/health/;
  const kept = quietLog({ logging: { fetches: { fullUrl: true }, incomingRequests: { ignore: [own] } } }, [16, 0]);
  assert.deepEqual(kept.logging.incomingRequests.ignore, [own, ignore]);
  assert.deepEqual(kept.logging.fetches, { fullUrl: true });
  assert.deepEqual(quietLog({ logging: { incomingRequests: true } }, [16, 0]).logging.incomingRequests, { ignore: [ignore] });
  for (const config of [{ logging: false }, { logging: { incomingRequests: false } }]) assert.equal(quietLog(config, [16, 0]), config, "turned off by the app: left as it is");
  // A Next that doesn't know the setting is given nothing new
  for (const version of [[15, 1], [14, 2], [0, 0]]) { const config = { a: 1 }; assert.equal(quietLog(config, version), config); }
});

test("init leaves a next.config that names vibegarden alone, and one it can't change still gets the route, the bubble and the one line to add", async (t) => {
  const { withNextExternal } = await import("../src/init.mjs");
  // Named already, in a config made in a way init can't follow
  const named = 'const base = { serverExternalPackages: ["sharp", "vibegarden"] };\n\nexport default async function config() {\n  return { ...base };\n}\n';
  assert.equal(withNextExternal(named, "next.config.ts"), named);
  assert.equal(withNextExternal('export default withA({ serverExternalPackages: ["vibegarden"] });\n', "next.config.ts"), 'export default withA({ serverExternalPackages: ["vibegarden"] });\n');
  const has = await nextApp(t, named);
  const kept = await initIn(has);
  assert.equal(await readFile(join(has, "next.config.ts"), "utf8"), named, "left as it is");
  assert.ok(!kept.said.some((l) => /Couldn't change/.test(l)), kept.said.join("\n"));
  assert.deepEqual(kept.changed, [...NOTED, "app/layout.tsx", "app/vibegarden/[[...path]]/route.ts"]);

  // A config a function works out: not changed, and nothing waits for it
  const made = 'import { PHASE_DEVELOPMENT_SERVER } from "next/constants";\n\nexport default async function config(phase: string) {\n  const base = await load(phase);\n  return { ...base, reactStrictMode: phase === PHASE_DEVELOPMENT_SERVER };\n}\n';
  assert.equal(withNextExternal(made, "next.config.ts"), null);
  const dir = await nextApp(t, made);
  const first = await initIn(dir);
  assert.equal(await readFile(join(dir, "next.config.ts"), "utf8"), made, "the config is left as it is");
  assert.deepEqual(first.changed, [...NOTED, "app/layout.tsx", "app/vibegarden/[[...path]]/route.ts"], "the route and the bubble are written all the same");
  assert.match(await readFile(join(dir, "app/vibegarden/[[...path]]/route.ts"), "utf8"), /vibegarden\/next/);
  assert.match(await readFile(join(dir, "app/layout.tsx"), "utf8"), /\/vibegarden\/bubble\.js/);
  const lines = first.said.filter((l) => /Couldn't change/.test(l));
  assert.deepEqual(lines, ['Couldn\'t change next.config.ts safely, so it is left as it is. Add this line to the config it exports:\n\n  serverExternalPackages: ["vibegarden"],'], "one line to add, said once");
  assert.ok(!first.said.some((l) => /run init again|Changed nothing/.test(l)), first.said.join("\n"));
  assert.equal(first.said.at(-1), "Open /vibegarden on the port Next prints while your dev server runs: http://localhost:3000/vibegarden unless 3000 is taken.");
  // Next 14 is told its own key
  const old = await nextApp(t, made, { "package.json": JSON.stringify({ name: "wrapped", dependencies: { next: "^14.2.0" }, devDependencies: { vibegarden: `^${OWN}` } }, null, 2) + "\n" });
  assert.ok((await initIn(old)).said.some((l) => l.endsWith('\n\n  experimental: { serverComponentsExternalPackages: ["vibegarden"] },')));
  // Once the person has added the line, init has nothing to say about it
  await writeFile(join(dir, "next.config.ts"), made.replace("return { ...base,", 'return { ...base, serverExternalPackages: ["vibegarden"],'));
  const second = await initIn(dir);
  assert.deepEqual(second.changed, []);
  assert.ok(!second.said.some((l) => /Couldn't change/.test(l)));
  assert.ok(second.said.includes("Vibegarden is already set up here. Changed nothing."));
});

test("a static Next.js site (output: \"export\") gets no route, which its build would stop at, and one an earlier init wrote goes", async (t) => {
  const { exportsStatic, init } = await import("../src/init.mjs");
  const { setUpInside } = await import("../src/host/app-ports.mjs");
  const { access } = await import("node:fs/promises");
  const at = "app/vibegarden/[[...path]]/route.ts", there = (dir, path) => access(join(dir, path)).then(() => true, () => false);
  const config = 'import type { NextConfig } from "next";\n\nconst nextConfig: NextConfig = {\n  output: "export",\n  trailingSlash: true,\n};\n\nexport default nextConfig;\n';
  // As 0.6.13 and 0.6.14 left one
  const route = 'export const dynamic = "force-dynamic";\n\nexport async function GET(request: Request) {\n  if (process.env.NODE_ENV !== "development") return new Response(null, { status: 404 });\n  const handler = await import("vibegarden/next");\n  return handler.GET(request);\n}\n\nexport const HEAD = GET;\nexport const POST = GET;\n';

  const fresh = await nextApp(t, config);
  const first = await initIn(fresh);
  assert.deepEqual(first.changed, [...NOTED, "next.config.ts"]);
  assert.equal(await there(fresh, "app/vibegarden"), false);
  const set = await readFile(join(fresh, "next.config.ts"), "utf8");
  assert.match(set, /NODE_ENV === "development" \? .*vibegarden\/next\/config.* : nextConfig;/, "the dev server serves the garden from here");
  assert.equal(await setUpInside(fresh), true);
  assert.deepEqual((await initIn(fresh)).changed, [], "a second run changes nothing");

  const wrapped = set.replace("= {\n", '= {\n  serverExternalPackages: ["vibegarden"],\n').replace(", { bubble: true }", "");
  for (const text of [route, route.replaceAll('"', "'").replaceAll(";", "")]) {
    // Next 16's build reads the types its dev server made, and stops where they name a route that is gone
    const types = ".next/dev/types/validator.ts", other = ".next/types/validator.ts";
    const old = await nextApp(t, wrapped, { [at]: text, [types]: `import("../../../${at.replace(".ts", ".js")}")\n`, [other]: "export {};\n" });
    const again = await initIn(old);
    assert.deepEqual(again.changed, [...NOTED, "app/layout.tsx", at]);
    assert.ok(again.said.some((l) => l.startsWith(`Removed ${at}: next build can't export it`)), again.said.join("\n"));
    assert.equal(await there(old, "app/vibegarden"), false, "its folders go with it");
    assert.deepEqual([await there(old, types), await there(old, other)], [false, true]);
    assert.equal(await readFile(join(old, "next.config.ts"), "utf8"), wrapped);
    assert.deepEqual((await initIn(old)).changed, []);
  }
  // One the person changed is theirs to delete, and an app's own page there stays
  const mine = await nextApp(t, wrapped, { [at]: `${route}// mine\n` });
  const kept = await initIn(mine);
  assert.equal(await there(mine, at), true);
  assert.ok(kept.said.some((l) => /left as it is\. next build can't export it.*delete it/.test(l)), kept.said.join("\n"));
  const theirs = await nextApp(t, config, { [at]: "export const GET = () => new Response();\n" });
  assert.deepEqual((await initIn(theirs)).changed, []);
  // A builder's preview needs the route: nothing is set up there
  const built = await nextApp(t, config, { [at]: route.replace("vibegarden/next", "vibegarden/next/preview").replace("export const POST = GET;\n", "") });
  const said = [];
  const result = await init(["--preview"], { cwd: built, say: (l) => said.push(l), run: () => assert.fail("nothing to install") });
  assert.deepEqual(result.changed.map((path) => path.slice(built.length + 1)), [at]);
  assert.equal(await readFile(join(built, "next.config.ts"), "utf8"), config);
  assert.match(said.join("\n"), /makes a static site/);
  // A config init can't change: the line to put it through, and still no route
  const odd = 'export default async function config() {\n  return { output: "export" };\n}\n';
  const made = await nextApp(t, odd);
  const left = await initIn(made);
  assert.deepEqual(left.changed, [...NOTED, "app/layout.tsx"]);
  assert.ok(left.said.some((l) => /Couldn't change next\.config\.ts safely.*withVibegarden\(nextConfig\)/s.test(l)), left.said.join("\n"));

  for (const text of ['export default { output: "export" };', "module.exports = withX({ 'output': 'export' });", 'export default { output: process.env.CI ? "export" : undefined };', 'const output = "export";\nexport default { output };', 'const mode = "export" as const;\nexport default { output: mode };', 'const c = {};\nc.output = "export";\nexport default c;', odd]) assert.equal(exportsStatic(text, "next.config.ts"), true, text);
  for (const text of ['export default { output: "standalone" };', "export default {};", '// output: "export"\nexport default { images: { loader: "export" } };', 'const other = "export";\nexport default { output: "standalone", other };']) assert.equal(exportsStatic(text, "next.config.ts"), false, text);
});

test("server.port is read past the blocks inside server", async () => {
  const { serverPort } = await import("../src/host/proxy.mjs");
  assert.equal(serverPort('export default { server: { proxy: { "/api": { target: "http://localhost:8787" } }, port: 5190 } };'), 5190);
  assert.equal(serverPort("server: { hmr: { port: 24678 } }"), null, "a port inside another block isn't the server's");
  assert.equal(serverPort("preview: { port: 4173 }"), null);
});

test("a run kept for the live garden keeps its garden open, with the --config journeys", async (t) => {
  const { run } = await import("../src/cli.mjs");
  const root = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-keep-")));
  const app = join(root, "app");
  await mkdir(join(app, "src"), { recursive: true });
  await writeFile(join(app, "package.json"), JSON.stringify({ name: "keep", dependencies: { "react-router-dom": "6" } }));
  await writeFile(join(app, "src", "App.tsx"), 'import { Routes, Route } from "react-router-dom";\nexport const App = () => (<Routes><Route path="/" element={null} /></Routes>);\n');
  await writeFile(join(root, "roles.json"), JSON.stringify({ roles: [{ name: "owner", kind: "context" }] }));
  const opt = parseArgs([app, "--out", join(root, "out"), "--config", join(root, "roles.json")]);
  const silent = { say() {} };
  const kept = await run(opt, { progress: silent, keep: true, appUrl: () => null });
  t.after(() => kept.garden.close());
  t.after(() => removeFolder(root));
  assert.ok(kept.garden.graph, "the garden is the one that read the code");
  assert.ok(kept.garden.graph.roles.some((r) => r.name === "owner"), "with the journeys of --config");
  const plain = await run(opt, { progress: silent });
  assert.equal(plain.garden, undefined);
});

// A live run from the command itself: --live with no dev server answering,
// on a free port, in a repository with commits
test("a live run opens its garden before the code is read: Live garden first, the shell at once, then the summary and the saved tree with its changes", async (t) => {
  const { execFileSync } = await import("node:child_process");
  const { createServer } = await import("node:http");
  const temp = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-live-")));
  const repo = join(temp, "app"), out = join(temp, "out");
  await mkdir(join(repo, "src", "pages"), { recursive: true });
  await writeFile(join(repo, "package.json"), JSON.stringify({ name: "live", dependencies: { "react-router-dom": "6" } }));
  await writeFile(join(repo, "src", "App.tsx"), 'import { Routes, Route } from "react-router-dom";\nimport Home from "./pages/Home";\nexport const App = () => (<Routes><Route path="/" element={<Home />} /></Routes>);\n');
  await writeFile(join(repo, "src", "pages", "Home.tsx"), "export default function Home() { return null; }\n");
  const git = (...args) => execFileSync("git", ["-c", "user.name=Tester", "-c", "user.email=tester@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: repo, stdio: "ignore" });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-qm", "Start the app");
  await writeFile(join(repo, "src", "pages", "Home.tsx"), "export default function Home() { return <h1>Home</h1>; }\n");
  git("commit", "-qam", "Name the home page");
  // A port nothing holds, for the garden; the app's own (none answers) is Vite's
  const free = createServer();
  await new Promise((done) => free.listen(0, "127.0.0.1", done));
  const port = free.address().port;
  await new Promise((done) => free.close(done));

  const child = spawn(process.execPath, [join(process.cwd(), "bin/vibegarden.mjs"), repo, "--live", "--no-open", "--port", String(port), "--out", out], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CI: "1", VIBEGARDEN_PICTURES: "0" } });
  let stdout = "", stderr = "";
  const exited = new Promise((done) => child.on("close", done));
  t.after(async () => { child.kill("SIGKILL"); await exited; await removeFolder(temp); });
  child.stderr.on("data", (c) => { stderr += c; });
  // Each line as it is printed, and the page as it was when the garden said it was live
  let early = null;
  child.stdout.on("data", (c) => {
    stdout += c;
    if (!early && /^Live garden: /m.test(stdout)) early = fetch(`http://localhost:${port}/vibegarden/`).then((r) => r.text(), () => "");
  });
  const until = async (test, what) => { for (let i = 0; i < 1200; i++) { if (await test()) return; await new Promise((r) => setTimeout(r, 50)); } assert.fail(`${what}\n${stdout}\n${stderr}`); };
  await until(() => /^Journeys: /m.test(stdout), "no summary");
  // The saved file is named when it is written, never before
  let there = null;
  await until(() => { there ??= /^Vibegarden: /m.test(stdout) ? existsSync(join(out, "index.html")) && existsSync(join(out, "flow.json")) : null; return there !== null; }, "the saved file was never named");
  assert.equal(there, true, "the file was there when its line was printed");
  const lines = stdout.split("\n");
  const at = (start) => lines.findIndex((l) => l.startsWith(start));
  assert.equal(lines[at("Live garden: ")], `Live garden: http://localhost:${port}/vibegarden/`);
  assert.ok(at("Live garden: ") < at("Journeys: ") && at("Stop it with Ctrl-C.") < at("Journeys: ") && at("Journeys: ") < at("Vibegarden: "), `the garden is live before the summary, and the saved file's line comes last:\n${stdout}`);
  assert.equal(lines[at("Vibegarden: ")], `Vibegarden: ${join(out, "index.html")}`);
  assert.equal(lines[at("Journeys: ")], "Journeys: Visitor");
  assert.match(await early, /Vibegarden<\/title>/, "the page answered as soon as the garden said where it is");

  // The saved tree follows, with the history of changes on it
  const saved = async () => JSON.parse(await readFile(join(out, "flow.json"), "utf8").catch(() => "null"));
  await until(async () => (await saved()) && (await readdir(out)).includes("index.html"), "nothing was saved");
  const flow = await saved();
  assert.deepEqual(oldShape(flow).nodes.filter((n) => n.type === "page").map((n) => n.path), ["/"]);
  // Every change, in the list's shape: a live garden's graph carries none, the saved file all of them
  assert.deepEqual(flow.changes.map((c) => c.label), ["Name the home page", "Start the app"]);
  assert.deepEqual(flow.changes[0].pages, ["/"]);
  assert.ok(flow.changes.every((c) => !("recipe" in c)) && !("readingChanges" in flow));
  assert.deepEqual(flow.stops, flow.changes.map((c) => c.id), "which of them the list shows, two of two here");
  assert.match(await readFile(join(out, "index.html"), "utf8"), /Name the home page/);
  const live = await fetch(`http://localhost:${port}/vibegarden/`).then((r) => r.text());
  const graph = JSON.parse(/<script type="application\/json" id="data">(.*?)<\/script>/s.exec(live)[1]);
  assert.ok(!("changes" in graph) && !("readingChanges" in graph), "the live graph has no history on it");
  const beside = JSON.parse(/const LIVE = (.*);\nconst TRAFFIC = /.exec(live)[1]);
  assert.deepEqual([beside.changes.list.map((c) => c.label), beside.changes.stops.map((stop) => stop.id), beside.changesUrl], [["Name the home page", "Start the app"], flow.stops, "/vibegarden/changes"], "the live page gets the changes it shows beside it");

  // Stopped: the saved files are written once more, the garden closes what
  // it had open and the command ends by itself
  const written = (await stat(join(out, "index.html"))).mtimeMs;
  await new Promise((r) => setTimeout(r, 20));
  child.kill("SIGTERM");
  assert.equal(await Promise.race([exited, new Promise((r) => setTimeout(() => r("still running"), 8000))]), 0);
  assert.equal(stderr.split("\n").filter((l) => l.startsWith("vibegarden:")).join("\n"), "", "nothing failed");
  assert.ok((await stat(join(out, "index.html"))).mtimeMs > written, "saved again on the way out");
  assert.equal(stdout.split("\n").filter((l) => l.startsWith("Vibegarden: ")).length, 1, "and its line is said once");
});

test("a port that holds another app's garden is left to it: this garden takes the next free port; its own garden there is opened; anything else is said to be busy", async (t) => {
  const { createServer } = await import("node:http");
  const { gardenId } = await import("../src/host/core.mjs");
  const temp = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-port-")));
  const repo = join(temp, "app");
  await mkdir(join(repo, "src"), { recursive: true });
  await mkdir(join(repo, ".git"));
  await writeFile(join(repo, "package.json"), JSON.stringify({ name: "mine", dependencies: { "react-router-dom": "6" } }));
  await writeFile(join(repo, "src", "App.tsx"), 'import { Routes, Route } from "react-router-dom";\nexport const App = () => (<Routes><Route path="/" element={<p />} /></Routes>);\n');
  // What holds the port: a garden that says which app it is of, or not one at all
  let says = { garden: "0123456789abcdef" }, isGarden = true;
  const held = createServer((req, res) => {
    if (!isGarden) { res.writeHead(404); res.end(); return; }
    if (req.url === "/vibegarden/status.json") { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ pages: 3, ...says })); return; }
    res.writeHead(200, { "content-type": "text/html" });
    res.end("<!doctype html><title>other-app · Vibegarden</title>");
  });
  await new Promise((done) => held.listen(0, "127.0.0.1", done));
  const port = held.address().port;
  const children = [];
  t.after(async () => { for (const c of children) c.kill("SIGKILL"); held.closeAllConnections?.(); if (held.listening) await new Promise((r) => held.close(r)); await removeFolder(temp); });
  const run = (n) => {
    const child = spawn(process.execPath, [join(process.cwd(), "bin/vibegarden.mjs"), repo, "--live", "--no-open", "--port", String(port), "--out", join(temp, `out-${n}`)], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CI: "1", VIBEGARDEN_PICTURES: "0" } });
    children.push(child);
    const got = { stdout: "", stderr: "", code: undefined };
    child.stdout.on("data", (c) => { got.stdout += c; });
    child.stderr.on("data", (c) => { got.stderr += c; });
    got.exited = new Promise((done) => child.on("close", (code) => { got.code = code; done(code); }));
    got.child = child;
    return got;
  };
  const until = async (test, what, got) => { for (let i = 0; i < 1200; i++) { if (await test()) return; await new Promise((r) => setTimeout(r, 50)); } assert.fail(`${what}\n${got.stdout}\n${got.stderr}`); };

  // Another app's garden: never reported as this one's
  const other = run(1);
  await until(() => /^Stop it with Ctrl-C\.$/m.test(other.stdout) || other.code !== undefined, "never went live", other);
  const live = /^Live garden: http:\/\/localhost:(\d+)\/vibegarden\/$/m.exec(other.stdout);
  assert.ok(live, `its own address, not the other's:\n${other.stdout}\n${other.stderr}`);
  assert.ok(Number(live[1]) > port && Number(live[1]) <= port + 20, "the next free port");
  assert.doesNotMatch(other.stdout, /already open/);
  const status = await fetch(`http://localhost:${live[1]}/vibegarden/status.json`).then((r) => r.json());
  assert.equal(status.garden, await gardenId(repo), "and it says which app it is of");
  other.child.kill("SIGTERM");
  await other.exited;

  // A garden that doesn't say (an older one) isn't known to be this app's either
  says = {};
  const old = run(2);
  await until(() => /^Stop it with Ctrl-C\.$/m.test(old.stdout) || old.code !== undefined, "never went live", old);
  assert.doesNotMatch(old.stdout, /already open/);
  old.child.kill("SIGTERM");
  await old.exited;

  // This app's own garden: opened, not fought over
  says = { garden: await gardenId(repo) };
  const own = run(3);
  assert.equal(await own.exited, 0, own.stderr);
  assert.match(own.stdout, new RegExp(`^Live garden: http://localhost:${port}/vibegarden/ \\(already open\\)$`, "m"));

  // Not a garden at all
  isGarden = false;
  const busy = run(4);
  assert.equal(await busy.exited, 1, busy.stdout);
  assert.match(busy.stderr, new RegExp(`Port ${port} is busy\\. Choose another with --port\\.`));
  // Nor is a dev server that listens on the other loopback address alone (::1, as Vite's does on some machines)
  await new Promise((r) => held.close(r));
  const six = createServer((req, res) => { res.writeHead(404); res.end(); });
  const bound = await new Promise((done) => { six.once("error", () => done(false)); six.listen(port, "::1", () => done(true)); });
  if (bound) {
    t.after(() => new Promise((r) => { six.closeAllConnections?.(); six.close(r); }));
    const other6 = run(5);
    await until(() => other6.code !== undefined, "went live on a port a dev server holds", other6);
    assert.equal(other6.code, 1, other6.stdout);
    assert.match(other6.stderr, new RegExp(`Port ${port} is busy\\. Choose another with --port\\.`));
  }
});

test("a port is free only where a server can have it: not one another holds, nor, on Linux, one in use for a connection out", async (t) => {
  const { connect, createServer } = await import("node:net");
  const { answers, canHave } = await import("../src/host/proxy.mjs");
  const held = createServer((socket) => socket.on("error", () => {}));
  await new Promise((done) => held.listen(0, "127.0.0.1", done));
  const { port } = held.address(), out = connect(port, "127.0.0.1");
  t.after(() => { out.destroy(); held.close(); });
  await new Promise((done) => out.once("connect", done));
  assert.equal(await canHave(port), false);
  // Nothing answers there, and macOS lets a server have it all the same
  assert.equal(await answers("localhost", out.localPort), false);
  if (process.platform === "linux") assert.equal(await canHave(out.localPort), false);
  out.destroy();
  await new Promise((done) => held.close(done));
  assert.equal(await canHave(port), true);
});

test("output folder: named after the repository, and the app's place in it below the root, as the live hosts name it", async () => {
  const repo = await mkdtemp(join(tmpdir(), "vg-mono-"));
  await mkdir(join(repo, ".git"));
  await writeFile(join(repo, "package.json"), JSON.stringify({ private: true, workspaces: ["apps/*"] }));
  for (const name of ["admin", "web"]) {
    await mkdir(join(repo, "apps", name), { recursive: true });
    await writeFile(join(repo, "apps", name, "package.json"), JSON.stringify({ dependencies: { "react-router-dom": "6" } }));
  }
  assert.equal(await outFor(join(repo, "apps", "web")), defaultOut(repo, "apps/web"));
  assert.equal(await outFor(join(repo, "apps", "admin")), defaultOut(repo, "apps/admin"), "two apps, two folders");
  assert.equal(await outFor(repo), defaultOut(repo, "apps/admin"), "the root reads its first web workspace, and names its folder so");
  assert.equal(await outFor(repo, "apps/web"), defaultOut(repo, "apps/web"), "--app");
  assert.match(defaultOut(repo, "apps/web"), /vg-mono-[^/]+-apps-web$/);
  // An app at the root, and one outside git: the folder's own name
  const plain = await mkdtemp(join(tmpdir(), "vg-plain-"));
  await writeFile(join(plain, "package.json"), JSON.stringify({ devDependencies: { vite: "6" } }));
  assert.equal(await outFor(plain), defaultOut(plain));
  await rm(repo, { recursive: true, force: true });
  await rm(plain, { recursive: true, force: true });
});

// ---------- the first run in an app -------------------------------------------------------------------
test("a first run sets the app up only for a person at a terminal, and never with --no-init", async () => {
  const { setsUp } = await import("../src/init.mjs");
  const at = (argv, { isTTY = true, env = {}, versions = {} } = {}) => setsUp(parseArgs(argv), { stdout: { isTTY }, env, versions });
  assert.equal(at([]), true);
  assert.equal(at(["--no-init"]), false);
  assert.equal(at(["--json"]), false);
  assert.equal(at(["--config", "roles.json"]), false, "the app's own dev server doesn't take a role config");
  assert.equal(at([], { isTTY: false }), false, "piped");
  assert.equal(at(["--live"], { isTTY: false }), false, "an agent's live garden edits nothing");
  assert.equal(at([], { env: { CI: "1" } }), false, "CI");
  assert.equal(at([], { env: { REPL_ID: "x" } }), false, "Replit's shell");
  assert.equal(at([], { versions: { webcontainer: "1" } }), false, "Bolt's shell");
});

const VITE = 'import { defineConfig } from "vite";\nexport default defineConfig({ plugins: [] });\n';
async function firstApp(t, pkg, files = {}) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-first-")));
  t.after(() => removeFolder(dir));
  for (const [name, text] of Object.entries({ "package.json": JSON.stringify(pkg), ...files })) {
    await mkdir(join(dir, name, ".."), { recursive: true });
    await writeFile(join(dir, name), text);
  }
  return dir;
}
// The app's install, as npm leaves it: the package, the devDependency and the lockfile
async function npmInstall(dir) {
  const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  const pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
  await mkdir(join(dir, "node_modules/vibegarden"), { recursive: true });
  await writeFile(join(dir, "node_modules/vibegarden/package.json"), JSON.stringify({ name: "vibegarden", version }));
  await writeFile(join(dir, "package.json"), JSON.stringify({ ...pkg, devDependencies: { ...pkg.devDependencies, vibegarden: `^${version}` } }));
  await writeFile(join(dir, "package-lock.json"), "{}");
  return { code: 0, tail: "" };
}
const first = async (dir, options = {}) => {
  const { firstUse } = await import("../src/init.mjs");
  const said = [];
  const changed = await firstUse(dir, { say: (l) => said.push(l), browser: async () => {}, sql: async () => {}, open: async () => assert.fail("a first run opened a window from init"), running: async () => null, serves: async () => true, run: () => npmInstall(dir), ...options });
  return { changed, said };
};

test("a first run runs init once and lists the files it changed; one taken out again is not put back", async (t) => {
  const { init } = await import("../src/init.mjs");
  const dir = await firstApp(t, { name: "a", devDependencies: { vite: "8" } }, { "vite.config.ts": VITE, "index.html": "" });
  const waited = [];
  // A server that restarts for its changed config answers nothing for a while, as Next does
  const done = await first(dir, { running: async () => (/vibegarden/.test(await readFile(join(dir, "vite.config.ts"), "utf8")) ? null : new URL("http://localhost:5173")), serves: async (origin) => waited.push(origin) });
  assert.equal(done.changed, true);
  assert.match(done.said[0], /^First run in this app: .*vibegarden --no-init$/);
  assert.ok(done.said.includes("Files changed: package.json, package-lock.json, vite.config.ts, AGENTS.md, CLAUDE.md, .vibegarden/.gitignore"), done.said.join("\n"));
  assert.deepEqual(waited, ["http://localhost:5173"], "the run waits for the restarted dev server before it opens the garden there");
  assert.match(await readFile(join(dir, "vite.config.ts"), "utf8"), /vibegarden\(\)/);
  assert.deepEqual(await first(dir), { changed: false, said: [] }, "a second run says nothing of it");

  await writeFile(join(dir, "vite.config.ts"), VITE);
  assert.deepEqual(await first(dir), { changed: false, said: [] }, "taken out by the person, it stays out");
  const said = [], once = await init(["--once"], { cwd: dir, say: (l) => said.push(l) });
  assert.deepEqual([once.changed, said], [[], ["vibegarden init has run here before. Changed nothing. To run it again: vibegarden init"]]);
  assert.equal(await readFile(join(dir, "vite.config.ts"), "utf8"), VITE);
});

test("an app set up already, by a teammate say, is left as it is, and stays out once taken out", async (t) => {
  const config = 'import vibegarden from "vibegarden/vite";\nexport default { plugins: [vibegarden()] };\n';
  const dir = await firstApp(t, { name: "a", devDependencies: { vite: "8" } }, { "vite.config.ts": config });
  const run = () => assert.fail("nothing to install");
  assert.deepEqual(await first(dir, { run }), { changed: false, said: [] });
  await writeFile(join(dir, "vite.config.ts"), VITE);
  assert.deepEqual(await first(dir, { run }), { changed: false, said: [] });
});

test("a first run says nothing where init has nowhere to go, and a failed one is said, changes nothing and is tried again", async (t) => {
  const run = () => assert.fail("nothing to install");
  assert.deepEqual(await first(await firstApp(t, { name: "n", dependencies: { nuxt: "4" } }), { run }), { changed: false, said: [] }, "Nuxt");
  const bare = await firstApp(t, {});
  await rm(join(bare, "package.json"));
  assert.deepEqual(await first(bare, { run }), { changed: false, said: [] }, "no package.json");

  const dir = await firstApp(t, { name: "a", devDependencies: { vite: "8" } }, { "vite.config.ts": VITE, "index.html": "" });
  const before = await readFile(join(dir, "package.json"), "utf8");
  const failed = await first(dir, { run: async () => ({ code: 1, tail: "offline" }) });
  assert.equal(failed.changed, false);
  assert.match(failed.said.at(-1), /^Couldn't set Vibegarden up in this app: .*Changed nothing else\.\n\s*offline$/);
  assert.equal(await readFile(join(dir, "package.json"), "utf8"), before);
  assert.equal(await readFile(join(dir, "vite.config.ts"), "utf8"), VITE);
  assert.equal((await first(dir)).changed, true, "the next run tries again");
});

test("a Next.js app with Cache Components has its route without the line its build stops at: one written before is mended, and a new one says so", async (t) => {
  const { cachesComponents } = await import("../src/init.mjs");
  for (const text of ["export default { cacheComponents: true };", 'module.exports = { "cacheComponents": true };', "export default { cacheComponents: process.env.CC === '1' };"]) assert.equal(cachesComponents(text), true, text);
  for (const text of [null, "export default {};", "export default { cacheComponents: false };", "// cacheComponents: true\nexport default {};", "/* cacheComponents: true */ export default {};"]) assert.equal(cachesComponents(text), false, String(text));
  const route = (dir) => readFile(join(dir, "app", "vibegarden", "[[...path]]", "route.ts"), "utf8");
  const off = 'const nextConfig = {\n  reactStrictMode: true,\n};\n\nexport default nextConfig;\n';
  const plain = await nextApp(t, off, { [ROUTE_AT]: ROUTE });
  await initIn(plain);
  assert.match(await route(plain), /force-dynamic/);
  const config = join(plain, "next.config.ts");
  await writeFile(config, (await readFile(config, "utf8")).replace("reactStrictMode", "cacheComponents"));
  await initIn(plain);
  assert.doesNotMatch(await route(plain), /force-dynamic/, "mended once the app turns it on");
  // A route is written where the config can't be put through the garden's own
  const cached = await nextApp(t, `export default async function config() {\n  return { cacheComponents: true };\n}\n`);
  await initIn(cached);
  assert.match(await route(cached), /^export async function GET/);
  assert.deepEqual((await initIn(cached)).changed, [], "a second run changes nothing");
});
