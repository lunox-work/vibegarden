// The bar over an open page with the column folded away, as it starts in a
// builder's preview: the app's name, its tools, the page's title and its
// address each keep their own room (src/viewer/shell.js, viewer.css)
import assert from "node:assert/strict";
import { test } from "node:test";
import { launchBrowser } from "../src/browser.mjs";
import { renderHtml } from "../src/render.mjs";
import { sampleGraph, withChanges } from "./fixtures/sample-graph.mjs";

const PARTS = { name: "#topbar .topbar-name", tools: "#topbar .topbar-tools", title: ".replay-head #replayTitle", address: ".url", edit: ".chrome .point", search: ".find .search-trigger", summary: ".summary" };

test("nothing in the bar stands over anything else on an open page with the column folded away", async (t) => {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const [width, live] of [[700, true], [816, true], [999, true], [1060, true], [1440, true], [816, false], [1440, false]]) {
    const page = await browser.newPage({ viewport: { width, height: 720 }, reducedMotion: "reduce" });
    await page.setContent(renderHtml(withChanges(sampleGraph()), { testHooks: true, live: live ? { preview: true, builder: "lovable" } : null }));
    await page.waitForFunction(() => document.querySelectorAll(".pt").length > 3);
    if (!(await page.evaluate(() => document.querySelector(".app").hasAttribute("data-column-closed")))) await page.locator("#columnToggle").click();
    await page.evaluate(() => { location.hash = `#open=${encodeURIComponent(vibegardenTest.model.branches.find((b) => b.page.path === "/pricing").page.id)}`; });
    await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "replay");
    const over = () => page.evaluate((parts) => {
      const seen = Object.entries(parts).flatMap(([name, q]) => {
        const box = [...document.querySelectorAll(q)].map((e) => e.getBoundingClientRect()).find((r) => r.width && r.height);
        return box ? [{ name, left: box.left, right: box.right }] : [];
      });
      const said = seen.flatMap((a, i) => seen.slice(i + 1).filter((b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1).map((b) => `${a.name} over ${b.name}`));
      for (const name of ["name", "tools", "address"]) if (!seen.some((s) => s.name === name)) said.push(`no ${name}`);
      return said;
    }, PARTS);
    let said = await over();
    for (let i = 0; i < 40 && said.length; i++) { await page.waitForTimeout(50); said = await over(); }
    assert.deepEqual(said, [], `at ${width}${live ? " in a builder's preview" : ""}`);
    await page.close();
  }
});

test("a person's face over Before and After stands beside their name, not on it", async (t) => {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 816, height: 720 } });
  await page.setContent(renderHtml(withChanges(sampleGraph()), { testHooks: true }));
  const gap = await page.evaluate(() => {
    const box = document.createElement("div");
    box.className = "changed-by"; box.innerHTML = '<span class="maker farmer"></span><p class="changed-who">Someone</p>';
    document.body.append(box);
    return box.lastChild.getBoundingClientRect().left - box.firstChild.getBoundingClientRect().right;
  });
  assert.ok(gap >= 6, `${gap}px between them`);
});
