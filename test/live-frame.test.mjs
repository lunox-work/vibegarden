// The live frame in a real browser: an open page shows the running app as
// the open journey, at the picked screen size, follows the frame's address,
// keeps a refreshed sign-in, takes notes on the app held still under Edit
// page, and keeps to the picture when the app is gone
process.env.VIBEGARDEN_PICTURES ??= "0";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchBrowser } from "../src/browser.mjs";
import { startProxy } from "../src/host/proxy.mjs";
import { removeFolder } from "./fixtures/folder.mjs";
import { oldShape } from "./fixtures/old-shape.mjs";

// Past a phone one button stands for the three sizes: a click on the size
// shown moves to the next (src/viewer/page.js), so a size is reached by
// clicking until it is the one shown
async function chooseSize(page, size) {
  for (let i = 0; i < 3; i++) {
    if (await page.locator(`#sizes [data-size="${size}"]`).getAttribute("aria-pressed") === "true") return;
    await page.locator('#sizes button[aria-pressed="true"]').click();
  }
  throw new Error(`no ${size} size to choose`);
}
const routes = (...paths) => `import { Routes, Route } from "react-router-dom";\n${paths.map((_, i) => `import P${i} from "./pages/P${i}";`).join("\n")}\nexport const App = () => (<Routes>\n${paths.map((p, i) => `  <Route path="${p}" element={<P${i} />} />`).join("\n")}\n</Routes>);\n`;
const page = "export default function P() { return <main><h1>Page</h1></main>; }\n";
const APP = {
  ".git/HEAD": "ref: refs/heads/main\n",
  "package.json": JSON.stringify({ name: "frame-app", private: true, type: "module", dependencies: { "react-router-dom": "6" }, devDependencies: { vite: "6" } }),
  "src/App.tsx": routes("/", "/pricing", "/projects/:id"),
  "src/pages/P0.tsx": page, "src/pages/P1.tsx": page, "src/pages/P2.tsx": page,
  // Sign-in code, so the garden draws Member too
  "src/auth.ts": "export { useSession } from \"./session\";\n",
};
const TOKEN = "sb-app-auth-token";
// The app: says whether it is signed in from its localStorage, refreshes its
// session the way Supabase does, and moves to /pricing without a reload
const APP_PAGE = `<!doctype html><html><head><title>App</title></head><body><h1 id="who"></h1><a id="go" href="/pricing">Pricing</a><script>
  const token = localStorage.getItem(${JSON.stringify(TOKEN)});
  document.getElementById("who").textContent = token ? "Signed in" : "Signed out";
  if (token === "t1") setTimeout(() => localStorage.setItem(${JSON.stringify(TOKEN)}, "t2"), 50);
  document.getElementById("go").onclick = (e) => { e.preventDefault(); history.pushState({}, "", "/pricing"); };
</script></body></html>`;

test("an open page shows the live app as its journey, at its size, and falls back to its picture", async (t) => {
  const base = await mkdtemp(join(tmpdir(), "vibegarden-live-frame-"));
  const root = join(base, "frame-app");
  for (const [file, text] of Object.entries(APP)) { await mkdir(join(root, file, ".."), { recursive: true }); await writeFile(join(root, file), text); }

  const app = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(APP_PAGE); });
  await new Promise((done) => app.listen(0, "127.0.0.1", done));
  const appPort = app.address().port;
  t.after(() => new Promise((done) => { app.closeAllConnections(); app.close(() => done()); }));

  // Member's saved sign-in, kept where vibegarden signin keeps it
  const was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = join(base, "sessions");
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  const session = join(base, "sessions", "frame-app", "member.json");
  await mkdir(join(session, ".."), { recursive: true });
  await writeFile(session, JSON.stringify({ cookies: [], origins: [{ origin: `http://localhost:${appPort}`, localStorage: [{ name: TOKEN, value: "t1" }] }] }));

  const proxy = await startProxy({ dir: root, url: `http://localhost:${appPort}`, port: 0, out: join(base, "out") });
  t.after(() => proxy.close());
  const deadline = Date.now() + 10000;
  while (!proxy.host.garden.graph && Date.now() < deadline) await new Promise((done) => setTimeout(done, 50));
  const idOf = (role, path) => oldShape(proxy.host.garden.graph).nodes.find((n) => n.type === "page" && n.role === role && n.path === path)?.id;
  assert.ok(idOf("guest", "/") && idOf("member", "/"), "both journeys have the home page");

  const browser = await launchBrowser({ installs: false });
  t.after(() => browser.close());
  t.after(() => removeFolder(base));
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const tab = await context.newPage();
  const frameText = async (journey) => {
    const frame = tab.frames().find((f) => f.url().startsWith(`http://${journey}.localhost:`));
    return frame?.textContent("#who");
  };

  // Visitor: signed out, whatever the browser's own storage holds
  await tab.goto(`${proxy.address}/vibegarden/#open=${encodeURIComponent(idOf("guest", "/"))}`);
  await tab.waitForSelector(".frame.live-on iframe", { timeout: 10000 });
  assert.equal(await frameText("guest"), "Signed out");
  assert.equal(await tab.isVisible("#liveMark"), true);

  // A page comes in once on a refresh, never shown, gone and shown again
  await tab.addInitScript(() => {
    if (top !== self) return;
    const seen = (window.__seen = []);
    requestAnimationFrame(function look() {
      const page = document.getElementById("replay"), frame = page?.querySelector(".frame"), app = frame?.querySelector(".live iframe"), under = frame?.querySelector(":scope > :not(.live)");
      if (frame) seen.push({ page: +getComputedStyle(page).opacity, live: frame.classList.contains("live-on"), app: app ? +getComputedStyle(app).opacity : 0, under: under ? getComputedStyle(under).visibility === "visible" : null });
      requestAnimationFrame(look);
    });
  });
  const whole = () => tab.waitForFunction(() => window.__seen?.at(-1)?.live && window.__seen.at(-1).page === 1 && window.__seen.at(-1).app === 1 && window.__seen.at(-1).under === false, null, { timeout: 10000 });
  await tab.reload();
  await whole();
  const shown = (await tab.evaluate(() => window.__seen)).map((f) => f.page);
  assert.ok(shown.every((o, i) => !i || o >= shown[i - 1] - 0.01), `the page never goes once it shows: ${shown.map((o) => o.toFixed(1)).join(" ")}`);
  // Opened from the tree, an app that comes quickly is all there is to see: its
  // picture, at another scale, would only flash before it
  await tab.keyboard.press("Escape");
  await tab.waitForSelector(".app[data-mode=tree]");
  await tab.evaluate((hash) => { window.__seen.length = 0; location.hash = hash; }, `open=${encodeURIComponent(idOf("guest", "/"))}`);
  await whole();
  const opening = await tab.evaluate(() => window.__seen);
  assert.ok(opening.some((f) => !f.live), "watched from before the app was in");
  assert.ok(!opening.some((f) => f.under), "its picture is never shown on the way");
  // From page to page, the first stays until the next has something to show
  const next = idOf("guest", "/pricing");
  await tab.evaluate((hash) => {
    window.__pane = [];
    requestAnimationFrame(function look() {
      const seen = [...document.querySelectorAll("#view > .frame")].some((f) => !f.matches(".under:not(.live-on)") && +getComputedStyle(f).opacity > 0.4 && f.matches(".live-on"));
      window.__pane.push(seen);
      requestAnimationFrame(look);
    });
    location.hash = hash;
  }, `open=${encodeURIComponent(next)}`);
  await tab.waitForFunction(() => { const all = document.querySelectorAll("#view > .frame"); return all.length === 1 && all[0].matches(".live-on:not(.under)") && document.getElementById("url").textContent.includes("/pricing"); }, null, { timeout: 10000 });
  const pane = await tab.evaluate(() => window.__pane);
  assert.ok(pane.length > 2 && pane.every(Boolean), `a live page in every frame: ${pane.map(Number).join("")}`);
  await tab.evaluate((hash) => { location.hash = hash; }, `open=${encodeURIComponent(idOf("guest", "/"))}`);
  await tab.waitForFunction(() => { const all = document.querySelectorAll("#view > .frame"); return all.length === 1 && all[0].matches(".live-on:not(.under)") && !document.getElementById("url").textContent.includes("/pricing"); }, null, { timeout: 10000 });

  // The sizes lay the frame out at their width
  await chooseSize(tab, "tablet");
  assert.equal(await tab.$eval(".frame iframe", (f) => f.style.width), "768px");
  assert.equal(await tab.locator(".frame iframe").count(), 1, "the same frame, not a new one");

  // A narrow window lays the app out at the room there is, unshrunk, so its own breakpoints apply
  await chooseSize(tab, "desktop");
  await tab.setViewportSize({ width: 390, height: 780 });
  await tab.waitForFunction(() => {
    const f = document.querySelector(".frame iframe");
    return f && parseFloat(f.style.width) === f.parentElement.clientWidth && f.parentElement.clientWidth < 390;
  });
  assert.equal(await tab.$eval(".frame iframe", (f) => f.style.transform), "translateX(-50%)", "not shrunk");
  await tab.setViewportSize({ width: 1280, height: 860 });

  // Edit page holds the app still and reads its parts: the pointer names
  // the link, a click pins a note on it instead of following it
  const guestFrame = () => tab.frames().find((f) => f.url().includes("guest.localhost"));
  await tab.click("#pointAsk");
  await tab.waitForSelector(".live .parts.pointing .part-hit", { timeout: 5000 });
  // The column beside the page may still be settling, and the frame's parts
  // are read again at each new width: point again until the last read is in
  let at = null;
  for (let tries = 0; tries < 20; tries++) {
    const link = await guestFrame().locator("#go").boundingBox();
    at = { x: link.x + link.width / 2, y: link.y + link.height / 2 };
    await tab.mouse.move(at.x - 1, at.y);
    await tab.mouse.move(at.x, at.y);
    if (await tab.locator(".live .part-tag").textContent() === "Link “Pricing”") break;
    await tab.waitForTimeout(250);
  }
  assert.equal(await tab.locator(".live .part-tag").textContent(), "Link “Pricing”");
  await tab.mouse.click(at.x, at.y);
  await tab.locator(".note-card textarea").fill("Call it Plans");
  await tab.locator(".note-card").getByRole("button", { name: "Done" }).click();
  assert.deepEqual(await tab.locator(".live .note-pin").allTextContents(), ["1"]);
  assert.equal(await guestFrame().evaluate(() => location.pathname), "/", "the app didn't follow the click");
  await tab.locator("#composeTo").selectOption("copy");
  await tab.locator("#notesStrip").getByRole("button", { name: "Copy prompt" }).click();
  await tab.waitForFunction(() => /^Copied/.test(document.querySelector("#composeSay").textContent));
  const request = await tab.evaluate(() => navigator.clipboard.readText());
  assert.match(request, /picked on the live page on \d+ \w+\./);
  assert.match(request, /1\. Home \(\/\)(?: · Visitor)?, desktop\n   The part: Link “Pricing”\n   Not tied to a line of code\n   Change: Call it Plans/);
  assert.doesNotMatch(request, /Picture:/);
  // Off again: the layer goes, and the app answers the pointer
  await tab.click("#pointAsk");
  assert.equal(await tab.locator(".live .parts").count(), 0);
  assert.equal(await tab.locator(".frame iframe").count(), 1, "the same frame, not a new one");

  // The address bar follows the frame
  await guestFrame().click("#go");
  await tab.waitForFunction(() => document.getElementById("url").textContent.endsWith("/pricing"));

  // A page with a parameter that was never opened has no address to show
  // live: no frame, and nothing to point at or size
  await tab.goto(`${proxy.address}/vibegarden/#open=${encodeURIComponent(idOf("guest", "/projects/:id"))}`);
  await tab.reload();
  await tab.waitForFunction(() => document.getElementById("replayTitle").textContent.length > 0);
  await tab.waitForTimeout(600);
  assert.equal(await tab.locator(".frame iframe").count(), 0);
  assert.equal(await tab.isVisible("#pointAsk"), false);
  assert.equal(await tab.isVisible("#sizes"), false);

  // Member: its saved sign-in, and the refreshed one written back
  await tab.goto(`${proxy.address}/vibegarden/#open=${encodeURIComponent(idOf("member", "/"))}`);
  await tab.reload();
  await tab.waitForSelector(".frame.live-on iframe", { timeout: 10000 });
  assert.equal(await frameText("member"), "Signed in");
  const until = Date.now() + 5000;
  let saved;
  while (Date.now() < until) {
    saved = JSON.parse(await readFile(session, "utf8")).origins[0].localStorage.find((e) => e.name === TOKEN)?.value;
    if (saved === "t2") break;
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.equal(saved, "t2", "the frame's refreshed session is the saved one");

  // The app gone: the page keeps to its picture. Until the host has missed
  // the app three times a frame is tried and never starts (live-gone); once
  // it says the app isn't running none is made, and the page says so
  await new Promise((done) => { app.closeAllConnections(); app.close(() => done()); });
  await tab.goto(`${proxy.address}/vibegarden/#open=${encodeURIComponent(idOf("guest", "/"))}`);
  await tab.reload();
  await tab.waitForSelector(".frame.live-gone, .frame.app-down", { timeout: 10000 });
  await tab.waitForSelector(".frame.app-down .app-down-note", { timeout: 15000 });
  assert.match(await tab.locator(".frame.app-down .app-down-note").innerText(), /^Your app isn't running\./);
  assert.equal(await tab.locator(".frame iframe").count(), 0);
  assert.equal(await tab.isVisible("#liveMark"), false);
});

test("a page slow to answer, as on a first compile, keeps to its picture after 5 s and comes on live when it starts", { timeout: 60000 }, async (t) => {
  const base = await mkdtemp(join(tmpdir(), "vibegarden-live-frame-slow-"));
  const root = join(base, "frame-app");
  for (const [file, text] of Object.entries(APP)) { await mkdir(join(root, file, ".."), { recursive: true }); await writeFile(join(root, file), text); }
  // Its page answers after 7 s; the rest at once
  const app = createServer((req, res) => {
    const answer = () => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(APP_PAGE); };
    if (req.url === "/pricing") setTimeout(answer, 7000); else answer();
  });
  await new Promise((done) => app.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => { app.closeAllConnections(); app.close(() => done()); }));
  const proxy = await startProxy({ dir: root, url: `http://localhost:${app.address().port}`, port: 0, out: join(base, "out") });
  t.after(() => proxy.close());
  const deadline = Date.now() + 10000;
  while (!proxy.host.garden.graph && Date.now() < deadline) await new Promise((done) => setTimeout(done, 50));
  const id = oldShape(proxy.host.garden.graph).nodes.find((n) => n.type === "page" && n.role === "guest" && n.path === "/pricing").id;

  const browser = await launchBrowser({ installs: false });
  t.after(() => browser.close());
  t.after(() => removeFolder(base));
  const tab = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  await tab.goto(`${proxy.address}/vibegarden/#open=${encodeURIComponent(id)}`);
  await tab.waitForSelector(".frame .live iframe");
  await tab.waitForTimeout(5600);
  // Past 5 s: the picture's note, free to use, with the frame still loading out of sight
  assert.equal(await tab.locator(".frame iframe").count(), 1, "the frame keeps loading");
  assert.equal(await tab.isVisible(".frame .live iframe"), false);
  assert.equal(await tab.isVisible(".frame .noshot"), true);
  assert.equal(await tab.$eval(".frame .live", (l) => getComputedStyle(l).pointerEvents), "none");
  assert.equal(await tab.isVisible("#liveMark"), false);
  // Its page answers at 7 s and says it started: the app comes on
  await tab.waitForSelector(".frame.live-on iframe", { timeout: 10000 });
  assert.equal(await tab.isVisible("#liveMark"), true);
});
