// No background pictures here: pictures.test.mjs covers them
process.env.VIBEGARDEN_PICTURES ??= "0";
// The bubble on the app's pages and the garden's Changes list, in a real
// browser against the Vite dev server and a live host
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer as createVite } from "vite";
import { launchBrowser } from "../src/browser.mjs";
import { createHost } from "../src/host/core.mjs";
import vibegarden from "../src/host/vite.mjs";

async function folder(t, files) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-bubble-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, ".."), { recursive: true });
    await writeFile(join(root, path), typeof content === "string" ? content : JSON.stringify(content, null, 2) + "\n");
  }
  return root;
}
const APP = {
  ".git/HEAD": "ref: refs/heads/main\n",
  "package.json": { name: "bubble-app", private: true, type: "module", dependencies: { "react-router-dom": "6" }, devDependencies: { vite: "6" } },
  "index.html": '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.js"></script></body></html>',
  "src/main.js": 'document.getElementById("root").textContent = "the app";\n',
  "src/App.tsx": 'import { Routes, Route } from "react-router-dom";\nexport const App = () => (<Routes><Route path="/" element={null} /></Routes>);\n',
};
const pair = (id, name, createdAt, after = "failed") => ({
  version: 1, id, name, createdAt,
  frozen: { test: { id: `${id}.test`, page: "/pricing", role: "guest", title: `${name} test` }, settings: {} },
  before: { status: "passed", complete: true, at: createdAt, revision: "abc1234" },
  after: after ? { status: after, complete: true, at: createdAt.replace(/:00\./, ":30."), revision: "def5678" } : null,
});
const writePair = (out, p) => writeFile(join(out, "pairs", p.id, "pair.json"), JSON.stringify(p), { flag: "w" }).catch(async () => {
  await mkdir(join(out, "pairs", p.id), { recursive: true });
  await writeFile(join(out, "pairs", p.id, "pair.json"), JSON.stringify(p));
});
// Inside the bubble's shadow root
const shadow = (page, fn, arg) => page.evaluate(([f, a]) => new Function("root", "arg", `return (${f})(root, arg)`)(document.querySelector("vibegarden-bubble")?.shadowRoot, a), [fn.toString(), arg]);
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error("timed out"); await new Promise((r) => setTimeout(r, 100)); } };

test("the bubble: nowhere in an automated browser, a panel of changes and broken tests, a finished change announced once, Hide for the tab", async (t) => {
  const root = await folder(t, APP);
  const out = await folder(t, {});
  await writePair(out, pair("annual-savings-3f9a", "Annual savings", "2026-12-10T03:10:00.000Z"));
  const server = await createVite({ root, configFile: false, logLevel: "silent", plugins: [vibegarden({ out })], server: { port: 0, host: "127.0.0.1", strictPort: false } });
  await server.listen();
  t.after(() => server.close());
  const base = `http://localhost:${server.httpServer.address().port}`;
  const browser = await launchBrowser();
  t.after(() => browser.close());

  // Driven by automation, as Vibegarden's own runs are: nothing is drawn
  const plain = await browser.newPage();
  await plain.goto(base + "/");
  await plain.waitForFunction(() => document.getElementById("root").textContent === "the app");
  await plain.waitForLoadState("networkidle");
  assert.equal(await plain.evaluate(() => navigator.webdriver), true);
  assert.equal(await plain.locator("vibegarden-bubble").count(), 0, "never in a recording");
  await plain.close();

  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(() => localStorage.setItem("vibegarden:bubble", "show"));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/");
  const button = page.locator("vibegarden-bubble .b");
  await button.waitFor({ timeout: 5000 });
  assert.equal(await button.getAttribute("aria-label"), "Vibegarden");
  // The first visit remembers the change already there without announcing it
  await until(() => page.evaluate(() => localStorage.getItem("vibegarden:bubble:seen") !== null));
  assert.equal(await page.locator("vibegarden-bubble .say").isVisible(), false);

  // The panel: its changes, nothing broken, the counts, the way into the garden
  await button.click();
  assert.equal(await button.getAttribute("aria-expanded"), "true");
  const panel = page.locator("vibegarden-bubble .p");
  await until(async () => (await panel.locator("a.r").count()) === 1);
  const row = panel.locator("a.r").first();
  assert.equal(await row.locator("b").textContent(), "Annual savings");
  assert.equal(await row.locator("small").textContent(), "Before: Works · After: Broken");
  assert.equal(await row.getAttribute("href"), `${base}/vibegarden/change/annual-savings-3f9a`);
  assert.equal(await panel.locator(".e").textContent(), "Nothing is broken.");
  assert.equal(await panel.locator(".c").textContent(), "0 work · 0 broken · 0 pending");
  assert.equal(await panel.locator("a.go").getAttribute("href"), `${base}/vibegarden/`);
  assert.equal(await shadow(page, (r) => r.activeElement?.tagName), "A", "focus goes into the panel");
  await page.keyboard.press("Escape");
  assert.equal(await panel.isVisible(), false);
  assert.equal(await shadow(page, (r) => r.activeElement?.className), "b", "and back to the button");

  // A change that finishes now is announced beside the button
  await writePair(out, pair("popular-badge-0b1c", "Popular badge", "2026-12-10T04:00:00.000Z", "passed"));
  const say = page.locator("vibegarden-bubble .say");
  await say.waitFor({ timeout: 8000 });
  assert.equal(await say.locator("span").textContent(), "Change recorded: Popular badge");
  assert.equal(await say.locator("a").getAttribute("href"), `${base}/vibegarden/change/popular-badge-0b1c`);
  assert.equal(await button.getAttribute("aria-label"), "Vibegarden: a change was recorded");
  await say.getByRole("button", { name: "Dismiss" }).click();
  assert.equal(await say.isVisible(), false);
  await page.reload();
  await button.waitFor();
  await page.waitForTimeout(600);
  assert.equal(await say.isVisible(), false, "a change is announced once");

  // A click outside closes the panel
  await button.click();
  await panel.waitFor();
  await page.mouse.click(200, 200);
  assert.equal(await panel.isVisible(), false);

  // Night follows the garden's choice in this browser
  await page.evaluate(() => localStorage.setItem("vibegarden:theme", "night"));
  await page.reload();
  await button.waitFor();
  assert.equal(await page.locator("vibegarden-bubble").getAttribute("data-theme"), "night");

  // Hide puts it away for this tab only
  await button.click();
  await panel.getByRole("button", { name: "Hide" }).click();
  assert.equal(await page.locator("vibegarden-bubble").count(), 0);
  await page.reload();
  await page.waitForLoadState("networkidle");
  assert.equal(await page.locator("vibegarden-bubble").count(), 0, "still hidden in this tab");
  const other = await context.newPage();
  await other.goto(base + "/");
  await other.locator("vibegarden-bubble .b").waitFor({ timeout: 5000 });
  assert.deepEqual(errors, []);
});

test("the bubble's panel: five of each, the rest in the garden, broken rows open their replay, names set as text", async (t) => {
  const root = await folder(t, APP);
  const server = await createVite({ root, configFile: false, logLevel: "silent", plugins: [vibegarden({ out: join(root, "..", "out-bubble-many") })], server: { port: 0, host: "127.0.0.1", strictPort: false } });
  await server.listen();
  t.after(() => server.close());
  const base = `http://localhost:${server.httpServer.address().port}`;
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.addInitScript(() => localStorage.setItem("vibegarden:bubble", "show"));
  const change = (i, after) => ({ id: `change-${i}-abcd`, name: i === 0 ? "<img src=x onerror=alert(1)>" : `Change ${i}`, createdAt: `2026-12-10T0${i}:00:00.000Z`, test: { label: "t", page: "/", journey: "Visitor" }, before: { status: "passed", complete: true, at: null }, after });
  const status = {
    counts: { works: 38, broken: 7, pending: 12 },
    broken: Array.from({ length: 7 }, (_, i) => ({ node: `test:guest:help.case ${i}`, name: `When a visitor types “HELP ${i}” into “Search”, they see “Help centre” and 2 more things`, label: `Broken ${i}`, page: "/help", journey: "Visitor" })),
    changes: [change(0, null), ...Array.from({ length: 6 }, (_, i) => change(i + 1, { status: "passed", complete: true, at: `2026-12-10T0${i + 1}:00:30.000Z` }))],
  };
  await page.route("**/vibegarden/status.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(status) }));
  await page.goto(base + "/");
  const button = page.locator("vibegarden-bubble .b");
  await button.waitFor();
  await until(async () => (await page.locator("vibegarden-bubble .n").textContent()) === "7");
  await button.click();
  const panel = page.locator("vibegarden-bubble .p");
  await until(async () => (await panel.locator("a.r").count()) === 10);
  assert.equal(await panel.locator(".c").textContent(), "38 work · 7 broken · 12 pending");
  const first = panel.locator("a.r").first();
  assert.equal(await first.locator("b").textContent(), "<img src=x onerror=alert(1)>", "a name is text, never markup");
  assert.equal(await first.locator("small").textContent(), "Before: Works · waiting for its after side");
  assert.equal(await panel.locator("a.more").nth(0).textContent(), "See the rest in the garden");
  assert.equal(await panel.locator("a.more").nth(1).textContent(), "2 more in the garden");
  const brokenRow = panel.locator("a.r").nth(5);
  assert.equal(await brokenRow.locator("b").textContent(), "When a visitor types “HELP 0” into “Search”, they see “Help centre” and 2 more things", "named as the garden names it");
  const lineHeight = await brokenRow.locator("b").evaluate((b) => parseFloat(getComputedStyle(b).lineHeight) || parseFloat(getComputedStyle(b).fontSize) * 1.4);
  assert.ok((await brokenRow.locator("b").boundingBox()).height <= lineHeight * 2 + 2, "a long sentence takes two lines at most");
  assert.equal(await brokenRow.locator("small").textContent(), "/help · Visitor");
  assert.equal(await brokenRow.getAttribute("href"), `${base}/vibegarden/#open=${encodeURIComponent("test:guest:help.case 0")}`);
  // On a phone the panel spans the width above the button
  const box = await panel.boundingBox();
  assert.ok(box.x <= 12 && box.width >= 360, `panel ${JSON.stringify(box)}`);
});

test("the bubble greets once in a new browser, offers a prompt to try, and says when a change is being recorded", async (t) => {
  const root = await folder(t, APP);
  const out = await folder(t, {});
  const server = await createVite({ root, configFile: false, logLevel: "silent", plugins: [vibegarden({ out })], server: { port: 0, host: "127.0.0.1", strictPort: false } });
  await server.listen();
  t.after(() => server.close());
  const base = `http://localhost:${server.httpServer.address().port}`;
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ["clipboard-read", "clipboard-write"] });
  await context.addInitScript(() => localStorage.setItem("vibegarden:bubble", "show"));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/");
  const button = page.locator("vibegarden-bubble .b"), say = page.locator("vibegarden-bubble .say");
  await say.waitFor({ timeout: 5000 });
  assert.equal(await say.locator("span").textContent(), "Vibegarden is set up. Ask your coding agent for a change and it shows up here.");
  assert.equal(await say.locator("a").isVisible(), false, "nothing to watch yet");
  assert.equal(await button.getAttribute("aria-label"), "Vibegarden");
  await page.reload();
  await button.waitFor();
  await page.waitForTimeout(600);
  assert.equal(await say.isVisible(), false, "once: not again after a reload");

  // The empty panel copies a first prompt
  await button.click();
  const copy = page.locator("vibegarden-bubble .p button.try");
  await copy.waitFor();
  assert.equal(await copy.textContent(), "Copy a prompt to try");
  await copy.click();
  await until(async () => (await copy.textContent()) === "Copied");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "Make one small change a visitor can see on the home page, your pick, and show it to me before and after.");
  await until(async () => (await copy.textContent()) === "Copy a prompt to try", 4000);

  // A recording under way: the ring pulses and the line says so, with nothing to dismiss
  let recording = { id: "popular-badge-0b1c", name: "Most popular badge", side: "before" };
  await page.route("**/vibegarden/status.json", async (route) => {
    const answer = await route.fetch();
    route.fulfill({ response: answer, json: { ...(await answer.json()), ...(recording ? { recording } : {}) } });
  });
  await page.keyboard.press("Escape");
  await say.waitFor({ timeout: 5000 });
  assert.equal(await say.locator("span").textContent(), "Recording before the change: Most popular badge");
  assert.equal(await say.getByRole("button", { name: "Dismiss" }).isVisible(), false);
  assert.equal(await button.getAttribute("aria-label"), "Vibegarden: recording a change");
  assert.equal(await button.evaluate((b) => b.classList.contains("rec")), true);
  recording = { ...recording, side: "after" };
  await until(async () => (await say.locator("span").textContent()) === "Recording after the change: Most popular badge");
  // Done: the line goes, and the finished change is announced as before
  recording = null;
  await writePair(out, pair("popular-badge-0b1c", "Most popular badge", "2099-01-01T00:00:00.000Z", "passed"));
  await until(async () => (await say.locator("span").textContent()) === "Change recorded: Most popular badge");
  assert.equal(await button.evaluate((b) => b.classList.contains("rec")), false);
  assert.equal(await say.locator("a").textContent(), "Watch before and after");

  // A clipboard the browser refuses: the prompt in a box, selected
  const refused = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await refused.addInitScript(() => {
    localStorage.setItem("vibegarden:bubble", "show");
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("denied")) } });
  });
  const phone = await refused.newPage();
  await phone.route("**/vibegarden/status.json", (route) => route.fulfill({ json: { counts: { works: 0, broken: 0, pending: 0 }, broken: [], changes: [] } }));
  await phone.goto(base + "/");
  await phone.locator("vibegarden-bubble .b").click();
  await phone.locator("vibegarden-bubble .p button.try").click();
  const area = phone.locator("vibegarden-bubble .p textarea");
  await area.waitFor();
  assert.equal(await area.inputValue(), "Make one small change a visitor can see on the home page, your pick, and show it to me before and after.");
  assert.deepEqual(await area.evaluate((a) => [a.readOnly, a.selectionStart, a.selectionEnd === a.value.length, a.getRootNode().activeElement === a]), [true, 0, true, true], "read-only, selected and focused");
  assert.deepEqual(errors, []);
});

test("the garden's Changes: a live page lists the recorded changes and links each to its before and after", async (t) => {
  const root = await folder(t, APP);
  const out = await folder(t, {});
  await writePair(out, pair("annual-savings-3f9a", "Annual savings", "2026-12-10T03:10:00.000Z"));
  await writePair(out, pair("popular-badge-0b1c", "Popular badge", "2026-12-10T04:00:00.000Z", null));
  const host = createHost({ repo: root, out });
  const server = createServer((req, res) => { if (!host.handleNode(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { host.close(); server.close(); });
  const base = `http://localhost:${server.address().port}`;
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/vibegarden/`);
  const open = page.locator("#changesOpen");
  await open.waitFor({ timeout: 5000 });
  await open.click();
  const list = page.locator("#headList");
  await list.locator("a.hl-row").first().waitFor();
  assert.equal(await open.getAttribute("aria-expanded"), "true");
  assert.equal(await list.locator("h3").textContent(), "Changes");
  const rows = await list.locator("a.hl-row").evaluateAll((as) => as.map((a) => [a.querySelector("span").textContent, a.querySelector("small").textContent, a.getAttribute("href")]));
  assert.deepEqual(rows, [
    ["Popular badge", "Before: Works · waiting for its after side", `${base}/vibegarden/change/popular-badge-0b1c`],
    ["Annual savings", "Before: Works · After: Broken", `${base}/vibegarden/change/annual-savings-3f9a`],
  ]);
  await page.keyboard.press("Escape");
  await list.waitFor({ state: "hidden" });
  assert.equal(await open.getAttribute("aria-expanded"), "false");
  // Opened again it reads the changes again
  await rm(join(out, "pairs"), { recursive: true, force: true });
  await open.click();
  await list.locator(".head-empty").waitFor();
  assert.equal(await list.locator(".head-empty").textContent(), "No changes recorded yet. Ask your coding agent for a change.");
  assert.deepEqual(errors, []);
});
