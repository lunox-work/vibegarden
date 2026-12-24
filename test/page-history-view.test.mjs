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
// Past a phone the column keeps Changes, filtered to the open page (changes.js),
// and the page's own history is a timeline laid over it (shell.js). On a phone
// the page has its history in a sheet of its own (page-history.js): most of
// what is checked here is that sheet
const PHONE = { width: 390, height: 844 };
async function garden(t, { viewport = PHONE, saved = false, graph = withChanges(sampleGraph()), answer = () => ({ file: FILE, created: true, changes: CHANGES }), comparisons = null, waits = null, changes = null } = {}) {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport, reducedMotion: "reduce" }), errors = [], asked = { history: [], visual: [] };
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
    asked.visual.push(url.searchParams.get("id").slice(-1));
    const side = (revision) => ({ html: `<!doctype html><p>${revision}`, revision });
    const body = { before: side("b4b4b4b4"), after: side("af7eaf7e"), viewport: { width: 1280, height: 800 }, boxes: [] };
    // The oldest ran with other packages: the host says it installs them
    if (url.searchParams.get("id") !== CHANGES[0].id) return json(body);
    return route.fulfill({ status: 200, headers, contentType: "application/x-ndjson", body: `${JSON.stringify({ part: { viewport: body.viewport, installing: true } })}\n${JSON.stringify({ status: 200, body })}\n` });
  });
  await page.setContent(renderHtml(graph, { testHooks: true, live: saved ? null : { history: `${BASE}/history`, visual: { url: `${BASE}/visual`, token: "tok", ...(comparisons ? { comparisons } : {}) }, ...(waits ? { waits } : {}), ...(changes ? { changes } : {}) } }));
  await page.waitForFunction(() => document.querySelectorAll(".pt").length > 3);
  // The sheet, opened by its button in the dock where it isn't open
  const sheet = async () => { if (!(await page.locator("#historyPanel").evaluate((p) => p.classList.contains("open")))) await page.locator(".toggles [data-panel=historyPanel]").click(); };
  const open = async (path, { opened = true } = {}) => {
    await page.evaluate((path) => { location.hash = `#open=${encodeURIComponent(vibegardenTest.model.branches.find((b) => b.page.path === path).page.id)}`; }, path);
    await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "replay");
    if (opened && page.viewportSize().width <= 680) await sheet();
  };
  const rows = () => page.locator("#historyList .change-label").allInnerTexts();
  const row = (words) => page.locator("#historyList .story-item", { hasText: words });
  const picked = () => page.locator("#historyPanel .story-item[aria-current]").innerText();
  const scroll = () => page.locator("#historyPanel .panel-body").evaluate((s) => ({ top: s.scrollTop, left: s.scrollHeight - s.scrollTop - s.clientHeight }));
  return { page, errors, asked, open, sheet, rows, row, picked, scroll };
}

test("an open page's changes are Changes filtered to it: the same list in the same place, newest at the foot", async (t) => {
  // Past a phone: the column stays where it is and lists the changes to the open page alone
  const wide = await garden(t, { viewport: { width: 1440, height: 560 } });
  const box = (id) => wide.page.locator(id).boundingBox(), same = ["x", "y", "width", "height"];
  const cards = wide.page.locator("#changesList > li.change");
  await cards.first().waitFor();
  const tree = { list: await box("#changesPanel"), all: await cards.count() };
  assert.equal(await wide.page.locator("#pageHere").isVisible(), false, "the app's own list names no page");
  assert.equal(await wide.page.locator("#historyPanel").isVisible(), false);
  await wide.open("/pricing");
  await wide.page.waitForFunction((all) => document.querySelectorAll("#changesList > li.change").length < all, tree.all);
  const here = await box("#changesPanel");
  for (const side of same) assert.ok(Math.abs(here[side] - tree.list[side]) < 1, `the list keeps its ${side} (${tree.list[side]}, ${here[side]})`);
  assert.equal(await wide.page.locator("#historyPanel").isVisible(), false, "no sheet of its own past a phone");
  // Over the list, which page it is of: text, nothing to press
  assert.equal(await wide.page.locator("#pageHere").textContent(), "In page /pricing");
  assert.equal(await wide.page.locator("#pageHere button, #pageHere a").count(), 0);
  // The way back stands on that line, the arrow then the tree, and the bar has the app's name alone
  const inside = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;
  const line = await box("#pageHere"), arrow = await box("#backArrow"), tree2 = await box("#back"), words = await box("#pageHere span");
  assert.ok(inside(arrow, line) && inside(tree2, line), "both on the line");
  assert.ok(arrow.x + arrow.width <= tree2.x && tree2.x + tree2.width <= words.x, "in that order, before its words");
  const drawn = await box("#tree"), mid = { x: drawn.x + drawn.width / 2, y: drawn.y + drawn.height / 2 };
  assert.ok(Math.abs(mid.x - tree2.x - tree2.width / 2) < 2 && Math.abs(mid.y - tree2.y - tree2.height / 2) < 2, "the tree is drawn in its button");
  const left = await cards.count();
  assert.ok(left > 0);
  assert.equal(await wide.page.locator('#changesList > li.change:has(.change-chip[data-path="/pricing"])').count(), left, "every one left changed this page");
  // Flush with the page, which keeps the app's own desktop width
  assert.ok(here.x + here.width <= (await box("#view")).x + 0.5, "the page makes room");
  assert.ok((await box("#view")).width >= 1024, "for the app's own desktop");
  // The host was asked for the page's own history once, and for no comparison: one is made when a change is opened
  assert.deepEqual(wide.asked.history, ["/pricing"]);
  assert.deepEqual(wide.asked.visual, []);
  // Folded away here, it is folded away on the tree: one list, one choice
  await wide.page.locator("#columnToggle").click();
  // With the line gone, the way back is in the bar
  await wide.page.waitForFunction(() => document.getElementById("back").getBoundingClientRect().bottom <= 54 && document.getElementById("backArrow").getBoundingClientRect().bottom <= 54);
  await wide.page.locator("#back").click();
  await wide.page.waitForFunction(() => document.querySelector(".app").dataset.mode === "tree");
  assert.equal(await wide.page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")), false);
  assert.deepEqual(wide.errors, []);

  // On a phone the page's history is a sheet of its own, under the same days
  const { page, errors, asked, open, rows, row, picked, scroll } = await garden(t);
  await open("/pricing");
  await row("Compare the plans").waitFor();
  assert.equal(await page.locator("#historyTitle").innerText(), "Changes to Pricing");
  assert.match(await page.locator("#historySince").innerText(), /^3 changes since .*2026$/);
  assert.deepEqual(await rows(), ["Add a pricing page", "Tidy the header", "Changed pricing", "Compare the plans"]);
  // The day by the maker's name, on the first of each day (the redesign took the day's own row away)
  assert.equal(await page.locator("#historyList .change-on").count(), 4, "under their days, as in Changes");
  assert.match(await row("Add a pricing page").innerText(), /Lovable\s+.+\s+Created\s+Add a pricing page/);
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
  assert.deepEqual(asked.history, ["/pricing"]);
  assert.deepEqual(asked.visual, []);
  assert.deepEqual(errors, []);
});

test("on a page's history a change is a button; one the host still means to look at is grey, one it hasn't looked at is compared as it is opened, and one with nothing to show is left out", async (t) => {
  // The second is a commit inside a merge: on this page's history alone
  const sample = withChanges(sampleGraph()), graph = { ...sample, changes: [...sample.changes, ...CHANGES.filter((c, i) => i !== 1)] };
  const at = (states, planned = []) => ({ going: true, pages: Object.fromEntries(Object.entries(states).map(([i, state]) => [CHANGES[i].id, Object.fromEntries(graph.roles.map((r) => [r.name, { "/pricing": state }]))])), words: {}, rules: {}, planned: planned.map((i) => CHANGES[i].id) });
  const { page, errors, asked, open, row } = await garden(t, { graph, comparisons: at({ 0: "new", 2: "same", 3: "ready" }, [1]) });
  await open("/pricing");
  await row("Compare the plans").waitFor();
  const buttons = () => page.locator("#historyList button.story-item .change-label").allInnerTexts();
  assert.deepEqual(await buttons(), ["Add a pricing page", "Compare the plans"]);
  assert.equal(await page.locator(`#historyList .change-coming[data-id="${CHANGES[1].id}"]`).count(), 1, "the one on its way is grey");
  assert.equal(await page.locator("#historyList").getByText("Changed pricing").count(), 0, "one that looks alike is left out");
  // The host has it: a button
  await page.evaluate((comparisons) => vibegardenTest.receive({ stage: null, notice: null, comparisons }), at({ 0: "new", 1: "ready", 2: "same", 3: "ready" }));
  await row("Tidy the header").locator("xpath=self::button").waitFor();
  assert.deepEqual(await buttons(), ["Add a pricing page", "Tidy the header", "Compare the plans"]);
  assert.match(await row("Tidy the header").innerText(), /in Header/);
  assert.equal(await page.locator("#historyList :is(.change-coming, .coming)").count(), 0);
  // It looks alike after all: left out, the rest as they were
  await page.evaluate((comparisons) => vibegardenTest.receive({ stage: null, notice: null, comparisons }), at({ 0: "new", 1: "same", 2: "same", 3: "ready" }));
  await page.waitForFunction(() => ![...document.querySelectorAll("#historyList .change-label")].some((x) => x.textContent === "Tidy the header"));
  assert.deepEqual(await buttons(), ["Add a pricing page", "Compare the plans"]);
  // Timeline: the same
  await page.locator("#historyTimeline").click();
  assert.deepEqual(await page.locator("#historyList button.story-item .story-title").allInnerTexts(), ["Add a pricing page", "Compare the plans"]);
  assert.equal(await page.locator("#historyList .story-coming").count(), 0);
  assert.deepEqual(asked.visual, []);
  assert.deepEqual(errors, []);
});

test("beside an open page the column has every change to it: one of the five as it was compared, any other a button, whatever was compared of it on another page", async (t) => {
  const picked = [CHANGES[3], CHANGES[0]], graph = sampleGraph(), everyone = (at) => Object.fromEntries(graph.roles.map((r) => [r.name, at]));
  const changes = { key: "k0", list: picked, stops: picked.map((c) => ({ id: c.id, commit: c.id.slice(7), state: "ready" })), reading: false, failed: null };
  const comparisons = { going: false, why: {}, words: {}, rules: {}, pages: { [CHANGES[3].id]: everyone({ "/pricing": "ready" }), [CHANGES[0].id]: everyone({ "/pricing": "new" }), [CHANGES[1].id]: everyone({ "/": "ready" }) } };
  const { page, errors, asked, open } = await garden(t, { viewport: { width: 1440, height: 900 }, graph, changes, comparisons });
  await open("/pricing");
  const labels = CHANGES.map((c) => c.label), column = () => page.locator("#changesList .change-label").allInnerTexts();
  await page.waitForFunction((n) => document.querySelectorAll("#changesList .change").length === n, CHANGES.length, { timeout: 5000 });
  assert.deepEqual(await column(), labels);
  assert.equal(await page.locator("#changesList .change").filter({ has: page.locator("button.change-chip") }).count(), 4);
  await page.locator("#timelineToggle").click();
  assert.deepEqual(await page.locator("#timelineList button.story-item .story-title").allInnerTexts(), labels.map((words) => words.replace("/pricing", "pricing")), "Timeline has the same");
  // One found to look the same is left out of both
  await page.evaluate((comparisons) => vibegardenTest.receive({ stage: null, notice: null, comparisons }), { ...comparisons, pages: { ...comparisons.pages, [CHANGES[1].id]: everyone({ "/": "ready", "/pricing": "same" }) } });
  await page.waitForFunction(() => document.querySelectorAll("#changesList .change").length === 3, null, { timeout: 5000 });
  assert.equal((await column()).includes("Tidy the header"), false);
  // and so is one with no before and after of this page, though another page of it has one
  await page.evaluate((comparisons) => vibegardenTest.receive({ stage: null, notice: null, comparisons }), comparisons);
  await page.waitForFunction((n) => document.querySelectorAll("#changesList .change").length === n, CHANGES.length, { timeout: 5000 });
  await page.evaluate((comparisons) => vibegardenTest.receive({ stage: null, notice: null, comparisons }), { ...comparisons, pages: { ...comparisons.pages, [CHANGES[1].id]: everyone({ "/": "ready", "/pricing": "none" }) } });
  await page.waitForFunction(() => document.querySelectorAll("#changesList .change").length === 3, null, { timeout: 5000 });
  assert.equal((await column()).includes("Tidy the header"), false);
  assert.deepEqual(asked.visual, [], "nothing is compared until it is asked for");
  assert.deepEqual(errors, []);
});

test("a page since removed, whose own history the host has none of, lists the change that removed it: in the column, in Timeline and on a phone", async (t) => {
  const picked = [CHANGES[3], CHANGES[0]], graph = sampleGraph(), everyone = (at) => Object.fromEntries(graph.roles.map((r) => [r.name, at]));
  const changes = { key: "k0", list: picked, stops: picked.map((c) => ({ id: c.id, commit: c.id.slice(7), state: "ready" })), reading: false, failed: null };
  const comparisons = { going: false, why: {}, words: {}, rules: {}, pages: { [picked[0].id]: everyone({ "/pricing": "ready", "/old-plans": "gone" }), [picked[1].id]: everyone({ "/pricing": "ready" }) } };
  const removed = { graph, changes, comparisons, answer: () => ({ created: false, changes: [] }) }, chip = `#changesList .change[data-id="${picked[0].id}"] .change-chip[data-path="/old-plans"]`;
  const { page, errors } = await garden(t, { viewport: { width: 1440, height: 900 }, ...removed });
  await page.locator(chip).click();
  await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "replay");
  await page.locator("#pageHere").getByText("/old-plans").waitFor();
  await page.waitForFunction(() => document.querySelectorAll("#changesList .change").length === 1);
  assert.equal(await page.locator("#changesList .change.on").getAttribute("data-id"), picked[0].id, "lit, as it is the one shown");
  assert.equal(await page.locator("#changesList .story-say").count(), 0);
  await page.locator("#timelineToggle").click();
  assert.equal(await page.locator("#timelineList .story-row.on").getAttribute("data-id"), picked[0].id);
  // Not the other, which has nothing of this page
  assert.equal(await page.locator("#timelineList .story-row").count(), 1);

  const phone = await garden(t, { viewport: { width: 390, height: 844 }, ...removed });
  await phone.page.locator("#changesToggle").click();
  await phone.page.locator(chip).click();
  await phone.page.waitForFunction(() => document.querySelector(".app").dataset.mode === "replay");
  await phone.sheet();
  await phone.page.locator(`#historyList .story-row.on[data-id="${picked[0].id}"]`).waitFor();
  assert.deepEqual([...errors, ...phone.errors], []);
});

test("Timeline draws the same changes as nodes under their months, keeps the place, and is remembered", async (t) => {
  const many = Array.from({ length: 24 }, (_, i) => ({ ...change(1, new Date(Date.UTC(2026, 3, 1 + i * 2, 10)).toISOString(), `Change ${i}`), id: `commit:${String(i).padStart(40, "0")}` }));
  const prompt = withChanges(sampleGraph()).changes[0];
  const { page, errors, open, sheet, row, picked, scroll } = await garden(t, { answer: () => ({ file: FILE, created: true, changes: [...many, prompt] }) });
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
  // On a phone the sheet stepped aside for it: opened again, the change is picked there
  await sheet();
  assert.match(await page.locator(".story-node.on .story-more").innerText(), /^commit 0000000/);
  // Once the sheet has settled, with the change in the middle of the phone's
  // shorter sheet: one at its edge is brought fully into view, not kept
  await page.waitForTimeout(150);
  await row("Change 14").evaluate((b) => b.scrollIntoView({ block: "center" }));
  let at = await y("Change 14");
  for (let was = null; was !== at; ) { was = at; await page.waitForTimeout(150); at = await y("Change 14"); }
  await toggle.click();
  assert.match(await picked(), /Change 14/);
  assert.ok(Math.abs((await y("Change 14")) - at) < 2, "kept where it was");
  await toggle.click();
  assert.ok(Math.abs((await y("Change 14")) - at) < 2);
  // Another page opens as a timeline too
  await page.locator("#backArrow").click();
  await open("/changelog");
  await page.waitForFunction(() => document.querySelectorAll("#historyList .story-node").length === 25);
  assert.deepEqual(errors, []);
});

test("before and after is the same page from either list", async (t) => {
  const graph = withChanges(sampleGraph()), yearly = graph.changes[0];
  // The page's history has its own copy of a change, with this page's share alone.
  // Past a phone the lists are the column and the page's timeline laid over it
  const { page, errors, asked, row } = await garden(t, { viewport: { width: 1440, height: 900 }, graph, answer: () => ({ file: FILE, created: true, changes: [...CHANGES, { ...yearly, text: "Its own copy", pages: ["/pricing", "/", "/about"] }] }) });
  const shown = async () => { await page.waitForFunction(() => document.querySelectorAll(".changed-side iframe").length === 2 && /changes/.test(document.querySelector(".changed-page > .changed-message").textContent)); return page.locator(".changed-page").evaluate((f) => f.innerText); };
  await page.locator(".change.last .change-chip").first().click();
  const fromChanges = await shown();
  await page.locator("#backLive").click();
  assert.equal(await page.locator(".changed-page").count(), 0);
  await page.locator("#timelineToggle").click();
  await page.locator("#timelineList .story-item", { hasText: "Its own copy" }).click();
  assert.equal(await shown(), fromChanges);
  assert.match(fromChanges, /Show yearly prices/);
  assert.deepEqual(asked.visual.length, 2);
  assert.deepEqual(errors, []);
});

test("a change picked on it shows the page before and after, with its commit; Live brings the page back", async (t) => {
  const { page, errors, asked, open, sheet, row, picked } = await garden(t);
  await open("/pricing");
  await row("Compare the plans").click();
  await page.waitForFunction(() => document.querySelectorAll(".changed-side iframe").length === 2);
  // On a phone the sheet steps aside for what it opened: opened again, the change is picked there
  await sheet();
  assert.match(await picked(), /Compare the plans/);
  assert.equal(await page.locator(".story-row.on").count(), 1);
  assert.match(await page.locator(".story-more").innerText(), /^commit 4444444\s+\+5 −2\s+See the commit$/);
  assert.equal(await page.locator(".story-more a").getAttribute("href"), "https://example.test/4");
  assert.match(await page.locator(".changed-by").innerText(), /Compare the plans/, "a commit Changes doesn't list is named all the same");

  // An old version whose packages aren't here: installed with nothing to click, and the wait says so
  await page.evaluate(() => { window.said = []; new MutationObserver(() => { const text = document.querySelector(".changed-page > .changed-message")?.textContent; if (text) said.push(text); }).observe(document.getElementById("view"), { subtree: true, childList: true, characterData: true }); });
  await row("Add a pricing page").click();
  await page.waitForFunction(() => document.querySelectorAll(".changed-side iframe").length === 2 && said.length > 1);
  assert.match((await page.evaluate(() => said)).join("\n"), /^Installing that version’s packages/m);
  assert.equal(await page.locator(".changed-do button").count(), 0);
  assert.deepEqual(asked.visual, ["4", "1"]);

  await sheet();
  await page.locator(".story-live .story-item").click();
  assert.equal(await page.locator(".changed-page, .story-more").count(), 0);
  await sheet();
  assert.match(await picked(), /^Live/);
  assert.deepEqual(errors, []);

  // Past a phone the frames follow the room there is: the column folded away and back
  const wide = await garden(t, { viewport: { width: 1440, height: 900 } });
  await wide.open("/pricing");
  // The column says which version of the page is shown, in green on one change: the page as it is on the newest
  const shown = async () => { const at = wide.page.locator("#changesList > .at-time"); assert.equal(await at.count(), 1); assert.equal(await wide.page.locator("#changesList .page-on").count(), 1); assert.equal(await at.locator(".change-on:visible").count(), 1, "its day once"); return { id: await at.getAttribute("data-id"), words: await at.locator(".page-on").textContent() }; };
  const rows = () => wide.page.locator("#changesList > li.change").evaluateAll((all) => all.map((li) => li.dataset.id)), ids = await rows();
  const live = await shown();
  assert.equal(live.id, ids.at(-1));
  assert.match(live.words, /^Live · /);
  await wide.page.locator('#changesList .change-chip[data-path="/pricing"]').first().click();
  await wide.page.waitForFunction(() => document.querySelectorAll(".changed-side iframe").length === 2);
  const picture = await shown();
  assert.equal(picture.id, ids[0], "the change open before and after has it");
  assert.match(picture.words, /^Viewing /);
  assert.ok(await wide.page.locator(".time-rail").evaluate((rail) => { const r = rail.getBoundingClientRect(), c = document.querySelector("#changesList .at-time .change-card").getBoundingClientRect(); return !rail.hidden && Math.abs(r.top - c.top) < 2 && Math.abs(r.height - c.height) < 2; }), "with the line beside its card");
  const width = () => wide.page.locator(".changed-window").first().evaluate((w) => w.getBoundingClientRect().width), beside = await width();
  await wide.page.locator("#columnToggle").click();
  await wide.page.waitForFunction((was) => document.querySelector(".changed-window").getBoundingClientRect().width > was + 50, beside);
  await wide.page.locator("#columnToggle").click();
  await wide.page.waitForFunction((was) => Math.abs(document.querySelector(".changed-window").getBoundingClientRect().width - was) < 1, beside);
  await wide.page.locator("#backLive").click();
  await wide.page.waitForFunction(() => !document.querySelector(".changed-page"));
  assert.deepEqual(await shown(), live, "back to live, it is on the newest again");
  // An app that stops answering is not live, there too
  await wide.page.evaluate(() => vibegardenTest.receive({ stage: null, notice: "Your app isn’t running." }));
  assert.deepEqual(await shown(), { id: live.id, words: live.words.replace("Live", "Latest") });
  assert.deepEqual(wide.errors, []);
});

test("a page opened from Changes opens on that change, in view on its history; another page has its own", async (t) => {
  const graph = withChanges(sampleGraph()), yearly = graph.changes[0];
  const answer = (path) => (path === "/pricing" ? { file: FILE, created: false, changes: [...CHANGES, yearly, change(5, "2026-12-16T10:00:00Z", "Last")] } : path === "/docs" ? { file: "src/pages/Docs.tsx", created: false, changes: [] } : { created: false, changes: [] });
  // On a phone: Changes in its sheet, then the page's own
  const { page, errors, asked, open, sheet, picked } = await garden(t, { graph, answer });
  await page.locator("#changesToggle").click();
  await page.locator(".change.last .change-chip").first().click();
  await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "replay");
  await sheet();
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
  // A page with a file that none of the changes listed touched
  await open("/docs");
  await page.locator(".story-say", { hasText: "among the ones shown" }).waitFor();
  assert.match(await page.locator("#historyList").innerText(), /^\s*No changes to this page among the ones shown\.\s*$/);
  await open("/pricing");
  await page.locator("#historyList .story-item").first().waitFor();
  assert.deepEqual(asked.history, ["/pricing", "/changelog", "/docs"], "kept while the app's history is the same");
  assert.deepEqual(errors, []);

  // Past a phone the column, filtered to the page, lights the change shown and its page's button
  const wide = await garden(t, { viewport: { width: 1440, height: 560 }, graph, answer });
  await wide.page.locator(".change.last .change-chip").first().click();
  const lit = wide.page.locator("#changesList > li.change.on");
  await lit.waitFor();
  assert.match(await lit.innerText(), /Show yearly prices/);
  assert.equal(await lit.locator('.change-chip[data-path="/pricing"][aria-current]').count(), 1);
  const [row, list] = [await lit.boundingBox(), await wide.page.locator("#changesPanel .panel-body").boundingBox()];
  assert.ok(row.y >= list.y - 1 && row.y < list.y + list.height, "in view");
  assert.deepEqual(wide.errors, []);
});

test("a new commit joins the open page's history where it stands; one that can't be read says so and can be tried again", async (t) => {
  const graph = withChanges(sampleGraph()), next = change(6, "2026-12-16T12:00:00Z", "Brand new");
  let more = [];
  const { page, errors, open, row, scroll } = await garden(t, { graph, answer: (path, n) => (n === 1 ? null : { file: FILE, created: true, changes: [...CHANGES, ...more] }) });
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
  await saved.sheet();
  assert.match(await saved.page.locator(".story-more").innerText(), /See the commit/);
  assert.equal(await saved.page.locator(".changed-page").count(), 0, "there is no host to open an old version");

  const none = await garden(t, { saved: true });
  await none.open("/pricing", { opened: false });
  assert.equal(await none.page.locator(".toggles [data-panel=historyPanel]").isVisible(), false);
  assert.equal(await none.page.locator("#historyPanel").isVisible(), false);

  const phone = await garden(t);
  await phone.open("/pricing", { opened: false });
  assert.equal(await phone.page.locator("#historyPanel").isVisible(), false, "closed until asked for");
  await phone.page.locator(".toggles [data-panel=historyPanel]").click();
  await phone.row("Compare the plans").click();
  await phone.page.waitForFunction(() => document.querySelectorAll(".changed-side iframe").length === 2);
  assert.equal(await phone.page.locator("#historyPanel").isVisible(), false, "out of the way of what it opened");
  assert.deepEqual([...saved.errors, ...none.errors, ...phone.errors], []);
});

test("on a medium screen it is the column, filtered to the page, folded away and back by its button", async (t) => {
  // The redesign keeps Changes as the column past a phone: open from the start,
  // with no history panel of its own
  const { page, errors, open } = await garden(t, { viewport: { width: 1000, height: 760 } });
  await open("/pricing");
  const isOpen = (id) => page.locator(id).evaluate((p) => p.classList.contains("open"));
  assert.equal(await isOpen("#changesPanel"), true);
  assert.equal(await isOpen("#historyPanel"), false);
  await page.locator("#columnToggle").click();
  assert.equal(await isOpen("#changesPanel"), false);
  await page.locator("#columnToggle").click();
  assert.equal(await isOpen("#changesPanel"), true);
  assert.equal(await isOpen("#historyPanel"), false);
  assert.deepEqual(errors, []);
});
