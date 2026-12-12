// Pages pictured at desktop, tablet and phone sizes, end to end: the garden
// against a fixture app, the outcomes it records, and the viewer's sizes
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../src/browser.mjs";
import { createGarden } from "../src/garden.mjs";
import { renderHtml } from "../src/render.mjs";

// A bar that is green on wide screens and red under 600 px: a phone
// picture that was only a shrunk desktop one would still be green
// Home's menu, hidden on a phone, repeats its heading. Home links to one
// item, which gives the /items/:id page an address to picture
const NAV = '<a href="/">Home</a> <a href="/items/1">One</a> <a href="/items/2">Two</a> <a href="/narrow">Narrow</a> <a href="/shy">Shy</a>';
const page = (title, body = "", extra = "") => `<!doctype html><meta charset="utf-8"><title>${title}</title>
<style>body{margin:0;font:18px system-ui}.bar{height:60px;background:#0a0}.menu{display:none}
@media(max-width:600px){.bar{background:#d00}.links{display:none}.menu{display:block}}${extra}</style>
<div class="bar"></div><nav class="links">${title === "Home" ? NAV : '<a href="/">Home</a>'}</nav><span class="menu">Menu</span>
<h1>${title}</h1>${body}`;

const pngSize = (buf) => ({ width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) });

// Picks a page from the Sitemap, opening its drawer first over an open page
async function pickPage(page, label) {
  if (!(await page.locator("#pagesPanel.open").count())) await page.getByRole("button", { name: "Sitemap", exact: true }).click();
  await page.locator("#outline button", { hasText: label }).first().click();
}

test("pages are captured at three sizes, each slot says how it went, and the viewer switches between them", async (t) => {
  const temp = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-sizes-")));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const server = createServer((req, res) => {
    res.setHeader("content-type", "text/html; charset=utf-8");
    const path = new URL(req.url, "http://localhost").pathname;
    if (path === "/items/1" || path === "/items/2") res.end(page(`Item ${path.at(-1)}`));
    // Phones are sent home: a redirect, not a phone picture of Narrow
    else if (path === "/narrow") res.end(page("Narrow", "<script>if (innerWidth < 600) location.replace('/')</script>"));
    // Its heading never shows on a phone
    else if (path === "/shy") res.end(page("Shy", "", "@media(max-width:600px){h1{display:none}}"));
    else res.end(page("Home"));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  const repo = join(temp, "app"), out = join(temp, "out");
  await mkdir(join(repo, "src"), { recursive: true });
  await writeFile(join(repo, "src", "routes.ts"), 'export const paths = { home: "/", item: "/items/:id", narrow: "/narrow", shy: "/shy" };\n');
  const garden = createGarden({ repo, out, appUrl: `http://127.0.0.1:${server.address().port}`, pictures: true, throttleMs: 0 });
  t.after(() => garden.close());
  const stages = [];
  garden.subscribe((snapshot) => stages.push(snapshot.stage));
  await garden.start();
  for (let i = 0; i < 200 && !garden.picturing; i++) await new Promise((r) => setTimeout(r, 5));
  await garden.picturing;
  assert.ok(stages.some((stage) => /^Taking pictures at tablet and phone sizes… \d of 4$/.test(stage ?? "")), "one entry per route: /items/:id once");

  const graph = garden.graph;
  const pageAt = (path) => graph.nodes.find((n) => n.type === "page" && n.role === "guest" && n.path === path);
  const sized = (path) => pageAt(path).evidence.find((e) => e.profiles);

  const home = sized("/");
  assert.deepEqual(Object.keys(home.profiles), ["desktop", "tablet", "phone"]);
  assert.deepEqual(Object.values(home.outcomes).map((o) => o.status), ["captured", "captured", "captured"]);
  assert.equal(home.profiles.desktop, home.screenshot, "desktop is the page's own picture");
  // Each picture carries its parts, measured at its own size: the phone's
  // menu shows there and its links don't
  assert.deepEqual(Object.keys(home.elements), ["desktop", "tablet", "phone"]);
  assert.deepEqual(Object.values(home.elements).map((m) => m.viewport), [[1280, 800], [768, 1024], [390, 844]]);
  assert.ok(home.elements.desktop.items.some((p) => p.tag === "h1" && p.name === "Home"));
  assert.ok(home.elements.desktop.items.some((p) => p.tag === "a" && p.name === "Narrow"));
  assert.ok(home.elements.phone.items.some((p) => p.name === "Menu"));
  assert.ok(!home.elements.phone.items.some((p) => p.tag === "a"));
  assert.equal(sized("/shy").elements.phone, undefined, "no parts without a picture");
  for (const [name, width, height] of [["desktop", 1280, 800], ["tablet", 768, 1024], ["phone", 390, 844]]) {
    assert.deepEqual(pngSize(await readFile(join(out, home.profiles[name]))), { width, height }, name);
  }
  // One concrete item for the pattern, recorded with its address
  const items = pageAt("/items/:id").evidence.filter((e) => e.profiles);
  assert.equal(items.length, 1);
  assert.match(items[0].url, /\/items\/1$/);
  assert.deepEqual(sized("/narrow").outcomes.phone, { status: "redirected", reason: "Went to / instead" });
  assert.equal(sized("/narrow").outcomes.tablet.status, "captured");
  assert.deepEqual(sized("/shy").outcomes.phone, { status: "timeout", reason: "“Shy” didn't show within 5 s" });
  assert.equal(sized("/shy").profiles.phone, undefined, "no picture is named without a file");

  const browser = await launchBrowser();
  t.after(() => browser.close());
  const view = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const errors = [];
  view.on("pageerror", (e) => errors.push(e.message));
  // The phone picture is a phone layout: its bar is red, the desktop's green
  await writeFile(join(out, "index.html"), renderHtml(graph));
  await view.goto(pathToFileURL(join(out, "index.html")).href);
  const colour = async (file) => view.evaluate(async (src) => {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d"); g.drawImage(img, 0, 0);
    return [...g.getImageData(5, 5, 1, 1).data.slice(0, 3)];
  }, `data:image/png;base64,${(await readFile(join(out, file))).toString("base64")}`);
  assert.deepEqual(await colour(home.profiles.desktop), [0, 170, 0]);
  assert.deepEqual(await colour(home.profiles.phone), [221, 0, 0]);

  // The viewer: Desktop, Tablet and Phone over an open page
  const hooks = join(out, "hooks.html");
  await writeFile(hooks, renderHtml(graph, { testHooks: true }));
  await view.goto(pathToFileURL(hooks).href);
  await view.waitForFunction(() => window.vibegardenTest?.model);
  await pickPage(view, "Shy");
  await view.locator("#sizes").waitFor({ state: "visible" });
  assert.deepEqual(await view.locator("#sizes button").evaluateAll((bs) => bs.map((b) => b.getAttribute("aria-label"))), ["Desktop", "Tablet", "Phone"]);
  assert.equal(await view.locator("#sizes button[aria-pressed=true]").getAttribute("aria-label"), "Desktop");
  await view.locator('#sizes button[data-size="tablet"]').click();
  assert.equal(await view.locator("#view .frame img").getAttribute("src"), sized("/shy").profiles.tablet);
  assert.equal(await view.locator("#view .frame.size-tablet").count(), 1);
  await view.locator('#sizes button[data-size="phone"]').click();
  assert.equal(await view.locator("#view .noshot p").textContent(), "No phone picture: “Shy” didn't show within 5 s.");
  // A picture that has gone missing says so (in a fresh page: this one
  // keeps the picture it already showed)
  await rm(join(out, sized("/shy").profiles.tablet));
  const fresh = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await fresh.goto(pathToFileURL(hooks).href);
  await fresh.waitForFunction(() => window.vibegardenTest?.model);
  await pickPage(fresh, "Shy");
  await fresh.locator('#sizes button[data-size="tablet"]').click();
  await fresh.locator("#view .noshot").waitFor();
  assert.equal(await fresh.locator("#view .noshot p").textContent(), "The tablet picture is missing.");
  await fresh.close();

  // A page pictured at one size only has no sizes to pick
  const legacy = structuredClone(graph);
  for (const n of legacy.nodes) for (const e of n.evidence ?? []) { delete e.profiles; delete e.outcomes; }
  await writeFile(join(out, "legacy.html"), renderHtml(legacy));
  await view.goto(pathToFileURL(join(out, "legacy.html")).href);
  await pickPage(view, "Home");
  await view.locator("#view .frame img").waitFor();
  assert.equal(await view.locator("#sizes").isHidden(), true);
  assert.equal(await view.locator("#view .frame img").getAttribute("src"), home.screenshot);

  assert.deepEqual(errors, []);
});
