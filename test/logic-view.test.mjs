import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { launchBrowser } from "../src/browser.mjs";
import { createGarden } from "../src/garden.mjs";
import { createHost } from "../src/host/core.mjs";
import { logicFixture, quote } from "./fixtures/logic.mjs";

const skip = process.allowedNodeEnvironmentFlags.has("--allow-net") ? false : "Historical execution needs Node 25 or later";

async function openFixture(t) {
  const { repo, out, commit } = await logicFixture(t);
  await commit("Restyle checkout", { "app/page.tsx": "export default function Home() { return <main className='green'>Checkout</main>; }\n" });
  await commit("Raise the free delivery minimum", { "api/quote.mjs": quote(35) });
  const garden = createGarden({ repo, out, pictures: false, prompts: false });
  const host = createHost({ repo, out, garden });
  const server = createServer((req, res) => { if (!host.handleNode(req, res)) res.writeHead(404).end(); });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { host.close(); server.closeAllConnections(); server.close(); });
  await garden.start();
  await garden.historyDone();
  return { host, url: `http://127.0.0.1:${server.address().port}/vibegarden/` };
}

test("live Changes shows backend-only evidence, a saved outcome and history at desktop, tablet and phone widths", { skip }, async (t) => {
  const { host, url } = await openFixture(t);
  const denied = await fetch(`${url}logic`, { method: "POST" });
  assert.equal(denied.status, 403);
  const deniedWeb = await host.handleWeb(new Request(`${url}logic`, { method: "POST" }));
  assert.equal(deniedWeb.status, 403);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const screenshots = process.env.VIBEGARDEN_LOGIC_PREVIEW;
  if (screenshots) await mkdir(screenshots, { recursive: true });

  for (const width of [1440, 1000, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(url);
    const panel = page.locator("#changesPanel");
    if (!(await panel.evaluate((p) => p.classList.contains("open")))) await page.getByRole("button", { name: "Changes", exact: true }).click();
    if (width === 1440) {
      await panel.getByRole("combobox", { name: "Filter changes by behaviour" }).selectOption("delivery-fee");
      // The rows come in as they are ready: both, then no more
      await panel.locator(".change").nth(1).waitFor();
      assert.equal(await panel.locator(".change").count(), 2);
    }
    await page.getByRole("button", { name: /Raise the free delivery minimum/ }).click();
    const evidence = panel.locator(".logic-panel");
    await evidence.getByText("Behaviour changed", { exact: true }).waitFor();
    assert.match(await evidence.locator(".logic-example").innerText(), /total 30/);
    assert.equal(await evidence.locator(".logic-pair .logic-side").first().locator("dd").innerText(), "Free delivery");
    assert.equal(await evidence.locator(".logic-pair .logic-side").last().locator("dd").innerText(), "$5 delivery");
    if (width === 1440) {
      await evidence.getByText("Other examples", { exact: true }).click();
      await evidence.getByRole("button", { name: /total 40.*Matched/ }).click();
      await evidence.getByText("This example matched", { exact: true }).waitFor();
      await evidence.getByRole("button", { name: /total 30.*Changed/ }).click();
      await evidence.getByText("Behaviour changed", { exact: true }).waitFor();
      await evidence.getByText("Other examples", { exact: true }).click();
      await evidence.getByText("Keep this outcome", { exact: true }).click();
      await evidence.getByRole("button", { name: "Keep before" }).click();
      await evidence.getByText("After differs from the kept outcome", { exact: true }).waitFor();
      await evidence.getByRole("button", { name: "Replay example" }).click();
      await evidence.getByText("Comparing the same examples…").waitFor({ state: "hidden" });
      await evidence.getByText("After differs from the kept outcome", { exact: true }).waitFor();
    }
    await evidence.getByRole("button", { name: "Find when this changed" }).click();
    await evidence.getByText(/Changed here/).waitFor();
    assert.equal(await evidence.locator(".logic-timeline-row[data-transition]").count(), 1);
    assert.equal(await evidence.getByText("After differs from the kept outcome", { exact: true }).count(), 1);
    assert.ok(await panel.evaluate((p) => p.scrollWidth <= p.clientWidth + 1), `the ${width}px panel fits its contents`);
    assert.deepEqual(errors, []);
    if (screenshots) await page.screenshot({ path: join(screenshots, `${width}.png`), animations: "disabled" });
    await page.close();
  }
});
