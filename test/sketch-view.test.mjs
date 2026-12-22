// A sketch in the viewer: a pending page of a journey that needs a sign-in
// opens on its sketch, under the line that says what it is, and stays
// pending everywhere else: no leaves on the tree, Pending on its label.
// Spec: docs/specs/2026-12-14-sketch-without-signin-design.md
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../src/browser.mjs";
import { renderHtml } from "../src/render.mjs";
import { sampleGraph } from "./fixtures/sample-graph.mjs";

// A 1 × 1 PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const LINE = "Opened with a demo login: a made-up account, with none of your data.";

test("a page with a sketch opens on it, said for what it is, and stays pending", { timeout: 60000 }, async (t) => {
  const out = await mkdtemp(join(tmpdir(), "vibegarden-sketch-view-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const graph = sampleGraph({ roles: ["guest", "member", "admin"], needs: { admin: "none" } });
  const node = (id) => graph.nodes.find((n) => n.id === id);
  assert.equal(graph.roles.find((r) => r.name === "admin").signin, "none");
  node("p:admin:/dashboard").sketch = { screenshot: "shots/sketch-admin-dashboard.png", at: "2026-12-14T10:00:00.000Z", heading: "Dashboard" };
  await mkdir(join(out, "shots"), { recursive: true });
  await writeFile(join(out, "shots/sketch-admin-dashboard.png"), PNG);
  const file = join(out, "index.html");
  await writeFile(file, renderHtml(graph, { testHooks: true }));

  const browser = await launchBrowser();
  t.after(() => browser.close());
  const view = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const errors = [];
  view.on("pageerror", (e) => errors.push(e.message));

  await view.goto(`${pathToFileURL(file).href}#open=${encodeURIComponent("p:admin:/dashboard")}`);
  await view.locator("#view .frame.sketched img").waitFor();
  assert.equal(await view.locator("#view .frame .sketch-note p").first().textContent(), LINE);
  assert.equal(await view.locator("#view .frame.sketched img").getAttribute("alt"), "Admin’s Dashboard, opened with a demo login");
  assert.equal(await view.locator("#view .frame.sketched img").getAttribute("src"), "shots/sketch-admin-dashboard.png");
  assert.ok(await view.locator("#view .frame").evaluate((f) => f.classList.contains("source-only")), "the page is still pending");

  // Drawn by the app's own server, it can hold the person's data: it says so
  node("p:admin:/settings").sketch = { screenshot: "shots/sketch-admin-dashboard.png", at: "2026-12-14T10:00:00.000Z", heading: "Settings", appData: true };
  const theirs = join(out, "theirs.html");
  await writeFile(theirs, renderHtml(graph, { testHooks: true }));
  const other = await browser.newPage();
  await other.goto(`${pathToFileURL(theirs).href}#open=${encodeURIComponent("p:admin:/settings")}`);
  assert.equal(await other.locator("#view .frame .sketch-note p").first().textContent(), "Opened with a demo login: a made-up account, over the data your app is running on.");
  await other.close();

  // A saved file has no sign-in to offer: under the line, what would show it
  assert.match(await view.locator("#view .frame .sketch-note .next").textContent(), /^Next: Sign in once with vibegarden signin admin/);
  // Beside its title and on its point: pending, and how it was seen, not "never opened"
  assert.equal(await view.locator("#replayPending").textContent(), "Pending, opened only with a demo login");
  assert.equal(await view.locator('.pt[aria-label^="Dashboard,"]').first().getAttribute("aria-label"), "Dashboard, /dashboard, Pending, opened only with a demo login");

  // Another of Admin's pages has no sketch: its note, as before
  await view.goto(`${pathToFileURL(file).href}#open=${encodeURIComponent("p:admin:/settings")}`);
  await view.locator("#view .noshot").waitFor();
  assert.equal(await view.locator("#view .frame.sketched").count(), 0);
  assert.equal(await view.locator("#replayPending").textContent(), "Pending, found in the code, never opened");

  // No leaves for a sketch: leaves are a page observed with a browser
  // picture (pictured, src/viewer/model.js), and a sketch is neither
  const page = await view.evaluate(() => { const n = window.vibegardenTest.model.byId.get("p:/dashboard"); return n && { status: n.status, browser: (n.evidence ?? []).some((e) => e.kind === "browser") }; });
  assert.deepEqual(page, { status: "source-only", browser: false });
  assert.deepEqual(errors, []);
});

test("where some pages need the app's own server, the bar offers a private copy for those, and says so while it runs", { timeout: 60000 }, async (t) => {
  const BASE = "http://garden.test", asked = [];
  const graph = sampleGraph({ roles: ["guest", "member", "admin"], needs: { admin: "none" } });
  const admin = graph.roles.find((r) => r.name === "admin");
  Object.assign(admin, { signin: "demo", demo: { state: "ready", opened: 4, of: 6, more: 2 } });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await context.route("**/*", async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/mend/demo") { asked.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); }
    return pathname === "/" ? route.fulfill({ contentType: "text/html", body: renderHtml(graph, { testHooks: true, live: { mend: { url: "/mend/", header: "x-mend", token: "m" } } }) }) : route.fulfill({ status: 404 });
  });
  const open = async () => {
    const page = await context.newPage();
    await page.goto(`${BASE}/`);
    await page.evaluate(() => vibegardenTest.setRole("admin"));
    await page.locator("#demoBar .demo-more").waitFor();
    return page;
  };
  let page = await open();
  assert.equal(await page.locator("#demoBar .demo-more p").textContent(), "2 pages need your app’s server. A private copy can try, and your own app stays as it is.");
  await page.getByRole("button", { name: "Open those pages too" }).click();
  await page.waitForFunction(() => !document.querySelector("#demoBar .demo-more button").disabled);
  assert.deepEqual(asked, [{ who: "admin", on: true, more: true }]);

  assert.match(await page.locator("#demoBar").textContent(), /a made-up account, with none of your data\./);

  // Lists the garden put sample rows in
  admin.demo.samples = true;
  page = await open();
  assert.match(await page.locator("#demoBar").textContent(), /a made-up account, with sample data and none of yours\./);

  Object.assign(admin.demo, { opening: true, appData: true });
  page = await open();
  assert.match(await page.locator("#demoBar").textContent(), /You’re seeing Admin’s pages with a demo login: a made-up account, over the data your app is running on\./);
  assert.equal(await page.locator("#demoBar .demo-more").textContent(), "A private copy of your app is running to open the rest. This can take a minute or two.");
  assert.equal(await page.getByRole("button", { name: "Stop using it" }).count(), 1);
});

// A demo login that opened only some of a journey's pages says how many,
// and the sign-in stays the thing to press: the journey isn't done
test("a demo login that opened 1 of 18 pages says so and keeps the ask to sign in; one that opened them all says nothing more", { timeout: 60000 }, async (t) => {
  const graph = sampleGraph({ roles: ["guest", "member", "admin"], needs: { admin: "none" } });
  const admin = graph.roles.find((r) => r.name === "admin");
  Object.assign(admin, { signin: "demo", demo: { state: "ready", opened: 1, of: 18 }, filling: { state: "done", done: 1, of: 18 } });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const asked = [];
  await context.route("**/*", async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname.startsWith("/mend/")) { asked.push([pathname, route.request().postDataJSON()]); return route.fulfill({ json: { ok: true } }); }
    return pathname === "/" ? route.fulfill({ contentType: "text/html", body: renderHtml(graph, { testHooks: true, live: { mend: { url: "/mend/", header: "x-mend", token: "m" } } }) }) : route.fulfill({ status: 404 });
  });
  const open = async () => {
    const page = await context.newPage();
    await page.goto("http://garden.test/");
    await page.evaluate(() => vibegardenTest.setRole("admin"));
    await page.locator("#demoBar .demo-do").waitFor();
    return page;
  };
  let page = await open();
  assert.deepEqual(await page.locator("#demoBar > p:not(.tape-say)").allTextContents(), ["You’re seeing Admin’s pages with a demo login: a made-up account, with none of your data.", "A demo login opened 1 of 18 pages."]);
  assert.deepEqual(await page.locator("#demoBar .demo-do button").evaluateAll((all) => all.map((b) => [b.textContent, b.classList.contains("primary")])), [["Sign in", true], ["Stop using it", false]]);
  assert.equal(await page.evaluate(() => vibegardenTest.taped("admin")), false, "its tree stays open on what the demo login opened");
  await page.getByRole("button", { name: "Sign in" }).click();
  for (let i = 0; i < 50 && !asked.length; i++) await page.waitForTimeout(20);
  assert.equal(asked[0]?.[0], "/mend/signin");
  assert.equal(asked[0]?.[1].who, "admin");
  await page.close();

  Object.assign(admin.demo, { opened: 1, of: 1 });
  page = await open();
  assert.deepEqual(await page.locator("#demoBar > p:not(.tape-say)").allTextContents(), ["You’re seeing Admin’s pages with a demo login: a made-up account, with none of your data."]);
  assert.deepEqual(await page.locator("#demoBar .demo-do button").evaluateAll((all) => all.map((b) => [b.textContent, b.classList.contains("primary")])), [["Sign in", false], ["Stop using it", false]]);
});
