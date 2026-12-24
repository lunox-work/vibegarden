// What changed of the code behind the pages, as the viewer shows it: in the
// change's card, and over a page that uses it and looks the same.
// docs/specs/2026-12-23-backend-changes-design.md
import assert from "node:assert/strict";
import { test } from "node:test";
import { launchBrowser } from "../src/browser.mjs";
import { renderHtml } from "../src/render.mjs";
import { sampleGraph, withChanges } from "./fixtures/sample-graph.mjs";

const at = (file, line, text) => ({ file, line, text });
const ROUTE = { kind: "backend", file: "app/api/plans/route.ts", name: "/api/plans: changed", before: null, after: null, plain: false, places: 2, code: { before: at("app/api/plans/route.ts", 4, "return plans;"), after: { ...at("app/api/plans/route.ts", 4, "if (!user) return no(401);\nreturn plans;"), mark: [0, 26] } } };
const REFUSES = { ...ROUTE, name: "/api/plans: changed, can now answer “sign in first” (401)", means: "can now answer “sign in first” (401)", plain: true };
const JOB = { kind: "backend", file: "vercel.json", name: "Scheduled job /api/cron", before: null, after: "every day at 09:00 UTC", plain: true, code: { after: at("vercel.json", 2, '"schedule": "0 9 * * *"') } };
const SETTING = { kind: "backend", file: ".env.example", name: "New setting STRIPE_KEY", before: null, after: null, plain: true };

test("a change behind the pages is listed, says which part, and shows its code over a page that looks the same", async (t) => {
  const { changes, roles } = withChanges(sampleGraph()), [a, b, c] = changes.filter((x) => x.pages?.length);
  const bare = (x, id) => ({ ...x, id, kind: "commit", label: `Change ${id}`, by: "Sam", pages: [], pagesBehind: [], logic: undefined, byPage: {} });
  const comparisons = { going: true, planned: ["three"], words: {}, pages: { one: Object.fromEntries(roles.map((r) => [r.name, { "/pricing": "rule" }])) }, rules: { one: [ROUTE, JOB, SETTING].map((l) => ({ ...l, pages: l === ROUTE ? ["/pricing"] : [] })), two: [{ ...SETTING, pages: [] }], three: [{ ...REFUSES, pages: ["/pricing"] }] } };
  const side = { as: "demo", html: "<p>Page", height: 800 };
  const graph = { ...withChanges(sampleGraph()), changes: [bare(a, "one"), bare(b, "two"), bare(c, "three")] }, browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.route("http://garden.test/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.has("first")) return route.fulfill({ json: {} });
    if (url.pathname === "/visual") return route.fulfill({ json: { viewport: { width: 1280, height: 800 }, before: side, after: side, boxes: [], alike: "same", kind: "rule", rules: [ROUTE] } });
    return url.pathname === "/" ? route.fulfill({ contentType: "text/html", body: renderHtml(graph, { testHooks: true, live: { visual: { url: "/visual", token: "c", comparisons } } }) }) : route.fulfill({ status: 404 });
  });
  await page.goto("http://garden.test/");
  await page.evaluate(() => vibegardenTest.setRole("guest"));
  if (!(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")))) await page.locator("#changesToggle").click();
  const card = (id) => page.locator(`#changesList .change[data-id="${id}"]`);

  // Both are listed, the one on no page too
  assert.equal(await card("one").locator(".rule-line").innerText(), `${ROUTE.name}, from the code and 2 more`);
  assert.equal(await card("two").locator(".rule-line").innerText(), "New setting STRIPE_KEY, from the code");
  assert.equal(await card("two").locator(".change-none").innerText(), "No pages changed");
  // One whose page isn't compared yet doesn't say that no page changed
  assert.equal(await card("three").locator(".rule-line").count(), 1);
  assert.equal(await card("three").getByText("No pages changed").count(), 0);
  // What it means stands out, and its code is folded under it
  assert.equal(await card("three").locator(".rule-line b").innerText(), REFUSES.means);
  await card("three").locator(".change-head").click();
  assert.equal(await card("three").locator(".rule-code").evaluate((d) => d.open), false);

  await card("one").locator(".change-head").click();
  const box = card("one").locator(".change-said-all").filter({ hasText: "Behind the pages, from the code" }), items = box.locator(".rule-item");
  assert.equal(await items.count(), 3);
  assert.equal(await items.nth(0).locator(".rule-card").count(), 0, "no value cards for a line with none");
  assert.equal(await items.nth(0).locator(".rule-code").evaluate((d) => d.open), true, "opens on its code");
  assert.equal(await items.nth(0).locator(".rule-code summary").innerText(), "The code");
  // A line that is another whole is lit whole, a row for each line
  assert.deepEqual(await items.nth(0).locator("mark.whole").allInnerTexts(), ["if (!user) return no(401);"]);
  assert.deepEqual(await items.nth(0).locator(".rule-code-side").nth(1).locator(".rule-code-n").allInnerTexts(), ["4", "5"]);
  assert.equal(await items.nth(0).locator(".rule-code-none").innerText(), "2 more places changed in this file.");
  assert.equal(await items.nth(1).locator(".rule-line").innerText(), "Scheduled job /api/cron: every day at 09:00 UTC");
  assert.deepEqual(await items.nth(1).locator(".rule-card figcaption").allInnerTexts(), ["Now"]);
  assert.equal(await items.nth(1).locator(".rule-code-side").count(), 1, "no Before for a new thing");
  assert.equal(await items.nth(2).locator(".rule-code").count(), 0, "a setting is its name alone");

  await card("one").locator("button.change-chip").click();
  const frame = page.locator(".changed-page");
  await frame.getByText("This page looks the same. The change is in the code behind it.").waitFor();
  assert.deepEqual(await frame.locator(".changed-rules h3").allInnerTexts(), ["Behind this page"]);
  // The code before and after stand side by side, as the pages under them do
  const sides = await frame.locator(".rule-code-side").evaluateAll((all) => all.map((x) => x.getBoundingClientRect()).map(({ top, left }) => [Math.round(top), Math.round(left)]));
  assert.equal(sides[0][0], sides[1][0]);
  assert.ok(sides[1][1] > sides[0][1]);
  assert.equal(await frame.locator(".rule-pin, .changed-mark, .changed-around").count(), 0, "nothing drawn on the page as seen");
});
