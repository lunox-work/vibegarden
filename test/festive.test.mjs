// Christmas on the tree (src/viewer/festive.js, fir.js): a fir with a star,
// lights and snow, on by itself in season, off and on with one button that is
// remembered. Chinese New Year has its own tests (new-year.test.mjs)
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../src/browser.mjs";
import { renderHtml } from "../src/render.mjs";
import { sampleGraph } from "./fixtures/sample-graph.mjs";

// The date alone decides here (test/fixtures/own-sessions.mjs)
delete process.env.VIBEGARDEN_CHRISTMAS;
delete process.env.VIBEGARDEN_LUNAR_NEW_YEAR;
let browser, dir, url;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "vibegarden-festive-"));
  await writeFile(join(dir, "index.html"), renderHtml(sampleGraph(), { testHooks: true }));
  url = pathToFileURL(join(dir, "index.html")).href;
  browser = await launchBrowser();
});
after(async () => { await browser?.close(); await rm(dir, { recursive: true, force: true }); });

// The garden on a given day, by day and with reduced motion
async function gardenOn(t, day, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", colorScheme: "light", timezoneId: "UTC", ...options });
  t.after(() => context.close());
  const page = await context.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.setFixedTime(new Date(`${day}T12:00:00Z`));
  await page.goto(url);
  await page.waitForFunction(() => document.querySelectorAll(".pt").length);
  return { page, errors, button: page.locator("#festive") };
}
// How much of the star and of the lights is on the canvas, by their own
// colours (star and lightCore in theme.js), which nothing else there has.
// The rest of the canvas is never quite still, so it can't be compared whole
const dressing = async (page) => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))));
  return page.evaluate(() => {
    const c = document.getElementById("tree"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, out = { star: 0, lights: 0 };
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] === 240 && d[i + 1] === 191 && d[i + 2] === 69) out.star++;
      if (d[i] === 255 && d[i + 1] === 246 && d[i + 2] === 216) out.lights++;
    }
    return out;
  });
};
const BARE = { star: 0, lights: 0 };

test("in season the tree is dressed, and one button undresses it for good", async (t) => {
  const { page, errors, button } = await gardenOn(t, "2026-12-23");
  assert.equal(await button.getAttribute("role"), "switch");
  assert.equal(await button.getAttribute("aria-label"), "Christmas mode");
  assert.equal(await button.getAttribute("aria-checked"), "true");
  assert.equal(await button.getAttribute("title"), "Turn Christmas off");
  const dressed = await dressing(page);
  assert.ok(dressed.star > 50 && dressed.lights > 5, JSON.stringify(dressed));
  await button.click();
  assert.equal(await button.getAttribute("aria-checked"), "false");
  assert.equal(await button.getAttribute("title"), "Turn Christmas on");
  assert.deepEqual(await dressing(page), BARE);
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll(".pt").length);
  assert.equal(await button.getAttribute("aria-checked"), "false", "remembered");
  assert.deepEqual(await dressing(page), BARE);
  await button.click();
  const again = await dressing(page);
  assert.ok(again.star > 50 && again.lights > 5, JSON.stringify(again));
  assert.deepEqual(errors, []);
});

test("Christmas is on by itself from December to 6 January, its switch stays until the Lantern Festival, and the rest of the year has no sign of it", async (t) => {
  await Promise.all([["2026-11-30", false, false], ["2026-12-01", true, true], ["2027-01-06", true, true], ["2027-01-07", false, true], ["2027-02-20", false, true], ["2027-02-21", false, false]].map(async ([day, on, there]) => {
    const { page, errors, button } = await gardenOn(t, day);
    assert.equal(await button.isVisible(), there, day);
    assert.equal(await page.evaluate(() => document.querySelector(".app").hasAttribute("data-season")), there, day);
    assert.equal((await dressing(page)).star > 0, on, day);
    assert.deepEqual(errors, []);
  }));
});

// Where the pages stand, by path
const places = (page) => page.evaluate(() => vibegardenTest.model.branches.map((n) => ({ path: n.page.path, x: n.pos.x, y: n.pos.y, off: !!n.lie || !!n.off, label: !!n.el })));

test("the fir has every page of the round tree, inside a shape that narrows to its star, and the button swaps one for the other", async (t) => {
  const { page, button } = await gardenOn(t, "2026-12-23");
  const fir = await places(page), f = await page.evaluate(() => vibegardenTest.model.fir);
  const up = fir.filter((p) => !p.off && p.path !== "/");
  for (const p of up) {
    const half = f.wide * (1 - (p.y - f.foot) / (f.apex - f.foot));
    assert.ok(p.y < f.apex, `${p.path} is under the star`);
    assert.ok(Math.abs(p.x) <= half + 60, `${p.path} at ${p.x} is out of the fir, ${half} wide there`);
  }
  assert.ok(up.some((p) => p.x < 0) && up.some((p) => p.x > 0), "boughs to both sides");
  await button.click();
  await page.waitForFunction(() => !vibegardenTest.model.fir);
  const round = await places(page);
  assert.deepEqual(round.map((p) => p.path).sort(), fir.map((p) => p.path).sort());
  assert.deepEqual(round.filter((p) => p.label).map((p) => p.path).sort(), fir.filter((p) => p.label).map((p) => p.path).sort());
  await button.click();
  await page.waitForFunction(() => vibegardenTest.model.fir);
  assert.deepEqual(await places(page), fir, "the same fir again");
});

test("a page on the fir opens from its node, and the button stays with the tree", async (t) => {
  const { page, errors, button } = await gardenOn(t, "2026-12-23");
  // Its pages take a click once the tree is grown, a frame or more after its labels are there
  await page.waitForFunction(() => { const n = vibegardenTest.model.branches.find((b) => b.page.path === "/pricing"), p = vibegardenTest.nodeOnScreen(n); return vibegardenTest.nodeAt(p.x, p.y) === n; });
  const at = await page.evaluate(() => { const n = vibegardenTest.model.branches.find((b) => b.page.path === "/pricing"), p = vibegardenTest.nodeOnScreen(n), r = document.getElementById("tree").getBoundingClientRect(); return { x: p.x + r.x, y: p.y + r.y }; });
  await page.mouse.click(at.x, at.y);
  await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "replay" && document.getElementById("replayTitle").textContent === "Pricing");
  assert.equal(await button.isVisible(), false);
  assert.deepEqual(errors, []);
});

test("the people are dressed while it is on, and only Santa changes the colour they are known by", async (t) => {
  const { page, errors, button } = await gardenOn(t, "2026-12-23");
  const coats = () => page.evaluate(() => {
    document.getElementById("appMenu").showPopover();
    const out = Object.fromEntries([...document.querySelectorAll(".app-menu-user")].map((r) => [r.querySelector(".app-menu-who").textContent, r.querySelector(".coat").style.getPropertyValue("--coat-day")]));
    document.getElementById("appMenu").hidePopover();
    return out;
  });
  const on = await coats();
  await button.click();
  const off = await coats();
  assert.ok(Object.keys(on).length >= 2);
  assert.deepEqual(Object.keys(on).filter((user) => on[user] !== off[user]).length, 1, JSON.stringify([on, off]));
  assert.ok(Object.values(on).includes("#a92f3c"));
  assert.deepEqual(errors, []);
});

test("a page that joins a live garden grows into the fir", async (t) => {
  const { page, errors } = await gardenOn(t, "2026-12-23", { reducedMotion: "no-preference" });
  const added = await page.evaluate(() => {
    const g = JSON.parse(document.getElementById("data").textContent), was = g.nodes.find((n) => n.path === "/pricing" && n.role === vibegardenTest.role);
    g.nodes.push({ ...was, id: `${was.id}-new`, path: "/pricing/new", label: "New" });
    vibegardenTest.applyGraph(g);
    return vibegardenTest.model.branches.some((n) => n.page.path === "/pricing/new");
  });
  assert.equal(added, true);
  await page.waitForFunction(() => !vibegardenTest.reshaping);
  assert.ok(await page.evaluate(() => vibegardenTest.model.fir && vibegardenTest.model.branches.every((n) => Number.isFinite(n.pos.x + n.pos.y))));
  assert.deepEqual(errors, []);
});

test("on a phone both footer buttons fit beside the line, clear of each other", async (t) => {
  const { page, button } = await gardenOn(t, "2026-12-23", { viewport: { width: 390, height: 844 } });
  const star = await page.locator("#festiveLooks").boundingBox(), sun = await page.locator("#theme").boundingBox(), line = await page.locator("#headLine, #wallLine").evaluateAll((ls) => Math.max(0, ...ls.filter((l) => !l.hidden && l.textContent).map((l) => { const r = document.createRange(); r.selectNodeContents(l); return r.getBoundingClientRect().right; })));
  assert.ok(star.x + star.width <= sun.x + 0.5 && sun.x + sun.width <= 390);
  assert.ok(line <= star.x, `${line} runs under ${star.x}`);
});
