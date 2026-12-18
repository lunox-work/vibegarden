// One version of an app started from its own worktree (src/change-copy.mjs):
// when its dev server counts as started, what is kept of it for the next try,
// and what is said of one that can't run. Its "next" and "vite" are small
// servers: no dependency is installed
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, readdir } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { whyNot } from "../src/change-capture.mjs";
import { NEVER_BUILT, NEVER_STARTED, NO_APP_FOLDER, NO_FILES, NO_VERSIONS, STOPPED, comparisonVersions, firstError, withChangeCopy } from "../src/change-copy.mjs";
import { NO_DEV, OTHER_PACKAGES } from "../src/change-fit.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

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

test("the first error line of what a dev server said", () => {
  assert.equal(firstError("> app@1 dev\n> next dev\n\n ready\n"), null, "nothing that names an error is nothing to say");
  assert.equal(firstError("npm error code ELIFECYCLE\nnpm error Missing script\n"), "npm error code ELIFECYCLE", "the package manager's own, where nothing else was said");
  assert.equal(firstError("npm error code 1\n[vite] Internal server error: Failed to resolve import \"./gone\"\nnpm error again"), "[vite] Internal server error: Failed to resolve import \"./gone\"");
  assert.equal(firstError(`Error: EADDRINUSE ${"x".repeat(300)}`).length, 160);
  assert.equal(firstError("error: no such file /tmp/lane/app/src/a.js", ["/tmp/lane/app/"]), "error: no such file src/a.js");
});

test("a version that can't be run says so in plain words, with what follows", async (t) => {
  const { start, repo, git } = await app(t, NEXT, { scripts: { dev: "node server.js" } });
  await assert.rejects(start(), { message: NO_DEV });
  assert.equal(NO_DEV, "This version of the app has no dev script that starts Vite or Next, so the garden can’t run it.");
  await assert.rejects(start({ version: { rev: "0".repeat(40) } }), { message: NO_FILES });
  await assert.rejects(start({ app: "web" }), { message: NO_APP_FOLDER });
  assert.deepEqual(await comparisonVersions(repo, {}), { before: { reason: NO_VERSIONS }, after: { reason: NO_VERSIONS } });
  assert.deepEqual((await comparisonVersions(repo, { commit: git("rev-parse", "HEAD") })).before, { reason: "There was no earlier commit.", first: true });
  for (const sentence of [NO_DEV, OTHER_PACKAGES, NO_FILES, NO_APP_FOLDER, NO_VERSIONS, STOPPED, NEVER_STARTED, NEVER_BUILT]) assert.doesNotMatch(sentence, /revision|dependenc|lockfile|command/i);
});
