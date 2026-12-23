// The time machine: the app as a day's last commit had it (treeAt in
// src/garden.mjs) and a day picked in Changes (src/viewer/time.js). A
// version's pictures need its dev server, which the app here hasn't got: the
// garden's own words for that are what is checked
import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createGarden } from "../src/garden.mjs";
import { launchBrowser as launch } from "../src/browser.mjs";
import { pageNodes } from "../src/pages.mjs";
import { renderHtml } from "../src/render.mjs";
import { putFiles, tempFolder } from "./fixtures/folder.mjs";
import { sampleGraph } from "./fixtures/sample-graph.mjs";

const until = async (ok, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 20))) if (await ok()) return true; return ok(); };
const page = "export default function Page() { return null; }\n";
const routes = (...paths) => `import { Routes, Route } from "react-router-dom";\n${paths.map((p, i) => `import P${i} from "./pages/P${i}";`).join("\n")}\nexport const App = () => (<Routes>\n${paths.map((p, i) => `  <Route path="${p}" element={<P${i} />} />`).join("\n")}\n</Routes>);`;
const DAY = 86400e3;
// at: days ago the commit is made
const git = (root, ...args) => gitOn(root, 0, ...args);
const gitOn = (root, at, ...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", env: { ...process.env, GIT_COMMITTER_DATE: new Date(Date.now() - at * DAY).toISOString(), GIT_AUTHOR_NAME: "Sam", GIT_AUTHOR_EMAIL: "sam@example.invalid", GIT_COMMITTER_NAME: "Sam", GIT_COMMITTER_EMAIL: "sam@example.invalid" } }).trim();
// Two versions: one page, then two
async function app(t) {
  const root = await tempFolder(t, "time", { "package.json": { dependencies: { "react-router-dom": "6" } }, "src/App.tsx": routes("/"), "src/pages/P0.tsx": page, "src/pages/P1.tsx": page });
  git(root, "init", "-q", "-b", "main");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "Start the app");
  await putFiles(root, { "src/App.tsx": routes("/", "/projects") });
  git(root, "commit", "-qam", "Add projects");
  return { root, out: join(root, "..", `out-${Math.random().toString(36).slice(2)}`), first: git(root, "rev-parse", "HEAD^"), last: git(root, "rev-parse", "HEAD") };
}
const garden = (t, { root, out }, options = {}) => {
  const g = createGarden({ repo: root, out, throttleMs: 0, prompts: false, pictures: true, sketches: false, daysAhead: false, takePictures: async () => [], ...options });
  t.after(() => g.close());
  return g;
};
const pages = (g) => g.nodes.map((n) => n.path).sort();

test("a commit's tree is the routes it had, kept, and says why a version can't be pictured", async (t) => {
  const a = await app(t), g = garden(t, a);
  await g.start();
  assert.deepEqual(pages(g.graph), ["/", "/projects"]);
  const past = await g.treeAt(a.first);
  assert.deepEqual([pages(past), past.past], [["/"], a.first], "the page added later isn't there");
  assert.deepEqual(pages(await g.treeAt(a.last, { before: true })), ["/"], "before: the commit's own parent");
  assert.ok(existsSync(join(a.out, "time", a.first, "tree.json")));
  let done;
  assert.ok(await until(async () => !(done = await g.treeAt(a.first)).taking));
  assert.ok(done.whyNot, "no dev server: said, never drawn as seen");
  assert.ok(done.nodes.every((n) => n.status === "source-only" || !n.status), "nothing observed that no browser saw");
  assert.ok(!existsSync(join(a.out, "time", a.first, "version.json")), "and not kept as whole");
  assert.equal(await g.treeAt(a.first, { stored: true }), null, "stored: only a version in hand");
  for (const bad of [null, "", "HEAD", "--all", "../x", "0".repeat(40)]) assert.equal(await g.treeAt(bad), null);
});

test("days are read ahead only when asked to be, and none is offered where the garden takes no pictures", async (t) => {
  const a = await app(t);
  const off = garden(t, a, { pictures: false });
  assert.equal(off.treeAt, undefined);
  const still = garden(t, a);
  await still.start();
  await still.historyDone();
  still.readDaysAhead();
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(!existsSync(join(a.out, "time")), "nothing read ahead");
  // Two days with two commits each before today's: the last of each is made ready, and no other
  git(a.root, "checkout", "-q", "--orphan", "days");
  const made = [];
  for (const at of [9, 9, 5, 5, 0]) {
    await putFiles(a.root, { "src/pages/P0.tsx": `${page}// ${made.length}\n` });
    gitOn(a.root, at, "add", "-A");
    gitOn(a.root, at, "commit", "-qm", `Version ${made.length}`);
    made.push(git(a.root, "rev-parse", "HEAD"));
  }
  const b = { ...a, out: `${a.out}-ahead` }, ahead = garden(t, b, { daysAhead: true });
  await ahead.start();
  await ahead.historyDone();
  assert.ok(!existsSync(join(b.out, "time")), "not before the host says the newest changes are compared");
  ahead.readDaysAhead();
  const read = async () => (await readdir(join(b.out, "time")).catch(() => [])).sort();
  assert.ok(await until(async () => (await read()).length >= 2));
  await new Promise((r) => setTimeout(r, 400));
  assert.deepEqual(await read(), [made[1], made[3]].sort(), "each day's last commit; today's is Live");
});

test("the day a person is on goes before every other day asked for", async (t) => {
  const a = await app(t), ids = [];
  for (let i = 0; i < 8; i++) {
    await putFiles(a.root, { "src/pages/P0.tsx": `${page}// ${i}\n` });
    git(a.root, "commit", "-qam", `Version ${i}`);
    ids.push(git(a.root, "rev-parse", "HEAD"));
  }
  const g = garden(t, a), done = [];
  await g.start();
  // All in line at once: two begin, the rest wait
  await Promise.all(ids.map((id) => g.treeAt(id)));
  const over = async (id) => { if (!done.includes(id) && !(await g.treeAt(id)).taking) done.push(id); };
  const waiting = [];
  for (const id of ids) { if ((await g.treeAt(id)).taking) waiting.push(id); else done.push(id); }
  const want = waiting[2], before = done.length;
  await g.treeAt(want, { want: true });
  assert.ok(await until(async () => { for (const id of ids) await over(id); return done.includes(want); }));
  // Those two under way may end first, and two more begin as they do
  assert.ok(done.indexOf(want) - before <= 4, `asked for third of those waiting, done ${done.indexOf(want) - before + 1}th of ${waiting.length}`);
});

test("old versions are tidied away past a limit, never a picture another one borrowed", async (t) => {
  const a = await app(t), g = garden(t, a, { daysAhead: true }), root = join(a.out, "time");
  const id = (i) => String(i).padStart(40, "b"), at = (days) => new Date(Date.now() - days * DAY);
  const put = async (name, days, files) => {
    await mkdir(join(root, name, "shots"), { recursive: true });
    for (const [file, text] of Object.entries(files)) await writeFile(join(root, name, file), text);
    for (const file of ["shots", ...Object.keys(files), "."]) await utimes(join(root, name, file), at(days), at(days));
  };
  const version = (...shots) => JSON.stringify({ done: true, entries: shots.map((screenshot, i) => [`guest /${i}`, { path: `/${i}`, status: "captured", summary: "A page", screenshot }]) });
  // 95 versions, the newest used 2 days ago: 90 are kept. The newest has a picture of the oldest's
  for (let i = 0; i < 95; i++) await put(id(i), 2 + i, { "tree.json": "{}", "shots/own.jpg": "x", "shots/lent.jpg": "x", "version.json": version(`time/${id(i)}/shots/own.jpg`, ...(i ? [] : [`time/${id(94)}/shots/lent.jpg`])) });
  await put(id(200), 30, { "tree.json": "{}" });
  await put(id(201), .1, { "tree.json": "{}" });
  await g.start();
  await g.historyDone();
  g.readDaysAhead();
  assert.ok(await until(() => !existsSync(join(root, id(90))) && !existsSync(join(root, id(94), "version.json"))));
  await until(() => !existsSync(join(root, id(200))) && !existsSync(join(root, id(94), "shots", "own.jpg")), 3000);
  const left = new Set(await readdir(root));
  assert.deepEqual([0, 89, 90, 93, 94, 200, 201].map((i) => left.has(id(i))), [true, true, false, false, true, false, true]);
  assert.deepEqual(await readdir(join(root, id(94), "shots")), ["lent.jpg"], "the borrowed picture alone");
});

test("closing the garden ends a version being opened, and leaves no checkout behind", async (t) => {
  const a = await app(t), g = garden(t, a);
  await g.start();
  await g.treeAt(a.first);
  await g.close();
  assert.equal(git(a.root, "worktree", "list").split("\n").length, 1);
  assert.deepEqual(await readdir(join(a.out, "worktrees")).catch(() => []), []);
});

// ---------- The viewer --------------------------------------------------------------------------
const TIME = "http://garden.test/vibegarden/time";
const sha = (i) => String(i).padStart(40, "a");
const commit = (i) => ({ id: `commit:${sha(i)}`, kind: "commit", at: new Date(Date.now() - i * 40 * DAY - 60e3).toISOString(), label: `Change ${i}`, labelFrom: "subject", by: "Lovable", files: [], pages: ["/"], byPage: {}, changes: 1, added: 1, removed: 0 });
async function viewer(t, live, answer, { list = [0, 1, 2].map(commit), commits, clock = false } = {}) {
  const browser = await launch();
  t.after(() => browser.close());
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })).newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  if (clock) await p.clock.install();
  // An answer of null: the garden has no such version
  await p.route(`${TIME}*`, (route) => {
    const asked = new URL(route.request().url()).searchParams, body = answer(asked.get("at"), asked);
    return route.fulfill({ status: body ? 200 : 404, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: JSON.stringify(body ?? {}) });
  });
  const changes = { key: "k0", list, commits, more: false, reading: false, failed: null };
  await p.setContent(renderHtml(sampleGraph(), { testHooks: true, live: live && { changes, ...live } }));
  await p.waitForFunction(() => document.querySelectorAll(".pt").length, null, { timeout: 15000 });
  return { p, errors, paths: () => p.evaluate(() => [...vibegardenTest.model.info.values()].map((n) => n.page.path)) };
}

test("a day picked puts the tree at that day, live news waits, and Live goes back", async (t) => {
  const old = sampleGraph(), gone = "/pricing";
  old.nodes = old.nodes.filter((n) => n.path !== gone);
  old.edges = old.edges.filter((e) => ![e.from, e.to].some((id) => String(id).includes(gone)));
  // One node a page, as a garden sends it
  pageNodes(old);
  const { p, errors, paths } = await viewer(t, { timeUrl: TIME }, (at) => ({ ...old, past: at, taking: false }));
  assert.ok((await paths()).includes(gone));
  assert.equal(await p.locator("#timeSlider").isVisible(), true, "the reel stands under the tree");
  await p.locator("#changesList button.change-on").first().click();
  await p.waitForFunction(() => document.querySelector(".app").hasAttribute("data-past"), null, { timeout: 15000 });
  assert.ok(!(await paths()).includes(gone), "a page added since isn't there");
  // A live graph while in the past is held, not drawn
  await p.evaluate((g) => vibegardenTest.receive({ stage: null, graph: g }), sampleGraph());
  assert.ok(!(await paths()).includes(gone));
  await p.locator("#timeRange").focus();
  await p.keyboard.press("End");
  await p.waitForFunction(() => !document.querySelector(".app").hasAttribute("data-past"), null, { timeout: 15000 });
  assert.ok((await paths()).includes(gone));
  assert.deepEqual(errors, []);
});

test("a day that can't be built says why, and the tree stays; with no garden to ask, a day is only words", async (t) => {
  const why = "This version’s packages couldn’t be installed.";
  const { p, errors } = await viewer(t, { timeUrl: TIME }, (at) => ({ ...sampleGraph(), nodes: [], edges: [], past: at, taking: false, whyNot: why }));
  const day = p.locator("#changesList button.change-on").first();
  await day.click();
  await p.waitForFunction((why) => document.querySelector("#changesList button.change-on").title === why, why, { timeout: 15000 });
  assert.equal(await day.isDisabled(), true);
  assert.equal(await p.locator(".app").getAttribute("data-past"), null);
  assert.deepEqual(errors, []);
  const plain = await viewer(t, {}, () => ({}));
  assert.equal(await plain.p.locator("#changesList button.change-on").count(), 0);
  assert.ok(await plain.p.locator("#changesList span.change-on").count());
  assert.equal(await plain.p.locator("#timeSlider").isVisible(), false);
  assert.deepEqual(plain.errors, []);
});

test("a day opens the newest commit made by its end, not what a prompt typed that day became later", async (t) => {
  const noon = (days, hour = 12) => { const d = new Date(Date.now() - days * DAY); d.setHours(hour, 0, 0, 0); return d; };
  const row = (i, at) => ({ ...commit(i), id: `commit:${sha(i)}`, at: at.toISOString() });
  const prompt = (id, at, landed) => ({ id: `prompt:${id}`, kind: "prompt", at: at.toISOString(), text: `Prompt ${id}`, agent: "claude-code", pages: ["/"], byPage: {}, files: [], added: 1, removed: 0, ...(landed ? { landed } : {}) });
  // 20 days ago: commit 5, then a prompt whose work was committed 10 days ago as commit 3, which has no
  // row of its own. 15 days ago: only a question
  const list = [row(1, noon(1)), prompt("c", noon(10, 9)), prompt("b", noon(15)), prompt("a", noon(20, 20), [sha(3)]), row(5, noon(20)), row(6, noon(40))];
  const commits = [[1, 1], [3, 10], [5, 20], [6, 40]].map(([i, days]) => [sha(i), noon(days).getTime()]);
  const wanted = [];
  const { p, errors } = await viewer(t, { timeUrl: TIME }, (at, asked) => { if (asked.has("want")) wanted.push(at); return { ...sampleGraph(), nodes: [], edges: [], past: at, taking: false, whyNot: "No" }; }, { list, commits });
  const click = async (days) => {
    wanted.length = 0;
    await p.evaluate((day) => [...document.querySelectorAll("#changesList button.change-on")].find((b) => new Date(b.dataset.when).toDateString() === day).click(), noon(days).toDateString());
    await until(() => wanted.length, 3000);
    return wanted[0] ?? null;
  };
  assert.equal(await click(20), sha(5), "that day's own commit");
  assert.equal(await click(10), sha(3), "a commit with no row, on the day it was made");
  assert.equal(await click(40), sha(6));
  assert.equal(await p.locator("#timeRange").getAttribute("aria-valuemax"), "3", "a day that changed nothing is no stop");
  assert.deepEqual(errors, []);
});

test("the line under the tree fills green towards the day the scroll is coming to", async (t) => {
  const { p, errors } = await viewer(t, { timeUrl: TIME }, (at) => ({ ...sampleGraph(), past: at, taking: false }), { list: Array.from({ length: 36 }, (_, i) => ({ ...commit(i), at: new Date(Date.now() - (1 + Math.floor(i / 6)) * DAY - i * 60_000).toISOString() })) });
  const read = () => p.evaluate(() => { const on = document.querySelector(".time-day.on"), of = (side) => parseFloat(on.style.getPropertyValue(side)) || 0; return { day: on.dataset.day, older: of("--older"), newer: of("--newer") }; });
  const start = await read();
  assert.deepEqual([start.older, start.newer], [0, 0], "at rest on Live there is no trail");
  const box = await p.locator("#timeRange").boundingBox();
  await p.mouse.move(box.x + 20, box.y + 20);
  const seen = [start];
  for (let i = 0; i < 60; i++) { await p.mouse.wheel(0, -30); await p.waitForTimeout(25); seen.push(await read()); }
  assert.ok(new Set(seen.map((s) => s.day)).size > 2, "the scroll goes through days");
  assert.ok(seen.every((s) => !(s.older && s.newer)), "it is on one side at a time");
  // Into the past: what is ahead fills, and in the next day what is behind empties
  for (const [a, b] of seen.slice(1).map((s, i) => [seen[i], s])) {
    if (a.day === b.day) assert.ok(b.older >= a.older - 0.1 && b.newer <= a.newer + 0.1, `${JSON.stringify(a)} then ${JSON.stringify(b)}`);
    else assert.ok(a.older > 40 && b.newer > 40, `the same stretch of line stays green: ${JSON.stringify(a)} then ${JSON.stringify(b)}`);
  }
  await p.locator("#timeRange").focus();
  await p.keyboard.press("ArrowLeft");
  await p.waitForTimeout(900);
  const still = await read();
  assert.ok(still.older < 5 && still.newer < 5, "a day picked is rested on");
  assert.deepEqual(errors, []);
});

test("a scroll goes on through the days whose changes the list is still waiting for, and back", async (t) => {
  // One change a day, the older nine still to be compared: the list draws three of those
  const list = Array.from({ length: 14 }, (_, i) => ({ ...commit(i), at: new Date(Date.now() - (i + 1) * 2 * DAY).toISOString() }));
  const comparisons = { going: true, why: {}, words: {}, rules: {}, planned: list.slice(5).map((c) => c.id), pages: Object.fromEntries(list.slice(0, 5).map((c) => [c.id, { member: { "/": "ready" }, guest: { "/": "ready" } }])) };
  const { p, errors } = await viewer(t, { timeUrl: TIME, visual: { url: "http://garden.test/vibegarden/visual", token: "t", comparisons } }, (at) => ({ ...sampleGraph(), past: at, taking: false }), { list });
  const at = () => p.locator("#timeRange").evaluate((r) => Number(r.getAttribute("aria-valuenow")));
  assert.equal(await at(), 13);
  assert.ok(await p.locator("#changesList li[data-when]").count() < 14, "the list ends before the reel does");
  const reel = await p.locator("#timeRange").boundingBox(), side = await p.locator("#changesList").boundingBox();
  for (const [where, x, y] of [["the reel", reel.x + 20, reel.y + 20], ["Changes", side.x + 40, 300]]) {
    await p.mouse.move(x, y);
    const seen = [];
    const turn = async (dy, until) => { for (let i = 0; i < 140 && await at() !== until; i++) { await p.mouse.wheel(0, dy); await p.waitForTimeout(20); seen.push(await at()); } };
    await turn(-45, 0);
    assert.equal(await at(), 0, `over ${where}, to the first day`);
    await turn(45, 13);
    assert.equal(await at(), 13, `over ${where}, back to Live`);
    assert.ok(seen.every((v, i) => !i || Math.abs(v - seen[i - 1]) <= 2), `with no leap: ${seen}`);
  }
  assert.deepEqual(errors, []);
});

test("a day still on its way says so for as long as it takes, and one the garden can't give says that", async (t) => {
  let answer = (at) => ({ ...sampleGraph(), nodes: [], edges: [], past: at, taking: true });
  const { p, errors } = await viewer(t, { timeUrl: TIME }, (at) => answer(at), { clock: true });
  const day = p.locator("#changesList button.change-on").first(), title = () => day.getAttribute("title");
  await p.clock.fastForward(1000);
  await day.click();
  // Some seven minutes of asking
  for (let i = 0; i < 200; i++) { await p.clock.fastForward(3100); await p.waitForTimeout(8); }
  assert.match(await day.innerText(), /^Building/);
  assert.equal(await title(), "Building this version…");
  // It never answers again: given up on, then offered again
  answer = () => null;
  assert.ok(await until(async () => { await p.clock.fastForward(3100); return await title() === "This version couldn’t be built."; }));
  assert.equal(await day.isDisabled(), true);
  await p.clock.fastForward(11_000);
  assert.ok(await until(async () => !await day.isDisabled(), 3000));
  await day.click();
  assert.ok(await until(async () => await title() === "This version couldn’t be built.", 3000), "said at once, not a click that does nothing");
  assert.deepEqual(errors, []);
});

test("the picture of a page the newest change removed comes once the version before it is in hand", async (t) => {
  const dot = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const old = sampleGraph(), gone = { ...commit(0), pages: ["/old"] };
  for (const n of pageNodes(old)) if (n.path === "/pricing") {
    n.path = "/old";
    for (const v of Object.values(n.views)) { v.status = "observed"; v.evidence = [{ kind: "browser", url: "http://localhost/old", screenshot: dot }]; }
  }
  let stored = false, asks = 0;
  const comparisons = { going: true, why: {}, words: {}, rules: {}, planned: [], pages: { [gone.id]: { member: { "/old": "gone" }, guest: { "/old": "gone" } } } };
  const { p, errors } = await viewer(t, { timeUrl: TIME, visual: { url: "http://garden.test/vibegarden/visual", token: "t", comparisons } }, (at, asked) => { if (!asked.has("stored")) return null; asks++; return stored ? old : null; }, { list: [gone, commit(1)], clock: true });
  assert.ok(await until(async () => { await p.clock.fastForward(100); return asks === 1; }));
  assert.equal(await p.locator(".change-picture").count(), 0);
  stored = true;
  assert.ok(await until(async () => { await p.clock.fastForward(2000); return await p.locator(".change-picture").count() === 1; }));
  assert.equal(asks, 2);
  assert.deepEqual(errors, []);
});
