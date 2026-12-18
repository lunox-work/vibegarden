// The newest changes compared before anybody opens them
// (src/visual-history.mjs): which are picked, when it waits and ends, that it
// is the same each time, and what it says of each. A comparison made as it is
// opened, and what a version can't do, are test/change-versions.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { LATE, LATE_ONE, PREFETCH, createVisualHistory } from "../src/visual-history.mjs";
import { main, site, VITE } from "./fixtures/change-site.mjs";
import { tempFolder } from "./fixtures/folder.mjs";
import { createWorkLog } from "../src/work-log.mjs";

// Ids and figures that come out otherwise each time, as a framework's own do,
// a slide that may or may not have come round, and a shape that never rests
const restless = (heading) => `const id = ":r" + Math.floor(performance.timeOrigin % 1e6).toString(36) + ":";
document.body.innerHTML = '<label for="' + id + '">${heading}</label><input id="' + id + '"><p>' + Math.random() + " " + Date.now() + '</p><i>Slide 1</i>';
setInterval(() => { document.querySelector("i").textContent += "+"; }, 1000);
const blob = document.body.appendChild(document.createElement("b"));
blob.style.color = "red";
(function pulse(now) { blob.style.transform = "scale(" + (1 + Math.sin(now / 500) / 5) + ")"; requestAnimationFrame(pulse); })(0);
`;
async function filesOf(dir) {
  const all = {};
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) if (entry.isFile()) {
    const file = join(entry.parentPath, entry.name);
    all[file.slice(dir.length + 1)] = (await readFile(file)).toString("base64");
  }
  return all;
}

const pagesFor = (role, ...paths) => paths.map((path) => ({ type: "page", role, path }));
// A page as the tree has it once the journey's pictures are in: opened, sent
// elsewhere, or never opened
const seen = (role, path, url = path) => ({ type: "page", role, path, status: "observed", reason: null, evidence: [{ kind: "browser", url: `http://localhost:5173${url}` }] });
const sent = (role, path, to) => ({ type: "page", role, path, status: "blocked", reason: `Went to ${to} instead`, evidence: [] });
const unseen = (role, path) => ({ type: "page", role, path, status: "source-only", reason: null, evidence: [] });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

test("the newest changes are compared before they are opened, the same each time, and a later garden starts from what was kept", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": restless("Old") }, { "src/main.js": restless("New") });
  const said = [];
  const graph = { roles: [{ name: "guest" }, { name: "member" }], nodes: ["guest", "member"].flatMap((role) => pagesFor(role, "/", "/account", "/orders")) };
  const log = createWorkLog();
  const garden = (out) => {
    const api = createVisualHistory({ repo, out, log, history: async () => ({ changes: [entry] }), push: () => said.push(structuredClone(api.comparisons)) });
    t.after(() => api.close());
    return api;
  };
  const outs = [await tempFolder(t, "ahead-a", {}), await tempFolder(t, "ahead-b", {})];
  for (const out of outs) {
    const api = garden(out);
    await api.prefetch({ graph, changes: [entry], role: "guest", full: true });
    assert.equal(api.comparisons.going, false);
    assert.deepEqual(await readdir(join(out, "worktrees")), []);
    assert.ok(!existsSync(join(out, "compare", "index.lock")), "the lock is given back");
  }
  // The Dev panel hears of it, each version with its pages, and every row ended
  const { rows, status } = log.view();
  assert.equal(status, "The newest changes are compared. Any other is compared when it is opened.");
  assert.ok(rows.length && rows.every((r) => r.end !== null));
  // Visitor's journey alone: the other's pages are compared as they are opened
  assert.deepEqual(said.at(-1).pages, { c: { guest: { "/": "ready", "/account": "ready", "/orders": "ready" } } });
  assert.deepEqual(said.at(-1).why, {});
  assert.deepEqual(said.at(-1).prefetch, { c: { state: "done", why: null } }, "and how the change came out");
  assert.equal(said.at(-1).whole, undefined);
  // And what changed, once for the pages that say the same
  assert.deepEqual(said.at(-1).words.c.lines, [{ name: "Page", text: "“Old” → “New”" }]);
  assert.deepEqual(said.at(-1).words.c.at.guest["/orders"], [0]);
  assert.deepEqual(said[0], { going: true, pages: {}, why: {}, words: {}, rules: {} }, "nothing is ready before it is kept and outlined");
  assert.equal(said.at(-1).going, false);
  const [first, second] = await Promise.all(outs.map((out) => filesOf(join(out, "compare"))));
  assert.equal(Object.keys(first).filter((f) => f.startsWith("captures/")).length, 6);
  assert.deepEqual(Object.keys(second).sort(), Object.keys(first).sort());
  assert.deepEqual(second, first);

  // Nothing is left to take, so it opens with no version started
  const later = garden(outs[0]), asked = Date.now();
  const { body } = await later.compare({ header: later.token, search: new URLSearchParams({ id: "c", path: "/orders", role: "guest" }), graph });
  assert.ok(Date.now() - asked < 1000, "opened from what was kept");
  assert.match(body.before.html, /Old<\/label>/);
  assert.match(body.after.html, /New<\/label>/);
  assert.match(body.after.html, /<i [^>]*>Slide 1<\/i>/);
  assert.doesNotMatch(body.after.html, /[^-]transform:matrix/, "the shape is laid at rest");
  assert.ok(body.boxes.length);
  // And one opened is said to every open page as well
  assert.deepEqual(later.comparisons.pages, { c: { guest: { "/orders": "ready" } } });
});

test("five are picked: the newest with a version to open and a page of the journey, a prompt's only from the whole history", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const out = await tempFolder(t, "ahead-picked", {}), said = [];
  const commits = Array.from({ length: 7 }, (_, i) => ({ ...entry, id: `c${i}`, byPage: { "/": [] } }));
  // A prompt's change, the same files before and after; one on a page no journey has; one on a signed-in user's alone
  const prompt = { ...entry, id: "prompt", recipe: { base: entry.recipe.commit, before: {}, files: {} }, byPage: { "/": [] } };
  const nowhere = { ...entry, id: "nowhere", byPage: { "/nowhere": [], "src/app.css": [] } }, theirs = { ...entry, id: "theirs", byPage: { "/account": [] } };
  const changes = [prompt, nowhere, theirs, ...commits];
  const graph = { roles: [{ name: "guest" }, { name: "member" }], nodes: [...pagesFor("guest", "/"), ...pagesFor("member", "/", "/account")] };
  let leafed = false;
  const api = createVisualHistory({ repo, out, history: async () => ({ changes }), ready: () => leafed, push: () => said.push(structuredClone(api.comparisons)) });
  t.after(() => api.close());
  const ids = () => Object.keys(api.comparisons.pages).sort();
  // Visitor's pictures aren't in: nothing at all
  await api.prefetch({ graph, changes, role: "guest", full: false });
  assert.deepEqual([ids(), said, existsSync(join(out, "compare"))], [[], [], false]);
  leafed = true;
  await api.prefetch({ graph, changes, role: "guest", full: false });
  assert.equal(PREFETCH, 5);
  assert.deepEqual(ids(), ["c0", "c1", "c2", "c3", "c4"]);
  assert.deepEqual([said[0].going, said.at(-1).going, api.comparisons.going], [true, false, false]);
  // The whole history is in: its prompt is first, and the oldest of the five isn't looked at again
  await api.prefetch({ graph, changes, role: "guest", full: true });
  assert.deepEqual(ids(), ["c0", "c1", "c2", "c3", "c4", "prompt"]);
  assert.equal(api.comparisons.pages.prompt.guest["/"], "same");
  // A journey the tree doesn't have: the first in order
  await api.prefetch({ graph, changes: [nowhere, theirs, commits[6]], role: "admin", full: true });
  assert.deepEqual(ids(), ["c0", "c1", "c2", "c3", "c4", "c6", "prompt"]);
  await api.prefetch({ graph, changes: [theirs], role: "member", full: true });
  assert.deepEqual(Object.keys(api.comparisons.pages.theirs), ["member"]);
});

test("a signed-in journey the person asked a copy for is compared beforehand too, after Visitor's, on the pages its demo login opened", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const out = await tempFolder(t, "ahead-signed-in", {});
  // Member's /account opened with a demo login (pending, with its sketch);
  // /orders never opened, so no change on it alone is picked
  const sketched = (path) => ({ type: "page", role: "member", path, status: "pending", reason: null, evidence: [], sketch: { screenshot: "shots/s.jpg", at: "2026-01-01T00:00:00.000Z" } });
  const graph = { roles: [{ name: "guest" }, { name: "member" }], nodes: [...pagesFor("guest", "/"), sketched("/account"), unseen("member", "/orders")] };
  const mine = { ...entry, id: "mine", byPage: { "/account": [] } }, never = { ...entry, id: "never", byPage: { "/orders": [] } };
  let asked = [];
  const api = createVisualHistory({ repo, out, history: async () => ({ changes: [mine, never] }), signedInAhead: () => asked, ways: () => [] });
  t.after(() => api.close());
  await api.prefetch({ graph, changes: [mine, never], role: "guest", full: true });
  assert.deepEqual(api.comparisons.pages, {}, "not unasked: Visitor has no page of these changes");
  asked = ["member"];
  await api.prefetch({ graph, changes: [mine, never], role: "guest", full: true });
  assert.deepEqual(Object.keys(api.comparisons.pages), ["mine"]);
  assert.deepEqual(Object.keys(api.comparisons.pages.mine), ["member"]);
  assert.deepEqual(api.comparisons.prefetch, { mine: { state: "done", why: null } });
});

test("asked again while it runs, it goes on with the new list after the change in hand", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const out = await tempFolder(t, "ahead-again", {}), graph = { roles: [{ name: "guest" }], nodes: pagesFor("guest", "/", "/orders") };
  const one = (id, path) => ({ ...entry, id, byPage: { [path]: [] } }), first = [one("a0", "/"), one("a1", "/"), one("a2", "/")], second = [one("b0", "/orders")];
  let again = null;
  const log = createWorkLog(), api = createVisualHistory({ repo, out, history: async () => ({ changes: first }), log: { ...log, count: (name) => { if (name === "pages kept") again ??= api.prefetch({ graph, changes: second, role: "guest", full: true }); } } });
  t.after(() => api.close());
  await api.prefetch({ graph, changes: first, role: "guest", full: true });
  await again;
  assert.deepEqual(Object.keys(api.comparisons.pages).sort(), ["a0", "b0"]);
  assert.equal(api.comparisons.going, false);
});


test("only a change with a page Visitor’s browser opened at an address is picked, and a page with none says why: sent elsewhere, or no address", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const out = await tempFolder(t, "ahead-opened", {});
  const one = (id, ...paths) => ({ ...entry, id, byPage: Object.fromEntries(paths.map((path) => [path, []])) });
  // Sent to sign in at a page and at a pattern; a pattern nobody opened; a page still pending
  const changes = [one("shut", "/account"), one("lost", "/items/:id"), one("pending", "/orders"), one("mixed", "/", "/account", "/items/:id", "/notes/:id", "/orders", "/posts/:slug")];
  const graph = {
    roles: [{ name: "guest" }, { name: "member" }],
    nodes: [seen("guest", "/"), sent("guest", "/account", "/login"), sent("guest", "/items/:id", "/login"), unseen("guest", "/notes/:id"), unseen("guest", "/orders"), seen("guest", "/posts/:slug", "/posts/first"),
      seen("member", "/"), seen("member", "/account"), sent("member", "/items/:id", "/plans")],
  };
  const lines = [], error = console.error, was = process.env.VIBEGARDEN_DEBUG;
  process.env.VIBEGARDEN_DEBUG = "1";
  console.error = (...values) => lines.push(values.join(" "));
  t.after(() => { console.error = error; if (was === undefined) delete process.env.VIBEGARDEN_DEBUG; else process.env.VIBEGARDEN_DEBUG = was; });
  const api = createVisualHistory({ repo, out, history: async () => ({ changes }) });
  t.after(() => api.close());
  await api.prefetch({ graph, changes, role: "guest", full: true });
  console.error = error;
  const away = "Visitors are sent to /login, so there is no before and after for Visitor.";
  // The pages it opened are compared; the two with no address say why with no version started; the rest keep their button
  assert.deepEqual(api.comparisons.pages, { mixed: { guest: { "/": "ready", "/items/:id": "none", "/notes/:id": "none", "/posts/:slug": "ready" } } });
  assert.deepEqual(api.comparisons.why, { mixed: { guest: { "/items/:id": away, "/notes/:id": "The browser has no concrete address for this page." } } });
  assert.deepEqual(api.comparisons.prefetch, { mixed: { state: "done", why: null } });
  assert.equal(api.comparisons.whole, undefined, "nothing here is about a version");
  // Each step is said with VIBEGARDEN_DEBUG
  const told = lines.filter((line) => line.startsWith("[vibegarden] compare: prefetch:")).join("\n");
  assert.match(told, /as guest, 2 of 6 pages opened at an address; picked 1 of 4 changes \(mixed\); 3 passed over with no page the browser opened/);
  assert.match(told, /mixed “[^”]*” as guest: 4 pages, [\d.]+ s, done/);
  // Opened all the same, each says the same, in the journey asked of
  const open = async (id, path, role) => (await api.compare({ header: api.token, search: new URLSearchParams({ id, path, role }), graph })).body;
  assert.deepEqual((await open("lost", "/items/:id", "guest")).before, { reason: away });
  assert.deepEqual((await open("lost", "/items/:id", "member")).after, { reason: "Members are sent to /plans, so there is no before and after for Member." });
  assert.equal(api.comparisons.why.lost.guest["/items/:id"], away);
});

test("the newest change is compared once Visitor’s pictures are in; the others wait while any journey’s pictures are taken or owed, all of them while the app isn’t answering, and it goes on by itself where that never ends", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const graph = { roles: [{ name: "guest" }, { name: "member" }], nodes: [seen("guest", "/"), unseen("member", "/")] }, change = { ...entry, byPage: { "/": [] } }, older = { ...change, id: "d1" };
  // Its own waits don't keep a process alive: a host's server does
  const alive = setInterval(() => {}, 1000);
  t.after(() => clearInterval(alive));
  let taking = true, gone = true;
  const said = [], api = createVisualHistory({ repo, out: await tempFolder(t, "ahead-lanes", {}), history: async () => ({ changes: [change, older] }), busy: () => taking, away: () => gone, push: () => said.push(structuredClone(api.comparisons)) });
  t.after(() => api.close());
  const run = api.prefetch({ graph, changes: [change, older], role: "guest", full: true });
  await pause(1500);
  assert.deepEqual([said, api.comparisons.going], [[], false], "the app isn’t answering: nothing is begun, and nothing is said to be going");
  // A comparison somebody opens doesn't wait for them
  const { body } = await api.compare({ header: api.token, search: new URLSearchParams({ id: "c", path: "/", role: "guest" }), graph });
  assert.match(body.after.html ?? body.after.reason, /New/);
  assert.equal(api.comparisons.prefetch, undefined);
  // The app answers, a journey's pictures still being taken: the newest alone
  gone = false;
  for (const end = Date.now() + 60000; Date.now() < end && !api.comparisons.prefetch?.c;) await pause(50);
  assert.deepEqual(api.comparisons.prefetch, { c: { state: "done", why: null } });
  await pause(800);
  assert.deepEqual([api.comparisons.going, Object.keys(api.comparisons.prefetch)], [true, ["c"]], "the next waits for the pictures");
  taking = false;
  await run;
  assert.deepEqual([said.some((now) => now.going), api.comparisons.going, api.comparisons.prefetch], [true, false, { c: { state: "done", why: null }, d1: { state: "done", why: null } }]);
  // Pictures that never end, an app that never answers: after its wait it goes on
  for (const [name, never] of [["on", { busy: () => true }], ["away", { away: () => true }]]) {
    const late = createVisualHistory({ repo, out: await tempFolder(t, `ahead-lanes-${name}`, {}), history: async () => ({ changes: [change, older] }), ...never, lanesMs: 400 });
    t.after(() => late.close());
    await late.prefetch({ graph, changes: [change, older], role: "guest", full: true });
    assert.deepEqual(late.comparisons.pages, { c: { guest: { "/": "ready" } }, d1: { guest: { "/": "ready" } } });
  }
});

// A dev server that never opens, and says each time it was started
const stuck = (log) => `#!/usr/bin/env node\nrequire("node:fs").appendFileSync(${JSON.stringify(log)}, "start\\n");\nsetInterval(() => {}, 1000);\n`;

test("a version that never opens ends at the deadline, before and on demand: said so with Try again, nothing left running, not tried again by itself, and the changes after it are left for when they are opened", async (t) => {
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
  // Three of the newest: the two after it would wait as long
  await api.prefetch({ graph, changes: [entry, { ...entry, id: "d1" }, { ...entry, id: "d2" }], role: "guest", full: true });
  assert.ok(Date.now() - asked < 20000, "it ended");
  assert.deepEqual(api.comparisons, { going: false, pages: {}, why: {}, prefetch: { c: { state: "late", why: LATE } }, words: {}, rules: {} }, "no state: the page keeps its button, and it says why it wasn’t compared");
  assert.equal(work.view().status, "A change took too long to compare, so the garden stopped. Any other is compared when it is opened.");
  assert.deepEqual(await left(), []);
  const begun = await starts();
  assert.ok(begun <= 1, "one version at a time");
  await api.prefetch({ graph, changes: [entry], role: "guest", full: true });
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
  assert.deepEqual(api.comparisons, { going: false, pages: {}, why: {}, words: {}, rules: {} });
  assert.equal(await readFile(join(out, "compare", "index.lock"), "utf8"), String(other.pid), "the other's lock stays");
  assert.match((await open("/", "guest")).after.html ?? "", /New/);
});
