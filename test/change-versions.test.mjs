// A comparison made as it is opened, and what the versions of a change can
// and can't do (src/visual-history.mjs): where a change is looked up, how
// often each page is opened, which versions are started, and what is said of
// one that can't be. The newest changes compared beforehand are
// test/change-index.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { OTHER_PACKAGES } from "../src/change-fit.mjs";
import { LATE, createVisualHistory } from "../src/visual-history.mjs";
import { main, site, VITE } from "./fixtures/change-site.mjs";
import { tempFolder } from "./fixtures/folder.mjs";
import { createWorkLog } from "../src/work-log.mjs";

const pagesFor = (role, ...paths) => paths.map((path) => ({ type: "page", role, path }));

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
  const both = { roles: [{ name: "guest" }], nodes: pagesFor("guest", "/", "/orders") };
  const run = async ({ pages = null, ...options } = {}) => {
    const out = await tempFolder(t, "history-out", {});
    await writeFile(asked, "");
    // pages: the tree's, where it isn't both
    const graph = pages ? { roles: [{ name: "guest" }], nodes: pagesFor("guest", ...pages) } : both;
    const api = createVisualHistory({ repo, out, history: async () => ({ changes }), ...more, ...options });
    t.after(() => api.close());
    await api.prefetch({ graph, changes, role: "guest", full: true });
    const read = async () => (await readFile(asked, "utf8")).split("\n").filter(Boolean);
    const open = async (id, path) => (await api.compare({ header: api.token, search: new URLSearchParams({ id, path, role: "guest" }), graph })).body;
    return { api, out, open, read, asked: await read() };
  };
  return { run, repo, askedSoFar: () => readFileSync(asked, "utf8").split("\n").filter(Boolean) };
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

test("versions with the same packages run in one warm copy, started once, and nothing prepared is left once nothing more is asked for", async (t) => {
  const { run } = await history(t, [{ "src/main.js": words("1") + "document.body.textContent = 1;" }, { "src/main.js": "document.body.textContent = 2;" }, { "src/main.js": "document.body.textContent = 3;" }]);
  const { api, out, asked } = await run();
  assert.deepEqual(startsOf(asked), ["cold"], "three versions for two changes, from one start");
  await api.tidy();
  assert.ok(!(await readdir(out)).includes("prepared"));
});

test("a change one of whose versions can't be opened here is never started, and says why it has no before and after, once for the change whoever looks", async (t) => {
  const pkg = (n) => JSON.stringify({ scripts: { dev: "vite" }, devDependencies: { vite: String(n) } }), lock = (n) => `{"lockfileVersion":3,"n":${n}}`, page = (n) => `document.body.textContent = ${n};`;
  // The packages change in the second step: the first ran with others
  const { run } = await history(t, [
    { "src/main.js": page(1), "package.json": pkg(4), "package-lock.json": lock(4) },
    { "src/main.js": page(2), "package.json": pkg(5), "package-lock.json": lock(5) }, { "src/main.js": page(3) },
  ]);
  const { api, asked, open } = await run({ packages: null });
  assert.equal(startsOf(asked).length, 1, "the two versions of the newest change, from one start");
  assert.deepEqual(api.comparisons.pages, { c0: { guest: { "/": "ready", "/orders": "ready" } }, c1: { guest: { "/": "none", "/orders": "none" } } });
  // About the version, not Visitor's journey: said once, and of no page
  const why = OTHER_PACKAGES;
  assert.deepEqual([api.comparisons.whole, api.comparisons.why], [{ c1: why }, {}]);
  assert.deepEqual(api.comparisons.prefetch, { c0: { state: "done", why: null }, c1: { state: "done", why: null } });
  // Opened all the same (an address kept), it says why, with the side that opens
  const { before, after } = await open("c1", "/");
  assert.deepEqual(before, { reason: why });
  assert.ok(after.html);
  assert.deepEqual(api.comparisons.whole, { c1: why });
});

test("versions with other packages are walked after the rest, once their packages are installed beside the walk after its copy has started, and every change is compared", async (t) => {
  const step = (n, pkg) => ({ "src/main.js": `await import("/src/n${n}.js").catch(() => {}); document.body.textContent = ${n};`, "package.json": JSON.stringify({ scripts: { dev: "vite" }, devDependencies: { vite: String(pkg) } }), "package-lock.json": `{"lockfileVersion":3,"n":${pkg}}` });
  // The two before the last ran with others than those installed
  const { run, repo, askedSoFar } = await history(t, [step(1, 5), step(2, 5), step(3, 6), step(4, 7), step(5, 5)]);
  const taken = [];
  let firstAhead = null;
  const packages = {
    async take(from) {
      if (/-ahead-/.test(from)) firstAhead ??= askedSoFar().join(" ");
      taken.push(from);
      return { modules: join(repo, "node_modules"), release: async () => {} };
    },
    clear: async () => {},
  };
  const { api, asked } = await run({ packages });
  // Installed ahead, from their package files alone, outside any deadline,
  // once the walk's copy had shown its first version
  assert.ok(taken.some((from) => /-ahead-/.test(from)), taken.join(" "));
  assert.match(firstAhead ?? "", /\/src\/n5/);
  // Every change compared, nothing left for its packages
  assert.deepEqual(api.comparisons.pages, Object.fromEntries(["c0", "c1", "c2", "c3"].map((id) => [id, { guest: { "/": "ready", "/orders": "ready" } }])));
  assert.deepEqual(api.comparisons.prefetch, Object.fromEntries(["c0", "c1", "c2", "c3"].map((id) => [id, { state: "done", why: null }])));
  // Those on the packages here first, newest first (5, 2, 1), then 4 and 3
  const order = asked.filter((url) => /^\/src\/n\d/.test(url)).map((url) => url[6]).filter((n, i, all) => all.indexOf(n) === i);
  assert.deepEqual(order, ["5", "2", "1", "4", "3"]);
});

test("a version whose packages can't be installed is never started, says the installer's words once for each change, and the walk goes on", async (t) => {
  const step = (n, pkg) => ({ "src/main.js": `document.body.textContent = ${n};`, "package.json": JSON.stringify({ scripts: { dev: "vite" }, devDependencies: { vite: String(pkg) } }), "package-lock.json": `{"lockfileVersion":3,"n":${pkg}}` });
  // The middle version asks for packages nobody can have
  const { run, repo } = await history(t, [step(1, 5), step(2, 5), step(3, 6), step(4, 5)]);
  const tries = [];
  const packages = {
    async take(from) {
      const lock = await readFile(join(from, "package-lock.json"), "utf8").catch(() => "");
      if (/"n":6/.test(lock)) { tries.push(from); throw new Error("npm error code E404\nnpm error 404 Not Found"); }
      return { modules: join(repo, "node_modules"), release: async () => {} };
    },
    clear: async () => {},
  };
  const { api } = await run({ packages });
  assert.equal(tries.length, 1, "tried once, ahead");
  // Both changes that have it: no before and after, said once for each
  assert.deepEqual(api.comparisons.whole, { c0: "npm error code E404", c1: "npm error code E404" });
  assert.deepEqual(api.comparisons.pages.c2, { guest: { "/": "ready", "/orders": "ready" } });
  assert.deepEqual(Object.keys(api.comparisons.prefetch).sort(), ["c0", "c1", "c2"]);
});

test("a change whose version may open on another try isn't said to look the same: nothing of it was seen", async (t) => {
  const step = (n, pkg) => ({ "src/main.js": `document.body.textContent = ${n};`, "package.json": JSON.stringify({ scripts: { dev: "vite" }, devDependencies: { vite: String(pkg) } }), "package-lock.json": `{"lockfileVersion":3,"n":${pkg}}` });
  const { run } = await history(t, [step(1, 5), step(2, 6)]);
  const packages = { take: async () => { throw Object.assign(new Error("This version’s packages couldn’t be installed."), { why: { retry: true } }); }, clear: async () => {} };
  const { api } = await run({ packages });
  const [entry] = Object.keys(api.comparisons.prefetch).map((id) => ({ id, kind: "commit" }));
  assert.deepEqual([entry.id, api.comparisons.pages.c0, api.alike(entry)], ["c0", undefined, false]);
});
