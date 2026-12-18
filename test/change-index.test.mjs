// The newest changes compared before anybody opens them, and a comparison
// made as it is opened (src/visual-history.mjs): which are picked, how often
// each page is opened, that it is the same each time, and that each ends
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { LATE, PREFETCH, createVisualHistory } from "../src/visual-history.mjs";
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
const until = async (met) => { for (let left = 300; !await met(); left--) { assert.ok(left, "in time"); await new Promise((r) => setTimeout(r, 100)); } };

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

// A dev server that never opens, and says each time it was started
const stuck = (log) => `#!/usr/bin/env node\nrequire("node:fs").appendFileSync(${JSON.stringify(log)}, "start\\n");\nsetInterval(() => {}, 1000);\n`;

test("a version that never opens ends at the deadline, before and on demand: said so with Try again, nothing left running, and not tried again by itself", async (t) => {
  const log = join(await tempFolder(t, "stuck", {}), "log");
  await writeFile(log, "");
  const made = await site(t, { "src/main.js": main("Old", false), "node_modules/.bin/vite": stuck(log) }, { "src/main.js": main("New", false) }, () => ({ compareMs: 6000 }));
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
  await api.prefetch({ graph, changes: [entry], role: "guest", full: true });
  assert.ok(Date.now() - asked < 20000, "it ended");
  assert.deepEqual(api.comparisons, { going: false, pages: {}, why: {}, words: {}, rules: {} }, "no state: the page keeps its button");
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

test("a change in the newest few is looked up without waiting; a prompt's, or an older one, in the whole history, under the deadline", async (t) => {
  let whole = () => new Promise(() => {}), awaited = 0, head = [];
  const made = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) },
    () => ({ compareMs: 60000, history: () => { awaited++; return whole(); }, soFar: () => ({ changes: head, full: false }) }));
  const { open, entry, api } = made;
  // A commit among the newest: the history still being read is never waited for
  head = [entry];
  assert.match((await open("/", "guest")).after.html ?? "", /New/);
  assert.equal(awaited, 0);
  // A prompt's change there has no recipe to trust: the whole history has it
  head = [{ ...entry, recipe: { cannot: "Not read yet" } }];
  whole = async () => ({ changes: [entry] });
  assert.match((await open("/orders", "guest")).after.html ?? "", /New/);
  assert.equal(awaited, 1);
  // One older than the newest few
  head = [];
  assert.match((await open("/", "guest")).after.html ?? "", /New/);
  assert.equal(awaited, 2);
  // The whole history in hand: nothing else is asked, and one not in it isn't there
  made.entry.id = "other";
  head = [entry];
  const soFarFull = createVisualHistory({ repo: made.repo, out: made.out, history: () => { awaited++; return new Promise(() => {}); }, soFar: () => ({ changes: head, full: true }) });
  t.after(() => soFarFull.close());
  assert.equal((await soFarFull.compare({ header: soFarFull.token, search: new URLSearchParams({ id: "c", path: "/", role: "guest" }), graph: { nodes: [], roles: [] } })).status, 404);
  assert.equal(awaited, 2);
  await api.close();
});

test("a history that never answers ends the comparison at its deadline too", async (t) => {
  const alive = setInterval(() => {}, 1000);
  t.after(() => clearInterval(alive));
  const { open } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) }, () => ({ compareMs: 300, history: () => new Promise(() => {}) }));
  const asked = Date.now(), { before, after } = await open("/", "guest");
  assert.deepEqual([before, after], [{ reason: LATE, retry: true }, { reason: LATE, retry: true }]);
  assert.ok(Date.now() - asked < 3000);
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

test("the folder is cleared with every comparison stopped and its servers ended, and what is asked for next is taken again", async (t) => {
  const { entry, repo } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const out = await tempFolder(t, "ahead-clear", {}), graph = { roles: [{ name: "guest" }], nodes: pagesFor("guest", "/", "/orders") };
  // Its own waits don't keep a process alive: a host's server does
  const alive = setInterval(() => {}, 1000);
  t.after(() => clearInterval(alive));
  let taken = () => {};
  const some = new Promise((done) => { taken = done; });
  const log = createWorkLog(), api = createVisualHistory({ repo, out, log: { ...log, count: (name) => { if (name === "pages kept") taken(); } }, history: async () => ({ changes: [entry] }) });
  t.after(() => api.close());
  const ask = () => api.prefetch({ graph, changes: [entry], role: "guest", full: true });
  const ahead = ask(), opening = api.compare({ header: api.token, search: new URLSearchParams({ id: "c", path: "/orders", role: "guest" }), graph }).catch(() => {});
  await some;
  await api.clearWith(async () => {
    assert.deepEqual(await readdir(join(out, "worktrees")), [], "no version left running");
    // Asked for while it is cleared: not begun
    await ask();
    await rm(out, { recursive: true });
  });
  await Promise.all([ahead, opening]);
  assert.ok(!existsSync(out), "nothing is written after it");
  assert.deepEqual(api.comparisons, { going: false, pages: {}, why: {}, words: {}, rules: {} }, "what it had found is forgotten");
  await ask();
  assert.equal((await readdir(join(out, "compare", "captures"))).length, 4);
  assert.deepEqual(api.comparisons.pages, { c: { guest: { "/": "ready", "/orders": "ready" } } });
  const { body } = await api.compare({ header: api.token, search: new URLSearchParams({ id: "c", path: "/orders", role: "guest" }), graph });
  assert.match(body.after.html, /New<\/h1>/);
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

// An entrance as an animation library has it: the browser fades, and the
// style it ends on is drawn on the next frame, unless the page's timer says
// that moment has been drawn already
const entering = `document.body.innerHTML = Array.from({ length: 60 }, (_, i) => '<p style="opacity:0">' + i + "</p>").join("") + "<i></i>";
(async () => {
  for (const p of document.querySelectorAll("p")) {
    let drawnAt = -1, opacity = 0;
    const draw = () => { const now = performance.now(); if (drawnAt < now) { drawnAt = now; requestAnimationFrame(() => { p.style.opacity = opacity; }); } };
    await new Promise(requestAnimationFrame);
    drawnAt = performance.now();
    const a = p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 10, fill: "both" });
    a.onfinish = () => { opacity = 1; draw(); a.cancel(); };
    a.finish();
  }
})();
document.querySelector("i").textContent = [new Date().toISOString(), Date.now(), new Intl.DateTimeFormat("en", { timeZone: "UTC" }).format(), Date().slice(11, 15), new Date(0).getTime()].join(" ");`;
test("a page is frozen once what comes in has come in, whenever it is looked at, on its change's date", async (t) => {
  const { open } = await site(t, { "src/main.js": entering }, { "src/main.js": `${entering}\n` });
  const { before, after, boxes } = await open("/", "guest");
  assert.ok(before.html, before.reason);
  assert.doesNotMatch(before.html, /[;{]opacity:0/);
  assert.match(before.html, />2026-01-01T12:00:00\.000Z 1767268800000 1\/1\/2026 2026 0</);
  assert.equal(after.html, before.html);
  assert.deepEqual(boxes, []);
});

// Each page of its own file, and a server that says what it was asked for
const routed = 'const name = location.pathname.slice(1) || "home";\nconst { text } = await import("/src/" + name + ".js");\ndocument.body.innerHTML = "<h1>" + text + "</h1>";';
const words = (text) => `export const text = ${JSON.stringify(text)};`;
// steps: the app at each commit. run(): its changes compared beforehand in
// Visitor's journey, newest first, as many as there are (never more than five)
async function history(t, steps, more = {}) {
  const asked = join(await tempFolder(t, "asked", {}), "log");
  const vite = VITE.replace("createServer((req, res) => {", `createServer((req, res) => {\n  require("node:fs").appendFileSync(${JSON.stringify(asked)}, req.url + "\\n");`)
    .replace("const port", `const { mkdirSync, existsSync } = require("node:fs");\nrequire("node:fs").appendFileSync(${JSON.stringify(asked)}, (existsSync("node_modules/.vite/ready") ? "warm" : "cold") + "\\n");\nmkdirSync("node_modules/.vite/ready", { recursive: true });\nconst port`);
  const { repo } = await site(t, { ...steps[0], "node_modules/.bin/vite": vite }, steps[1]);
  const git = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
  for (const step of steps.slice(2)) {
    for (const [file, text] of Object.entries(step)) await writeFile(join(repo, file), text);
    git("add", "."); git("commit", "-qm", "Next");
  }
  const commits = git("rev-list", "HEAD").split("\n").slice(0, -1);
  const changes = commits.map((commit, i) => ({ id: `c${i}`, at: `2026-01-${20 - i}T00:00:00Z`, recipe: { commit }, byPage: { "/": [], "/orders": [] } }));
  const graph = { roles: [{ name: "guest" }], nodes: pagesFor("guest", "/", "/orders") };
  const run = async (options = {}) => {
    const out = await tempFolder(t, "history-out", {});
    await writeFile(asked, "");
    const api = createVisualHistory({ repo, out, history: async () => ({ changes }), ...more, ...options });
    t.after(() => api.close());
    await api.prefetch({ graph, changes, role: "guest", full: true });
    const read = async () => (await readFile(asked, "utf8")).split("\n").filter(Boolean);
    const open = async (id, path) => (await api.compare({ header: api.token, search: new URLSearchParams({ id, path, role: "guest" }), graph })).body;
    return { api, out, open, read, asked: await read() };
  };
  return { run, repo };
}
const pagesAsked = (asked) => asked.filter((url) => /^\/src\/(?:home|orders)\.js$/.test(url)).length;
const startsOf = (asked) => asked.filter((line) => /^(?:cold|warm)$/.test(line));

test("a page whose files are the same in another version isn't opened again, and one whose files changed is", async (t) => {
  const { run } = await history(t, [
    { "src/main.js": routed, "src/home.js": words("Home 1"), "src/orders.js": words("Orders 1") },
    { "src/home.js": words("Home 2") }, { "src/home.js": words("Home 3") }, { "README.md": "Words" },
  ]);
  const { open, asked, read } = await run();
  // Three homes and one Orders, for eight sides of each that differ in none
  assert.equal(pagesAsked(asked), 4, asked.join(" "));
  const said = async (id, path) => { const { before, after, boxes } = await open(id, path); return [before, after].map((s) => /<h1[^>]*>([^<]*)/.exec(s.html)?.[1] ?? s.reason).concat(boxes.length > 0); };
  assert.deepEqual(await said("c0", "/"), ["Home 3", "Home 3", false]);
  assert.deepEqual(await said("c1", "/"), ["Home 2", "Home 3", true]);
  assert.deepEqual(await said("c2", "/"), ["Home 1", "Home 2", true]);
  assert.deepEqual(await said("c2", "/orders"), ["Orders 1", "Orders 1", false]);
  assert.equal(pagesAsked(await read()), 4, "and opened from what was kept");
});

test("a file the page asked for and didn't find is looked for in the other version", async (t) => {
  const { run } = await history(t, [
    { "src/main.js": 'document.body.textContent = await import("/src/extra.js").then((m) => m.text, () => "None");' }, { "src/extra.js": words("Extra") },
  ]);
  const { before, after } = await (await run()).open("c0", "/");
  assert.match(before.html, /None/);
  assert.match(after.html, /Extra/);
});

test("a config that looks at the commit has every version opened, and a style file counts for every page with styles", async (t) => {
  const start = { "src/main.js": routed, "src/home.js": words("Home"), "src/orders.js": words("Orders") };
  const commit = await (await history(t, [{ ...start, "vite.config.js": 'import { execSync } from "node:child_process";' }, { "README.md": "Words" }])).run();
  assert.equal(pagesAsked(commit.asked), 4);
  const styled = await (await history(t, [{ ...start, "src/main.js": `${routed}\nawait fetch("/src/app.css");`, "src/app.css": '@import "./parts.css";', "src/parts.css": "p{}" }, { "src/parts.css": "b{}" }])).run();
  assert.equal(pagesAsked(styled.asked), 4);
});

test("one version runs at a time, each with the packages Vite prepared for the one before, which are gone once it ends", async (t) => {
  const { run } = await history(t, [{ "src/main.js": words("1") + "document.body.textContent = 1;" }, { "src/main.js": "document.body.textContent = 2;" }, { "src/main.js": "document.body.textContent = 3;" }]);
  const { out, asked } = await run();
  assert.deepEqual(startsOf(asked), ["cold", "warm", "warm"], "three versions for two changes, in one place");
  assert.ok(!(await readdir(out)).includes("prepared"));
});

test("a change one of whose versions can't be opened here is never started, and says why it has no before and after", async (t) => {
  const pkg = (n) => JSON.stringify({ scripts: { dev: "vite" }, devDependencies: { vite: String(n) } }), lock = (n) => `{"lockfileVersion":3,"n":${n}}`, page = (n) => `document.body.textContent = ${n};`;
  // The packages change in the second step: the first ran with others
  const { run } = await history(t, [
    { "src/main.js": page(1), "package.json": pkg(4), "package-lock.json": lock(4) },
    { "src/main.js": page(2), "package.json": pkg(5), "package-lock.json": lock(5) }, { "src/main.js": page(3) },
  ]);
  const { api, asked, open } = await run({ packages: null });
  assert.equal(startsOf(asked).length, 2, "the two versions of the newest change");
  assert.deepEqual(api.comparisons.pages, { c0: { guest: { "/": "ready", "/orders": "ready" } }, c1: { guest: { "/": "none", "/orders": "none" } } });
  const why = "This revision uses different dependencies.";
  assert.deepEqual(api.comparisons.why, { c1: { guest: { "/": why, "/orders": why } } });
  // Opened all the same (an address kept), it says why, with the side that opens
  const { before, after } = await open("c1", "/");
  assert.deepEqual(before, { reason: why });
  assert.ok(after.html);
});

test("nothing is installed for a change compared beforehand: it keeps its button, and opening it installs", async (t) => {
  const step = (n, pkg) => ({ "src/main.js": `await import("/src/n${n}.js").catch(() => {}); document.body.textContent = ${n};`, "package.json": JSON.stringify({ scripts: { dev: "vite" }, devDependencies: { vite: String(pkg) } }), "package-lock.json": `{"lockfileVersion":3,"n":${pkg}}` });
  // The two before the last ran with others than those installed
  const { run, repo } = await history(t, [step(1, 5), step(2, 5), step(3, 6), step(4, 7), step(5, 5)]);
  const taken = [];
  const packages = {
    async take(from) { taken.push(from); return { modules: join(repo, "node_modules"), release: async () => {} }; },
    clear: async () => {},
  };
  const { api, asked, open } = await run({ packages });
  assert.equal(taken.length, 0);
  // Only the oldest change has both versions on the packages here
  assert.deepEqual(api.comparisons.pages, { c3: { guest: { "/": "ready", "/orders": "ready" } } });
  assert.deepEqual(asked.filter((url) => /^\/src\/n\d/.test(url)).map((url) => url[6]).filter((n, i, all) => all.indexOf(n) === i).sort(), ["1", "2"]);
  const { before, after } = await open("c0", "/");
  assert.equal(taken.length, 1, "the one version of it that needs its own");
  assert.ok(before.html && after.html);
  assert.equal(api.comparisons.pages.c0.guest["/"], "ready");
});
