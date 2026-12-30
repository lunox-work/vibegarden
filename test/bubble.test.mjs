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

test("the bubble hands this browser's sign-in to the garden while one is wanted: on load, on a sign-in or a renewal in this tab, for another user that holds a copy; never driven, framed, or for a change that isn't a sign-in", async (t) => {
  const { createServer } = await import("node:http");
  const { readFile } = await import("node:fs/promises");
  const script = await readFile(new URL("../src/viewer/bubble.js", import.meta.url), "utf8");
  let wanted = true;
  const took = [];
  const server = createServer(async (req, res) => {
    const send = (type, body) => { res.writeHead(200, { "content-type": type, "cache-control": "no-store" }); res.end(body); };
    if (req.url === "/vibegarden/bubble.js") return send("text/javascript", script);
    if (req.url === "/vibegarden/status.json") return send("application/json", JSON.stringify({ pages: 3, ...(wanted ? { signin: "member", take: { url: "/vibegarden/signin/", header: "x-vibegarden-take", token: "tok", also: ["admin"] } } : {}) }));
    if (req.url === "/vibegarden/signin/take" && req.method === "POST") {
      let text = "";
      for await (const chunk of req) text += chunk;
      took.push({ token: req.headers["x-vibegarden-take"], cookie: req.headers.cookie ?? "", ...JSON.parse(text) });
      return send("application/json", JSON.stringify({ ok: true, took: false }));
    }
    if (req.url === "/framed") return send("text/html", '<!doctype html><body><iframe src="/"></iframe></body>');
    send("text/html", '<!doctype html><body><p>the app</p><script src="/vibegarden/bubble.js" defer></script></body>');
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const base = `http://localhost:${server.address().port}`;
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const settle = () => new Promise((r) => setTimeout(r, 2600));

  // Driven by automation: nothing handed over
  const driven = await browser.newPage();
  await driven.goto(base + "/");
  await settle();
  assert.equal(took.length, 0, "never in a driven browser");
  await driven.close();

  const context = await browser.newContext();
  await context.addInitScript(() => {
    localStorage.setItem("vibegarden:bubble", "show");
    if (!localStorage.getItem("sb-app-auth-token")) localStorage.setItem("sb-app-auth-token", "{\"access_token\":\"a\"}");
  });
  await context.addCookies([{ name: "session", value: "abc", url: base, httpOnly: true }]);
  // Hidden in this tab still hands it over
  await context.addInitScript(() => sessionStorage.setItem("vibegarden:bubble", "hidden"));
  const page = await context.newPage();
  await page.goto(base + "/");
  await until(() => took.length >= 2);
  assert.equal(await page.locator("vibegarden-bubble").count(), 0, "the bubble itself stays hidden");
  assert.deepEqual(took.map((x) => x.who ?? null), [null, "admin"], "the first signed-in user, then another holding a copy");
  assert.equal(took[0].token, "tok");
  assert.match(took[0].cookie, /session=abc/, "the app's cookies come with it, HttpOnly too");
  assert.equal(took[0].storage["sb-app-auth-token"], "{\"access_token\":\"a\"}");
  assert.ok(!Object.keys(took[0].storage).some((k) => k.startsWith("vibegarden")), "never the garden's own keys");

  // A change that isn't a sign-in: nothing; a sign-in in this very tab: handed over
  took.length = 0;
  await page.evaluate(() => localStorage.setItem("theme", "dark"));
  await settle();
  assert.equal(took.length, 0, "the app's theme is not a sign-in");
  await page.evaluate(() => localStorage.setItem("sb-app-auth-token", "{\"access_token\":\"b\"}"));
  await until(() => took.length >= 2, 20000);
  assert.equal(took[0].storage["sb-app-auth-token"], "{\"access_token\":\"b\"}");
  // A cookie the app renewed (its server, Supabase's SSR client): the same
  // name with a new value is a new sign-in, handed over. Until the second of
  // the two has it: one still on its way would be taken for the frame's, below
  await page.evaluate(() => { document.cookie = "sb-app-auth-token=base64-one; path=/"; });
  await until(() => took.some((x) => x.who === "admin" && /sb-app-auth-token=base64-one/.test(x.cookie)), 20000);
  took.length = 0;
  await page.evaluate(() => { document.cookie = "sb-app-auth-token=base64-two; path=/"; });
  await until(() => took.some((x) => x.who === "admin" && /sb-app-auth-token=base64-two/.test(x.cookie)), 20000);

  // In a frame: the top window's to hand over, not the frame's
  took.length = 0;
  await page.close();
  const framed = await context.newPage();
  await framed.goto(base + "/framed");
  await settle();
  assert.equal(took.length, 0, "never from a frame");
  await framed.close();

  // Nothing wanted: asked, and nothing handed over
  wanted = false;
  const quiet = await context.newPage();
  await quiet.goto(base + "/");
  await settle();
  assert.equal(took.length, 0);
});

test("the bubble tells the garden which page the person opened, by its path alone; never driven, framed, or where status.json gives nowhere to tell it", async (t) => {
  const { createServer } = await import("node:http");
  const { readFile } = await import("node:fs/promises");
  const script = await readFile(new URL("../src/viewer/bubble.js", import.meta.url), "utf8");
  let told = [], where = true;
  const server = createServer(async (req, res) => {
    const send = (type, body) => { res.writeHead(200, { "content-type": type, "cache-control": "no-store" }); res.end(body); };
    if (req.url === "/vibegarden/bubble.js") return send("text/javascript", script);
    if (req.url === "/vibegarden/status.json") return send("application/json", JSON.stringify({ pages: 3, ...(where ? { seen: { url: "/vibegarden/seen", header: "x-vibegarden-seen", token: "tok" } } : {}) }));
    if (req.url === "/vibegarden/seen" && req.method === "POST") {
      let text = "";
      for await (const chunk of req) text += chunk;
      told.push({ token: req.headers["x-vibegarden-seen"], ...JSON.parse(text) });
      return send("application/json", JSON.stringify({ ok: true, kept: false }));
    }
    if (req.url === "/framed") return send("text/html", '<!doctype html><body><iframe src="/events/9"></iframe></body>');
    send("text/html", '<!doctype html><body><p>the app</p><script src="/vibegarden/bubble.js" defer></script></body>');
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const base = `http://localhost:${server.address().port}`;
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const settle = () => new Promise((r) => setTimeout(r, 2600));

  const driven = await browser.newPage();
  await driven.goto(base + "/events/1");
  await settle();
  assert.deepEqual(told, [], "never in a driven browser");
  await driven.close();

  const context = await browser.newContext();
  await context.addInitScript(() => localStorage.setItem("vibegarden:bubble", "show"));
  const page = await context.newPage();
  await page.goto(base + "/events/42?invite=secret#top");
  await until(() => told.length >= 1);
  assert.deepEqual(told, [{ token: "tok", path: "/events/42" }], "the path alone, never the query or the hash");
  // The app moves to another page by itself, then Back
  await page.evaluate(() => history.pushState(null, "", "/events/43"));
  await until(() => told.length >= 2);
  await page.goBack();
  await until(() => told.length >= 3);
  assert.deepEqual(told.map((x) => x.path), ["/events/42", "/events/43", "/events/42"]);

  // In a frame: not told (only the top page, /framed, which is no app page here)
  told = [];
  await page.goto(base + "/framed");
  await settle();
  assert.deepEqual(told, []);

  // A builder's preview: status.json gives nowhere to tell it
  where = false;
  const other = await context.newPage();
  await other.goto(base + "/events/77");
  await settle();
  assert.deepEqual(told, []);
});

test("the app's own router on the garden's address loads the page whole, once, so the dev server answers with the garden", async (t) => {
  const root = await folder(t, APP);
  const out = await folder(t, {});
  const server = await createVite({ root, configFile: false, logLevel: "silent", plugins: [vibegarden({ out, preview: true })], server: { port: 0, host: "127.0.0.1", strictPort: false } });
  await server.listen();
  t.after(() => server.close());
  const base = `http://localhost:${server.httpServer.address().port}`;
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(base + "/");
  await page.waitForFunction(() => document.getElementById("root").textContent === "the app");
  // As a builder's page picker moves the app: its history, no load
  await page.evaluate(() => history.pushState({}, "", "/vibegarden"));
  await page.waitForFunction(() => document.title.includes("Vibegarden"), null, { timeout: 5000 });
  assert.equal(new URL(page.url()).pathname, "/vibegarden");
});

test("a TanStack app whose HTML a builder's own server writes gets the bubble from its root route, once, and its router's move to the garden's address opens the garden", async (t) => {
  // As Lovable's oj serves one: no line in the HTML and no client of Vite's,
  // but the plugin's transform run on the app's modules
  const { createServer } = await import("node:http");
  const { readFile } = await import("node:fs/promises");
  const script = await readFile(new URL("../src/viewer/bubble.js", import.meta.url), "utf8");
  const route = (options) => vibegarden(options).transform.handler('const createRootRoute = (o) => o;\nexport const Route = createRootRoute({});\ndocument.getElementById("root").textContent = "the app";\n', "/app/src/routes/__root.tsx");
  const made = route({ preview: true }).code;
  const server = createServer((req, res) => {
    const send = (type, body) => { res.writeHead(200, { "content-type": type, "cache-control": "no-store" }); res.end(body); };
    if (req.url === "/vibegarden/bubble.js") return send("text/javascript", script);
    if (req.url === "/vibegarden/status.json") return send("application/json", JSON.stringify({ pages: 3 }));
    if (req.url === "/root.js") return send("text/javascript", made);
    if (req.url.startsWith("/vibegarden")) return send("text/html", "<!doctype html><title>app · Vibegarden</title>");
    send("text/html", '<!doctype html><body><div id="root"></div><script type="module" src="/root.js"></script><script type="module" src="/root.js?again"></script></body>');
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const base = `http://localhost:${server.address().port}`;
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem("vibegarden:bubble", "show"));
  await page.goto(base + "/");
  await page.locator("vibegarden-bubble .b").waitFor({ timeout: 5000 });
  assert.equal(await page.locator('script[src$="/vibegarden/bubble.js"]').count(), 1);
  await page.evaluate(() => history.pushState({}, "", "/vibegarden"));
  await page.waitForFunction(() => document.title.includes("Vibegarden"), null, { timeout: 5000 });
  assert.deepEqual(errors, []);

  assert.equal(route({ preview: true, bubble: false }), null, "bubble: false leaves the route alone");
});
