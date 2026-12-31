// One version of an app started from its own worktree (src/change-copy.mjs):
// when its dev server counts as started, what is kept of it for the next try,
// and what is said of one that can't run; and warm copies, switched from
// version to version. Its "next" and "vite" are small servers: no
// dependency is installed
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, mkdir, readFile, readdir, writeFile, symlink } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { whyNot } from "../src/change-capture.mjs";
import { NEVER_BUILT, NEVER_STARTED, NOT_WARM, NO_APP_FOLDER, NO_FILES, NO_VERSIONS, STOPPED, buildAhead, comparisonVersions, copyDatabases, createWarmCopies, firstError, ownAddress, withChangeCopy } from "../src/change-copy.mjs";
import { NO_DEV, OTHER_PACKAGES } from "../src/change-fit.mjs";
import { putFiles, tempFolder } from "./fixtures/folder.mjs";

// A dev server that builds on its first request, as Next does: it listens
// after LISTEN_MS, answers after BUILD_MS, and builds at once where its cache
// was kept. Each answer says how many requests came before it and what the
// first one asked for
const NEXT = `#!/usr/bin/env node
const { createServer } = require("node:http"), { existsSync, mkdirSync, writeFileSync } = require("node:fs");
const port = Number(process.argv[process.argv.indexOf("--port") + 1]), kept = existsSync(".next/cache/built");
let asked = 0, first = null;
setTimeout(() => createServer((req, res) => {
  const before = asked++;
  first ??= req.url;
  setTimeout(() => {
    mkdirSync(".next/cache", { recursive: true });
    mkdirSync(".next/dev/cache", { recursive: true });
    writeFileSync(".next/cache/built", "1");
    writeFileSync(".next/dev/cache/built", "1");
    res.writeHead(200, { "content-type": "text/plain" });
    res.end((kept ? "kept" : "new") + " " + before + " " + first);
  }, kept ? 0 : Number(process.env.BUILD_MS || 0));
}).listen(port, "127.0.0.1"), Number(process.env.LISTEN_MS || 0));
`;
const FAILS = `#!/usr/bin/env node
console.log("  ready in a moment");
console.error("\\x1b[31m ⨯ Error: Cannot find module 'left-pad' in " + process.cwd() + "/app/page.js\\x1b[0m");
process.exit(1);
`;

async function app(t, bin = NEXT, pkg = { scripts: { dev: "next dev" } }) {
  const repo = await tempFolder(t, "copy", { "package.json": pkg, ".gitignore": "node_modules\n.next\n", "page.txt": "one", "node_modules/.bin/next": bin, "node_modules/.bin/vite": bin });
  for (const name of ["next", "vite"]) await chmod(join(repo, "node_modules/.bin", name), 0o755);
  const git = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
  git("init", "-q"); git("add", "."); git("commit", "-qm", "One");
  const out = await tempFolder(t, "copy-out", {});
  const start = (more = {}, run = async (url) => (await fetch(url)).text()) => withChangeCopy({ repo, out, version: { rev: git("rev-parse", "HEAD") }, signal: new AbortController().signal, lane: "a", ...more }, run);
  return { repo, out, start, git };
}
const withEnv = async (env, work) => {
  const before = Object.fromEntries(Object.keys(env).map((name) => [name, process.env[name]]));
  Object.assign(process.env, env);
  try { return await work(); } finally { for (const [name, value] of Object.entries(before)) if (value === undefined) delete process.env[name]; else process.env[name] = value; }
};

test("a dev server is started once its port takes a connection, and its first page is asked for once and waited for", async (t) => {
  const { start } = await app(t);
  // Longer than any one request was once given: a build that slow never ended
  const said = await withEnv({ BUILD_MS: "2500" }, () => start({ first: "/orders?page=2" }));
  // The page asked for first was the one named, and nothing was dropped before it
  assert.equal(said, "new 1 /orders?page=2");
  assert.equal(await start({ lane: "b", first: "//elsewhere.example/x" }), "new 1 /", "an address off the app is never asked for: its start is");
  assert.equal(await start({ lane: "c" }), "new 1 /");
});

// Astro takes connections, then reads the content files, then says it watches
const ASTRO = `#!/usr/bin/env node
const { createServer } = require("node:http");
let articles = 0;
createServer((req, res) => res.end(articles + " articles")).listen(Number(process.argv[process.argv.indexOf("--port") + 1]), "127.0.0.1", () => setTimeout(() => { articles = 3; console.log("\\x1b[32mwatching for file changes...\\x1b[39m"); }, 900));
`;
test("an Astro version with content files is asked for a page only once it has read them, and one without isn't waited for", async (t) => {
  const { repo, start, git } = await app(t, NEXT, { scripts: { dev: "astro dev" } });
  await writeFile(join(repo, "node_modules/.bin/astro"), ASTRO, { mode: 0o755 });
  assert.equal(await start(), "0 articles", "no content config: nothing to wait for");
  await mkdir(join(repo, "src/content"), { recursive: true });
  await writeFile(join(repo, "src/content/config.ts"), "export const collections = {};");
  git("add", "."); git("commit", "-qm", "Content");
  assert.equal(await start({ lane: "b" }), "3 articles");
  // One before 4 never says so, and isn't waited for
  await mkdir(join(repo, "node_modules/astro"), { recursive: true });
  await writeFile(join(repo, "node_modules/astro/package.json"), JSON.stringify({ version: "3.6.5" }));
  assert.equal(await start({ lane: "c" }), "0 articles");
});

test("a Next version is served at localhost, the name Next asks itself by, whoever opens it", async (t) => {
  const { start } = await app(t);
  assert.equal(await start({}, async (url) => url.hostname), "localhost");
});

test("what a Next version built is kept for its lane, after a try that failed too, and no other lane has it", async (t) => {
  const { start, out } = await app(t);
  assert.match(await start(), /^new /);
  assert.match(await start(), /^kept /, "the next version in the lane starts from what the last one built");
  assert.match(await start({ lane: "b" }), /^new /, "another lane runs beside it and has its own");
  // A try that ran out of time after its server had built
  await assert.rejects(start({ lane: "c" }, async (url) => { await fetch(url); throw new Error("out of time"); }), /out of time/);
  assert.match(await start({ lane: "c" }), /^kept /, "Try again starts from what the failed try built");
  const kept = await readdir(join(out, "prepared"));
  assert.ok(kept.every((name) => name.startsWith(`${process.pid}-`)), "each is named for this process, so a later garden clears it");
  assert.equal(kept.filter((name) => name.endsWith("-next-cache")).length, 3);
  assert.equal(kept.filter((name) => name.endsWith("-next-dev-cache")).length, 3);
  assert.deepEqual(await readdir(join(out, "worktrees")), []);
});

test("a version whose dev server is too slow says which wait ran out, and may be tried again", async (t) => {
  const { start } = await app(t);
  const late = await withEnv({ LISTEN_MS: "60000" }, () => start({ openMs: 400 }).then(() => null, (error) => error));
  assert.equal(late.message, NEVER_STARTED);
  assert.deepEqual(whyNot(late), { reason: NEVER_STARTED, retry: true });
  const building = await withEnv({ BUILD_MS: "60000" }, () => start({ lane: "b", firstMs: 400 }).then(() => null, (error) => error));
  assert.equal(building.message, NEVER_BUILT);
  assert.deepEqual(whyNot(building), { reason: NEVER_BUILT, retry: true });
});

test("a dev server that stops says its first error line, without its colours or the version's folder", async (t) => {
  const { start } = await app(t, FAILS);
  const error = await start().then(() => null, (e) => e);
  assert.equal(error.message, `${STOPPED} It said: “Error: Cannot find module 'left-pad' in app/page.js”`);
  assert.equal(whyNot(error).retry, true);
});

// pnpm as it is from version 10: before a script it checks the packages, and
// where they look moved (as they always do in a copy) it would fetch them all
// again. This one stops there instead, unless told they are as placed
const PNPM = `#!/usr/bin/env node
const { spawnSync } = require("node:child_process"), [, , , script, ...args] = process.argv;
if (process.env.pnpm_config_verify_deps_before_run !== "false") { console.error("Error: The modules directory has to be recreated"); process.exit(1); }
process.exit(spawnSync("node_modules/.bin/next", [script, ...args], { stdio: "inherit" }).status ?? 1);
`;
test("a setting that names the running app's own address names the version's, and no other setting changes", async (t) => {
  const dir = await tempFolder(t, "own-address", {
    ".env": "BETTER_AUTH_URL=http://localhost:3000\nAPI_URL=http://localhost:3001 # another server\nLONG=http://localhost:30001\nBETTER_AUTH_SECRET=keep\nSITE=https://example.test",
    ".env.local": 'export NEXT_PUBLIC_APP_URL="http://127.0.0.1:3000/app"\nORIGINS=http://localhost:3000,https://example.test\n#OLD_URL=http://localhost:3000\n',
  });
  const at = "http://127.0.0.1:5999/";
  assert.deepEqual(await ownAddress([dir], "http://localhost:3000/", at, {}), { BETTER_AUTH_URL: "http://127.0.0.1:5999", NEXT_PUBLIC_APP_URL: "http://127.0.0.1:5999/app", ORIGINS: "http://127.0.0.1:5999,https://example.test" });
  // The terminal's own comes first, as for the app
  assert.deepEqual(Object.keys(await ownAddress([dir], "http://localhost:3000/", at, { BETTER_AUTH_URL: "https://example.test" })), ["NEXT_PUBLIC_APP_URL", "ORIGINS"]);
  assert.deepEqual([await ownAddress([dir], null, at, {}), await ownAddress([dir], "https://example.test/", at, {})], [{}, {}]);
  // A SQLite file named by its full path in the app is the version's own
  // copy; one anywhere else, and any other path, stay
  const full = await tempFolder(t, "own-database", {}), copy = join(full, "..", "version");
  await putFiles(full, { ".env": `DATABASE_URL="file:${full}/data/dev.db?mode=rwc"\nOTHER=file:/elsewhere/dev.db\nUPLOADS=${full}/uploads\n` });
  assert.deepEqual(await ownAddress([full], null, at, {}, { repo: full, copy }), { DATABASE_URL: `file:${copy}/data/dev.db?mode=rwc` });
  // And the version's dev server is given it
  const repo = await tempFolder(t, "own-address-run", {
    "package.json": { scripts: { dev: "vite" }, devDependencies: { vite: "5" } }, ".gitignore": "node_modules\n.env\n", ".env": "APP_URL=http://localhost:3000\n",
    "node_modules/.bin/vite": '#!/usr/bin/env node\nconst http = require("http"), port = process.argv[process.argv.indexOf("--port") + 1];\nhttp.createServer((q, r) => r.end(process.env.APP_URL ?? "none")).listen(+port, "127.0.0.1");\n',
  });
  await chmod(join(repo, "node_modules/.bin/vite"), 0o755);
  const git = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
  git("init", "-q"); git("add", "."); git("commit", "-qm", "One");
  const said = await withChangeCopy({ repo, app: null, out: await tempFolder(t, "own-address-out", {}), appAt: "http://localhost:3000/", version: { rev: git("rev-parse", "HEAD") }, signal: AbortSignal.timeout(30000) }, async (url) => [await (await fetch(url)).text(), url.origin]);
  assert.equal(said[0], said[1]);
});

test("a version has a copy of its own of the SQLite files git doesn't track, never the app's", async (t) => {
  const repo = await tempFolder(t, "db-app", { "src/notes.db": "not a database at all", "readme.md": "x" });
  const copy = await tempFolder(t, "db-version", { "src/a.js": "" });
  const make = async (path, says) => {
    await mkdir(dirname(join(repo, path)), { recursive: true });
    const db = new DatabaseSync(join(repo, path));
    db.exec(`create table t (says text); insert into t values ('${says}')`);
    db.close();
  };
  const read = (folder, path) => { const db = new DatabaseSync(join(folder, path)); try { return db.prepare("select says from t").all().map((r) => r.says); } finally { db.close(); } };
  for (const path of ["dev.db", "data/app.sqlite", "tracked.db", ".next/cache/x.db", "node_modules/p/x.db"]) await make(path, "here");
  await writeFile(join(copy, "tracked.db"), "the version's own");
  await copyDatabases(repo, copy);
  assert.deepEqual([read(copy, "dev.db"), read(copy, "data/app.sqlite")], [["here"], ["here"]]);
  assert.equal(await readFile(join(copy, "tracked.db"), "utf8"), "the version's own");
  assert.deepEqual((await readdir(copy, { recursive: true })).filter((f) => /\.(?:db|sqlite)$/.test(f)).sort(), ["data/app.sqlite", "dev.db", "tracked.db"], "nothing a build or a package made, nor a file only named like one");
  // What the version writes stays in its own
  const db = new DatabaseSync(join(copy, "dev.db"));
  db.exec("delete from t");
  db.close();
  assert.deepEqual(read(repo, "dev.db"), ["here"]);
  // Asked again as its dev server starts again: its own stays
  await copyDatabases(repo, copy);
  assert.deepEqual(read(copy, "dev.db"), []);
});

test("a version of a pnpm app starts on the packages placed in its copy, with no install before its dev server", async (t) => {
  const bin = await tempFolder(t, "fake-pnpm", { pnpm: PNPM });
  await chmod(join(bin, "pnpm"), 0o755);
  const { repo, git, start } = await app(t);
  await writeFile(join(repo, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
  git("add", "."); git("commit", "-qm", "pnpm");
  assert.equal(await withEnv({ PATH: `${bin}:${process.env.PATH}` }, () => start()), "new 1 /");
});

// Corepack's pnpm shim where pnpm 12 is pinned: it stops on a file of its own
// that isn't there, whatever it is asked. npx runs the very version pinned
const SHIM = `#!/usr/bin/env node
console.error("node:internal/modules/cjs/loader:1404\\n  throw err;\\n\\nError: Cannot find module '/home/sam/.cache/node/corepack/v1/pnpm/12.23.0/bin/pnpm.cjs'\\n  code: 'MODULE_NOT_FOUND',");
process.exit(1);
`;
const NPX = `#!/usr/bin/env node
const { spawnSync } = require("node:child_process"), { appendFileSync } = require("node:fs"), [, , ...args] = process.argv;
if (process.env.NPX_ASKED) appendFileSync(process.env.NPX_ASKED, args.slice(0, 6).join(" ") + "\\n");
process.exit(spawnSync("node_modules/.bin/" + process.env.RUNS, args.slice(6), { stdio: "inherit" }).status ?? 1);
`;
async function brokenPnpm(t, runs, pnpm = SHIM) {
  const bin = await tempFolder(t, "broken-pnpm", { pnpm, npx: NPX });
  for (const name of ["pnpm", "npx"]) await chmod(join(bin, name), 0o755);
  const list = join(bin, "asked.txt");
  return { env: { PATH: `${bin}:${process.env.PATH}`, NPX_ASKED: list, RUNS: runs }, asked: async () => (await readFile(list, "utf8").catch(() => "")).split("\n").filter(Boolean) };
}
const PINNED = "-y -p pnpm@12.23.0 pnpm run dev";
test("a version whose pnpm won't start is started with the pnpm its package.json pins, in a copy of its own and in a warm one", async (t) => {
  const { env, asked } = await brokenPnpm(t, "next");
  const { repo, git, start } = await app(t, NEXT, { scripts: { dev: "next dev" }, packageManager: "pnpm@12.23.0" });
  await writeFile(join(repo, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
  git("add", "."); git("commit", "-qm", "pnpm");
  assert.equal(await withEnv(env, () => start()), "new 1 /");
  assert.deepEqual(await asked(), [PINNED]);

  const warm = await brokenPnpm(t, "vite"), { commit, open } = await viteApp(t);
  // With a predev, so its package manager is what runs it
  const pinned = await commit({ "package.json": JSON.stringify({ scripts: { predev: "true", dev: "vite" }, packageManager: "pnpm@12.23.0" }), "pnpm-lock.yaml": "lockfileVersion: '9.0'\n" }, "pnpm");
  assert.equal(await withEnv(warm.env, () => open(pinned)), "one");
  assert.deepEqual(await warm.asked(), [PINNED]);
});

test("npx is left alone where nothing is pinned, and where pnpm starts and the app's own script fails in the same words", async (t) => {
  const failing = async (pnpm, pkg) => {
    const { env, asked } = await brokenPnpm(t, "next", pnpm), { repo, git, start } = await app(t, NEXT, { scripts: { dev: "next dev" }, ...pkg });
    await writeFile(join(repo, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
    git("add", "."); git("commit", "-qm", "pnpm");
    await assert.rejects(withEnv(env, () => start()), (error) => error.message.startsWith(STOPPED));
    assert.deepEqual(await asked(), []);
  };
  await failing(SHIM, {});
  await failing(SHIM.replace("console.error", "if (process.argv[2] === \"--version\") process.exit(0);\nconsole.error"), { packageManager: "pnpm@12.23.0" });
});

test("the first error line of what a dev server said", () => {
  assert.equal(firstError("> app@1 dev\n> next dev\n\n ready\n"), null, "nothing that names an error is nothing to say");
  assert.equal(firstError("▲ Next.js 16.5.0\n- Environments: .env\n"), null, "nor the settings file Next names");
  assert.equal(firstError("- Environments: .env\nlisten EADDRINUSE :::3000"), "listen EADDRINUSE :::3000");
  assert.equal(firstError("npm error code ELIFECYCLE\nnpm error Missing script\n"), "npm error code ELIFECYCLE", "the package manager's own, where nothing else was said");
  assert.equal(firstError("npm error code 1\n[vite] Internal server error: Failed to resolve import \"./gone\"\nnpm error again"), "[vite] Internal server error: Failed to resolve import \"./gone\"");
  assert.equal(firstError(`Error: EADDRINUSE ${"x".repeat(300)}`).length, 160);
  assert.equal(firstError("error: no such file /tmp/lane/app/src/a.js", ["/tmp/lane/app/"]), "error: no such file src/a.js");
});

test("a version that can't be run says so in plain words, with what follows", async (t) => {
  const { start, repo, git } = await app(t, NEXT, { scripts: { dev: "node server.js" } });
  await assert.rejects(start(), { message: NO_DEV });
  assert.equal(NO_DEV, "This version of the app has no dev script that starts Vite, Next, Astro or Nuxt, so the garden can’t run it.");
  await assert.rejects(start({ version: { rev: "0".repeat(40) } }), { message: NO_FILES });
  await assert.rejects(start({ app: "web" }), { message: NO_APP_FOLDER });
  assert.deepEqual(await comparisonVersions(repo, {}), { before: { reason: NO_VERSIONS }, after: { reason: NO_VERSIONS } });
  assert.deepEqual((await comparisonVersions(repo, { commit: git("rev-parse", "HEAD") })).before, { reason: "There was no earlier commit.", first: true });
  for (const sentence of [NO_DEV, OTHER_PACKAGES, NO_FILES, NO_APP_FOLDER, NO_VERSIONS, STOPPED, NEVER_STARTED, NEVER_BUILT]) assert.doesNotMatch(sentence, /revision|dependenc|lockfile|command/i);
});

// A Vite of its own: serves each file of the folder it runs in as it is now,
// "/" as page.txt, and notes every start in STARTS
const VITE = `#!/usr/bin/env node
const { createServer } = require("node:http"), { appendFileSync, readFileSync } = require("node:fs");
const port = Number(process.argv[process.argv.indexOf("--port") + 1]);
if (process.env.STARTS) appendFileSync(process.env.STARTS, process.cwd() + "\\n");
createServer((req, res) => {
  try { res.end(readFileSync(req.url === "/" ? "page.txt" : "." + req.url.split("?")[0], "utf8")); } catch { res.writeHead(404); res.end(); }
}).listen(port, "127.0.0.1");
`;
// The same, its watcher deaf: an address keeps what it first served
const DEAF_VITE = VITE.replace("createServer((req, res) => {", `const kept = new Map();
createServer((req, res) => {
  const end = res.end.bind(res);
  if (kept.has(req.url)) { end(kept.get(req.url)); return; }
  res.end = (body) => { if (body !== undefined) kept.set(req.url, body); end(body); };`);
async function viteApp(t, { vite = VITE, ...options } = {}) {
  const repo = await tempFolder(t, "warm", { "package.json": { scripts: { dev: "vite" } }, ".gitignore": "node_modules\n", "page.txt": "one", "src/main.js": "one", "node_modules/vite/bin/vite.js": vite, "node_modules/.bin/vite": vite });
  await chmod(join(repo, "node_modules/.bin/vite"), 0o755);
  const git = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
  git("init", "-q"); git("add", "."); git("commit", "-qm", "One");
  const commit = async (files, message) => {
    for (const [path, text] of Object.entries(files)) await writeFile(join(repo, path), text);
    git("add", "."); git("commit", "-qm", message);
    return { rev: git("rev-parse", "HEAD") };
  };
  const out = await tempFolder(t, "warm-out", {});
  const starts = join(out, "starts.txt");
  const warm = createWarmCopies({ repo, out, lanes: 1, ...options });
  t.after(() => warm.close());
  const open = (version, path = "/") => withEnv({ STARTS: starts }, () => warm.with({ version, signal: new AbortController().signal }, async (url) => (await fetch(new URL(path, url))).text()));
  const started = async () => (await readFile(starts, "utf8").catch(() => "")).split("\n").filter(Boolean).length;
  return { repo, out, warm, git, commit, open, started, first: { rev: git("rev-parse", "HEAD") } };
}

test("a warm copy shows one version after another from one start, each as its own files", async (t) => {
  const { warm, commit, open, started, first, out } = await viteApp(t);
  const second = await commit({ "page.txt": "two", "src/main.js": "two" }, "Two");
  assert.equal(await open(first), "one");
  assert.equal(await open(second), "two");
  assert.equal(await open(second, "/src/main.js"), "two", "the dev server has seen the changed source");
  assert.equal(await open(first), "one", "and back");
  assert.equal(await started(), 1, "started once");
  assert.equal(warm.lanes, 1);
  // Gone with the garden
  await warm.close();
  assert.deepEqual(await readdir(join(out, "worktrees")), []);
});

// A monorepo: the page of apps/web is a file of packages/ui, reached as an
// import reaches it, through the installed link
async function workspaceApp(t, vite) {
  const repo = await tempFolder(t, "warm-own", { "package.json": { workspaces: ["apps/*", "packages/*"] }, ".gitignore": "node_modules\n", "apps/web/package.json": { name: "web", scripts: { dev: "vite" } }, "apps/web/page.txt": "app",
    "packages/ui/package.json": { name: "@acme/ui" }, "packages/ui/button.js": "one", "node_modules/@acme/icons/package.json": "{}", "node_modules/.bin/vite": vite });
  await chmod(join(repo, "node_modules/.bin/vite"), 0o755);
  await symlink("../../packages/ui", join(repo, "node_modules/@acme/ui"));
  const git = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
  git("init", "-q"); git("add", "."); git("commit", "-qm", "One");
  const first = { rev: git("rev-parse", "HEAD") };
  await writeFile(join(repo, "packages/ui/button.js"), "two");
  git("commit", "-qam", "Two");
  const second = { rev: git("rev-parse", "HEAD") }, out = await tempFolder(t, "warm-own-out", {}), starts = join(out, "starts.txt");
  // Neither version is what the package holds now
  await writeFile(join(repo, "packages/ui/button.js"), "now");
  const warm = createWarmCopies({ repo, app: "apps/web", out, lanes: 1, seenMs: 200, taken: (path) => path.startsWith("packages/ui/") });
  t.after(() => warm.close());
  const open = (version) => withEnv({ STARTS: starts }, () => warm.with({ version, signal: new AbortController().signal }, async (url) => (await fetch(url)).text()));
  return { first, second, open, started: async () => (await readFile(starts, "utf8")).split("\n").filter(Boolean).length };
}
const OWN_VITE = (vite) => vite.replace('req.url === "/" ? "page.txt" : "." + req.url.split("?")[0]', 'req.url === "/" ? "../../node_modules/@acme/ui/button.js" : req.url.startsWith("/@fs/") ? decodeURI(req.url.slice(4).split("?")[0]) : "." + req.url.split("?")[0]');

test("each version of an app in a monorepo runs on its own packages of the repository, from one start", async (t) => {
  const { first, second, open, started } = await workspaceApp(t, OWN_VITE(VITE));
  assert.deepEqual([await open(first), await open(second), await open(first)], ["one", "two", "one"]);
  assert.equal(await started(), 1);
});

test("a dev server that doesn't see a package's files it was switched to is started again as well", async (t) => {
  const { first, second, open, started } = await workspaceApp(t, OWN_VITE(DEAF_VITE));
  assert.deepEqual([await open(first), await open(second)], ["one", "two"]);
  assert.equal(await started(), 2);
});

test("a warm copy whose dev server doesn't see the files it was switched to is started again, never shown as the version before", async (t) => {
  const { commit, open, started, first } = await viteApp(t, { vite: DEAF_VITE, seenMs: 200 });
  const second = await commit({ "page.txt": "two", "src/main.js": "two" }, "Two");
  assert.equal(await open(first), "one");
  assert.equal(await open(second), "two");
  assert.equal(await started(), 2);
  // A version that changes words alone, kept in a file imported as data
  const worded = await commit({ "page.txt": "three", "src/words.json": "{}" }, "Words");
  assert.equal(await open(worded), "three");
  // and one with nothing the dev server serves as a module
  assert.equal(await open(first), "one");
});

test("a dev server that says 503 until what makes the app's pages is up is waited for", async (t) => {
  const { commit, open } = await viteApp(t, { vite: VITE.replace("createServer((req, res) => {", 'const from = Date.now();\ncreateServer((req, res) => {\n  if (Date.now() - from < 900) { res.writeHead(503); res.end("Runner is unavailable"); return; }') });
  // With "vite dev" for its script, which is Vite alone as well
  const said = await commit({ "package.json": JSON.stringify({ scripts: { dev: "vite dev" } }), "page.txt": "up" }, "Dev");
  assert.equal(await open(said), "up");
});

// Cloudflare's runtime under Vite: the first start answers one page, then the
// runtime is loaded again and every page says it hung; the second never
// answers one; what they bundled is kept, and the third is well
const HANGS = `const starts = existsSync("bundled") ? Number(readFileSync("bundled", "utf8")) : 0;
writeFileSync("bundled", String(starts + 1));
let asked = 0;
createServer((req, res) => {
  if (starts < 2 && asked++ >= 1 - starts) { res.writeHead(500); res.end("Error: The Workers runtime canceled this request because it detected that your Worker's code had hung and would never generate a response."); return; }`;
const HANGING = VITE.replace("{ appendFileSync, readFileSync }", "{ appendFileSync, existsSync, readFileSync, writeFileSync }").replace("createServer((req, res) => {", HANGS);
test("an app in Cloudflare's runtime that hangs as Vite finds its packages is started again with what was bundled, and no other app is", async (t) => {
  const workers = { scripts: { dev: "vite" }, devDependencies: { "@cloudflare/vite-plugin": "1.0.0" } };
  const own = await app(t, HANGING, workers), starts = join(own.out, "starts.txt");
  const count = async () => (await readFile(starts, "utf8")).trim().split("\n").length;
  assert.equal(await withEnv({ STARTS: starts }, () => own.start()), "one", "a copy of its own");
  assert.equal(await count(), 3);
  const warm = createWarmCopies({ repo: own.repo, out: own.out, lanes: 1 });
  t.after(() => warm.close());
  const version = { rev: own.git("rev-parse", "HEAD") };
  assert.equal(await withEnv({ STARTS: starts }, () => warm.with({ version, signal: new AbortController().signal }, async (url) => (await fetch(url)).text())), "one", "a warm copy");
  assert.equal(await count(), 6);
  const plain = await app(t, HANGING, { scripts: { dev: "vite" } });
  assert.match(await plain.start(), /had hung/, "shown as it is");
});

test("a file of types alone, served as nothing before and after, isn't waited for: the others say the version was seen", async (t) => {
  // Vite's own answer for one: an empty module
  const { commit, open, started, first } = await viteApp(t, { vite: VITE.replace('readFileSync(req.url === "/"', 'req.url.includes("types.ts") ? "" : readFileSync(req.url === "/"') });
  const typed = await commit({ "page.txt": "two", "src/main.js": "two", "src/types.ts": "export type A = 1;" }, "Two");
  const retyped = await commit({ "page.txt": "three", "src/main.js": "three", "src/types.ts": "export type A = 2;" }, "Three");
  assert.equal(await open(first), "one");
  const began = Date.now();
  for (const [version, text] of [[typed, "two"], [retyped, "three"], [typed, "two"]]) assert.equal(await open(version), text);
  assert.ok(Date.now() - began < 7000, "never the whole wait");
  assert.equal(await started(), 1);
});

test("a warm copy starts its dev server again where a version no longer has an icon, which Tailwind's plugin would go on asking for", async (t) => {
  const { commit, open, started, first } = await viteApp(t);
  const drawn = await commit({ "page.txt": "two", "src/logo.svg": "<svg/>" }, "Icon");
  assert.deepEqual([await open(first), await open(drawn), await started()], ["one", "two", 1], "a new one is no reason");
  assert.deepEqual([await open(first), await started()], ["one", 2]);
});

test("a page that says its dev server broke is doubted only where the server has shown another version since it started; it is started again before that version's next page", async (t) => {
  const { warm, commit, open, started, first } = await viteApp(t);
  const second = await commit({ "page.txt": "two", "src/main.js": "two" }, "Two");
  const doubted = (version) => warm.with({ version, signal: new AbortController().signal }, async (url, dir, framework, furnished, { doubt }) => doubt());
  assert.equal(await open(first), "one");
  assert.equal(await doubted(first), false, "it was started for this one: what it says stands");
  assert.deepEqual([await open(second), await doubted(second), await started()], ["two", true, 1]);
  assert.deepEqual([await open(second), await started()], ["two", 2]);
  assert.equal(await doubted(second), false);
});

test("a warm copy starts its dev server again where a version changes what it reads as it starts", async (t) => {
  const { commit, open, started, first } = await viteApp(t);
  const configured = await commit({ "vite.config.js": "export default {}", "page.txt": "three" }, "Config");
  assert.equal(await open(first), "one");
  assert.equal(await open(configured), "three");
  assert.equal(await started(), 2);
});

test("a warm copy never shows a version the rows another version wrote in its SQLite file", async (t) => {
  // Writes its page's text in data/app.sqlite as it starts, and shows every row
  const vite = VITE.replace("createServer((req, res) => {", `const { DatabaseSync } = require("node:sqlite");
require("node:fs").mkdirSync("data", { recursive: true });
const db = new DatabaseSync("data/app.sqlite");
db.exec("pragma journal_mode = wal; create table if not exists t (says text)");
db.prepare("insert into t values (?)").run(readFileSync("page.txt", "utf8"));
createServer((req, res) => {
  if (req.url === "/rows") { res.end(db.prepare("select says from t").all().map((r) => r.says).join()); return; }`);
  const { repo, commit, open, started, first } = await viteApp(t, { vite });
  const second = await commit({ ".gitignore": "node_modules\ndata\n", "page.txt": "two" }, "Two"), third = await commit({ "page.txt": "three" }, "Three");
  assert.equal(await open(second, "/rows"), "two");
  assert.equal(await open(third, "/rows"), "three", "not the rows of the version before");
  assert.equal(await started(), 2);
  assert.equal(await open(third, "/rows"), "three");
  assert.equal(await started(), 2, "the same version again keeps its own");
  // The app's own rows, where it has some, are what each version starts from
  await mkdir(join(repo, "data"));
  const db = new DatabaseSync(join(repo, "data/app.sqlite"));
  db.exec("create table t (says text); insert into t values ('mine')");
  db.close();
  assert.equal(await open(second, "/rows"), "mine,two");
  assert.equal(await open(third, "/rows"), "mine,three");
  assert.equal(await open(first), "one");
});

test("a warm copy keeps its dev server across a dependency bump its packages suit, and starts it again where the package.json says something the server reads", async (t) => {
  const { commit, open, started, first } = await viteApp(t);
  const pkg = (more) => ({ "package.json": JSON.stringify({ scripts: { dev: "vite" }, ...more }) });
  // Its packages, its version and who made it: none of it read by the server
  const bumped = await commit({ ...pkg({ name: "app", version: "2.0.0", dependencies: { "left-pad": "1.3.0" }, scripts: { dev: "vite", lint: "eslint ." } }), "page.txt": "bumped" }, "Bump");
  assert.equal(await open(first), "one");
  assert.equal(await open(bumped), "bumped");
  assert.equal(await started(), 1, "not started again for a bump");
  // How its modules load, and how it is started: started again
  const typed = await commit({ ...pkg({ type: "module" }), "page.txt": "typed" }, "Type");
  assert.equal(await open(typed), "typed");
  assert.equal(await started(), 2);
  const flagged = await commit({ ...pkg({ type: "module", scripts: { dev: "vite --clearScreen=false" } }), "page.txt": "flagged" }, "Dev");
  assert.equal(await open(flagged), "flagged");
  assert.equal(await started(), 3);
});

test("a version a warm copy can't show is left to a copy of its own: a framework that has none, other packages, every copy busy", async (t) => {
  const { warm, commit, open, first, git } = await viteApp(t);
  // Other packages, with none to install them from: as a version's own copy says
  const locked = await commit({ "package-lock.json": "{}" }, "Lock");
  git("rm", "-q", "package-lock.json"); git("commit", "-qm", "Unlock");
  await assert.rejects(open(locked), { message: OTHER_PACKAGES });
  const astro = await commit({ "package.json": JSON.stringify({ scripts: { dev: "astro dev" }, dependencies: { astro: "7" } }) }, "Astro");
  await assert.rejects(open(astro), (error) => error === NOT_WARM);
  // One copy, busy: the other version doesn't wait for it
  let free;
  const held = warm.with({ version: first, signal: new AbortController().signal }, () => new Promise((done) => { free = done; }));
  while (!free) await new Promise((done) => setTimeout(done, 20));
  await assert.rejects(open(first), (error) => error === NOT_WARM);
  free();
  await held;
});

// A Next of its own: "/" is page.txt, and it serves what it builds of the
// garden's two files, each address as it was first built until its watcher has
// seen the files (WATCH_MS after they change). It notes its starts, and what its
// port was named. HIDES: it sends the garden's route away, as a middleware may.
// SLASH: its addresses end in one (trailingSlash)
const WARM_NEXT = `#!/usr/bin/env node
const { createServer } = require("node:http"), { appendFileSync, readFileSync, watch } = require("node:fs");
const arg = (name) => process.argv[process.argv.indexOf(name) + 1], read = (file) => { try { return readFileSync(file, "utf8"); } catch { return null; } };
appendFileSync(process.env.STARTS, arg("--hostname") + "\\n");
const FILES = { "/": "page.txt", "/_next/static/chunks/pages/vibegarden-seen.js": "pages/vibegarden-seen.js", "/api/vibegarden-seen": "pages/api/vibegarden-seen.js" };
let built = new Map(), waiting = null;
const changed = () => { clearTimeout(waiting); waiting = setTimeout(() => { built = new Map(); }, Number(process.env.WATCH_MS || 0)); };
if (process.env.WATCH_MS !== "never") for (const folder of [".", "pages", "pages/api"]) watch(folder, changed);
createServer((req, res) => {
  const slash = process.env.SLASH && req.url.startsWith("/api") && (req.url.endsWith("/") ? req.url.slice(0, -1) : null);
  if (slash === null) { res.writeHead(308, { location: req.url + "/" }); res.end(); return; }
  if (slash) req.url = slash;
  if (process.env.HIDES && req.url.startsWith("/api")) { res.writeHead(307, { location: "/sign-in" }); res.end(); return; }
  if (!built.has(req.url)) built.set(req.url, FILES[req.url] ? read(FILES[req.url]) : null);
  const said = built.get(req.url);
  res.writeHead(said === null ? 404 : 200); res.end(said ?? "");
}).listen(Number(arg("--port")), "localhost");
`;
async function nextApp(t, { env = {}, ...options } = {}) {
  const repo = await tempFolder(t, "warm-next", { "package.json": { scripts: { dev: "next dev" } }, ".gitignore": "node_modules\n", "page.txt": "one", "node_modules/.bin/next": WARM_NEXT });
  await chmod(join(repo, "node_modules/.bin/next"), 0o755);
  const git = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
  git("init", "-q"); git("add", "."); git("commit", "-qm", "One");
  const commit = async (files, message = "Change") => { await putFiles(repo, files); git("add", "."); git("commit", "-qm", message); return { rev: git("rev-parse", "HEAD") }; };
  const out = await tempFolder(t, "warm-next-out", {}), starts = join(out, "starts.txt"), warm = createWarmCopies({ repo, out, ...options });
  // Set for the whole test: two of its versions are asked for at once
  let end;
  const set = withEnv({ STARTS: starts, ...env }, () => new Promise((done) => { end = done; }));
  t.after(async () => { await warm.close(); end(); await set; });
  const open = (version, more = {}, run = async (url) => (await fetch(url)).text()) => warm.with({ version, signal: new AbortController().signal, ...more }, run);
  const started = async () => (await readFile(starts, "utf8").catch(() => "")).split("\n").filter(Boolean);
  return { repo, out, warm, git, commit, open, started, first: { rev: git("rev-parse", "HEAD") } };
}
const cold = (error) => error === NOT_WARM;

test("a warm copy of a Next app shows one version after another from one start, each once its server has built it", async (t) => {
  const { warm, commit, open, started, first, out, repo } = await nextApp(t, { env: { WATCH_MS: "250" } });
  const second = await commit({ "page.txt": "two" });
  assert.equal(await open(first), "one");
  // Its server goes on saying "one" until it has seen the files
  assert.equal(await open(second), "two");
  assert.equal(await open(first), "one", "and back");
  assert.deepEqual(await started(), ["localhost"], "started once, at the name Next asks itself by");
  assert.deepEqual((await readdir(repo)).sort(), [".git", ".gitignore", "node_modules", "package.json", "page.txt"], "the garden's two files are in the copy alone");
  await warm.close();
  assert.deepEqual(await readdir(join(out, "worktrees")), []);
});

test("a Next server is started again for what it reads as it starts, for a route that came or went, and where it doesn't see the files", async (t) => {
  const { commit, open, started, first } = await nextApp(t);
  assert.equal(await open(first), "one");
  const times = async (version, said, n, why) => { assert.equal(await open(version), said); assert.equal((await started()).length, n, why); };
  await times(await commit({ "page.txt": "two", "next.config.mjs": "export default {}" }), "two", 2, "its config");
  await times(await commit({ "page.txt": "three", "src/middleware.ts": "export {}" }), "three", 3, "a middleware");
  await times(await commit({ "page.txt": "four", "app/shop/page.tsx": "one" }), "four", 4, "a new page");
  await times(await commit({ "page.txt": "five", "app/shop/page.tsx": "two" }), "five", 4, "a page it has, changed");
  await times(await commit({ "page.txt": "six", "app/shop/Card.tsx": "one" }), "six", 4, "a file that is no route");
});

test("a Next server that never says it has seen the files is started again, never shown as the version before", async (t) => {
  const { commit, open, started, first } = await nextApp(t, { env: { WATCH_MS: "never" }, seenMs: 200 });
  const second = await commit({ "page.txt": "two" });
  assert.equal(await open(first), "one");
  assert.equal(await open(second), "two");
  assert.equal((await started()).length, 2);
});

test("a Next app that sends the garden's files away has no warm copy, and isn't tried twice", async (t) => {
  const { warm, commit, open, started, first } = await nextApp(t, { env: { HIDES: "1" } });
  const second = await commit({ "page.txt": "two" });
  assert.equal(await open(first), "one", "its first version needs no switch");
  await assert.rejects(open(second), cold);
  assert.equal(await warm.fits(second), false);
  await assert.rejects(open(second), cold);
  assert.equal((await started()).length, 1);
});

test("a Next app whose addresses end in a slash is asked there", async (t) => {
  const { commit, open, started, first } = await nextApp(t, { env: { SLASH: "1" } });
  const second = await commit({ "page.txt": "two" });
  assert.equal(await open(first), "one");
  assert.equal(await open(second), "two");
  assert.equal((await started()).length, 1);
});

test("one Next server runs at a time: the next version waits for the pages before it, not for a long hold", async (t) => {
  const { warm, commit, open, started, first } = await nextApp(t);
  const second = await commit({ "page.txt": "two" });
  const hold = (long) => { let free, held; const begun = new Promise((up) => { held = open(first, { long }, () => { up(); return new Promise((done) => { free = done; }); }); }); return begun.then(() => ({ end: () => { free(); return held; } })); };
  const brief = await hold(false), waits = open(second);
  setTimeout(brief.end, 150);
  assert.equal(await waits, "two");
  assert.equal(warm.lanes, 1);
  assert.equal((await started()).length, 1);
  const long = await hold(true);
  await assert.rejects(open(second), cold, "many pictures are being taken in it");
  await long.end();
});

test("building ahead asks the dev server once for every module the app's start reaches, a page loaded later too, and nothing of another site", async (t) => {
  const served = {
    "/": `<script type="module" src="/@vite/client"></script><script type="module">import "/@react-refresh"</script><script type="module" src="/src/main.js?t=1"></script>`,
    "/@vite/client": "",
    "/@react-refresh": "",
    "/src/main.js": `import React from "/node_modules/.vite/deps/react.js?v=ab12";\nimport { a } from "/src/a.js";\nexport { b } from "./b.js";\nconst page = () => import("/src/page.js");`,
    "/src/a.js": `import "/src/main.js?t=1";\nimport x from "https://cdn.example/x.js";`,
    "/src/b.js": "export const b = 1;",
    "/src/page.js": `import "/src/a.js";\nimport "/src/style.css?import";`,
    "/src/style.css": "",
    "/node_modules/.vite/deps/react.js": "export default {};",
  };
  const asked = [];
  const server = createServer((req, res) => { asked.push(req.url); const body = served[req.url.split("?")[0]]; if (body === undefined) { res.writeHead(404); res.end(); return; } res.setHeader("content-type", req.url === "/" ? "text/html" : "text/javascript"); res.end(body); });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const base = new URL(`http://127.0.0.1:${server.address().port}/`);
  assert.equal(await buildAhead(base, new AbortController().signal), true);
  assert.deepEqual(asked.toSorted(), ["/", "/@react-refresh", "/@vite/client", "/node_modules/.vite/deps/react.js?v=ab12", "/src/a.js", "/src/b.js", "/src/main.js?t=1", "/src/page.js", "/src/style.css?import"].toSorted());
  // At most so many
  asked.length = 0;
  await buildAhead(base, new AbortController().signal, { most: 2 });
  assert.equal(asked.length, 3);
});

test("building ahead a large app says nothing of a leak: each request has a signal of its own", async (t) => {
  const many = Array.from({ length: 1700 }, (_, i) => `import "/m${i}.js";`).join("");
  const server = createServer((req, res) => res.end(req.url === "/" ? `<script type="module">${many}</script>` : ""));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const warned = [], hear = (warning) => warned.push(warning.name);
  process.on("warning", hear);
  t.after(() => { process.off("warning", hear); server.close(); });
  assert.equal(await buildAhead(new URL(`http://127.0.0.1:${server.address().port}/`), new AbortController().signal), true);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(warned, []);
});

test("a version's packages are installed ahead from its package files alone, and only where they aren't the app's", async (t) => {
  const { repo, commit, first, out, git } = await viteApp(t);
  const given = [];
  const packages = { take: async (from) => { given.push((await readdir(from)).sort()); return { modules: join(from, "node_modules"), manager: "pnpm", release: async () => {} }; } };
  const warm = createWarmCopies({ repo, out, packages, lanes: 1 });
  t.after(() => warm.close());
  const signal = new AbortController().signal;
  assert.equal(await warm.ahead(first, signal), null, "the app's own: nothing to install");
  const locked = await commit({ "pnpm-lock.yaml": "lockfileVersion: '9.0'\n", ".npmrc": "x=1\n" }, "Lock");
  git("rm", "-q", "pnpm-lock.yaml", ".npmrc"); git("commit", "-qm", "Unlock");
  assert.equal(await warm.ahead(locked, signal), "pnpm");
  assert.deepEqual(given, [[".npmrc", "package.json", "pnpm-lock.yaml"]]);
  assert.deepEqual((await readdir(join(out, "worktrees"))).filter((name) => name.includes("ahead")), [], "its scratch folder is gone");
});

test("a copy's packages come from the node_modules the app resolves from, even above it, never a cache-only one", async (t) => {
  const { nearestModules } = await import("../src/change-copy.mjs");
  const root = await tempFolder(t, "modules", { "node_modules/vite/package.json": "{}", "app/node_modules/.vite/deps.json": "{}", "app/package.json": "{}" });
  assert.equal(await nearestModules(join(root, "app")), join(root, "node_modules"), "Vite's own cache in the app is no packages: the builder keeps them above it");
  await putFiles(join(root, "app"), { "node_modules/react/package.json": "{}" });
  assert.equal(await nearestModules(join(root, "app")), join(root, "app", "node_modules"), "the app's own first");
  const bare = await tempFolder(t, "modules-none", { "package.json": "{}" });
  assert.equal(await nearestModules(bare), join(bare, "node_modules"), "none anywhere: its own place, where nothing is found");
});

test("where git refuses worktrees, as a builder's sandbox does, versions are written out of the history and the repository is left as it was", async (t) => {
  if (process.platform === "win32") return;
  const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  const shim = await tempFolder(t, "git-shim", {
    git: `#!/bin/sh\ncase " $* " in *" worktree "*|*" checkout "*|*" clean "*|*" cat-file -e "*) echo "error: this git command is not allowed. Only stage and commit your work" >&2; exit 1;; esac\nexec "${real}" "$@"\n`,
  });
  await chmod(join(shim, "git"), 0o755);
  await withEnv({ PATH: `${shim}:${process.env.PATH}` }, async () => {
    const { warm, commit, open, first, repo, out } = await viteApp(t);
    const second = await commit({ "page.txt": "two", "src/main.js": "two", "gone.txt": "here" }, "Two");
    const third = await commit({ "page.txt": "three" }, "Three");
    execFileSync(real, ["-C", repo, "rm", "-q", "gone.txt"]);
    execFileSync(real, ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", "commit", "-qm", "Four"]);
    assert.equal(await open(first), "one");
    assert.equal(await open(second), "two");
    assert.equal(await open(second, "/gone.txt"), "here");
    assert.equal(await open(third), "three", "switched in place: the files that differ written anew");
    assert.equal(await open(first), "one", "and back, the file the first version never had taken away");
    assert.equal(await open(first, "/gone.txt"), "", "not found");
    assert.equal(execFileSync(real, ["-C", repo, "worktree", "list"], { encoding: "utf8" }).trim().split("\n").length, 1, "git was never asked for a worktree it keeps");
    await warm.close();
    assert.deepEqual(await readdir(join(out, "worktrees")), []);
  });
});

test("a copy in use is no copy to switch: one that needs it now is told so, one looked for ahead isn't", async (t) => {
  const repo = await tempFolder(t, "warm-busy", { "package.json": { scripts: { dev: "vite" } }, ".gitignore": "node_modules\n", "index.html": "one", "node_modules/vite/bin/vite.js": VITE, "node_modules/.bin/vite": VITE });
  await chmod(join(repo, "node_modules/.bin/vite"), 0o755);
  const git = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
  const commit = () => { git("add", "."); git("commit", "-qm", "step"); return { rev: git("rev-parse", "HEAD") }; };
  git("init", "-q");
  const a = commit();
  await writeFile(join(repo, "index.html"), "two");
  const b = commit(), warm = createWarmCopies({ repo, out: await tempFolder(t, "warm-busy-out", {}), quiet: true }), { signal } = new AbortController();
  t.after(() => warm.close());
  await warm.with({ version: a, signal }, async () => assert.deepEqual([await warm.running(b), await warm.running(b, { free: true })], [true, false]));
  assert.equal(await warm.running(b, { free: true }), true);
});
