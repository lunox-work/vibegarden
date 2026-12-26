// Chinese New Year on the tree (src/viewer/new-year.js, plum.js): a plum in
// flower with a red pocket for each page and a gold ingot for each plot, on by
// itself in its season, and to be had beside Christmas from December
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../src/browser.mjs";
import { renderHtml } from "../src/render.mjs";
import { sampleGraph, withNursery } from "./fixtures/sample-graph.mjs";
import { picturedSampleGraph } from "./fixtures/sample-pictures.mjs";

// The date alone decides here (test/fixtures/own-sessions.mjs)
delete process.env.VIBEGARDEN_CHRISTMAS;
delete process.env.VIBEGARDEN_LUNAR_NEW_YEAR;
let browser, dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "vibegarden-new-year-"));
  await writeFile(join(dir, "index.html"), renderHtml(sampleGraph(), { testHooks: true }));
  await writeFile(join(dir, "plots.html"), renderHtml(withNursery(await picturedSampleGraph(dir, { roles: ["guest", "member"] })), { testHooks: true }));
  browser = await launchBrowser();
});
after(async () => { await browser?.close(); await rm(dir, { recursive: true, force: true }); });

async function gardenOn(t, day, { file = "index.html", ...options } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", colorScheme: "light", timezoneId: "UTC", ...options });
  t.after(() => context.close());
  const page = await context.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.setFixedTime(new Date(`${day}T12:00:00Z`));
  await page.goto(pathToFileURL(join(dir, file)).href);
  await page.waitForFunction(() => document.querySelectorAll(".pt").length);
  return { page, errors, star: page.locator("#festive"), flower: page.locator("#festiveNewYear") };
}
const kind = (page) => page.evaluate(() => (vibegardenTest.model.fir ? "fir" : vibegardenTest.model.plum ? "plum" : "leafy"));
// Where the pages standing on the tree are, not those on the ground
const places = (page) => page.evaluate(() => {
  const standing = (n) => { for (let k = n; k; k = k.parent ? vibegardenTest.model.info.get(k.parent.id) : null) if (k.lie) return false; return true; };
  return vibegardenTest.model.branches.filter(standing).map((n) => ({ path: n.page.path, x: n.pos.x, y: n.pos.y }));
});

test("each season has its own tree by itself, and both switches stay from December to the Lantern Festival", async (t) => {
  // New Year's Day: 6 February 2027 and 3 February 2030, where Intl's Chinese calendar is a day out; 23 January 2031, near the earliest it comes
  const days = [["2026-11-30", "leafy", false], ["2026-12-25", "fir", true], ["2027-01-22", "leafy", true], ["2027-01-23", "plum", true], ["2027-02-20", "plum", true], ["2027-02-21", "leafy", false], ["2030-01-19", "leafy", true], ["2030-02-17", "plum", true], ["2031-01-06", "fir", true], ["2031-01-09", "plum", true]];
  await Promise.all(days.map(async ([day, tree, there]) => {
    const { page, errors, star, flower } = await gardenOn(t, day);
    assert.equal(await kind(page), tree, day);
    assert.deepEqual([await star.isVisible(), await flower.isVisible()], [there, there], day);
    assert.deepEqual(errors, []);
  }));
});

test("one is on at most, off goes back to the ordinary tree, and the choice is remembered", async (t) => {
  const { page, errors, star, flower } = await gardenOn(t, "2026-12-25");
  const on = async () => [await star.getAttribute("aria-checked"), await flower.getAttribute("aria-checked"), await kind(page)];
  const again = async () => { await page.reload(); await page.waitForFunction(() => document.querySelectorAll(".pt").length); return on(); };
  assert.equal(await flower.getAttribute("role"), "switch");
  assert.equal(await flower.getAttribute("aria-label"), "Chinese New Year mode");
  assert.equal(await flower.getAttribute("title"), "Turn Chinese New Year on");
  assert.deepEqual(await on(), ["true", "false", "fir"]);
  await flower.click();
  assert.equal(await flower.getAttribute("title"), "Turn Chinese New Year off");
  assert.deepEqual(await on(), ["false", "true", "plum"]);
  assert.deepEqual(await again(), ["false", "true", "plum"], "remembered");
  await flower.click();
  assert.deepEqual(await on(), ["false", "false", "leafy"]);
  assert.deepEqual(await again(), ["false", "false", "leafy"], "remembered");
  await star.click();
  assert.deepEqual(await on(), ["true", "false", "fir"]);
  // Back to Christmas's own: the New Year still comes by itself
  await page.clock.setFixedTime(new Date("2027-02-06T12:00:00Z"));
  assert.deepEqual(await again(), ["false", "true", "plum"]);
  assert.deepEqual(errors, []);
});

test("the plum has every page of the ordinary tree on a crown of its own, and a page opens from its red pocket", async (t) => {
  const { page, errors, flower } = await gardenOn(t, "2027-02-06");
  const plum = await places(page);
  await flower.click();
  const leafy = await places(page);
  assert.ok(plum.length > 5);
  assert.deepEqual(plum.map((p) => p.path).sort(), leafy.map((p) => p.path).sort());
  // Wider and lower, sweeping to the right from a trunk that leans to the left
  const span = (list, k) => Math.max(...list.map((p) => p[k])) - Math.min(...list.map((p) => p[k])), home = (list) => list.find((p) => p.path === "/");
  assert.ok(span(plum, "x") > span(leafy, "x") * 1.2, `${span(plum, "x")} wide, the ordinary tree ${span(leafy, "x")}`);
  assert.ok(span(plum, "y") < span(leafy, "y"), `${span(plum, "y")} tall, the ordinary tree ${span(leafy, "y")}`);
  assert.ok(home(leafy).x === 0 && home(plum).x < 0 && home(plum).y === home(leafy).y);
  assert.ok(Math.max(...plum.map((p) => p.x)) > -Math.min(...plum.map((p) => p.x)) * 1.2);
  await flower.click();
  await page.waitForFunction(() => { const n = vibegardenTest.model.branches.find((b) => b.page.path === "/pricing"), p = vibegardenTest.nodeOnScreen(n); return vibegardenTest.nodeAt(p.x, p.y) === n; });
  const at = await page.evaluate(() => { const n = vibegardenTest.model.branches.find((b) => b.page.path === "/pricing"), p = vibegardenTest.nodeOnScreen(n), end = vibegardenTest.toScreen(n.segment.to.x, n.segment.to.y), r = document.getElementById("tree").getBoundingClientRect(); return { x: p.x + r.x, y: p.y + r.y, hangs: p.y - end.y }; });
  assert.ok(at.hangs > 10, `it hangs ${at.hangs} px under its branch`);
  await page.mouse.click(at.x, at.y);
  await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "replay" && document.getElementById("replayTitle").textContent === "Pricing");
  assert.equal(await flower.isVisible(), false);
  assert.deepEqual(errors, []);
});

test("pockets are red, ingots gold and leaves blossom, with nothing of them on the ordinary tree", async (t) => {
  const { page, errors, flower } = await gardenOn(t, "2027-02-06", { file: "plots.html" });
  const worn = async () => {
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))));
    return page.evaluate(() => {
      const c = document.getElementById("tree"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, out = { red: 0, pink: 0, green: 0 };
      for (let i = 0; i < d.length; i += 4) {
        const [r, g, b] = [d[i], d[i + 1], d[i + 2]];
        if (r > 195 && g < 70 && b < 80) out.red++;
        // plum4 and leaf3 (theme.js)
        if (r === 239 && g === 179 && b === 195) out.pink++;
        if (r === 85 && g === 120 && b === 70) out.green++;
      }
      const standing = (n) => { for (let k = n; k; k = k.parent ? vibegardenTest.model.info.get(k.parent.id) : null) if (k.lie) return false; return true; };
      return { ...out, shapes: [...new Set(vibegardenTest.model.branches.filter(standing).flatMap((n) => n.crown?.leaves.map((l) => l[10] ?? "leaf") ?? []))].sort(), gifts: vibegardenTest.model.gifts?.length ?? 0, plots: new Set(vibegardenTest.model.ground.filter((k) => k.lie.kind === "sapling").map((k) => k.lie.bed?.group ?? k.page.id)).size };
    });
  };
  const on = await worn();
  assert.ok(on.red > 100 && on.pink > 100, JSON.stringify(on));
  assert.equal(on.green, 0);
  assert.deepEqual(on.shapes, ["bloom", "bud"]);
  assert.ok(on.gifts > 0 && on.gifts === on.plots, `${on.gifts} ingots for ${on.plots} plots`);
  await flower.click();
  const off = await worn();
  assert.deepEqual([off.red, off.pink, off.shapes, off.gifts], [0, 0, ["leaf"], 0]);
  assert.ok(off.green > 100);
  assert.deepEqual(errors, []);
});

test("an ingot is larger the more pages it has, and stands clear of the others, in the same place each time", async (t) => {
  const { page, errors } = await gardenOn(t, "2027-02-06", { file: "plots.html" });
  const spots = async () => { await page.waitForFunction(() => vibegardenTest.model.gifts?.length); return page.evaluate(() => vibegardenTest.model.gifts.map((g) => ({ key: g.key, pages: g.fs.length, wide: g.wide / g.unit, x: g.at.x / g.unit, y: g.at.y / g.unit }))); };
  const at = await spots();
  assert.ok(at.length > 1);
  for (const [i, a] of at.entries()) for (const b of at.slice(i + 1)) {
    const wide = (a.wide + b.wide) / 2;
    assert.ok(Math.hypot((a.x - b.x) / wide, (a.y - b.y) / (wide * 0.7)) > 0.92, `${a.key} and ${b.key} apart`);
    assert.ok((a.pages - b.pages) * (a.wide - b.wide) >= 0, `${a.key} and ${b.key} by their pages`);
  }
  // One page's is about as wide as its present: 1.6 of the same measure
  assert.ok(at.filter((g) => g.pages === 1).every((g) => g.wide < 2) && at.some((g) => g.pages > 1 && g.wide > 2), JSON.stringify(at));
  await page.reload();
  assert.deepEqual(await spots(), at);
  assert.deepEqual(errors, []);
});

test("a press on a gold ingot opens its plot", async (t) => {
  const { page, errors } = await gardenOn(t, "2027-02-06", { file: "plots.html" });
  await page.waitForFunction(() => vibegardenTest.model.gifts?.length);
  const at = await page.evaluate(() => { const g = vibegardenTest.model.gifts.at(-1), p = vibegardenTest.toScreen(g.at.x, g.at.y + g.unit * 0.3), r = document.getElementById("tree").getBoundingClientRect(); return { x: p.x + r.x, y: p.y + r.y, key: g.key }; });
  await page.mouse.click(at.x, at.y);
  await page.waitForFunction((key) => vibegardenTest.bedOpen?.key === key, at.key);
  assert.deepEqual(errors, []);
});

test("the tree moves between all three with every page on it, and the people keep their coats", async (t) => {
  const { page, errors, star, flower } = await gardenOn(t, "2026-12-25", { reducedMotion: "no-preference", file: "plots.html" });
  const sane = (at) => page.evaluate((at) => { const m = vibegardenTest.moveFrame(at); return !m || m.branches.every((n) => Number.isFinite(n.pos.x + n.pos.y + n.arc1)); }, at);
  for (const [button, tree] of [[flower, "plum"], [flower, "leafy"], [flower, "plum"], [star, "fir"]]) {
    await button.click();
    for (const at of [0.1, 0.45, 0.55, 0.9]) assert.ok(await sane(at), `${tree} at ${at}`);
    await page.waitForFunction(() => !vibegardenTest.reshaping);
    assert.equal(await kind(page), tree);
  }
  await flower.click();
  const coats = await page.evaluate(() => { document.getElementById("appMenu").showPopover(); return [...document.querySelectorAll(".app-menu-user .coat")].map((c) => c.style.getPropertyValue("--coat-day")); });
  assert.ok(coats.length >= 2 && !coats.includes("#a92f3c"), JSON.stringify(coats));
  assert.deepEqual(errors, []);
});

test("one season's tree turns into another a little at a time, and back again from where it is", async (t) => {
  const { page, errors, flower } = await gardenOn(t, "2026-12-25", { reducedMotion: "no-preference", file: "plots.html" });
  // Between a plum and a fir: how much of each tree's leaves, wood and nodes shows
  await flower.click();
  await page.waitForFunction(() => !vibegardenTest.reshaping);
  // Pressed and looked at in one go: the move is over in half a second
  const seen = await page.evaluate(() => (document.getElementById("festive").click(), Array.from({ length: 49 }, (_, i) => {
    const m = vibegardenTest.moveFrame((i + 1) / 50), open = (x) => x.branches.reduce((s, n) => s + x.foliage.get(n).leaves, 0) / x.branches.length;
    return { fir: open(m), plum: open(m.twin), wood: Math.max(m.foliage.veil, m.twin.foliage.veil), apex: m.fir.apex, turned: m.branches.reduce((s, n) => s + n.turn.v, 0) / m.branches.length };
  })));
  for (let i = 1; i < seen.length; i++) for (const k of ["fir", "plum", "turned"]) assert.ok(Math.abs(seen[i][k] - seen[i - 1][k]) < 0.12, `${k} jumps at ${i}: ${seen[i - 1][k]} to ${seen[i][k]}`);
  assert.ok(seen[0].plum > 0.95 && seen[0].fir < 0.05 && seen.at(-1).plum < 0.05 && seen.at(-1).fir > 0.95, JSON.stringify([seen[0], seen.at(-1)]));
  assert.ok(seen.every((s) => s.fir + s.plum > 0.6 && s.wood === 1), "the tree never stands bare");
  assert.ok(seen.at(-1).apex > seen[0].apex, "the fir rises");
  await page.waitForFunction(() => !vibegardenTest.reshaping);
  // Pressed again on the way: back where it came from; and on to the third
  const press = (...ids) => page.evaluate(async (ids) => { for (const id of ids) { document.getElementById(id).click(); await new Promise((r) => setTimeout(r, 350)); } }, ids);
  for (const [ids, tree] of [[["festiveNewYear", "festive"], "fir"], [["festiveNewYear", "festiveNewYear"], "leafy"], [["festiveNewYear", "festiveNewYear", "festiveNewYear"], "plum"], [["festive", "festiveNewYear", "festiveNewYear"], "leafy"]]) {
    await press(...ids);
    await page.waitForFunction(() => !vibegardenTest.reshaping);
    assert.equal(await kind(page), tree, ids.join(", "));
  }
  assert.deepEqual(errors, []);
});

test("an open plot's young trees are the season's, at rest the ingots and presents where they were, and a switch turns them", async (t) => {
  const { page, errors, star, flower } = await gardenOn(t, "2026-12-25", { reducedMotion: "no-preference", file: "plots.html" });
  const trees = () => page.evaluate(() => vibegardenTest.model.ground.filter((f) => f.lie.bed?.group === vibegardenTest.bedOpen?.key).map((f) => (f.lie.tree.fir ? "fir" : f.lie.tree.plum ? "plum" : "leafy")));
  const seats = () => page.evaluate(() => vibegardenTest.model.ground.filter((f) => f.lie.bed).map((f) => [f.page.path, f.lie.bed.group, ...[f.lie.foot.x, f.lie.foot.y, f.lie.bed.k].map((v) => +v.toFixed(3))]));
  const settled = async (tree) => { await page.waitForFunction(() => !vibegardenTest.reshaping && document.querySelector(".app").dataset.nursery !== "moving"); assert.equal(await kind(page), tree); };
  await settled("fir");
  const fir = await seats();
  await star.click(); await settled("leafy");
  assert.deepEqual(await seats(), fir, "a plot rests in the same place, at the same size, in every season");
  await flower.click(); await settled("plum");
  assert.deepEqual(await seats(), fir);
  const key = await page.evaluate(() => { const g = vibegardenTest.model.gifts.find((g) => g.fs.length > 1); vibegardenTest.openBed(g.key); return g.key; });
  await page.waitForFunction(() => vibegardenTest.bedOpen && !vibegardenTest.bedMoving);
  assert.ok((await trees()).length > 1 && (await trees()).every((k) => k === "plum"), `${await trees()}`);
  // Turned with the plot open, twice on the way too: it stays open, its trees the new season's
  await star.click();
  await settled("fir");
  assert.ok((await trees()).every((k) => k === "fir"), `${await trees()}`);
  await page.evaluate(async () => { for (const id of ["festiveNewYear", "festive", "festive"]) { document.getElementById(id).click(); await new Promise((r) => setTimeout(r, 200)); } });
  await settled("leafy");
  assert.ok((await trees()).every((k) => k === "leafy"), `${await trees()}`);
  await flower.click(); await settled("plum");
  assert.equal(await page.evaluate(() => vibegardenTest.bedOpen?.key), key);
  // Each page is under its pocket, hung from its young tree
  const at = await page.evaluate(() => { const f = vibegardenTest.model.ground.find((f) => f.lie.bed?.group === vibegardenTest.bedOpen.key), p = vibegardenTest.nodeOnScreen(f), end = vibegardenTest.toScreen(f.pos.x, f.pos.y); return { x: p.x, y: p.y, drop: p.y - end.y, path: f.page.path, hit: vibegardenTest.nodeAt(p.x, p.y)?.page.path }; });
  assert.ok(at.drop > 8 && at.hit === at.path, JSON.stringify(at));
  assert.deepEqual(errors, []);
});
