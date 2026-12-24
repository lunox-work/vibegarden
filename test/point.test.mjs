// Point and ask in a real browser: the parts of a page read from every way an
// app can say where its code is, and the viewer's notes on a real picture,
// from the first hover to the request an agent receives
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../src/browser.mjs";
import { recordElements } from "../src/elements.mjs";
import { renderHtml } from "../src/render.mjs";

import { cleanNote, notesPrompt, partLabel, PART_CAP, promptContext } from "../src/notes.mjs";
import { sampleGraph } from "./fixtures/sample-graph.mjs";

// A source map with one mapping, from a generated line and column to an
// original one, as a dev server inlines it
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
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const vlq = (n) => { let v = n < 0 ? (-n << 1) | 1 : n << 1, s = ""; do { let d = v & 31; v >>>= 5; if (v) d |= 32; s += B64[d]; } while (v); return s; };
const inlineMap = (source, [gl, gc], [ol, oc]) => `//# sourceMappingURL=data:application/json;base64,${Buffer.from(JSON.stringify({ version: 3, sources: [source], names: [], mappings: ";".repeat(gl - 1) + [gc - 1, 0, ol - 1, oc - 1].map(vlq).join("") })).toString("base64")}`;

async function serve(t, routes) {
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://localhost").pathname;
    const [type, body] = routes[path] ?? ["text/plain", "missing"];
    res.writeHead(routes[path] ? 200 : 404, { "content-type": `${type}; charset=utf-8` });
    res.end(body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  return `http://127.0.0.1:${server.address().port}`;
}

test("parts are read with their code place from tagger attributes, lovable-tagger, React 18 and React 19, and hidden, tiny and doubled ones are left out", async (t) => {
  const repo = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-parts-")));
  t.after(() => rm(repo, { recursive: true, force: true }));
  await mkdir(join(repo, "src"), { recursive: true });
  await writeFile(join(repo, "src", "NewCard.tsx"), "export {}\n");
  await mkdir(join(repo, "src", "components", "ui"), { recursive: true });
  for (const file of ["Navbar.tsx", "ui/button.tsx"]) await writeFile(join(repo, "src", "components", file), "export {}\n");
  let origin;
  const page = `<!doctype html><meta charset="utf-8"><title>Parts</title>
<style>body{margin:0;font:16px system-ui} section{padding:20px} button{margin:4px}</style>
<main>
  <h1>Plans</h1>
  <div data-lov-id="src/pages/Index.tsx:11:2" data-component-name="Hero"><button data-lov-id="src/pages/Index.tsx:12:4" data-component-name="Hero">Start</button></div>
  <section id="tagged"><p>Tagged by lovable-tagger</p></section>
  <section id="old"><button id="oldButton">Old React</button></section>
  <section id="new"><button id="newButton">New React</button></section>
  <div id="wrap"><nav id="inner" aria-label="Main menu"><a href="/a">A</a></nav></div>
  <nav aria-label="Top"><button id="dash18">Dashboard</button><button id="dash19">Settings</button></nav>
  <div id="card"><h2 id="handed">Team</h2></div>
  <svg width="40" height="40"><rect width="40" height="40"/><circle r="5" cx="9" cy="9"/></svg>
  <button style="display:none">Gone</button><button style="visibility:hidden">Hidden</button>
  <button style="width:2px;height:2px;padding:0;border:0">.</button>
  <button style="position:absolute;top:3000px">Below the fold</button>
</main>
<script>
  document.getElementById("tagged")[Symbol.for("__jsxSource__")] = { fileName: "src/Tagged.tsx", lineNumber: 4, columnNumber: 2 };
  function OldCard() {}
  document.getElementById("oldButton").__reactFiber$abc = { _debugSource: { fileName: ${JSON.stringify(join(repo, "src", "Old.tsx"))}, lineNumber: 9 }, _debugOwner: { type: OldCard } };
  document.getElementById("newButton").__reactFiber$abc = { _debugOwner: { type: { displayName: "NewCard" } }, _debugStack: { stack: "Error: react-stack-top-frame\\n    at exports.jsxDEV (" + location.origin + "/node_modules/.vite/deps/react_jsx-dev-runtime.js?v=1:197:25)\\n    at NewCard (" + location.origin + "/src/NewCard.tsx:25:20)" } };
  // A shared Button's <button> is the whole component: its owner (Button,
  // a forwardRef) is used in Navbar. React 18 says so with sources, React 19
  // with stacks
  const stack = (fn, path) => ({ stack: "Error: react-stack-top-frame\\n    at exports.jsxDEV (" + location.origin + "/node_modules/.vite/deps/react_jsx-dev-runtime.js?v=1:197:25)\\n    at " + fn + " (" + location.origin + path + ")" });
  function Navbar() {}
  const fiber = (el, f) => { el.__reactFiber$abc = f; f.stateNode = el; return f; };
  const button18 = { tag: 11, type: { displayName: "Button" }, _debugOwner: { tag: 0, type: Navbar }, _debugSource: { fileName: ${JSON.stringify(join(repo, "src", "components", "Navbar.tsx"))}, lineNumber: 20 } };
  fiber(document.getElementById("dash18"), { tag: 5, return: { tag: 13, return: button18 }, _debugOwner: button18, _debugSource: { fileName: ${JSON.stringify(join(repo, "src", "components", "ui", "button.tsx"))}, lineNumber: 46 } });
  const button19 = { tag: 11, type: { displayName: "Button" }, _debugOwner: { tag: 0, type: Navbar }, _debugStack: stack("Navbar", "/src/components/Navbar.tsx:30:10") };
  // The owner recorded may be the other copy of the fiber React keeps
  fiber(document.getElementById("dash19"), { tag: 5, return: { tag: 10, return: button19 }, _debugOwner: { ...button19, alternate: button19 }, _debugStack: stack("Button", "/src/components/ui/button.tsx:50:12") });
  // A heading Pricing hands to a Card as children is no whole component
  function Pricing() {} function Card() {}
  const pricing = { tag: 0, type: Pricing };
  const card = fiber(document.getElementById("card"), { tag: 5, return: { tag: 0, type: Card, return: pricing } });
  fiber(document.getElementById("handed"), { tag: 5, return: card, _debugOwner: pricing, _debugSource: { fileName: ${JSON.stringify(join(repo, "src", "Pricing.tsx"))}, lineNumber: 7 } });
</script>`;
  const many = `<!doctype html><style>body{margin:0;display:grid;grid-template-columns:repeat(20,1fr);gap:2px;font:10px system-ui} p{margin:0}</style><body>${Array.from({ length: 200 }, (_, i) => `<p>Text ${i}</p>`).join("")}${Array.from({ length: 30 }, (_, i) => `<button>B${i}</button>`).join("")}</body>`;
  origin = await serve(t, {
    "/": ["text/html", page],
    "/many": ["text/html", many],
    "/src/NewCard.tsx": ["text/javascript", `// transformed\n${"\n".repeat(30)}${inlineMap("NewCard.tsx", [25, 20], [8, 7])}\n`],
    "/src/components/Navbar.tsx": ["text/javascript", `// transformed\n${"\n".repeat(40)}${inlineMap("Navbar.tsx", [30, 10], [21, 9])}\n`],
    "/src/components/ui/button.tsx": ["text/javascript", `// transformed\n${"\n".repeat(60)}${inlineMap("button.tsx", [50, 12], [46, 7])}\n`],
  });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const tab = await context.newPage();
  await tab.goto(origin + "/");
  const map = await recordElements(tab, repo);
  assert.deepEqual(map.viewport, [1280, 800]);
  const named = (name) => map.items.find((p) => p.name === name);
  assert.deepEqual(named("Start"), { ...named("Start"), file: "src/pages/Index.tsx", line: 12 }, "a tagger's attribute");
  assert.equal(map.items.find((p) => p.tag === "h1").name, "Plans");
  assert.equal(map.items.find((p) => p.tag === "main").name, "Plans", "a container is named by its one top heading");
  const tagged = map.items.find((p) => p.file === "src/Tagged.tsx");
  assert.equal(tagged?.line, 4, "lovable-tagger's record on the node");
  assert.deepEqual([named("Old React").file, named("Old React").line, named("Old React").component], ["src/Old.tsx", 9, "OldCard"], "React 18's source");
  assert.deepEqual([named("New React").file, named("New React").line, named("New React").component], ["src/NewCard.tsx", 8, "NewCard"], "React 19's stack, mapped through the module's source map");
  assert.equal(named("Old React").use, undefined, "a part inside its component has no other place");
  // A shared component's part: where it's used first, then where it's made
  for (const [name, line] of [["Dashboard", 20], ["Settings", 21]]) {
    const part = named(name);
    assert.deepEqual([part.file, part.line, part.component, part.use], ["src/components/ui/button.tsx", 46, "Button", { file: "src/components/Navbar.tsx", line, component: "Navbar" }], name);
    assert.equal(partLabel(part), `Navbar · Button “${name}”`);
  }
  assert.equal(named("Team").use, undefined, "children handed to a component are written where they are");
  assert.equal(named("Team").component, "Pricing");
  for (const gone of ["Gone", "Hidden", ".", "Below the fold"]) assert.equal(named(gone), undefined, gone);
  // The menu and its same-sized wrapper are one part; a picture is one part
  assert.equal(map.items.filter((p) => p.box.join() === named("Main menu").box.join()).length, 1);
  assert.equal(map.items.filter((p) => p.tag === "svg").length, 1);
  assert.equal(map.items.some((p) => p.tag === "rect" || p.tag === "circle"), false);
  // Each part's parent comes before it and holds it
  for (const p of map.items.filter((x) => Number.isInteger(x.parent))) {
    const up = map.items[p.parent];
    assert.ok(up.box[0] <= p.box[0] && up.box[1] <= p.box[1], `${partLabel(p)} sits in ${partLabel(up)}`);
  }
  assert.deepEqual([map.items[named("Start").parent].file, map.items[named("Start").parent].line], ["src/pages/Index.tsx", 11]);
  assert.ok(["attributes", "react"].includes(map.from), map.from);

  // Past the cap, controls are kept first, in page order, and the rest counted
  await tab.goto(origin + "/many");
  const crowded = await recordElements(tab, repo);
  assert.equal(crowded.items.length, PART_CAP);
  assert.ok(crowded.more > 0);
  const buttons = crowded.items.filter((p) => p.tag === "button").map((p) => p.name);
  assert.deepEqual(buttons, Array.from({ length: 30 }, (_, i) => `B${i}`), "every control is kept");
  assert.equal(crowded.items.at(-1).name, "B29", "in page order");
  assert.equal(crowded.more, 230 - PART_CAP);
  // A page that can't be read gives no map, never an error
  await tab.goto("about:blank");
  assert.equal((await recordElements(tab, repo))?.items.length ?? 0, 0);
});

// The sample garden with a real picture of Pricing and its parts
async function gardenWithPicture(t) {
  const temp = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-point-")));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const out = join(temp, "out");
  await mkdir(join(out, "shots"), { recursive: true });
  const pricing = `<!doctype html><meta charset="utf-8"><title>Pricing</title>
<style>body{margin:0;padding:48px;font:20px system-ui;background:#fff} article{display:inline-block;width:300px;margin:12px;padding:20px;border:1px solid #ccc;border-radius:12px} button{font:18px system-ui;padding:10px 16px}</style>
<main data-lov-id="src/pages/Pricing.tsx:8:4" data-component-name="Pricing"><h1>Pricing</h1>
<article data-lov-id="src/components/PlanCard.tsx:5:4" data-component-name="PlanCard"><h2 data-lov-id="src/components/PlanCard.tsx:6:6" data-component-name="PlanCard">Team</h2><p data-lov-id="src/components/PlanCard.tsx:7:6" data-component-name="PlanCard">$12/month</p><button data-lov-id="src/components/PlanCard.tsx:8:6" data-component-name="PlanCard">Choose Team</button></article>
<article data-lov-id="src/components/PlanCard.tsx:5:4" data-component-name="PlanCard"><h2 data-lov-id="src/components/PlanCard.tsx:6:6" data-component-name="PlanCard">Business</h2><p data-lov-id="src/components/PlanCard.tsx:7:6" data-component-name="PlanCard">$39/month</p><button data-lov-id="src/components/PlanCard.tsx:8:6" data-component-name="PlanCard">Choose Business</button></article></main>`;
  const origin = await serve(t, { "/pricing": ["text/html", pricing] });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const shoot = async (width, height, file) => {
    const context = await browser.newContext({ viewport: { width, height } });
    const tab = await context.newPage();
    await tab.goto(origin + "/pricing");
    await tab.screenshot({ path: join(out, file) });
    const map = await recordElements(tab, temp);
    await context.close();
    return map;
  };
  const desktop = await shoot(1280, 800, "shots/member-pricing.png");
  await shoot(390, 844, "shots/member-pricing-phone.png");
  const graph = { ...sampleGraph(), out, generatedAt: "2026-12-08T09:00:00.000Z" };
  const node = graph.nodes.find((n) => n.id === "p:member:/pricing");
  const ev = node.evidence.find((e) => e.kind === "browser");
  // The phone picture has no parts, as in a report from before them
  Object.assign(ev, { profiles: { desktop: ev.screenshot, phone: "shots/member-pricing-phone.png" }, outcomes: { desktop: { status: "captured" }, phone: { status: "captured" } }, elements: { desktop } });
  return { temp, out, graph, node, desktop, browser };
}

async function openPricing(page) {
  await page.waitForFunction(() => document.querySelectorAll(".pt").length > 0, null, { timeout: 5000 });
  await page.evaluate(() => window.vibegardenTest.setRole("member"));
  const pt = page.locator('.pt[aria-label^="Pricing,"]');
  await pt.waitFor({ state: "attached" });
  await pt.dispatchEvent("click");
  await page.waitForFunction(() => document.getElementById("replayTitle").textContent === "Pricing", null, { timeout: 3000 });
  await pt.dispatchEvent("click");
  await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "replay", null, { timeout: 3000 });
  await page.locator(".frame img").evaluate((img) => img.complete || new Promise((r) => { img.onload = r; }));
}
// The parts layer is laid over the picture once it is on the page
const laidOut = (page) => page.waitForFunction(() => { const r = document.querySelector(".parts")?.getBoundingClientRect(); return r && r.width > 100 && r.height > 50; }, null, { timeout: 3000 });
// A point on the picture, in the map's own pixels
async function at(page, [x, y]) {
  await laidOut(page);
  const box = await page.locator(".parts").boundingBox();
  return { x: box.x + (x / 1280) * box.width, y: box.y + (y / 800) * box.height };
}
const middle = (part) => [part.box[0] + part.box[2] / 2, part.box[1] + part.box[3] / 2];

test("Point and ask: hover names a part, a click pins a note, Wider part moves it, and the notes become one request", async (t) => {
  const { out, graph, desktop, browser } = await gardenWithPicture(t);
  const file = join(out, "index.html");
  await writeFile(file, renderHtml(graph, { testHooks: true }));
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(pathToFileURL(file).href);
  await openPricing(page);

  const point = page.locator("#pointAsk");
  assert.equal(await point.isVisible(), true);
  assert.equal(await page.locator("#notesStrip").isVisible(), false, "no pill before edits or the mode");
  await point.click();
  assert.equal(await point.getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator("#notesStrip").textContent(), "Click a part of the page to edit it");
  // Laid out first: until the picture is in, it has no size to compare
  await page.waitForFunction(() => document.querySelector(".parts")?.getBoundingClientRect().height > 0);
  const picture = await page.locator(".parts").boundingBox();

  // Hover outlines the smallest part under the pointer and names it
  const team = desktop.items.find((p) => p.name === "Choose Team");
  const where = await at(page, middle(team));
  await page.mouse.move(where.x, where.y);
  assert.equal(await page.locator(".part-tag").textContent(), "PlanCard · Button “Choose Team”");
  assert.equal(await page.locator(".part-box.hover").isVisible(), true);
  await page.mouse.click(where.x, where.y);
  const card = page.locator(".note-card");
  assert.equal(await card.locator("strong").textContent(), "Edit 1");
  // By its part and inside the picture's frame
  const cardBox = await card.boundingBox(), frameBox = await card.evaluate((n) => n.offsetParent.getBoundingClientRect().toJSON());
  assert.ok(cardBox.y >= frameBox.y && cardBox.y + cardBox.height <= frameBox.y + frameBox.height && Math.abs(cardBox.x - where.x) < 120, `the note card sits by its part: ${JSON.stringify(cardBox)} in ${JSON.stringify(frameBox)}`);
  assert.equal(await card.locator(".note-part").textContent(), "PlanCard · Button “Choose Team”");
  assert.equal(await card.locator(".note-code").textContent(), "In the code: src/components/PlanCard.tsx, line 8");
  await page.waitForFunction(() => document.activeElement?.placeholder === "What should change here?", null, { timeout: 2000 });
  // Wider part: the card around it, then the page
  const chips = await card.locator(".note-wider .chip").allTextContents();
  assert.deepEqual(chips.slice(0, 2), ["PlanCard · Section “Team”", "Pricing · Main “Pricing”"]);
  await card.locator(".note-wider .chip").first().click();
  assert.equal(await card.locator(".note-part").textContent(), "PlanCard · Section “Team”");
  assert.equal(await card.locator(".note-code").textContent(), "In the code: src/components/PlanCard.tsx, line 5");
  await card.locator("textarea").fill("Show the yearly saving on this card");
  await card.getByRole("button", { name: "Done" }).click();
  assert.equal(await card.count(), 0);
  assert.deepEqual(await page.locator(".note-pin").allTextContents(), ["1"]);
  // It is in the box under Changes, and counted over the page
  assert.equal(await page.locator("#notesStrip .notes-say").textContent(), "1 edit");
  assert.deepEqual(await page.locator(".edit-go").evaluateAll((all) => all.map((b) => [...b.children].map((c) => c.textContent))), [["1", "Show the yearly saving on this card", "Pricing · Section “Team”"]]);
  assert.deepEqual(await page.locator(".parts").boundingBox(), picture, "the picture never moves under the pointer");

  // By keyboard: a part's button, Enter, words, Esc keeps the note
  const price = desktop.items.findIndex((p) => p.name === "$39/month");
  await page.locator(".part-hit").nth(price).focus();
  await page.keyboard.press("Enter");
  assert.equal(await card.locator(".note-part").textContent(), "PlanCard · Text “$39/month”");
  await page.keyboard.type("Keep this price when Yearly is on");
  await page.keyboard.press("Escape");
  assert.equal(await card.count(), 0);
  assert.deepEqual(await page.locator(".note-pin").allTextContents(), ["1", "2"]);
  assert.equal(await page.evaluate(() => document.activeElement.className), "note-pin");
  // A note left without words is no note
  await page.mouse.click(where.x, where.y);
  await page.locator(".note-card").getByRole("button", { name: "Done" }).click();
  assert.deepEqual(await page.locator(".note-pin").allTextContents(), ["1", "2"]);
  // Esc leaves pointing, not the replay
  await page.locator(".note-pin").first().focus();
  await page.keyboard.press("Escape");
  assert.equal(await point.getAttribute("aria-pressed"), "false");
  assert.equal(await page.evaluate(() => document.querySelector(".app").dataset.mode), "replay");
  assert.equal(await page.locator(".parts.pointing").count(), 0);
  assert.deepEqual(await page.locator(".note-pin").allTextContents(), ["1", "2"], "pins stay drawn");

  // The request, copied, is the one the shared module builds
  await page.locator("#notesStrip").getByRole("button", { name: "Copy prompt" }).click();
  await page.waitForFunction(() => /^Copied/.test(document.querySelector("#composeSay").textContent));
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem("vibegarden:sample-app:notes")));
  const expected = notesPrompt(promptContext(graph), kept.map(cleanNote), { at: graph.generatedAt });
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), expected);
  assert.match(expected, /1\. Pricing \(\/pricing\) · Member · Signed in, desktop\n   The part: PlanCard › Section “Team”\n   In the code: src\/components\/PlanCard\.tsx, line 5\n   Picture: .*shots\/member-pricing\.png \(the part is at \d+, \d+, \d+ × \d+\)\n   Change: Show the yearly saving on this card/);
  assert.equal(await page.locator("#composeTo").isVisible(), false, "a saved file only copies");

  // Notes outlast a reload, and the list opens the note's page and card
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll(".pt").length > 0);
  await openPricing(page);
  assert.equal(await page.locator("#notesStrip .notes-say").textContent(), "2 edits");
  assert.deepEqual(await page.locator(".edit-go span").allTextContents(), ["Show the yearly saving on this card", "Keep this price when Yearly is on"]);
  await page.locator(".edit-go").nth(1).click();
  assert.equal(await page.locator(".note-card strong").textContent(), "Edit 2");
  await page.waitForFunction(() => document.activeElement?.closest(".note-card"), null, { timeout: 2000 });

  // A picture without parts says so when pointing
  await page.keyboard.press("Escape");
  await point.click();
  await chooseSize(page, "phone");
  assert.equal(await page.locator(".parts-note").textContent(), "No parts were recorded for this picture.");
  assert.equal(await page.locator(".note-pin").count(), 0, "a note belongs to the picture it was made on");
  await chooseSize(page, "desktop");
  await page.waitForFunction(() => document.querySelectorAll(".note-pin").length === 2, null, { timeout: 3000 }).catch(() => {});
  assert.equal(await page.locator(".note-pin").count(), 2);

  await page.getByRole("button", { name: "Remove edit 2" }).click();
  assert.equal(await page.locator(".note-pin").count(), 1);
  await page.getByRole("button", { name: "Remove edit 1" }).click();
  assert.equal(await page.locator(".note-pin").count(), 0);
  assert.equal(await page.evaluate(() => localStorage.getItem("vibegarden:sample-app:notes")), null);
  assert.deepEqual(errors, []);
});

test("in a live garden a picture's parts are a file beside it, fetched once Edit page opens", async (t) => {
  const { out, graph, node, desktop, browser } = await gardenWithPicture(t);
  // As a live garden sends it: the parts named, not carried
  const ev = node.evidence.find((e) => e.kind === "browser");
  await writeFile(join(out, "shots/member-pricing.parts.json"), JSON.stringify(desktop));
  delete ev.elements;
  ev.parts = { desktop: "shots/member-pricing.parts.json" };
  const html = renderHtml(graph, { testHooks: true, live: { media: "/vibegarden/media/" } });
  assert.ok(!html.includes("Choose Team"), "the page carries no parts");
  const origin = await serve(t, { "/vibegarden/": ["text/html", html] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  t.after(() => page.close());
  const errors = [], asked = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/vibegarden/media/shots/*", (route) => {
    const file = new URL(route.request().url()).pathname.replace(/^.*\/shots\//, "shots/");
    if (file.endsWith(".parts.json")) asked.push(file);
    return existsSync(join(out, file)) ? route.fulfill({ path: join(out, file) }) : route.fulfill({ status: 404, body: "Not found." });
  });
  await page.goto(origin + "/vibegarden/");
  await openPricing(page);
  assert.deepEqual(asked, [], "nothing fetched until Edit page");
  await page.locator("#pointAsk").click();
  const team = desktop.items.find((p) => p.name === "Choose Team");
  await page.waitForFunction(() => document.querySelectorAll(".part-hit").length > 0, null, { timeout: 3000 });
  assert.deepEqual(asked, ["shots/member-pricing.parts.json"]);
  assert.equal(await page.locator(".parts-note").count(), 0, "parts on the way are not said to be missing");
  const where = await at(page, middle(team));
  await page.mouse.move(where.x, where.y);
  assert.equal(await page.locator(".part-tag").textContent(), "PlanCard · Button “Choose Team”");
  await page.mouse.click(where.x, where.y);
  const card = page.locator(".note-card");
  assert.equal(await card.locator(".note-code").textContent(), "In the code: src/components/PlanCard.tsx, line 8");
  assert.deepEqual((await card.locator(".note-wider .chip").allTextContents()).slice(0, 1), ["PlanCard · Section “Team”"]);
  await card.locator("textarea").fill("Say Start free trial");
  await card.getByRole("button", { name: "Done" }).click();
  // Off and on again: fetched once
  await page.keyboard.press("Escape");
  await page.locator("#pointAsk").click();
  await page.waitForFunction(() => document.querySelectorAll(".part-hit").length > 0, null, { timeout: 3000 });
  assert.equal(asked.length, 1);
  // A file that can't be fetched is a picture without parts
  ev.parts = { desktop: "shots/gone.parts.json" };
  await page.evaluate((g) => window.vibegardenTest.applyGraph(g), graph);
  await chooseSize(page, "phone");
  await chooseSize(page, "desktop");
  await page.waitForFunction(() => document.querySelector(".parts-note")?.textContent === "No parts were recorded for this picture.", null, { timeout: 3000 });
  assert.deepEqual(errors, []);
});

test("in a live garden with agent actions, Ask an agent sends the notes for review", async (t) => {
  const { graph, desktop, browser } = await gardenWithPicture(t);
  const html = renderHtml(graph, { testHooks: true, live: { agents: { url: "/vibegarden/agent", token: "page-token" }, send: { url: "/vibegarden/send", token: "t", header: "x-vibegarden-send", cwd: "/app", sessions: [], sent: [], hook: true } } });
  const origin = await serve(t, { "/vibegarden/": ["text/html", html] });
  const context = await browser.newContext({ viewport: { width: 1000, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const sent = [];
  await page.route("**/vibegarden/agent", async (route) => {
    const body = JSON.parse(route.request().postData());
    sent.push(body);
    await route.fulfill({ json: { id: "draft-1", target: null, prompt: "THE REVIEWED REQUEST", canVerify: false } });
  });
  // Pictures are files beside a saved report; here they are served
  await page.route("**/shots/*.png", (route) => route.fulfill({ path: join(graph.out, new URL(route.request().url()).pathname.replace(/^.*\/shots\//, "shots/")) }));
  await page.goto(origin + "/vibegarden/");
  await openPricing(page);
  await page.locator("#pointAsk").click();
  const team = desktop.items.find((p) => p.name === "Choose Team");
  const where = await at(page, middle(team));
  await page.mouse.click(where.x, where.y);
  await page.locator(".note-card textarea").fill("Say Start free trial");
  await page.locator(".note-card").getByRole("button", { name: "Done" }).click();
  await page.locator("#composeTo").selectOption("agents");
  await page.locator("#notesStrip").getByRole("button", { name: "Send to agent" }).click();
  const dialog = page.locator("dialog.agent-dialog");
  assert.equal(await dialog.locator(".agent-subject").textContent(), "1 edit · Pricing");
  assert.equal(await dialog.locator("textarea:not(.agent-prompt)").count(), 0, "the notes are the request");
  await dialog.getByRole("button", { name: "Review request" }).click();
  await dialog.locator(".agent-prompt").waitFor();
  assert.equal(await dialog.locator(".agent-prompt").inputValue(), "THE REVIEWED REQUEST");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].action, "prepare");
  assert.equal(sent[0].provider, "claude");
  assert.equal(sent[0].node, undefined);
  assert.deepEqual(sent[0].notes.map(({ node, role, size, text, part }) => [node, role, size, text, part.name, part.file, part.line]), [["p:/pricing", "member", "desktop", "Say Start free trial", "Choose Team", "src/components/PlanCard.tsx", 8]]);
  assert.deepEqual(errors, []);
});
