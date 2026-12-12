// No background pictures here: pictures.test.mjs covers them
process.env.VIBEGARDEN_PICTURES ??= "0";
// The bubble on the app's pages, in a real browser against the Vite dev server
import assert from "node:assert/strict";
import { test } from "node:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createServer as createVite } from "vite";
import { launchBrowser } from "../src/browser.mjs";
import vibegarden from "../src/host/vite.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const folder = (t, files) => tempFolder(t, "bubble", files);
const routes = (...paths) => `import { Routes, Route } from "react-router-dom";\nexport const App = () => (<Routes>${paths.map((p) => `<Route path="${p}" element={null} />`).join("")}</Routes>);\n`;
const APP = {
  ".git/HEAD": "ref: refs/heads/main\n",
  "package.json": { name: "bubble-app", private: true, type: "module", dependencies: { "react-router-dom": "6" }, devDependencies: { vite: "6" } },
  "index.html": '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.js"></script></body></html>',
  "src/main.js": 'document.getElementById("root").textContent = "the app";\n',
  "src/App.tsx": routes("/", "/pricing"),
};
// Inside the bubble's shadow root
const shadow = (page, fn, arg) => page.evaluate(([f, a]) => new Function("root", "arg", `return (${f})(root, arg)`)(document.querySelector("vibegarden-bubble")?.shadowRoot, a), [fn.toString(), arg]);
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error("timed out"); await new Promise((r) => setTimeout(r, 100)); } };

test("the bubble: nowhere in an automated browser, a panel that counts the pages and opens the garden, Hide for the tab", async (t) => {
  const root = await folder(t, APP);
  const out = await folder(t, {});
  const server = await createVite({ root, configFile: false, logLevel: "silent", plugins: [vibegarden({ out })], server: { port: 0, host: "127.0.0.1", strictPort: false } });
  await server.listen();
  t.after(() => server.close());
  const base = `http://localhost:${server.httpServer.address().port}`;
  const browser = await launchBrowser();
  t.after(() => browser.close());

  // Driven by automation, as the garden's own pictures are: nothing is drawn
  const plain = await browser.newPage();
  await plain.goto(base + "/");
  await plain.waitForFunction(() => document.getElementById("root").textContent === "the app");
  await plain.waitForLoadState("networkidle");
  assert.equal(await plain.evaluate(() => navigator.webdriver), true);
  assert.equal(await plain.locator("vibegarden-bubble").count(), 0, "never in a picture");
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
  assert.equal(await button.getAttribute("title"), "Vibegarden");

  // The panel: how many pages the garden drew, and the way into it
  await button.click();
  assert.equal(await button.getAttribute("aria-expanded"), "true");
  const panel = page.locator("vibegarden-bubble .p");
  assert.equal(await panel.locator("h2").textContent(), "Vibegarden");
  await until(async () => (await panel.locator(".c").count()) && (await panel.locator(".c").textContent()) === "2 pages");
  assert.equal(await panel.locator("a.go").textContent(), "Open the garden");
  assert.equal(await panel.locator("a.go").getAttribute("href"), `${base}/vibegarden/`);
  assert.equal(await shadow(page, (r) => r.activeElement?.tagName), "A", "focus goes into the panel");
  // It follows the garden while it is open
  await writeFile(join(root, "src/App.tsx"), routes("/", "/pricing", "/settings"));
  await until(async () => (await panel.locator(".c").textContent()) === "3 pages");
  await page.keyboard.press("Escape");
  assert.equal(await panel.isVisible(), false);
  assert.equal(await shadow(page, (r) => r.activeElement?.className), "b", "and back to the button");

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
  const hide = panel.getByRole("button", { name: "Hide" });
  assert.equal(await hide.getAttribute("title"), "Hide in this tab");
  await hide.click();
  assert.equal(await page.locator("vibegarden-bubble").count(), 0);
  await page.reload();
  await page.waitForLoadState("networkidle");
  assert.equal(await page.locator("vibegarden-bubble").count(), 0, "still hidden in this tab");
  const other = await context.newPage();
  await other.goto(base + "/");
  await other.locator("vibegarden-bubble .b").waitFor({ timeout: 5000 });
  assert.deepEqual(errors, []);
});

test("the bubble's panel says the stage while the garden grows, one page as one, and spans a phone's width", async (t) => {
  const root = await folder(t, APP);
  const server = await createVite({ root, configFile: false, logLevel: "silent", plugins: [vibegarden({ out: join(root, "..", "out-bubble-phone") })], server: { port: 0, host: "127.0.0.1", strictPort: false } });
  await server.listen();
  t.after(() => server.close());
  const base = `http://localhost:${server.httpServer.address().port}`;
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.addInitScript(() => localStorage.setItem("vibegarden:bubble", "show"));
  let status = { pages: 0, stage: "Reading the code…" };
  await page.route("**/vibegarden/status.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(status) }));
  await page.goto(base + "/");
  const button = page.locator("vibegarden-bubble .b");
  await button.waitFor();
  await button.click();
  const panel = page.locator("vibegarden-bubble .p");
  await until(async () => (await panel.locator(".c").count()) && (await panel.locator(".c").textContent()) === "Reading the code…");
  status = { pages: 1 };
  await until(async () => (await panel.locator(".c").textContent()) === "1 page");
  // On a phone the panel spans the width above the button
  const box = await panel.boundingBox();
  assert.ok(box.x <= 12 && box.width >= 360, `panel ${JSON.stringify(box)}`);
});
