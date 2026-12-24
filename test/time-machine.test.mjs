// The time machine: the app as one commit had it (treeAt in
// src/garden.mjs) and a change picked in Changes (src/viewer/time.js). A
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
  const g = createGarden({ repo: root, out, throttleMs: 0, prompts: false, pictures: true, sketches: false, versionsAhead: false, takePictures: async () => [], ...options });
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

test("a version is made ahead only when the host asks for it, says why it couldn't be, and none is offered where the garden takes no pictures or is told not to", async (t) => {
  const a = await app(t);
  const off = garden(t, a, { pictures: false });
  assert.equal(off.treeAt, undefined);
  const still = garden(t, a);
  await still.start();
  await still.historyDone();
  assert.equal(still.versionAhead, undefined, "told not to");
  assert.equal(garden(t, a, { pictures: false, versionsAhead: true }).versionAhead, undefined, "no pictures, no versions");
  const ahead = garden(t, { ...a, out: `${a.out}-ahead` }, { versionsAhead: true }), root = join(`${a.out}-ahead`, "time");
  await ahead.start();
  await ahead.historyDone();
  assert.ok(!existsSync(root), "nothing before it is asked for");
  const why = await ahead.versionAhead(a.first);
  assert.deepEqual(await readdir(root), [a.first], "that version, and no other");
  assert.equal(why, (await ahead.treeAt(a.first)).whyNot, "no dev server: the reason the viewer gives");
  assert.ok(why);
  assert.equal(await ahead.versionAhead("0".repeat(40)), "This version couldn’t be read.");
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
  const a = await app(t), g = garden(t, a, { versionsAhead: true }), root = join(a.out, "time");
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
  await g.versionAhead(a.first);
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
// list: the changes shown, newest first, each a stop with its own commit
async function viewer(t, live, answer, { list = [0, 1, 2].map(commit), stops = list.map((c) => ({ id: c.id, commit: c.id.slice(7), state: "ready" })), clock = false } = {}) {
  const browser = await launch();
  t.after(() => browser.close());
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })).newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  if (clock) await p.clock.install();
  // An answer of null: the garden has no such version
  await p.route(`${TIME}*`, async (route) => {
    const asked = new URL(route.request().url()).searchParams, body = await answer(asked.get("at"), asked);
    return route.fulfill({ status: body ? 200 : 404, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: JSON.stringify(body ?? {}) });
  });
  const changes = { key: "k0", list, stops, reading: false, failed: null };
  await p.setContent(renderHtml(sampleGraph(), { testHooks: true, live: live && { changes, ...live } }));
  await p.waitForFunction(() => document.querySelectorAll(".pt").length, null, { timeout: 15000 });
  const row = (i) => p.locator(`#changesList .change[data-id="${list[i].id}"]`);
  return { p, errors, row, mark: (i) => row(i).locator(".stop-say"), at: () => p.locator("#timeRange").evaluate((r) => Number(r.getAttribute("aria-valuenow"))), paths: () => p.evaluate(() => [...vibegardenTest.model.info.values()].map((n) => n.page.path)) };
}
const inPast = (p, on = true) => p.waitForFunction((on) => document.querySelector(".app").hasAttribute("data-past") === on, on, { timeout: 15000 });
// One node a page, as a garden sends it
const pictured = (at) => { const g = sampleGraph(); pageNodes(g); return { ...g, past: at, taking: false }; };
const bare = (at, more) => ({ ...sampleGraph(), nodes: [], edges: [], past: at, taking: false, ...more });

test("a row clicked puts the tree at that change and opens its card, live news waits, and Live goes back", async (t) => {
  const old = sampleGraph(), gone = "/pricing";
  old.nodes = old.nodes.filter((n) => n.path !== gone);
  old.edges = old.edges.filter((e) => ![e.from, e.to].some((id) => String(id).includes(gone)));
  // One node a page, as a garden sends it
  pageNodes(old);
  // One fetched ahead isn't whole yet, so a click asks, however slow the machine
  const wanted = [];
  const { p, errors, paths, row, mark, at } = await viewer(t, { timeUrl: TIME }, (commit, asked) => { if (asked.has("want")) wanted.push(commit); return { ...old, past: commit, taking: !asked.has("want") }; });
  assert.ok((await paths()).includes(gone));
  assert.equal(await p.locator("#timeSlider").isVisible(), true, "the reel stands under the tree");
  assert.equal(await p.locator("#timeRange").getAttribute("aria-valuemax"), "2", "the same three as the list");
  await row(2).locator(".change-head").click();
  await inPast(p);
  assert.deepEqual(wanted, [sha(2)], "its own commit, asked for first");
  assert.ok(!(await paths()).includes(gone), "a page added since isn't there");
  assert.equal(await row(2).locator(".change-head").getAttribute("aria-expanded"), "true");
  assert.match(await mark(2).innerText(), /^First · Viewing /);
  assert.equal(await at(), 0, "and the reel stands there");
  assert.deepEqual(await p.locator("#changesList .after-time").count(), 2, "what came after is set back");
  // Its card anywhere is the row's: on the one the tree is at, a click folds it and the tree stays
  await row(2).locator(".change-card").click({ position: { x: 5, y: 5 } });
  assert.equal(await row(2).locator(".change-head").getAttribute("aria-expanded"), "false");
  assert.equal(await at(), 0);
  // A live graph while in the past is held, not drawn
  await p.evaluate((g) => vibegardenTest.receive({ stage: null, graph: g }), sampleGraph());
  assert.ok(!(await paths()).includes(gone));
  await p.locator("#timeRange").focus();
  await p.keyboard.press("End");
  await inPast(p, false);
  assert.ok((await paths()).includes(gone));
  // The bar's own way back, and the latest row's
  for (const back of [p.locator("#treeBack"), row(0).locator(".change-head")]) {
    await row(1).locator(".change-head").click();
    await inPast(p);
    await back.click();
    await inPast(p, false);
    assert.equal(await at(), 2);
  }
  assert.deepEqual(errors, []);
});

test("a change whose version can't be built says why on its card, and the tree stays; with no garden to ask there is no reel, and a row only opens", async (t) => {
  const why = "This version’s packages couldn’t be installed.";
  const { p, errors, row } = await viewer(t, { timeUrl: TIME }, (at) => bare(at, { whyNot: why }));
  await row(2).locator(".change-head").click();
  await row(2).locator(".change-why").waitFor({ timeout: 15000 });
  assert.equal(await row(2).locator(".change-why").innerText(), why);
  assert.match(await p.locator("#timeSaid").innerText(), new RegExp(`^\\w+ \\d+: ${why}$`), "with its day, since the reel stays at the version on screen");
  assert.equal(await p.locator("#changesList .at-time .change-head").count(), 1);
  assert.equal(await row(2).evaluate((li) => li.classList.contains("at-time")), false);
  assert.equal(await row(2).locator(".change-head").getAttribute("aria-expanded"), "true", "its card opens all the same");
  assert.equal(await p.locator(".app").getAttribute("data-past"), null);
  assert.deepEqual(errors, []);
  const plain = await viewer(t, {}, () => ({}));
  await plain.row(2).locator(".change-head").click();
  assert.equal(await plain.row(2).locator(".change-head").getAttribute("aria-expanded"), "true");
  assert.equal(await plain.p.locator("#timeSlider").isVisible(), false);
  assert.deepEqual(plain.errors, []);
});

test("changes made since the five have no place on the reel: it keeps the five and Live, and the node stands between the last of the five and Live for one picked from its row", async (t) => {
  // Newest first: Live and two more made since, then the five
  const list = [0, 1, 2, 3, 4, 5, 6, 7].map(commit), stops = list.map((c, i) => ({ id: c.id, commit: c.id.slice(7), state: "ready", ...(i < 3 ? { since: true } : {}) }));
  const { p, errors, row } = await viewer(t, { timeUrl: TIME }, pictured, { list, stops });
  const shown = () => p.locator("#timeDays .time-day").evaluateAll((all) => all.filter((d) => getComputedStyle(d).display !== "none").map((d) => d.lastChild.textContent));
  assert.equal((await shown()).length, 6, "the five and Live");
  assert.equal((await shown()).at(-1), "Live");
  const node = () => p.locator(".time-node").evaluate((n) => { const r = n.getBoundingClientRect(); return r.left + r.width / 2; });
  const middle = (i) => p.locator("#timeDays .time-day:not(.between)").nth(i).evaluate((d) => { const r = d.getBoundingClientRect(); return r.left + r.width / 2; });
  assert.ok(Math.abs(await node() - await middle(5)) < 2, "at Live");
  await row(1).locator(".change-head").click();
  await p.waitForFunction(() => document.querySelectorAll("#timeDays .time-day.between.on").length === 1);
  assert.equal((await shown()).length, 7, "its own day, while it is the one picked");
  const [x, five, live] = [await node(), await middle(4), await middle(5)];
  assert.ok(x > five + 10 && x < live - 10, `between the last of the five and Live: ${[five, x, live]}`);
  assert.deepEqual(errors, []);
});

test("the reel stands still with every date in view, and a date clicked puts the tree at it; a scroll never does: over the tree and the reel it zooms, over the list it scrolls", async (t) => {
  const { p, errors, at, row } = await viewer(t, { timeUrl: TIME }, pictured, { list: [0, 1, 2, 3, 4].map(commit) });
  const dates = p.locator("#timeDays .time-date"), places = () => dates.evaluateAll((all) => all.map((d) => Math.round(d.parentElement.getBoundingClientRect().left)));
  const zoom = () => p.evaluate(() => vibegardenTest.cam.k), node = () => p.locator(".time-node").evaluate((n) => { const r = n.getBoundingClientRect(); return r.left + r.width / 2; });
  const reel = await p.locator("#timeRange").boundingBox(), start = await places();
  assert.equal(await dates.count(), 5);
  for (let i = 0; i < 5; i++) assert.equal(await dates.nth(i).isVisible(), true);
  assert.ok(start.every((x, i) => !i || x > start[i - 1] + 40) && start[0] >= Math.floor(reel.x) && start[4] < reel.x + reel.width, `side by side inside the reel: ${start}`);
  // A scroll, a mouse's notch or a trackpad's small steps
  const over = await p.locator("#changesPanel").boundingBox();
  for (const [where, x, y] of [["the tree", over.x + over.width + 80, 300], ["the reel", reel.x + 20, reel.y + 20]]) {
    const before = await zoom();
    await p.mouse.move(x, y);
    await p.mouse.wheel(0, -100);
    for (let i = 0; i < 10; i++) await p.mouse.wheel(0, -20);
    assert.ok(await until(async () => await zoom() > before, 2000), `over ${where} it zooms`);
    assert.equal(await at(), 4, `over ${where} the tree stays on Live`);
  }
  const list = await p.locator("#changesList").boundingBox();
  await p.mouse.move(list.x + 60, 300);
  for (let i = 0; i < 12; i++) await p.mouse.wheel(0, -60);
  await p.waitForTimeout(300);
  assert.equal(await at(), 4);
  // The dates, clicked: the node goes there, and they stay where they are
  for (const i of [1, 3, 0]) {
    await dates.nth(i).click();
    assert.ok(await until(async () => await at() === i, 2000));
    await inPast(p);
    assert.ok(Math.abs(await node() - (start[i] + reel.width / 10)) < 2, "the node is on its date");
    assert.deepEqual(await places(), start);
    assert.equal(await row(4 - i).evaluate((li) => li.classList.contains("at-time")), true, "and its row says the same");
  }
  // Dragged, it stays
  await p.mouse.move(reel.x + reel.width / 2, reel.y + 20);
  await p.mouse.down();
  await p.mouse.move(reel.x + reel.width / 2 + 200, reel.y + 20, { steps: 5 });
  await p.mouse.up();
  assert.deepEqual([await at(), await places()], [0, start]);
  assert.deepEqual(errors, []);
});

test("no two dates on the reel lie over each other: every one where there is room, else the one shown, or the one under the pointer", async (t) => {
  // Each more than a year back but the newest, so its date has its year
  const { p } = await viewer(t, { timeUrl: TIME }, pictured, { list: [0, 12, 24, 36, 48].map(commit) });
  const read = () => p.evaluate(() => [...document.querySelectorAll(".time-date")].filter((d) => getComputedStyle(d).opacity !== "0").map((d) => { const range = document.createRange(); range.selectNodeContents(d); const { left, right } = range.getBoundingClientRect(); return { left, right }; }));
  for (const [width, dates] of [[1440, 5], [1000, 5], [700, 1]]) {
    await p.setViewportSize({ width, height: 900 });
    assert.ok(await until(async () => (await read()).length === dates), `${width}: ${dates} dates`);
    assert.ok((await read()).every((d, i, all) => !i || d.left > all[i - 1].right), `${width}: apart`);
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/reel-${width}.png` });
  }
  await p.locator(".time-day").nth(1).hover();
  assert.ok(await until(async () => (await read()).length === 1));
  assert.equal(await p.evaluate(() => getComputedStyle(document.querySelectorAll(".time-date")[1]).opacity), "1", "the one pointed at");
});

test("one stop is no reel", async (t) => {
  const { p, errors, mark } = await viewer(t, { timeUrl: TIME }, pictured, { list: [commit(0)] });
  assert.equal(await p.locator("#timeSlider").isVisible(), false);
  assert.match(await mark(0).innerText(), /^Live · /);
  assert.deepEqual(errors, []);
});

test("a stop still on its way says it is building for as long as it takes and is gone to once built; nothing beside it is started; one the garden can't give says that", async (t) => {
  let answer = (at) => bare(at, { taking: true });
  const plain = [];
  const { p, errors, row, mark } = await viewer(t, { timeUrl: TIME }, (at, asked) => { if (!asked.has("want") && !asked.has("stored")) plain.push(at); return asked.has("stored") ? null : answer(at); }, { clock: true });
  await p.clock.fastForward(1000);
  await row(1).locator(".change-head").click();
  // Some seven minutes of asking
  for (let i = 0; i < 200; i++) { await p.clock.fastForward(3100); await p.waitForTimeout(8); }
  assert.match(await mark(1).innerText(), /^Building · /);
  assert.equal(await p.locator(".app").getAttribute("data-past"), null, "what is on screen stays");
  assert.deepEqual(plain, [], "its neighbours are only fetched where the garden has them");
  answer = pictured;
  assert.ok(await until(async () => { await p.clock.fastForward(3100); return await p.locator(".app").getAttribute("data-past") !== null; }));
  // The other never answers: said, then offered again
  answer = () => null;
  await row(2).locator(".change-head").click();
  const why = row(2).locator(".change-why");
  assert.ok(await until(async () => { await p.clock.fastForward(500); return await why.count() === 1; }));
  assert.equal(await why.innerText(), "This version couldn’t be built.");
  assert.match(await p.locator("#timeTold").textContent(), /couldn’t be built/, "a screen reader hears it");
  await p.clock.fastForward(11_000);
  assert.ok(await until(async () => await why.count() === 0, 3000));
  assert.equal(await p.locator("#timeSaid").textContent(), "", "and the reel says no more of it");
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
  const { p, errors } = await viewer(t, { timeUrl: TIME, visual: { url: "http://garden.test/vibegarden/visual", token: "t", comparisons } }, (at, asked) => { if (!asked.has("before") || !asked.has("stored")) return null; asks++; return stored ? old : null; }, { list: [gone, commit(1)], clock: true });
  assert.ok(await until(async () => { await p.clock.fastForward(100); return asks === 1; }));
  assert.equal(await p.locator(".change-picture").count(), 0);
  stored = true;
  assert.ok(await until(async () => { await p.clock.fastForward(2000); return await p.locator(".change-picture").count() === 1; }));
  assert.equal(asks, 2);
  assert.deepEqual(errors, []);
});

test("one left while it is being built and come back to, or clicked twice, is gone to once built; one left for good waits with a dot, and a click goes to it", async (t) => {
  let built = new Set();
  const { p, errors, row, at } = await viewer(t, { timeUrl: TIME }, (at, asked) => (asked.has("stored") ? null : built.has(at) ? pictured(at) : bare(at, { taking: true })), { list: [0, 1, 2, 3, 4].map(commit) });
  const date = (i) => p.locator("#timeDays .time-day").nth(i), viewing = (i) => p.waitForFunction((id) => document.querySelector(`#changesList .change[data-id="${id}"] .stop-on`).classList.contains("is-on"), commit(i).id, { timeout: 15000 });
  await date(2).click();
  await row(2).locator(".stop-on.is-building").waitFor();
  await date(1).click();
  await date(2).click();
  await date(2).click();
  built = new Set([sha(2), sha(3)]);
  await viewing(2);
  assert.equal(await at(), 2);
  // The other was left: ready, and nothing moves
  await row(3).locator(".stop-on.is-ready").waitFor();
  assert.equal(await at(), 2);
  await row(3).locator(".change-head").click();
  await viewing(3);
  assert.deepEqual(errors, []);
});

test("where the change on screen gives its place to another, a click on the other goes to it", async (t) => {
  const list = [0, 1, 2, 3, 4].map(commit), other = { ...commit(2.5), id: `commit:${"b".repeat(40)}`, label: "Its neighbour" };
  const { p, errors, row } = await viewer(t, { timeUrl: TIME }, pictured, { list });
  await row(2).locator(".change-head").click();
  await inPast(p);
  const next = list.map((c, i) => (i === 2 ? other : c));
  await p.evaluate((changes) => vibegardenTest.receive({ stage: null, notice: null, changes }), { key: "k1", list: next, stops: next.map((c) => ({ id: c.id, commit: c.id.slice(7), state: "ready" })), reading: false, failed: null });
  const its = p.locator(`#changesList .change[data-id="${other.id}"]`);
  await its.waitFor();
  assert.equal(await its.locator(".stop-on.is-on").count(), 0, "it isn't the one on screen");
  await its.locator(".change-head").click();
  await its.locator(".stop-on.is-on").waitFor({ timeout: 15000 });
  assert.deepEqual(errors, []);
});
