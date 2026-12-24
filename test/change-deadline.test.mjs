// How comparing the changes ends (src/visual-history.mjs): a version that
// never opens, one that runs out of time, the garden closing, and the lock
// one garden at a time holds. Apart from test/change-index.test.mjs, whose
// file ran out of the suite's time on a busy machine
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { LATE, LATE_ONE, LATE_RUN, createVisualHistory } from "../src/visual-history.mjs";
import { main, onTop, pagesFor, site, VITE } from "./fixtures/change-site.mjs";
import { tempFolder } from "./fixtures/folder.mjs";
import { createWorkLog } from "../src/work-log.mjs";

// A dev server that never opens, and says each time it was started
const stuck = (log) => `#!/usr/bin/env node\nrequire("node:fs").appendFileSync(${JSON.stringify(log)}, "start\\n");\nsetInterval(() => {}, 1000);\n`;

test("a version that never opens ends at the deadline, before and on demand: said so with Try again, nothing left running, not tried again by itself, and the changes after it are compared as they are opened", async (t) => {
  const log = join(await tempFolder(t, "stuck", {}), "log");
  await writeFile(log, "");
  const work = createWorkLog();
  const made = await site(t, { "src/main.js": main("Old", false), "node_modules/.bin/vite": stuck(log) }, { "src/main.js": main("New", false) }, () => ({ compareMs: 6000, log: work }));
  const { api, entry, open, left } = made, graph = { roles: [{ name: "guest" }], nodes: pagesFor("guest", "/") }, starts = async () => (await readFile(log, "utf8")).split("\n").filter(Boolean).length;
  // The first run of a new program can wait many seconds on the system's own
  // check of it (macOS, more so with other test files running), longer than
  // the deadline here: it is run once first, until it says it started
  const first = spawn(join(made.repo, "node_modules/.bin/vite"), [], { stdio: "ignore" });
  first.on("error", () => {});
  for (const end = Date.now() + 120000; Date.now() < end && !(await starts());) await new Promise((r) => setTimeout(r, 100));
  first.kill("SIGKILL");
  await writeFile(log, "");
  const asked = Date.now();
  // Five versions for four changes, the site's own the oldest. LATE_RUN
  // versions in a row take too long, each the last a change waits on, and
  // the oldest change is left
  const late = { state: "late", why: LATE };
  const changes = onTop(made.repo, entry, [{ "src/main.js": main("3", false) }, { "src/main.js": main("4", false) }, { "src/main.js": main("5", false) }]);
  assert.deepEqual(changes.map((c) => c.id), ["c3", "c2", "c1", "c"]);
  await api.prefetch({ graph, changes, role: "guest", full: true });
  assert.equal(LATE_RUN, 3);
  assert.ok(Date.now() - asked < 45000, "it ended");
  assert.deepEqual(api.comparisons, { going: false, pages: {}, why: {}, asOpened: true, prefetch: { c3: late, c2: late, c1: late }, words: {}, rules: {} }, "no state, and nothing on its way: each is compared as it is opened");
  assert.equal(work.view().status, "Three changes in a row took too long to compare, so the garden stopped comparing ahead. The rest are compared when they are opened.");
  assert.deepEqual(await left(), []);
  const begun = await starts();
  assert.ok(begun <= LATE_RUN, "one version at a time");
  await api.prefetch({ graph, changes: changes.slice(0, 3), role: "guest", full: true });
  assert.equal(await starts(), begun, "a failure isn't tried again by itself");
  // The person opens it: the same end, in the words for it
  // (on a busy machine a version may not get as far as its dev server inside
  // the deadline: the person's Try again is another open, up to three here)
  const side = { reason: LATE, retry: true };
  assert.equal(LATE, "Opening both versions took too long, so the garden stopped.");
  for (let tries = 0; tries < 3; tries++) {
    const opened = Date.now(), body = await open("/", "guest");
    assert.deepEqual({ before: body.before, after: body.after, boxes: body.boxes }, { before: side, after: side, boxes: null });
    assert.ok(body.viewport.width > 0);
    assert.ok(Date.now() - opened < 20000, "in time");
    assert.deepEqual(await left(), [], "no version left running");
    if (await starts() > begun) break;
  }
  assert.ok(await starts() > begun, `tried again when it is opened (${begun} before, ${await starts()} after)`);
  assert.deepEqual(api.comparisons.pages, {}, "and not remembered as one with no before and after");
});

test("a comparison that runs out of time keeps the side that came in: the other says it took too long, with Try again", async (t) => {
  const log = join(await tempFolder(t, "one-side", {}), "log");
  await writeFile(log, "");
  // A dev server that never opens where the version has hang.txt: After's
  const vite = `#!/usr/bin/env node\nrequire("node:fs").appendFileSync(${JSON.stringify(log)}, "start\\n");\nif (require("node:fs").existsSync("hang.txt")) setInterval(() => {}, 1000); else {\n${VITE.split("\n").slice(1).join("\n")}\n}\n`;
  const made = await site(t, { "src/main.js": main("Old", false), "node_modules/.bin/vite": vite }, { "src/main.js": main("New", false), "hang.txt": "" }, () => ({ compareMs: 25000 }));
  const { api, repo } = made, graph = { roles: [{ name: "guest" }], nodes: pagesFor("guest", "/") };
  // Run once before anything is timed (see the test above)
  const first = spawn(join(repo, "node_modules/.bin/vite"), ["--port", "0"], { stdio: "ignore", cwd: await tempFolder(t, "one-side-first", {}) });
  first.on("error", () => {});
  for (const end = Date.now() + 120000; Date.now() < end && !(await readFile(log, "utf8"));) await new Promise((r) => setTimeout(r, 100));
  first.kill("SIGKILL");
  const parts = [];
  const { body } = await api.compare({ header: api.token, search: new URLSearchParams({ id: "c", path: "/", role: "guest" }), graph, onPart: (part) => parts.push(part) });
  assert.ok(parts.some((part) => /Old/.test(part.before?.html ?? "")), "Before came in, and was shown");
  assert.equal(LATE_ONE, "This version took too long to open, so the garden stopped.");
  assert.deepEqual({ before: body.before, after: body.after, boxes: body.boxes }, { before: { shown: true }, after: { reason: LATE_ONE, retry: true }, boxes: null }, "the page keeps Before, and After says why");
  assert.deepEqual(await made.left(), [], "no version left running");
  assert.deepEqual(api.comparisons.pages, {}, "not remembered as one with no before and after");
});

test("closing settles once what was under way has ended, with no version left running", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const out = await tempFolder(t, "closing", {}), graph = { roles: [{ name: "guest" }], nodes: pagesFor("guest", "/", "/orders") };
  // Its own waits don't keep a process alive: a host's server does
  const alive = setInterval(() => {}, 1000);
  t.after(() => clearInterval(alive));
  let kept = null;
  const some = new Promise((go) => { kept = go; });
  const log = createWorkLog(), api = createVisualHistory({ repo, out, log: { ...log, count: (name) => { if (name === "pages kept") kept(); } }, history: async () => ({ changes: [entry] }) });
  const ended = [];
  const ahead = api.prefetch({ graph, changes: [entry], role: "guest", full: true }).then(() => ended.push("ahead"));
  const opening = api.compare({ header: api.token, search: new URLSearchParams({ id: "c", path: "/account", role: "guest" }), graph }).then(() => {}, () => {}).then(() => ended.push("opened"));
  await some;
  const closing = api.close();
  assert.equal(api.close(), closing, "asked twice, the same end");
  await closing;
  await Promise.all([ahead, opening]);
  assert.deepEqual(ended.sort(), ["ahead", "opened"]);
  assert.deepEqual(await readdir(join(out, "worktrees")), []);
  assert.ok(!existsSync(join(out, "compare", "index.lock")));
  assert.equal(api.comparisons.going, false);
  // Closed: nothing starts again
  await api.prefetch({ graph, changes: [entry], role: "guest", full: true });
  assert.equal(api.comparisons.going, false);
});

test("a process that doesn't hold the app's lock compares nothing beforehand, and still opens what is asked for", async (t) => {
  const { entry, out, api, open } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const { spawn } = await import("node:child_process"), { mkdir } = await import("node:fs/promises");
  const other = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  t.after(() => other.kill());
  await mkdir(join(out, "compare"), { recursive: true });
  await writeFile(join(out, "compare", "index.lock"), String(other.pid));
  await api.prefetch({ graph: { roles: [{ name: "guest" }], nodes: pagesFor("guest", "/") }, changes: [entry], role: "guest", full: true });
  assert.deepEqual(api.comparisons, { going: false, pages: {}, why: {}, asOpened: true, words: {}, rules: {} }, "nothing on its way: a page is compared as it is opened");
  assert.equal(await readFile(join(out, "compare", "index.lock"), "utf8"), String(other.pid), "the other's lock stays");
  assert.match((await open("/", "guest")).after.html ?? "", /New/);
});

test("a lock left by a garden that ended, its process number since given to another process, is taken", { skip: process.platform === "win32" }, async (t) => {
  const { entry, out, api } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const { mkdir, utimes } = await import("node:fs/promises");
  const other = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  t.after(() => other.kill());
  await mkdir(join(out, "compare"), { recursive: true });
  const lock = join(out, "compare", "index.lock"), then = new Date(Date.now() - 3600_000);
  await writeFile(lock, String(other.pid));
  // Written an hour before the process of that number began
  await utimes(lock, then, then);
  await api.prefetch({ graph: { roles: [{ name: "guest" }], nodes: pagesFor("guest", "/") }, changes: [entry], role: "guest", full: true });
  assert.equal(api.comparisons.asOpened, undefined, "compared beforehand, here");
  assert.deepEqual(Object.keys(api.comparisons.pages), [entry.id]);
  assert.ok(!existsSync(lock), "and the lock is given back");
});
