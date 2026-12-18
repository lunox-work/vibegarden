// Screen sizes over an open page without a live frame (a saved file): the
// garden pictures desktop only, so Tablet and Phone show an older picture
// taken at that size, or say to start the app; a page with only its desktop
// picture has no sizes to pick
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../src/browser.mjs";
import { renderHtml } from "../src/render.mjs";
import { sampleGraph } from "./fixtures/sample-graph.mjs";

// A 1 × 1 PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

// A page opened from search: its field, or beside an open page its icon first
// Past a phone one button stands for the three sizes: a click on the size
// shown moves to the next (src/viewer/page.js), so a size is reached by
// clicking until it is the one shown
async function chooseSize(page, size) {
  for (let i = 0; i < 3; i++) {
    if (await page.locator(`#sizes [data-size="${size}"]`).getAttribute("aria-pressed") === "true") return;
    await page.locator('#sizes button[aria-pressed="true"]').click();
  }
  throw new Error(`no ${size} size to choose`);
}
async function pickPage(page, label) {
  const trigger = page.locator("#searchTrigger");
  if (await trigger.isVisible()) await trigger.click();
  await page.locator("#search").fill(label);
  await page.locator("#results li").filter({ hasText: label }).first().dispatchEvent("pointerdown");
}

test("Tablet and Phone show an older picture at that size, or say to start the app; desktop-only pages have no sizes", async (t) => {
  const out = await mkdtemp(join(tmpdir(), "vibegarden-sizes-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const graph = sampleGraph({ roles: ["guest"] });
  const page = (path) => graph.nodes.find((n) => n.path === path);
  const shot = (name) => `shots/${name}.png`;
  // Pricing: pictured before at tablet, its phone picture missed
  Object.assign(page("/pricing").evidence.find((e) => e.kind === "browser"), {
    screenshot: shot("pricing-desktop"),
    profiles: { desktop: shot("pricing-desktop"), tablet: shot("pricing-tablet") },
    outcomes: { desktop: { status: "captured" }, tablet: { status: "captured" }, phone: { status: "timeout", reason: "“Pricing” didn't show within 5 s" } },
  });
  // Home: pictured at desktop only, as the garden does now
  Object.assign(page("/").evidence.find((e) => e.kind === "browser"), { screenshot: shot("home-desktop"), profiles: { desktop: shot("home-desktop") }, outcomes: { desktop: { status: "captured" } } });
  // Sign up: an older entry with a tablet picture and no phone outcome
  Object.assign(page("/signup").evidence.find((e) => e.kind === "browser"), { screenshot: shot("signup-desktop"), profiles: { desktop: shot("signup-desktop"), tablet: shot("signup-tablet") } });
  await mkdir(join(out, "shots"), { recursive: true });
  for (const name of ["pricing-desktop", "pricing-tablet", "home-desktop", "signup-desktop", "signup-tablet"]) await writeFile(join(out, shot(name)), PNG);
  const file = join(out, "index.html");
  await writeFile(file, renderHtml(graph, { testHooks: true }));

  const browser = await launchBrowser();
  t.after(() => browser.close());
  const view = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const errors = [];
  view.on("pageerror", (e) => errors.push(e.message));
  await view.goto(pathToFileURL(file).href);
  await view.waitForFunction(() => window.vibegardenTest?.model);

  await pickPage(view, "Pricing");
  await view.locator("#sizes").waitFor({ state: "visible" });
  await chooseSize(view, "tablet");
  assert.equal(await view.locator("#view .frame img").getAttribute("src"), shot("pricing-tablet"));
  await chooseSize(view, "phone");
  assert.equal(await view.locator("#view .noshot p").textContent(), "No phone picture: “Pricing” didn't show within 5 s.", "an older picture's reason stays");
  assert.equal(await view.locator("#pointAsk").isHidden(), true, "nothing to point at");

  await pickPage(view, "Sign up");
  assert.equal(await view.locator("#view .noshot p").textContent(), "Start your app to see it at tablet and phone sizes.");

  // Home has no other size: it opens at desktop, without the icons
  await pickPage(view, "Home");
  await view.locator("#view .frame img").waitFor();
  assert.equal(await view.locator("#sizes").isHidden(), true);
  assert.equal(await view.locator("#view .frame img").getAttribute("src"), shot("home-desktop"));
  assert.equal(await view.locator("#liveMark").isHidden(), true, "a saved file has no live frame");
  assert.deepEqual(errors, []);
});
