// No background pictures here: pictures.test.mjs covers them
process.env.VIBEGARDEN_PICTURES ??= "0";
// A change recorded for real (begin, an edit, finish) and opened as
// evidence in a saved report, in a real browser
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import { begin, finish } from "../src/change.mjs";
import { launchBrowser } from "../src/browser.mjs";
import { createHost } from "../src/host/core.mjs";
import { renderHtml } from "../src/render.mjs";

const exec = promisify(execFile);
const git = (repo, ...args) => exec("git", ["-C", repo, "-c", "user.name=Test", "-c", "user.email=test@example.test", "-c", "commit.gpgsign=false", ...args]);

const pricing = (savings) => `<!doctype html><meta charset="utf-8"><title>Pricing</title>
<style>body{font:20px system-ui;margin:40px} .save{background:#cfe;padding:4px 10px;border-radius:99px}</style>
<h1>Pricing</h1><div role="tablist"><button role="tab" aria-selected="true" id="m">Monthly</button><button role="tab" aria-selected="false" id="y">Yearly</button></div>
<p id="team">$12/month</p><p id="business">$39/month</p>
<script>
y.onclick = () => { y.setAttribute("aria-selected","true"); m.setAttribute("aria-selected","false");
  team.innerHTML = "$120/year" + (${savings} ? ' <span class="save">Save $24 a year</span>' : "");
  business.innerHTML = "$390/year" + (${savings} ? ' <span class="save">Save $78 a year</span>' : ""); };
</script>`;

test("a recorded change opens as evidence: before, after, seeking, and gaps said plainly", async (t) => {
  const temp = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-evidence-")));
  t.after(() => rm(temp, { recursive: true, force: true }));
  let savings = false;
  const server = createServer((req, res) => {
    res.setHeader("content-type", "text/html; charset=utf-8");
    const path = new URL(req.url, "http://localhost").pathname;
    res.end(path === "/pricing" ? pricing(savings) : '<h1>Home</h1><a href="/pricing">Pricing</a>');
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  const url = `http://127.0.0.1:${server.address().port}/`;

  const repo = join(temp, "app"), out = join(temp, "out");
  await mkdir(join(repo, "src"), { recursive: true });
  await mkdir(join(repo, ".vibegarden"));
  await writeFile(join(repo, "src", "routes.ts"), 'export const paths = { home: "/", pricing: "/pricing" };\n');
  await writeFile(join(repo, ".vibegarden", "tests.generated.json"), JSON.stringify({ version: 1, tests: [{
    id: "pricing.yearly", page: "/pricing", role: "guest", kind: "custom", label: "Yearly prices", title: "Yearly billing shows yearly prices", writes: false,
    steps: [{ goto: "/pricing" }, { click: { role: "tab", name: "Yearly" } }], expect: [{ visible: { text: "$120" } }, { visible: { text: "$390" } }],
  }] }));
  await git(repo, "init", "-q"); await git(repo, "add", "-A"); await git(repo, "commit", "-qm", "start");

  // An ordinary run draws the garden the evidence opens in
  const run = spawn(process.execPath, [join(process.cwd(), "bin/vibegarden.mjs"), "test", repo, "--url", url, "--out", out, "--no-open"], { stdio: "ignore" });
  assert.equal(await new Promise((r) => run.on("close", r)), 0);

  const opt = { repo, url, out };
  const started = await begin({ ...opt, action: "before", test: "pricing.yearly", name: "Pricing annual savings" });
  assert.equal(started.pair.before.status, "passed");
  assert.equal(started.pair.before.complete, true, started.pair.before.incomplete.join(" "));
  savings = true;
  await writeFile(join(repo, "src", "savings.txt"), "Save a year\n");
  await git(repo, "add", "-A"); await git(repo, "commit", "-qm", "savings");
  const done = await finish({ ...opt, action: "after", id: started.pair.id });
  assert.equal(done.pair.after.status, "passed", "the same price checks pass after the change");
  const id = done.pair.id, folder = done.evidence;
  const files = (await readdir(folder)).map((name) => join(folder, name));

  // A report with the test hooks, to send it a live graph later
  const graph = JSON.parse(await readFile(join(out, "flow.json"), "utf8"));
  const file = join(out, "hooks.html");
  await writeFile(file, renderHtml(graph, { testHooks: true }));
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(pathToFileURL(file).href);
  await page.waitForFunction(() => window.vibegardenTest?.model);
  const pressed = () => page.locator("#replayPair button[aria-pressed=true]").textContent();
  const videoSrc = () => page.locator("#view video").getAttribute("src");

  await page.setInputFiles("#evidenceFiles", files);
  await page.locator("#replayPair").waitFor({ state: "visible" });
  // The test is named by what it checks
  assert.equal(await page.locator("#replayTitle").textContent(), "When a visitor clicks “Yearly”, they see “$120” and “$390”");
  assert.equal(await page.locator("#pairName").textContent(), "Pricing annual savings");
  assert.equal(await pressed(), "Before");
  assert.match(await page.locator("#pairNote").textContent(), /^Before the change, app at [0-9a-f]+\. Same steps and checks on both sides\.$/);
  const beforeSrc = await videoSrc();
  assert.match(beforeSrc, /^blob:/);
  assert.deepEqual(await page.locator("#evidenceChanges button").allTextContents(), ["Pricing annual savings", "×"]);

  // Keyboard: the strip's buttons switch sides
  await page.locator('#replayPair button[data-side="after"]').press("Enter");
  // A rare miss here under a loaded full suite (about 1 in 20) hasn't been
  // explained yet: the failure says what the page had pressed and focused
  await page.waitForFunction(() => document.querySelector("#replayPair button[aria-pressed=true]")?.textContent === "After").catch(async () => {
    const state = await page.evaluate(() => ({ pressed: document.querySelector("#replayPair button[aria-pressed=true]")?.textContent, focused: document.activeElement?.outerHTML?.slice(0, 120), transition: !!document.querySelector(":root:active-view-transition") }));
    throw new Error(`Enter on After didn't switch sides: ${JSON.stringify(state)}`);
  });
  assert.match(await page.locator("#pairNote").textContent(), /^After the change, app at [0-9a-f]+\. Same steps and checks on both sides\. No new errors in the page\.$/);
  const afterSrc = await videoSrc();
  assert.match(afterSrc, /^blob:/);
  assert.notEqual(afterSrc, beforeSrc);
  // Seeking to the Yearly step lands the clip where it was clicked
  const yearlyAt = done.pair.after.steps[1].at / 1000;
  await page.locator("#steps li").nth(1).locator("button").click();
  await page.waitForFunction((at) => { const v = document.querySelector("#view video"); return v && v.readyState >= 1 && Math.abs(v.currentTime - at) < 0.6; }, yearlyAt, { timeout: 5000 });

  // A live graph keeps the evidence and the side
  await page.evaluate((g) => window.vibegardenTest.applyGraph({ ...g, generatedAt: "later", name: g.name + " " }), graph);
  await page.waitForTimeout(300);
  assert.equal(await pressed(), "After");
  assert.equal(await page.locator("#replayPair").isVisible(), true);

  // This run plays the report's own clip, beside the report
  await page.locator('#replayPair button[data-side="current"]').click();
  await page.waitForFunction(() => document.querySelector("#replayPair button[aria-pressed=true]")?.textContent === "This run");
  assert.match(await videoSrc(), /^clips\//);

  // Picking again replaces the evidence and frees the old files' addresses
  const missing = files.filter((f) => !f.endsWith(`${id}.after.webm`));
  await page.setInputFiles("#evidenceFiles", missing);
  await page.waitForFunction(() => document.getElementById("evidenceNote").textContent !== "");
  assert.equal(await page.locator("#evidenceNote").textContent(), `1 file wasn't chosen: ${id}.after.webm.`);
  assert.equal(await page.evaluate((href) => fetch(href).then(() => "read", () => "gone"), afterSrc), "gone");
  await page.locator('#replayPair button[data-side="after"]').click();
  await page.waitForFunction(() => document.querySelector("#replayPair button[aria-pressed=true]")?.textContent === "After");
  assert.equal(await page.locator("#view video").count(), 0, "no clip: the after side plays its screenshots");
  assert.match(await page.locator("#view img").getAttribute("src"), /^blob:/);

  // An unknown version and a test this garden doesn't have are said, not dropped
  const manifest = JSON.parse(await readFile(join(folder, `${id}.vibegarden.json`), "utf8"));
  const odd = join(temp, "odd"); await mkdir(odd);
  await writeFile(join(odd, "future.vibegarden.json"), JSON.stringify({ ...manifest, version: 2 }));
  await page.setInputFiles("#evidenceFiles", [join(odd, "future.vibegarden.json")]);
  await page.waitForFunction(() => /version 2/.test(document.getElementById("evidenceNote").textContent));
  assert.equal(await page.locator("#evidenceNote").textContent(), "future.vibegarden.json is a version 2 change; this Vibegarden reads version 1. Update Vibegarden to open it.");
  await writeFile(join(odd, "other.vibegarden.json"), JSON.stringify({ ...manifest, test: { id: "pricing.gone", label: "Gone test" } }));
  await page.setInputFiles("#evidenceFiles", [join(odd, "other.vibegarden.json"), ...files.filter((f) => !f.endsWith(".json"))]);
  await page.waitForFunction(() => /no test/.test(document.getElementById("evidenceNote").textContent));
  assert.equal(await page.locator("#evidenceNote").textContent(), "This garden has no test “Gone test” for Visitor.");

  // Closing it leaves the report as it was
  await page.locator(".evidence-close").click();
  assert.equal(await page.locator("#evidenceChanges").isHidden(), true);
  assert.equal(await page.locator("#evidenceNote").textContent(), "");

  // One file opens the whole change: both sides play and seek, and every
  // step picture decodes
  const oneFile = done.file;
  assert.equal(oneFile, join(out, "pairs", id, `${id}.vibegarden.json`));
  await page.setInputFiles("#evidenceFiles", [oneFile]);
  await page.locator("#replayPair").waitFor({ state: "visible" });
  assert.equal(await pressed(), "Before");
  assert.equal(await page.locator("#evidenceNote").textContent(), "");
  const oneBefore = await videoSrc();
  assert.match(oneBefore, /^blob:/);
  const pictures = () => page.evaluate(async () => {
    const c = window.vibegardenTest.evidence.changes[0];
    const shots = [c.before, c.after].flatMap((side) => side.steps.map((s) => s.screenshot));
    return Promise.all(shots.map((src) => new Promise((r) => { const img = new Image(); img.onload = () => r(img.naturalWidth > 0); img.onerror = () => r(false); img.src = src; })));
  });
  assert.deepEqual(await pictures(), [true, true, true, true], "every step picture shows");
  await page.locator('#replayPair button[data-side="after"]').click();
  await page.waitForFunction(() => document.querySelector("#replayPair button[aria-pressed=true]")?.textContent === "After");
  await page.locator("#steps li").nth(1).locator("button").click();
  await page.waitForFunction((at) => { const v = document.querySelector("#view video"); return v && v.readyState >= 1 && Math.abs(v.currentTime - at) < 0.6; }, yearlyAt, { timeout: 5000 });
  const oneUrls = await page.evaluate(() => window.vibegardenTest.evidence.urls);

  // The one file and the folder picked together open the change once
  await page.setInputFiles("#evidenceFiles", [oneFile, ...files]);
  await page.waitForFunction((old) => window.vibegardenTest.evidence?.urls[0] !== old, oneUrls[0]);
  assert.deepEqual(await page.locator("#evidenceChanges button").allTextContents(), ["Pricing annual savings", "×"]);
  assert.equal(await page.evaluate(() => window.vibegardenTest.evidence.changes.length), 1);
  assert.equal(await page.locator("#evidenceNote").textContent(), "");
  assert.deepEqual(await Promise.all(oneUrls.map((href) => page.evaluate((h) => fetch(h).then(() => "read", () => "gone"), href))), oneUrls.map(() => "gone"), "replacing frees every address");

  // Dropping the one file on the garden opens it like the picker, with a
  // visible drop state while it is dragged over
  const oneBytes = (await readFile(oneFile)).toString("base64");
  await page.evaluate(({ data, name }) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    window.__drop = new DataTransfer();
    window.__drop.items.add(new File([bytes], name, { type: "application/json" }));
    document.body.dispatchEvent(new DragEvent("dragenter", { dataTransfer: window.__drop, bubbles: true, cancelable: true }));
  }, { data: oneBytes, name: `${id}.vibegarden.json` });
  assert.equal(await page.locator("#evidenceDrop").isVisible(), true);
  assert.equal(await page.locator("#evidenceDrop").textContent(), "Drop the change here");
  const beforeDrop = await page.evaluate(() => window.vibegardenTest.evidence.urls[0]);
  await page.evaluate(() => document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: window.__drop, bubbles: true, cancelable: true })));
  await page.waitForFunction((old) => window.vibegardenTest.evidence?.urls[0] !== old, beforeDrop);
  assert.equal(await page.locator("#evidenceDrop").isHidden(), true);
  assert.equal(await pressed(), "Before");
  assert.match(await videoSrc(), /^blob:/);
  // A drag that leaves takes the drop state with it
  await page.evaluate(() => {
    document.body.dispatchEvent(new DragEvent("dragenter", { dataTransfer: window.__drop, bubbles: true, cancelable: true }));
    document.body.dispatchEvent(new DragEvent("dragleave", { dataTransfer: window.__drop, bubbles: true, cancelable: true }));
  });
  assert.equal(await page.locator("#evidenceDrop").isHidden(), true);

  // Damaged bytes are named, not dropped; a file over the ceiling is refused
  const one = JSON.parse(await readFile(oneFile, "utf8"));
  const broken = join(odd, "broken.vibegarden.json");
  await writeFile(broken, JSON.stringify({ ...one, files: { ...one.files, [`${id}.after.webm`]: { type: "video/webm", data: "%%%not base64%%%" } } }));
  await page.setInputFiles("#evidenceFiles", [broken]);
  await page.waitForFunction(() => /damaged/.test(document.getElementById("evidenceNote").textContent));
  assert.equal(await page.locator("#evidenceNote").textContent(), `broken.vibegarden.json is damaged: ${id}.after.webm couldn't be read.`);
  await page.evaluate(() => Object.defineProperty(File.prototype, "size", { configurable: true, get: () => 400e6 }));
  await page.setInputFiles("#evidenceFiles", [oneFile]);
  await page.waitForFunction(() => /too large/.test(document.getElementById("evidenceNote").textContent));
  assert.equal(await page.locator("#evidenceNote").textContent(), `${id}.vibegarden.json is too large to open here.`);
  await page.evaluate(() => delete File.prototype.size);

  // Closing frees every address the one file made
  const lastUrls = await page.evaluate(() => window.vibegardenTest.evidence.urls);
  await page.locator(".evidence-close").click();
  assert.deepEqual(await Promise.all(lastUrls.map((href) => page.evaluate((h) => fetch(h).then(() => "read", () => "gone"), href))), lastUrls.map(() => "gone"));

  // Side by side, on pictures with a known difference: step 1 identical,
  // step 2 one changed rectangle, step 3 different sizes, step 4 recorded
  // after the change only
  const shoot = async (html, width = 320) => {
    const p = await browser.newPage({ viewport: { width, height: 200 } });
    await p.setContent(`<body style="margin:0;background:#fff">${html}</body>`);
    const png = await p.screenshot();
    await p.close();
    return png.toString("base64");
  };
  const base = '<div style="position:absolute;left:20px;top:20px;width:120px;height:30px;background:#335"></div>';
  const plain = await shoot(base), marked = await shoot(base + '<div style="position:absolute;left:160px;top:96px;width:80px;height:40px;background:#c33"></div>'), narrow = await shoot(base, 300);
  const fx = "fixture-pair-0001", png = (data) => ({ type: "image/png", data });
  const step = (n, side) => ({ text: ["Go to /pricing", "Click Yearly", "Click Monthly", "Click Yearly again"][n - 1], at: null, ms: null, screenshot: `${fx}.${side}.step-${n}.png` });
  const sideOf = (name, n) => ({ revision: name === "before" ? "1111111" : "2222222", at: "2026-12-09T00:00:00Z", ms: 1000, status: "passed", reason: null, complete: true, incomplete: [],
    steps: Array.from({ length: n }, (_, i) => step(i + 1, name)), checks: manifest.before.checks, broken: null, clip: null });
  const fixture = { ...manifest, id: fx, name: "Fixture pictures", before: sideOf("before", 3), after: sideOf("after", 4), newProblems: { known: true, errors: 2, requests: ["POST /rest/v1/plans (500)"] },
    files: { [`${fx}.before.step-1.png`]: png(plain), [`${fx}.after.step-1.png`]: png(plain), [`${fx}.before.step-2.png`]: png(plain), [`${fx}.after.step-2.png`]: png(marked),
      [`${fx}.before.step-3.png`]: png(plain), [`${fx}.after.step-3.png`]: png(narrow), [`${fx}.after.step-4.png`]: png(marked) } };
  const fixtureFile = join(odd, `${fx}.vibegarden.json`);
  await writeFile(fixtureFile, JSON.stringify(fixture));
  await page.setInputFiles("#evidenceFiles", [fixtureFile]);
  await page.locator("#replayPair").waitFor({ state: "visible" });
  // The keyboard reaches Side by side and Show what changed
  await page.locator('#replayPair button[data-side="after"]').focus();
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "Side by side");
  await page.keyboard.press("Enter");
  await page.locator(".pair-frame").waitFor();
  assert.equal(await pressed(), "Side by side");
  assert.equal(await page.locator("#pairNote").textContent(), "Before and after the change, side by side. Same steps and checks on both sides. After the change the page reported 2 errors it didn't before. 1 request fails that didn't fail before: POST /rest/v1/plans (500).");
  assert.deepEqual(await page.locator(".pair-side figcaption").allTextContents(), ["Beforeapp at 1111111", "Afterapp at 2222222"]);
  const compareNote = async (i) => {
    await page.locator("#steps li").nth(i).locator("button").click();
    await page.waitForFunction((label) => document.querySelector(".pair-frame img")?.alt.endsWith(label) && document.querySelector(".compare-note")?.textContent, fixture.after.steps[i].text);
    return page.locator(".compare-note").textContent();
  };
  assert.equal(await compareNote(0), "Nothing looks different at this step.");
  assert.equal(await page.locator(".pair-mark").count(), 0);
  assert.equal(await compareNote(1), "1 area looks different at this step.");
  // The same outline over both pictures, around the changed rectangle
  // (160,96 80×40 in a 320×200 picture), to the nearest 8 px block
  const marks = await page.locator(".pair-mark").evaluateAll((els) => els.map((e) => [e.style.left, e.style.top, e.style.width, e.style.height].map(parseFloat)));
  assert.equal(marks.length, 2);
  assert.deepEqual(marks[0], marks[1]);
  const [left, top, width, height] = marks[0];
  assert.ok(Math.abs(left - 50) <= 2.5 && Math.abs(top - 48) <= 4 && Math.abs(width - 25) <= 5 && Math.abs(height - 20) <= 8, `outline ${marks[0]}`);
  // Off: no outlines and no sentence; on again: both back
  const toggle = page.locator(".compare-toggle");
  assert.equal(await toggle.getAttribute("aria-pressed"), "true");
  await toggle.focus();
  await page.keyboard.press("Space");
  assert.equal(await toggle.getAttribute("aria-pressed"), "false");
  assert.equal(await page.locator(".pair-mark").count(), 0);
  assert.equal(await page.locator(".compare-note").textContent(), "");
  await page.keyboard.press("Space");
  assert.equal(await page.locator(".pair-mark").count(), 2);
  assert.equal(await compareNote(2), "The two pictures are different sizes, so they can't be compared.");
  await page.locator("#steps li").nth(3).locator("button").click();
  await page.waitForFunction(() => document.querySelector(".pair-none"));
  assert.equal(await page.locator(".pair-none").textContent(), "No picture for this step before the change.");
  assert.equal(await page.locator(".compare-note").textContent(), "", "nothing to compare with one picture");
  // The last step shows both verdicts
  await page.locator("#steps li").nth(4).locator("button").click();
  await page.waitForFunction(() => document.querySelectorAll(".pair-frame .verdict").length === 2);
  // Side by side is offered only when both sides exist
  await writeFile(fixtureFile, JSON.stringify({ ...fixture, after: null }));
  await page.setInputFiles("#evidenceFiles", [fixtureFile]);
  await page.waitForFunction(() => document.querySelector("#replayPair button[aria-pressed=true]")?.textContent === "Before");
  assert.equal(await page.locator('#replayPair button[data-side="both"]').isDisabled(), true);
  assert.deepEqual(errors, []);

  // A live garden gives the change an address: it opens there side by side,
  // with nothing to choose
  const host = createHost({ repo, out });
  t.after(() => host.close());
  const garden = createServer((req, res) => { if (!host.handleNode(req, res)) { res.statusCode = 404; res.end(); } });
  await new Promise((r) => garden.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => { garden.closeAllConnections(); garden.close(r); }));
  const address = `http://localhost:${garden.address().port}/vibegarden`;
  const linked = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const linkedErrors = [];
  linked.on("pageerror", (error) => linkedErrors.push(error.message));
  await linked.goto(`${address}/change/${id}`);
  await linked.waitForFunction(() => document.querySelector("#replayPair button[aria-pressed=true]")?.textContent === "Side by side");
  assert.equal(await linked.locator("#pairName").textContent(), "Pricing annual savings");
  assert.equal(await linked.locator("#replayTitle").textContent(), "When a visitor clicks “Yearly”, they see “$120” and “$390”");
  assert.match(await linked.locator("#pairNote").textContent(), /^Before and after the change, side by side\./);
  assert.deepEqual(await linked.locator("#evidenceChanges button").allTextContents(), ["Pricing annual savings", "×"]);
  // One nobody recorded says so, and the garden is still there
  await linked.goto(`${address}/change/nope-0000`);
  await linked.waitForFunction(() => document.getElementById("evidenceNote").textContent !== "");
  assert.equal(await linked.locator("#evidenceNote").textContent(), "No change nope-0000 is recorded for this app.");
  assert.equal(await linked.locator("#replayPair").isVisible(), false);
  assert.deepEqual(linkedErrors, []);
});
