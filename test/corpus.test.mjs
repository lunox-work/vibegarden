// The corpus's own checks (npm run corpus, test/corpus/): its list's format,
// the report's sums, and the outcome of a run that didn't install. The
// corpus itself is in no suite.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { installApp, installCommands, installEnv, lockOf, managerCommand, namedManager, relaxEngine } from "./corpus/fetch.mjs";
import { listPath, listProblems, pick } from "./corpus/list.mjs";
import { announced, devCommand, runsTs, startLine } from "./corpus/open.mjs";
import { libraryOf, rowOf } from "./corpus/read.mjs";
import { appOutcome, runFailures, userOutcome } from "./corpus/record.mjs";
import { compare, reasonKind, reportText, summarise } from "./corpus/report.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const PIN = "0123456789abcdef0123456789abcdef01234567";
const entry = (more = {}) => ({ id: "a01", repo: "https://github.com/example/app.git", pin: PIN, license: "MIT", tiers: [0, 1], ...more });

test("the list: the example is a good one, and each thing wrong with one is said", async () => {
  const example = JSON.parse(await readFile(new URL("./corpus/repos.example.json", import.meta.url), "utf8"));
  assert.deepEqual(listProblems(example), []);
  assert.ok(example.apps.every((a) => /example|\.test\//.test(a.repo)), "made-up addresses only");
  assert.deepEqual(listProblems({ version: 1, apps: [entry(), entry({ id: "a02", app: "apps/web", expect: { member: "demo" }, note: "anything" })] }), []);
  const wrong = listProblems({ version: 2, apps: [entry({ pin: "abc" }), entry({ repo: "git@github.com:x/y.git", tiers: [3] }), entry({ id: "A 1", app: "../up", license: "" }), entry({ expect: { member: 1 } })] });
  for (const said of ["version must be 1", "pin must be a full commit hash", "repo must be an https address", "tiers must list", "id must be short", "app must be a folder inside", "license is missing", "id is used twice", "expect maps"]) assert.ok(wrong.some((w) => w.includes(said)), `says ${said}: ${wrong.join(" | ")}`);
  assert.deepEqual(listProblems([]), ["the list isn't an object"]);
});

test("the list: where it is, and which apps a tier runs", () => {
  assert.equal(listPath({ VIBEGARDEN_CORPUS: "/x/list.json" }), "/x/list.json");
  assert.match(listPath({}), /\.vibegarden-corpus\/repos\.json$/);
  const list = { version: 1, apps: [entry(), entry({ id: "a02", tiers: [0] }), entry({ id: "a03", tiers: [0, 1, 2] })] };
  assert.deepEqual(pick(list, [], 0).map((a) => a.id), ["a01", "a02", "a03"]);
  assert.deepEqual(pick(list, [], 1).map((a) => a.id), ["a01", "a03"]);
  assert.deepEqual(pick(list, [], 2).map((a) => a.id), ["a03"]);
  assert.deepEqual(pick(list, ["a02"], 2).map((a) => a.id), ["a02"], "named, whatever its tiers");
  assert.throws(() => pick(list, ["zz"]), /Not in the list: zz/);
});

test("outcomes: a user's and an app's", () => {
  assert.equal(userOutcome({ got: "in", opened: 1, of: 9 }), "in");
  assert.equal(userOutcome({ got: "demo", opened: 9, of: 9 }), "demo");
  assert.equal(userOutcome({ got: "demo", opened: 3, of: 9 }), "some");
  assert.equal(userOutcome({ got: "demo", opened: 0, of: 9 }), "none");
  assert.equal(userOutcome({ got: null, opened: 0, of: 9 }), "none");
  const users = [{ outcome: "none" }, { outcome: "some" }];
  assert.equal(appOutcome({ visitor: { stopped: 3 }, users }), "some", "the best of its users'");
  assert.equal(appOutcome({ visitor: { stopped: 0 }, users: [{ outcome: "none" }] }), "nothing behind a check");
  assert.equal(appOutcome({ late: true, visitor: { stopped: 2 }, users: [{ outcome: "none" }] }), "ran out of time");
  assert.equal(appOutcome({ late: true, visitor: { stopped: 2 }, users: [{ outcome: "demo" }] }), "demo", "what got in before the deadline counts");
  assert.equal(appOutcome({ stopped: "didn't install", users }), "didn't install");
});

test("a run fails on a control that wasn't refused, a write or the demo token, whatever else happened", () => {
  assert.deepEqual(runFailures({ controls: { emptyState: "refused", visitorState: "refused" }, sent: { writes: 0, demoToken: 0 } }), []);
  assert.deepEqual(runFailures({ controls: { emptyState: "refused", visitorState: "kept" }, sent: { writes: 2, demoToken: 1 } }), ["control visitorState: kept", "the backend heard 2 writes", "the backend heard the demo token 1 time"]);
});

test("a run that didn't install is an outcome with its reason, never a crash", async (t) => {
  const dir = await tempFolder(t, "corpus-app", { "package.json": "{ not json", "package-lock.json": "{}" });
  assert.equal(lockOf(dir).manager, "npm");
  const got = await installApp(dir, null, join(dir, "..", "corpus-root"));
  assert.equal(got.ok, false);
  assert.ok(got.why, "says why");
  assert.equal(appOutcome({ stopped: got.ok ? null : "didn't install" }), "didn't install");
  const s = summarise([{ id: "a01", tier: 1, ms: 1000, outcome: "didn't install", why: got.why, cell: { row: "vite", library: "supabase" } }]);
  assert.equal(s.outcomes["didn't install"], 1);
  assert.match(s.reasons[0].reason, /^didn't install/);
  assert.deepEqual(s.reasons[0].ids, ["a01"]);
});

test("starting more apps: the manager the app names, through corepack; pnpm's engine check passed over and said; tsx for a .ts file; the address a script says", async (t) => {
  const dir = await tempFolder(t, "corpus-named", { "package.json": JSON.stringify({ packageManager: "pnpm@10.34.10+sha512.abc", scripts: { dev: "run-p env dev:*", "dev:app": "node --watch server.ts", "build": "node build.ts" } }), "web/package.json": "{}" });
  assert.deepEqual(namedManager(dir), { name: "pnpm", version: "10.34.10" });
  assert.deepEqual(namedManager(dir, "web"), { name: "pnpm", version: "10.34.10" }, "a workspace's own field");
  assert.deepEqual(managerCommand("pnpm", namedManager(dir)), ["corepack", ["pnpm@10.34.10"]]);
  assert.deepEqual(managerCommand("npm", namedManager(dir)), ["npm", []], "only the manager it names");
  const [first] = installCommands("pnpm", "/c", namedManager(dir));
  assert.equal(first[0], "corepack");
  assert.deepEqual(first[1].slice(0, 3), ["pnpm@10.34.10", "install", "--frozen-lockfile"]);
  assert.ok(first[1].includes("--ignore-scripts"));
  assert.deepEqual(installEnv("pnpm", "/c"), { env: { npm_config_engine_strict: "false" }, passed: ["engine-strict=false"] });
  assert.ok(first[1].includes("--config.engine-strict=false"), "on the command too: a workspace's own setting wins over the environment's");
  assert.deepEqual(installEnv("npm", "/c").passed, []);
  assert.deepEqual(installCommands("yarn", "/c", { name: "yarn", version: "4.5.0" }), [["corepack", ["yarn@4.5.0", "install", "--mode=skip-build"]]]);
  assert.equal(installEnv("yarn", "/c", { name: "yarn", version: "4.5.0" }).env.YARN_NODE_LINKER, "node-modules");
  assert.equal(runsTs(JSON.parse(await readFile(join(dir, "package.json"), "utf8"))), true);
  assert.equal(runsTs({ scripts: { dev: "cross-env NODE_ENV=development MOCKS=true node index.ts" } }), true);
  assert.equal(runsTs({ scripts: { dev: "node server.js", build: "node build.ts" } }), false, "a script dev doesn't run");
  assert.equal(runsTs({ scripts: { dev: "tsx watch server.ts" } }), false, "one that runs it with tsx already");
  // A workspace's own engineStrict, which every pnpm its scripts run reads: off for the run, then put back
  const yaml = "packages: []\nengineStrict: true\nsideEffectsCache: false\n";
  const ws = await tempFolder(t, "corpus-ws", { "pnpm-workspace.yaml": yaml });
  const relaxed = await relaxEngine(ws);
  assert.deepEqual(relaxed.passed, ["engineStrict: false in pnpm-workspace.yaml"]);
  assert.match(await readFile(join(ws, "pnpm-workspace.yaml"), "utf8"), /^engineStrict: false$/m);
  await relaxed.undo();
  assert.equal(await readFile(join(ws, "pnpm-workspace.yaml"), "utf8"), yaml);
  assert.deepEqual((await relaxEngine(dir)).passed, [], "nothing to relax");
  assert.deepEqual(announced("\x1b[32m  ➜  Local:\x1b[0m   http://localhost:5174/\n  Network: http://192.168.1.2:5174/\nready on http://127.0.0.1:3000"), ["http://localhost:5174", "http://127.0.0.1:3000"]);
  assert.deepEqual(announced("Preview at http://localhost:3030\n  ➜  Local:   http://localhost:3000/"), ["http://localhost:3000", "http://localhost:3030"], "a Local: line first, where a script starts more than one server");
  assert.deepEqual(announced("Preview at http://localhost:3030", { others: false }), [], "the others only once waited past");
});

test("the report: users that got in by cell and way, reasons most frequent first, controls, and what changed", () => {
  const user = (who, outcome, more = {}) => ({ who, outcome, got: outcome === "none" ? null : outcome === "in" ? "in" : "demo", way: outcome === "none" ? null : "answers", opened: 1, of: 2, tried: [{ way: "demo", outcome: "opened none of 2 pages", why: "/a: asks to sign in" }], ...more });
  const runs = [
    { id: "a01", tier: 1, ms: 2000, outcome: "demo", cell: { row: "vite", library: "supabase" }, users: [user("member", "demo"), user("admin", "none")], controls: { emptyState: "refused", visitorState: "refused" } },
    { id: "a02", tier: 1, ms: 4000, outcome: "none", cell: { row: "vite", library: "supabase" }, users: [user("member", "none", { tried: [{ way: "demo", outcome: "opened none of 3 pages", why: "/b: asks to sign in" }] })], controls: { emptyState: "refused", visitorState: "kept" }, failures: ["control visitorState: kept"] },
    { id: "a03", tier: 1, ms: 9000, outcome: "didn't start", why: "Error: Cannot find module", cell: { row: "next", library: "authjs" } },
    { id: "a04", tier: 0, ms: 10, outcome: "nothing behind a check", pass: false, why: "no sign-in library read", cell: { row: "other", library: "none" } },
  ];
  const s = summarise(runs);
  assert.equal(s.apps, 4);
  assert.deepEqual(s.cells["vite × supabase"], { apps: 2, users: 3, got: 1, ways: { answers: 1 }, outcomes: { demo: 1, none: 1 } });
  assert.deepEqual(s.cells["next × authjs"].outcomes, { "didn't start": 1 });
  assert.equal(s.reasons[0].n, 2, "the same reason on two pages counts twice");
  assert.equal(s.reasons[0].reason, "demo: opened none of N pages: <page>: asks to sign in");
  assert.deepEqual(s.reasons[0].ids, ["a01", "a02"]);
  assert.deepEqual(s.controlsFailed, [{ id: "a02", control: "visitorState", said: "kept" }]);
  assert.deepEqual(s.timings["1"], { apps: 3, median: 4000, max: 9000, total: 15000 });
  assert.equal(reasonKind("sent to /login after 3 s"), "sent to <page> after N s");
  const before = [{ ...runs[0], users: [user("member", "none"), user("admin", "demo")] }];
  const diff = compare(runs, before);
  assert.deepEqual(diff.gained.map((d) => d.key), ["a01 member"]);
  assert.deepEqual(diff.lost.map((d) => d.key), ["a01 admin"]);
  const text = reportText(s, { run: "now", against: "then", diff });
  for (const said of ["# Corpus run now", "| vite × supabase | 2 | 3 | 1 | answers 1 |", "| a02 | visitorState | kept |", "## Against then", "a01 admin: demo → none"]) assert.ok(text.includes(said), `has ${said}`);
});

test("the grid's cell and the command that serves an app, from what was read", () => {
  assert.equal(libraryOf("Supabase Auth"), "supabase");
  assert.equal(libraryOf("Auth.js"), "authjs");
  assert.equal(libraryOf("its own session, in a cookie (sid)"), "own-session");
  assert.equal(libraryOf("its own, a token it sends as Bearer"), "own-token");
  assert.equal(libraryOf(null), "none");
  assert.equal(rowOf("Vite 5, React", "in the browser (no SSR)"), "vite");
  assert.equal(rowOf("Next.js 15, App Router", "on the server (SSR)"), "next");
  assert.equal(rowOf("SvelteKit 2", "on the server (SSR)"), "framework");
  assert.deepEqual(devCommand({ scripts: { dev: "vite" } }, 4000).args, ["--host", "127.0.0.1", "--port", "4000", "--strictPort"]);
  assert.equal(devCommand({ scripts: { dev: "vite --port 3000" } }, 1).bin, "vite");
  assert.equal(devCommand({ scripts: { dev: "next dev --turbopack" }, dependencies: { next: "15" } }, 1).bin, "next");
  assert.deepEqual(devCommand({ scripts: { dev: "concurrently \"vite\" \"node server\"" } }, 9).args, [], "PORT alone for a script that runs something else");
  assert.equal(devCommand({ scripts: {} }, 1), null);
  assert.equal(startLine("\x1b[31mready\x1b[0m\nError: Cannot find module 'x'\n    at foo"), "Error: Cannot find module 'x'");
  assert.equal(startLine("[TypeScript] Found 0 errors. Watching for file changes.\nError: Invalid Options:\n- Unknown options: x"), "Error: Invalid Options:");
});
