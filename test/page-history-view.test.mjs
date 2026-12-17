// An open page's History panel: its timeline, folded and unfolded, and the
// page before and after the change picked on it (src/viewer/page-history.js)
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
async function garden(t, { viewport = { width: 1440, height: 900 }, saved = false, graph = withChanges(sampleGraph()), answer = () => ({ file: FILE, created: true, changes: CHANGES }) } = {}) {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport, reducedMotion: "reduce" }), errors = [], asked = { history: [], compare: [], first: [] };
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route(`${BASE}/**`, (route) => {
    const url = new URL(route.request().url()), headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const json = (body, status = 200) => route.fulfill({ status, headers, contentType: "application/json", body: JSON.stringify(body) });
    if (url.pathname.endsWith("/history")) {
      asked.history.push(url.searchParams.get("path"));
      const body = answer(url.searchParams.get("path"), asked.history.length);
      return body ? json(body) : json({}, 500);
    }
    if (url.searchParams.has("first")) { asked.first.push(Object.fromEntries(url.searchParams)); return json({}); }
    asked.compare.push(url.searchParams.get("id").slice(-1));
    const side = (revision) => ({ html: `<!doctype html><p>${revision}`, revision });
    const body = { before: side("b4b4b4b4"), after: side("af7eaf7e"), viewport: { width: 1280, height: 800 }, boxes: [] };
    // The oldest ran with other packages: the host says it installs them
    if (url.searchParams.get("id") !== CHANGES[0].id) return json(body);
    return route.fulfill({ status: 200, headers, contentType: "application/x-ndjson", body: `${JSON.stringify({ part: { viewport: body.viewport, installing: true } })}\n${JSON.stringify({ status: 200, body })}\n` });
  });
  await page.setContent(renderHtml(graph, { testHooks: true, live: saved ? null : { history: `${BASE}/history`, compare: { url: `${BASE}/compare`, token: "tok" } } }));
  await page.waitForFunction(() => document.querySelectorAll(".pt").length > 3);
  const open = async (path) => { await page.evaluate((path) => { location.hash = `#open=${encodeURIComponent(vibegardenTest.model.branches.find((b) => b.page.path === path).page.id)}`; }, path); await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "replay"); };
  const rows = () => page.locator("#story .story-item:visible").allInnerTexts().then((all) => all.map((text) => text.split(/\n+/)));
  const picked = () => page.locator("#story .story-item[aria-current]").innerText();
  return { page, errors, asked, open, rows, picked };
}

test("a page's history opens folded, from Created to Live, and unfolds in place under its months", async (t) => {
  const { page, errors, asked, open, rows, picked } = await garden(t);
  assert.equal(await page.locator("#historyPanel").isVisible(), false, "the tree has Changes, not History");
  await open("/pricing");
  const fold = page.locator(".story-fold");
  await fold.waitFor();
  assert.deepEqual((await rows()).map((r) => r[0]), ["Created", "Live"]);
  assert.match((await rows())[0].join(" "), /^Created Add a pricing page Lovable · /);
  assert.equal(await fold.innerText(), "3 changes");
  assert.equal(await fold.getAttribute("aria-expanded"), "false");
  assert.equal(await page.locator(".story-list > li").count(), 0, "drawn when they are asked for");
  assert.match(await picked(), /^Live/);
  // As tall as what it holds, and beside the page, never over it
  const box = (id) => page.locator(id).boundingBox(), small = (await box("#historyPanel")).height;
  assert.ok(small < 300, `a short panel (${small})`);
  const [side, view] = [await box("#historyPanel"), await box("#replay")];
  assert.ok(side.x + side.width < view.x, "the page makes room");

  await fold.click();
  assert.equal(await fold.getAttribute("aria-expanded"), "true");
  assert.equal(await page.locator(".story-month").count(), 2);
  const all = await rows();
  assert.deepEqual(all.map((r) => r[0]), ["Created", "Tidy the header", "Changed pricing", "Compare the plans", "Live"]);
  assert.match(all[1][1], / · in Header$/, "a part the page shares says which");
  assert.doesNotMatch(all[3][1], / in /);
  // The arrow keys move along it
  await fold.focus();
  await page.keyboard.press("ArrowDown");
  assert.match(await page.evaluate(() => document.activeElement.textContent), /^Tidy the header/);
  await fold.click();
  assert.deepEqual((await rows()).map((r) => r[0]), ["Created", "Live"]);
  // The host was asked once, and takes this page's comparisons first
  assert.deepEqual(asked.history, ["/pricing"]);
  assert.equal(asked.first.at(-1).path, "/pricing");
  assert.deepEqual(errors, []);
});

test("a change picked on it shows the page before and after, with its commit; Live brings the page back", async (t) => {
  const { page, errors, asked, open, picked } = await garden(t);
  await open("/pricing");
  await page.locator(".story-fold").click();
  await page.locator(".story-item", { hasText: "Compare the plans" }).click();
  await page.waitForFunction(() => document.querySelectorAll(".changed-side iframe").length === 2);
  assert.match(await picked(), /^Compare the plans/);
  assert.equal(await page.locator(".story-row.on").count(), 1);
  assert.match(await page.locator(".story-more").innerText(), /^4444444\s+\+5 −2\s+See the commit$/);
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
  await page.locator(".story-item", { hasText: "Add a pricing page" }).click();
  await page.waitForFunction(() => document.querySelectorAll(".changed-side iframe").length === 2 && said.length > 1);
  assert.match((await page.evaluate(() => said)).join("\n"), /^Installing that version’s packages/m);
  assert.equal(await page.locator(".changed-do button").count(), 0);
  assert.deepEqual(asked.compare, ["4", "1"]);

  await page.locator(".story-live .story-item").click();
  assert.equal(await page.locator(".changed-page, .story-more").count(), 0);
  assert.match(await picked(), /^Live/);
  assert.deepEqual(errors, []);
});

test("a page opened from Changes opens on that change, in view on its history; another page has its own", async (t) => {
  const graph = withChanges(sampleGraph()), yearly = graph.changes[0];
  const { page, errors, asked, open, picked } = await garden(t, { graph, answer: (path) => (path === "/pricing" ? { file: FILE, created: false, changes: [...CHANGES, yearly, change(5, "2026-12-16T10:00:00Z", "Last")] } : { created: false, changes: [] }) });
  await page.locator(".change.last .change-chip").first().click();
  await page.locator(".story-list .story-item[aria-current]").waitFor();
  assert.match(await picked(), /^Show yearly prices/);
  assert.equal(await page.locator(".story-fold").getAttribute("aria-expanded"), "true");
  assert.match(await page.locator(".story-end").first().innerText(), /^Oldest change here/, "git's history here stops short of the first");
  await open("/changelog");
  await page.locator(".story-say").waitFor();
  assert.match(await page.locator("#story").innerText(), /it has no history of its own/);
  await open("/pricing");
  await page.locator(".story-fold").waitFor();
  assert.deepEqual(asked.history, ["/pricing", "/changelog"], "kept while the app's history is the same");
  assert.deepEqual(errors, []);
});

test("a new commit joins the open page's history where it stands; one that can't be read says so and can be tried again", async (t) => {
  const graph = withChanges(sampleGraph()), next = change(6, "2026-12-16T12:00:00Z", "Brand new");
  let more = [];
  const { page, errors, open } = await garden(t, { graph, answer: (path, n) => (n === 1 ? null : { file: FILE, created: true, changes: [...CHANGES, ...more] }) });
  await open("/pricing");
  await page.getByRole("button", { name: "Try again" }).click();
  await page.locator(".story-fold").click();
  more = [next];
  await page.evaluate((graph) => vibegardenTest.applyGraph(graph), { ...graph, changes: [next, ...graph.changes] });
  await page.locator(".story-item", { hasText: "Brand new" }).waitFor();
  assert.equal(await page.locator(".story-fold").innerText(), "4 changes");
  assert.equal(await page.locator(".story-fold").getAttribute("aria-expanded"), "true", "still as the person left it");
  assert.deepEqual(errors, []);
});

test("a saved file carries the histories and shows a change's commit; without any there is no History; a phone has it in a sheet", async (t) => {
  const graph = withChanges(sampleGraph()), yearly = graph.changes[0];
  const saved = await garden(t, { saved: true, graph: { ...graph, pageHistories: { changes: CHANGES, pages: { "/pricing": { file: FILE, created: true, ids: [...CHANGES.map((c) => c.id), yearly.id] } } } } });
  await saved.open("/pricing");
  assert.equal(await saved.page.locator(".story-fold").innerText(), "4 changes");
  await saved.page.locator(".story-item", { hasText: "Add a pricing page" }).click();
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
  await phone.page.locator(".story-fold").click();
  await phone.page.locator(".story-item", { hasText: "Compare the plans" }).click();
  await phone.page.waitForFunction(() => document.querySelectorAll(".changed-side iframe").length === 2);
  assert.equal(await phone.page.locator("#historyPanel").isVisible(), false, "out of the way of what it opened");
  assert.deepEqual([...saved.errors, ...none.errors, ...phone.errors], []);
});

test("on a medium screen History waits behind its button", async (t) => {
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
