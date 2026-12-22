// The time machine: the app as a day's last commit had it (treeAt in
// src/garden.mjs) and a day picked in Changes (src/viewer/time.js). A
// version's pictures need its dev server, which the app here hasn't got: the
// garden's own words for that are what is checked
import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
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
const git = (root, ...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "Sam", GIT_AUTHOR_EMAIL: "sam@example.invalid", GIT_COMMITTER_NAME: "Sam", GIT_COMMITTER_EMAIL: "sam@example.invalid" } }).trim();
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
  const b = { ...a, out: `${a.out}-ahead` }, ahead = garden(t, b, { daysAhead: true });
  await ahead.start();
  await ahead.historyDone();
  assert.ok(!existsSync(join(b.out, "time")), "not before the host says the newest changes are compared");
  ahead.readDaysAhead();
  assert.ok(await until(() => existsSync(join(b.out, "time", a.first, "tree.json")) && existsSync(join(b.out, "time", a.last, "tree.json"))));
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
const DAY = 86400e3, sha = (i) => String(i).padStart(40, "a");
const commit = (i) => ({ id: `commit:${sha(i)}`, kind: "commit", at: new Date(Date.now() - i * 40 * DAY - 60e3).toISOString(), label: `Change ${i}`, labelFrom: "subject", by: "Lovable", files: [], pages: ["/"], byPage: {}, changes: 1, added: 1, removed: 0 });
async function viewer(t, live, answer) {
  const browser = await launch();
  t.after(() => browser.close());
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })).newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route(`${TIME}*`, (route) => route.fulfill({ headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: JSON.stringify(answer(new URL(route.request().url()).searchParams.get("at"))) }));
  const changes = { key: "k0", list: [0, 1, 2].map(commit), more: false, reading: false, failed: null };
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
