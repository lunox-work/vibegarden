// What the agent took the person to ask for, as the viewer shows it: over the
// two pages, for a page that looks the same, after the pages for the rest, and
// on the open card. docs/specs/2026-12-26-change-lines-design.md, step 2B
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { launchBrowser } from "../src/browser.mjs";
import { renderHtml } from "../src/render.mjs";
import { sampleGraph, withChanges } from "./fixtures/sample-graph.mjs";

const at = (line, text) => ({ file: "src/limits.ts", line, text, mark: [0, text.length] });
const LIMIT = { kind: "limit", file: "src/limits.ts", name: "Upload limit", before: "100 MB", after: "20 MB", plain: true, code: { before: at(5, "free: 100,"), after: at(5, "free: 20,") }, asked: [0] };
const SEATS = { ...LIMIT, name: "Seats", before: "5", after: "10", asked: undefined };
const SAYS = { kind: "agent", about: "logic", file: "src/mail.ts", name: "Owners get an email when a limit is near", before: null, after: null, asked: [3], code: { after: { file: "src/mail.ts", line: 2, text: "notifyOwner(limit)", mark: [0, 18] } } };
const { asked: _, ...limit } = LIMIT, { asked: __, ...says } = SAYS;
const ITEMS = [
  { kind: "logic", page: "/pricing", name: "Max upload size, for people on Free", want: "20 MB", state: "code", found: [limit] },
  { kind: "visual", page: "/pricing", name: "Title", want: "larger", state: "unknown" },
  { kind: "visual", page: "/pricing", name: "“Choose Pro” button", want: "28 px", state: "unknown" },
  { kind: "logic", page: null, name: "Owners", want: "told when a limit is near", state: "agent", found: [says] },
  { kind: "logic", page: null, name: "Max upload size, for people on Pro", stays: true, state: "moved", is: "50 MB", found: [] },
  { kind: "logic", page: null, name: "Sign-in", want: "locked after 5 tries", state: "code", line: "if (tries >= 5) lock();" },
  { kind: "visual", page: null, name: "Menu", want: "closed on a phone", state: "unknown", phone: true },
];
const HELD = { 1: { state: "seen", line: "Title larger, 18 → 24 px" }, 2: { state: "other", is: "24 px", not: "28 px", line: "Button “Choose Pro” larger, 18 → 24 px" } };
const box = (x, y, w, h) => [x, y, w, h], line = (text, place) => ({ text, before: [place], after: [place] });
const GROUPS = [{ name: "Plans", before: box(0, 0, 1280, 700), after: box(0, 0, 1280, 700), lines: [line("Title larger, 18 → 24 px", box(100, 80, 300, 50)), line("Button “Choose Pro” larger, 18 → 24 px", box(100, 300, 200, 50)), line("Text “Billed yearly” added", box(100, 400, 200, 30))] }];

async function garden(t, alike = false) {
  const { changes, roles } = withChanges(sampleGraph()), given = changes.find((x) => x.byPage?.["/pricing"]) ?? changes.find((x) => x.pages?.length);
  const one = { ...given, id: "one", kind: "prompt", text: "Free gets 20 MB uploads, Pro stays as it is. Bigger title and a 28 px Pro button.", agent: "claude-code", pages: ["/pricing"], pagesBehind: [], logic: undefined, byPage: { "/pricing": { files: ["src/limits.ts"], why: [] } } };
  const each = (value) => Object.fromEntries(roles.map((r) => [r.name, { "/pricing": value }]));
  const comparisons = { going: false, words: {}, pages: { one: each(alike ? "rule" : "ready") }, rules: { one: [LIMIT, SEATS, SAYS].map((rule) => ({ ...rule, pages: rule === SAYS ? [] : ["/pricing"] })) }, understood: { one: ITEMS }, held: { one: each(alike ? { 1: { state: "same" }, 2: { state: "same" } } : HELD) } };
  const side = { as: "demo", html: "<body style='margin:0;font:18px sans-serif'><h1 style='position:absolute;left:100px;top:70px'>Plans</h1><button style='position:absolute;left:100px;top:300px;width:200px;height:50px'>Choose Pro</button>", height: 700 };
  const understood = ITEMS.map((item, k) => ({ ...item, k, ...HELD[k], ...(HELD[k] ? { at: [0, k - 1] } : {}) })).filter((item) => item.page);
  const graph = { ...withChanges(sampleGraph()), changes: [one] }, browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await page.route("http://garden.test/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.has("first")) return route.fulfill({ json: {} });
    if (url.pathname === "/visual") return route.fulfill({ json: { viewport: { width: 1280, height: 700 }, before: side, after: side, boxes: [{ x: 100, y: 80, w: 300, h: 50 }], groups: GROUPS, rules: [LIMIT, SEATS], understood } });
    return url.pathname === "/" ? route.fulfill({ contentType: "text/html", body: renderHtml(graph, { testHooks: true, live: { visual: { url: "/visual", token: "c", comparisons } } }) }) : route.fulfill({ status: 404 });
  });
  await page.goto("http://garden.test/");
  await page.evaluate(() => vibegardenTest.setRole("guest"));
  if (!(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")))) await page.locator("#changesToggle").click();
  await page.locator('#changesList .change[data-id="one"] .change-head').click();
  return page;
}
const readOut = (items) => items.evaluateAll((all) => all.map((item) => [...item.querySelectorAll(".understood-words, .understood-said, .changed-line, .rule-line")].map((part) => part.textContent)));
const shot = async (page, name) => { if (!process.env.VIBEGARDEN_SHOTS) return; await mkdir(process.env.VIBEGARDEN_SHOTS, { recursive: true }); await page.waitForTimeout(1500); await page.screenshot({ path: join(process.env.VIBEGARDEN_SHOTS, `${name}.png`) }); };

test("over the two pages: each line of what was asked with what was found for it, then the rest under “Also changed”", async (t) => {
  const page = await garden(t), said = page.locator(".changed-page .changed-said").first();
  await said.locator(".understood-item").first().waitFor();
  assert.equal(await said.locator(".understood > h3").textContent(), "As your agent understood it");
  assert.deepEqual(await readOut(said.locator(".understood-item")), [
    ["Max upload size, for people on Free: 20 MB", "In the code", "Upload limit: 100 MB → 20 MB"],
    ["Title: larger", "Seen on the page", "Title larger, 18 → 24 px"],
    ["“Choose Pro” button: 28 px", "Now 24 px, not 28 px", "Button “Choose Pro” larger, 18 → 24 px"],
  ]);
  assert.equal(await said.locator(".asked-rest").textContent(), "Also changed");
  assert.deepEqual(await said.locator(".changed-group:not(.understood) .changed-line").allTextContents(), ["Text “Billed yearly” added"], "a line is said once");
  const behind = page.locator(".changed-page .changed-last").first();
  assert.deepEqual(await behind.locator(".rule-line").allTextContents(), ["Seats: 5 → 10"], "and so is a rule");
  // Pointed at, a line that was seen lights its place
  await said.locator(".understood .changed-line").first().hover();
  assert.ok(await page.locator('.changed-mark.lit[data-said="0.0"]').count() >= 1);
  // Those of no page come after the pages
  const rest = page.locator(".changed-understood");
  assert.deepEqual(await readOut(rest.locator(".understood-item")), [
    ["Owners: told when a limit is near", "Your agent says so", "Owners get an email when a limit is near"],
    ["Max upload size, for people on Pro: stays", "Asked to stay. Now 50 MB"],
    ["Sign-in: locked after 5 tries", "In the code", "if (tries >= 5) lock();"],
    ["Menu: closed on a phone", "Couldn’t be checked: only on a phone"],
  ]);
  await shot(page, "understood-1440");
  await page.setViewportSize({ width: 1000, height: 900 });
  await shot(page, "understood-1000");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "understood-390");
});

test("on the open card: every line with how it came out, and nothing more", async (t) => {
  const page = await garden(t), card = page.locator('#changesList .change[data-id="one"] .change-understood');
  await card.waitFor();
  assert.deepEqual((await readOut(card.locator(".understood-item"))).slice(0, 3), [["Pricing · Max upload size, for people on Free: 20 MB", "In the code"], ["Pricing · Title: larger", "Seen on the page"], ["Pricing · “Choose Pro” button: 28 px", "Now 24 px, not 28 px"]]);
  assert.equal(await card.locator("details").count(), 0);
});

test("a page that looks the same says so for what it was to show, and never that it wasn’t done", async (t) => {
  const page = await garden(t, true), items = page.locator(".changed-understood .understood-item");
  await items.first().waitFor();
  const all = await readOut(items);
  assert.deepEqual(all.find(([words]) => words.includes("Title: larger")), ["Pricing · Title: larger", "This page looks the same"]);
  assert.ok(!/not done|missing|failed/i.test(all.flat().join(" ")));
  await shot(page, "understood-same");
});
