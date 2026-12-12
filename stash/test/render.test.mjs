import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import zlib from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createServer } from "node:http";
import { launchBrowser as launch } from "../src/browser.mjs";
import { renderHtml } from "../src/render.mjs";
import { KINDS } from "../src/tests/rubric.mjs";
import { brokenPrompt, changedPrompt, noTestsPrompt, noTestsRequest, promptContext } from "../src/prompts.mjs";
import { sampleGraph, withBackendChanges } from "./fixtures/sample-graph.mjs";
import { shownTest as shownName } from "../src/tests/plain.mjs";

// ---------- Helpers -----------------------------------------------------------------------------
const tests = (graph, role) => graph.nodes.filter((n) => n.type === "test" && (!role || n.role === role));
const pending = (n) => n.status === "missing" || n.status === "not-run";
// The line over the tree, worked out from the graph: every journey, every test
function headlineOf(graph) {
  const all = tests(graph), works = all.filter((n) => n.status === "passed").length;
  return { all: all.length, works, broken: all.filter((n) => n.status === "failed").length, pending: all.filter(pending).length };
}
// The journey the viewer opens on, with nothing remembered: the one with the most broken tests
const openingRole = (graph) => graph.roles.map((r) => r.name).reduce((a, b) => (tests(graph, b).filter((n) => n.status === "failed").length > tests(graph, a).filter((n) => n.status === "failed").length ? b : a));

async function newPage(t, options = {}) {
  const browser = await launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return { context, page, errors };
}
// The tree has grown and its page points are shown
const grown = (page) => page.waitForFunction(() => document.querySelectorAll(".pt").length && [...document.querySelectorAll(".pt")].every((b) => b.style.opacity === ""), null, { timeout: 5000 });
const heading = (page, text) => page.waitForFunction((t) => document.querySelector("#detail h2")?.textContent === t, text, { timeout: 3000 });
// A journey is picked by who, then by state; a row with one choice is plain text
async function pickJourney(page, graph, name) {
  const user = graph.roles.find((r) => r.name === name).user;
  const who = page.locator("#journey-user");
  if ((await who.evaluate((e) => e.tagName)) === "SELECT" && (await who.inputValue()) !== user) await who.selectOption(user);
  await page.waitForFunction((n) => { const s = document.getElementById("journey-state"); return s && (s.tagName !== "SELECT" || [...s.options].some((o) => o.value === n)); }, name, { timeout: 3000 });
  const state = page.locator("#journey-state");
  if ((await state.evaluate((e) => e.tagName)) === "SELECT" && (await state.inputValue()) !== name) await state.selectOption(name);
}
async function fillSearch(page, value) {
  const trigger = page.locator("#searchTrigger");
  if (await trigger.isVisible()) await trigger.click();
  await page.locator("#search").fill(value);
}


// Details starts closed in a replay; its button over the replay opens it,
// and it stays open from one replay to the next
async function showDetails(page) {
  if (await page.locator("#detailPanel").evaluate((p) => p.classList.contains("open"))) return;
  await page.locator("#detailsToggle").click();
  await page.waitForFunction(() => document.getElementById("detailPanel").classList.contains("open"), null, { timeout: 3000 });
}
// A test as the viewer names it, found by its title in the sample
const nameOf = (graph, label, role = "member") => shownName(graph, graph.nodes.find((n) => n.type === "test" && n.role === role && n.label === label));
const testId = (graph, label, role = "member") => graph.nodes.find((n) => n.type === "test" && n.role === role && n.label === label).id;
const modeIs = (page, m) => page.waitForFunction((m) => document.querySelector(".app").dataset.mode === m, m, { timeout: 3000 });
// A page on the tree: one press replays the way there
// and opens Details beside it
async function replayPage(page, label) {
  await page.locator(`.pt[aria-label^="${label},"]`).dispatchEvent("click");
  await heading(page, label);
  await modeIs(page, "replay");
  await showDetails(page);
}

// ---------- The page ----------------------------------------------------------------------------
test("rendered page inlines its viewer and escapes the data", () => {
  const graph = sampleGraph();
  graph.nodes[0].label = "</script><script>alert(1)</script>";
  const html = renderHtml(graph);
  assert.match(html, /Sitemap of the app, drawn as a tree/);
  assert.equal((html.match(/<\/script>/g) || []).length, 3, "only the theme, data and viewer tags close");
  assert.ok(!html.includes("<script>alert(1)"));
});

// The viewer is joined from parts, and another session may be editing them:
// the joined script, test hooks or not, must still parse
test("the joined viewer script parses", () => {
  for (const testHooks of [false, true]) {
    const script = renderHtml(sampleGraph(), { testHooks }).match(/<script>((?:(?!<script>)[\s\S])*)<\/script>\s*<\/body>/)[1];
    assert.doesNotThrow(() => new Function(script), `the viewer script parses${testHooks ? " with test hooks" : ""}`);
  }
});

test("the tree draws, selects, searches and switches journeys without errors", async (t) => {
  const graph = sampleGraph();
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-render-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, "index.html"), renderHtml(graph));
  const server = createServer(async (req, res) => {
    if (req.url !== "/") { res.statusCode = 404; return res.end(); }
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(await readFile(join(dir, "index.html")));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const { page, errors } = await newPage(t);
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await grown(page);

  const member = graph.nodes.filter((n) => n.role === "member");
  const nm = (label) => nameOf(graph, label), row = (label) => page.locator(`#detail .sc-row[data-id="${testId(graph, label)}"]`);
  assert.equal(await page.locator(".pt").count(), member.filter((n) => n.type === "page").length);
  // Points land inside the stage
  const inside = await page.evaluate(() => {
    const s = document.getElementById("stage").getBoundingClientRect();
    return [...document.querySelectorAll(".pt")].every((b) => { const r = b.getBoundingClientRect(); const x = r.x + r.width / 2, y = r.y + r.height / 2; return x >= s.left && x <= s.right && y >= s.top && y <= s.bottom; });
  });
  assert.ok(inside, "every page point is drawn inside the stage");

  // A pending page says so; an opened page says nothing at rest
  assert.equal(await page.locator('.pt[aria-label^="Enterprise,"] .tag .st').textContent(), "Pending");
  assert.equal(await page.locator('.pt[aria-label^="Home,"] .tag .st').count(), 0);

  // Leaves are tests. Project carries 14, so it folds; its clusters still
  // say what is broken, in words
  const P = "p:member:/dashboard/projects/:id";
  const leavesOf = (id, sel = "") => page.locator(`.leaf${sel}[data-page="${id}"]`);
  assert.equal(await leavesOf(P, ":not(.cluster)").count(), 0, "a page with 14 tests is folded");
  assert.ok(await leavesOf(P, ".cluster").count() >= 1);
  assert.match(await page.locator(`.leaf.cluster[data-page="${P}"] .counts .f`).first().textContent(), /^\d+ broken$/, "a cluster says how many are broken");
  // Zooming in unfolds crowded pages; zooming out folds them again
  const single = () => page.locator(".leaf:not(.cluster)").count();
  const atFit = await single();
  const pts = () => page.locator(".pt").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y)]; }));
  const fitted = await pts();
  const box = await page.locator("#stage").boundingBox();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5);
  await page.mouse.wheel(0, -600);
  await page.waitForTimeout(300);
  const zoomedIn = await single();
  assert.ok(zoomedIn > atFit, `zooming in unfolds leaves (${atFit} → ${zoomedIn})`);
  // Zooming out stops at the fitted tree, back where it started, however
  // far the wheel goes
  for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 600); await page.waitForTimeout(80); }
  await page.waitForTimeout(300);
  assert.deepEqual(await pts(), fitted, "zooming out stops at the fitted view");
  assert.ok(await single() < zoomedIn, "zooming back out folds them again");
  // f still fits the tree after a pan and zoom
  await page.mouse.wheel(0, -600);
  await page.mouse.move(box.x + box.width * 0.6 + 120, box.y + box.height * 0.5 + 40, { steps: 4 });
  await page.keyboard.press("f");
  await page.waitForTimeout(1000);
  assert.deepEqual(await pts(), fitted, "f fits the tree again");

  // Picking a page on the tree replays the way there at once; Esc comes
  // back to the whole tree with nothing chosen
  const detail = () => page.locator("#detail").textContent();
  const sectionBox = () => page.locator('.pt[aria-label^="Project,"]').evaluate((b) => { const r = b.getBoundingClientRect(); return { x: r.x, y: r.y }; });
  await page.locator('.pt[aria-label^="Project,"]').click({ force: true });
  await heading(page, "Project");
  await modeIs(page, "replay");
  // Details waits behind its button, so the replay has the room; once
  // opened it stays open from replay to replay
  assert.equal(await page.locator("#detailPanel").evaluate((p) => p.classList.contains("open")), false, "Details starts closed in a replay");
  assert.equal(await page.locator("#detailsToggle").getAttribute("aria-expanded"), "false");
  const replayWidth = () => page.locator("#replay").evaluate((r) => r.getBoundingClientRect().width);
  // With the Sitemap folded too, it runs edge to edge
  const wide = await replayWidth();
  assert.ok(wide > 1380, "the replay runs from edge to edge");
  await showDetails(page);
  assert.equal(await page.locator("#detailsToggle").getAttribute("aria-expanded"), "true");
  await page.waitForFunction((w) => document.getElementById("replay").getBoundingClientRect().width < w - 300, wide, { timeout: 3000 });
  await page.keyboard.press("Escape");
  await modeIs(page, "tree");
  await page.waitForFunction(() => !document.querySelector(".app").hasAttribute("data-focus") && !document.querySelector(".pt.selected"), null, { timeout: 3000 });
  await page.waitForTimeout(1000);
  // A folded cluster zooms in on its section: the tree stays, Details opens
  // beside it, the page's leaves open
  const cluster = page.locator(`.leaf.cluster[data-page="${P}"]`).first();
  await cluster.dispatchEvent("click");
  await heading(page, "Project");
  assert.equal(await page.locator(".app").getAttribute("data-mode"), "tree");
  assert.equal(await page.locator(".app").getAttribute("data-focus"), "");
  assert.ok(await page.locator("#detailPanel").evaluate((p) => p.classList.contains("open")), "Details opens beside the section");
  assert.equal(await page.locator(".pt.selected").count(), 1);
  await page.waitForTimeout(1000);
  const leafSize = await page.locator(`.leaf.open:not(.cluster)[data-page="${P}"]`).first().evaluate((b) => b.offsetWidth);
  assert.ok(leafSize > 24, "zoomed in, a leaf's button grows with the leaf");
  const free = await page.locator("#detailPanel").boundingBox(), sec = await sectionBox();
  assert.ok(sec.x < free.x - 40, "the section is framed clear of Details");
  // Bare ground zooms back out with nothing chosen; the cluster again zooms in
  let bare = null;
  for (let y = 90; y < 800 && !bare; y += 40) for (let x = 340; x < free.x - 20 && !bare; x += 40) {
    await page.mouse.move(x, y);
    if (await page.evaluate(([x, y]) => !document.getElementById("stage").classList.contains("on-section") && document.elementFromPoint(x, y)?.id === "tree", [x, y])) bare = { x, y };
  }
  assert.ok(bare, "some ground is bare");
  await page.mouse.click(bare.x, bare.y);
  await page.waitForFunction(() => !document.querySelector(".app").hasAttribute("data-focus") && !document.querySelector("#detailPanel").classList.contains("open") && !document.querySelector(".pt.selected"), null, { timeout: 3000 });
  await page.waitForTimeout(1000);
  await cluster.dispatchEvent("click");
  await heading(page, "Project");
  await page.waitForTimeout(1000);
  // Picking the section zoomed in on replays the way there from the root:
  // the tree shrinks into a card at the bottom left, the main view plays,
  // Details lists its tests. (Up close a leaf can lie over the middle of
  // the stem, so the page's own button is pressed)
  await page.locator('.pt[aria-label^="Project,"]').dispatchEvent("click");
  await modeIs(page, "replay");
  // Home › Log in › Dashboard › Projects › Project
  assert.equal(await page.locator("#steps li").count(), 5);
  assert.equal(await page.locator("#stepCount").textContent(), "5 / 5");
  assert.equal(await page.locator("#replayTitle").textContent(), "Project");
  assert.match(await page.locator("#view .caption").textContent(), /Open project/);
  assert.equal(await page.locator('#detail .sc-row[data-id^="test:"], #detail .sc-row[data-id^="missing:"]').count(), 14);
  const outline = page.locator("#outline"), currentPage = outline.locator('[aria-current="page"]');
  assert.deepEqual((await outline.locator("button").evaluateAll((bs) => bs.map((b) => b.dataset.id))).sort(), member.filter((n) => n.type === "page").map((n) => n.id).sort());
  assert.equal(await outline.locator(".g, .sc-row").count(), 0, "the outline has no test badges or rows");
  assert.equal(await currentPage.getAttribute("data-id"), P);
  const projectRoute = () => outline.locator(`button[data-id="${P}"]`).evaluate((b) => b.style.getPropertyValue("--tube-route"));
  const unfilteredRoute = await projectRoute();
  assert.ok(await page.locator(".pt.selected").count() === 1);
  await page.waitForFunction(() => {
    const stage = document.getElementById("stage"), tree = stage.getBoundingClientRect(), back = document.getElementById("back").getBoundingClientRect();
    return getComputedStyle(stage).visibility === "visible" && getComputedStyle(stage).clipPath !== "inset(0px)" &&
      Math.abs(tree.x + tree.width / 2 - back.x - back.width / 2) < 2 &&
      Math.abs(tree.y + tree.height / 2 - back.y - back.height / 2) < 2;
  }, null, { timeout: 3000 });
  const home = page.locator(".replay-head #home");
  assert.equal(await home.getAttribute("aria-label"), "Back to the sitemap");
  const homeBox = await home.boundingBox(), titleBox = await page.locator("#replayTitle").boundingBox();
  assert.ok(homeBox.x + homeBox.width < titleBox.x, "the home button sits left of the replay title");
  const treeButton = page.locator(".timeline #back"), tube = page.locator("#tube");
  assert.equal(await treeButton.locator("svg").count(), 0, "the live canvas supplies the miniature");
  assert.equal(await page.locator("#stage").evaluate((stage) => stage.inert), true, "the miniature leaves the back button clickable");
  await page.waitForFunction(() => getComputedStyle(document.getElementById("tube")).opacity === "1", null, { timeout: 3000 });
  const card = await tube.boundingBox(), back = await treeButton.boundingBox();
  assert.ok(card.x < 40 && card.height < 320 && card.x + card.width < back.x, "the map stays in a separate card left of the tree button");
  assert.ok(await page.evaluate(() => [...document.querySelectorAll(".pt")].every((b) => !b.checkVisibility({ visibilityProperty: true }))), "the tree's page points are hidden in replay");
  assert.equal(await page.locator(".tube-st.here").getAttribute("aria-label"), "Project, open");
  assert.equal(await page.locator("[data-card], .cardmode").count(), 0, "the card has no mode switch");
  // The page end-on sits at the foot of Details, centred: a leaf per
  // test round the cut, a ring per behavior inside it
  const xs = await page.locator("#xsec").boundingBox(), dp = await page.locator("#detailPanel").boundingBox();
  assert.ok(Math.abs(xs.y + xs.height - (dp.y + dp.height)) < 2 && Math.abs(xs.x + xs.width - (dp.x + dp.width)) < 2, "the end-on view is at the foot of Details");
  assert.equal(await page.locator("#xsHits .xleaf").count(), 14);
  assert.equal(await page.locator("#xsHits .xring").count(), 5);
  assert.match(await page.locator("#xsFoot").textContent(), /Project14 tests · 2 broken · 5 behaviours/);
  assert.equal(await page.locator("#xsTitle").textContent(), "Layers of your page");
  assert.ok(!/ring/i.test(await page.locator("#xsHits").evaluate((e) => [...e.querySelectorAll("[aria-label]")].map((b) => b.getAttribute("aria-label")).join(" "))), "the word ring is not shown");
  // Hovering a leaf names it in a popup over the view; clicking a ring opens its behavior
  assert.equal(await page.locator("#xsFoot").evaluate((e) => getComputedStyle(e).opacity), "0", "the popup is hidden at rest");
  const renaming = page.locator(`#xsHits .xleaf[data-id="${testId(graph, "Renaming saves")}"]`);
  assert.equal(await renaming.getAttribute("aria-label"), `Test: ${nm("Renaming saves")} · Works`);
  await renaming.hover();
  await page.waitForFunction(() => getComputedStyle(document.getElementById("xsFoot")).opacity === "1");
  assert.equal(await page.locator("#xsFoot").textContent(), `${nm("Renaming saves")}Test · Works`);
  await page.locator('#xsHits .xring[aria-label*="Retries a failed load twice"]').focus();
  await page.keyboard.press("Enter");
  await heading(page, "Retries a failed load twice");
  assert.equal(await page.locator('#xsHits .xring[aria-pressed="true"]').getAttribute("aria-label"), "Behaviour · Retries a failed load twice · Broken");
  // And a leaf opens its test
  await renaming.click();
  await heading(page, nm("Renaming saves"));
  await page.locator('.pt[aria-label^="Project,"]').dispatchEvent("click");
  await heading(page, "Project");

  // A page already on the way is a moment in this replay: it jumps there
  await page.locator('.pt[aria-label^="Home,"]').dispatchEvent("click");
  await heading(page, "Home");
  assert.equal(await page.locator("#stepCount").textContent(), "1 / 5");
  await page.locator('.pt[aria-label^="Project,"]').dispatchEvent("click");
  await heading(page, "Project");

  // A page's tests and what its coding agent needs are two tabs in Details
  const tabs = page.locator('#detail [role="tab"]');
  assert.deepEqual(await tabs.locator("span:first-child").allTextContents(), ["Tests", "Agent"]);
  await tabs.filter({ hasText: "Tests" }).click();
  assert.ok(await page.locator("#tabpanel-agent").isHidden(), "the agent's facts wait behind their tab");
  await tabs.filter({ hasText: "Agent" }).click();
  assert.ok(await page.locator("#tabpanel-tests").isHidden());
  // The arrow keys move between the tabs, not between replay steps
  const steps = await page.locator("#stepCount").textContent();
  await page.keyboard.press("ArrowLeft");
  assert.equal(await page.locator('#detail [role="tab"][aria-selected="true"]').getAttribute("data-tab"), "tests");
  assert.equal(await page.locator("#stepCount").textContent(), steps);
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.locator('#detail [role="tab"][aria-selected="true"]').getAttribute("data-tab"), "agent");
  // The Agent tab says what it is for, then the facts, the code as cards
  // and what changed as a timeline
  const agentTab = page.locator("#tabpanel-agent");
  assert.equal(await agentTab.locator(".agent-lead").textContent(), "What your coding agent needs to work on this page.");
  assert.match(await agentTab.locator(".facts").innerText(), /Kind of page\s+One thing, opened from a list/);
  assert.equal(await agentTab.locator(".place strong").first().textContent(), ":id.tsx");
  assert.equal(await agentTab.locator(".place .place-line").first().textContent(), "line 12");
  assert.deepEqual(await agentTab.locator("h4").allTextContents(), ["Where it is in the code", "What changed"]);
  assert.match(await agentTab.locator(".tl-item").first().innerText(), /Changed yesterday\s+Code changed by Lovable\s+Add an archive button to projects/);
  assert.match(await agentTab.locator('.tl-item a[href^="https://github.com/sample/app/commit/"]').textContent(), /See the commit/);
  await tabs.filter({ hasText: "Tests" }).click();
  // Behaviours have no tab: each opens from its ring in the end-on view,
  // in Details, while the replay stays on its step
  const ring = (title) => page.locator(`#xsHits .xring[aria-label*="${title}"]`);
  const at = await page.locator("#stepCount").textContent();
  await ring("Retries a failed load twice").focus();
  await page.keyboard.press("Enter");
  await heading(page, "Retries a failed load twice");
  assert.equal(await page.locator("#stepCount").textContent(), at, "the replay stays on its step");
  assert.equal(await currentPage.getAttribute("data-id"), P);
  const said = await detail();
  assert.match(said, /Behaviour on Project.*Broken.*You won’t see this happen\. It happens when: the project request fails with a 5xx\..*Tests that show it/s);
  assert.ok(said.includes(nm("Load error is shown")) && said.includes(nm("Timeout offers a retry")), said);
  // Its up link goes back to the page, on its Tests tab
  assert.equal(await page.locator("#detail .up").getAttribute("title"), "Back to Project");
  await page.locator("#detail .up").click();
  await heading(page, "Project");
  assert.equal(await page.locator('#detail [role="tab"][aria-selected="true"]').getAttribute("data-tab"), "tests");
  // One no test shows says so, and hands over the words for the agent
  await ring("Polls run status every 10 s").focus();
  await page.keyboard.press("Enter");
  await heading(page, "Polls run status every 10 s");
  assert.match(await detail(), /No test shows this yet\./);
  assert.equal(await page.locator("#detail > .detail-body > .copy").count(), 1);

  // A test's replay is its own steps and the result, from its first step.
  // It is named by what it checks
  await page.locator('.pt[aria-label^="Project,"]').dispatchEvent("click");
  await heading(page, "Project");
  await ring("Retries a failed load twice").focus();
  await page.keyboard.press("Enter");
  await heading(page, "Retries a failed load twice");
  await row("Load error is shown").click();
  await heading(page, nm("Load error is shown"));
  const loadError = member.find((n) => n.label === "Load error is shown");
  assert.equal(await currentPage.getAttribute("data-id"), P, "the owning page stays selected during a test");
  assert.equal(await page.locator("#replayTitle").textContent(), nm("Load error is shown"));
  assert.equal(await page.locator("#steps li").count(), 3);
  assert.equal(await page.locator("#stepCount").textContent(), "1 / 3");
  assert.match(await detail(), new RegExp(`Stopped at step 2: ${loadError.broken.saw}`));
  // Its name in the test file is on the Agent tab
  await tabs.filter({ hasText: "Agent" }).click();
  assert.match(await page.locator("#tabpanel-agent .facts").innerText(), /Its name\s+Load error is shown/);
  await tabs.filter({ hasText: "Steps" }).click();
  // ] and [ step through the page's tests
  await page.keyboard.press("]");
  await heading(page, nm("Timeout offers a retry"));
  await page.keyboard.press("[");
  await heading(page, nm("Load error is shown"));
  // A test's up link goes back to its page, on the Tests tab
  assert.equal(await page.locator("#detail .up").textContent(), "‹Project");
  await page.locator("#detail .up").click();
  await heading(page, "Project");
  assert.equal(await page.locator('#detail [role="tab"][aria-selected="true"]').getAttribute("data-tab"), "tests");
  assert.equal(await page.locator("#replayTitle").textContent(), "Project");

  // A replay opened from a section goes back to that section; Esc again
  // leaves the tree with nothing chosen: no trail, no tag, the page folds again
  await page.keyboard.press("Escape");
  await modeIs(page, "tree");
  await heading(page, "Project");
  assert.equal(await page.locator(".app").getAttribute("data-focus"), "");
  await page.keyboard.press("Escape");
  await page.waitForFunction((id) => !document.querySelector(".pt.selected") && !document.querySelector(".leaf.open") && document.querySelectorAll(`.leaf:not(.cluster)[data-page="${id}"]`).length === 0, P, { timeout: 3000 });

  // A broken test replays its test: its steps, then the verdict in plain words
  await page.locator('.pt[aria-label^="Project,"]').dispatchEvent("click");
  await heading(page, "Project");
  await tabs.filter({ hasText: "Tests" }).click();
  await row("Archiving moves it to the archive").click();
  await heading(page, nm("Archiving moves it to the archive"));
  assert.equal(await page.locator("#replayTitle").textContent(), nm("Archiving moves it to the archive"));
  assert.equal(await page.locator("#stepCount").textContent(), "1 / 3");
  await page.locator("#steps li").nth(2).locator("button").click();
  await page.waitForFunction(() => document.getElementById("stepCount").textContent === "3 / 3", null, { timeout: 3000 });
  const verdict = await page.locator("#view").textContent();
  assert.ok(/Broken/.test(verdict) && verdict.includes(nm("Archiving moves it to the archive")), verdict);
  assert.match(verdict, /What we checked.*Ends up on \/dashboard\/projects\/:id.*The text “Saved” showsDidn't see the text “Saved”/s);
  assert.ok(!verdict.includes("Nothing matched"), "the raw error stays on the Agent tab");
  assert.equal(await page.locator("#view .verdict .copy.primary").count(), 1);
  // ] and [ step through the page's leaves
  await page.keyboard.press("]");
  await heading(page, nm("Project opens with its runs"));
  await page.keyboard.press("[");
  await heading(page, nm("Archiving moves it to the archive"));

  // A test never written is named for what it would try, and says no one has
  await fillSearch(page, "sign up");
  await page.keyboard.press("Enter");
  await heading(page, "Sign up");
  await tabs.filter({ hasText: "Tests" }).click();
  await page.locator("#detail .sc-row", { hasText: "Getting back on track after a failed save" }).click();
  await heading(page, "Getting back on track after a failed save");
  assert.equal(await page.locator("#stepCount").textContent(), "1 / 1");
  assert.match(await page.locator("#view").textContent(), /No one has tried getting back on track after a failed save yet/);
  await fillSearch(page, "");
  await page.locator("#search").blur();

  // Esc grows the tree back into the main view
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "tree" && document.getElementById("stage").getBoundingClientRect().width > 1400, null, { timeout: 3000 });

  // The leaf toggles start on and can be combined in the tree and outline.
  const worksToggle = page.getByRole("button", { name: /^Works \d+$/ });
  const brokenToggle = page.getByRole("button", { name: /^Broken \d+$/ });
  const pendingToggle = page.getByRole("button", { name: /^Pending \d+$/ });
  const enabled = () => page.locator('[data-filter][aria-pressed="true"]').evaluateAll((buttons) => buttons.map((b) => b.dataset.filter));
  const drawn = () => page.evaluate(() => ({ leaves: [...document.querySelectorAll(".leaf")].map((b) => b.classList[1]), pages: [...document.querySelectorAll(".pt")].map((b) => b.dataset.id) }));
  assert.deepEqual(await enabled(), ["works", "failing", "gaps"]);
  // A note under them says what the three words mean, the one pointed at in full
  const filterNote = page.locator("#filterNote");
  const atRest = "Each leaf is a test. Works: it passed. Broken: it failed. Pending: not tested yet.";
  assert.equal(await filterNote.textContent(), atRest);
  await pendingToggle.hover();
  assert.match(await filterNote.textContent(), /^Pending: not tested yet\./);
  await page.mouse.move(700, 450);
  assert.equal(await filterNote.textContent(), atRest);
  await worksToggle.click();
  await grown(page);
  assert.deepEqual(await enabled(), ["failing", "gaps"]);
  const mixed = await drawn();
  assert.ok(mixed.leaves.includes("failed") && mixed.leaves.some((s) => s === "missing" || s === "not-run"));
  assert.ok(!mixed.leaves.includes("passed"));

  // The outline filters to broken pages, keeping their ancestors.
  await pendingToggle.click();
  const shown = () => page.locator("#outline li:not([hidden]) > button").evaluateAll((bs) => bs.map((b) => b.title));
  const failing = await shown();
  assert.ok(failing.includes("/pricing") && failing.includes("/dashboard/team") && failing.includes("/dashboard"), failing.join(","));
  assert.ok(!failing.includes("/docs") && !failing.includes("/pricing/enterprise"), failing.join(","));
  assert.ok(unfilteredRoute && await projectRoute() === unfilteredRoute, "filtering does not recolour a page's route");
  await grown(page);
  const broken = await drawn();
  assert.ok(broken.leaves.length && broken.leaves.every((s) => s === "failed"), broken.leaves.join(","));

  // Every leaf can be hidden, then brought back by its own toggle.
  await brokenToggle.click();
  await grown(page);
  assert.deepEqual(await enabled(), []);
  assert.deepEqual((await drawn()).leaves, []);
  assert.deepEqual(await shown(), []);
  await pendingToggle.click();
  assert.ok((await shown()).includes("/pricing/enterprise"));
  await grown(page);
  const gaps = await drawn();
  assert.ok(gaps.leaves.length && gaps.leaves.every((s) => s === "missing" || s === "not-run"), gaps.leaves.join(","));
  assert.ok(broken.pages.length < gaps.pages.length);
  await worksToggle.click();
  await pendingToggle.click();
  await grown(page);
  const works = await drawn();
  assert.ok(works.leaves.length && works.leaves.every((s) => s === "passed"), works.leaves.join(","));
  // The counts stay the whole journey's
  assert.equal(await page.locator("#nGaps").textContent(), String(member.filter((n) => n.type === "test" && pending(n)).length));
  assert.equal(await page.locator("#nWorks").textContent(), String(member.filter((n) => n.type === "test" && n.status === "passed").length));
  await brokenToggle.click();
  await pendingToggle.click();
  await grown(page);
  assert.deepEqual(await enabled(), ["works", "failing", "gaps"]);
  assert.equal((await drawn()).pages.length, member.filter((n) => n.type === "page").length);

  // Search finds tests too
  await fillSearch(page, "annual toggle");
  assert.ok(await page.locator("#results [role=option]").count() >= 1);
  assert.ok((await page.locator("#results").textContent()).includes(nm("Annual toggle halves the price")), "a test is listed by what it checks");
  await fillSearch(page, "");

  // Search marks matches and filters the outline
  await fillSearch(page, "security");
  assert.ok(await page.locator(".pt.match").count() >= 1);
  assert.ok(await page.locator(".pt.dim").count() > 0);
  assert.ok(await page.locator("#outline li:not([hidden])").count() < await page.locator("#outline li").count());
  await fillSearch(page, "");

  // The search box lists results; the keyboard picks one into the details
  await fillSearch(page, "secur");
  assert.ok(await page.locator("#results [role=option]").count() >= 1);
  await page.keyboard.press("Enter");
  await heading(page, "Security");
  assert.equal(await page.locator(".app").getAttribute("data-mode"), "replay");
  assert.equal(await page.locator("#detailPanel").getByRole("navigation").count(), 0, "Details opens directly on the page content");
  assert.ok(await page.locator("#results").evaluate((e) => e.hidden), "the results close once one is picked");
  await fillSearch(page, "");

  // Search finds behaviors and opens them in Details; their page lists all nine
  await fillSearch(page, "remembers the current");
  assert.match(await page.locator("#results").textContent(), /Remembers the current stepBehaviour · Onboarding/);
  await page.keyboard.press("Enter");
  await heading(page, "Remembers the current step");
  assert.match(await detail(), /Behaviour on Onboarding/);
  await fillSearch(page, "");
  // In a replay the Sitemap folds into a drawer; its button opens it
  assert.equal(await page.locator("#pagesPanel").evaluate((p) => p.classList.contains("open")), false, "the Sitemap folds away in a replay");
  await page.getByRole("button", { name: "Sitemap", exact: true }).click();
  await page.locator('#outline button[aria-current="page"]').click();
  await heading(page, "Onboarding");
  assert.equal(await page.locator("#pagesPanel").evaluate((p) => p.classList.contains("open")), false, "picking a page folds it again");
  assert.equal(await page.locator("#xsHits .xring").count(), 8, "seven rings and one for the rest");
  assert.match(await page.locator("#xsFoot").textContent(), /9 behaviours/);

  // One screen: nothing scrolls the page, the panels scroll inside themselves
  const fits = () => page.evaluate(() => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth);
  assert.ok(await fits(), "the wide layout fits the window");

  // Another journey regrows its own tree, back in the tree view; in a
  // replay the journey pickers are in the Sitemap's drawer
  await page.getByRole("button", { name: "Sitemap", exact: true }).click();
  assert.deepEqual(await page.locator("#journey-user option").allTextContents(), ["Member", "Visitor"]);
  assert.equal(await page.locator("#journey-state").textContent(), "Signed in");
  await page.locator("#journey-user").focus();
  await page.locator("#journey-user").selectOption("Visitor");
  await page.waitForFunction(() => document.getElementById("journey-state")?.textContent === "Signed out", null, { timeout: 3000 });
  assert.equal(await page.locator("#journey-user").evaluate((e) => document.activeElement === e), true, "focus stays on the dropdown");
  await page.waitForFunction(() => /gated/.test(document.getElementById("stageNote").textContent), null, { timeout: 3000 });
  assert.ok(await page.locator(".pt.blocked").count() > 0);
  assert.equal(await page.locator(".app").getAttribute("data-mode"), "tree");

  assert.deepEqual(errors, []);

  // A phone: the tree alone, panels open as sheets from the dock. Member's
  // Project folds, so there is a cluster to zoom in on
  await page.locator("#journey-user").selectOption("Member");
  await page.waitForFunction(() => document.getElementById("journey-state")?.textContent === "Signed in", null, { timeout: 3000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await grown(page);
  assert.ok(await fits(), "the phone layout fits the window");
  assert.equal(await page.locator(".panel.open").count(), 0);
  // A folded cluster zooms in, with Details as a sheet
  const phoneCluster = page.locator(".leaf.cluster").first(), folded = await phoneCluster.getAttribute("data-page");
  await phoneCluster.dispatchEvent("click");
  await page.waitForFunction(() => document.querySelector(".app").hasAttribute("data-focus"), null, { timeout: 3000 });
  assert.deepEqual(await page.locator(".panel.open").evaluateAll((ps) => ps.map((p) => p.id)), ["detailPanel"], "a section opens with its Details as a sheet");
  assert.equal(await page.locator(".app").getAttribute("data-mode"), "tree");
  assert.ok(await page.locator('[data-panel="detailPanel"]').isVisible(), "the dock offers Details");
  await page.locator(`.pt[data-id="${folded}"]`).dispatchEvent("click");
  await modeIs(page, "replay");
  assert.equal(await page.locator(".panel.open").count(), 0, "the replay fills the phone; details wait in the dock");
  assert.ok(await fits(), "the phone replay fits the window");
  await page.locator('[data-panel="detailPanel"]').click();
  assert.deepEqual(await page.locator(".panel.open").evaluateAll((ps) => ps.map((p) => p.id)), ["detailPanel"]);
  await page.locator('[data-panel="pagesPanel"]').click();
  assert.deepEqual(await page.locator(".panel.open").evaluateAll((ps) => ps.map((p) => p.id)), ["pagesPanel"], "one sheet at a time");
  assert.deepEqual(errors, []);
});

// ---------- First sight -------------------------------------------------------------------------
test("the summary counts the whole app and opens tests from its footer lists", async (t) => {
  const graph = sampleGraph();
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(graph));
  await grown(page);

  // No ring on the tree, no end-on view until a page opens, no card mode switch
  assert.equal(await page.locator("[data-card], .cardmode").count(), 0);
  assert.equal(await page.locator("#xsec").isVisible(), false);
  assert.equal(await page.locator(".app").getAttribute("data-card"), null);

  // One line for the whole app, across journeys, with a noun on every count
  const h = headlineOf(graph);
  assert.ok(h.broken > 0 && h.pending > 0, "the sample has broken and pending tests");
  const line = await page.locator("#headLine").textContent();
  for (const count of [`${h.all} tests`, `${h.works} work`, `${h.broken} broken`, `${h.pending} pending`]) assert.ok(line.includes(count), `the headline says ${count}: ${line}`);
  assert.ok(await page.locator("footer#summary").isVisible());
  assert.ok((await page.locator("body").innerText()).includes(`${h.broken} broken`), "the first screen says how many are broken");
  assert.equal(await page.locator("#summary > button:not(#theme), #summary > .copy").count(), 0);
  // Broken and pending open their lists, one row per test
  const pendingButton = page.locator('#headLine button[data-list="pending"]');
  await pendingButton.click();
  assert.equal(await pendingButton.getAttribute("aria-expanded"), "true");
  assert.equal(await page.locator("#headList h3").textContent(), `${h.pending} pending tests`);
  assert.equal(await page.locator("#headList .hl-row").count(), h.pending);
  await page.locator('#headLine button[data-list="broken"]').click();
  assert.equal(await page.locator("#headList .hl-row").count(), h.broken);
  await page.keyboard.press("Escape");
  await page.locator("#headList").waitFor({ state: "hidden", timeout: 2000 });

  // Every cluster badge counts in words and keeps its pending count
  const clusters = await page.locator(".leaf.cluster").evaluateAll((bs) => bs.map((b) => ({ id: b.dataset.id, label: b.getAttribute("aria-label"), pills: [...b.querySelectorAll(".counts b")].map((p) => [p.className, p.textContent]) })));
  assert.ok(clusters.length > 0, "the fitted tree has clusters");
  const role = openingRole(graph);
  for (const c of clusters) {
    const at = c.id.lastIndexOf(":"), pageId = c.id.slice(0, at), kind = c.id.slice(at + 1);
    const leaves = tests(graph, role).filter((n) => n.page === pageId && (kind === "all" || n.kind === kind));
    const f = leaves.filter((n) => n.status === "failed").length, m = leaves.filter(pending).length;
    for (const [, text] of c.pills) assert.match(text, /^\d+ (tests|broken|pending)$/, `${c.id}: no bare numbers`);
    if (m) assert.deepEqual(c.pills.find(([cls]) => cls === "m"), ["m", `${m} pending`], `${c.id} shows its pending count`);
    if (f) assert.deepEqual(c.pills.find(([cls]) => cls === "f"), ["f", `${f} broken`], `${c.id} shows its broken count`);
    assert.ok(c.label.includes(`${m ? `${m} pending` : `${leaves.length} test`}`), `${c.id}: ${c.label}`);
  }

  // A broken result opens its replay from the footer, named by what it checks
  await page.locator('#headLine [data-list="broken"]').click();
  const first = page.locator("#headList .hl-row").first();
  const openedId = await first.getAttribute("data-id"), opened = graph.nodes.find((n) => n.id === openedId);
  assert.equal(await first.locator("span").textContent(), shownName(graph, opened));
  await first.click();
  await modeIs(page, "replay");
  const title = await page.locator("#replayTitle").textContent();
  assert.equal(opened?.status, "failed", `${title} is a broken test`);
  assert.equal(title, shownName(graph, opened));
  await heading(page, title);
  assert.equal(await page.locator("#stepCount").textContent(), `1 / ${opened.steps.length + 1}`);
  assert.equal(await page.locator("#detail .meta .status").textContent(), "Broken");
  assert.deepEqual(errors, []);
});

test("#open=<node id> opens that test's replay, in its own journey, from a saved file and on a hash change; an unknown id changes nothing", async (t) => {
  const graph = sampleGraph();
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-open-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "index.html");
  await writeFile(file, renderHtml(graph));
  const url = pathToFileURL(file).href;
  // A passing test in a journey the viewer doesn't open on
  const opening = openingRole(graph);
  const target = tests(graph).find((n) => n.role !== opening && n.status === "passed" && n.steps?.length);
  assert.ok(target, "the sample has a passing test outside the opening journey");
  const { page, errors } = await newPage(t);
  await page.goto(`${url}#open=${encodeURIComponent(target.id)}`);
  await modeIs(page, "replay");
  assert.equal(await page.locator("#replayTitle").textContent(), shownName(graph, target));
  await heading(page, shownName(graph, target));
  // An id the graph doesn't have leaves the tree as it is (a fresh load,
  // not a hash change on the same page)
  await page.goto("about:blank");
  await page.goto(`${url}#open=${encodeURIComponent("test:guest:no-such-test")}`);
  await grown(page);
  assert.equal(await page.locator(".app").getAttribute("data-mode"), "tree");
  // A hash set while the page is open opens it too
  const other = tests(graph, opening).find((n) => n.status === "failed");
  await page.evaluate((id) => { location.hash = "open=" + encodeURIComponent(id); }, other.id);
  await modeIs(page, "replay");
  assert.equal(await page.locator("#replayTitle").textContent(), shownName(graph, other));
  // A saved file has no Changes button: there is no status to read
  assert.equal(await page.locator("#changesOpen").isVisible(), false);
  assert.deepEqual(errors, []);
});

test("a pending leaf is muted at rest and at full strength when its page is open, on hover, on focus, on a search match and when only Pending is on", async (t) => {
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true }));
  await grown(page);
  // Every leaf has been drawn once, so its muting is settled
  await page.waitForFunction(() => document.querySelectorAll(".leaf.muted").length > 0, null, { timeout: 3000 });
  await page.waitForTimeout(600);
  const state = () => page.evaluate(() => [...document.querySelectorAll(".leaf")].map((b) => ({ id: b.dataset.id, page: b.dataset.page, label: b.getAttribute("aria-label"), status: b.classList[1], cluster: b.classList.contains("cluster"), muted: b.classList.contains("muted") })));
  const rest = await state();
  const isPending = (l) => l.status === "missing" || l.status === "not-run";
  assert.ok(rest.filter(isPending).length > 0);
  assert.deepEqual(rest.filter((l) => isPending(l) && !l.muted), [], "every pending leaf is muted at rest");
  assert.deepEqual(rest.filter((l) => !isPending(l) && l.muted), [], "works and broken leaves never are");

  // A lone pending leaf that the pointer can reach, and one on another page
  const leaf = await page.evaluate(() => {
    const b = [...document.querySelectorAll(".leaf:not(.cluster).missing, .leaf:not(.cluster).not-run")].find((l) => { const r = l.getBoundingClientRect(); return r.width && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === l; });
    const r = b.getBoundingClientRect();
    return { id: b.dataset.id, page: b.dataset.page, label: b.getAttribute("aria-label"), x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  // Unwritten tests on different pages can share words, so the other one's
  // name must not hold this one's
  const name = (l) => l.label.replace(/^Test: /, "").replace(/ · Pending$/, "");
  const other = rest.find((l) => isPending(l) && l.page !== leaf.page && !l.cluster && !name(l).toLowerCase().includes(name(leaf).toLowerCase())).id;
  const sel = (id) => `.leaf[data-id="${id}"]`;
  const mutedNow = (id, on) => page.waitForFunction(([s, on]) => document.querySelector(s)?.classList.contains("muted") === on, [sel(id), on], { timeout: 2000 });
  // The drawing follows: muted leaves are drawn fainter and smaller
  // A fresh layout rebuilds the buttons' classes and the next frame puts
  // the muting back, so a leaf that stays muted is read a frame later
  const stillMuted = async (id) => { await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); return page.locator(sel(id)).evaluate((b) => b.classList.contains("muted")); };
  const drawnMute = (id) => page.evaluate((id) => vibegardenTest.model.muteK.get(id), id);
  assert.ok(await drawnMute(leaf.id) > 0.9, "drawn muted at rest");

  // Hover
  await page.mouse.move(leaf.x, leaf.y);
  await mutedNow(leaf.id, false);
  await page.waitForTimeout(400);
  assert.ok(await drawnMute(leaf.id) < 0.1, "drawn at full strength on hover");
  assert.ok(await stillMuted(other), "a leaf elsewhere stays muted");
  await page.mouse.move(20, 450);
  await mutedNow(leaf.id, true);
  // Focus
  await page.locator(sel(leaf.id)).focus();
  await mutedNow(leaf.id, false);
  await page.locator(sel(leaf.id)).blur();
  await mutedNow(leaf.id, true);
  // A search match
  await fillSearch(page, name(leaf));
  await mutedNow(leaf.id, false);
  assert.ok(await stillMuted(other), "a leaf the search misses stays muted");
  await fillSearch(page, "");
  await page.locator("#search").blur();
  await mutedNow(leaf.id, true);
  // Showing only pending results brings every pending leaf to full strength.
  await page.locator('[data-filter="works"]').click();
  await page.locator('[data-filter="failing"]').click();
  await page.waitForFunction(() => document.querySelectorAll(".leaf.muted").length === 0, null, { timeout: 2000 });
  await page.locator('[data-filter="works"]').click();
  await page.locator('[data-filter="failing"]').click();
  // The filter regrows the tree
  await grown(page);
  await mutedNow(leaf.id, true);
  // Its page open
  await page.locator(`.pt[data-id="${leaf.page}"]`).dispatchEvent("click");
  await modeIs(page, "replay");
  await page.waitForFunction((id) => { const ls = document.querySelectorAll(`.leaf[data-page="${id}"]`); return ls.length && [...ls].every((b) => !b.classList.contains("muted")); }, leaf.page, { timeout: 3000 });
  assert.ok(await stillMuted(other), "another page's pending leaf stays muted");
  assert.deepEqual(errors, []);
});

// Words for testers stay on the Agent tab. The script inlined in the
// page holds those words too, so this reads what is shown: visible text and
// aria labels, never the raw HTML
const TESTER_WORDS = [
  ["a kind name", `\\b(${KINDS.filter((k) => !["empty", "access", "custom"].includes(k)).join("|")})\\b`, "i"],
  // Plain English too ("an empty workspace name"), so only as a label
  ["a kind name", "\\b(Empty|Access|Custom)\\b", ""],
  ["a tester word", "\\bscenarios?\\b|expectation|rubric|waive|evidence", "i"],
  ["a file:line", "[\\w./-]+\\.[a-z]{1,5}:\\d+", "i"],
  ["a raw error", "locator[.(]|Timeout \\d+ms|net::|waiting for", ""],
  // How a check reads in the test file, not in plain words
  ["a raw check", "URL is|Visible:|Hidden:|Enabled:|Disabled:|Count of", ""],
];
test("no tester words outside the Agent tab, on any leaf, page or behavior", async (t) => {
  const graph = sampleGraph();
  // Exercise an unrecognised browser error in addition to the sample's
  // usual failures. The plain text and the agent details stay separate.
  const unusual = graph.nodes.find((n) => n.type === "test" && n.broken?.step);
  const raw = "locator.click: Target page, context or browser has been closed";
  unusual.broken = { ...unusual.broken, saw: `Something went wrong: ${raw}`, raw };
  // Reduced motion: every choice lands at once, with no view transition
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.setContent(renderHtml(graph));
  await grown(page);
  const found = [];
  let walked = 0;
  for (const role of graph.roles.map((r) => r.name)) {
    await pickJourney(page, graph, role);
    await grown(page);
    const out = await page.evaluate((rules) => {
      rules = rules.map(([name, src, flags]) => [name, new RegExp(src, flags)]);
      const bad = [];
      const badge = /^\s*\+?\d+\s*$/;
      const scan = (where) => {
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let t; (t = w.nextNode());) {
          const p = t.parentElement, text = t.data.trim();
          if (!text || p.closest(".agent,script,style") || !p.checkVisibility()) continue;
          for (const [name, re] of rules) if (re.test(text)) bad.push(`${where}: ${name}: “${text}”`);
          if (badge.test(text) && p.closest(".leaf,.counts,#headLine,#headList,.sc-row,.hl-row")) bad.push(`${where}: a bare-number badge: “${text}” in ${p.closest(".leaf,.counts,#headLine,#headList,.sc-row,.hl-row").className}`);
        }
        for (const e of document.querySelectorAll("[aria-label]")) {
          if (e.closest(".agent")) continue;
          const label = e.getAttribute("aria-label");
          for (const [name, re] of rules) if (re.test(label)) bad.push(`${where}: ${name} in an aria label: “${label}”`);
          if (badge.test(label) || /(^|[·,]) *\d+ *($|[·,])/.test(label)) bad.push(`${where}: a bare number in an aria label: “${label}”`);
        }
      };
      const click = (sel) => document.querySelector(sel).click();
      scan("the tree");
      for (const b of document.querySelectorAll("#headLine button")) { b.click(); scan(`the ${b.dataset.list} list`); b.click(); }
      const search = document.getElementById("search");
      search.focus();
      for (const q of ["e", "a"]) { search.value = q; search.dispatchEvent(new Event("input")); scan(`search “${q}”`); }
      search.value = ""; search.dispatchEvent(new Event("input")); search.blur();
      let n = 0;
      const ids = [...document.querySelectorAll("#outline button[data-id]")].map((b) => b.dataset.id);
      for (const id of ids) {
        const row = `#outline button[data-id="${CSS.escape(id)}"]`;
        click(row); n++;
        // Details waits behind its button in a replay, and stays open once opened
        if (!document.getElementById("detailPanel").classList.contains("open")) click("#detailsToggle");
        scan(id);
        for (const item of [...document.querySelectorAll("#detail .sc-row")].map((r) => r.dataset.id)) {
          click(`#detail .sc-row[data-id="${CSS.escape(item)}"]`); n++;
          scan(item);
          click("#steps li:last-child button");
          scan(`${item}, its verdict`);
          click(row);
        }
        // Behaviours open from their rings in the end-on view; the innermost
        // "+N more" steps through the rest
        const rings = [...document.querySelectorAll("#xsHits .xring")].map((r) => r.dataset.id);
        const more = document.querySelector('#xsHits .xring[data-id^="more:"]');
        const rest = more ? Number(more.getAttribute("aria-label").match(/^(\d+) more/)[1]) : 0;
        for (const ring of rings) {
          for (let k = 0; k < (ring.startsWith("more:") ? rest : 1); k++) {
            click(`#xsHits .xring[data-id="${CSS.escape(ring)}"]`); n++;
            scan(`${id}, a behaviour`);
          }
          click(row);
        }
      }
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      return { bad, n };
    }, TESTER_WORDS);
    found.push(...out.bad);
    walked += out.n;
  }
  const all = graph.nodes.filter((n) => ["page", "test", "behavior"].includes(n.type)).length;
  assert.equal(walked, all, "every leaf, page and behavior was opened");
  // Each finding once, where it was first seen
  const first = new Map();
  for (const f of found) { const what = f.slice(f.indexOf(": ") + 2); if (!first.has(what)) first.set(what, f); }
  const findings = [...first.values()];
  assert.deepEqual(findings, []);
  await pickJourney(page, graph, unusual.role);
  await page.locator(`#outline button[data-id="${unusual.page}"]`).dispatchEvent("click");
  await page.locator('#detail [role="tab"][data-tab="tests"]').click();
  await page.locator(`#detail .sc-row[data-id="${unusual.id}"]`).click();
  await heading(page, shownName(graph, unusual));
  assert.match(await page.locator("#detail .reason").textContent(), /Something went wrong\.$/);
  assert.ok(await page.locator("#detail .agent").isHidden(), "the agent's facts wait behind their tab");
  await page.locator('#detail [role="tab"][data-tab="agent"]').click();
  assert.ok((await page.locator("#detail .agent").innerText()).includes(raw));
  assert.deepEqual(errors, []);
});

// ---------- Copy for your agent -----------------------------------------------------------------
test("Copy for your agent works from a file:// page, and falls back to a selected box when the clipboard is refused", async (t) => {
  const graph = sampleGraph();
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-copy-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "index.html");
  await writeFile(file, renderHtml(graph));
  const ctx = promptContext(graph);
  // Opens the page from disk and the first broken test in Details
  const openBroken = async (page) => {
    await page.goto(pathToFileURL(file).href);
    await grown(page);
    await page.locator('#headLine [data-list="broken"]').click();
    const id = await page.locator("#headList .hl-row").first().getAttribute("data-id");
    await page.locator("#headList .hl-row").first().click();
    await modeIs(page, "replay");
    await showDetails(page);
    const node = tests(graph).find((n) => n.id === id);
    await heading(page, shownName(graph, node));
    return node;
  };

  // Allowed: the words land on the clipboard
  const { context, page, errors } = await newPage(t);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const node = await openBroken(page);
  const copy = page.locator("#detail > .detail-body > .copy");
  await copy.click();
  await page.waitForFunction(() => document.querySelector("#detail .copy span")?.textContent === "Copied", null, { timeout: 2000 });
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(copied, brokenPrompt(ctx, node));
  assert.ok(copied.includes(node.label) && copied.includes(node.broken.saw), "the words carry the test and what went wrong, plainly");
  assert.ok(await page.locator("#copyBox").count() === 0 || await page.locator("#copyBox").isHidden(), "no fallback when the clipboard works");
  assert.deepEqual(errors, []);

  // A test that changed without breaking has its own words: fixed since the
  // last prompt, with the question to ask about it
  const changed = sampleGraph();
  const fixed = tests(changed).find((n) => n.status === "passed" && n.steps?.length);
  fixed.change = { kind: "fixed" };
  const changedFile = join(dir, "changed.html");
  await writeFile(changedFile, renderHtml(changed));
  await page.goto(`${pathToFileURL(changedFile).href}#open=${encodeURIComponent(fixed.id)}`);
  await modeIs(page, "replay");
  await showDetails(page);
  await heading(page, shownName(changed, fixed));
  await page.locator("#detail > .detail-body > .copy").click();
  await page.waitForFunction(() => document.querySelector("#detail .copy span")?.textContent === "Copied", null, { timeout: 2000 });
  const fixedWords = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(fixedWords, changedPrompt(promptContext(changed), fixed));
  assert.match(fixedWords, /^Fixed on /);
  assert.deepEqual(errors, []);

  // Refused: the words open in a box, all selected; Esc closes it and
  // puts focus back on the button
  const refused = await newPage(t);
  await refused.page.addInitScript(() => { Clipboard.prototype.writeText = () => Promise.reject(new DOMException("Refused", "NotAllowedError")); });
  const again = await openBroken(refused.page);
  const button = refused.page.locator("#detail > .detail-body > .copy");
  await button.click();
  const box = refused.page.locator("#copyBox");
  await box.waitFor({ state: "visible", timeout: 2000 });
  assert.equal(await box.getAttribute("role"), "dialog");
  const area = await box.locator("textarea").evaluate((a) => ({ value: a.value, readOnly: a.readOnly, start: a.selectionStart, end: a.selectionEnd, focused: document.activeElement === a }));
  assert.deepEqual(area, { value: brokenPrompt(ctx, again), readOnly: true, start: 0, end: area.value.length, focused: true });
  await refused.page.keyboard.press("Escape");
  assert.ok(await box.isHidden(), "Esc closes the box");
  assert.ok(await button.evaluate((b) => document.activeElement === b), "focus goes back to the button");
  assert.equal(await refused.page.locator(".app").getAttribute("data-mode"), "replay", "Esc closed the box, not the replay");
  assert.deepEqual(refused.errors, []);
});

// ---------- A phone -----------------------------------------------------------------------------
test("a phone keeps search above the tree and the summary above the dock", async (t) => {
  const graph = sampleGraph();
  const { page, errors } = await newPage(t, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: "reduce" });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  const search = page.getByRole("combobox", { name: "Search pages, tests and behaviours" });
  const summary = page.locator("footer#summary");
  const searchBounds = await search.boundingBox();
  const summaryBounds = await summary.boundingBox();
  const dockBounds = await page.locator(".toggles").boundingBox();
  assert.equal(searchBounds.x * 2 + searchBounds.width, 390, "search is centered");
  assert.equal(summaryBounds.y + summaryBounds.height, dockBounds.y, "summary sits above the dock");
  assert.ok((await summary.innerText()).includes(`${headlineOf(graph).broken} broken`));
  assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth));

  const broken = summary.locator('[data-list="broken"]');
  await broken.tap();
  const list = summary.locator("#headList");
  const listBounds = await list.boundingBox();
  assert.ok(listBounds.y + listBounds.height < summaryBounds.y, "results open above the footer");
  await list.locator(".hl-row").first().tap();
  await modeIs(page, "replay");

  const trigger = page.getByRole("button", { name: "Search pages, tests and behaviours" });
  await search.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.getElementById("searchTrigger").getBoundingClientRect().left > 320);
  assert.ok((await trigger.boundingBox()).x > 320, "the search icon moves to the right");
  await trigger.tap();
  await page.waitForFunction(() => document.getElementById("search").getBoundingClientRect().width >= 370);
  assert.ok((await search.boundingBox()).width >= 370, "search uses the top space in replay");
  assert.ok(await search.evaluate((input) => input === document.activeElement));
  await page.keyboard.press("Escape");
  assert.ok(await trigger.evaluate((button) => button === document.activeElement));
  assert.ok(await search.isHidden());
  await modeIs(page, "replay");

  await page.getByRole("button", { name: "Sitemap", exact: true }).tap();
  const pages = page.locator("#outline");
  await pages.getByRole("button", { name: "Blog", exact: true }).tap();
  await page.getByRole("button", { name: "Details", exact: true }).tap();
  const detailsPanel = page.locator("#detailPanel");
  await detailsPanel.getByRole("tab", { name: /^Tests/ }).tap();
  const row = detailsPanel.locator("#tabpanel-tests .sc-row").first();
  const testName = await row.locator("span").textContent();
  await row.tap();
  await heading(page, testName);
  await detailsPanel.getByRole("button", { name: "Close details" }).tap();
  await detailsPanel.waitFor({ state: "hidden" });
  await modeIs(page, "replay");
  await page.locator(".timeline").getByRole("button", { name: "Back to the sitemap" }).tap();
  await modeIs(page, "tree");
  assert.deepEqual(errors, []);
});

// ---------- Wood --------------------------------------------------------------------------------
test("a page is its stretch of wood: hovered, clicked and focused there", async (t) => {
  const browser = await launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true }));
  await page.waitForFunction(() => [...document.querySelectorAll(".pt")].every((b) => b.style.opacity === ""), null, { timeout: 5000 });
  // A point on a piece of wood, t of the way along it, in stage and page coordinates
  await page.evaluate(() => {
    window.woodAt = (s, t) => {
      const u = 1 - t, x = u ** 3 * s.from.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t ** 3 * s.to.x, y = u ** 3 * s.from.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t ** 3 * s.to.y;
      const p = vibegardenTest.toScreen(x, y), r = document.getElementById("stage").getBoundingClientRect();
      return { x: p.x, y: p.y, px: p.x + r.left, py: p.y + r.top };
    };
  });

  // Every piece of wood belongs to exactly one page; a limb to the page it grows out of
  const own = await page.evaluate(() => {
    const m = vibegardenTest.model, count = new Map();
    for (const n of m.branches) for (const w of n.wood) count.set(w, (count.get(w) ?? 0) + 1);
    return {
      once: count.size === m.segments.length && m.segments.every((w) => count.get(w) === 1),
      limbsToParent: m.branches.every((n) => n.limbs.every((l) => l.owner.page.id === n.parent?.id)),
      limbs: m.branches.reduce((s, n) => s + n.limbs.length, 0),
    };
  });
  assert.ok(own.once, "every piece of wood has one page");
  assert.ok(own.limbs > 0, "the sample tree has limbs");
  assert.ok(own.limbsToParent, "a limb belongs to the page it grows out of");
  // What is hit is what is drawn: a page's wood starts at its collar ring.
  // Just past the ring is its own; just short of it is its parent's, even
  // while the page itself is lit, since crossing a seam switches at once
  const wrong = await page.evaluate(() => {
    const T = vibegardenTest, bad = [];
    for (const n of T.model.branches.filter((b) => b.collar)) {
      const dt = 3 / T.cam.k / n.len, parent = T.model.info.get(n.parent.id);
      const above = woodAt(n.segment, n.collar.t + dt), below = woodAt(n.segment, Math.max(0, n.collar.t - dt));
      if (T.sectionAt(above.x, above.y) !== n) bad.push(`${n.page.label} above`);
      if (T.sectionAt(below.x, below.y) !== parent) bad.push(`${n.page.label} below`);
      if (T.sectionAt(below.x, below.y, n) !== parent) bad.push(`${n.page.label} below, lit`);
    }
    return bad;
  });
  assert.deepEqual(wrong, [], "each page's wood starts at its collar ring");

  // Hovering a stretch lights it and shows its label
  const dash = await page.evaluate(() => { const n = vibegardenTest.model.branches.find((b) => b.page.label === "Dashboard"); return { ...woodAt(n.segment, 0.6), id: n.page.id }; });
  await page.mouse.move(dash.px, dash.py);
  await page.waitForFunction((id) => document.getElementById("stage").dataset.section === id, dash.id, { timeout: 2000 });
  assert.equal(await page.locator("#stage").evaluate((s) => getComputedStyle(s).cursor), "pointer");
  assert.ok(await page.locator('.pt[aria-label^="Dashboard,"]').evaluate((b) => b.classList.contains("hot")));
  // The rest of the tree mutes: other pages' shown labels fade, its own stays
  const labelOpacity = (sel) => page.locator(sel).evaluateAll((els) => els.map((e) => +getComputedStyle(e.querySelector(".tag")).opacity));
  await page.waitForTimeout(300);
  const others = await labelOpacity(".pt:not(.quiet):not(.hot)");
  assert.ok(others.length > 0 && others.every((o) => o < 0.5), `other labels mute (${others})`);
  assert.deepEqual(await labelOpacity(".pt.hot"), [1]);
  // Hovering a leaf lights the page it grows on
  const leaf = await page.evaluate(() => {
    const b = [...document.querySelectorAll(".leaf")].find((l) => { const r = l.getBoundingClientRect(); return r.width && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === l; });
    const r = b.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, page: b.dataset.page };
  });
  await page.mouse.move(leaf.x, leaf.y);
  await page.waitForFunction((id) => document.getElementById("stage").dataset.section === id, leaf.page, { timeout: 2000 });
  await page.mouse.move(dash.px, dash.py);
  await page.waitForFunction((id) => document.getElementById("stage").dataset.section === id, dash.id, { timeout: 2000 });

  // A drag that starts on wood pans and opens nothing
  const before = await page.evaluate(() => ({ ...vibegardenTest.cam }));
  await page.mouse.down();
  await page.mouse.move(dash.px + 80, dash.py + 30, { steps: 6 });
  await page.mouse.up();
  const after = await page.evaluate(() => ({ ...vibegardenTest.cam }));
  assert.ok(after.x !== before.x || after.y !== before.y, "the drag moved the camera");
  assert.equal(await page.locator(".app").getAttribute("data-mode"), "tree", "the drag opened no page");
  await page.keyboard.press("f");
  await page.waitForTimeout(1000);
  // Leaving the wood unmutes the labels
  await page.mouse.move(4, 4);
  await page.waitForTimeout(300);
  assert.ok((await labelOpacity(".pt:not(.quiet)")).every((o) => o === 1), "labels unmute off the wood");

  // The shortest stretch, at the fitted (most zoomed out) view, still opens
  // its page from a click on the bare wood
  const short = await page.evaluate(() => {
    const free = (p) => document.elementFromPoint(p.px, p.py)?.id === "tree";
    const n = [...vibegardenTest.model.branches].sort((a, b) => a.len - b.len).find((b) => free(woodAt(b.segment, 0.5)));
    return { ...woodAt(n.segment, 0.5), label: n.page.label, len: Math.round(n.len * vibegardenTest.cam.k) };
  });
  assert.ok(short.len < 60, `a short stretch was found (${short.len} px)`);
  await page.mouse.click(short.px, short.py);
  await page.waitForFunction((t) => document.querySelector("#detail h2")?.textContent === t, short.label, { timeout: 3000 });
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "tree" && !document.getElementById("stage").inert, null, { timeout: 3000 });

  // Tab walks the pages; the focused one is named for screen readers
  await page.locator(".pt").first().focus();
  await page.keyboard.press("Tab");
  const focused = await page.evaluate(() => ({ pt: document.activeElement.classList.contains("pt"), label: document.activeElement.getAttribute("aria-label") }));
  assert.ok(focused.pt, "Tab moves to the next page");
  assert.match(focused.label, /^[^,]+, \/\S*, /);
  // A thin stem is hit 8 px off its bark, past the old 7 px band; well clear
  // of all wood, nothing is. A small window makes the fitted tree's stems thin
  await page.setViewportSize({ width: 720, height: 480 });
  await page.keyboard.press("f");
  await page.waitForTimeout(1000);
  const band = await page.evaluate(() => {
    const T = vibegardenTest, k = T.cam.k, out = [];
    for (const n of T.model.branches) {
      const s = n.segment, r = n.midR * k;
      if (r > 3) continue;
      const a = woodAt(s, 0.49), b = woodAt(s, 0.51), l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l, m = woodAt(s, 0.5);
      for (const side of [1, -1]) {
        const d = r + 8, x = m.x + nx * d * side, y = m.y + ny * d * side;
        out.push({ label: n.page.label, hit: T.sectionAt(x, y)?.page.label ?? null });
      }
    }
    return { thin: out.length, offWood: out.filter((o) => o.hit === o.label).length, sky: T.sectionAt(4, 4) };
  });
  assert.ok(band.thin > 0, "the sample has thin stems");
  assert.ok(band.offWood >= band.thin / 2, `a thin stem is hit just off its bark (${band.offWood} of ${band.thin})`);
  assert.equal(band.sky, null, "empty sky is no page");
  // The page lit now stays lit near a boundary, so the pointer does not
  // flicker between neighbours, but not deep inside another page's wood
  const keep = await page.evaluate(() => {
    const T = vibegardenTest, r = document.getElementById("stage").getBoundingClientRect();
    let sticky = 0, plain = 0;
    for (let y = 0; y < r.height; y += 2) for (let x = 0; x < r.width; x += 2) {
      const now = T.sectionAt(x, y);
      if (!now) continue;
      const before = T.sectionAt(x - 2, y);
      if (before && before !== now) { plain++; if (T.sectionAt(x, y, before) === before) sticky++; }
    }
    const deep = T.model.branches.filter((n) => n.collar && n.segment.r0 * T.cam.k > 3).map((n) => {
      const p = T.toScreen(n.mid.x, n.mid.y), other = T.model.branches.find((o) => o !== n);
      return T.sectionAt(p.x, p.y, other) === n;
    });
    // Where two pages' wood overlaps, the lit one is drawn on top, so it
    // keeps the pointer there. Inside a piece is as sectionAt reads it: in
    // screen space, short of the flat end at a seam
    const W = T.model.branches.flatMap((n) => n.pieces.map((q) => ({ n, q, S: q.hit.map((s) => ({ ...T.toScreen(s.x, s.y), r: s.r * T.cam.k })) })));
    const behind = (P, a, b) => (P.x - a.x) * (b.x - a.x) + (P.y - a.y) * (b.y - a.y) <= 0;
    const holds = (P, { q, S }) => {
      if ((q.base && behind(P, S[0], S[1])) || (q.cut && behind(P, S.at(-1), S.at(-2)))) return false;
      return S.some((b, i) => {
        if (!i) return false;
        const a = S[i - 1], vx = b.x - a.x, vy = b.y - a.y, u = Math.max(0, Math.min(1, ((P.x - a.x) * vx + (P.y - a.y) * vy) / (vx * vx + vy * vy || 1)));
        return Math.hypot(P.x - a.x - vx * u, P.y - a.y - vy * u) < a.r + (b.r - a.r) * u - 0.5;
      });
    };
    let overlap = 0, held = 0;
    for (let y = 0; y < r.height; y += 3) for (let x = 0; x < r.width; x += 3) {
      const on = new Set(W.filter((w) => holds({ x, y }, w)).map((w) => w.n));
      if (on.size > 1) for (const n of on) { overlap++; if (T.sectionAt(x, y, n) === n) held++; }
    }
    return { sticky, plain, deep: deep.length && deep.every(Boolean), overlap, held };
  });
  assert.ok(keep.plain > 0 && keep.sticky >= keep.plain * 0.9, `a lit page holds at its boundary (${keep.sticky} of ${keep.plain})`);
  assert.ok(keep.deep, "inside another page's wood, that page wins");
  assert.ok(keep.overlap > 0 && keep.held === keep.overlap, `a lit page holds where its wood overlaps another's (${keep.held} of ${keep.overlap})`);
  assert.deepEqual(errors, []);
});

test("an empty journey says so instead of drawing", async (t) => {
  const graph = { ...sampleGraph({ roles: ["member"] }), nodes: [], edges: [] };
  const browser = await launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setContent(renderHtml(graph));
  assert.match(await page.locator("#detail").textContent(), /no pages yet/);
  assert.deepEqual(errors, []);
});

test("night mode follows the system until chosen, is remembered, and blends the tree and panels on a switch", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-theme-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "index.html");
  await writeFile(file, renderHtml(sampleGraph(), { testHooks: true }));
  const { context, page, errors } = await newPage(t, { colorScheme: "dark" });
  await page.goto(pathToFileURL(file).href);
  await grown(page);
  const theme = () => page.evaluate(() => [document.documentElement.dataset.theme, document.getElementById("theme").getAttribute("aria-pressed")]);
  // No choice yet: the system leads, live
  assert.deepEqual(await theme(), ["night", "true"]);
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForFunction(() => document.documentElement.dataset.theme === "day", null, { timeout: 2000 });
  assert.equal(await page.locator("#theme").getAttribute("aria-label"), "Night mode");
  assert.equal(await page.locator("#theme").getAttribute("title"), "Switch to night");
  await page.waitForTimeout(700);

  // A pixel of the trunk, and the page's background, by day, mid-switch and at night
  const sample = () => page.evaluate(() => {
    const m = vibegardenTest.model, p = vibegardenTest.toScreen(m.root.pos.x, m.root.pos.y * 0.5), c = document.getElementById("tree");
    const k = c.width / c.clientWidth, px = c.getContext("2d").getImageData(Math.round(p.x * k), Math.round(p.y * k), 1, 1).data;
    return { trunk: [px[0], px[1], px[2]], body: getComputedStyle(document.body).backgroundColor };
  });
  const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const day = await sample();
  await page.locator("#theme").click();
  await page.waitForTimeout(220);
  const mid = await sample();
  await page.waitForTimeout(700);
  const night = await sample();
  assert.deepEqual(await theme(), ["night", "true"]);
  assert.equal(await page.locator("#theme").getAttribute("title"), "Switch to day");
  assert.equal(night.body, "rgb(17, 24, 20)");
  assert.equal(day.body, "rgb(236, 230, 216)");
  assert.ok(![day.body, night.body].includes(mid.body), `panels blend: ${mid.body}`);
  assert.ok(lum(night.trunk) > lum(day.trunk), "the trunk is moonlit at night");
  assert.ok(lum(mid.trunk) > lum(day.trunk) + 2 && lum(mid.trunk) < lum(night.trunk) - 2, `the trunk blends: ${day.trunk} → ${mid.trunk} → ${night.trunk}`);

  // The choice is kept, and now wins over the system
  await page.reload();
  await grown(page);
  assert.deepEqual(await theme(), ["night", "true"]);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForTimeout(200);
  assert.deepEqual(await theme(), ["night", "true"]);
  assert.equal(await page.evaluate(() => localStorage.getItem("vibegarden:theme")), "night");

  await replayPage(page, "Project");
  const replayColour = (accent) => page.waitForFunction((expected) => {
    const route = [...document.querySelectorAll(".tube-hop.primary:not(.leave)")].at(-1);
    const dot = document.querySelector("#tubeHere .core"), page = document.querySelector('#outline [aria-current="page"] .dot');
    const colour = getComputedStyle(page).backgroundColor;
    return getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() === expected &&
      route && getComputedStyle(route).stroke === colour && getComputedStyle(dot).fill === colour;
  }, accent, { timeout: 3000 });
  await replayColour("rgb(170, 180, 255)");
  await page.locator("#theme").click();
  await replayColour("rgb(77, 85, 167)");
  await context.close();
  assert.deepEqual(errors, []);
});

test("in a replay the card is a tube map: the ways in from the root below, where the page leads above", async (t) => {
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true }));
  await grown(page);
  await pickJourney(page, sampleGraph(), "member");
  await grown(page);
  await replayPage(page, "Sign up");
  await page.waitForFunction(() => getComputedStyle(document.getElementById("tube")).opacity === "1", null, { timeout: 3000 });
  const stations = (kind) => page.locator(`.tube-st.${kind}:not(.leave)`).evaluateAll((gs) => gs.map((g) => g.getAttribute("aria-label").split(/[:,]/)[0]));
  // Sign up is the interchange; Home, the root, is the terminus at the foot
  assert.deepEqual(await stations("here"), ["Sign up"]);
  assert.deepEqual(await stations("root"), ["Home"]);
  // Three ways in: straight from Home (the way the replay walks) and
  // through Pricing, drawn; the card counts the third, through the blog
  assert.deepEqual((await stations("stop")).sort(), ["Pricing"]);
  assert.match(await page.locator("#tubeNotes").textContent(), /1 more way in/);
  assert.deepEqual(await page.locator(".tube-hop:not(.leave)").evaluateAll((ps) => [...new Set(ps.map((p) => p.classList[1]))].sort()), ["a", "out", "primary"]);
  const y = (name) => page.locator(`.tube-st[aria-label^="${name}"]`).evaluate((g) => g.getBoundingClientRect().y);
  assert.ok(await y("Home") > await y("Pricing") && await y("Pricing") > await y("Sign up"), "the root is at the bottom, the page above its ways in");
  // Where it leads, above; a page already on a way in is not shown again
  assert.deepEqual(await stations("next"), ["Verify email"]);
  assert.ok(await y("Verify email") < await y("Sign up"));
  // The dot is on the open page at the end of the way
  const here = () => page.evaluate(() => { const a = document.getElementById("tubeHere").getBoundingClientRect(), b = document.querySelector(".tube-st.here .tube-dot").getBoundingClientRect(); return Math.abs(a.y + a.height / 2 - (b.y + b.height / 2)) < 2; });
  await page.waitForTimeout(700);
  assert.ok(await here(), "you are here, on Sign up");
  // As on a mall directory, a "You are here" tag points at the dot, clear of the station's name
  const tag = await page.evaluate(() => {
    const yah = document.querySelector("#tubeHere .tube-yah"), box = yah.getBoundingClientRect();
    const dot = document.querySelector(".tube-st.here .tube-dot").getBoundingClientRect(), name = document.querySelector(".tube-st.here .tube-name").getBoundingClientRect();
    return { text: yah.textContent, on: !yah.classList.contains("off"), left: box.right <= dot.left, clear: box.right <= name.left || box.left >= name.right };
  });
  assert.deepEqual(tag, { text: "You are here", on: true, left: true, clear: true });
  // A station opens that page's way: Verify email becomes the interchange,
  // and Sign up a stop on the way in
  await page.locator('.tube-st[aria-label^="Verify email"]').click();
  await heading(page, "Verify email");
  assert.equal(await page.locator("#replayTitle").textContent(), "Verify email");
  await page.waitForTimeout(700);
  assert.deepEqual(await stations("here"), ["Verify email"]);
  assert.deepEqual(await stations("stop"), ["Sign up"]);
  assert.deepEqual(await stations("next"), ["Onboarding"]);
  // Stepping back along the way moves the map back with it: a step back is
  // Sign up, with its own ways in again
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("ArrowLeft");
  await heading(page, "Sign up");
  assert.equal(await page.locator("#replayTitle").textContent(), "Verify email");
  await page.waitForTimeout(700);
  assert.deepEqual(await stations("here"), ["Sign up"]);
  assert.deepEqual((await stations("stop")).sort(), ["Pricing"]);
  assert.ok(await here(), "you are here, on Sign up");
  // Keys work too. Home is the first step of this replay, yet its station
  // opens Home's own map, not that step: back to all the pages it leads to
  await page.locator('.tube-st[aria-label^="Home"]').focus();
  await page.mouse.move(0, 0);
  await page.keyboard.press("Enter");
  await heading(page, "Home");
  await page.waitForTimeout(700);
  assert.deepEqual(await stations("here"), ["Home"]);
  assert.deepEqual(await stations("stop"), []);
  assert.ok((await stations("next")).includes("Sign up"), "Home's map shows where Home leads again");
  const strokes = await page.locator(".tube-hop.out:not(.leave)").evaluateAll((hops) => hops.map((hop) => getComputedStyle(hop).stroke));
  assert.ok(new Set(strokes).size >= 5, "Home's outgoing routes have distinct colours");
  const stops = await page.locator(".tube-st.next:not(.leave) .tube-dot").evaluateAll((dots) => dots.map((dot) => {
    const style = getComputedStyle(dot);
    return style.strokeDasharray === "none" ? style.fill : style.stroke;
  }));
  assert.deepEqual(stops.sort(), strokes.sort(), "termini take their route colours, including pending rings");
  const matched = await page.evaluate(() => {
    const pages = new Map([...document.querySelectorAll("#outline button")].map((b) => [b.title, getComputedStyle(b.querySelector(".dot"))]));
    return [...document.querySelectorAll(".tube-st.next:not(.leave)")].map((station) => {
      const path = station.querySelector("title").textContent.split(" · ").at(-1);
      const marker = getComputedStyle(station.querySelector(".tube-dot")), page = pages.get(path);
      return station.classList.contains("pending")
        ? page.backgroundColor === "rgba(0, 0, 0, 0)" && page.boxShadow.includes(marker.stroke)
        : page.backgroundColor === marker.fill;
    });
  });
  assert.ok(matched.length && matched.every(Boolean), "Home's map stations match the page dots");
  assert.notEqual(await page.locator(".tube-hop.out.unseen:not(.leave)").first().evaluate((hop) => getComputedStyle(hop).strokeDasharray), "none");
  await page.getByRole("button", { name: "Log in: open its way", exact: true }).click();
  await heading(page, "Log in");
  await page.getByRole("button", { name: "Dashboard: open its way", exact: true }).click();
  await heading(page, "Dashboard");
  await page.waitForFunction(() => {
    const pill = document.querySelector(".tube-st.here .tube-dot"), dot = document.querySelector("#tubeHere .core");
    const a = pill.getBoundingClientRect(), b = dot.getBoundingClientRect();
    const centred = Math.abs(a.x + a.width / 2 - (b.x + b.width / 2)) < 0.25 && Math.abs(a.y + a.height / 2 - (b.y + b.height / 2)) < 0.25;
    const stroke = (parseFloat(getComputedStyle(pill).strokeWidth) + parseFloat(getComputedStyle(dot).strokeWidth)) / 2;
    return a.width > a.height && centred && (a.height - b.height) / 2 > stroke;
  }, null, { timeout: 3000 });
  // Back on the tree the map fades and the tree returns
  await page.locator(".timeline").getByRole("button", { name: "Back to the sitemap" }).click();
  await page.waitForFunction(() => {
    const stage = document.getElementById("stage");
    return !stage.inert && stage.getBoundingClientRect().width === innerWidth && getComputedStyle(document.getElementById("tube")).visibility === "hidden";
  }, null, { timeout: 3000 });
  assert.deepEqual(errors, []);
});

test("the replay map pages through earlier stops on its card, and on a phone keeps the pager apart from the tree button", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const graph = sampleGraph();
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  await pickJourney(page, graph, "member");
  await grown(page);
  await replayPage(page, "Run detail");

  const rows = () => page.locator(".tube-st:not(.leave)").evaluateAll((stations) => Object.fromEntries(stations.map((station) => [
    station.getAttribute("aria-label").split(/[:,]/)[0], new DOMMatrixReadOnly(station.style.transform).m42,
  ])));
  const more = page.getByRole("button", { name: /View \d+ more stops? on the way in/ });
  const newer = page.getByRole("button", { name: /View \d+ newer stops? on the way in/ });
  // The card is medium-sized at every width above a phone: earlier stops
  // wait behind View 2 more, and page in without moving the rest
  await more.waitFor();
  const first = await rows();
  assert.ok("Project" in first && !("Log in" in first));
  await more.focus();
  await page.keyboard.press("Space");
  const second = await rows();
  for (const label of ["Run detail", "Runs", "Home"]) assert.equal(second[label], first[label], `${label} stays in place`);
  assert.ok("Log in" in second && !("Project" in second));
  assert.equal(await newer.evaluate((button) => button === document.activeElement), true);
  await newer.click();
  assert.deepEqual(await rows(), first);
  await page.getByRole("button", { name: "Runs: open its way", exact: true }).click();
  await heading(page, "Runs");

  await page.setViewportSize({ width: 390, height: 900 });
  await page.locator('#detailPanel.open [data-close]').click();
  await page.waitForFunction(() => document.getElementById("tube").viewBox.baseVal.width === 128);
  await more.waitFor();
  // Measured once the replay bar has settled after the sheet closed; read
  // while it lays out, the tree button can still be where it was
  const apart = await page.waitForFunction((pager) => {
    const a = pager.getBoundingClientRect(), b = document.querySelector(".timeline #back").getBoundingClientRect();
    return a.right <= b.left;
  }, await more.elementHandle(), { timeout: 2000 }).then(() => true, () => false);
  assert.ok(apart, "the phone pager and tree button have separate hit areas");
  await page.locator(".replay-head #home").click();
  await modeIs(page, "tree");
  assert.deepEqual(errors, []);
});

// ---------- Live ----------------------------------------------------------------------------------
test("a live garden grows into each snapshot: a new page and its leaves, the selection kept, the camera fitted until the user moves it", async (t) => {
  const full = sampleGraph({ roles: ["member"] });
  const gone = "/settings/notifications";
  const dropped = new Set(full.nodes.filter((n) => n.path === gone).map((n) => n.id));
  const first = { ...full, nodes: full.nodes.filter((n) => !dropped.has(n.id)), edges: full.edges.filter((e) => !dropped.has(e.from) && !dropped.has(e.to)) };
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(first, { testHooks: true }));
  await grown(page);
  const pagesNow = () => page.evaluate(() => vibegardenTest.model.pages.map((p) => p.path));
  assert.ok(!(await pagesNow()).includes(gone));

  // Something chosen stays chosen as the garden grows: a replay opened
  // from a section zoomed in on through its folded cluster
  const project = await page.evaluate(() => vibegardenTest.model.pages.find((p) => p.label === "Project").id);
  await page.locator(`.leaf.cluster[data-page="${project}"]`).first().dispatchEvent("click");
  await heading(page, "Project");
  await page.waitForFunction(() => document.querySelector(".app").hasAttribute("data-focus"), null, { timeout: 3000 });
  await replayPage(page, "Project");
  const chosen = await page.evaluate(() => vibegardenTest.selected);
  await page.evaluate((g) => vibegardenTest.receive({ stage: "Finding tests… 3 files", graph: g }), full);
  assert.ok((await pagesNow()).includes(gone), "the new page is in the tree");
  assert.equal(await page.evaluate(() => vibegardenTest.selected), chosen);
  assert.match(await page.locator("#headLine").textContent(), /^Finding tests… 3 files · /);
  await heading(page, "Project");

  // Back on the tree it is zoomed in on the section the replay came from,
  // and stays so as the garden grows
  await page.locator("#home").click();
  await modeIs(page, "tree");
  await page.evaluate((g) => vibegardenTest.receive({ stage: "Finding tests… 3 files", graph: g }), first);
  await heading(page, "Project");
  assert.equal(await page.locator(".app").getAttribute("data-focus"), "");
  await page.evaluate((g) => vibegardenTest.receive({ stage: "Finding tests… 3 files", graph: g }), full);
  // Off the section, the camera fits each new tree until the user moves it
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector(".app").hasAttribute("data-focus"), null, { timeout: 3000 });
  const settled = () => page.waitForFunction(() => !vibegardenTest.reshaping, null, { timeout: 3000 }).catch(() => {});
  await page.evaluate((g) => vibegardenTest.receive({ stage: null, graph: g }), first);
  await page.waitForTimeout(1000);
  await settled();
  const fitted = await page.evaluate(() => { const f = vibegardenTest.fitView(), c = vibegardenTest.cam; return Math.abs(f.x - c.x) + Math.abs(f.y - c.y) + Math.abs(f.k - c.k) * 100; });
  assert.ok(fitted < 1, `the camera fits the new tree (off by ${fitted})`);
  assert.doesNotMatch(await page.locator("#headLine").textContent(), /Finding tests/, "the stage line goes when the garden is done");

  const box = await page.locator("#stage").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -240);
  await page.waitForTimeout(300);
  const before = await page.evaluate(() => ({ ...vibegardenTest.cam }));
  await page.evaluate((g) => vibegardenTest.receive({ stage: null, graph: g }), full);
  await page.waitForTimeout(1000);
  assert.deepEqual(await page.evaluate(() => ({ ...vibegardenTest.cam })), before, "after the user zooms, the camera stays where they put it");
  assert.ok((await pagesNow()).includes(gone));

  // The same graph again changes nothing
  const model = await page.evaluate(() => { window.modelBefore = vibegardenTest.model; return true; });
  await page.evaluate((g) => vibegardenTest.receive({ stage: null, graph: { ...g, generatedAt: "2026-12-09T00:00:00Z" } }), full);
  assert.ok(model && (await page.evaluate(() => vibegardenTest.model === window.modelBefore)));
  assert.deepEqual(errors, []);
});

// A plain PNG of w×h pixels in one colour, so a picture really loads
function png(w, h, [r, g, b] = [200, 210, 220]) {
  const { deflateSync, crc32 } = zlib;
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]), crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => [r, g, b]).flat())]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(Buffer.concat(Array(h).fill(row)))), chunk("IEND", Buffer.alloc(0))]);
}

test("a page's last change shows beside its picture, alone without one, in Details, and stays current", async (t) => {
  const graph = sampleGraph();
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-when-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // Pricing's picture exists; every other page's is missing
  const pricingShot = graph.nodes.find((n) => n.id === "p:member:/pricing").evidence.find((e) => e.screenshot).screenshot;
  await mkdir(join(dir, "shots"), { recursive: true });
  await writeFile(join(dir, pricingShot), png(160, 100));
  await writeFile(join(dir, "index.html"), renderHtml(graph, { testHooks: true }));
  const { page, errors } = await newPage(t);
  await page.clock.install();
  await page.goto(pathToFileURL(join(dir, "index.html")).href);
  await grown(page);
  const peek = page.locator(".peek");
  const hover = async (label) => {
    await page.mouse.move(4, 4);
    await page.waitForFunction(() => !document.querySelector(".peek").classList.contains("on"), null, { timeout: 2000 });
    const p = await page.evaluate((label) => {
      const n = vibegardenTest.model.branches.find((b) => b.page.label === label), s = n.segment, t = 0.6, u = 1 - t;
      const x = u ** 3 * s.from.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t ** 3 * s.to.x, y = u ** 3 * s.from.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t ** 3 * s.to.y;
      const q = vibegardenTest.toScreen(x, y), r = document.getElementById("stage").getBoundingClientRect();
      return { x: q.x + r.left, y: q.y + r.top };
    }, label);
    await page.mouse.move(p.x, p.y);
    await page.waitForTimeout(500);
  };

  // A picture and work not committed, minutes old: the dot pulses
  await hover("Pricing");
  assert.equal(await peek.evaluate((e) => e.classList.contains("on")), true);
  assert.equal(await peek.locator("img").getAttribute("src"), pricingShot);
  assert.equal(await peek.locator(".peek-ago").textContent(), "Changed 4 min ago");
  assert.equal(await peek.locator(".peek-ago").getAttribute("data-fresh"), "hour");
  assert.equal(await peek.locator(".peek-who").textContent(), "Not committed yet");
  // No picture, a commit by an agent: the change alone, never green or red
  await hover("Sign up");
  assert.equal(await peek.evaluate((e) => e.classList.contains("on") && e.classList.contains("bare")), true, "a page without a picture still says when");
  assert.equal(await peek.locator("img").isVisible(), false);
  assert.equal(await peek.locator(".peek-ago").textContent(), "Changed 1 hour ago");
  assert.equal(await peek.locator(".peek-who").textContent(), "by Claude Code");
  const dot = await peek.locator(".when-dot").evaluate((e) => getComputedStyle(e).backgroundColor);
  const accent = await page.evaluate(() => { const e = document.createElement("i"); e.style.color = "var(--accent)"; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; });
  assert.equal(dot, accent, "a change in the last day is marked in the accent");
  // Two weeks old: grey
  await hover("Home");
  assert.equal(await peek.locator(".peek-ago").textContent(), "Changed 2 weeks ago");
  assert.equal(await peek.locator(".peek-ago").getAttribute("data-fresh"), "older");
  // Neither a change nor a picture: nothing
  await hover("Enterprise");
  assert.equal(await peek.evaluate((e) => e.classList.contains("on")), false);

  // Details says when, who, what and where; the Agent tab has the commit
  await page.mouse.move(4, 4);
  await replayPage(page, "Sign up");
  const when = page.locator("#detail .when");
  assert.equal(await when.locator(".ago").textContent(), "Changed 1 hour ago");
  assert.equal(await when.locator(".when-who").textContent(), "by Claude Code");
  assert.equal(await when.locator(".when-what").textContent(), "Let people sign up with a magic link");
  assert.equal(await when.locator(".when-file").textContent(), "In the code: src/routes/signup.tsx");
  // The Agent tab puts it on a timeline of what changed, with the commit and a link to it
  await page.locator("#detail .tab[data-tab=agent]").click();
  const signup = graph.nodes.find((n) => n.id === "p:member:/signup").lastChange;
  const change = page.locator("#detail .agent .tl-item").first();
  assert.match(await change.innerText(), /^Changed 1 hour ago\s+Code changed by Claude Code\s+“?Let people sign up with a magic link”?\s+src\/routes\/signup\.tsx · commit [0-9a-f]+\s+See the commit$/);
  assert.ok((await change.innerText()).includes(`commit ${signup.commit}`));
  assert.equal(await change.locator("a").getAttribute("href"), signup.url);
  assert.equal(await change.locator("a").getAttribute("target"), "_blank");

  // Two hours on, the words move with the clock
  await page.clock.fastForward("02:00:00");
  await page.waitForFunction(() => document.querySelector("#detail .when .ago")?.textContent === "Changed 3 hours ago", null, { timeout: 3000 });
  assert.equal(await change.locator(".ago").textContent(), "Changed 3 hours ago", "the timeline moves with the clock too");
  assert.deepEqual(errors, []);
});

test("the code behind a page shows as a vein inside its wood for a day, in the peek, in Details and on the timeline", async (t) => {
  const graph = withBackendChanges(sampleGraph());
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-behind-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, "index.html"), renderHtml(graph, { testHooks: true }));
  await writeFile(join(dir, "plain.html"), renderHtml(sampleGraph(), { testHooks: true }));
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  // How gold the wood is along a page's own stretch: red over blue, summed
  // over a few pixels round its centre line
  const gold = (label) => page.evaluate((label) => {
    const n = vibegardenTest.model.branches.find((b) => b.page.label === label), s = n.segment, c = document.getElementById("tree"), k = c.width / c.clientWidth, g = c.getContext("2d");
    let sum = 0;
    for (const t of [0.62, 0.7, 0.78]) {
      const u = 1 - t;
      const x = u ** 3 * s.from.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t ** 3 * s.to.x, y = u ** 3 * s.from.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t ** 3 * s.to.y;
      const q = vibegardenTest.toScreen(x, y), d = g.getImageData(Math.round(q.x * k) - 3, Math.round(q.y * k) - 3, 7, 7).data;
      for (let i = 0; i < d.length; i += 4) sum += d[i] - d[i + 2];
    }
    return sum / 147;
  }, label);
  const LABELS = ["Sign up", "Settings", "Blog", "Billing", "Docs"];
  const measure = async (file) => {
    await page.goto(pathToFileURL(join(dir, file)).href);
    await grown(page);
    await page.waitForTimeout(300);
    return Object.fromEntries(await Promise.all(LABELS.map(async (l) => [l, await gold(l)])));
  };
  const plain = await measure("plain.html");
  await page.clock.install();
  const veined = await measure("index.html");
  const more = (l) => veined[l] - plain[l];
  assert.ok(more("Sign up") > 6, `a change 38 minutes old shows its vein at rest (${more("Sign up")})`);
  assert.ok(more("Settings") > 6, `work not committed yet too (${more("Settings")})`);
  for (const [l, why] of [["Blog", "a change from yesterday stays off the tree at rest"], ["Billing", "a pending page keeps its dotted heart, with no vein"], ["Docs", "a page with nothing behind it"]]) {
    assert.ok(Math.abs(more(l)) < 1, `${why} (${more(l)})`);
  }

  // The peek: the page's own change, then the code behind it
  const p = await page.evaluate(() => {
    const n = vibegardenTest.model.branches.find((b) => b.page.label === "Sign up"), s = n.segment, t = 0.6, u = 1 - t;
    const x = u ** 3 * s.from.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t ** 3 * s.to.x, y = u ** 3 * s.from.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t ** 3 * s.to.y;
    const q = vibegardenTest.toScreen(x, y), r = document.getElementById("stage").getBoundingClientRect();
    return { x: q.x + r.left, y: q.y + r.top };
  });
  await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(500);
  const peek = page.locator(".peek");
  assert.equal(await peek.evaluate((e) => e.classList.contains("on")), true);
  assert.equal(await peek.locator(".peek-behind").textContent(), "Code behind it");
  assert.equal(await peek.locator(".peek-behind").getAttribute("data-fresh"), "hour");
  assert.deepEqual(await peek.locator(".peek-behind ~ .peek-who").allTextContents(), ["Changed 38 min ago", "by Claude Code"]);

  // Details: in the same card, under the page's own change
  await page.mouse.move(4, 4);
  await replayPage(page, "Sign up");
  const behind = page.locator("#detail .when .behind");
  assert.equal(await behind.locator(".ago").textContent(), "Code behind it changed 38 min ago");
  assert.equal(await behind.locator(".when-who").textContent(), "by Claude Code");
  assert.equal(await behind.locator(".when-what").textContent(), "Send magic links from an edge function");
  assert.equal(await behind.locator(".behind-uses").textContent(), "This page uses the send-magic-link function.");
  assert.equal(await behind.locator(".when-file:not(.behind-uses)").textContent(), "In the code: supabase/functions/send-magic-link/index.ts");
  // The Agent tab's timeline: newest first, the code behind it before the page's own change
  await page.locator("#detail .tab[data-tab=agent]").click();
  const items = await page.locator("#detail .agent .tl-item.code").allInnerTexts();
  assert.match(items[0], /^Changed 38 min ago\s+Code behind it changed by Claude Code\s+“?Send magic links from an edge function”?\s+This page uses the send-magic-link function\. supabase\/functions\/send-magic-link\/index\.ts · commit [0-9a-f]+$/);
  assert.match(items[1], /Code changed by Claude Code/);

  // The words move with the clock
  await page.clock.fastForward("02:00:00");
  await page.waitForFunction(() => document.querySelector("#detail .when .behind .ago")?.textContent === "Code behind it changed 2 hours ago", null, { timeout: 3000 });
  assert.deepEqual(errors, []);
});

test("hovering a page or a leaf on the tree shows a small picture of what a click opens", async (t) => {
  const graph = sampleGraph();
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-peek-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // Every picture the graph names, 16:10 like the crawl's
  const shots = new Set(graph.nodes.flatMap((n) => [...(n.evidence ?? []).map((e) => e.screenshot), ...(n.steps ?? []).map((s) => s.screenshot), n.clip?.poster]).filter(Boolean));
  await mkdir(join(dir, "shots"), { recursive: true });
  await Promise.all([...shots].map((s) => writeFile(join(dir, s), png(160, 100))));
  await writeFile(join(dir, "index.html"), renderHtml(graph, { testHooks: true }));
  const { page, errors } = await newPage(t);
  await page.goto(pathToFileURL(join(dir, "index.html")).href);
  await grown(page);
  const peek = page.locator(".peek");
  assert.equal(await peek.getAttribute("aria-hidden"), "true", "the picture is a hint, not read out");
  // The middle of a page's own wood, in page coordinates
  const woodOf = (label) => page.evaluate((label) => {
    const n = vibegardenTest.model.branches.find((b) => b.page.label === label), s = n.segment, t = 0.6, u = 1 - t;
    const x = u ** 3 * s.from.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t ** 3 * s.to.x, y = u ** 3 * s.from.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t ** 3 * s.to.y;
    const p = vibegardenTest.toScreen(x, y), r = document.getElementById("stage").getBoundingClientRect();
    return { x: p.x + r.left, y: p.y + r.top, shot: n.page.evidence.find((e) => e.screenshot)?.screenshot ?? null };
  }, label);
  const shown = () => page.waitForFunction(() => document.querySelector(".peek").classList.contains("on"), null, { timeout: 2000 });

  // A page the browser opened: its own picture, beside its label, inside the stage
  const pricing = await woodOf("Pricing");
  assert.ok(pricing.shot, "the sample's Pricing page has a picture");
  await page.mouse.move(pricing.x, pricing.y);
  await shown();
  assert.equal(await peek.locator("img").getAttribute("src"), pricing.shot);
  const box = await peek.boundingBox(), tag = await page.locator(".pt.hot .tag").boundingBox();
  assert.ok(box.width <= 140 && box.height <= 180, `the picture stays small (${Math.round(box.width)}×${Math.round(box.height)})`);
  assert.ok(Math.abs(box.y - (tag.y + tag.height)) < 12 || Math.abs(box.y + box.height - tag.y) < 12, "it sits right under or over the label");
  assert.equal(await peek.evaluate((e) => getComputedStyle(e).pointerEvents), "none", "it never takes the pointer");

  // A page never opened has no picture, so nothing shows
  const enterprise = await woodOf("Enterprise");
  assert.equal(enterprise.shot, null);
  await page.mouse.move(4, 4);
  await page.waitForFunction(() => !document.querySelector(".peek").classList.contains("on"), null, { timeout: 2000 });
  await page.mouse.move(enterprise.x, enterprise.y);
  await page.waitForTimeout(500);
  assert.equal(await peek.evaluate((e) => e.classList.contains("on")), false, "a pending page shows no picture");

  // A lone leaf that ran: the picture its replay ends on
  const leaf = await page.evaluate(() => {
    const T = vibegardenTest, ran = new Set(["passed", "failed"]);
    for (const b of document.querySelectorAll(".leaf:not(.cluster)")) {
      const r = b.getBoundingClientRect(), node = T.model.byId.get(b.dataset.id);
      if (!r.width || !ran.has(node?.status) || document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) !== b) continue;
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, id: node.id, shot: node.clip?.poster ?? node.steps.map((s) => s.screenshot).filter(Boolean).at(-1) };
    }
    return null;
  });
  assert.ok(leaf, "the sample tree shows a lone leaf that ran");
  await page.mouse.move(leaf.x, leaf.y);
  await shown();
  assert.equal(await peek.locator("img").getAttribute("src"), leaf.shot);
  // It says it is a test, how it did and what it checks
  const node = graph.nodes.find((n) => n.id === leaf.id);
  assert.equal(await peek.locator(".peek-kind").textContent(), `Test· ${node.status === "passed" ? "Works" : "Broken"}`);
  assert.equal(await peek.locator(".peek-what").textContent(), shownName(graph, node));

  // A leaf never written has no picture, and still says it is a test
  const unwritten = await page.evaluate(() => {
    for (const b of document.querySelectorAll(".leaf.missing:not(.cluster)")) {
      const r = b.getBoundingClientRect();
      if (r.width && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b) return { x: r.x + r.width / 2, y: r.y + r.height / 2, id: b.dataset.id };
    }
    return null;
  });
  if (unwritten) {
    await page.mouse.move(4, 4);
    await page.waitForFunction(() => !document.querySelector(".peek").classList.contains("on"), null, { timeout: 2000 });
    await page.mouse.move(unwritten.x, unwritten.y);
    await shown();
    assert.equal(await peek.evaluate((e) => e.classList.contains("bare")), true);
    assert.equal(await peek.locator(".peek-kind").textContent(), "Test· Pending");
    assert.equal(await peek.locator(".peek-what").textContent(), graph.nodes.find((n) => n.id === unwritten.id).label);
    await page.mouse.move(leaf.x, leaf.y);
    await shown();
  }

  // Opening the replay puts it away
  await page.mouse.click(leaf.x, leaf.y);
  await modeIs(page, "replay");
  assert.equal(await peek.evaluate((e) => e.classList.contains("on")), false, "no picture over the replay");
  assert.deepEqual(errors, []);
});

test("a page with no tests asks for its first few: copied anywhere, sent for review in a live garden", async (t) => {
  // Pricing loses its tests; Terms needs none, every kind skipped on purpose
  const graph = sampleGraph({ roles: ["member"] });
  graph.nodes = graph.nodes.filter((n) => !(n.type === "test" && ["p:member:/pricing", "p:member:/legal/terms"].includes(n.page)));
  const terms = graph.nodes.find((n) => n.id === "p:member:/legal/terms");
  Object.assign(terms, { required: [], waived: { happy: "Plain legal text" } });
  const pricing = graph.nodes.find((n) => n.id === "p:member:/pricing");
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-no-tests-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "index.html");
  await writeFile(file, renderHtml(graph));

  // A saved file: the note and Copy for your agent, no Ask an agent
  const { context, page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(pathToFileURL(file).href);
  await grown(page);
  await replayPage(page, "Pricing");
  const card = page.locator("#detail .no-tests");
  await card.waitFor({ timeout: 3000 });
  assert.equal(await card.locator(".no-tests-title").textContent(), "No tests on this page yet");
  assert.equal(await card.getByRole("button", { name: "Ask an agent for tests" }).count(), 0, "a saved file only copies");
  await card.getByRole("button", { name: "Copy for your agent" }).click();
  await page.waitForFunction(() => document.querySelector("#detail .no-tests .copy span")?.textContent === "Copied", null, { timeout: 2000 });
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), noTestsPrompt(promptContext(graph), pricing));
  // A page that needs no tests still says so
  await replayPage(page, "Terms");
  assert.equal(await page.locator("#detail .no-tests").count(), 0);
  assert.match(await page.locator('#detail [data-tab="tests"].tabpanel').textContent(), /No tests are needed here\./);
  assert.deepEqual(errors, []);

  // A live garden with agent actions: the dialog opens with the ask filled in,
  // and nothing is sent until the request is reviewed
  const live = await newPage(t, { reducedMotion: "reduce" });
  const sent = [];
  await live.page.route("**/vibegarden/agent", async (route) => {
    sent.push(JSON.parse(route.request().postData()));
    await route.fulfill({ json: { id: "draft-1", target: null, prompt: "THE REVIEWED REQUEST", canVerify: false } });
  });
  await live.page.route("**/vibegarden/", (route) => route.fulfill({ contentType: "text/html", body: renderHtml(graph, { live: { agents: { url: "/vibegarden/agent", token: "page-token" } } }) }));
  await live.page.goto("http://127.0.0.1:9/vibegarden/");
  await grown(live.page);
  await replayPage(live.page, "Pricing");
  await live.page.locator("#detail .no-tests").getByRole("button", { name: "Ask an agent for tests" }).click();
  const dialog = live.page.locator("dialog.agent-dialog");
  assert.equal(await dialog.getByLabel("What should change?").inputValue(), noTestsRequest(pricing));
  assert.deepEqual(sent, []);
  await dialog.getByRole("button", { name: "Review request" }).click();
  await dialog.locator(".agent-prompt").waitFor();
  assert.deepEqual(sent.map(({ action, node, provider, request }) => ({ action, node, provider, request })), [{ action: "prepare", node: pricing.id, provider: "claude", request: noTestsRequest(pricing) }]);
  assert.deepEqual(live.errors, []);
});

