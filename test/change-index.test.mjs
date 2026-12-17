// Every page of every change before and after, taken in the background
// (src/visual-history.mjs): in what order, how often each is opened, and that it
// is the same each time
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { createVisualHistory } from "../src/visual-history.mjs";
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

test("the index takes every page of every change before it is opened, the same each time, and a later garden starts from it", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": restless("Old") }, { "src/main.js": restless("New") });
  const said = [];
  const graph = { roles: [{ name: "guest" }, { name: "member" }], nodes: ["guest", "member"].flatMap((role) => ["/", "/account", "/orders"].map((path) => ({ type: "page", role, path }))) };
  const log = createWorkLog();
  const garden = (out, push) => {
    const api = createVisualHistory({ repo, out, log, history: async () => ({ changes: [entry] }), push: () => { push?.(api.indexing); said.push(structuredClone(api.comparisons)); } });
    t.after(() => api.close());
    return api;
  };
  const outs = [await tempFolder(t, "index-a", {}), await tempFolder(t, "index-b", {})], told = [];
  for (const out of outs) {
    const api = garden(out, (at) => told.push(at));
    await api.index(graph);
    assert.equal(api.indexing, null);
    assert.deepEqual(await readdir(join(out, "worktrees")), []);
  }
  assert.deepEqual(told[0], { done: 0, total: 6 });
  // The Dev panel hears of each version with its pages, and of the outlines
  const { rows, status } = log.view(), versions = rows.filter((r) => r.label.startsWith("version "));
  assert.equal(status, "All 6 comparisons are done.");
  assert.equal(versions.length, 4);
  for (const v of versions) {
    assert.equal(v.rows.length, 6, "three pages for each of two users");
    assert.ok(["starting its dev server", "its pages"].every((name) => v.phases.some((p) => p.name === name)));
  }
  assert.ok(rows.some((r) => r.label.startsWith("outlines ") && /area/.test(r.detail)));
  assert.ok(rows.every((r) => r.end !== null));
  const all = { "/": "ready", "/account": "ready", "/orders": "ready" };
  assert.deepEqual(said.at(-1).pages, { c: { guest: all, member: all } });
  // And what changed, once for the pages that say the same
  assert.deepEqual(said.at(-1).words.c.lines, [{ name: "Page", text: "“Old” → “New”" }]);
  assert.deepEqual(said.at(-1).words.c.at.guest["/orders"], [0]);
  assert.deepEqual(said[0], { going: true, pages: {}, words: {}, rules: {} }, "nothing is ready before it is kept and outlined");
  const [first, second] = await Promise.all(outs.map((out) => filesOf(join(out, "compare"))));
  assert.equal(Object.keys(first).filter((f) => f.startsWith("captures/")).length, 12);
  assert.deepEqual(Object.keys(second).sort(), Object.keys(first).sort());
  assert.deepEqual(second, first);

  // Nothing is left to take, so it opens with no version started
  const later = garden(outs[0]), asked = Date.now();
  const { body } = await later.compare({ header: later.token, search: new URLSearchParams({ id: "c", path: "/orders", role: "member" }), graph });
  assert.ok(Date.now() - asked < 1000, "opened from what was kept");
  assert.match(body.before.html, /Old<\/label>/);
  assert.match(body.after.html, /New<\/label>/);
  assert.match(body.after.html, /<i [^>]*>Slide 1<\/i>/);
  assert.doesNotMatch(body.after.html, /[^-]transform:matrix/, "the shape is laid at rest");
  assert.ok(body.boxes.length);
  const before = told.length;
  await garden(outs[0], (at) => told.push(at)).index(graph);
  assert.ok(told.slice(before).every((at) => at === null), "an index already whole says nothing");
});

test("a commit inside a merge is taken for the page whose own history was opened, on that page alone", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": restless("Old") }, { "src/main.js": restless("New") });
  const out = await tempFolder(t, "index-inside", {}), inside = { ...entry, id: "inside" }, asked = [];
  const graph = { roles: [{ name: "guest" }], nodes: ["/", "/account", "/orders"].map((path) => ({ type: "page", role: "guest", path })) };
  const api = createVisualHistory({ repo, out, history: async () => ({ changes: [] }), pageChanges: async (path) => { asked.push(path); return path === "/account" ? [inside] : []; } });
  t.after(() => api.close());
  await api.index(graph);
  assert.deepEqual(api.comparisons.pages, {}, "no page's history open: nothing of it");
  assert.deepEqual(asked, []);
  // The person opens /account's history: the index takes its commits too
  await api.compare({ header: api.token, search: new URLSearchParams({ first: "inside", path: "/account", role: "guest" }), graph });
  assert.equal(api.comparisons.going, true, "said to be on its way at once");
  await api.index(graph);
  assert.deepEqual(api.comparisons.pages, { inside: { guest: { "/account": "ready" } } });
  // Kept: it is taken again as the history moves
  await api.index({ ...graph });
  assert.deepEqual(api.comparisons.pages, { inside: { guest: { "/account": "ready" } } });
});

test("an index cleared part way stops, forgets what it kept, and takes every page again", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const graph = { roles: [{ name: "guest" }], nodes: ["/", "/orders"].map((path) => ({ type: "page", role: "guest", path })) };
  const out = await tempFolder(t, "index-cleared", {}), dir = join(out, "compare");
  let kept = null;
  const some = new Promise((go) => { kept = go; });
  const log = createWorkLog(), api = createVisualHistory({ repo, out, log: { ...log, count: (name) => { if (name === "pages kept") kept(); } }, history: async () => ({ changes: [entry] }) });
  t.after(() => api.close());
  const under = api.index(graph);
  await some;
  await api.clearWith(() => rm(out, { recursive: true, force: true }));
  await under;
  assert.equal(api.indexing, null);
  assert.deepEqual(await readdir(out).catch(() => []), [], "nothing is written after it");
  await api.index(graph);
  const files = Object.keys(await filesOf(dir));
  assert.equal(files.filter((f) => f.startsWith("captures/")).length, 4);
  assert.ok(files.some((f) => f.startsWith("files/")));
  const { body } = await api.compare({ header: api.token, search: new URLSearchParams({ id: "c", path: "/orders", role: "guest" }), graph });
  assert.match(body.after.html, /New<\/h1>/);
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
  const graph = { roles: [{ name: "guest" }], nodes: ["/", "/orders"].map((path) => ({ type: "page", role: "guest", path })) };
  const run = async (options = {}) => {
    const out = await tempFolder(t, "history-out", {});
    await writeFile(asked, "");
    const api = createVisualHistory({ repo, out, history: async () => ({ changes }), ...more, ...options });
    t.after(() => api.close());
    await options.before?.(api);
    await api.index(graph);
    const open = async (id, path) => (await api.compare({ header: api.token, search: new URLSearchParams({ id, path, role: "guest" }), graph })).body;
    return { out, open, asked: (await readFile(asked, "utf8")).split("\n").filter(Boolean) };
  };
  return { run, repo };
}
const pagesAsked = (asked) => asked.filter((url) => /^\/src\/(?:home|orders)\.js$/.test(url)).length;

test("a page whose files are the same in another version isn't opened again, and one whose files changed is", async (t) => {
  const { run } = await history(t, [
    { "src/main.js": routed, "src/home.js": words("Home 1"), "src/orders.js": words("Orders 1") },
    { "src/home.js": words("Home 2") }, { "src/home.js": words("Home 3") }, { "README.md": "Words" },
  ]);
  for (const lanes of [1, 3]) {
    const { open, asked } = await run({ lanes });
    // Three homes and one Orders, for eight sides of each that differ in none
    assert.equal(pagesAsked(asked), 4, `${lanes} at once: ${asked.join(" ")}`);
    const said = async (id, path) => { const { before, after, boxes } = await open(id, path); return [before, after].map((s) => /<h1[^>]*>([^<]*)/.exec(s.html)?.[1] ?? s.reason).concat(boxes.length > 0); };
    assert.deepEqual(await said("c0", "/"), ["Home 3", "Home 3", false]);
    assert.deepEqual(await said("c1", "/"), ["Home 2", "Home 3", true]);
    assert.deepEqual(await said("c2", "/"), ["Home 1", "Home 2", true]);
    assert.deepEqual(await said("c2", "/orders"), ["Orders 1", "Orders 1", false]);
  }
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

test("the packages Vite prepared are there for the next version in the same lane, and gone once the index is whole", async (t) => {
  const { run } = await history(t, [{ "src/main.js": words("1") + "document.body.textContent = 1;" }, { "src/main.js": "document.body.textContent = 2;" }, { "src/main.js": "document.body.textContent = 3;" }]);
  const { out, asked } = await run({ lanes: 1 });
  assert.deepEqual(asked.filter((line) => /^(?:cold|warm)$/.test(line)), ["cold", "cold", "warm"], "two lanes, of two pages each");
  assert.ok(!(await readdir(out)).includes("prepared"));
});

test("a change made while the index runs is taken in the same run", async (t) => {
  const { entry, repo } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const out = await tempFolder(t, "index-more", {}), page = (path) => ({ type: "page", role: "guest", path }), totals = new Set();
  let changes = [{ ...entry, byPage: { "/": [] } }], moved = false;
  const graph = { roles: [{ name: "guest" }], nodes: [page("/"), page("/orders")] };
  const api = createVisualHistory({ repo, out, history: async () => ({ changes }), push: () => {
    if (api.indexing) totals.add(api.indexing.total);
    if (moved) return;
    moved = true;
    changes = [entry];
    api.index(graph);
  } });
  t.after(() => api.close());
  await api.index(graph);
  assert.deepEqual([...totals], [1, 2]);
  assert.equal((await readdir(join(out, "compare", "captures"))).length, 4);
});

test("the folder is cleared with the index stopped and its servers ended, and the next index takes everything again", async (t) => {
  const { entry, repo } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const out = await tempFolder(t, "index-clear", {}), graph = { roles: [{ name: "guest" }], nodes: ["/", "/orders"].map((path) => ({ type: "page", role: "guest", path })) };
  // The index's own waits don't keep a process alive: a host's server does
  const alive = setInterval(() => {}, 1000);
  t.after(() => clearInterval(alive));
  // As in a reset: the garden has no tree, so the index would wait for one
  let grown = true, taken = () => {};
  const some = new Promise((done) => { taken = done; });
  const api = createVisualHistory({ repo, out, lanes: 1, history: async () => ({ changes: [entry] }), ready: () => grown });
  t.after(() => api.close());
  const index = api.index(graph), opening = api.compare({ header: api.token, search: new URLSearchParams({ id: "c", path: "/orders", role: "guest" }), graph, onPart: taken }).catch(() => {});
  await Promise.race([some, opening]);
  grown = false;
  await api.clearWith(async () => {
    assert.deepEqual(await readdir(join(out, "worktrees")), [], "no version left running");
    await api.index(graph);
    await rm(out, { recursive: true });
  });
  await Promise.all([index, opening]);
  assert.ok(!existsSync(out), "nothing is written after it");
  assert.equal(api.indexing, null);
  grown = true;
  await api.index(graph);
  assert.equal((await readdir(join(out, "compare", "captures"))).length, 4);
});

test("a change one of whose versions can't be opened here is never started, and has no before and after", async (t) => {
  const pkg = (n) => JSON.stringify({ scripts: { dev: "vite" }, devDependencies: { vite: String(n) } }), lock = (n) => `{"lockfileVersion":3,"n":${n}}`, page = (n) => `document.body.textContent = ${n};`;
  // The packages change in the second step: the first ran with others
  const { run } = await history(t, [
    { "src/main.js": page(1), "package.json": pkg(4), "package-lock.json": lock(4) },
    { "src/main.js": page(2), "package.json": pkg(5), "package-lock.json": lock(5) }, { "src/main.js": page(3) },
  ]);
  let api;
  const { asked, open } = await run({ packages: null, before: (made) => { api = made; } });
  assert.equal(asked.filter((line) => /^(?:cold|warm)$/.test(line)).length, 2, "the two versions of the newest change");
  assert.deepEqual(api.comparisons.pages, { c0: { guest: { "/": "ready", "/orders": "ready" } }, c1: { guest: { "/": "none", "/orders": "none" } } });
  // Opened all the same (an address kept), it says why, with the side that opens
  const { before, after } = await open("c1", "/");
  assert.deepEqual(before, { reason: "This revision uses different dependencies." });
  assert.ok(after.html);
});

test("while the tree gets its leaves the newest changes are taken alone, and a page with no address yet is still on its way", async (t) => {
  const { entry, repo } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const out = await tempFolder(t, "index-early", {}), alive = setInterval(() => {}, 1000);
  t.after(() => clearInterval(alive));
  const page = (path, more) => ({ type: "page", role: "guest", path, ...more }), roles = [{ name: "guest" }];
  const older = Array.from({ length: 7 }, (_, i) => ({ ...entry, id: `c${i}`, at: `202${5 - i}-01-01T00:00:00Z`, byPage: { "/": [] } }));
  const changes = [{ ...entry, byPage: { "/blog/:slug": [] } }, ...older];
  let leafed = false;
  const api = createVisualHistory({ repo, out, history: async () => ({ changes }), ready: () => leafed });
  t.after(() => api.close());
  const index = api.index({ roles, nodes: [page("/"), page("/blog/:slug")] }), ids = () => Object.keys(api.comparisons.pages);
  const until = async (met) => { for (let left = 300; !met(); left--) { assert.ok(left, "in time"); await new Promise((r) => setTimeout(r, 100)); } };
  await until(() => ids().length === 5);
  await new Promise((r) => setTimeout(r, 1200));
  assert.deepEqual(ids().sort(), ["c0", "c1", "c2", "c3", "c4"]);
  assert.equal(api.comparisons.going, true);
  leafed = true;
  api.index({ roles, nodes: [page("/"), page("/blog/:slug", { evidence: [{ kind: "browser", url: "http://localhost/blog/one" }] })] });
  await index;
  assert.deepEqual(ids().sort(), ["c", ...older.map((c) => c.id)]);
  assert.deepEqual(api.comparisons.pages.c, { guest: { "/blog/:slug": "ready" } });
});

test("the changes on the person's screen are taken first", async (t) => {
  const { run } = await history(t, [1, 2, 3, 4].map((n) => ({ "src/main.js": `document.body.innerHTML = "<h1>${n}</h1>" + location.pathname; await import("/src/n${n}.js").catch(() => {});` })));
  const order = (asked) => asked.filter((url) => /^\/src\/n\d/.test(url)).map((url) => url[6]).filter((n, i, all) => all.indexOf(n) === i).join("");
  // Two at once, the newest change's two versions
  assert.match(order((await run({ lanes: 1 })).asked), /^(?:34|43)/);
  const { asked } = await run({ lanes: 1, before: (api) => api.compare({ header: api.token, search: new URLSearchParams({ first: "c2", role: "guest" }) }) });
  assert.match(order(asked), /^(?:12|21)/);
});

test("what opens with the packages here is taken before anything is installed, and installs leave a place free", async (t) => {
  const step = (n, pkg) => ({ "src/main.js": `await import("/src/n${n}.js").catch(() => {}); document.body.textContent = ${n};`, "package.json": JSON.stringify({ scripts: { dev: "vite" }, devDependencies: { vite: String(pkg) } }), "package-lock.json": `{"lockfileVersion":3,"n":${pkg}}` });
  // The two before the last ran with others than those installed
  const { run, repo } = await history(t, [step(1, 5), step(2, 5), step(3, 6), step(4, 7), step(5, 5)]);
  let running = 0, most = 0;
  const taken = [];
  const packages = {
    async take(from) { running++; most = Math.max(most, running); taken.push(from); await new Promise((done) => setTimeout(done, 300)); return { modules: join(repo, "node_modules"), release: async () => { running--; } }; },
    clear: async () => {},
  };
  let api;
  const { asked } = await run({ lanes: 1, packages, before: async (made) => { api = made; } });
  const order = asked.filter((url) => /^\/src\/n\d/.test(url)).map((url) => url[6]).filter((n, i, all) => all.indexOf(n) === i).join("");
  assert.match(order, /^(?:12|21)/);
  assert.equal(taken.length, 2);
  assert.equal(most, 1);
  assert.deepEqual(new Set(Object.values(api.comparisons.pages).flatMap((at) => Object.values(at.guest))), new Set(["ready"]));
});
