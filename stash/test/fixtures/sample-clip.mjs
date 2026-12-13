// Record a small pricing page so the preview shows actual changes in a clip.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { basename, join } from "node:path";
import { runTests } from "../../src/tests/index.mjs";
import { launchBrowser } from "../../src/browser.mjs";
import { recordElements } from "../../src/elements.mjs";
import { sampleGraph } from "./sample-graph.mjs";

const seatLabels = Array.from({ length: 9 }, (_, i) => `${i + 1} ${i === 0 ? "seat" : "seats"}`);
const adjustments = [...seatLabels, "Annual billing"];
const pricing = (annualPrice) => `<!doctype html><html lang="en"><meta charset="utf-8">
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
  button[aria-pressed="true"] { background: #245236; color: white }
</style>
<main data-lov-id="src/pages/Pricing.tsx:14:4" data-component-name="Pricing">
  <p data-lov-id="src/pages/Pricing.tsx:15:6" data-component-name="Pricing">Studio plans</p>
  <h1 data-lov-id="src/pages/Pricing.tsx:16:6" data-component-name="Pricing">Team pricing</h1>
  <p class="price" id="price" data-lov-id="src/components/PriceTag.tsx:9:4" data-component-name="PriceTag">$0</p>
  <p id="choice" aria-live="polite" data-lov-id="src/pages/Pricing.tsx:18:6" data-component-name="Pricing">Choose your seats</p>
  <div class="buttons" data-lov-id="src/components/SeatPicker.tsx:21:4" data-component-name="SeatPicker">${seatLabels.map((label) => `<button type="button" aria-pressed="false" data-lov-id="src/components/SeatPicker.tsx:23:8" data-component-name="SeatPicker">${label}</button>`).join("")}<button type="button" aria-pressed="false" id="annual">Annual billing</button></div>
</main>
<script>
  // "Annual billing" is a shared Button that SeatPicker uses, as React 18
  // records it, so a note on it shows both places
  function SeatPicker() {}
  const button = { tag: 11, type: { displayName: "Button" }, _debugOwner: { tag: 0, type: SeatPicker }, _debugSource: { fileName: "src/components/SeatPicker.tsx", lineNumber: 27 } };
  const annual = document.getElementById("annual");
  annual.__reactFiber$sample = { tag: 5, stateNode: annual, return: button, _debugOwner: button, _debugSource: { fileName: "src/components/ui/button.tsx", lineNumber: 46 } };
  const buttons = [...document.querySelectorAll("button")];
  buttons.forEach((button, index) => {
    button.onclick = () => {
      buttons.forEach((other) => other.setAttribute("aria-pressed", String(other === button)));
      document.getElementById("price").textContent = "$" + (index === 9 ? ${annualPrice} : (index + 1) * 10);
      document.getElementById("choice").textContent = (index + 1) + " of 10 · " + button.textContent;
    };
  });
</script></html>`;

const open = { goto: "/pricing" };
const click = (name) => ({ click: { role: "button", name } });

// Pricing's own pictures, at desktop and phone sizes, with their parts, so
// Point and ask has a real page to point at
async function pricingPictures(graph, out, baseUrl) {
  await mkdir(join(out, "shots"), { recursive: true });
  const browser = await launchBrowser();
  try {
    const shoot = async (width, height, shot) => {
      const context = await browser.newContext({ viewport: { width, height } });
      const page = await context.newPage();
      await page.goto(`${baseUrl}/pricing`);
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
  }
}

export async function recordedSampleGraph(out, { pace = 0, history = false, pictures = false } = {}) {
  const graph = sampleGraph();
  const leaves = graph.nodes.filter((node) => node.type === "test" && node.role === "member" && node.path === "/pricing");
  const works = leaves.find((node) => node.status === "passed");
  const broken = leaves.find((node) => node.status === "failed");
  let plansOpened = 0, annualPrice = 72;
  const server = createServer((req, res) => {
    res.setHeader("content-type", "text/html; charset=utf-8");
    if (req.url === "/pricing?fresh" && plansOpened++ === 0) return res.end("<h1>Please try again</h1>");
    res.end(pricing(annualPrice));
  });
  await new Promise((resolve, reject) => server.listen(0, "127.0.0.1", resolve).once("error", reject));
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const sample = { role: "member", page: "/pricing", writes: false };
    const roles = [{ name: "member", storageState: { cookies: [], origins: [] } }];
    const [failedRun, passedRun] = await runTests({
      baseUrl, out, expectMs: 150, pace,
      roles,
      tests: [
        { ...sample, id: broken.test, steps: [open, ...adjustments.map(click)], expect: [{ visible: { text: "$45" } }] },
        { ...sample, id: works.test, steps: [{ goto: "/pricing?fresh" }], expect: [{ visible: { role: "heading", name: "Team pricing" } }] },
      ],
    });
    assert.equal(failedRun.status, "failed");
    assert.equal(passedRun.status, "passed");
    assert.equal(passedRun.flaky, true);
    for (const [node, result] of [[broken, failedRun], [works, passedRun]]) {
      const { clip, steps, expect, visits, flaky } = result;
      assert.ok(clip, result.clipError ?? `the recorded sample has a clip for ${node.label}`);
      Object.assign(node, { clip, steps, expect, visits, flaky, broken: result.broken });
    }
    if (pictures) await pricingPictures(graph, out, baseUrl);
    if (history) {
      annualPrice = 45;
      const stage = await mkdtemp(join(out, ".sample-history-"));
      try {
        const [previous] = await runTests({
          baseUrl, out: stage, roles, pace, retry: false,
          tests: [{ ...sample, id: broken.test, steps: [open, click("9 seats"), click("Annual billing")], expect: [{ visible: { text: "$45" } }] }],
        });
        assert.equal(previous.status, "passed");
        assert.ok(previous.clip, previous.clipError);
        addSampleHistory(graph, broken, await archiveSampleClip(out, stage, previous));
      } finally {
        await rm(stage, { recursive: true, force: true });
      }
    }
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  graph.out = out;
  return graph;
}

const linesFor = (steps, expect) => ({ steps: steps.map((step) => step.text), checks: expect.map((check) => check.text) });
const snapshot = (node, n) => ({ n, status: node.status, lines: linesFor(node.steps, node.expect) });

async function archiveSampleClip(out, stage, { clip, steps, expect }) {
  const folder = "history/clips";
  await mkdir(join(out, folder), { recursive: true });
  const stem = basename(clip.video, ".webm");
  const saved = { video: `${folder}/${stem}.1.webm`, captions: `${folder}/${stem}.1.vtt`, poster: null };
  if (clip.poster) {
    saved.poster = `${folder}/${stem}.1.png`;
    await rename(join(stage, clip.poster), join(out, saved.poster));
  }
  await Promise.all(["video", "captions"].map((kind) => rename(join(stage, clip[kind]), join(out, saved[kind]))));
  return { n: 1, clip: saved, lines: linesFor(steps, expect), steps: steps.map((step) => ({ ...step, screenshot: null })), expect };
}

function addSampleHistory(graph, broken, worked) {
  const find = (role, label) => graph.nodes.find((node) => node.type === "test" && node.role === role && node.label === label);
  const checked = find("member", "Signing up opens verify");
  checked.steps[1].text = "Click Create account";
  checked.expect = [{ text: "The text “Check your inbox” shows", held: true }];
  const fixed = find("member", "Recent projects are listed");
  const edited = find("guest", "Docs open");
  const change = (node, kind, before, saved) => {
    const row = { kind, key: `${node.role}:${node.test}`, role: node.role, id: node.test,
      nodeId: node.id, page: node.path, label: node.label, run: 2, before, after: snapshot(node, 2), ...(saved ? { worked: saved } : {}) };
    node.change = row;
    return row;
  };
  graph.run = { n: 2, full: true, commit: null, comparedWith: 1 };
  graph.changes = [
    change(checked, "check-changed", { ...snapshot(checked, 1), status: "failed", lines: { steps: checked.steps.map((step) => step.text), checks: ["The text “Verification sent” shows"] } }),
    change(broken, "broke", { n: 1, status: "passed", lines: worked.lines }, worked),
    change(fixed, "fixed", { ...snapshot(fixed, 1), status: "failed" }),
    change(edited, "edited", { ...snapshot(edited, 1), lines: linesFor(edited.steps.slice(0, 1), edited.expect) }),
  ];
  const pending = graph.nodes.find((node) => node.type === "test" && node.status === "not-run");
  pending.lastRun = { n: 1, status: "passed" };
}
