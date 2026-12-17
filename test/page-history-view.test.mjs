// An open page's changes: Changes filtered to the page, in the same place, and
// the page before and after the change picked on it (src/viewer/page-history.js)
import assert from "node:assert/strict";
import { test } from "node:test";
import { launchBrowser } from "../src/browser.mjs";
import { renderHtml } from "../src/render.mjs";
import { sampleGraph, withChanges } from "./fixtures/sample-graph.mjs";

const FILE = "src/routes/pricing.tsx";
const change = (n, at, label, files = [FILE], more = {}) => ({ id: `commit:${String(n).repeat(40)}`, kind: "commit", at, label, labelFrom: "subject", by: "Lovable", url: `https://example.test/${n}`,
  files: files.map((path) => ({ path, added: 5, removed: 2 })), pages: ["/pricing"], pagesBehind: [], byPage: { "/pricing": { files } }, ...more });
const CHANGES = [
  change(1, "2026-03-02T10:00:00Z", "Add a pricing page"),
  change(2, "2026-03-09T10:00:00Z", "Tidy the header", ["src/components/Header.tsx"]),
  change(3, "2026-04-01T10:00:00Z", "Changed /pricing", [FILE], { labelFrom: "files" }),
  change(4, "2026-04-20T10:00:00Z", "Compare the plans"),
];
const BASE = "http://garden.test/vibegarden";
async function garden(t, { viewport = { width: 1440, height: 900 }, saved = false, graph = withChanges(sampleGraph()), answer = () => ({ file: FILE, created: true, changes: CHANGES }), comparisons = null, waits = null } = {}) {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport, reducedMotion: "reduce" }), errors = [], asked = { history: [], visual: [], first: [] };
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route(`${BASE}/**`, async (route) => {
    const url = new URL(route.request().url()), headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const json = (body, status = 200) => route.fulfill({ status, headers, contentType: "application/json", body: JSON.stringify(body) });
    if (url.pathname.endsWith("/history")) {
      asked.history.push(url.searchParams.get("path"));
      const body = await answer(url.searchParams.get("path"), asked.history.length);
      return body ? json(body) : json({}, 500);
    }
    if (url.searchParams.has("first")) { asked.first.push(Object.fromEntries(url.searchParams)); return json({}); }
    asked.visual.push(url.searchParams.get("id").slice(-1));
    const side = (revision) => ({ html: `<!doctype html><p>${revision}`, revision });
    const body = { before: side("b4b4b4b4"), after: side("af7eaf7e"), viewport: { width: 1280, height: 800 }, boxes: [] };
    // The oldest ran with other packages: the host says it installs them
    if (url.searchParams.get("id") !== CHANGES[0].id) return json(body);
    return route.fulfill({ status: 200, headers, contentType: "application/x-ndjson", body: `${JSON.stringify({ part: { viewport: body.viewport, installing: true } })}\n${JSON.stringify({ status: 200, body })}\n` });
  });
  await page.setContent(renderHtml(graph, { testHooks: true, live: saved ? null : { history: `${BASE}/history`, visual: { url: `${BASE}/visual`, token: "tok", ...(comparisons ? { comparisons } : {}) }, ...(waits ? { waits } : {}) } }));
  await page.waitForFunction(() => document.querySelectorAll(".pt").length > 3);
  const open = async (path) => { await page.evaluate((path) => { location.hash = `#open=${encodeURIComponent(vibegardenTest.model.branches.find((b) => b.page.path === path).page.id)}`; }, path); await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "replay"); };
  const rows = () => page.locator("#historyList .change-label").allInnerTexts();
  const row = (words) => page.locator("#historyList .story-item", { hasText: words });
  const picked = () => page.locator("#historyPanel .story-item[aria-current]").innerText();
  const scroll = () => page.locator("#historyPanel .panel-body").evaluate((s) => ({ top: s.scrollTop, left: s.scrollHeight - s.scrollTop - s.clientHeight }));
  return { page, errors, asked, open, rows, row, picked, scroll };
}

test("an open page's changes are Changes filtered to it: the same list in the same place, newest at the foot", async (t) => {
  const { page, errors, asked, open, rows, row, picked, scroll } = await garden(t, { viewport: { width: 1440, height: 560 } });
  const box = (id) => page.locator(id).boundingBox(), same = ["x", "y", "width", "height"];
  const tree = { list: await box("#changesPanel"), button: await box("#changesToggle") };
  assert.equal(await page.locator("#historyPanel").isVisible(), false);
  await open("/pricing");
  await row("Compare the plans").waitFor();
  const here = { list: await box("#historyPanel"), button: await box("#historyToggle") };
  for (const part of ["list", "button"]) for (const side of same) assert.ok(Math.abs(here[part][side] - tree[part][side]) < 1, `the ${part} keeps its ${side} (${tree[part][side]}, ${here[part][side]})`);
  assert.equal(await page.locator("#historyToggle").innerText(), "Changes");
  assert.ok(here.list.x + here.list.width < (await box("#replay .screen")).x, "the page makes room");
  assert.ok((await box("#view")).width >= 1024, "for the app's own desktop");

  assert.equal(await page.locator("#historyTitle").innerText(), "Changes to Pricing");
  assert.match(await page.locator("#historySince").innerText(), /^3 changes since .*2026$/);
  assert.deepEqual(await rows(), ["Add a pricing page", "Tidy the header", "Changed pricing", "Compare the plans"]);
  assert.equal(await page.locator("#historyList .change-day").count(), 4, "under their days, as in Changes");
  assert.match(await row("Add a pricing page").innerText(), /Lovable\s+Created\s+Add a pricing page/);
  assert.match(await row("Tidy the header").innerText(), /in Header/, "a part the page shares says which");
  assert.match(await row("Compare the plans").innerText(), /Before and after/);
  assert.match(await picked(), /^Live/);
  assert.ok((await scroll()).left < 2, "at its foot, the newest");
  await page.locator("#historySince").click();
  assert.equal((await scroll()).top, 0, "the first is a click away");
  // The arrow keys move along it, to Live and back
  assert.match(await page.evaluate(() => document.activeElement.textContent), /Add a pricing page/);
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowDown");
  assert.match(await page.evaluate(() => document.activeElement.textContent), /^Live/);
  // The host was asked once, and takes this page's comparisons first
  assert.deepEqual(asked.history, ["/pricing"]);
  assert.equal(asked.first.at(-1).path, "/pricing");
  // Closed here, it is closed on the tree: one list, one choice
  await page.locator('[data-close="historyPanel"]').click();
  await page.locator(".where .home").click();
  await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "tree");
  assert.equal(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")), false);
  assert.deepEqual(errors, []);
});

test("on a page's history a change is a button, one the host hasn't looked at too, and one that looks alike is words alone", async (t) => {
  // The second is a commit inside a merge: on this page's history alone, and
  // compared when it is opened
  const sample = withChanges(sampleGraph()), graph = { ...sample, changes: [...sample.changes, ...CHANGES.filter((c, i) => i !== 1)] };
  const at = (states) => ({ going: false, pages: Object.fromEntries(Object.entries(states).map(([i, state]) => [CHANGES[i].id, Object.fromEntries(graph.roles.map((r) => [r.name, { "/pricing": state }]))])), words: {}, rules: {} });
  const { page, errors, asked, open, row } = await garden(t, { graph, comparisons: at({ 0: "new", 2: "same", 3: "ready" }) });
  await open("/pricing");
  await row("Compare the plans").waitFor();
  const buttons = () => page.locator("#historyList button.story-item .change-label").allInnerTexts();
  assert.deepEqual(await buttons(), ["Add a pricing page", "Tidy the header", "Compare the plans"]);
  assert.equal(await page.locator("#historyList :is(.change-coming, .coming)").count(), 0, "no grey shape for one not looked at");
  assert.match(await row("Tidy the header").innerText(), /in Header/);
  assert.equal(await row("Changed pricing").evaluate((x) => x.tagName), "DIV");
  assert.doesNotMatch(await row("Changed pricing").innerText(), /Before and after/);
  await row("Changed pricing").click();
  assert.match(await page.locator("#historyPanel .story-row.on").innerText(), /^Live/, "a click on one alike opens nothing");
  // The host finds it alike too: words alone, the rest as they were
  await page.evaluate((comparisons) => vibegardenTest.receive({ stage: null, notice: null, comparisons }), at({ 0: "new", 1: "same", 2: "same", 3: "ready" }));
  await row("Tidy the header").locator("xpath=self::div").waitFor();
  assert.deepEqual(await buttons(), ["Add a pricing page", "Compare the plans"]);
  // Timeline: the same
  await page.locator("#historyTimeline").click();
  assert.deepEqual(await page.locator("#historyList button.story-item .story-title").allInnerTexts(), ["Add a pricing page", "Compare the plans"]);
  assert.equal(await page.locator("#historyList .story-coming").count(), 0);
  assert.deepEqual(asked.visual, []);
  assert.deepEqual(errors, []);
});

test("Timeline draws the same changes as nodes under their months, keeps the place, and is remembered", async (t) => {
  const many = Array.from({ length: 24 }, (_, i) => ({ ...change(1, new Date(Date.UTC(2026, 3, 1 + i * 2, 10)).toISOString(), `Change ${i}`), id: `commit:${String(i).padStart(40, "0")}` }));
  const prompt = withChanges(sampleGraph()).changes[0];
  const { page, errors, open, row, picked, scroll } = await garden(t, { answer: () => ({ file: FILE, created: true, changes: [...many, prompt] }) });
  await open("/pricing");
  await row("Change 23").waitFor();
  const toggle = page.locator("#historyTimeline"), titles = () => page.locator("#historyList .story-title").allInnerTexts();
  const y = (words) => row(words).evaluate((b) => b.getBoundingClientRect().top);
  assert.equal(await toggle.getAttribute("aria-pressed"), "false", "the chat unless asked");
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-pressed"), "true");
  assert.deepEqual(await titles(), [...many.map((c) => c.label), prompt.text]);
  assert.equal(await page.locator("#historyList :is(.change-card, .change-day)").count(), 0);
  assert.deepEqual((await page.locator(".story-month").allInnerTexts()).slice(0, 2), ["April 2026", "May 2026"]);
  assert.match(await row("Change 23").innerText(), /^Change 23\s+Lovable · /);
  assert.equal(await page.locator(".story-node.prompt").count(), 1);
  assert.ok((await scroll()).left < 2, "still at the newest");
  // The stem ends on Live's own mark
  const [stem, live] = await page.evaluate(() => { const x = (e, pseudo) => { const s = getComputedStyle(e, pseudo), r = e.getBoundingClientRect(); return r.left + parseFloat(s.left) + parseFloat(s.width) / 2; }; return [x(document.querySelector(".story-node:last-child"), "::before"), x(document.querySelector(".story-live .story-item"), "::before")]; });
  assert.ok(Math.abs(stem - live) < .6, `${stem}, ${live}`);

  // A change opens the same before and after; back as a chat it is where it was
  await page.locator("#historyPanel .panel-body").evaluate((s) => { s.scrollTop = 500; });
  await row("Change 14").click();
  await page.waitForFunction(() => document.querySelectorAll(".changed-side iframe").length === 2);
  assert.match(await page.locator(".story-node.on .story-more").innerText(), /^commit 0000000/);
  const at = await y("Change 14");
  await toggle.click();
  assert.match(await picked(), /Change 14/);
  assert.ok(Math.abs((await y("Change 14")) - at) < 2, "kept where it was");
  await toggle.click();
  assert.ok(Math.abs((await y("Change 14")) - at) < 2);
  // Another page opens as a timeline too
  await page.locator(".where .home").click();
  await open("/changelog");
  await page.waitForFunction(() => document.querySelectorAll("#historyList .story-node").length === 25);
  assert.deepEqual(errors, []);
});

test("before and after is the same page from either list", async (t) => {
  const graph = withChanges(sampleGraph()), yearly = graph.changes[0];
  // The page's history has its own copy of a change, with this page's share alone
  const { page, errors, asked, open, row } = await garden(t, { graph, answer: () => ({ file: FILE, created: true, changes: [...CHANGES, { ...yearly, text: "Its own copy", pages: ["/pricing", "/", "/about"] }] }) });
  const shown = async () => { await page.waitForFunction(() => document.querySelectorAll(".changed-side iframe").length === 2 && /changes/.test(document.querySelector(".changed-page > .changed-message").textContent)); return page.locator(".changed-page").evaluate((f) => f.innerText); };
  await page.locator(".change.last .change-chip").first().click();
  const fromChanges = await shown();
  await page.locator("#historyLive .story-item").click();
  assert.equal(await page.locator(".changed-page").count(), 0);
  await row("Its own copy").click();
  assert.equal(await shown(), fromChanges);
  assert.match(fromChanges, /Show yearly prices/);
  assert.deepEqual(asked.visual.length, 2);
  assert.deepEqual(errors, []);
});

test("a change picked on it shows the page before and after, with its commit; Live brings the page back", async (t) => {
  const { page, errors, asked, open, row, picked } = await garden(t);
  await open("/pricing");
  await row("Compare the plans").click();
  await page.waitForFunction(() => document.querySelectorAll(".changed-side iframe").length === 2);
  assert.match(await picked(), /Compare the plans/);
  assert.equal(await page.locator(".story-row.on").count(), 1);
  assert.match(await page.locator(".story-more").innerText(), /^commit 4444444\s+\+5 −2\s+See the commit$/);
  assert.equal(await page.locator(".story-more a").getAttribute("href"), "https://example.test/4");
  assert.match(await page.locator(".changed-by").innerText(), /Compare the plans/, "a commit Changes doesn't list is named all the same");
  // The frames follow the room there is
  const width = () => page.locator(".changed-window").first().evaluate((w) => w.getBoundingClientRect().width), beside = await width();
  await page.locator("#historyToggle").click();
  await page.waitForFunction((was) => document.querySelector(".changed-window").getBoundingClientRect().width > was + 50, beside);
  await page.locator("#historyToggle").click();
  await page.waitForFunction((was) => Math.abs(document.querySelector(".changed-window").getBoundingClientRect().width - was) < 1, beside);

  // An old version whose packages aren't here: installed with nothing to click, and the wait says so
  await page.evaluate(() => { window.said = []; new MutationObserver(() => { const text = document.querySelector(".changed-page > .changed-message")?.textContent; if (text) said.push(text); }).observe(document.getElementById("view"), { subtree: true, childList: true, characterData: true }); });
  await row("Add a pricing page").click();
  await page.waitForFunction(() => document.querySelectorAll(".changed-side iframe").length === 2 && said.length > 1);
  assert.match((await page.evaluate(() => said)).join("\n"), /^Installing that version’s packages/m);
  assert.equal(await page.locator(".changed-do button").count(), 0);
  assert.deepEqual(asked.visual, ["4", "1"]);

  await page.locator(".story-live .story-item").click();
  assert.equal(await page.locator(".changed-page, .story-more").count(), 0);
  assert.match(await picked(), /^Live/);
  assert.deepEqual(errors, []);
});

test("a page opened from Changes opens on that change, in view on its history; another page has its own", async (t) => {
  const graph = withChanges(sampleGraph()), yearly = graph.changes[0];
  const { page, errors, asked, open, picked } = await garden(t, { viewport: { width: 1440, height: 560 }, graph, answer: (path) => (path === "/pricing" ? { file: FILE, created: false, changes: [...CHANGES, yearly, change(5, "2026-12-16T10:00:00Z", "Last")] } : { created: false, changes: [] }) });
  await page.locator(".change.last .change-chip").first().click();
  const on = page.locator("#historyList .story-item[aria-current]");
  await on.waitFor();
  assert.match(await picked(), /Show yearly prices/);
  const [card, frame] = [await on.boundingBox(), await page.locator("#historyPanel .panel-body").boundingBox()];
  assert.ok(card.y >= frame.y && card.y + card.height <= frame.y + frame.height, "in view");
  assert.match(await page.locator("#historySince").innerText(), /^6 changes, from /, "git's history here stops short of the first");
  assert.equal(await page.locator(".story-name", { hasText: "Created" }).count(), 0);
  await open("/changelog");
  await page.locator(".story-say").waitFor();
  assert.match(await page.locator("#historyList").innerText(), /it has no changes of its own/);
  assert.equal(await page.locator("#historySince").isVisible(), false);
  await open("/pricing");
  await page.locator("#historyList .story-item").first().waitFor();
  assert.deepEqual(asked.history, ["/pricing", "/changelog"], "kept while the app's history is the same");
  assert.deepEqual(errors, []);
});

test("a new commit joins the open page's history where it stands; one that can't be read says so and can be tried again", async (t) => {
  const graph = withChanges(sampleGraph()), next = change(6, "2026-12-16T12:00:00Z", "Brand new");
  let more = [];
  const { page, errors, open, row, scroll } = await garden(t, { viewport: { width: 1440, height: 560 }, graph, answer: (path, n) => (n === 1 ? null : { file: FILE, created: true, changes: [...CHANGES, ...more] }) });
  await open("/pricing");
  await page.getByRole("button", { name: "Try again" }).click();
  await row("Compare the plans").waitFor();
  more = [next];
  await page.evaluate((graph) => vibegardenTest.applyGraph(graph), { ...graph, changes: [next, ...graph.changes] });
  await row("Brand new").waitFor();
  await page.waitForFunction(() => { const s = document.querySelector("#historyPanel .panel-body"); return s.scrollHeight - s.scrollTop - s.clientHeight < 2; });
  assert.match(await page.locator("#historySince").innerText(), /4 changes since/);
  // Not while the person is reading further up
  await page.locator("#historySince").click();
  const at = (await scroll()).top;
  more = [next, change(7, "2026-12-16T13:00:00Z", "Newer still")];
  await page.evaluate((graph) => vibegardenTest.applyGraph(graph), { ...graph, changes: [more[1], next, ...graph.changes] });
  await row("Newer still").waitFor();
  assert.equal((await scroll()).top, at, "still where the person left it");
  assert.deepEqual(errors, []);
});

test("a read the host never answers ends: it says it took too long, and can be tried again", async (t) => {
  const { page, errors, asked, open, rows, row } = await garden(t, { waits: { pageHistory: 300 }, answer: (path, n) => (n === 1 ? new Promise(() => {}) : { file: FILE, created: true, changes: CHANGES }) });
  await open("/pricing");
  const line = page.locator("#historyList .story-say");
  await line.waitFor();
  // Being read first, then let go of
  await page.waitForFunction(() => document.querySelector("#historyList .story-say")?.firstChild.textContent === "That took too long. Try again.");
  assert.deepEqual(await rows(), []);
  const again = line.getByRole("button", { name: "Try again" });
  assert.equal(await again.isDisabled(), false);
  await again.click();
  await row("Compare the plans").waitFor();
  assert.deepEqual(asked.history, ["/pricing", "/pricing"]);
  assert.equal(await line.count(), 0);
  assert.deepEqual(errors, []);
});

test("an answer still on its way when a new commit comes in never replaces the newer one", async (t) => {
  const graph = withChanges(sampleGraph()), next = change(6, "2026-12-16T12:00:00Z", "Brand new");
  // The first answer, from before the commit, comes last
  const later = (ms) => new Promise((r) => setTimeout(r, ms));
  const { page, errors, open, row } = await garden(t, { graph, answer: async (path, n) => (n === 1 ? (await later(1500), { file: FILE, created: true, changes: CHANGES }) : { file: FILE, created: true, changes: [...CHANGES, next] }) });
  await open("/pricing");
  await page.evaluate((graph) => vibegardenTest.applyGraph(graph), { ...graph, changes: [next, ...graph.changes] });
  await row("Brand new").waitFor();
  await later(1700);
  // Opened again: from what was read last
  await open("/changelog");
  await open("/pricing");
  await row("Compare the plans").waitFor();
  assert.equal(await row("Brand new").count(), 1);
  assert.deepEqual(errors, []);
});

test("a saved file carries the histories and shows a change's commit; without any there is no list; a phone has it in a sheet", async (t) => {
  const graph = withChanges(sampleGraph()), yearly = graph.changes[0];
  const saved = await garden(t, { saved: true, graph: { ...graph, pageHistories: { changes: CHANGES, pages: { "/pricing": { file: FILE, created: true, ids: [...CHANGES.map((c) => c.id), yearly.id] } } } } });
  await saved.open("/pricing");
  assert.match(await saved.page.locator("#historySince").innerText(), /4 changes since/);
  assert.equal(await saved.page.locator("#historyList .story-see").count(), 0, "no before and after is promised");
  await saved.row("Add a pricing page").click();
  assert.match(await saved.page.locator(".story-more").innerText(), /See the commit/);
  assert.equal(await saved.page.locator(".changed-page").count(), 0, "there is no host to open an old version");

  const none = await garden(t, { saved: true });
  await none.open("/pricing");
  assert.equal(await none.page.locator("#historyToggle").isVisible(), false);
  assert.equal(await none.page.locator("#historyPanel").isVisible(), false);

  const phone = await garden(t, { viewport: { width: 390, height: 844 } });
  await phone.open("/pricing");
  assert.equal(await phone.page.locator("#historyPanel").isVisible(), false, "closed until asked for");
  await phone.page.locator(".toggles [data-panel=historyPanel]").click();
  await phone.row("Compare the plans").click();
  await phone.page.waitForFunction(() => document.querySelectorAll(".changed-side iframe").length === 2);
  assert.equal(await phone.page.locator("#historyPanel").isVisible(), false, "out of the way of what it opened");
  assert.deepEqual([...saved.errors, ...none.errors, ...phone.errors], []);
});

test("on a medium screen it waits behind its button", async (t) => {
  const { page, errors, open } = await garden(t, { viewport: { width: 1000, height: 760 } });
  await open("/pricing");
  const isOpen = (id) => page.locator(id).evaluate((p) => p.classList.contains("open"));
  assert.equal(await isOpen("#historyPanel"), false);
  await page.locator("#historyToggle").click();
  assert.equal(await isOpen("#historyPanel"), true);
  await page.locator("#historyToggle").click();
  assert.equal(await isOpen("#historyPanel"), false);
  assert.deepEqual(errors, []);
});
