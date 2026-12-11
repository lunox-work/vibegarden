import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../src/browser.mjs";
import { renderHtml } from "../src/render.mjs";
import { recordedSampleGraph } from "./fixtures/sample-clip.mjs";
import { shownTest as shownName } from "../src/tests/plain.mjs";

async function openFromDisk(browser, file, viewport) {
  const context = await browser.newContext({
    viewport, reducedMotion: "reduce", ...(viewport.width === 390 ? { hasTouch: true, isMobile: true } : {}),
  });
  const page = await context.newPage();
  const requests = [], errors = [];
  page.on("request", (request) => requests.push(request.url()));
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route(/^https?:\/\//, (route) => route.abort());
  await page.goto(pathToFileURL(file).href);
  return { context, page, requests, errors };
}

const ready = (page) => page.waitForFunction(() => {
  const clip = document.querySelector("#view video");
  return clip && !clip.paused && clip.currentTime > 0 && clip.readyState >= 2;
}, null, { timeout: 5000 });

test("a saved report plays the broken clip in one action, seeks, and rests at the verdict", async (t) => {
  const out = await mkdtemp(join(tmpdir(), "flow-clip-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const graph = await recordedSampleGraph(out);
  const testIds = new Set(graph.nodes.filter((node) => node.type === "test").slice(0, 100).map((node) => node.id));
  graph.nodes = graph.nodes.filter((node) => node.type !== "test" || testIds.has(node.id));
  assert.equal(testIds.size, 100);

  const broken = graph.nodes.find((node) => node.status === "failed" && node.clip);
  const flaky = graph.nodes.find((node) => node.status === "passed" && node.flaky);
  const html = renderHtml(graph);
  const file = join(out, "index.html");
  assert.ok(Buffer.byteLength(html) < 2_000_000, "100-test report loads under 2 MB before opening clips");
  await writeFile(file, html);
  const browser = await launchBrowser();
  t.after(() => browser.close());

  const brokenCount = graph.nodes.filter((node) => node.type === "test" && node.status === "failed").length;
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const { context, page, requests, errors } = await openFromDisk(browser, file, viewport);
    try {
      assert.ok(await page.locator("footer#summary").isVisible());
      assert.match(await page.locator("#headLine").innerText(), new RegExp(`100 tests.*${brokenCount} broken`));
      assert.equal(await page.locator("#view video[src]").count(), 0);
      assert.deepEqual(requests.filter((url) => /\.(webm|vtt)$/.test(url)), [], "no media requested on the first screen");

      await page.locator('#headLine [data-list="broken"]').click();
      await page.locator(`#headList .hl-row[data-id="${broken.id}"]`).click();
      await ready(page);
      assert.equal(await page.locator("#replayTitle").textContent(), shownName(graph, broken));
      assert.equal(await page.locator("#view video").getAttribute("preload"), "none");
      assert.equal(await page.locator("#view .verdict").isVisible(), false);

      if (viewport.width === 1440) {
        const play = page.locator("#play");
        const video = page.locator("#view video");
        await play.click();
        await page.waitForFunction(() => document.querySelector("#view video").paused, null, { timeout: 2000 });
        const lastClick = broken.steps.at(-1);
        assert.ok(lastClick.at > 250, "the test seeks past the start of the clip");
        const step = page.locator("#steps button").filter({ hasText: lastClick.text });
        await step.click();
        await page.waitForFunction((at) => {
          const clip = document.querySelector("#view video");
          return !clip.seeking && Math.abs(clip.currentTime - at / 1000) <= 0.1;
        }, lastClick.at, { timeout: 3000 });
        assert.equal(await step.getAttribute("aria-current"), "true");
        assert.equal(await page.locator("#view .verdict").isVisible(), false);
        await play.click();
        await page.locator("#view .verdict").waitFor({ state: "visible", timeout: 6000 });
        assert.equal(await video.evaluate((clip) => clip.ended), true, "post-playback verdict preserves the last frame");
        assert.match(await page.locator("#view .verdict").innerText(), /Broken/);
        await page.locator("#back").click();
        assert.equal(await video.count(), 0, "leaving replay drops the video");
        await page.locator(`#outline button[data-id="${flaky.page}"]`).click();
        // Details waits behind its button in a replay
        await page.locator("#detailsToggle").click();
        await page.locator(`#detail .sc-row[data-id="${flaky.id}"]`).click();
        // A test with a clip opens its replay, which carries its name
        await page.locator("#replayTitle").filter({ hasText: shownName(graph, flaky) }).waitFor({ timeout: 3000 });
        assert.match(await page.locator("#detail").innerText(), /failed once, then passed/i);
      }

      assert.deepEqual(requests.filter((url) => /^https?:/.test(url)), [], "the report played from disk without network requests");
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  }

  // A copied report can lose its clip. The still frames remain usable.
  broken.clip.video = "clips/file-was-not-copied.webm";
  await writeFile(file, renderHtml(graph));
  const { context, page, requests, errors } = await openFromDisk(browser, file, { width: 1440, height: 900 });
  try {
    await page.locator('#headLine [data-list="broken"]').click();
    await page.locator(`#headList .hl-row[data-id="${broken.id}"]`).click();
    await page.locator("#view .frame:not(.clip-frame)").waitFor({ state: "visible", timeout: 5000 });
    assert.equal(await page.locator("#replayTitle").textContent(), shownName(graph, broken));
    assert.equal(await page.locator("#view video").count(), 0);
    assert.deepEqual(requests.filter((url) => /^https?:/.test(url)), []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
