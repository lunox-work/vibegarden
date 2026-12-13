// The sample graph with real pictures of one page: Pricing, served from
// here and pictured at desktop and phone sizes with its parts, so the open
// page, its screen sizes and Point and ask have something real to show
import { mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { launchBrowser } from "../../src/browser.mjs";
import { recordElements } from "../../src/elements.mjs";
import { sampleGraph } from "./sample-graph.mjs";

const seatLabels = Array.from({ length: 9 }, (_, i) => `${i + 1} ${i === 0 ? "seat" : "seats"}`);
const pricing = `<!doctype html><html lang="en"><meta charset="utf-8">
<title>Studio plans</title>
<style>
  * { box-sizing: border-box }
  body { margin: 0; min-height: 100vh; color: #18251c; background: #f1f3ea; font: 22px system-ui, sans-serif; display: grid; place-items: center }
  main { width: min(820px, 90vw); padding: 54px; border: 1px solid #c4cfbf; border-radius: 26px; background: #fffdf7 }
  h1 { font: 64px Georgia, serif; margin: 12px 0 }
  .price { font-size: 66px; margin: 36px 0 16px }
  #choice { color: #395d43; font-weight: 650; margin: 0 0 32px }
  .buttons { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px }
  button { min-height: 54px; border-radius: 12px; background: #e3e8dc; border: 1px solid #c4cfbf; color: inherit; font: 600 17px system-ui, sans-serif; cursor: pointer }
</style>
<main data-lov-id="src/pages/Pricing.tsx:14:4" data-component-name="Pricing">
  <p data-lov-id="src/pages/Pricing.tsx:15:6" data-component-name="Pricing">Studio plans</p>
  <h1 data-lov-id="src/pages/Pricing.tsx:16:6" data-component-name="Pricing">Team pricing</h1>
  <p class="price" id="price" data-lov-id="src/components/PriceTag.tsx:9:4" data-component-name="PriceTag">$0</p>
  <p id="choice" aria-live="polite" data-lov-id="src/pages/Pricing.tsx:18:6" data-component-name="Pricing">Choose your seats</p>
  <div class="buttons" data-lov-id="src/components/SeatPicker.tsx:21:4" data-component-name="SeatPicker">${seatLabels.map((label) => `<button type="button" data-lov-id="src/components/SeatPicker.tsx:23:8" data-component-name="SeatPicker">${label}</button>`).join("")}<button type="button" id="annual">Annual billing</button></div>
</main>
<script>
  // "Annual billing" is a shared Button that SeatPicker uses, as React 18
  // records it, so a note on it shows both places
  function SeatPicker() {}
  const button = { tag: 11, type: { displayName: "Button" }, _debugOwner: { tag: 0, type: SeatPicker }, _debugSource: { fileName: "src/components/SeatPicker.tsx", lineNumber: 27 } };
  const annual = document.getElementById("annual");
  annual.__reactFiber$sample = { tag: 5, stateNode: annual, return: button, _debugOwner: button, _debugSource: { fileName: "src/components/ui/button.tsx", lineNumber: 46 } };
</script></html>`;

// out: the folder the page that shows this graph is written to; options
// are sampleGraph's
export async function picturedSampleGraph(out, options = {}) {
  const graph = sampleGraph(options);
  const server = createServer((req, res) => { res.setHeader("content-type", "text/html; charset=utf-8"); res.end(pricing); });
  await new Promise((resolve, reject) => server.listen(0, "127.0.0.1", resolve).once("error", reject));
  await mkdir(join(out, "shots"), { recursive: true });
  const browser = await launchBrowser();
  try {
    const shoot = async (width, height, shot) => {
      const context = await browser.newContext({ viewport: { width, height } });
      const page = await context.newPage();
      await page.goto(`http://127.0.0.1:${server.address().port}/pricing`);
      await page.screenshot({ path: join(out, shot) });
      const parts = await recordElements(page, null);
      await context.close();
      return parts;
    };
    const desktop = await shoot(1280, 800, "shots/member-pricing.png");
    const phone = await shoot(390, 844, "shots/member-pricing-phone.png");
    const node = graph.nodes.find((n) => n.id === "p:member:/pricing");
    Object.assign(node.evidence.find((e) => e.kind === "browser"), {
      profiles: { desktop: "shots/member-pricing.png", phone: "shots/member-pricing-phone.png" },
      outcomes: { desktop: { status: "captured" }, tablet: { status: "timeout", reason: "Not taken for the sample" }, phone: { status: "captured" } },
      elements: { desktop, phone },
    });
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
  return graph;
}
