// The viewer in a real browser: the sitemap drawn as a tree, a page opened
// on its picture, Details, the journeys, search, night mode, a live garden
// growing, and when each page's code last changed. (The viewer's tests of
// leaves, the replay player, the end-on view and the tube map are set aside
// in stash/test/render.test.mjs)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import zlib from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser as launch } from "../src/browser.mjs";
import { renderHtml } from "../src/render.mjs";
import { sampleGraph, withBackendChanges, withChanges, withNursery } from "./fixtures/sample-graph.mjs";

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
// The tree has grown and its page points are shown. With more than one
// journey the viewer opens on the whole garden: a test of the tree goes
// into the open one, as a click on its sign does, unless it asks to stay
const grown = async (page, { garden = false } = {}) => {
  await page.waitForFunction(() => document.querySelectorAll(".pt").length && [...document.querySelectorAll(".pt")].every((b) => b.style.opacity === ""), null, { timeout: 5000 });
  if (!garden) await intoTree(page);
};
async function intoTree(page) {
  // A page saved without test hooks is left where it opened
  if (!(await page.evaluate(() => typeof vibegardenTest !== "undefined" && vibegardenTest.gardenView))) return;
  await page.evaluate(() => vibegardenTest.enterTree(vibegardenTest.role));
  // Landed: the camera on the whole tree
  await page.waitForFunction(() => { const c = vibegardenTest.cam, f = vibegardenTest.fitView(); return Math.abs(c.k - f.k) < 1e-3 && Math.abs(c.x - f.x) < 0.5 && Math.abs(c.y - f.y) < 0.5; }, null, { timeout: 3000 });
}
const heading = (page, text) => page.waitForFunction((t) => document.querySelector("#detail h2")?.textContent === t, text, { timeout: 3000 });
// A journey is picked in the garden, as a person does: out to it (Esc from
// an open page, again from a tree), then into its tree by its sign
async function pickJourney(page, graph, name) {
  await page.evaluate(() => document.activeElement?.blur());
  for (let i = 0; i < 4; i++) {
    const { mode, view } = await page.locator(".app").evaluate((a) => ({ ...a.dataset }));
    if (mode === "tree" && view === "garden") break;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(60);
  }
  await page.waitForFunction(() => document.querySelector(".app").dataset.view === "garden", null, { timeout: 3000 });
  // The person this journey's user is, then, for another of their states,
  // the state's choice in the trail
  const user = await page.evaluate((n) => vibegardenTest.garden.people.find((p) => p.roles.includes(n)).user, name);
  await page.locator(`.sign.person[data-user="${user}"]`).click();
  await page.waitForFunction(() => document.querySelector(".app").dataset.view === "tree", null, { timeout: 3000 });
  if ((await page.evaluate(() => vibegardenTest.role)) !== name) {
    await page.locator("#trail .crumb-state").selectOption(name);
    await page.waitForFunction((n) => vibegardenTest.role === n, name, { timeout: 3000 });
  }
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
// A page picked by its exact name through search, the way a person finds
// one, from the tree or beside an open page; the field empties after, so
// nothing stays set back
async function pick(page, label) {
  await fillSearch(page, label);
  // A result's name is its first span, the letters found marked inside it
  const exact = new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
  const row = page.locator("#results [role=option]").filter({ has: page.locator("span", { hasText: exact }) }).first();
  await row.waitFor({ state: "attached", timeout: 3000 });
  await row.dispatchEvent("pointerdown");
  await page.evaluate(() => { const s = document.getElementById("search"); s.value = ""; s.dispatchEvent(new Event("input")); });
}
// A page's node, in page coordinates
const nodeOf = (page, label) => page.evaluate((label) => {
  const n = vibegardenTest.model.branches.find((b) => b.page.label === label);
  const p = vibegardenTest.nodeOnScreen(n), r = document.getElementById("stage").getBoundingClientRect();
  return { x: p.x + r.left, y: p.y + r.top, id: n.page.id, shot: n.page.evidence.find((e) => e.screenshot)?.screenshot ?? null };
}, label);

// Each test has a browser and folders of its own, so a few run at once: the
// file is the suite's longest by far. More at once starve each other's
// animations past their waits. The tests below stay at the file's margin
describe("the viewer", { concurrency: 4 }, () => {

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
test("the tree draws; a page opens from the tree and search; journeys switch", async (t) => {
  const graph = sampleGraph();
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  // Every page of the opening journey is a point on the tree, and the tree
  // is all there is: no Sitemap drawer, no list beside it
  const member = pagesOf(graph, "member");
  assert.equal(await page.locator(".pt").count(), member.length);
  assert.equal(await page.locator("#pagesPanel, #outline").count(), 0);
  assert.equal(await page.getByRole("button", { name: "Sitemap", exact: true }).count(), 0);
  assert.equal(await page.locator("#headLine").textContent(), `${pageCount(graph)} pages`);
  assert.equal(await page.locator("#detail .empty").textContent(), "Pick a page to open it.");
  // A page the browser opened is named by its label and address; a pending one says why
  assert.equal(await page.locator('.pt[aria-label^="Pricing,"]').getAttribute("aria-label"), "Pricing, /pricing");
  assert.equal(await page.locator('.pt[aria-label^="Enterprise,"]').getAttribute("aria-label"), "Enterprise, /pricing/enterprise, Pending, found in the code, never opened");
  assert.equal(await page.locator('.pt[aria-label^="Billing,"]').getAttribute("aria-label"), "Billing, /dashboard/billing, Pending, couldn’t get in");

  // Picked in search: the page opens over the tree, named in the title bar, with its address
  await pick(page, "Pricing");
  await modeIs(page, "replay");
  assert.equal(await page.locator("#replayTitle").textContent(), "Pricing");
  assert.equal(await page.locator("#url").textContent(), "localhost:5175/pricing");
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
  await fillSearch(page, "/docs");
  await page.waitForFunction(() => document.querySelectorAll("#results li").length === 3, null, { timeout: 3000 });
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await modeIs(page, "replay");
  assert.match(await page.locator("#replayTitle").textContent(), /^(Docs|Quickstart|API reference)$/);
  await page.locator("#home").click();
  await modeIs(page, "tree");
  await fillSearch(page, "");

  // Visitor's tree, from the garden: a visitor is sent to sign in on the signed-in pages
  await pickJourney(page, graph, "guest");
  await page.waitForFunction(() => vibegardenTest.model.pages.every((p) => p.role === "guest"), null, { timeout: 3000 });
  assert.equal(await page.locator('.pt[aria-label^="Dashboard,"]').getAttribute("aria-label"), "Dashboard, /dashboard, Pending, couldn’t get in");
  await pick(page, "Dashboard");
  await heading(page, "Dashboard");
  await showDetails(page);
  assert.equal(await page.locator("#detail .next").textContent(), "Next: Visitors are sent to sign in here. Click a signed-in user round the tree to see it.");
  assert.equal(await page.locator("#headLine").textContent(), `${pageCount(graph)} pages`, "a page in two journeys is one page");
  assert.deepEqual(errors, []);
});

// Spec: docs/specs/2026-12-14-one-tree-design.md
test("with more than one journey the viewer opens on one tree with a person round it for each user: a plank into each view, their own tree in each, Esc back out", async (t) => {
  const graph = sampleGraph({ roles: ["guest", "member", "owner"] });
  // A page only Member's journeys have, to be out of Visitor's reach
  graph.nodes = graph.nodes.filter((n) => !(n.role === "guest" && n.path === "/dashboard/team"));
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page, { garden: true });
  const view = () => page.locator(".app").getAttribute("data-view");
  assert.equal(await view(), "garden");
  assert.equal(await page.locator("#tree").getAttribute("aria-label"), "Your app's sitemap as one tree, with a person round it for each view of it");
  // One person a user, evenly round the tree, the open journey's in front
  const ring = await page.evaluate(() => {
    const g = vibegardenTest.garden, T = vibegardenTest;
    const gaps = g.people.map((p, i) => { const q = g.people[(i + 1) % g.people.length]; return ((q.a - p.a) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI); });
    return { people: g.people.map((p) => [p.user, p.roles, p.locked]), even: gaps.every((d) => Math.abs(d - gaps[0]) < 1e-6), front: g.people.reduce((a, b) => (Math.cos(b.a - T.lensA) > Math.cos(a.a - T.lensA) ? b : a)).roles.includes(T.role) };
  });
  assert.deepEqual(ring, { people: [["Visitor", ["guest"], false], ["Member", ["member", "owner"], false]], even: true, front: true });
  // Each person's plank names them over their state
  assert.deepEqual(await page.locator(".sign.person").evaluateAll((bs) => bs.map((b) => [b.querySelector(".sign-who").textContent, b.querySelector(".sign-state").textContent, b.getAttribute("aria-label")])), [
    ["Visitor", "Signed out", "Visitor · Signed out: see the app as Visitor"], ["Member", "Signed in", "Member · Signed in: see the app as Member"],
  ]);
  assert.equal(await page.locator('.sign.person[data-user="Visitor"]').getAttribute("title"), "See the app as Visitor");
  // Until someone is chosen, a line under the lawn says what a click does
  const hint = page.locator(".garden-hint");
  await page.waitForFunction(() => document.querySelector(".garden-hint")?.classList.contains("on"), null, { timeout: 3000 });
  assert.equal(await hint.textContent(), "Click someone to see the app as they see it");
  const below = await page.evaluate(() => { const h = document.querySelector(".garden-hint").getBoundingClientRect(); return [...document.querySelectorAll(".sign.person")].every((b) => { const r = b.getBoundingClientRect(); return r.bottom <= h.top || r.right <= h.left || r.left >= h.right; }); });
  assert.ok(below, "no plank over the line");
  // No page labels and no node takes a pointer in everyone's view
  assert.equal(await page.locator("#points").evaluate((p) => getComputedStyle(p).visibility), "hidden");
  const home = await page.evaluate(() => { const p = vibegardenTest.nodeOnScreen(vibegardenTest.model.root), r = document.getElementById("stage").getBoundingClientRect(); return { x: p.x + r.left, y: p.y + r.top }; });
  await page.mouse.move(home.x, home.y);
  assert.equal(await page.locator("#stage").getAttribute("data-section"), null, "a node is no page in everyone's view");
  assert.equal(await page.locator("#trail").evaluate((t) => t.classList.contains("on")), false, "round the tree there is nowhere further out");

  // A plank goes into that person's view: its labels show, the trail names it
  await page.locator('.sign.person[aria-label="Member · Signed in: see the app as Member"]').click();
  await page.waitForFunction(() => document.querySelector(".app").dataset.view === "tree" && vibegardenTest.role === "member", null, { timeout: 3000 });
  await page.waitForFunction(() => getComputedStyle(document.getElementById("points")).visibility === "visible", null, { timeout: 3000 });
  // Member has two states: the state in the trail is a choice
  assert.equal(await page.locator("#trail .crumb-state").inputValue(), "member");
  assert.deepEqual(await page.locator("#trail .crumb-state option").allTextContents(), ["Signed in", "Owner"]);
  assert.equal(await page.locator("#trail .crumb-state").getAttribute("aria-label"), "State");
  assert.equal(await page.locator("#tree").getAttribute("aria-label"), "Sitemap of the app, drawn as a tree: each page on it is a button");
  assert.equal(await hint.evaluate((h) => h.classList.contains("on")), false, "the line goes once someone is chosen");
  assert.equal(await page.locator(".sign.person").first().evaluate((b) => getComputedStyle(b).visibility), "hidden", "in a person's view a plank shows only under the pointer");
  // In a person's view the tree is their own: their pages alone
  const tips = () => page.evaluate(() => Object.fromEntries(vibegardenTest.model.branches.map((b) => [b.page.path, [Math.round(b.segment.to.x * 10), Math.round(b.segment.to.y * 10), !!b.page.absent]])));
  const member = await tips();
  // The state's choice goes into that state's view
  await page.locator("#trail .crumb-state").selectOption("owner");
  await page.waitForFunction(() => document.querySelector(".app").dataset.view === "tree" && vibegardenTest.role === "owner", null, { timeout: 3000 });
  // Esc goes back out to everyone
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelector(".app").dataset.view === "garden", null, { timeout: 3000 });
  // Member's plank now says the state last seen, and goes back to it
  assert.equal(await page.locator('.sign.person[data-user="Member"] .sign-state').textContent(), "Owner");
  await pickJourney(page, graph, "owner");
  await page.waitForFunction(() => document.querySelector(".app").dataset.view === "tree" && vibegardenTest.role === "owner", null, { timeout: 3000 });
  // Everyone, in the trail, goes out again
  await page.locator("#trail").getByRole("button", { name: "Everyone" }).click();
  await page.waitForFunction(() => document.querySelector(".app").dataset.view === "garden", null, { timeout: 3000 });
  assert.equal(await hint.evaluate((h) => h.classList.contains("on")), false, "and doesn't come back");
  // A click on a person goes into their view: the people stay where they
  // stand, and the lens goes round until it is behind them
  const personPoint = (user) => page.evaluate((u) => { const T = vibegardenTest, g = T.garden, p = g.people.find((q) => q.user === u), at = T.ringAt(p.a, p.r), s = T.toScreen(at.x, at.y + g.h * 0.5), r = document.getElementById("stage").getBoundingClientRect(); return { x: s.x + r.left, y: s.y + r.top, hit: T.personAt(s.x, s.y)?.user }; }, user);
  const places = () => page.evaluate(() => vibegardenTest.garden.people.map((p) => [p.user, p.a.toFixed(4)]));
  const standing = await places();
  const visitor = await personPoint("Visitor");
  assert.equal(visitor.hit, "Visitor");
  // Under the pointer their plank says what a click does
  await page.mouse.move(visitor.x, visitor.y);
  const go = page.locator('.sign.person[data-user="Visitor"] .sign-go');
  assert.equal(await go.textContent(), "Click to see the app as Visitor");
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.sign.person[data-user="Visitor"] .sign-go')).opacity === "1", null, { timeout: 2000 });
  const lensFrom = await page.evaluate(() => vibegardenTest.lensA);
  await page.mouse.click(visitor.x, visitor.y);
  await page.waitForFunction(() => document.querySelector(".app").dataset.view === "tree" && vibegardenTest.role === "guest", null, { timeout: 3000 });
  await page.waitForFunction(() => { const T = vibegardenTest, g = T.garden; return !T.lensTurning && Math.cos(g.people.find((p) => p.user === "Visitor").a - T.lensA) > 0.9; }, null, { timeout: 3000 });
  assert.notEqual(await page.evaluate(() => vibegardenTest.lensA), lensFrom, "the lens went round");
  assert.deepEqual(await places(), standing, "and no one moved");
  // In their view, a pointer on someone else shows that person's plank;
  // on the person whose view it is, their plank with nothing to click
  // The camera went in over the same time as the lens went round
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const member2 = await personPoint("Member");
  assert.equal(member2.hit, "Member");
  await page.mouse.move(member2.x, member2.y);
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.sign.person[data-user="Member"]')).visibility === "visible", null, { timeout: 2000 });
  assert.equal(await page.locator('.sign.person[data-user="Visitor"]').evaluate((b) => getComputedStyle(b).visibility), "hidden");
  const self = await personPoint("Visitor");
  await page.mouse.move(self.x, self.y);
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.sign.person[data-user="Visitor"]')).visibility === "visible", null, { timeout: 2000 });
  assert.equal(await page.locator('.sign.person[data-user="Visitor"] .sign-go').evaluate((e) => getComputedStyle(e).opacity), "0", "no click line for the one whose view it is");
  await page.mouse.move(2, 2);
  const guest = await tips();
  const own = (role) => graph.nodes.filter((n) => n.type === "page" && n.role === role).map((n) => n.path).sort();
  assert.deepEqual(Object.keys(guest).sort(), own("guest"), "Visitor's tree has Visitor's pages alone");
  assert.deepEqual(Object.keys(member).sort(), own("member"));
  assert.ok(Object.entries(guest).some(([p, [x, y]]) => member[p][0] !== x || member[p][1] !== y), "a shape of their own");
  // Round the tree it is one tree again: every page of every journey, what
  // the front one doesn't have out of its reach
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelector(".app").dataset.view === "garden", null, { timeout: 3000 });
  const everyone = await tips();
  assert.deepEqual(Object.keys(everyone).sort(), [...new Set([...own("guest"), ...own("member")])].sort());
  assert.deepEqual(Object.entries(everyone).filter(([, v]) => v[2]).map(([p]) => p), ["/dashboard/team"], "out of Visitor's reach: Team alone");
  await pickJourney(page, graph, "guest");
  await page.waitForFunction(() => document.querySelector(".app").dataset.view === "tree", null, { timeout: 3000 });
  await fillSearch(page, "team");
  assert.equal(await page.locator("#results [role=option]").filter({ hasText: /^Team/ }).count(), 0, "nor found by search");
  await fillSearch(page, "");
  await page.evaluate(() => document.activeElement?.blur());
  // From everyone's view, a page picked in search opens in its view; back
  // from it is that view, not everyone
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelector(".app").dataset.view === "garden", null, { timeout: 3000 });
  await pick(page, "Pricing");
  await modeIs(page, "replay");
  await page.locator("#home").click();
  await modeIs(page, "tree");
  assert.equal(await view(), "tree");

  // One journey: no people, no planks, no Everyone
  await page.setContent(renderHtml(sampleGraph({ roles: ["member"] }), { testHooks: true }));
  await grown(page, { garden: true });
  assert.equal(await view(), "tree");
  assert.equal(await page.locator(".sign").count(), 0);
  assert.equal(await page.getByRole("button", { name: "Everyone" }).count(), 0);
  assert.equal(await page.evaluate(() => vibegardenTest.garden), null);
  assert.deepEqual(errors, []);
});

// Someone who needs a sign-in stands greyed out under a padlock: their plank
// asks for the sign-in, a click on them shakes the padlock and asks, and
// once the sign-in gets in their colour comes back
test("a person who needs a sign-in is locked: greyed, a padlock, a plank and a click that ask for the sign-in, unlocked once it gets in", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const asked = [];
  await page.route("http://garden.test/vibegarden/mend/*", async (route) => {
    const r = route.request(), cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, x-vibegarden-mend" };
    if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    asked.push({ action: r.url().split("/").pop(), body: JSON.parse(r.postData()) });
    await route.fulfill({ status: 202, contentType: "application/json", headers: cors, body: '{"ok":true}' });
  });
  const live = { mend: { url: "http://garden.test/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" } };
  const graph = sampleGraph({ roles: ["guest", "member", "admin"], needs: { admin: "none" } });
  await page.setContent(renderHtml(graph, { testHooks: true, live }));
  await grown(page, { garden: true });
  const admin = page.locator('.sign.person[data-user="Admin"]');
  assert.deepEqual(await admin.evaluate((b) => [b.classList.contains("locked"), b.querySelector(".sign-state").textContent, b.getAttribute("aria-label"), b.title]), [true, "Sign in", "Admin: sign in to see the app as Admin", "Sign in to see the app as Admin"]);
  assert.deepEqual(await page.evaluate(() => vibegardenTest.garden.people.map((p) => [p.user, p.locked])), [["Visitor", false], ["Member", false], ["Admin", true]]);
  // Its one ask stands over the padlock, alone
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll(".tape")].map((b) => [b.dataset.role, b.hidden])), [["admin", false]]);
  // A click on its plank asks for the sign-in and stays out of its view
  await admin.click();
  for (let i = 0; i < 50 && !asked.length; i++) await page.waitForTimeout(20);
  assert.equal(asked[0]?.action, "signin");
  assert.equal(asked[0]?.body.who, "admin");
  const asked0 = asked[0].body.path;
  assert.deepEqual(await page.evaluate(() => [vibegardenTest.gardenView, vibegardenTest.role !== "admin", vibegardenTest.garden.people.find((p) => p.user === "Admin").shakeT0 > 0]), [true, true, true], "the padlock shakes; everyone stays in view");
  // Signed in: the person unlocks and, having been asked, their view opens
  await page.evaluate(({ g, path }) => vibegardenTest.receive({ graph: g, mend: { who: "admin", path, state: "done", opens: true, message: null } }), { g: sampleGraph({ roles: ["guest", "member", "admin"] }), path: asked0 });
  await page.waitForFunction(() => !vibegardenTest.garden.people.find((p) => p.user === "Admin").locked, null, { timeout: 3000 });
  assert.equal(await admin.evaluate((b) => b.classList.contains("locked")), false);
  assert.equal(await page.locator(".tape").count(), 0, "no ask once it is signed in");
  await page.waitForFunction(() => vibegardenTest.role === "admin" && !vibegardenTest.gardenView, null, { timeout: 3000 });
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
  assert.equal(await page.locator("#home").textContent(), "Visitor · Signed out");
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
  // the tree, the address names its journey
  await page.locator("#home").click();
  await modeIs(page, "tree");
  assert.equal(await page.evaluate(() => location.hash), "#tree=member");
  await pick(page, "Blog");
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
    for (const how of ["replaceState", "pushState"]) {
      const was = history[how];
      history[how] = function (...a) { window.__addresses.push(String(a[2])); return was.apply(this, a); };
    }
  });
  await page.evaluate((id) => { location.hash = "open=" + encodeURIComponent(id); }, "p:guest:/pricing");
  await modeIs(page, "replay");
  assert.equal(await page.locator("#replayTitle").textContent(), "Pricing");
  await page.waitForTimeout(50);
  assert.deepEqual((await page.evaluate(() => window.__addresses)).filter((a) => !a.includes("#open=")), []);
  assert.deepEqual(errors, []);
});

test("search shows the way up from the ground to each page it finds, in a person's view and round the tree in everyone's", async (t) => {
  const graph = sampleGraph({ roles: ["guest", "member", "owner"] });
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page, { garden: true });
  // The pages the one tree, as drawn, finds a way up to, by the view open
  const found = () => page.evaluate(() => {
    const T = vibegardenTest;
    return { [T.role]: T.model.branches.filter((n) => T.findOf(n.page)?.a > 0).map((n) => n.page.path).sort() };
  });
  // Worked out as each tree is drawn: given a few frames, on a slow machine too
  const settle = async (want, pick = (f) => f) => {
    for (let i = 0; i < 40 && JSON.stringify(pick(await found())) !== JSON.stringify(want); i++) await page.waitForTimeout(50);
    assert.deepEqual(pick(await found()), want);
  };
  await fillSearch(page, "pric");
  const want = ["/pricing", "/pricing/enterprise"];
  await settle(want, (f) => Object.values(f)[0]);
  // Inside a tree, its own found pages show theirs
  await page.locator("#search").fill("");
  await page.evaluate(() => vibegardenTest.enterTree("member"));
  await page.waitForFunction(() => !vibegardenTest.gardenView, null, { timeout: 3000 });
  await fillSearch(page, "enterprise");
  await settle(["/pricing/enterprise"], (f) => f.member);
  // An empty field takes every way away
  await page.locator("#search").fill("");
  await settle([], (f) => f.member);
  assert.deepEqual(errors, []);
});

test("where you are: in a person's view the way out to everyone is at the top left; over an open page the house goes to everyone and the journey back to its view; with one journey the house goes back to the tree", async (t) => {
  // Member with one state, so the trail names it in words alone
  const graph = sampleGraph({ roles: ["guest", "member"] });
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page, { garden: true });
  const view = () => page.locator(".app").getAttribute("data-view");
  const trail = page.locator("#trail");
  // Round the tree there is nowhere further out
  assert.equal(await trail.isVisible(), false);
  await page.locator('.sign.person[aria-label="Member · Signed in: see the app as Member"]').click();
  await page.waitForFunction(() => document.querySelector(".app").dataset.view === "tree", null, { timeout: 3000 });
  await trail.waitFor({ state: "visible" });
  assert.equal(await trail.getAttribute("aria-label"), "Where you are");
  assert.equal(await trail.locator('[aria-current="page"]').textContent(), "Member · Signed in");
  // The search keeps clear of it
  const [crumbs, find] = await Promise.all([trail.boundingBox(), page.locator(".search-box").boundingBox()]);
  assert.ok(find.x >= crumbs.x + crumbs.width, "the search field starts after the trail");
  await trail.getByRole("button", { name: "Everyone" }).click();
  await page.waitForFunction(() => document.querySelector(".app").dataset.view === "garden", null, { timeout: 3000 });
  await trail.waitFor({ state: "hidden" });
  // Over an open page: the house, the journey, the page
  await page.locator('.sign.person[aria-label="Member · Signed in: see the app as Member"]').click();
  await page.waitForFunction(() => document.querySelector(".app").dataset.view === "tree", null, { timeout: 3000 });
  await openPage(page, "Pricing");
  const where = page.locator("#where");
  assert.equal(await where.locator("#home").textContent(), "Member · Signed in");
  assert.equal(await where.locator("#replayTitle").getAttribute("aria-current"), "page");
  await where.locator("#home").click();
  await modeIs(page, "tree");
  assert.equal(await view(), "tree");
  await openPage(page, "Pricing");
  await where.getByRole("button", { name: "Everyone" }).click();
  await modeIs(page, "tree");
  await page.waitForFunction(() => document.querySelector(".app").dataset.view === "garden", null, { timeout: 3000 });
  // One journey: no garden, no trail on the tree, and the house goes back
  await page.setContent(renderHtml(sampleGraph({ roles: ["member"] }), { testHooks: true }));
  await grown(page);
  assert.equal(await trail.isVisible(), false);
  await openPage(page, "Pricing");
  assert.equal(await where.locator("#home").getAttribute("aria-label"), "Back to the sitemap");
  assert.equal(await where.getByRole("button", { name: "Everyone" }).count(), 0);
  await where.locator("#home").click();
  await modeIs(page, "tree");
  assert.deepEqual(errors, []);
});

test("Back and Forward move through the garden: into a person's view, a page, back to the view, out to everyone; a copied address opens the same place", async (t) => {
  const graph = sampleGraph({ roles: ["guest", "member", "owner"] });
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-back-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "index.html");
  await writeFile(file, renderHtml(graph, { testHooks: true }));
  const url = pathToFileURL(file).href;
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.goto(url);
  await grown(page, { garden: true });
  const where = () => page.evaluate(() => ({ hash: decodeURIComponent(location.hash), view: document.querySelector(".app").dataset.view, mode: document.querySelector(".app").dataset.mode, role: vibegardenTest.role }));
  const at = (want) => page.waitForFunction((w) => {
    const a = document.querySelector(".app").dataset;
    return decodeURIComponent(location.hash) === w.hash && a.view === w.view && a.mode === w.mode && (!w.role || vibegardenTest.role === w.role);
  }, want, { timeout: 3000 }).catch(async () => assert.deepEqual(await where(), want));
  const garden = { hash: "", view: "garden", mode: "tree" };
  const memberTree = { hash: "#tree=member", view: "tree", mode: "tree", role: "member" };
  const blog = { hash: "#open=p:member:/blog", view: "tree", mode: "replay", role: "member" };
  const steps = () => page.evaluate(() => history.length);
  await at(garden);
  const first = await steps();
  // Into Member's tree, a page on it, back to the tree, out to the garden:
  // a step each
  await page.locator('.sign.person[aria-label="Member · Signed in: see the app as Member"]').click();
  await at(memberTree);
  await pick(page, "Blog");
  await at(blog);
  await page.locator("#home").click();
  await at(memberTree);
  await page.keyboard.press("Escape");
  await at(garden);
  assert.equal(await steps(), first + 4);
  // Back retraces them, Forward goes again
  await page.goBack();
  await at(memberTree);
  await page.goBack();
  await at(blog);
  assert.equal(await page.locator("#replayTitle").textContent(), "Blog");
  await page.goBack();
  await at(memberTree);
  await page.goBack();
  await at(garden);
  await page.goForward();
  await at(memberTree);
  await page.goForward();
  await at(blog);
  // Another journey's page from an open page, and Back to the first
  await page.evaluate(() => { location.hash = "open=" + encodeURIComponent("p:guest:/pricing"); });
  await at({ hash: "#open=p:guest:/pricing", view: "tree", mode: "replay", role: "guest" });
  await page.goBack();
  await at(blog);
  // A copied address opens the same place, a tree as a page
  for (const [hash, place] of [["#tree=member", memberTree], [`#open=${encodeURIComponent("p:member:/blog")}`, blog]]) {
    await page.goto("about:blank");
    await page.goto(url + hash);
    await at(place);
  }
  // A journey the garden doesn't have leaves the garden as it opened
  await page.goto("about:blank");
  await page.goto(`${url}#tree=nobody`);
  await grown(page, { garden: true });
  assert.equal(await page.locator(".app").getAttribute("data-view"), "garden");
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

  // The dock holds the way out to everyone; a page picked in search opens over the tree
  await page.locator(".toggles").getByRole("button", { name: "Everyone" }).waitFor();
  await search.tap();
  await search.fill("blog");
  await page.locator("#results").getByRole("option").filter({ hasText: "Blog" }).first().tap();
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

// ---------- Nodes -------------------------------------------------------------------------------
// Spec: docs/specs/2026-12-13-tree-nodes-design.md
test("a page is found by its node: hovered, clicked and focused there, never on the bare wood", async (t) => {
  const browser = await launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const grounded = sampleGraph();
  for (const n of grounded.nodes) n.broken = null;
  await page.setContent(renderHtml(grounded, { testHooks: true }));
  await grown(page);
  // A page's node, and a point on its own wood, in stage and page coordinates
  await page.evaluate(() => {
    const r = document.getElementById("stage").getBoundingClientRect();
    window.nodeAtPage = (n) => { const p = vibegardenTest.nodeOnScreen(n); return { x: p.x, y: p.y, px: p.x + r.left, py: p.y + r.top }; };
    window.woodAt = (s, t) => {
      const u = 1 - t, x = u ** 3 * s.from.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t ** 3 * s.to.x, y = u ** 3 * s.from.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t ** 3 * s.to.y;
      const p = vibegardenTest.toScreen(x, y);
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

  // Each node is its page's, at its centre and a little off it; the bare
  // wood well clear of every node, and the sky, are no page
  const hits = await page.evaluate(() => {
    const T = vibegardenTest, B = T.model.branches, bad = [];
    const nearest = (x, y, but) => Math.min(...B.filter((o) => o !== but).map((o) => { const q = nodeAtPage(o); return Math.hypot(q.x - x, q.y - y); }));
    let off = 0, bare = 0;
    for (const n of B) {
      const p = nodeAtPage(n);
      if (T.nodeAt(p.x, p.y) !== n) bad.push(`${n.page.label} at its centre`);
      // 10 px off, on the side away from its nearest neighbour
      for (const [dx, dy] of [[10, 0], [-10, 0], [0, 10], [0, -10]]) {
        if (nearest(p.x + dx, p.y + dy, n) < 14) continue;
        off++;
        if (T.nodeAt(p.x + dx, p.y + dy) !== n) bad.push(`${n.page.label} 10 px off`);
      }
      const w = woodAt(n.segment, 0.5);
      if (nearest(w.x, w.y, null) > 24) { bare++; if (T.nodeAt(w.x, w.y) !== null) bad.push(`${n.page.label}'s bare wood`); }
    }
    return { bad, off, bare, sky: T.nodeAt(4, 4) };
  });
  assert.deepEqual(hits.bad, [], "each node is its own page's");
  assert.ok(hits.off > 0 && hits.bare > 0, `nodes were tried off centre (${hits.off}) and bare wood away from them (${hits.bare})`);
  assert.equal(hits.sky, null, "empty sky is no page");

  // Hovering a node lights its page and shows its label
  const dash = await page.evaluate(() => { const n = vibegardenTest.model.branches.find((b) => b.page.label === "Dashboard"); return { ...nodeAtPage(n), wood: woodAt(n.segment, 0.5), id: n.page.id }; });
  await page.mouse.move(dash.px + 3, dash.py - 2);
  await page.waitForFunction((id) => document.getElementById("stage").dataset.section === id, dash.id, { timeout: 2000 });
  assert.equal(await page.locator("#stage").evaluate((s) => getComputedStyle(s).cursor), "pointer");
  assert.ok(await page.locator('.pt[aria-label^="Dashboard,"]').evaluate((b) => b.classList.contains("hot")));
  // The rest of the tree mutes: other pages' shown labels fade, its own stays
  const labelOpacity = (sel) => page.locator(sel).evaluateAll((els) => els.map((e) => +getComputedStyle(e.querySelector(".tag")).opacity));
  await page.waitForTimeout(300);
  const others = await labelOpacity(".pt:not(.quiet):not(.hot)");
  assert.ok(others.length > 0 && others.every((o) => o < 0.5), `other labels mute (${others})`);
  assert.deepEqual(await labelOpacity(".pt.hot"), [1]);
  // A drag that starts on a node pans and opens nothing
  const before = await page.evaluate(() => ({ ...vibegardenTest.cam }));
  await page.mouse.down();
  await page.mouse.move(dash.px + 80, dash.py + 30, { steps: 6 });
  await page.mouse.up();
  const after = await page.evaluate(() => ({ ...vibegardenTest.cam }));
  assert.ok(after.x !== before.x || after.y !== before.y, "the drag moved the camera");
  assert.equal(await page.locator(".app").getAttribute("data-mode"), "tree", "the drag opened no page");
  // In a garden, f fits the whole garden; back into the tree, fitted
  await page.keyboard.press("f");
  await page.waitForFunction(() => vibegardenTest.gardenView, null, { timeout: 2000 });
  // The garden view doesn't zoom: the wheel, either way, leaves the camera
  await page.waitForTimeout(800);
  const atGarden = await page.evaluate(() => ({ ...vibegardenTest.cam }));
  const gbox = await page.locator("#stage").boundingBox();
  await page.mouse.move(gbox.x + gbox.width / 2, gbox.y + gbox.height / 2);
  await page.mouse.wheel(0, -240);
  await page.mouse.wheel(0, 240);
  await page.waitForTimeout(300);
  assert.deepEqual(await page.evaluate(() => ({ ...vibegardenTest.cam })), atGarden, "the wheel doesn't zoom the garden view");
  assert.equal(await page.evaluate(() => vibegardenTest.gardenView), true, "the wheel doesn't leave the garden view");
  await intoTree(page);
  await page.waitForTimeout(300);
  // Leaving the node unmutes the labels
  await page.mouse.move(4, 4);
  await page.waitForTimeout(300);
  assert.ok((await labelOpacity(".pt:not(.quiet)")).every((o) => o === 1), "labels unmute off the node");

  // Of the two nodes nearest each other, each still opens its own page from
  // a click on it; the lit one holds between them, short of the other's
  // centre
  const pair = await page.evaluate(() => {
    const T = vibegardenTest, B = T.model.branches, free = (p) => document.elementFromPoint(p.px, p.py)?.id === "tree";
    // The two nearest each other for the hold, which is geometry alone; the
    // two nearest with no label over them for the clicks
    let best = null, near = null;
    for (const a of B) for (const b of B) {
      if (a === b) continue;
      const p = nodeAtPage(a), q = nodeAtPage(b), d = Math.hypot(p.x - q.x, p.y - q.y);
      if (!near || d < near.d) near = { a, b, p, q, d };
      if (free(p) && free(q) && (!best || d < best.d)) best = { a, b, p, q, d };
    }
    const m = { x: (near.p.x + near.q.x) / 2, y: (near.p.y + near.q.y) / 2 };
    return { ...best.p, label: best.a.page.label, d: Math.round(best.d), near: Math.round(near.d), heldA: T.nodeAt(m.x, m.y, near.a) === near.a, heldB: T.nodeAt(m.x, m.y, near.b) === near.b, deep: T.nodeAt(best.q.x, best.q.y, best.a) === best.b };
  });
  assert.ok(pair.d < 40, `two close nodes were found (${pair.near} px, ${pair.d} px with no label over them)`);
  // Halfway is in reach of both only for nodes under twice NODE_HIT apart
  if (pair.near <= 26) assert.ok(pair.heldA && pair.heldB, "the lit node holds halfway to its neighbour");
  assert.ok(pair.deep, "on another node's centre, that node wins");
  await page.mouse.click(pair.px, pair.py);
  await page.waitForFunction((t) => document.querySelector("#detail h2")?.textContent === t, pair.label, { timeout: 3000 });
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "tree" && !document.getElementById("stage").inert, null, { timeout: 3000 });
  // A click on the bare wood opens nothing (a sapling by the trunk, a button
  // as a whole, aside)
  if (hits.bare) {
    const wood = await page.evaluate(() => {
      const B = vibegardenTest.model.branches;
      for (const n of B) {
        const w = woodAt(n.segment, 0.5);
        if (Math.min(...B.map((o) => { const q = nodeAtPage(o); return Math.hypot(q.x - w.x, q.y - w.y); })) > 24 && document.elementFromPoint(w.px, w.py)?.id === "tree" && !vibegardenTest.saplingHit(w.x, w.y)) return w;
      }
      return null;
    });
    if (wood) {
      await page.mouse.click(wood.px, wood.py);
      await page.waitForTimeout(400);
      assert.equal(await page.locator(".app").getAttribute("data-mode"), "tree", "a click on bare wood opens nothing");
    }
  }

  // Tab walks the pages; the focused one is named for screen readers
  await page.locator(".pt").first().focus();
  await page.keyboard.press("Tab");
  const focused = await page.evaluate(() => ({ pt: document.activeElement.classList.contains("pt"), label: document.activeElement.getAttribute("aria-label") }));
  assert.ok(focused.pt, "Tab moves to the next page");
  assert.match(focused.label, /^[^,]+, \/\S*/);
  // On a small window every node is still its page's at its centre
  await page.setViewportSize({ width: 720, height: 480 });
  await page.keyboard.press("f");
  await page.waitForTimeout(1000);
  const small = await page.evaluate(() => vibegardenTest.model.branches.filter((n) => { const p = nodeAtPage(n); return vibegardenTest.nodeAt(p.x, p.y) !== n; }).map((n) => n.page.label));
  assert.deepEqual(small, [], "each node is its own page's on a small window");
  assert.deepEqual(errors, []);
});

// Every label sits in the same place against its node: level with it, its
// box a fixed way from the node's centre, to the right or the left, and
// covers no other page's node
test("each label sits level with its node, beside it, over no other node", async (t) => {
  const { page, errors } = await newPage(t);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true }));
  await grown(page);
  await page.waitForTimeout(500);
  const labels = await page.evaluate(() => {
    const T = vibegardenTest, s = document.getElementById("stage").getBoundingClientRect();
    const nodes = T.model.branches.map((n) => { const p = T.nodeOnScreen(n); return { n, x: p.x + s.left, y: p.y + s.top }; });
    return nodes.filter(({ n }) => !n.el.classList.contains("quiet")).map(({ n, x, y }) => {
      const r = n.el.querySelector(".tag").getBoundingClientRect(), left = n.el.classList.contains("left");
      return {
        label: n.page.label,
        level: Math.abs((r.top + r.bottom) / 2 - y),
        gap: left ? x - r.right : r.left - x,
        covers: nodes.filter((o) => o.n !== n && o.x > r.left - 2 && o.x < r.right + 2 && o.y > r.top - 2 && o.y < r.bottom + 2).map((o) => o.n.page.label),
      };
    });
  });
  const total = await page.locator(".pt").count();
  assert.ok(labels.length >= total * 0.75, `most labels show at rest (${labels.length} of ${total})`);
  for (const l of labels) {
    assert.ok(l.level < 1.5, `${l.label} is level with its node (${l.level.toFixed(1)} px off)`);
    assert.ok(Math.abs(l.gap - 10) < 1.5, `${l.label} starts 10 px from its node (${l.gap.toFixed(1)})`);
    assert.deepEqual(l.covers, [], `${l.label} covers no other node`);
  }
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

// Spec: docs/specs/2026-12-14-one-tree-design.md
test("changing view moves the leaves with the wood: a page in leaf stays in leaf, with no outlines, and its leaves change at most once, halfway", async (t) => {
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true }));
  await grown(page, { garden: true });
  // Once the leaves have swept up the tree
  await page.waitForFunction(() => vibegardenTest.model.branches.filter((n) => !n.page.absent && n.page.evidence?.some((e) => e.screenshot)).every((n) => vibegardenTest.leafGrowth(n.page.id) === 1), null, { timeout: 8000 });
  // Into a person's view for the first time: their pages have ids of their
  // own, and none starts bare or grows in behind outlines
  const seen = await page.evaluate(async () => {
    const T = vibegardenTest;
    const before = new Set(T.model.branches.filter((n) => T.leafGrowth(n.page.id) === 1).map((n) => n.page.path));
    T.choosePerson(T.garden.people.find((p) => !p.roles.includes(T.role) && !p.locked));
    const pictured = (n) => before.has(n.page.path) && n.page.evidence?.some((e) => e.screenshot);
    const crowns = [0.05, 0.2, 0.45, 0.55, 0.8, 0.95].map((e) => T.crownsAt(e));
    let bare = 0, lead = 0;
    const t0 = performance.now();
    await new Promise((done) => { const f = () => {
      for (const n of T.model.branches) if (pictured(n)) { if (T.leafGrowth(n.page.id) < 1) bare++; if (T.leafLead(n.page.id)) lead++; }
      performance.now() - t0 < 1500 ? requestAnimationFrame(f) : done(); }; requestAnimationFrame(f); });
    return { bare, lead, crowns, kept: T.model.branches.filter(pictured).length };
  });
  assert.ok(seen.kept > 3, `pages in leaf in both views: ${seen.kept}`);
  assert.equal(seen.bare, 0, "a page pictured in both views keeps its leaves");
  assert.equal(seen.lead, 0, "no outlines ahead of the green on a change of view");
  // Each page's leaves, their greens and sides, are the same on every frame
  // of each half of the move
  const [a, b, c, d, e, f] = seen.crowns;
  assert.ok(a && Object.keys(a).length, "the move has frames");
  for (const path of Object.keys(a)) if (path in b && path in c) assert.ok(a[path] === b[path] && b[path] === c[path], `${path}: unchanged in the first half`);
  for (const path of Object.keys(f)) if (path in d && path in e) assert.ok(d[path] === e[path] && e[path] === f[path], `${path}: unchanged in the second half`);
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

test("a page the garden couldn't open falls to the ground, a page no link leads to grows as a sapling by the trunk, each with a card", async (t) => {
  const { page, errors } = await newPage(t);
  const graph = sampleGraph({ roles: ["member"] });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  const ground = await page.evaluate(() => {
    const m = vibegardenTest.model, under = (f) => { const q = [f]; for (let i = 0; i < q.length; i++) q.push(...q[i].kids); return q; };
    const fallen = m.ground.filter((f) => f.lie.kind === "fallen"), young = m.ground.filter((f) => f.lie.kind === "sapling");
    const down = fallen.flatMap(under), fork = m.root.pos.y, near = Math.min(...fallen.map((f) => Math.abs(f.lie.foot.x)));
    return {
      fallen: fallen.map((f) => f.page.path).sort(), down: down.map((n) => n.page.path).sort(), young: young.map((f) => f.page.path),
      low: down.every((n) => n.pos.y < fork && n.from.y < fork), clear: down.every((n) => Math.abs(n.pos.x) > m.root.r * 2),
      // Upright on the bed round the trunk, nearer it than anything fallen, under the crown
      standing: young.every((f) => { const d = Math.hypot(f.lie.foot.x, f.lie.foot.y * 2); return f.pos.y > f.from.y && d > m.bed.centre && d < m.bed.outer && m.bed.outer < near && f.lie.box.y1 < fork * 1.4; }),
      // Its own young tree drawn small: every page where that tree has it
      small: young.every((f) => { const S = f.lie.tree, k = f.lie.scale; return S.root.page.id === f.page.id && k < 1 && [...S.info].every(([id, s]) => { const n = m.info.get(id); return Math.abs(n.pos.x - (f.lie.foot.x + s.pos.x * k)) < 1e-6 && Math.abs(n.pos.y - (f.lie.foot.y + s.pos.y * k)) < 1e-6 && Math.abs(n.r - s.r * k) < 1e-6; }); }),
      tied: m.ground.every((f) => f.lie.at && f.lie.foot === f.from),
      // The way from the ground to each page on it, by first page
      ways: m.ground.flatMap(under).map((n) => vibegardenTest.chainOf(n.page).map((k) => k.page.path)),
      redirect: m.pages.some((p) => p.path === "/onboarding") && !down.some((n) => n.page.path === "/onboarding") && !young.flatMap(under).some((n) => n.page.path === "/onboarding"),
    };
  });
  assert.deepEqual(ground.fallen, ["/dashboard/billing", "/dashboard/projects/:id/runs/:run", "/legal/terms"], "each branch that broke off, by its first page");
  assert.deepEqual(ground.down, ["/dashboard/billing", "/dashboard/billing/invoices", "/dashboard/projects/:id/runs/:run", "/legal/terms"], "with everything under it");
  assert.ok(ground.redirect, "a redirect anywhere but a sign-in is the app as built: it stays on the tree");
  assert.ok(ground.ways.every((w) => w[0] !== "/" && ["/dashboard/billing", "/dashboard/projects/:id/runs/:run", "/legal/terms", "/changelog"].includes(w[0])), "a page on the ground is reached from its own foot, never up the trunk");
  assert.deepEqual(ground.ways.find((w) => w.at(-1) === "/dashboard/billing/invoices"), ["/dashboard/billing", "/dashboard/billing/invoices"]);
  assert.ok(ground.low, "lying on the ground, below the crown");
  assert.ok(ground.clear, "beside the trunk, not in it");
  assert.deepEqual(ground.young, ["/changelog"], "pictured, but nothing links to it");
  assert.ok(ground.standing, "a sapling stands upright on the bed round the trunk, nearer than anything fallen, under the crown");
  assert.ok(ground.small, "drawn as its own young tree, smaller");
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
  // A page on a sapling: no link to it; without agents, what to ask for
  await page.locator('.pt[aria-label^="Changelog,"]').focus();
  await page.waitForFunction(() => document.querySelector(".mend.on")?.getAttribute("aria-label") === "Changelog: no link here yet", null, { timeout: 3000 });
  assert.equal(await card.locator(".mend-note").textContent(), "Opens only by its address");
  assert.equal(await card.locator(".mend-next").textContent(), "No pictured page links here yet. Ask your agent for a page that does.");
  assert.deepEqual(errors, []);
});

test("in a garden the pieces on the ground are round the trunk, to its sides and in front of it, not in a row", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  // Member's two states, so the gates a visitor meets don't hold Billing up
  await page.setContent(renderHtml(sampleGraph({ roles: ["member", "owner"] }), { testHooks: true }));
  await grown(page, { garden: true });
  await page.evaluate(() => vibegardenTest.enterTree("member"));
  await page.waitForFunction(() => vibegardenTest.role === "member", null, { timeout: 3000 });
  const ground = await page.evaluate(() => {
    const m = vibegardenTest.model, under = (f) => { const q = [f]; for (let i = 0; i < q.length; i++) q.push(...q[i].kids); return q; };
    const fallen = m.ground.filter((f) => f.lie.kind === "fallen"), young = m.ground.filter((f) => f.lie.kind === "sapling");
    // How far from the trunk a place on the lawn is: its depth is drawn at half its width
    const rests = m.ground.map((f) => f.lie.rest), far = (p) => Math.hypot(p.x, p.y * 2);
    return {
      fallen: fallen.length, young: young.length, rested: rests.every(Boolean),
      feet: m.ground.every((f) => Math.abs(f.from.x - f.lie.rest.x) < 0.01),
      clear: rests.every((p) => far(p) > m.root.r * 2),
      front: rests.filter((p) => p.y < 0).length,
      apart: new Set(rests.map((p) => `${Math.sign(p.x)}:${Math.round(p.y)}`)).size,
      sides: [rests.some((p) => p.x < 0), rests.some((p) => p.x > 0)],
      outwards: fallen.every((f) => under(f).every((n) => far({ x: n.pos.x, y: n.pos.y - f.r * 0.5 }) > far(f.lie.rest))),
      // In front of the trunk, upright, nearer it than anything fallen
      standing: young.every((f) => f.lie.rest.y < 0 && f.pos.y > f.from.y && fallen.every((g) => far(f.lie.rest) < far(g.lie.rest))),
      low: m.low <= Math.min(...rests.map((p) => p.y)) && m.low < 0,
    };
  });
  assert.deepEqual([ground.fallen, ground.young], [3, 1]);
  assert.ok(ground.rested && ground.feet, "each piece rests at a place of its own on the lawn, its foot there");
  assert.ok(ground.clear, "clear of the trunk");
  assert.ok(ground.front >= 2, "some in front of the trunk's foot");
  assert.equal(ground.apart, 4, "no two on one side at one depth: not a row");
  assert.deepEqual(ground.sides, [true, true], "on both sides of the trunk");
  assert.ok(ground.outwards, "a fallen piece points away from the trunk");
  assert.ok(ground.standing, "a sapling grows upright in front of the trunk, nearer it than anything fallen");
  assert.ok(ground.low, "the tree knows how far in front of its foot they reach, so its sign stands in front of them");
  // One tree alone stands on a horizon seen from the side: its fallen
  // pieces in a row along it, its saplings on the bed
  const alone = await newPage(t);
  await alone.page.setContent(renderHtml(sampleGraph({ roles: ["member"] }), { testHooks: true }));
  await grown(alone.page);
  assert.ok(await alone.page.evaluate(() => vibegardenTest.model.ground.every((f) => (f.lie.kind === "sapling") === !!f.lie.rest)), "one tree alone keeps its fallen pieces in a row");
  assert.deepEqual([...errors, ...alone.errors], []);
});

// Spec: docs/specs/2026-12-15-paved-nursery-design.md
// A sapling's young tree on screen, by its first page's path: the middle of
// its box, in page coordinates
const saplingAt = (page, path) => page.evaluate((path) => { const T = vibegardenTest, f = T.model.ground.find((g) => g.lie.kind === "sapling" && (!path || g.page.path === path)), b = f.lie.box; return T.toScreen((b.x0 + b.x1) / 2, (b.y0 * 0.3 + b.y1 * 0.7)); }, path);
// A point on a stone on screen, by its group's key, clear of the saplings
// standing over it
const stoneAt = (page, key) => page.evaluate((key) => {
  const T = vibegardenTest, bed = T.model.bed;
  for (const ring of bed.rings) for (const st of ring.stones) if (st.key === key) {
    for (let i = 1; i < 12; i++) for (const f of [0.5, 0.3, 0.7]) {
      const a = st.a0 + ((st.a1 - st.a0) * i) / 12 - T.bedA, r = ring.r0 + (ring.r1 - ring.r0) * f, p = T.toScreen(Math.sin(a) * r, -Math.cos(a) * r * 0.5);
      if (T.bedHit(p.x, p.y) === key && !T.saplingHit(p.x, p.y)) return p;
    }
  }
  return null;
}, key);
// The stone open (key) or none (null), with the move over
const bedIs = (page, key) => page.waitForFunction((key) => (vibegardenTest.bedOpen?.key ?? null) === key && !vibegardenTest.bedMoving, key, { timeout: 5000 });

test("saplings are grouped by kind: sign-in pages together, legal ones together, then by the first part of the path, never more than eight", async (t) => {
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(sampleGraph({ roles: ["member"] }), { testHooks: true }));
  const groups = await page.evaluate(() => {
    const G = vibegardenTest.nurseryGroups;
    return {
      kinds: G(["/forgot-password", "/account/reset-password", "/privacy", "/terms", "/changelog", "/changelog-2024", "/faq", "/auth/callback", "/404", "/status"]),
      again: JSON.stringify(G(["/status", "/faq", "/privacy", "/login"])) === JSON.stringify(G(["/login", "/privacy", "/faq", "/status"])),
      many: G(["/login", "/terms", ...Array.from({ length: 9 }, (_, i) => `/p${i}`), "/p3/more", "/p5/a", "/p5/b"]),
    };
  });
  assert.deepEqual(groups.kinds.map((g) => [g.name, g.paths]), [
    ["Sign-in", ["/account/reset-password", "/auth/callback", "/forgot-password"]],
    ["Legal", ["/privacy", "/terms"]],
    ["Help", ["/faq"]],
    ["Errors", ["/404"]],
    ["Changelog", ["/changelog"]],
    ["Changelog 2024", ["/changelog-2024"]],
    ["Status", ["/status"]],
  ], "a kind by any part of the path, whole or before a dash, the first kind winning; the rest by their first part, named as that page is");
  assert.ok(groups.again, "the same pages, the same groups in the same order");
  assert.equal(groups.many.length, 8, "never more than eight");
  assert.deepEqual(groups.many.slice(0, 2).map((g) => g.name), ["Sign-in", "Legal"], "kinds are kept before a path's group of the same size");
  assert.equal(groups.many.at(-1).name, "Other pages");
  assert.deepEqual(groups.many.filter((g) => /^P\d/.test(g.name)).map((g) => g.name), ["P0", "P1", "P2", "P3", "P5"], "the bigger of the rest keep a stone of their own");
  assert.deepEqual(groups.many.at(-1).paths, ["/p4", "/p6", "/p7", "/p8"], "the smallest go to the stone of other pages");
  assert.deepEqual(errors, []);
});

test("saplings stand on a paved bed round the trunk, a stone for each kind; a click on one turns it to the front, grows its saplings and labels them; Esc, f, a wheel and the trail go back", async (t) => {
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(withNursery(sampleGraph({ roles: ["member", "owner"] })), { testHooks: true }));
  await grown(page, { garden: true });
  // Round everyone the bed is drawn, and quiet
  const quiet = await page.evaluate(() => ({ bed: !!vibegardenTest.model.bed, hit: vibegardenTest.bedHit(innerWidth / 2, innerHeight / 2), stones: document.getElementById("stones").children.length }));
  assert.deepEqual(quiet, { bed: true, hit: null, stones: 0 });
  await page.evaluate(() => vibegardenTest.enterTree("member"));
  await page.waitForFunction(() => { const c = vibegardenTest.cam, f = vibegardenTest.fitView(); return !vibegardenTest.gardenView && Math.abs(c.k - f.k) < 1e-3; }, null, { timeout: 4000 });
  const bed = await page.evaluate(() => {
    const m = vibegardenTest.model, young = m.ground.filter((f) => f.lie.kind === "sapling"), far = (p) => Math.hypot(p.x, p.y * 2);
    const stones = m.bed.rings.flatMap((r) => r.stones.map((s) => ({ ...s, r0: r.r0, r1: r.r1 })));
    // Every stone holds saplings, and none overlaps another round its ring
    const held = stones.every((s) => s.key && young.some((f) => f.lie.bed.group === s.key));
    const apart = m.bed.rings.every((r) => r.stones.reduce((s, st) => s + st.a1 - st.a0, 0) <= Math.PI * 2 + 1e-6) && m.bed.pad > 0;
    return {
      groups: m.bed.groups.map((g) => [g.name, g.ids.map((id) => m.info.get(id).page.path).sort()]),
      wide: stones.every((s) => s.a1 - s.a0 >= (40 * Math.PI) / 180 - 1e-9), held, apart,
      onStone: young.every((f) => { const s = stones.find((x) => x.key === f.lie.bed.group), d = far(f.lie.foot); return d >= s.r0 && d <= s.r1; }),
      upright: young.every((f) => f.pos.y > f.from.y),
      inside: m.bed.outer < vibegardenTest.garden.R,
      fallen: m.ground.filter((f) => f.lie.kind === "fallen").every((f) => far(f.lie.rest) > m.bed.outer),
      first: [...stones].filter((s) => s.key).sort((a, b) => Math.abs(a.a0 + a.a1) - Math.abs(b.a0 + b.a1))[0].key,
    };
  });
  assert.deepEqual(bed.groups, [["Sign-in", ["/forgot-password", "/reset-password", "/verify-email"]], ["Legal", ["/cookies", "/privacy"]], ["Help", ["/faq"]], ["Changelog", ["/changelog"]], ["Status", ["/status"]]]);
  assert.ok(bed.wide, "every stone at least 40° round the trunk");
  assert.ok(bed.held && bed.apart, "a stone only where saplings stand, with grass round it");
  assert.ok(bed.onStone && bed.upright, "each sapling upright on its own stone");
  assert.ok(bed.inside, "the bed inside the people's ring");
  assert.ok(bed.fallen, "fallen pieces beyond the bed");
  assert.equal(bed.first, "kind:Sign-in", "the first group's stone in front");
  // A stone is a button, after the pages, its words on focus
  const stone = page.locator('.stone[data-key="kind:Legal"]');
  assert.equal(await stone.getAttribute("aria-label"), "Legal, 2 pages no link reaches yet: see them up close");
  assert.equal(await stone.getAttribute("title"), "See them up close");
  assert.equal(await stone.locator(".stone-words").textContent(), "Legal · 2 pages");
  // The pointer on a stone lights it
  const legal = await stoneAt(page, "kind:Legal");
  await page.mouse.move(legal.x, legal.y);
  await page.waitForFunction(() => document.querySelector('.stone[data-key="kind:Legal"]').classList.contains("hot"), null, { timeout: 2000 });
  // A click: the bed and the lens turn it to the front, then its saplings grow
  const lens0 = await page.evaluate(() => vibegardenTest.lensA);
  await page.mouse.click(legal.x, legal.y);
  assert.equal(await page.evaluate(() => vibegardenTest.bedMoving), true, "on the way in nothing takes a click");
  await bedIs(page, "kind:Legal");
  const open = await page.evaluate((lens0) => {
    const T = vibegardenTest, m = T.model, o = T.bedOpen, young = m.ground.filter((f) => f.lie.kind === "sapling");
    const mine = young.filter((f) => f.lie.bed.group === o.key);
    return {
      front: Math.abs(o.a - T.bedA) < 1e-6, lens: Math.abs(T.lensA - lens0 - T.bedA) < 1e-6,
      grown: mine.every((f) => f.lie.scale > f.lie.bed.k * 1.5), others: young.filter((f) => f.lie.bed.group !== o.key).every((f) => Math.abs(f.lie.scale - f.lie.bed.k) < 1e-9),
      labels: [...document.querySelectorAll(".pt:not([hidden])")].map((b) => b.getAttribute("aria-label").split(",")[0]).sort(),
      shown: document.getElementById("points").classList.contains("shown"),
      label: document.getElementById("tree").getAttribute("aria-label"),
      trail: [...document.querySelectorAll("#trail > *")].map((e) => e.textContent).filter(Boolean),
      apart: mine.every((a) => mine.every((b) => a === b || a.lie.box.x1 <= b.lie.box.x0 || b.lie.box.x1 <= a.lie.box.x0)),
    };
  }, lens0);
  assert.ok(open.front, "the stone turned to the front");
  assert.ok(open.lens, "the lens turned with it");
  assert.ok(open.grown, "its saplings grown");
  assert.ok(open.others, "the rest stay small");
  assert.ok(open.apart, "side by side, none over another");
  assert.ok(open.shown, "their labels come once they have grown");
  assert.deepEqual(open.labels, ["Cookies", "Privacy"], "only its pages have labels; the tree's go");
  assert.equal(open.label, "Legal: 2 pages no link reaches yet: each page is a button");
  assert.deepEqual(open.trail, ["Everyone", "Member · Signed in", "Legal"]);
  // Its page opens as any page does; back from it is the open stone
  await page.locator('.pt[aria-label^="Privacy,"]').dispatchEvent("click");
  await heading(page, "Privacy");
  await modeIs(page, "replay");
  await page.keyboard.press("Escape");
  await modeIs(page, "tree");
  assert.equal(await page.evaluate(() => vibegardenTest.bedOpen?.key), "kind:Legal", "back from an open page is the open stone");
  // Esc goes back: the saplings shrink, the bed and the lens turn back
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("Escape");
  await bedIs(page, null);
  const back = await page.evaluate((lens0) => { const T = vibegardenTest, m = T.model; return { bedA: T.bedA, lens: Math.abs(T.lensA - lens0) < 1e-9, small: m.ground.filter((f) => f.lie.kind === "sapling").every((f) => Math.abs(f.lie.scale - f.lie.bed.k) < 1e-9), view: T.gardenView, fits: Math.abs(T.cam.k - T.fitView().k) < 1e-3 }; }, lens0);
  assert.deepEqual(back, { bedA: 0, lens: true, small: true, view: false, fits: true });
  // A sapling opens its stone too; f goes back
  const sapling = await saplingAt(page, "/status");
  await page.mouse.move(sapling.x, sapling.y);
  await page.waitForFunction(() => document.querySelector(".pt.hot")?.getAttribute("aria-label")?.startsWith("Status,"), null, { timeout: 2000 });
  await page.mouse.click(sapling.x, sapling.y);
  await bedIs(page, "path:status");
  await page.keyboard.press("f");
  await bedIs(page, null);
  // The keyboard: the stone's button; a wheel out goes back
  await stone.focus();
  await page.keyboard.press("Enter");
  await bedIs(page, "kind:Legal");
  await page.mouse.move(720, 450);
  await page.mouse.wheel(0, 300);
  await bedIs(page, null);
  // The trail's Everyone goes back to the tree and out to everyone
  await stone.dispatchEvent("click");
  await bedIs(page, "kind:Legal");
  await page.locator("#trail .crumb.up").first().click();
  await page.waitForFunction(() => vibegardenTest.gardenView && !vibegardenTest.bedOpen, null, { timeout: 6000 });
  // Another journey ends it at once
  await page.evaluate(() => vibegardenTest.enterTree("member"));
  await page.waitForFunction(() => !vibegardenTest.gardenView, null, { timeout: 4000 });
  await page.waitForTimeout(1200);
  await page.evaluate(() => vibegardenTest.openBed("kind:Legal"));
  await bedIs(page, "kind:Legal");
  await page.evaluate(() => vibegardenTest.setRole("owner"));
  assert.deepEqual(await page.evaluate(() => [vibegardenTest.bedOpen, vibegardenTest.bedA]), [null, 0]);
  assert.deepEqual(errors, []);
});

test("dozens of saplings fill the bed in no more than eight stones: smaller, clear of each other along their stone, under the crown's spread, quiet until the pointer is on one", async (t) => {
  // The sample's pages, and 30 more that no page links to
  const crowd = (roles) => {
    const graph = sampleGraph({ roles });
    for (const log of graph.nodes.filter((n) => n.path === "/changelog")) for (let i = 0; i < 30; i++) {
      const path = `/extra-${i}`;
      graph.nodes.push({ ...log, id: log.id.replace("/changelog", path), path, label: `Extra ${i}`, reach: null });
      if (i % 6 === 0) graph.nodes.push({ ...log, id: log.id.replace("/changelog", `${path}/more`), path: `${path}/more`, label: `More ${i}`, reach: null });
    }
    return graph;
  };
  const look = () => {
    const m = vibegardenTest.model, young = m.ground.filter((f) => f.lie.kind === "sapling");
    const tips = m.branches.filter((n) => n.parent && !n.lie && !young.some((f) => { for (let k = n; k; k = k.parent ? m.info.get(k.parent.id) : null) if (k === f) return true; return false; }));
    const spread = Math.max(...tips.map((n) => Math.abs(n.pos.x)));
    // Along its stone, no two saplings' young trees over each other
    const along = m.bed.groups.every((g) => {
      const fs = young.filter((f) => f.lie.bed.group === g.key).sort((a, b) => a.lie.bed.a - b.lie.bed.a);
      return fs.every((f, i) => !i || (f.lie.bed.a - fs[i - 1].lie.bed.a) * f.lie.bed.r >= ((f.lie.box.x1 - f.lie.box.x0) + (fs[i - 1].lie.box.x1 - fs[i - 1].lie.box.x0)) / 2 - 1e-6);
    });
    return {
      count: young.length, crowd: m.crowd, groups: m.bed.groups.length, other: m.bed.groups.at(-1).name, along,
      inside: m.bed.outer <= spread, smaller: young.map((f) => f.lie.scale), width: m.bounds.maxX - m.bounds.minX, tipsWidth: spread * 2,
      labels: [...document.querySelectorAll(".pt:not([hidden])")].filter((b) => /see it up close/.test(b.getAttribute("aria-label")) && !b.classList.contains("quiet")).length,
    };
  };
  for (const [roles, garden] of [[["member", "owner"], true], [["member"], false]]) {
    const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
    await page.setContent(renderHtml(crowd(roles), { testHooks: true }));
    await grown(page);
    const got = await page.evaluate(look);
    const where = garden ? "on a garden's lawn" : "on one tree";
    assert.equal(got.count, 31, where);
    assert.ok(got.crowd, `a crowd ${where}`);
    assert.equal(got.groups, 8, `eight stones ${where}`);
    assert.equal(got.other, "Other pages", where);
    assert.ok(got.along, `no two saplings over each other along a stone ${where}`);
    assert.ok(got.inside, `under the crown's spread ${where}`);
    assert.ok(got.smaller.every((k) => k < 0.25), `each drawn smaller ${where}`);
    assert.ok(got.width < got.tipsWidth * 1.6, `the tree keeps its size ${where} (${Math.round(got.width)} for a crown ${Math.round(got.tipsWidth)} wide)`);
    assert.equal(got.labels, 0, `no sapling's label at rest ${where}`);
    // The pointer on one names it, and a click opens its stone, at once
    // with reduced motion
    const front = await page.evaluate(() => vibegardenTest.model.ground.filter((g) => g.lie.kind === "sapling").sort((a, b) => a.lie.foot.y - b.lie.foot.y)[0].page.path);
    const at = await saplingAt(page, front);
    await page.mouse.move(at.x, at.y);
    await page.waitForFunction((p) => document.querySelector(".pt.hot")?.getAttribute("aria-label")?.split(", ")[1] === p, front, { timeout: 2000 });
    await page.mouse.click(at.x, at.y);
    const key = await page.evaluate((p) => vibegardenTest.model.ground.find((f) => f.page.path === p).lie.bed.group, front);
    await bedIs(page, key);
    assert.ok(await page.evaluate((p) => { const f = vibegardenTest.model.ground.find((g) => g.page.path === p); return f.lie.scale > f.lie.bed.k; }, front), "grown at once");
    assert.deepEqual(errors, []);
  }
});

test("a page still lit on the tree when a stone opens is let go", async (t) => {
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(withNursery(sampleGraph({ roles: ["member"] })), { testHooks: true }));
  await grown(page);
  const home = await page.evaluate(() => { const p = vibegardenTest.nodeOnScreen(vibegardenTest.model.root), r = document.getElementById("stage").getBoundingClientRect(); return { x: p.x + r.left, y: p.y + r.top }; });
  await page.mouse.move(home.x, home.y);
  await page.waitForFunction(() => (vibegardenTest.model.root.hov ?? 0) > 0.5, null, { timeout: 2000 });
  // Open while Home's light is still fading
  await page.evaluate(() => vibegardenTest.openBed("kind:Sign-in"));
  await bedIs(page, "kind:Sign-in");
  await page.evaluate(() => vibegardenTest.closeBed());
  await bedIs(page, null);
  assert.deepEqual(errors, []);
});

test("with one journey the bed lies round the trunk too, no furrows; a sapling with pages under it grows its branches, and a click off its saplings goes back", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const graph = sampleGraph({ roles: ["member"] });
  // A sapling with pages under it grows as a young tree with branches of its own
  const log = graph.nodes.find((n) => n.path === "/changelog" && n.role === "member");
  for (const p of ["/changelog/2024", "/changelog/2024/december", "/changelog/archive"]) graph.nodes.push({ ...log, id: log.id.replace("/changelog", p), path: p, label: p.split("/").pop(), reach: null });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  const before = await page.evaluate(() => { const m = vibegardenTest.model, f = m.ground.find((g) => g.lie.kind === "sapling"); return { pages: f.lie.tree.branches.length, hidden: [...document.querySelectorAll(".pt")].filter((b) => b.hidden).length, bed: !!m.bed, rest: !!f.lie.rest, fallen: m.ground.filter((g) => g.lie.kind === "fallen").every((g) => !g.lie.rest && Math.abs(g.lie.foot.x) > m.bed.outer) }; });
  assert.deepEqual(before, { pages: 4, hidden: 3, bed: true, rest: true, fallen: true }, "the sapling carries every page under its first, on the bed; the fallen lie on the horizon beyond it");
  const at = await saplingAt(page);
  await page.mouse.click(at.x, at.y);
  await bedIs(page, "path:changelog");
  const near = await page.evaluate(() => ({ labels: [...document.querySelectorAll(".pt")].filter((b) => !b.hidden).length, trail: document.getElementById("trail").classList.contains("on"), house: document.querySelector("#trail .crumb.up")?.getAttribute("aria-label"), here: document.querySelector("#trail .crumb.here")?.textContent }));
  assert.deepEqual(near, { labels: 4, trail: true, house: "Back to the sitemap", here: "Changelog" });
  // Off its saplings, the pale tree takes a click back
  const off = await page.evaluate(() => { for (let x = 20; x < innerWidth; x += 16) for (let y = 80; y < innerHeight - 80; y += 16) if (!vibegardenTest.onGrown(x, y) && !vibegardenTest.bedHit(x, y) && document.elementFromPoint(x, y)?.id === "tree") return { x, y }; return null; });
  await page.mouse.move(off.x, off.y);
  await page.waitForFunction(() => document.getElementById("stage").classList.contains("on-back"), null, { timeout: 2000 });
  await page.mouse.click(off.x, off.y);
  await bedIs(page, null);
  assert.equal(await page.evaluate(() => document.getElementById("trail").classList.contains("on")), false, "one journey's tree has no trail");
  // A live snapshot in which a page links to the open stone's sapling ends
  // it at once: planted on the tree
  await page.evaluate(() => vibegardenTest.openBed("path:changelog"));
  await bedIs(page, "path:changelog");
  const linked = structuredClone(graph);
  for (const n of linked.nodes) if (n.path?.startsWith("/changelog")) n.reach = { from: "/", via: "link" };
  await page.evaluate((g) => vibegardenTest.applyGraph(g), linked);
  await page.waitForFunction(() => !vibegardenTest.bedOpen && !vibegardenTest.model.bed, null, { timeout: 3000 });
  assert.deepEqual(errors, []);
});

test("the app's name and icon stand on a placard beside the trunk, clear of the people, their planks and the labels on the ground", async (t) => {
  // The placard's board on the screen, and whether two boxes meet
  const board = () => {
    const T = vibegardenTest, g = T.garden, m = T.model, k = T.cam.k;
    const s = T.placardShape(g ? g.h : Math.min(86, Math.max(40, m.root.pos.y * 0.9)));
    let foot, inside = null;
    let bed = null;
    if (g) { const at = T.placardSpot(), r = Math.hypot(at.x, at.y / 0.5); foot = T.toScreen(at.x, at.y); inside = r < g.R; bed = m.bed ? r - m.bed.outer : null; }
    else foot = T.toScreen(m.placard.side * (m.placard.inner + s.bw / 2), m.placard.y);
    return { x0: foot.x - (s.bw / 2) * k, x1: foot.x + (s.bw / 2) * k, y0: foot.y - (s.lift + s.bh) * k, y1: foot.y, text: s.text, icon: !!T.placardIcon, inside, bed };
  };
  const meets = (a, b) => a.x0 < b.right && b.left < a.x1 && a.y0 < b.bottom && b.top < a.y1;
  const four = sampleGraph({ roles: ["member", "guest", "admin", "staff"] });
  // With every page linked to, no bed takes the ground round the trunk
  const linked = { ...four, nodes: four.nodes.map((n) => (n.status === "observed" && !n.reach ? { ...n, reach: { from: "/", via: "link" } } : n)) };
  for (const [viewport, graph] of [[{ width: 1440, height: 900 }, linked], [{ width: 375, height: 812 }, linked], [{ width: 1440, height: 900 }, four]]) {
    const { page, errors } = await newPage(t, { viewport, reducedMotion: "reduce" });
    await page.setContent(renderHtml(graph, { testHooks: true }));
    await grown(page, { garden: true });
    await page.waitForFunction(() => vibegardenTest.placardIcon, null, { timeout: 3000 });
    const b = await page.evaluate(board), planks = await page.$$eval(".sign.person", (els) => els.map((e) => e.getBoundingClientRect().toJSON()));
    assert.equal(b.text, "sample-app", "the app's name, as the tab's title gives it");
    assert.ok(b.icon, "its icon, read from the code");
    assert.equal(planks.length, 4);
    assert.ok(planks.every((r) => !meets(b, r)), `clear of every plank at ${viewport.width} px`);
    // Beside the trunk, inside the ring; where the bed's saplings fill the
    // ground in front, past the bed, by the rim if need be
    if (graph === linked) assert.ok(b.inside, `beside the trunk, inside the ring, at ${viewport.width} px`);
    else assert.ok(b.bed > 0, `off the bed, at ${viewport.width} px`);
    assert.deepEqual(errors, []);
  }
  // One tree alone: beside the trunk, framed, and under no page's label
  const alone = await newPage(t, { reducedMotion: "reduce" });
  await alone.page.setContent(renderHtml(sampleGraph({ roles: ["member"] }), { testHooks: true }));
  await grown(alone.page);
  const one = await alone.page.evaluate(() => ({ placard: vibegardenTest.model.placard, b: vibegardenTest.model.bounds }));
  assert.ok(one.placard && one.placard.inner > 0, "it stands beside the trunk");
  assert.ok(one.placard.side > 0 ? one.b.maxX > one.placard.inner : one.b.minX < -one.placard.inner, "the tree's bounds take it in");
  const b = await alone.page.evaluate(board), labels = await alone.page.$$eval(".pt", (els) => els.filter((e) => e.style.opacity !== "0").map((e) => e.getBoundingClientRect().toJSON()));
  assert.ok(labels.length && labels.every((r) => !meets(b, r)), "under no page's label");
  assert.deepEqual(alone.errors, []);
});

// Spec: docs/specs/2026-12-14-own-shapes-design.md
test("each person's own tree keeps the whole tree's branches in the same order across, so a change of view never swings one to the other side", async (t) => {
  const base = sampleGraph({ roles: ["guest", "member"] });
  // Visitor lacks most of the dashboard, so its branches weigh otherwise
  const graph = { ...base, nodes: base.nodes.filter((n) => !(n.role === "guest" && n.path.startsWith("/dashboard/"))) };
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page, { garden: true });
  // The pages under Home, left to right across the tree
  const across = () => page.evaluate(() => [...vibegardenTest.model.info.values()].filter((n) => n.depth === 1 && !n.off).sort((x, y) => x.theta - y.theta).map((n) => n.page.path));
  const whole = await across();
  for (const name of ["guest", "member"]) {
    await page.evaluate((r) => vibegardenTest.enterTree(r), name);
    await page.waitForFunction((r) => vibegardenTest.role === r && !vibegardenTest.model.whole, name, { timeout: 3000 });
    const own = await across();
    const both = own.filter((x) => whole.includes(x));
    assert.ok(both.length > 4, name);
    assert.deepEqual(both, whole.filter((x) => both.includes(x)), `${name}'s branches in the whole tree's order`);
  }
  assert.deepEqual(errors, []);
});

test("an account's area is in its own journey's tree alone: Admin's pages aren't on Member's tree", async (t) => {
  const { page, errors } = await newPage(t);
  const base = sampleGraph({ roles: ["member", "admin"] });
  // As the engine builds it: Roles is an Admin's page, so Member's journey hasn't it
  const graph = { ...base, nodes: base.nodes.filter((n) => !(n.role === "member" && n.path === "/dashboard/team/roles")) };
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  // Member's own tree hasn't Roles at all
  const labels = () => page.evaluate(() => vibegardenTest.model.branches.filter((b) => !b.page.absent).map((b) => b.page.path));
  assert.equal(await page.evaluate(() => vibegardenTest.model.root.page.role), "member");
  assert.ok(!(await labels()).includes("/dashboard/team/roles"), "not on Member's tree");
  assert.equal(await page.locator('.pt[aria-label^="Roles,"]').count(), 0, "no label for it");
  await fillSearch(page, "roles");
  assert.equal(await page.locator("#results [role=option]").filter({ hasText: "Roles" }).count(), 0, "nor in its search");
  await fillSearch(page, "");
  await pickJourney(page, graph, "admin");
  await page.waitForFunction(() => vibegardenTest.model.root.page.role === "admin", null, { timeout: 3000 });
  assert.ok((await labels()).includes("/dashboard/team/roles"), "on Admin's tree");
  assert.deepEqual(errors, []);
});

test("this browser's own sign-in is handed over with no click for a journey that needs one, with no words, and turned back on from the tape", async (t) => {
  const { page, errors } = await newPage(t);
  const live = { mend: { url: "/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" }, take: { url: "/vibegarden/signin/", token: "tk", header: "x-vibegarden-take" } };
  const waiting = sampleGraph({ needs: { member: "none" } });
  const asked = [];
  // The garden at the app's own address, as after vibegarden init
  await page.route("http://garden.test/**", async (route) => {
    const r = route.request(), url = new URL(r.url());
    if (url.pathname === "/vibegarden/") return route.fulfill({ contentType: "text/html; charset=utf-8", body: renderHtml(waiting, { testHooks: true, live }) });
    if (!url.pathname.startsWith("/vibegarden/signin/")) return route.fulfill({ status: 404, body: "" });
    const action = url.pathname.split("/").pop();
    asked.push({ action, token: r.headers()["x-vibegarden-take"], type: r.headers()["content-type"], body: JSON.parse(r.postData()) });
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(action === "take" ? { ok: true, took: false, who: "member" } : { ok: true }) });
  });
  // The person is signed in to their app in this browser
  await page.addInitScript(() => { try { if (!localStorage.getItem("sb-app-auth-token")) localStorage.setItem("sb-app-auth-token", "t1"); localStorage.setItem("vibegarden:theme", "day"); document.cookie = "seen=1"; } catch {} });
  await page.goto("http://garden.test/vibegarden/");
  await grown(page, { garden: true });
  const until = async (n) => { for (let i = 0; i < 100 && asked.length < n; i++) await page.waitForTimeout(20); assert.equal(asked.length, n); };
  await until(1);
  assert.deepEqual(asked[0], { action: "take", token: "tk", type: "application/json", body: { storage: { "sb-app-auth-token": "t1" }, seen: ["seen"] } }, "what the app keeps here, and none of the garden's own");
  assert.equal(await page.locator(".tape").count(), 1, "one that doesn't get in leaves the tape");
  assert.equal(await page.locator(".tape .tape-use").count(), 0);

  // The person signs in to the app in another tab: the new one follows
  await page.evaluate(() => { localStorage.setItem("sb-app-auth-token", "t2"); dispatchEvent(new StorageEvent("storage", { key: "sb-app-auth-token", storageArea: localStorage })); });
  await until(2);
  assert.deepEqual(asked[1].body.storage, { "sb-app-auth-token": "t2" });
  // The garden's own keys changing is nothing to hand over
  await page.evaluate(() => dispatchEvent(new StorageEvent("storage", { key: "vibegarden:theme", storageArea: localStorage })));
  await page.waitForTimeout(600);
  assert.equal(asked.length, 2);

  // It got in: the tape goes, and nothing more is said
  const got = sampleGraph();
  Object.assign(got.roles.find((r) => r.name === "member"), { signin: "ok", borrowed: true });
  await page.evaluate((g) => vibegardenTest.receive({ graph: g }), got);
  await page.waitForFunction(() => !document.querySelector(".tape"), null, { timeout: 3000 });
  assert.equal(await page.getByText("this browser’s sign-in", { exact: false }).count(), 0, "no line about it");
  await page.evaluate(() => vibegardenTest.enterTree("member"));
  assert.equal(await page.getByText("this browser’s sign-in", { exact: false }).count(), 0, "nor in its tree");
  // The copy ran out with no tab to renew it: the app, out of sight at its
  // own address, renews its own, once
  const ranOut = sampleGraph();
  Object.assign(ranOut.roles.find((r) => r.name === "member"), { signin: "out", borrowed: true });
  await page.evaluate((g) => vibegardenTest.receive({ graph: g }), ranOut);
  await page.waitForFunction(() => document.querySelectorAll("iframe[hidden][sandbox]").length === 1, null, { timeout: 3000 });
  assert.deepEqual(await page.evaluate(() => { const f = document.querySelector("iframe[hidden][sandbox]"); return [f.src, f.getAttribute("sandbox")]; }), ["http://garden.test/", "allow-scripts allow-same-origin"]);
  assert.equal(await page.locator(".tape .tape-why").textContent(), "Member’s sign-in ran out.");
  await page.evaluate((g) => vibegardenTest.receive({ graph: g }), got);
  await page.waitForFunction(() => !document.querySelector(".tape"), null, { timeout: 4000 });
  const before = asked.length;

  // Taking turned off (an earlier "Don’t use it"): the tape is back, and
  // nothing is handed over until the person says so
  const off = sampleGraph({ needs: { member: "none" } });
  off.borrowing = "off";
  await page.evaluate((g) => vibegardenTest.receive({ graph: g }), off);
  await page.locator(".tape .tape-use").waitFor({ timeout: 3000 });
  await page.evaluate(() => { localStorage.setItem("sb-app-auth-token", "t3"); dispatchEvent(new StorageEvent("storage", { key: "sb-app-auth-token", storageArea: localStorage })); });
  await page.waitForTimeout(600);
  assert.equal(asked.length, before, "nothing taken while it is off");
  assert.equal(await page.locator(".tape .tape-use").textContent(), "Use this browser’s sign-in");
  await page.locator(".tape .tape-use").click();
  await until(before + 1);
  assert.deepEqual(asked.at(-1).body, { storage: { "sb-app-auth-token": "t3" }, seen: ["seen"], use: true, again: true });
  await page.waitForFunction(() => document.querySelector(".tape .tape-say")?.textContent === "This browser’s sign-in doesn’t open Member’s pages.", null, { timeout: 2000 });
  assert.deepEqual(errors, []);

  // A saved file has no host to hand anything to
  const saved = await newPage(t);
  await saved.page.setContent(renderHtml(got, { testHooks: true }));
  await grown(saved.page, { garden: true });
  assert.equal(await saved.page.evaluate(() => vibegardenTest.borrowOffer()), null);
});

test("Sign in opens the app's own sign-in in a sheet over the garden: taken once it is signed in, a tab when it can't be shown, the window on request", async (t) => {
  const { page, errors } = await newPage(t);
  const live = { mend: { url: "/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" }, take: { url: "/vibegarden/signin/", token: "tk", header: "x-vibegarden-take" } };
  const waiting = sampleGraph({ needs: { member: "none" } });
  const asked = [], windows = [];
  let signedIn = false;
  const html = (body) => `<!doctype html><html><head><title>App</title></head><body>${body}</body></html>`;
  await page.context().route("http://garden.test/**", async (route) => {
    const r = route.request(), url = new URL(r.url());
    if (url.pathname === "/vibegarden/") return route.fulfill({ contentType: "text/html; charset=utf-8", body: renderHtml(waiting, { testHooks: true, live }) });
    if (url.pathname.startsWith("/vibegarden/signin/")) { asked.push(JSON.parse(r.postData())); return route.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, took: signedIn, who: "member" }) }); }
    if (url.pathname.startsWith("/vibegarden/mend/")) { windows.push(JSON.parse(r.postData())); return route.fulfill({ status: 202, contentType: "application/json", body: '{"ok":true}' }); }
    // The app: a visitor is sent to sign in, and back once signed in
    if (url.pathname === "/login") return route.fulfill({ contentType: "text/html", body: html('<h1>Log in</h1><form><input type="email"><input type="password"><a id="google" href="http://accounts.test/">Continue with Google</a></form>') });
    if (url.pathname === "/onboarding") return route.fulfill({ contentType: "text/html", body: html(signedIn ? "<h1>Welcome</h1>" : '<script>location.replace("/login")</script>') });
    return route.fulfill({ status: 404, body: "" });
  });
  await page.context().route("http://accounts.test/**", (route) => route.fulfill({ contentType: "text/html", headers: { "x-frame-options": "DENY" }, body: html('<h1>Choose an account</h1><a id="back" href="http://garden.test/onboarding">Continue</a>') }));
  await page.goto("http://garden.test/vibegarden/");
  await grown(page, { garden: true });
  for (let i = 0; i < 50 && !asked.length; i++) await page.waitForTimeout(20);
  const offers = () => asked.length;
  const start = offers();

  // Sign in: the sheet, on a page a visitor is stopped at, which the app sends to its sign-in
  const sheet = page.locator(".sheet");
  await page.locator('.tape[data-role="member"] .tape-go').click();
  await sheet.waitFor({ timeout: 3000 });
  assert.equal(await sheet.getAttribute("aria-label"), "Sign in to see Member’s pages");
  assert.equal(await sheet.locator("h2").textContent(), "Sign in to see Member’s pages");
  assert.equal(await sheet.locator(".sheet-words p").textContent(), "This is your app, live: sign in as you usually do.");
  assert.equal(await sheet.locator(".close").getAttribute("aria-label"), "Close sign-in");
  assert.equal(await sheet.locator(".sheet-frame").getAttribute("src"), "http://garden.test/onboarding");
  const frame = page.frameLocator(".sheet-frame");
  await frame.locator("input[type=password]").waitFor({ timeout: 3000 });
  await page.waitForTimeout(1500);
  assert.equal(offers(), start, "nothing is handed over while a password is asked for");
  assert.deepEqual(windows, [], "and no window was opened");
  assert.equal(await page.evaluate(() => vibegardenTest.gardenView), true, "the garden stays as it was behind it");

  // The person signs in there: back on the app, what the browser holds is taken, and the sheet goes
  signedIn = true;
  await frame.locator("body").evaluate(() => { location.href = "/onboarding"; });
  await sheet.waitFor({ state: "detached", timeout: 6000 });
  assert.deepEqual(asked.at(-1), { storage: {}, seen: [], use: true });

  // A sign-in that leaves the app can't be shown in a frame: a tab of this browser, by the person's press
  signedIn = false;
  await page.locator('.tape[data-role="member"] .tape-go').click();
  await frame.locator("#google").click();
  await sheet.locator(".sheet-away").waitFor({ timeout: 6000 });
  assert.equal(await sheet.locator(".sheet-away p").textContent(), "This sign-in can’t be shown here.");
  assert.equal(await sheet.locator(".sheet-frame").count(), 0);
  const [tab] = await Promise.all([page.context().waitForEvent("page"), sheet.getByRole("button", { name: "Sign in in a new tab" }).click()]);
  await page.waitForFunction(() => document.querySelector(".sheet .sheet-say")?.textContent === "Sign in in the tab that just opened…", null, { timeout: 3000 });
  await tab.waitForLoadState();
  assert.equal(tab.url(), "http://garden.test/login", "the app's own sign-in, in a tab");
  await tab.locator("#google").click();
  await tab.locator("#back").waitFor();
  signedIn = true;
  await tab.locator("#back").click();
  await sheet.waitFor({ state: "detached", timeout: 8000 });
  for (let i = 0; i < 50 && !tab.isClosed(); i++) await page.waitForTimeout(40);
  assert.equal(tab.isClosed(), true, "the tab closes by itself once it is signed in");

  // Use a separate window: the Chrome window, as before; Esc and × close the sheet alone
  signedIn = false;
  await page.locator('.tape[data-role="member"] .tape-go').click();
  await sheet.waitFor({ timeout: 3000 });
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached", timeout: 3000 });
  assert.equal(await page.evaluate(() => vibegardenTest.gardenView), true, "Esc closed the sheet, not the view");
  await page.locator('.tape[data-role="member"] .tape-go').click();
  await sheet.getByRole("button", { name: "Use a separate window" }).click();
  await sheet.waitFor({ state: "detached", timeout: 3000 });
  for (let i = 0; i < 50 && !windows.length; i++) await page.waitForTimeout(20);
  assert.deepEqual(windows, [{ who: "member", path: "/onboarding", paths: ["/dashboard", "/settings", "/dashboard/projects"] }]);
  await page.waitForFunction(() => document.querySelector(".tape .tape-say")?.textContent === "Sign in in the Chrome window that just opened…", null, { timeout: 2000 });

  // Another account signs in in its own window: its tape's button opens no sheet
  const two = sampleGraph({ roles: ["member", "guest", "admin"], needs: { admin: "none" } });
  await page.evaluate((g) => vibegardenTest.receive({ graph: g }), two);
  await page.locator('.tape[data-role="admin"] .tape-go').waitFor({ timeout: 4000 });
  await page.locator('.tape[data-role="admin"] .tape-go').click();
  for (let i = 0; i < 50 && windows.length < 2; i++) await page.waitForTimeout(20);
  assert.equal(windows.at(-1).who, "admin");
  assert.equal(await sheet.count(), 0);
  assert.deepEqual(errors, []);
});

test("a journey that needs a sign-in is taped: one Sign in for its whole tree, no pointer behind it, gone once it is signed in; a visitor's gated pages stay on the tree", async (t) => {
  const { page, errors } = await newPage(t);
  const asked = [];
  await page.route("http://garden.test/vibegarden/mend/*", async (route) => {
    // The page here is a set content, so its requests are cross-origin
    const r = route.request(), cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, x-vibegarden-mend" };
    if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    asked.push({ action: r.url().split("/").pop(), token: r.headers()["x-vibegarden-mend"], body: JSON.parse(r.postData()) });
    await route.fulfill({ status: 202, contentType: "application/json", headers: cors, body: '{"ok":true}' });
  });
  const live = { mend: { url: "http://garden.test/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" } };
  // Member has no sign-in yet: nothing of its tree was opened
  const waiting = sampleGraph({ needs: { member: "none" } });
  assert.deepEqual(waiting.roles.map((r) => [r.name, r.signin]), [["member", "none"], ["guest", undefined]]);
  await page.setContent(renderHtml(waiting, { testHooks: true, live }));
  await grown(page, { garden: true });
  // In the garden: tape on Member's tree alone, with its one button
  const tapes = () => page.evaluate(() => [...document.querySelectorAll(".tape")].map((b) => [b.dataset.role, b.hidden, b.getAttribute("aria-label")]));
  assert.deepEqual(await tapes(), [["member", false, "Member · Signed in: needs a sign-in"]]);
  assert.equal(await page.locator(".tape .tape-why").textContent(), "Member’s pages need a sign-in.");
  assert.equal(await page.locator(".tape-band").count(), 0, "the tape is on the ground alone: nothing printed across the tree");
  assert.deepEqual(await page.evaluate(() => [vibegardenTest.taped("member"), vibegardenTest.taped("guest")]), [true, false]);
  await page.locator('.tape[data-role="member"] .tape-go').click();
  await page.waitForFunction(() => document.querySelector(".tape .tape-say")?.textContent === "Sign in in the Chrome window that just opened…", null, { timeout: 2000 });
  // The window opens on a page a visitor is kept out of, and the sign-in is judged by a few of them
  // (the words come before the request reaches the host)
  for (let i = 0; i < 50 && !asked.length; i++) await page.waitForTimeout(20);
  assert.deepEqual(asked, [{ action: "signin", token: "tok", body: { who: "member", path: "/onboarding", paths: ["/dashboard", "/settings", "/dashboard/projects"] } }]);
  assert.equal(await page.evaluate(() => vibegardenTest.gardenView), true, "the button doesn't fly into the tree");
  await page.evaluate(() => vibegardenTest.receive({ mend: { who: "member", path: "/onboarding", state: "failed", opens: null, message: "No signed-in local session was detected within five minutes" } }));
  assert.equal(await page.locator(".tape .tape-say").textContent(), "No signed-in local session was detected within five minutes");

  // Inside the taped tree: the tape stays, nothing behind it takes a pointer or focus
  await intoTree(page);
  assert.deepEqual(await tapes(), [["member", false, "Member · Signed in: needs a sign-in"]]);
  assert.equal(await page.evaluate(() => document.getElementById("points").inert && document.querySelector(".app").hasAttribute("data-taped")), true);
  const node = await page.evaluate(() => { const n = vibegardenTest.model.branches.find((b) => b.page.path === "/pricing"), p = vibegardenTest.toScreen(n.segment.to.x, n.segment.to.y), s = document.getElementById("stage").getBoundingClientRect(); return { x: s.left + p.x, y: s.top + p.y, found: !!vibegardenTest.nodeAt(p.x, p.y, null) }; });
  assert.ok(node.found, "the node is there");
  await page.mouse.move(node.x, node.y, { steps: 3 });
  await page.waitForTimeout(120);
  assert.equal(await page.evaluate(() => document.getElementById("stage").dataset.section ?? null), null, "but lights nothing");
  // The Sitemap still opens its pages, and a pending one has the button and says to sign in
  await pick(page, "Pricing");
  await showDetails(page);
  await page.waitForFunction(() => document.querySelector("#detail .next")?.textContent === "Next: Sign in once: the garden then pictures this journey's pages.", null, { timeout: 3000 });
  assert.equal(await page.locator("#view .noshot .mend-do button").textContent(), "Sign in");
  await page.locator("#detail .mend-do").getByRole("button", { name: "Sign in", exact: true }).click();
  for (let i = 0; i < 50 && asked.length < 2; i++) await page.waitForTimeout(20);
  assert.deepEqual(asked[1], { action: "signin", token: "tok", body: { who: "member", path: "/pricing" } });
  await page.locator("#home").click();
  await modeIs(page, "tree");

  // A visitor's pages behind the sign-in are the app as built: on the tree, pending, no card
  await page.evaluate(() => vibegardenTest.enterTree("guest"));
  await page.waitForFunction(() => vibegardenTest.model.root.page.role === "guest", null, { timeout: 3000 });
  assert.deepEqual(await page.evaluate(() => [vibegardenTest.model.ground.filter((f) => f.lie.kind === "fallen").map((f) => f.page.path), document.getElementById("points").inert]), [["/legal/terms"], false], "only the page that errored is on the ground");
  assert.deepEqual(await tapes(), [["member", true, "Member · Signed in: needs a sign-in"]], "inside another tree its bands are put away");
  await pick(page, "Billing");
  await showDetails(page);
  await page.waitForFunction(() => document.querySelector("#detail .next")?.textContent === "Next: Visitors are sent to sign in here. Click a signed-in user round the tree to see it.", null, { timeout: 3000 });
  assert.equal(await page.locator("#detail .mend-do").count(), 0);
  await page.locator("#home").click();
  await modeIs(page, "tree");

  // Signed in: the journey's pictures come in and the tape goes
  await page.evaluate((g) => vibegardenTest.receive({ graph: g, mend: { who: "member", path: "/onboarding", state: "done", opens: true, message: null } }), sampleGraph());
  await page.waitForFunction(() => !document.querySelector(".tape"), null, { timeout: 3000 });
  assert.equal(await page.evaluate(() => vibegardenTest.taped("member")), false);

  // A sign-in that ran out: taped again, and its pages stay on the tree
  await page.evaluate((g) => vibegardenTest.receive({ graph: g }), sampleGraph({ needs: { member: "out" } }));
  await page.waitForFunction(() => document.querySelector(".tape .tape-why")?.textContent === "Member’s sign-in ran out.", null, { timeout: 3000 });
  await page.evaluate(() => vibegardenTest.enterTree("member"));
  await page.waitForFunction(() => vibegardenTest.model.root.page.role === "member", null, { timeout: 3000 });
  assert.deepEqual(await page.evaluate(() => vibegardenTest.model.ground.filter((f) => f.lie.kind === "fallen").map((f) => f.page.path)), ["/legal/terms"]);
  assert.deepEqual(errors, []);
});

test("when a second journey joins a live garden, the view goes out to the whole garden, where its tape shows", async (t) => {
  const { page, errors } = await newPage(t);
  const live = { mend: { url: "http://garden.test/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" } };
  await page.setContent(renderHtml(sampleGraph({ roles: ["guest"] }), { testHooks: true, live }));
  await grown(page);
  assert.equal(await page.evaluate(() => vibegardenTest.gardenView), false, "one journey has no garden");
  // A visitor was sent to sign in, so Member joined, needing a sign-in
  await page.evaluate((g) => vibegardenTest.receive({ graph: g }), sampleGraph({ roles: ["guest", "member"], needs: { member: "none" } }));
  await page.waitForFunction(() => vibegardenTest.gardenView && !!document.querySelector('.tape[data-role="member"]:not([hidden]) .tape-go'), null, { timeout: 4000 });
  assert.equal(await page.evaluate(() => vibegardenTest.role), "guest", "the open journey stays the one it was");
  assert.deepEqual(errors, []);
});

test("a saved garden gives a taped journey's command, with Copy", async (t) => {
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(sampleGraph({ roles: ["member", "guest", "admin"], needs: { admin: "none" } }), { testHooks: true }));
  await grown(page, { garden: true });
  const tape = page.locator('.tape[data-role="admin"]');
  assert.equal(await page.locator(".tape").count(), 1, "Member is signed in: no tape there");
  assert.equal(await tape.locator(".tape-ask").isVisible(), false, "in the garden's view the tape on the ground says it");
  // Inside the tree: the command, with Copy
  await page.evaluate(() => vibegardenTest.enterTree("admin"));
  await tape.locator(".mend-command").waitFor({ timeout: 4000 });
  assert.equal(await tape.locator(".mend-command").textContent(), "vibegarden signin admin");
  assert.equal(await tape.locator("button").textContent(), "Copy");
  assert.equal(await tape.locator(".tape-why").textContent(), "Admin’s pages need a sign-in.");
  assert.deepEqual(errors, []);
});

test("in a live garden, a page a signed-in journey is kept out of has Sign in again, the grass under it shimmers while it waits, and Try again takes a page that errored", async (t) => {
  const { page, errors } = await newPage(t);
  const asked = [];
  await page.route("http://garden.test/vibegarden/mend/*", async (route) => {
    const r = route.request(), cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, x-vibegarden-mend" };
    if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    asked.push({ action: r.url().split("/").pop(), token: r.headers()["x-vibegarden-mend"], body: JSON.parse(r.postData()) });
    await route.fulfill({ status: 202, contentType: "application/json", headers: cors, body: '{"ok":true}' });
  });
  // Member's journey alone: with Visitor's too, Billing stands on the one
  // tree (a visitor's gate is the app as built) and has no grass under it
  await page.setContent(renderHtml(sampleGraph({ roles: ["member"] }), { testHooks: true, live: { mend: { url: "http://garden.test/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" } } }));
  await grown(page);
  await page.keyboard.press("Shift");
  await page.locator('.pt[aria-label^="Billing,"]').focus();
  const card = page.locator(".mend.on");
  await card.waitFor({ timeout: 3000 });
  await card.getByRole("button", { name: "Sign in again", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".mend .mend-say")?.textContent === "Sign in in the Chrome window that just opened…", null, { timeout: 2000 });
  assert.deepEqual(asked, [{ action: "signin", token: "tok", body: { who: "member", path: "/dashboard/billing" } }]);
  // The host says it is waiting: the grass under Billing shimmers
  await page.evaluate(() => vibegardenTest.receive({ mend: { who: "member", path: "/dashboard/billing", state: "waiting", opens: null, message: null } }));
  assert.ok(await page.evaluate(() => vibegardenTest.groundBusy("/dashboard/billing")), "the grass under it shimmers");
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

test("a pointer on its way from a fallen page's label to its card keeps the card, across other wood, and its Sign in again takes the click", async (t) => {
  const { page, errors } = await newPage(t);
  const asked = [];
  await page.route("http://garden.test/vibegarden/mend/*", async (route) => {
    const r = route.request(), cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, x-vibegarden-mend" };
    if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    asked.push({ action: r.url().split("/").pop(), body: JSON.parse(r.postData()) });
    await route.fulfill({ status: 202, contentType: "application/json", headers: cors, body: '{"ok":true}' });
  });
  await page.setContent(renderHtml(sampleGraph({ roles: ["member"] }), { testHooks: true, live: { mend: { url: "http://garden.test/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" } } }));
  await grown(page);
  const label = await page.locator('.pt[aria-label^="Billing,"] .tag').boundingBox();
  await page.mouse.move(label.x + label.width / 2, label.y + label.height / 2, { steps: 4 });
  const card = page.locator(".mend.on");
  await card.waitFor({ timeout: 3000 });
  assert.equal(await card.getAttribute("aria-label"), "Billing: couldn’t get in");
  // Wood of another page between the label and the card, or under the card
  const other = await page.evaluate(() => {
    const s = document.getElementById("stage").getBoundingClientRect();
    const a = document.querySelector('.pt[aria-label^="Billing,"] .tag').getBoundingClientRect(), c = document.querySelector(".mend").getBoundingClientRect();
    const x0 = Math.min(a.left, c.left), x1 = Math.max(a.right, c.right), y0 = Math.min(a.top, c.top), y1 = Math.max(a.bottom, c.bottom);
    const inside = (r, x, y) => x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 4 && y <= r.bottom + 4;
    for (let y = y0; y <= y1; y += 3) for (let x = x0; x <= x1; x += 3) {
      if (inside(a, x, y) || document.elementFromPoint(x, y)?.closest("button, input")) continue;
      const n = vibegardenTest.nodeAt(x - s.left, y - s.top, null);
      if (n && n.page.label !== "Billing") return { x, y, label: n.page.label };
    }
    return null;
  });
  assert.ok(other, "the way to the card crosses another page's wood");
  // Lingering there, longer than a card waits before it closes
  await page.mouse.move(other.x, other.y, { steps: 6 });
  await page.waitForTimeout(700);
  assert.equal(await card.getAttribute("aria-label"), "Billing: couldn’t get in", `still Billing's card over ${other.label}'s wood`);
  assert.equal(await page.evaluate(() => document.getElementById("stage").dataset.section), await page.locator('.pt[aria-label^="Billing,"]').getAttribute("data-id"), "and Billing stays lit");
  const button = await card.getByRole("button", { name: "Sign in again", exact: true }).boundingBox();
  await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2, { steps: 6 });
  await page.mouse.down();
  await page.mouse.up();
  for (let i = 0; i < 50 && !asked.length; i++) await page.waitForTimeout(20);
  assert.deepEqual(asked, [{ action: "signin", body: { who: "member", path: "/dashboard/billing" } }]);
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
  // trees keeps its label, shown all along
  const settled = () => page.waitForFunction(() => !vibegardenTest.reshaping, null, { timeout: 3000 }).catch(() => {});
  await page.waitForFunction(() => document.querySelector(".points.shown"));
  await page.evaluate(() => { window.kept = { pt: document.querySelector(".pt[data-id]") }; });
  await page.evaluate((g) => vibegardenTest.receive({ stage: null, graph: g }), first);
  const same = await page.evaluate(() => ({ pt: window.kept.pt.isConnected, hidden: [...document.querySelectorAll(".pt")].filter((b) => vibegardenTest.model.info.has(b.dataset.id) && b.style.opacity === "0").length, shown: !!document.querySelector(".points.shown") }));
  assert.deepEqual(same, { pt: true, hidden: 0, shown: true }, "labels are kept, none hidden while the tree moves");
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

  // The pages being pictured say so with their leaves in outline alone: no
  // line under a label, no label moves or shows for it, and the footer says
  // how far the pass has got. Nothing floats over the tree
  const pid = await page.evaluate(() => vibegardenTest.model.pages[1].id);
  const pid2 = await page.evaluate(() => vibegardenTest.model.pages[2].id);
  const places = () => page.evaluate(() => [...document.querySelectorAll(".pt")].map((b) => [b.dataset.id, b.classList.contains("quiet"), b.style.getPropertyValue("--lx"), b.style.getPropertyValue("--ly")].join(" ")).join("\n"));
  const stageShown = () => page.evaluate(() => { const n = document.querySelector("#headLine .growing"); return !!n && getComputedStyle(n).display !== "none"; });
  const resting = await places();
  await page.evaluate(([id, id2]) => vibegardenTest.receive({ stage: "Taking pictures of the pages… 4 of 13", picturing: { page: "p:member:/other", pages: [id, id2, "p:member:/other"], done: 4, total: 13 } }), [pid, pid2]);
  assert.equal(await page.locator(".taking-line, .pt.taking").count(), 0, "no line under a label");
  assert.equal(await places(), resting, "no label moves");
  assert.equal(await stageShown(), true, "the footer says it on the tree");
  assert.equal(await page.locator("#headLine").textContent(), "Taking pictures of the pages… 4 of 13 · 28 pages");
  assert.equal(await page.locator("#growing, #borrowed, .growing-chip").count(), 0, "no chip over the tree");
  await page.evaluate(() => vibegardenTest.receive({ stage: null, picturing: null }));
  assert.equal(await stageShown(), false);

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
    const p = await nodeOf(page, label);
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

  // The peek, from its node: the page's own change, then the code behind it
  const p = await nodeOf(page, "Sign up");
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
  const pricing = await nodeOf(page, "Pricing");
  assert.ok(pricing.shot, "the sample's Pricing page has a picture");
  await page.mouse.move(pricing.x, pricing.y);
  await shown();
  assert.equal(await peek.locator("img").getAttribute("src"), pricing.shot);
  const box = await peek.boundingBox(), tag = await page.locator(".pt.hot .tag").boundingBox(), more = await page.locator(".pt.hot .tag .more").boundingBox();
  assert.ok(box.width <= 140 && box.height <= 180, `the picture stays small (${Math.round(box.width)}×${Math.round(box.height)})`);
  // Under the status and address that hang below the name, never over them
  const under = Math.max(tag.y + tag.height, more.y + more.height);
  assert.ok((box.y >= under - 1 && box.y - under < 12) || Math.abs(box.y + box.height - tag.y) < 12, "it sits right under or over the label");
  assert.equal(await peek.evaluate((e) => getComputedStyle(e).pointerEvents), "none", "it never takes the pointer");

  // A page never opened has no picture, so nothing shows
  const enterprise = await nodeOf(page, "Enterprise");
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

// ---------- Changes -----------------------------------------------------------------------------
test("the history of changes: a chat of every prompt down the left of the tree, saying if it changed the code, opening to its pages, a page to what it did there", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.setContent(renderHtml(withChanges(sampleGraph()), { testHooks: true }));
  await grown(page);
  // Open on a wide screen, the tree framed in the room right of it
  await page.waitForFunction(() => document.getElementById("changesPanel").classList.contains("open"), null, { timeout: 3000 });
  assert.equal(await page.locator("#changesToggle").isVisible(), true);
  const right = await page.locator("#changesPanel").evaluate((p) => p.getBoundingClientRect().right);
  assert.ok((await page.evaluate(() => vibegardenTest.free.x0)) >= right - 1, "the camera frames the tree beside the list");
  // As a chat: the oldest at the top, the newest at the foot, in view
  const heads = page.locator(".change-head");
  assert.equal(await heads.count(), 11);
  const row = (words) => page.locator(".change").filter({ has: page.locator(".change-label", { hasText: words }) });
  const head = (words) => row(words).locator(".change-head");
  const meta = (words) => head(words).locator(".change-meta").evaluate((m) => { const c = m.cloneNode(true); c.querySelectorAll(".sr").forEach((x) => x.remove()); return c.textContent.replace(/ /g, " "); });
  // A commit that changed no page is left out: the dependency bump
  assert.equal(await row("Bump the dependencies").count(), 0);
  assert.equal(await heads.first().locator(".change-label").innerText(), "Show reading time on posts");
  assert.equal(await heads.last().locator(".change-label").innerText(), "Show yearly prices on the pricing page, with the saving in a badge. Monthly stays the default.");
  await page.waitForFunction(() => { const s = document.getElementById("changesList").parentElement; return s.scrollHeight - s.scrollTop - s.clientHeight < 2; }, null, { timeout: 3000 });
  // A prompt: the person's words, then the agent's mark and the pages its
  // reply changed, as a piece of wood and their count
  const yearly = head("Show yearly prices");
  assert.equal(await yearly.locator(".change-mark svg").count(), 1);
  assert.equal(await yearly.locator(".change-mark").getAttribute("title"), "Claude Code");
  assert.equal(await yearly.locator(".change-mark .sr").textContent(), "Claude Code: ");
  assert.equal(await meta("Show yearly prices"), "3 min ago · 1");
  assert.equal(await yearly.locator(".change-wood").getAttribute("title"), "1 page");
  assert.equal(await yearly.locator(".change-wood .sr").textContent(), " page");
  assert.equal(await meta("Let people sign up"), "1 hour ago · 2");
  assert.equal(await head("Let people sign up").locator(".change-wood").getAttribute("title"), "2 pages");
  assert.equal(await page.locator(".change-lines").count(), 0, "no lines of code in the list");
  // A question changed no page: its bubble alone, muted, opening to its
  // words; so does a prompt that changed code no page shows
  assert.equal(await head("Where does the pricing page").locator(".change-meta").count(), 0);
  assert.equal(await head("Where does the pricing page").locator(".sr").textContent(), ". No pages changed");
  assert.equal(await row("Where does the pricing page").evaluate((li) => li.classList.contains("quiet")), true);
  assert.equal(await head("Log each failed sign-in").locator(".change-meta").count(), 0);
  assert.equal(await row("Log each failed sign-in").evaluate((li) => li.classList.contains("quiet")), true);
  await head("Where does the pricing page").click();
  assert.equal(await head("Where does the pricing page").getAttribute("aria-expanded"), "true");
  assert.equal(await page.locator(".change.open .change-body").count(), 0);
  // Not committed yet
  await yearly.click();
  assert.equal(await head("Where does the pricing page").getAttribute("aria-expanded"), "false", "one open at a time");
  assert.equal(await page.locator(".change.open .change-who").innerText(), "Not committed yet");

  // A long prompt shows three lines, and all of it once opened, with its
  // commit and the pages it changed
  const words = head("Let people sign up").locator(".prompt-words");
  assert.ok(await words.evaluate((w) => w.scrollHeight > w.clientHeight + 2), "cut at rest");
  await head("Let people sign up").click();
  assert.ok(await words.evaluate((w) => w.scrollHeight <= w.clientHeight + 2), "whole when open");
  const body = page.locator(".change.open .change-body");
  assert.equal(await body.locator(".change-who").innerText(), "by Claude Code · commit 5f0e2b9");
  assert.deepEqual(await body.locator(".change-page-name").allInnerTexts(), ["Sign up", "Verify email"]);

  // A page under it: what the prompt did on the page and behind it
  await body.locator(".change-page-head").first().click();
  const part = body.locator(".change-page-body");
  const said = (await part.innerText()).replace(/\n+/g, "\n");
  assert.match(said, /On the page\nsrc\/routes\/signup\.tsx\n\+111 −63\n111 lines added, 63 removed\n/);
  assert.match(said, /Code behind it\nThis page uses the send-magic-link function\.\nOpen the page$/);
  // A commit no prompt made: its subject over GitHub's mark, and a link to it
  const archive = head("Add an archive button");
  assert.equal(await archive.locator(".change-mark").getAttribute("title"), "GitHub");
  await archive.click();
  assert.equal(await page.locator(".change.open .change-who").innerText(), "by Lovable · commit c2e8a4f");
  assert.equal(await page.locator(".change.open .change-see").getAttribute("href"), "https://github.com/sam/app/commit/c2e8a4f6b0d3e9c5a1f7b3d0e6c2a8f4b1d7e3c9");
  await head("Log each failed sign-in").click();
  assert.equal(await page.locator(".change.open .change-body").count(), 0, "no pages to open to");

  // The box for the next prompt: it takes words, and Send says it is coming soon
  await page.locator("#changesPrompt").fill("Make the badge green");
  assert.equal(await page.locator(".compose-send").getAttribute("aria-disabled"), "true");
  await page.locator("#changesPrompt").press("Enter");
  assert.equal(await page.locator("#changesPrompt").inputValue(), "Make the badge green", "nothing is sent");
  assert.equal(await page.locator(".compose-soon").evaluate((s) => s.classList.contains("said")), true);
  assert.equal(await page.locator(".compose-soon").innerText(), "Coming soon");
  // Typing in it moves nothing on the tree: f is a letter there
  await page.locator("#changesPrompt").press("f");
  assert.equal(await page.locator("#changesPrompt").inputValue(), "Make the badge greenf");

  await head("Let people sign up").click();
  await page.locator(".change.open .change-page-head").first().click();

  // Open the page: the list steps aside, and comes back with the tree
  await page.locator(".change-open").click();
  await modeIs(page, "replay");
  await page.waitForFunction(() => document.querySelector("#replayTitle").textContent === "Sign up", null, { timeout: 3000 });
  assert.equal(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")), false);
  assert.equal(await page.locator("#changesToggle").isVisible(), false);
  await page.keyboard.press("Escape");
  await modeIs(page, "tree");
  await page.waitForFunction(() => document.getElementById("changesPanel").classList.contains("open"), null, { timeout: 3000 });
  assert.equal(await page.locator(".change.open .change-page.open .change-page-name").innerText(), "Sign up", "the list as it was left");

  // Closed, it stays closed when the history grows
  await page.locator('[data-close="changesPanel"]').click();
  assert.equal(await page.locator("#changesToggle").getAttribute("aria-expanded"), "false");
  await page.evaluate(() => {
    const g = JSON.parse(document.getElementById("data").textContent);
    const c = g.changes[0];
    vibegardenTest.applyGraph({ ...g, changes: [{ ...c, id: "prompt:new", text: "Make the badge say Save 20%", at: new Date().toISOString() }, ...g.changes] });
  });
  // A new prompt comes in at the foot
  await page.waitForFunction(() => [...document.querySelectorAll(".change-label")].at(-1)?.textContent === "Make the badge say Save 20%", null, { timeout: 3000 });
  assert.equal(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")), false);
  assert.deepEqual(errors, []);
});

test("the history of changes: no list without one, and a sheet behind its button on a phone", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true }));
  await grown(page);
  assert.equal(await page.locator("#changesToggle").isVisible(), false);
  assert.equal(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")), false);

  const phone = await newPage(t, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: "reduce" });
  await phone.page.setContent(renderHtml(withChanges(sampleGraph()), { testHooks: true }));
  await grown(phone.page, { garden: true });
  assert.equal(await phone.page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")), false, "closed until asked for");
  assert.equal(await phone.page.locator(".app").evaluate((a) => a.hasAttribute("data-dock")), true, "its button is in the dock");
  await phone.page.locator("#changesToggle").click();
  await phone.page.waitForFunction(() => document.getElementById("changesPanel").classList.contains("open"), null, { timeout: 3000 });
  await phone.page.keyboard.press("Escape");
  await phone.page.waitForFunction(() => !document.getElementById("changesPanel").classList.contains("open"), null, { timeout: 3000 });
  assert.deepEqual([...errors, ...phone.errors], []);
});

}); // the viewer
