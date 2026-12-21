// The corpus's own checks (npm run corpus, test/corpus/): its list's format,
// the report's sums, and the outcome of a run that didn't install. The
// corpus itself is in no suite.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { installApp, installCommands, installEnv, lockOf, managerCommand, namedManager, nativeMissing, prismaGenerate, prismaSchemas, relaxEngine } from "./corpus/fetch.mjs";
import { STARTS_DATABASE, withoutDatabase } from "./corpus/database.mjs";
import { listPath, listProblems, pick } from "./corpus/list.mjs";
import { announced, devCommand, fromOf, runsTs, startLine } from "./corpus/open.mjs";
import { libraryOf, rowOf } from "./corpus/read.mjs";
import { normal, readRecording, strippedRecording } from "./corpus/recording.mjs";
import { STOPPED_REASON, appOutcome, runFailures, userOutcome, userReason } from "./corpus/record.mjs";
import { isReason, reasonFor } from "../src/signin-reasons.mjs";
import { compare, reasonKind, reportText, summarise } from "./corpus/report.mjs";
import { aimOf, cellArg, checkScore, readScore, scoreOf, scoreRows, writeScore } from "./corpus/score.mjs";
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
  assert.equal(userOutcome({ got: "in", opened: 0, of: 9 }), "none", "got in, and opened none of its pages: none");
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
  // Each write by method and path, and who sent it
  assert.deepEqual(runFailures({ sent: { writes: 2, written: [{ method: "POST", path: "/rest/v1/notes", from: "browser" }, { method: "PATCH", path: "/rest/v1/profiles", from: "server" }] } }), ["the backend heard 2 writes: POST /rest/v1/notes from a browser, PATCH /rest/v1/profiles from the app's server"]);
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
  assert.equal(s.reasons[0].reason, "no-install");
  assert.equal(s.reasons[0].words.length, 1, "its words kept beside it");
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
  assert.equal(s.reasons[0].reason, "sign-in-page");
  assert.deepEqual(s.reasons[0].words, ["opened none of N pages: <page>: asks to sign in"]);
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

// E1: every outcome has a reason on the list, a failed try its words
test("the record: a reason on the list for each user and each app that stopped, other kept apart and first", () => {
  assert.equal(STOPPED_REASON["didn't start"], "no-start");
  assert.ok(Object.values(STOPPED_REASON).every(isReason));
  const tried = (outcome, why, way = "browser") => ({ way, outcome, why, reason: reasonFor({ state: "no", outcome, why }) });
  // Got in by this browser's sign-in, and opened none of its pages
  const admin = { who: "admin", got: "in", way: "browser", opened: 0, of: 9, outcome: userOutcome({ got: "in", opened: 0, of: 9 }), tried: [], missed: [{ path: "/admin", why: "sent to /login" }] };
  assert.equal(admin.outcome, "none");
  assert.deepEqual(userReason(admin), { reason: "sign-in-page", why: "got in, and opened none of its 9 pages; /admin: sent to /login" });
  const some = { who: "member", got: "demo", way: "answers", opened: 2, of: 5, outcome: "some", tried: [], missed: [{ path: "/notes", why: "Showed a blank page" }] };
  assert.equal(userReason(some).reason, "blank");
  const none = { who: "member", got: null, opened: 0, of: 3, outcome: "none", tried: [tried("none here", "this browser keeps nothing for the app"), tried("didn't get in", "/x: something new")], missed: [] };
  assert.deepEqual(userReason(none), { reason: "other", why: "didn't get in: /x: something new" });
  assert.deepEqual(userReason({ outcome: "in" }), { reason: "in", why: null });
  const s = summarise([
    { id: "a01", tier: 1, ms: 1, outcome: "none", cell: { row: "vite", library: "supabase" }, users: [none, admin] },
    { id: "a02", tier: 1, ms: 1, outcome: "didn't start", why: "Error: x", cell: { row: "next", library: "clerk" } },
    { id: "a03", tier: 1, ms: 1, outcome: "some", cell: { row: "vite", library: "supabase" }, users: [some, { ...admin, reason: "sign-in-page", why: "kept" }] },
  ]);
  assert.deepEqual(s.reasons.map((r) => [r.reason, r.n, r.ids.join(" ")]), [["other", 1, "a01"], ["sign-in-page", 2, "a01 a03"], ["blank", 1, "a03"], ["no-start", 1, "a02"]]);
  assert.ok(s.reasons.every((r) => isReason(r.reason)));
  const text = reportText(s, { run: "now" });
  assert.match(text, /\| 1 \| other \| none of these: its own words are kept \| didn't get in: <page>: something new \| a01 \|/);
  assert.match(text, /\| 1 \| no-start \| the app's dev server didn't start \| Error: x \| a02 \|/);
});

test("a backend says whether a browser or the app's server sent what it heard", () => {
  assert.equal(fromOf({ "user-agent": "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/140.0 Safari/537.36" }), "browser");
  assert.equal(fromOf({ "user-agent": "node", "sec-fetch-mode": "cors", origin: "http://localhost:5173" }), "server", "Node's fetch sends sec-fetch-mode too");
  assert.equal(fromOf({}), "server");
});

// E2: the score, kept from run to run, counts only
test("the score: counts by cell and reason with no app named, checked and accepted", async (t) => {
  const user = (outcome, way = "browser") => ({ who: "member", outcome, got: outcome === "in" ? "in" : null, way, opened: outcome === "in" ? 2 : 0, of: 2, reason: outcome === "in" ? "in" : "sign-in-page", why: "sent to /login", tried: [] });
  const run = (users, more = {}) => [
    { id: "a01", tier: 2, ms: 1, outcome: "in", cell: { row: "vite", library: "supabase" }, users, controls: { emptyState: "refused", visitorState: "refused" } },
    { id: "a02", tier: 1, ms: 1, outcome: "didn't start", why: "Error: x", cell: { row: "next", library: "clerk" } },
    ...(more.extra ?? []),
  ];
  const s = summarise(run([user("in"), user("in"), user("none")]));
  const score = scoreOf(s);
  assert.deepEqual(score, { version: 1, apps: 2, stopped: 1, controlsFailed: 0, cells: { "next × clerk": { apps: 1, users: 0, got: 0, ways: {} }, "vite × supabase": { apps: 1, users: 3, got: 2, ways: { browser: 2 } } }, reasons: { "no-start": 1, "sign-in-page": 1 } });
  assert.doesNotMatch(JSON.stringify(score), /a0\d|login|Error/, "no id, page or words");
  assert.deepEqual(checkScore(s, score), []);
  const fewer = summarise(run([user("in"), user("none"), user("none")]));
  assert.deepEqual(checkScore(fewer, score), ["vite × supabase: 1 user got in, fewer than the score's 2"]);
  const control = summarise([{ ...run([user("in"), user("in")])[0], controls: { emptyState: "kept", visitorState: "refused" } }]);
  assert.deepEqual(checkScore(control, score), ["a control got in on one app", "next × clerk: missing from this run (the score has 1 app)"]);
  assert.deepEqual(checkScore(control, score, { only: ["vite × supabase"] }), ["a control got in on one app"], "a run of some cells alone isn't missing the rest");
  assert.equal(cellArg("next:authjs"), "next × authjs");
  assert.equal(cellArg("next authjs"), null);
  assert.equal(aimOf("vite × supabase").share, 0.9);
  assert.equal(aimOf("framework × own-token").share, 1 / 3);
  assert.equal(aimOf("vite × firebase"), null);
  const rows = scoreRows(fewer, score);
  assert.deepEqual(rows.find((r) => r.cell === "vite × supabase"), { cell: "vite × supabase", users: 3, got: 1, ways: { browser: 1 }, score: 2, aim: "9 in 10 (3)", met: false });
  const text = reportText(fewer, { run: "now", score, check: checkScore(fewer, score) });
  for (const said of ["## The score, by cell", "| vite × supabase | 3 | 1 | browser 1 | 2 | 9 in 10 (3) | no |", "didn't start, install or finish: 1 (score 1); aim 2 at most", "**Check failed:** vite × supabase: 1 user got in"]) assert.ok(text.includes(said), `has ${said}`);
  const dir = await tempFolder(t, "corpus-score", {});
  const file = join(dir, "score.json");
  await writeScore(s, file);
  assert.deepEqual(await readScore(file), score);
  assert.equal(await readScore(join(dir, "none.json")), null);
});

test("the tracked score holds counts only", async () => {
  const score = await readScore();
  assert.ok(score, "test/corpus/score.json is there");
  assert.equal(score.version, 1);
  const text = JSON.stringify(score);
  assert.doesNotMatch(text, /"a\d\d"|https?:|\/[a-z]/i, "no app id, address or page");
  for (const cell of Object.values(score.cells)) for (const n of [cell.apps, cell.users, cell.got, ...Object.values(cell.ways)]) assert.ok(Number.isInteger(n) && n >= 0);
  for (const [reason, n] of Object.entries(score.reasons)) { assert.ok(isReason(reason), reason); assert.ok(Number.isInteger(n)); }
});

test("every corpus garden starts with no memory of last time's way", async () => {
  // E7 keeps the way that last got each user in (<out>/signin/ways.json)
  // and tries it first: a corpus run is found as a first run is
  const { NO_LAST_WAYS } = await import("../src/signin-ways.mjs");
  assert.equal(await NO_LAST_WAYS.first("member"), null);
  for (const file of ["open.mjs", "signin.mjs"]) {
    const text = await readFile(new URL(`./corpus/${file}`, import.meta.url), "utf8");
    const calls = text.match(/createGarden\(\{[^\n]*\}\)/g) ?? [];
    assert.ok(calls.length, `${file} makes a garden`);
    for (const call of calls) assert.match(call, /lastWays: NO_LAST_WAYS \}\)$/, `${file}: ${call}`);
  }
});

test("the garden inside a dev server pictures as many pages as the corpus's own", async () => {
  const { insideEnv, PICTURE_LIMIT } = await import("./corpus/inside.mjs");
  const { pictureLimitOf } = await import("../src/garden.mjs");
  assert.equal(pictureLimitOf(insideEnv({}).VIBEGARDEN_PICTURE_LIMIT), PICTURE_LIMIT);
  for (const unset of [undefined, "", "0", "-3", "2.5", "all", "99999"]) assert.equal(pictureLimitOf(unset), null, String(unset));
});

test("an install with no scripts: this machine's native packages a lockfile left out, and Prisma's client", async (t) => {
  const dir = await tempFolder(t, "corpus-native", {
    // A bundler that names a native package for each machine, and has none of them
    "node_modules/rolldown/package.json": { name: "rolldown", version: "1.0.0", optionalDependencies: { "@rolldown/binding-darwin-arm64": "1.0.0", "@rolldown/binding-linux-x64-gnu": "1.0.0", "@rolldown/binding-linux-x64-musl": "1.0.0", "@rolldown/binding-wasm32-wasi": "1.0.0" } },
    // One whose own is there, beside it or inside it
    "node_modules/lightningcss/package.json": { name: "lightningcss", version: "1.30.0", optionalDependencies: { "lightningcss-darwin-arm64": "1.30.0" } },
    "node_modules/lightningcss-darwin-arm64/package.json": { name: "lightningcss-darwin-arm64", version: "1.30.0" },
    "node_modules/@tailwindcss/oxide/package.json": { name: "@tailwindcss/oxide", version: "4.0.0", optionalDependencies: { "@tailwindcss/oxide-darwin-arm64": "4.0.0" } },
    "node_modules/@tailwindcss/oxide/node_modules/@tailwindcss/oxide-darwin-arm64/package.json": { name: "@tailwindcss/oxide-darwin-arm64", version: "4.0.0" },
  });
  assert.deepEqual(await nativeMissing(dir, { platform: "darwin", arch: "arm64" }), [{ name: "@rolldown/binding-darwin-arm64", version: "1.0.0" }]);
  assert.deepEqual(await nativeMissing(dir, { platform: "linux", arch: "x64" }), [{ name: "@rolldown/binding-linux-x64-gnu", version: "1.0.0" }], "glibc's alone on Linux");
  assert.deepEqual(await nativeMissing(dir, { platform: "win32", arch: "x64" }), []);

  // Prisma's schema in the app and in a package of its workspace; none in its packages
  const repo = await tempFolder(t, "corpus-prisma", {
    "package.json": { name: "app" }, "prisma/schema.prisma": 'datasource db {\n  provider = "sqlite"\n  url = env("DB_FILE")\n}\n',
    "packages/db/package.json": { name: "db" }, "packages/db/prisma/schema/user.prisma": "model User { id Int @id }\n", "packages/db/prisma/schema/schema.prisma": 'datasource db {\n  provider = "postgresql"\n}\n',
    "node_modules/x/schema.prisma": "",
  });
  assert.deepEqual((await prismaSchemas(repo)).map((s) => [s.dir.slice(repo.length), s.schema.slice(repo.length)]).sort(), [["", "/prisma/schema.prisma"], ["/packages/db", "/packages/db/prisma/schema/schema.prisma"]]);
  const got = await prismaGenerate(repo);
  assert.equal(got.ok, false);
  assert.deepEqual(got.generated, []);
  assert.match(got.why, /no prisma in its packages/);
  assert.equal(await prismaGenerate(dir), null, "no schema, nothing run");
});

test("a dev script that starts its own database: the rest of it, without that part", () => {
  for (const line of ["docker compose up -d", "docker-compose up", "docker compose -f dev.yml up --wait", "supabase start", "pglite-server --db=local.db", "pg_ctl -D data start", "prisma dev"]) assert.ok(STARTS_DATABASE.test(line), line);
  for (const line of ["next dev", "docker compose down", "supabase functions serve", "node server.js"]) assert.ok(!STARTS_DATABASE.test(line), line);
  // Side by side, a glob taking in the database's script
  assert.deepEqual(withoutDatabase({ scripts: { dev: "run-p db-server:file dev:*", "db-server:file": "pglite-server -m 100 --db=local.db --run 'npm run db:migrate'", "dev:next": "next dev", "dev:spotlight": "npx spotlight" } }), { script: "run-p dev:*", dropped: ["db-server:file"] });
  assert.deepEqual(withoutDatabase({ scripts: { dev: "npm-run-all --parallel dev:*", "dev:db": "docker compose up", "dev:web": "next dev" } }), { script: "npm run dev:web", dropped: ["dev:db"] });
  assert.deepEqual(withoutDatabase({ scripts: { dev: 'concurrently -n db,web "supabase start" "vite"' } }), { script: "concurrently -n db,web vite", dropped: ["supabase start"] });
  assert.deepEqual(withoutDatabase({ scripts: { dev: 'concurrently "npm run db" "npm run web"', db: "docker compose up", web: "next dev --turbopack" } }), { script: "npm run web", dropped: ["npm run db"] });
  // One after another
  assert.deepEqual(withoutDatabase({ scripts: { dev: "docker compose up -d && next dev" } }), { script: "next dev", dropped: ["docker compose up -d"] });
  assert.deepEqual(withoutDatabase({ scripts: { dev: "npm run db:up && npm run migrate && next dev", "db:up": "supabase start" } }), { script: "npm run migrate && next dev", dropped: ["npm run db:up"] });
  // None started, or nothing left
  assert.equal(withoutDatabase({ scripts: { dev: "next dev" } }), null);
  assert.equal(withoutDatabase({ scripts: { dev: "docker compose up" } }), null);
  assert.equal(withoutDatabase({}), null);
});

test("the garden beside the app where the one inside didn't answer: said in the report", () => {
  const s = summarise([
    { id: "a01", tier: 1, ms: 1, outcome: "none", inside: true, cell: { row: "next", library: "clerk" }, users: [] },
    { id: "a02", tier: 1, ms: 1, outcome: "none", init: { changed: ["next.config.ts"], fallback: { why: "the garden inside the dev server didn't answer (HTTP 404)" } }, cell: { row: "next", library: "clerk" }, users: [] },
  ]);
  assert.deepEqual(s.inside, { apps: 1, beside: ["a02"] });
  assert.ok(reportText(s, { run: "now" }).includes("The garden inside the app's dev server: 1 apps. Beside it, where the one inside didn't answer: 1 (a02)."));
});

// F2: tier 2's long hold, and a stand-in that renews as Supabase does
test("the hold: its duration, its plan, what each check expects and the summary", async () => {
  const { holdPlan, holdSummary, judgeCheck, parseDuration } = await import("./corpus/hold.mjs");
  assert.deepEqual(["3h", "10m", "1h30m", "90s"].map(parseDuration), [10_800_000, 600_000, 5_400_000, 90_000]);
  for (const bad of ["", "3", "h", "3d", "-1h"]) assert.equal(parseDuration(bad), null, bad);
  const short = holdPlan(600_000), long = holdPlan(10_800_000);
  assert.equal(short.ttl, 150, "never under Supabase's 90 s margin and a minute");
  assert.equal(long.ttl, 300, "a few minutes at most");
  for (const plan of [short, long]) {
    const at = Object.fromEntries(plan.events.map((e) => [e.do, e.at]));
    assert.deepEqual(plan.events.map((e) => e.do), ["close", "restart", "open", "sign-out", "sign-in"]);
    assert.ok(at.open - at.close >= plan.ttl * 1000 + 60_000, "closed long enough for the copy to run out");
    assert.ok(at.close < at.restart && at.restart < at.open, "started again while the page is closed");
    assert.ok(plan.end >= at["sign-in"] + 2 * plan.every, "checks after signing in again");
  }
  assert.ok(long.end === 10_800_000 && long.every <= 120_000, "about a hundred checks over three hours");
  // What a check expects
  assert.deepEqual(judgeCheck({ pageOpen: true, signin: "ok", observed: 3, copy: "live" }), { expect: "in", ok: true });
  assert.deepEqual(judgeCheck({ pageOpen: true, signin: "out", copy: "due", said: "ran-out" }), { expect: "in", ok: false }, "with the page open it should have been renewed");
  assert.deepEqual(judgeCheck({ signin: "out", copy: "due", said: "ran-out" }), { expect: "ran-out", ok: true });
  assert.deepEqual(judgeCheck({ signin: "out", copy: "due", said: "sign-in-page" }), { expect: "ran-out", ok: false }, "out, but not said to have run out");
  assert.deepEqual(judgeCheck({ signin: "ok", observed: 2, copy: "due", said: null }), { expect: "ran-out", ok: false }, "in on a copy that ran out is no truth");
  assert.deepEqual(judgeCheck({ signedOut: true, signin: "demo", copy: "none" }), { expect: "let-go", ok: true });
  assert.deepEqual(judgeCheck({ signedOut: true, signin: "ok", copy: "live" }), { expect: "let-go", ok: false });
  // Seconds after signing in, the page opening or the garden starting again:
  // nothing can have been handed over yet, so nothing is counted (F7)
  assert.deepEqual(judgeCheck({ pageOpen: true, signin: "demo", copy: "none", since: 6_000 }), { expect: "settling", ok: null });
  assert.deepEqual(judgeCheck({ pageOpen: true, signin: "demo", copy: "none", since: 31_000 }), { expect: "in", ok: false });
  assert.deepEqual(judgeCheck({ signedOut: true, signin: "ok", copy: "live", since: 1_000 }), { expect: "let-go", ok: false }, "a sign-out is let go at once");
  // The summary
  const checks = [...Array(19).fill({ expect: "in", ok: true }), { expect: "in", ok: false }, { expect: "ran-out", ok: true }, { expect: "let-go", ok: true }, { expect: "settling", ok: null }];
  const good = holdSummary(checks, { restarted: 1, signedOutIn: 1 });
  assert.deepEqual([good.stayedIn, good.ok], [{ n: 19, of: 20 }, true]);
  assert.match(good.words, /^users stayed in 19 of 20 checks; said it ran out 1 of 1; let go once signed out 1 of 1; the person's sign-in refused 0 times/);
  assert.equal(holdSummary(checks, { restarted: 1, signedOutIn: 1, refused: 1 }).ok, false, "the person's own refused");
  assert.equal(holdSummary(checks, { restarted: 1, signedOutIn: 1, gardenRenewed: 1 }).ok, false);
  assert.equal(holdSummary(checks, { restarted: 0, signedOutIn: 1 }).ok, false, "never started again");
  assert.equal(holdSummary([...checks, { expect: "in", ok: false }], { restarted: 1, signedOutIn: 1 }).ok, false, "19 of 21 is under 95 in 100");
});

test("the Supabase stand-in renews as Supabase does: in the same session, each refresh token once, a reuse after its interval ending the session", async (t) => {
  const { supabaseStandIn } = await import("./corpus/backends/supabase.mjs");
  let clock = Date.UTC(2026, 0, 1);
  const sb = await supabaseStandIn({ people: [{ email: "m@corpus.test", password: "pw" }], ttl: 300, now: () => clock });
  t.after(() => sb.close());
  const post = (path, body) => fetch(sb.url + path, { method: "POST", headers: { "content-type": "application/json", apikey: sb.anonKey }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
  const user = (token) => fetch(`${sb.url}/auth/v1/user`, { headers: { authorization: `Bearer ${token}` } }).then((r) => r.status);
  const first = (await post("/auth/v1/token?grant_type=password", { email: "m@corpus.test", password: "pw" })).body;
  const second = (await post("/auth/v1/token?grant_type=refresh_token", { refresh_token: first.refresh_token })).body;
  assert.ok(second.access_token && second.refresh_token !== first.refresh_token);
  assert.equal(await user(first.access_token), 200, "a token given before a refresh still reads until it runs out");
  clock += 5000;
  assert.equal((await post("/auth/v1/token?grant_type=refresh_token", { refresh_token: first.refresh_token })).status, 200, "used again within the reuse interval");
  clock += 20_000;
  const reused = await post("/auth/v1/token?grant_type=refresh_token", { refresh_token: first.refresh_token });
  assert.equal(reused.status, 400, "used again later: refused");
  assert.equal(reused.body.error_code, "refresh_token_already_used");
  assert.equal((await post("/auth/v1/token?grant_type=refresh_token", { refresh_token: second.refresh_token })).status, 400, "and the whole session ended with it");
  assert.equal(await user(second.access_token), 403);
});

// The recording measurement (test/corpus/recording.mjs): what a recording
// carries, what it repeats, and the recording with no refresh token
const entryOf = (method, url, { headers = [], body = "", reply = "{}", status = 200, setCookie = null } = {}) => ({ request: { method, url, headers, cookies: [], postData: body ? { text: body } : undefined }, response: { status, headers: setCookie ? [{ name: "Set-Cookie", value: setCookie }] : [], cookies: [], content: { text: reply } } });
const recording = (...entries) => ({ log: { version: "1.2", entries } });
test("a recording's addresses put what changes as a word, and its token fields are named, never held", () => {
  assert.equal(normal("/rest/v1/orders/123/items/0f8fad5b-d9cb-469f-a165-8dd3c1d3a1b7"), "/rest/v1/orders/{id}/items/{id}");
  assert.equal(normal("/auth/v1/user"), "/auth/v1/user");
  const read = readRecording(recording(
    entryOf("POST", "https://x.supabase.co/auth/v1/token?grant_type=password", { reply: JSON.stringify({ access_token: "a", refresh_token: "r", user: { id: "u" } }) }),
    entryOf("GET", "https://x.supabase.co/rest/v1/items?select=*", { headers: [{ name: "Authorization", value: "Bearer secret" }], reply: "[1]" }),
    entryOf("GET", "https://x.supabase.co/rest/v1/items?select=id", { headers: [{ name: "Authorization", value: "Bearer secret" }], reply: "[2]" }),
  ));
  assert.deepEqual(read.carry.find((c) => c.method === "POST").where, ["response body access_token", "response body refresh_token"]);
  assert.deepEqual(read.carry.find((c) => c.method === "GET").where, ["request header authorization"]);
  assert.equal(JSON.stringify(read).includes("secret"), false, "no value is kept");
  assert.deepEqual(read.repeatsDiffering.map((r) => r.key), ["GET x.supabase.co/rest/v1/items"], "the same address asked twice with different answers");
  assert.deepEqual(read.queryVariants.map((q) => [q.key, q.queries]), [["GET x.supabase.co/rest/v1/items", 2]]);
});
test("the recording with no refresh token drops renewals, blanks refresh fields, and takes the access token off requests", () => {
  const { har, done } = strippedRecording(recording(
    entryOf("POST", "https://x.supabase.co/auth/v1/token?grant_type=refresh_token", { body: '{"refresh_token":"r"}' }),
    entryOf("POST", "https://x.supabase.co/auth/v1/token?grant_type=password", { reply: JSON.stringify({ access_token: "a", refresh_token: "r" }), setCookie: "sb-x-auth-token=abc; Path=/" }),
    entryOf("GET", "https://x.supabase.co/rest/v1/items", { headers: [{ name: "Authorization", value: "Bearer secret" }, { name: "Accept", value: "*/*" }] }),
  ));
  assert.deepEqual(done, { renewals: 1, fields: 1, cookies: 1, headers: 1 });
  assert.equal(har.log.entries.length, 2);
  assert.deepEqual(JSON.parse(har.log.entries[0].response.content.text), { access_token: "a", refresh_token: "" });
  assert.deepEqual(har.log.entries[0].response.headers, []);
  assert.deepEqual(har.log.entries[1].request.headers.map((h) => h.name), ["Accept"]);
});
