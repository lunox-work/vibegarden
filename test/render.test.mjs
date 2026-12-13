// The viewer in a real browser: the sitemap drawn as a tree, a page opened
// on its picture, Details, the journeys, search, night mode, a live garden
// growing, and when each page's code last changed. (The viewer's tests of
// leaves, the replay player, the end-on view and the tube map are set aside
// in stash/test/render.test.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import zlib from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser as launch } from "../src/browser.mjs";
import { renderHtml } from "../src/render.mjs";
import { sampleGraph, withBackendChanges } from "./fixtures/sample-graph.mjs";

// ---------- Helpers -----------------------------------------------------------------------------
const pagesOf = (graph, role) => graph.nodes.filter((n) => n.type === "page" && (!role || n.role === role));
const pageCount = (graph) => new Set(pagesOf(graph).map((n) => n.path)).size;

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

// Details starts closed over an open page; its button opens it, and it
// stays open from one page to the next
async function showDetails(page) {
  if (await page.locator("#detailPanel").evaluate((p) => p.classList.contains("open"))) return;
  await page.locator("#detailsToggle").click();
  await page.waitForFunction(() => document.getElementById("detailPanel").classList.contains("open"), null, { timeout: 3000 });
}
const modeIs = (page, m) => page.waitForFunction((m) => document.querySelector(".app").dataset.mode === m, m, { timeout: 3000 });
// A page on the tree: one press opens it, and Details beside it
async function openPage(page, label) {
  await page.locator(`.pt[aria-label^="${label},"]`).dispatchEvent("click");
  await heading(page, label);
  await modeIs(page, "replay");
  await showDetails(page);
}
// A page picked in the Sitemap by its exact name, whether its drawer is open or not
const pick = (page, label) => page.locator(`#outline button:has(span:text-is("${label}"))`).dispatchEvent("click");
// The middle of a page's own wood, in page coordinates
const woodOf = (page, label) => page.evaluate((label) => {
  const n = vibegardenTest.model.branches.find((b) => b.page.label === label), s = n.segment, t = 0.6, u = 1 - t;
  const x = u ** 3 * s.from.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t ** 3 * s.to.x, y = u ** 3 * s.from.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t ** 3 * s.to.y;
  const p = vibegardenTest.toScreen(x, y), r = document.getElementById("stage").getBoundingClientRect();
  return { x: p.x + r.left, y: p.y + r.top, id: n.page.id, shot: n.page.evidence.find((e) => e.screenshot)?.screenshot ?? null };
}, label);

// ---------- The page ----------------------------------------------------------------------------
test("rendered page inlines its viewer and escapes the data", () => {
  const graph = sampleGraph();
  graph.nodes[0].label = "</script><script>alert(1)</script>";
  const html = renderHtml(graph);
  assert.match(html, /Sitemap of the app, drawn as a tree/);
  assert.equal((html.match(/<\/script>/g) || []).length, 3, "only the theme, data and viewer tags close");
  assert.ok(!html.includes("<script>alert(1)"));
  assert.equal((html.match(/@font-face\{font-family:"Overpass";[^}]*src:url\(data:font\/woff2;base64,/g) || []).length, 2, "Overpass, upright and italic, inlined");
  assert.doesNotMatch(html, /Georgia/, "one typeface");
});

// The viewer is joined from parts, and another session may be editing them:
// the joined script, test hooks or not, must still parse
test("the joined viewer script parses", () => {
  for (const testHooks of [false, true]) {
    const script = renderHtml(sampleGraph(), { testHooks }).match(/<script>((?:(?!<script>)[\s\S])*)<\/script>\s*<\/body>/)[1];
    assert.doesNotThrow(() => new Function(script), `the viewer script parses${testHooks ? " with test hooks" : ""}`);
  }
});
test("the tree draws; a page opens from the Sitemap, the tree and search; journeys switch", async (t) => {
  const graph = sampleGraph();
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  // Every page of the opening journey is a point on the tree and a row in the Sitemap
  const member = pagesOf(graph, "member");
  assert.equal(await page.locator(".pt").count(), member.length);
  assert.equal(await page.locator("#outline button").count(), member.length);
  assert.equal(await page.locator("#headLine").textContent(), `${pageCount(graph)} pages`);
  assert.equal(await page.locator("#detail .empty").textContent(), "Pick a page to open it.");
  assert.equal(await page.locator("#pagesPanel .sitemap-eyebrow").textContent(), "Sitemap");
  // A page the browser opened is named by its label and address; a pending one says why
  assert.equal(await page.locator('.pt[aria-label^="Pricing,"]').getAttribute("aria-label"), "Pricing, /pricing");
  assert.equal(await page.locator('.pt[aria-label^="Enterprise,"]').getAttribute("aria-label"), "Enterprise, /pricing/enterprise, Pending, found in the code, never opened");
  assert.equal(await page.locator('.pt[aria-label^="Billing,"]').getAttribute("aria-label"), "Billing, /dashboard/billing, Pending, couldn’t get in");

  // From the Sitemap: the page opens over the tree, named in the title bar, with its address
  await pick(page, "Pricing");
  await modeIs(page, "replay");
  assert.equal(await page.locator("#replayTitle").textContent(), "Pricing");
  assert.equal(await page.locator("#url").textContent(), "localhost:5175/pricing");
  assert.equal(await page.locator('#outline [aria-current="page"]').textContent(), "Pricing");
  assert.equal(await page.locator("#stage").evaluate((s) => s.inert), true, "the tree is out of reach under an open page");
  // Details waits behind its button, then stays as last chosen
  assert.equal(await page.locator("#detailsToggle").getAttribute("aria-expanded"), "false");
  await showDetails(page);
  assert.equal(await page.locator("#detailsToggle").getAttribute("aria-expanded"), "true");
  assert.equal(await page.locator("#detail .reason").first().textContent(), "Opened in the browser");
  assert.equal(await page.locator("#detail .agent-lead, #detail .agent p").first().textContent(), "What your coding agent needs to work on this page.");
  // A pending page says why and what to do next
  await pick(page, "Enterprise");
  await heading(page, "Enterprise");
  assert.equal(await page.locator("#detail .status").textContent(), "Pending");
  assert.equal(await page.locator("#detail .reason").first().textContent(), "Found in the code, never opened");
  assert.equal(await page.locator("#detail .next").textContent(), "Next: Sign in once with vibegarden signin member: the garden then pictures this journey's pages.");
  assert.equal(await page.locator("#view .noshot p").first().textContent(), "Pending: found in the code, never opened.");
  await pick(page, "Billing");
  await heading(page, "Billing");
  assert.equal(await page.locator("#detail .next").textContent(), "Next: Ask your agent which account can open it, or sign in again with vibegarden signin member.");
  // Back to the sitemap: the house button, then the tree button
  await page.locator("#home").click();
  await modeIs(page, "tree");
  await page.waitForFunction(() => !document.getElementById("stage").inert, null, { timeout: 3000 });

  // From the tree: a press on a page's point
  await openPage(page, "Dashboard");
  assert.equal(await page.locator("#replayTitle").textContent(), "Dashboard");
  await page.locator("#back").click();
  await modeIs(page, "tree");

  // Search finds pages by name and by address, and opens the one picked
  await fillSearch(page, "invoic");
  await page.locator("#results li").first().waitFor();
  assert.deepEqual(await page.locator("#results li").evaluateAll((ls) => ls.map((l) => l.textContent.includes("Invoices"))), [true]);
  assert.equal(await page.locator("#outline li:not([hidden])").count(), 1, "the Sitemap narrows with the search");
  await fillSearch(page, "/docs");
  await page.waitForFunction(() => document.querySelectorAll("#results li").length === 3, null, { timeout: 3000 });
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await modeIs(page, "replay");
  assert.match(await page.locator("#replayTitle").textContent(), /^(Docs|Quickstart|API reference)$/);
  await page.locator("#home").click();
  await modeIs(page, "tree");
  await fillSearch(page, "");

  // Who, then State: a visitor is sent to sign in on the signed-in pages
  await pickJourney(page, graph, "guest");
  await page.waitForFunction(() => vibegardenTest.model.pages.every((p) => p.role === "guest"), null, { timeout: 3000 });
  assert.equal(await page.locator('.pt[aria-label^="Dashboard,"]').getAttribute("aria-label"), "Dashboard, /dashboard, Pending, couldn’t get in");
  await pick(page, "Dashboard");
  await heading(page, "Dashboard");
  await showDetails(page);
  assert.equal(await page.locator("#detail .next").textContent(), "Next: Visitors are sent to sign in here. Choose a signed-in user under Who to see it.");
  assert.equal(await page.locator("#headLine").textContent(), `${pageCount(graph)} pages`, "a page in two journeys is one page");
  assert.deepEqual(errors, []);
});

test("#open=<node id> opens that page, in its own journey, from a saved file and on a hash change; an unknown id changes nothing; the open page stays in the address", async (t) => {
  const graph = sampleGraph();
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-open-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "index.html");
  await writeFile(file, renderHtml(graph));
  const url = pathToFileURL(file).href;
  const { page, errors } = await newPage(t);
  // A page in a journey the viewer doesn't open on
  await page.goto(`${url}#open=${encodeURIComponent("p:guest:/pricing")}`);
  await modeIs(page, "replay");
  assert.equal(await page.locator("#replayTitle").textContent(), "Pricing");
  assert.equal(await page.locator("#journey-user").inputValue(), "Visitor");
  // An id the graph doesn't have leaves the tree as it is (a fresh load,
  // not a hash change on the same page)
  await page.goto("about:blank");
  await page.goto(`${url}#open=${encodeURIComponent("p:guest:/no-such-page")}`);
  await grown(page);
  assert.equal(await page.locator(".app").getAttribute("data-mode"), "tree");
  // A hash set while the page is open opens it too
  await page.evaluate((id) => { location.hash = "open=" + encodeURIComponent(id); }, "p:member:/blog");
  await modeIs(page, "replay");
  assert.equal(await page.locator("#replayTitle").textContent(), "Blog");
  // The open page stays in the address, so a reload opens it again; back on
  // the tree, the address is the garden's own
  await page.locator("#home").click();
  await modeIs(page, "tree");
  assert.equal(await page.evaluate(() => location.hash), "");
  await page.locator("#outline button", { hasText: "Blog" }).first().click();
  await modeIs(page, "replay");
  assert.equal(await page.evaluate(() => decodeURIComponent(location.hash)), "#open=p:member:/blog");
  await page.reload();
  await modeIs(page, "replay");
  assert.equal(await page.locator("#replayTitle").textContent(), "Blog");
  // A page in another journey opens without the address ever losing it:
  // the switch of journey on the way doesn't clear it for a moment, where a
  // reload or a copied address would land on the bare tree
  await page.evaluate(() => {
    window.__addresses = [];
    const replace = history.replaceState;
    history.replaceState = function (...a) { window.__addresses.push(String(a[2])); return replace.apply(this, a); };
  });
  await page.evaluate((id) => { location.hash = "open=" + encodeURIComponent(id); }, "p:guest:/pricing");
  await modeIs(page, "replay");
  assert.equal(await page.locator("#replayTitle").textContent(), "Pricing");
  await page.waitForTimeout(50);
  assert.deepEqual((await page.evaluate(() => window.__addresses)).filter((a) => !a.includes("#open=")), []);
  assert.deepEqual(errors, []);
});

// The words of what is set aside in stash/: nothing a person reads names a
// test, a leaf, a result or a recording while the garden has none
const STASHED_WORDS = /\b(tests?|lea(?:f|ves)|works|broken|behaviours?|clips?|replay|steps?|before and after|changes recorded)\b/i;
test("nothing a person reads names a test, a leaf, a result or a recording", async (t) => {
  const graph = withBackendChanges(sampleGraph());
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  const read = () => page.evaluate(() => [document.body.innerText, ...[...document.querySelectorAll("[aria-label],[title],[placeholder],[alt]")].flatMap((e) => [e.getAttribute("aria-label"), e.getAttribute("title"), e.getAttribute("placeholder"), e.getAttribute("alt")])].filter(Boolean));
  const check = async (where) => { for (const text of await read()) assert.doesNotMatch(text, STASHED_WORDS, `${where}: ${text.slice(0, 120)}`); };
  await check("the tree");
  for (const label of ["Sign up", "Enterprise", "Billing", "Project"]) {
    await pick(page, label);
    await heading(page, label);
    await showDetails(page);
    await check(label);
  }
  assert.deepEqual(errors, []);
});

test("a phone keeps search above the tree and the summary above the dock", async (t) => {
  const graph = sampleGraph();
  const { page, errors } = await newPage(t, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: "reduce" });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  const search = page.getByRole("combobox", { name: "Search the sitemap" });
  const summary = page.locator("footer#summary");
  const searchBounds = await search.boundingBox();
  const summaryBounds = await summary.boundingBox();
  const dockBounds = await page.locator(".toggles").boundingBox();
  assert.equal(searchBounds.x * 2 + searchBounds.width, 390, "search is centered");
  assert.equal(summaryBounds.y + summaryBounds.height, dockBounds.y, "summary sits above the dock");
  assert.equal(await page.locator("#headLine").innerText(), `${pageCount(graph)} pages`);
  assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth));

  // The Sitemap is a drawer from the dock; a page picked there opens over the tree
  await page.getByRole("button", { name: "Sitemap", exact: true }).tap();
  await page.locator("#outline").getByRole("button", { name: "Blog", exact: true }).tap();
  await modeIs(page, "replay");

  const trigger = page.getByRole("button", { name: "Search the sitemap" });
  await search.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.getElementById("searchTrigger").getBoundingClientRect().left > 320);
  assert.ok((await trigger.boundingBox()).x > 320, "the search icon moves to the right");
  await trigger.tap();
  await page.waitForFunction(() => document.getElementById("search").getBoundingClientRect().width >= 370);
  assert.ok((await search.boundingBox()).width >= 370, "search uses the top space over an open page");
  assert.ok(await search.evaluate((input) => input === document.activeElement));
  await page.keyboard.press("Escape");
  assert.ok(await trigger.evaluate((button) => button === document.activeElement));
  assert.ok(await search.isHidden());
  await modeIs(page, "replay");

  // Edit page is its icon alone on a phone, still named
  const point = page.locator("#pointAsk");
  assert.equal(await point.getAttribute("aria-label"), "Edit page");

  await page.getByRole("button", { name: "Details", exact: true }).tap();
  const detailsPanel = page.locator("#detailPanel");
  await detailsPanel.waitFor({ state: "visible" });
  assert.equal(await detailsPanel.locator(".reason").first().textContent(), "Opened in the browser");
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
  // On the tree alone: pages on the ground would make a small window's
  // fitted crown too small for the hit band below (their own test is
  // "a page the garden couldn't open falls to the ground")
  const grounded = sampleGraph();
  for (const n of grounded.nodes) n.broken = null;
  await page.setContent(renderHtml(grounded, { testHooks: true }));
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
  assert.match(focused.label, /^[^,]+, \/\S*/);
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

test("each line has one colour: a page's line carries on into one child it links to, and the lines leaving a page spread over the palette", async (t) => {
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true }));
  await grown(page);
  const lines = () => page.evaluate(() => vibegardenTest.model.branches.map((n) => ({ path: n.page.path, root: n === vibegardenTest.model.root, own: n.routeColor, reached: n.reached, entry: n.entry, kids: n.kids.filter((k) => k.routeColor && !k.entry).map((k) => k.routeColor) })));
  for (const p of await lines()) {
    assert.equal(!!p.own, p.reached, `${p.path}: a line only where a person can click their way`);
    if (p.root) assert.equal(p.own, "var(--tube-home)", "Home's line is its own");
    if (!p.kids.length) continue;
    const carried = p.kids.filter((c) => c === p.own).length;
    assert.equal(carried, p.root ? 0 : 1, `${p.path}: its line carries on into exactly one child`);
  }
  // Home linking to more pages than there are colours
  const many = sampleGraph({ roles: ["member"] });
  const home = many.nodes.find((n) => n.path === "/");
  const kids = Array.from({ length: 12 }, (_, i) => ({ ...home, id: `p:member:/k${i}`, path: `/k${i}`, label: `K${i}`, reach: { from: home.id } }));
  const wide = { ...many, nodes: [home, ...kids], edges: kids.map((k) => ({ from: home.id, to: k.id, role: "member", status: "observed", action: "link" })) };
  await page.setContent(renderHtml(wide, { testHooks: true }));
  await grown(page);
  const root = (await lines()).find((p) => p.root), palette = 8, counts = new Map();
  for (const c of root.kids) counts.set(c, (counts.get(c) ?? 0) + 1);
  assert.equal(root.kids.length, 12);
  assert.ok(Math.max(...counts.values()) <= Math.ceil(root.kids.length / palette), `new lines share a colour only once the palette is used up: ${root.kids}`);
  assert.deepEqual(errors, []);
});

// Spec: docs/specs/2026-12-12-tree-marks-design.md
test("each mark means one thing: wood for a page in the code, leaves for a picture, a vein for a page a person can click to", async (t) => {
  const { page, errors } = await newPage(t);
  const graph = sampleGraph({ roles: ["member"] });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  const marks = await page.evaluate(() => Object.fromEntries(vibegardenTest.model.branches.map((n) => [n.page.path, { line: !!n.routeColor, entry: n.entry }])));
  // Once the leaves have swept up the tree
  await page.waitForFunction(() => vibegardenTest.model.pages.filter((p) => p.evidence.some((e) => e.screenshot)).every((p) => vibegardenTest.leafGrowth(p.id) === 1), null, { timeout: 8000 });
  const leafy = (path) => page.evaluate((path) => vibegardenTest.leafGrowth(vibegardenTest.model.pages.find((p) => p.path === path).id), path);
  for (const n of graph.nodes) {
    const picture = n.evidence.some((e) => e.screenshot);
    assert.equal(await leafy(n.path) === 1, picture, `${n.path}: in leaf exactly when its picture is saved`);
    assert.equal(marks[n.path].line, !!n.reach, `${n.path}: a vein exactly when it is reached`);
    if (n.reach) assert.ok(picture, `${n.path}: a vein implies leaves`);
  }
  assert.equal(marks["/changelog"].line, false, "pictured, but nothing links to it");
  assert.equal(marks["/onboarding"].line, false, "a redirect has neither leaves nor a vein");
  assert.equal(marks["/settings/notifications"].entry, true, "reached from Dashboard, not its parent Settings");
  assert.equal(marks["/settings/security"].entry, false);
  // Details says how a person gets there
  await openPage(page, "Notifications");
  const reached = () => page.locator("#detail .facts dt:text-is('Reached') + dd").textContent();
  assert.equal(await reached(), "From Dashboard");
  await pick(page, "Changelog");
  await heading(page, "Changelog");
  assert.equal(await reached(), "Only by its address: no page links here");
  await pick(page, "Home");
  await heading(page, "Home");
  assert.equal(await reached(), "Where a visit starts");
  await pick(page, "Onboarding");
  await heading(page, "Onboarding");
  assert.equal(await page.locator("#detail .facts dt:text-is('Reached')").count(), 0, "a page without a picture says nothing of reach");
  assert.equal(await page.locator("#detail .facts dt:text-is('Note') + dd").textContent(), "Went to /dashboard instead");
  assert.equal(await page.locator("#detail p.next").count(), 0, "no sign-in hint under a redirect");
  assert.deepEqual(errors, []);
});

test("a page the garden couldn't open falls to the ground, a page no link leads to stands in a pot, each with a card", async (t) => {
  const { page, errors } = await newPage(t);
  const graph = sampleGraph({ roles: ["member"] });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  const ground = await page.evaluate(() => {
    const m = vibegardenTest.model, under = (f) => { const q = [f]; for (let i = 0; i < q.length; i++) q.push(...q[i].kids); return q; };
    const fallen = m.ground.filter((f) => f.lie.kind === "fallen"), pots = m.ground.filter((f) => f.lie.kind === "pot");
    const down = fallen.flatMap(under), fork = m.root.pos.y;
    return {
      fallen: fallen.map((f) => f.page.path).sort(), down: down.map((n) => n.page.path).sort(), pots: pots.map((f) => f.page.path),
      low: down.every((n) => n.pos.y < fork && n.from.y < fork), clear: down.every((n) => Math.abs(n.pos.x) > m.root.r * 2),
      potted: pots.every((f) => Math.abs(f.lie.foot.y - m.potH) < 0.01 && f.pos.y > f.from.y), tied: m.ground.every((f) => f.lie.at && f.lie.foot === f.from),
    };
  });
  assert.deepEqual(ground.fallen, ["/dashboard/billing", "/dashboard/projects/:id/runs/:run", "/legal/terms", "/onboarding"], "each branch that broke off, by its first page");
  assert.deepEqual(ground.down, ["/dashboard/billing", "/dashboard/billing/invoices", "/dashboard/projects/:id/runs/:run", "/legal/terms", "/onboarding"], "with everything under it");
  assert.ok(ground.low, "lying on the ground, below the crown");
  assert.ok(ground.clear, "beside the trunk, not in it");
  assert.deepEqual(ground.pots, ["/changelog"], "pictured, but nothing links to it");
  assert.ok(ground.potted, "standing up out of its pot");
  assert.ok(ground.tied, "each knows the page it left");

  // The card: on keyboard focus, after the label in the tab order; a saved
  // file gives the command to copy
  await page.keyboard.press("Shift");
  await page.locator('.pt[aria-label^="Billing,"]').focus();
  const card = page.locator(".mend.on");
  await card.waitFor({ timeout: 3000 });
  assert.equal(await card.getAttribute("aria-label"), "Billing: couldn’t get in");
  assert.equal(await card.locator(".mend-note").textContent(), "Sign-in gate");
  assert.equal(await card.locator(".mend-command").textContent(), "vibegarden signin member");
  await page.keyboard.press("Tab");
  assert.ok(await page.evaluate(() => document.activeElement?.closest(".mend") !== null), "Tab goes from the label into its card");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector(".mend.on"), null, { timeout: 2000 });
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")?.split(",")[0]), "Billing", "Escape goes back to the label");
  // A page that errored: no picture, and nothing to run from a saved file
  await page.locator('.pt[aria-label^="Terms,"]').focus();
  await card.waitFor({ timeout: 3000 });
  assert.equal(await card.getAttribute("aria-label"), "Terms: no picture");
  assert.equal(await card.locator("button").count(), 0);
  // A page in a pot: no link to it; without agents, what to ask for
  await page.locator('.pt[aria-label^="Changelog,"]').focus();
  await page.waitForFunction(() => document.querySelector(".mend.on")?.getAttribute("aria-label") === "Changelog: no link here yet", null, { timeout: 3000 });
  assert.equal(await card.locator(".mend-note").textContent(), "Opens only by its address");
  assert.equal(await card.locator(".mend-next").textContent(), "No pictured page links here yet. Ask your agent for a page that does.");
  assert.deepEqual(errors, []);
});

test("in a live garden, Sign in asks the host for a window, the grass under it shimmers while it waits, Who follows the sign-in, and a journey not signed in yet has the button too", async (t) => {
  const { page, errors } = await newPage(t);
  const asked = [];
  await page.route("http://garden.test/vibegarden/mend/*", async (route) => {
    // The page here is a set content, so its requests are cross-origin
    const r = route.request(), cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, x-vibegarden-mend" };
    if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    asked.push({ action: r.url().split("/").pop(), token: r.headers()["x-vibegarden-mend"], body: JSON.parse(r.postData()) });
    await route.fulfill({ status: 202, contentType: "application/json", headers: cors, body: '{"ok":true}' });
  });
  const visitor = sampleGraph({ roles: ["guest"] });
  await page.setContent(renderHtml(visitor, { testHooks: true, live: { mend: { url: "http://garden.test/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" } } }));
  await grown(page);
  await page.keyboard.press("Shift");
  await page.locator('.pt[aria-label^="Billing,"]').focus();
  const card = page.locator(".mend.on");
  await card.waitFor({ timeout: 3000 });
  await card.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".mend .mend-say")?.textContent === "Sign in in the Chrome window that just opened…", null, { timeout: 2000 });
  assert.deepEqual(asked, [{ action: "signin", token: "tok", body: { who: "member", path: "/dashboard/billing" } }]);
  // The host says it is waiting: the grass under Billing shimmers
  await page.evaluate(() => vibegardenTest.receive({ mend: { who: "member", path: "/dashboard/billing", state: "waiting", opens: null, message: null } }));
  assert.ok(await page.evaluate(() => vibegardenTest.groundBusy("/dashboard/billing")), "the grass under it shimmers");
  // Signed in: the Member journey comes in, and Who moves to it
  await page.evaluate((g) => vibegardenTest.receive({ graph: g, mend: { who: "member", path: "/dashboard/billing", state: "done", opens: true, message: null } }), sampleGraph());
  await page.waitForFunction(() => vibegardenTest.model.pages[0]?.role === "member", null, { timeout: 4000 });
  assert.equal(await page.locator("#journey-user").inputValue(), "Member");
  // Try again, for a page that errored: the page and every broken page under it
  await page.locator('.pt[aria-label^="Terms,"]').focus();
  await card.waitFor({ timeout: 3000 });
  await card.getByRole("button", { name: "Try again" }).click();
  for (let i = 0; i < 50 && asked.length < 2; i++) await page.waitForTimeout(20);
  assert.deepEqual(asked[1], { action: "retry", token: "tok", body: { role: "member", paths: ["/legal/terms"] } });
  // A page the journey never opened: Next names no command, and Sign in is
  // a button beside it, in Details and in the page's empty frame
  await page.keyboard.press("Escape");
  await pick(page, "Enterprise");
  await showDetails(page);
  await page.waitForFunction(() => document.querySelector("#detail .next")?.textContent === "Next: Sign in once: the garden then pictures this journey's pages.", null, { timeout: 3000 });
  assert.equal(await page.locator("#view .noshot .mend-do button").textContent(), "Sign in");
  await page.locator("#detail .mend-do").getByRole("button", { name: "Sign in", exact: true }).click();
  for (let i = 0; i < 50 && asked.length < 3; i++) await page.waitForTimeout(20);
  assert.deepEqual(asked[2], { action: "signin", token: "tok", body: { who: "member", path: "/pricing/enterprise" } });
  await page.waitForFunction(() => document.querySelector("#detail .mend-say")?.textContent === "Sign in in the Chrome window that just opened…", null, { timeout: 2000 });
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

  // A pixel of the trunk's bark, beside Home's vein down its middle, and the
  // page's background, by day, mid-switch and at night
  const sample = () => page.evaluate(() => {
    const m = vibegardenTest.model, p = vibegardenTest.toScreen(m.root.pos.x + m.root.r * 0.75, m.root.pos.y * 0.5), c = document.getElementById("tree");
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

  await context.close();
  assert.deepEqual(errors, []);
});

test("a live garden grows into each snapshot in place: a new page, the open page and its frame kept, labels and rows kept, the camera fitted until the user moves it", async (t) => {
  const full = sampleGraph({ roles: ["member"] });
  const gone = "/settings/notifications";
  const first = { ...full, nodes: full.nodes.filter((n) => n.path !== gone) };
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(first, { testHooks: true }));
  await grown(page);
  const pagesNow = () => page.evaluate(() => vibegardenTest.model.pages.map((p) => p.path));
  assert.ok(!(await pagesNow()).includes(gone));
  assert.equal(await page.locator("#headLine").textContent(), "27 pages");

  // An open page stays open as the garden grows, and the footer says what it is doing
  await openPage(page, "Project");
  const chosen = await page.evaluate(() => vibegardenTest.selected);
  await page.evaluate(() => {
    window.kept = { frame: document.querySelector("#view .frame"), modes: [] };
    new MutationObserver(() => window.kept.modes.push(document.querySelector(".app").dataset.mode)).observe(document.querySelector(".app"), { attributeFilter: ["data-mode"] });
  });
  await page.evaluate((g) => vibegardenTest.receive({ stage: "Taking pictures of the pages… 3 of 13", graph: g }), full);
  assert.ok((await pagesNow()).includes(gone), "the new page is in the tree");
  assert.equal(await page.evaluate(() => vibegardenTest.selected), chosen);
  assert.deepEqual(await page.evaluate(() => window.kept.modes), [], "the open page never gives way to the tree");
  assert.ok(await page.evaluate(() => document.querySelector("#view .frame") === window.kept.frame), "its frame is the same one, not drawn again");
  assert.equal(await page.locator("#headLine").textContent(), "Taking pictures of the pages… 3 of 13 · 28 pages");
  await heading(page, "Project");
  await page.locator("#home").click();
  await modeIs(page, "tree");

  // The camera fits each new tree until the user moves it. A page in both
  // trees keeps its label and its Sitemap row, shown all along
  const settled = () => page.waitForFunction(() => !vibegardenTest.reshaping, null, { timeout: 3000 }).catch(() => {});
  await page.waitForFunction(() => document.querySelector(".points.shown"));
  await page.evaluate(() => { window.kept = { pt: document.querySelector(".pt[data-id]"), row: document.querySelector("#outline li") }; });
  await page.evaluate((g) => vibegardenTest.receive({ stage: null, graph: g }), first);
  const same = await page.evaluate(() => ({ pt: window.kept.pt.isConnected, row: window.kept.row.isConnected, hidden: [...document.querySelectorAll(".pt")].filter((b) => vibegardenTest.model.info.has(b.dataset.id) && b.style.opacity === "0").length, shown: !!document.querySelector(".points.shown") }));
  assert.deepEqual(same, { pt: true, row: true, hidden: 0, shown: true }, "labels and rows are kept, none hidden while the tree moves");
  await page.waitForTimeout(1000);
  await settled();
  const fitted = await page.evaluate(() => { const f = vibegardenTest.fitView(), c = vibegardenTest.cam; return Math.abs(f.x - c.x) + Math.abs(f.y - c.y) + Math.abs(f.k - c.k) * 100; });
  assert.ok(fitted < 1, `the camera fits the new tree (off by ${fitted})`);
  assert.equal(await page.locator("#headLine").textContent(), "27 pages", "the stage line goes when the garden is done");

  const box = await page.locator("#stage").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -240);
  await page.waitForTimeout(300);
  const before = await page.evaluate(() => ({ ...vibegardenTest.cam }));
  await page.evaluate((g) => vibegardenTest.receive({ stage: null, graph: g }), full);
  await page.waitForTimeout(1000);
  assert.deepEqual(await page.evaluate(() => ({ ...vibegardenTest.cam })), before, "after the user zooms, the camera stays where they put it");
  assert.ok((await pagesNow()).includes(gone));

  // The page being pictured says so under its label, over its neighbours:
  // no other label moves. Its number stays while its own picture comes in.
  // A page outside this journey leaves it to the chip at the foot of the tree
  const pid = await page.evaluate(() => vibegardenTest.model.pages[1].id);
  const places = () => page.evaluate((id) => [...document.querySelectorAll(".pt")].filter((b) => b.dataset.id !== id).map((b) => [b.dataset.id, b.classList.contains("quiet"), b.style.getPropertyValue("--lx"), b.style.getPropertyValue("--ly")].join(" ")).join("\n"), pid);
  const chipOn = () => page.evaluate(() => document.getElementById("growing").classList.contains("on"));
  const resting = await places();
  await page.evaluate((id) => vibegardenTest.receive({ stage: "Taking pictures of the pages… 3 of 13", picturing: { page: id, done: 3, total: 13 } }), pid);
  const line = page.locator(`.pt.taking[data-id="${pid}"] .taking-line`);
  assert.equal(await line.textContent(), "Taking its picture… 4 of 13");
  assert.equal(await page.locator(`.pt[data-id="${pid}"] .tag`).evaluate((t) => getComputedStyle(t).opacity !== "0" || t.getAnimations().length > 0), true, "its label shows");
  await page.waitForFunction(() => !document.getElementById("growing").classList.contains("on"));
  assert.equal(await places(), resting, "no other label moves");
  await page.evaluate((id) => vibegardenTest.receive({ stage: "Taking pictures of the pages… 4 of 13", picturing: { page: id, done: 4, total: 13 } }), pid);
  assert.equal(await line.textContent(), "Taking its picture… 4 of 13");
  await page.evaluate(() => vibegardenTest.receive({ stage: "Taking pictures of the pages… 5 of 13", picturing: { page: "p:guest:/elsewhere", done: 5, total: 13 } }));
  assert.equal(await page.locator(".pt.taking").count(), 0);
  assert.equal(await chipOn(), true);
  assert.equal(await page.locator("#growing span").textContent(), "Taking pictures of the pages… 5 of 13");
  await page.evaluate(() => vibegardenTest.receive({ stage: null, picturing: null }));
  await page.waitForFunction(() => !document.getElementById("growing").classList.contains("on"));
  assert.equal(await page.locator(".taking-line").count(), 0);

  // The same graph again changes nothing
  const model = await page.evaluate(() => { window.modelBefore = vibegardenTest.model; return true; });
  await page.evaluate((g) => vibegardenTest.receive({ stage: null, graph: { ...g, generatedAt: "2026-12-09T00:00:00Z" } }), full);
  assert.ok(model && (await page.evaluate(() => vibegardenTest.model === window.modelBefore)));
  // A notice from the host comes first in the footer
  await page.evaluate(() => vibegardenTest.receive({ stage: null, notice: "Your app isn't running at :5173" }));
  assert.equal(await page.locator("#headLine").textContent(), "Your app isn't running at :5173 · 28 pages");
  assert.deepEqual(errors, []);
});

// Every branch is solid wood; a page the browser opened comes into leaf
// once the wood has grown, a pending page stays bare, and the page being
// pictured shows its leaves in outline, then fills in when its picture comes in
test("a page the browser opened comes into leaf after the wood grows; a pending page is bare; the page being pictured shows outlines, then leafs", async (t) => {
  const graph = sampleGraph({ roles: ["member"] });
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(graph, { testHooks: true }));
  const growth = (path) => page.evaluate((path) => vibegardenTest.leafGrowth(vibegardenTest.model.pages.find((p) => p.path === path).id), path);
  // The wood first: no leaves while it grows
  await page.waitForTimeout(400);
  assert.equal(await growth("/pricing"), 0, "no leaves while the wood grows");
  await grown(page);
  await page.waitForFunction(() => vibegardenTest.leafGrowth(vibegardenTest.model.pages.find((p) => p.path === "/pricing").id) === 1, null, { timeout: 5000 });
  assert.equal(await growth("/pricing/enterprise"), 0, "a page never opened stays bare");
  assert.equal(await growth("/dashboard/billing"), 0, "a page it couldn't get into stays bare");
  // Pictured: its leaves show in outline, then grow in full when its picture comes in
  const id = await page.evaluate(() => vibegardenTest.model.pages.find((p) => p.path === "/pricing/enterprise").id);
  await page.evaluate((id) => vibegardenTest.receive({ stage: "Taking pictures of the pages… 1 of 2", picturing: { page: id, done: 1, total: 2 } }), id);
  await page.waitForFunction((id) => vibegardenTest.leafOutline(id) === 1, id, { timeout: 3000 });
  assert.equal(await growth("/pricing/enterprise"), 0, "outlines only while its picture is taken");
  const next = { ...graph, nodes: graph.nodes.map((n) => (n.id === id ? { ...n, status: "observed", evidence: [...n.evidence, { kind: "browser", url: "http://localhost:5175/pricing/enterprise", screenshot: "shots/member-pricing-enterprise.png" }] } : n)) };
  await page.evaluate((g) => vibegardenTest.receive({ stage: null, picturing: null, graph: g }), next);
  await page.waitForFunction((id) => vibegardenTest.leafGrowth(id) === 1 && vibegardenTest.leafOutline(id) === 0, id, { timeout: 4000 });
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

  // Details says when, who, what and where; the timeline under it has the commit
  await page.mouse.move(4, 4);
  await openPage(page, "Sign up");
  const when = page.locator("#detail .when");
  assert.equal(await when.locator(".ago").textContent(), "Changed 1 hour ago");
  assert.equal(await when.locator(".when-who").textContent(), "by Claude Code");
  assert.equal(await when.locator(".when-what").textContent(), "Let people sign up with a magic link");
  assert.equal(await when.locator(".when-file").textContent(), "In the code: src/routes/signup.tsx");
  // What changed: a timeline, with the commit and a link to it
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
  // The wood along a page's own stretch: a few pixels round its centre
  // line, where its route's vein and the vein behind it run
  const wood = (label) => page.evaluate((label) => {
    const n = vibegardenTest.model.branches.find((b) => b.page.label === label), s = n.segment, c = document.getElementById("tree"), k = c.width / c.clientWidth, g = c.getContext("2d");
    const out = [];
    for (const t of [0.62, 0.7, 0.78]) {
      const u = 1 - t;
      const x = u ** 3 * s.from.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t ** 3 * s.to.x, y = u ** 3 * s.from.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t ** 3 * s.to.y;
      const q = vibegardenTest.toScreen(x, y), d = g.getImageData(Math.round(q.x * k) - 3, Math.round(q.y * k) - 3, 7, 7).data;
      for (let i = 0; i < d.length; i += 4) out.push(d[i], d[i + 1], d[i + 2]);
    }
    return out;
  }, label);
  const LABELS = ["Sign up", "Settings", "Blog", "Billing", "Docs"];
  const measure = async (file) => {
    await page.goto(pathToFileURL(join(dir, file)).href);
    await grown(page);
    await page.waitForTimeout(300);
    return Object.fromEntries(await Promise.all(LABELS.map(async (l) => [l, await wood(l)])));
  };
  const plain = await measure("plain.html");
  await page.clock.install();
  const veined = await measure("index.html");
  // How far its pixels moved, on average per channel: the route's vein is the
  // same in both, so this is the vein behind it alone
  const more = (l) => veined[l].reduce((s, v, i) => s + Math.abs(v - plain[l][i]), 0) / veined[l].length;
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
  await openPage(page, "Sign up");
  const behind = page.locator("#detail .when .behind");
  assert.equal(await behind.locator(".ago").textContent(), "Code behind it changed 38 min ago");
  assert.equal(await behind.locator(".when-who").textContent(), "by Claude Code");
  assert.equal(await behind.locator(".when-what").textContent(), "Send magic links from an edge function");
  assert.equal(await behind.locator(".behind-uses").textContent(), "This page uses the send-magic-link function.");
  assert.equal(await behind.locator(".when-file:not(.behind-uses)").textContent(), "In the code: supabase/functions/send-magic-link/index.ts");
  // What changed, newest first: the code behind it before the page's own change
  const items = await page.locator("#detail .agent .tl-item.code").allInnerTexts();
  assert.match(items[0], /^Changed 38 min ago\s+Code behind it changed by Claude Code\s+“?Send magic links from an edge function”?\s+This page uses the send-magic-link function\. supabase\/functions\/send-magic-link\/index\.ts · commit [0-9a-f]+$/);
  assert.match(items[1], /Code changed by Claude Code/);

  // The words move with the clock
  await page.clock.fastForward("02:00:00");
  await page.waitForFunction(() => document.querySelector("#detail .when .behind .ago")?.textContent === "Code behind it changed 2 hours ago", null, { timeout: 3000 });
  assert.deepEqual(errors, []);
});

test("hovering a page on the tree shows a small picture of what a click opens", async (t) => {
  const graph = sampleGraph();
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-peek-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // Every picture the graph names, 16:10 like the garden's
  const shots = new Set(graph.nodes.flatMap((n) => (n.evidence ?? []).map((e) => e.screenshot)).filter(Boolean));
  await mkdir(join(dir, "shots"), { recursive: true });
  await Promise.all([...shots].map((s) => writeFile(join(dir, s), png(160, 100))));
  await writeFile(join(dir, "index.html"), renderHtml(graph, { testHooks: true }));
  const { page, errors } = await newPage(t);
  await page.goto(pathToFileURL(join(dir, "index.html")).href);
  await grown(page);
  const peek = page.locator(".peek");
  assert.equal(await peek.getAttribute("aria-hidden"), "true", "the picture is a hint, not read out");
  const shown = () => page.waitForFunction(() => document.querySelector(".peek").classList.contains("on"), null, { timeout: 2000 });

  // A page the browser opened: its own picture, beside its label, inside the stage
  const pricing = await woodOf(page, "Pricing");
  assert.ok(pricing.shot, "the sample's Pricing page has a picture");
  await page.mouse.move(pricing.x, pricing.y);
  await shown();
  assert.equal(await peek.locator("img").getAttribute("src"), pricing.shot);
  const box = await peek.boundingBox(), tag = await page.locator(".pt.hot .tag").boundingBox();
  assert.ok(box.width <= 140 && box.height <= 180, `the picture stays small (${Math.round(box.width)}×${Math.round(box.height)})`);
  assert.ok(Math.abs(box.y - (tag.y + tag.height)) < 12 || Math.abs(box.y + box.height - tag.y) < 12, "it sits right under or over the label");
  assert.equal(await peek.evaluate((e) => getComputedStyle(e).pointerEvents), "none", "it never takes the pointer");

  // A page never opened has no picture, so nothing shows
  const enterprise = await woodOf(page, "Enterprise");
  assert.equal(enterprise.shot, null);
  await page.mouse.move(4, 4);
  await page.waitForFunction(() => !document.querySelector(".peek").classList.contains("on"), null, { timeout: 2000 });
  await page.mouse.move(enterprise.x, enterprise.y);
  await page.waitForTimeout(500);
  assert.equal(await peek.evaluate((e) => e.classList.contains("on")), false, "a pending page shows no picture");

  // Opening the page puts it away
  await page.mouse.move(pricing.x, pricing.y);
  await shown();
  await page.mouse.click(pricing.x, pricing.y);
  await modeIs(page, "replay");
  assert.equal(await peek.evaluate((e) => e.classList.contains("on")), false, "no picture over the open page");
  assert.equal(await page.locator("#view .frame img").getAttribute("src"), pricing.shot);
  assert.deepEqual(errors, []);
});
