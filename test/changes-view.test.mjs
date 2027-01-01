// Changes in a real browser: the changes with something to show, grey while
// the host still means to look at them, from a store that is never wiped
// (src/viewer/ready.js, changes.js), the newest as they come in on the
// stream, five of them, the last change's message, and a page opened before
// and after
import assert from "node:assert/strict";
import { test } from "node:test";
import { launchBrowser as launch } from "../src/browser.mjs";
import { buildGraph } from "../src/graph.mjs";
import { renderHtml } from "../src/render.mjs";
import { sampleGraph, withChanges } from "./fixtures/sample-graph.mjs";

// ---------- Helpers -----------------------------------------------------------------------------
async function newPage(t, options = {}) {
  const browser = await launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return { context, page, errors };
}
// The tree has grown and its page points are shown.
const grown = (page) => page.waitForFunction(() => document.querySelectorAll(".pt").length && [...document.querySelectorAll(".pt")].every((b) => b.style.opacity === ""), null, { timeout: 30000 });
const modeIs = (page, m) => page.waitForFunction((m) => document.querySelector(".app").dataset.mode === m, m, { timeout: 3000 });
const panelOpen = (page) => page.locator("#changesPanel").evaluate((p) => p.classList.contains("open"));
const opened = (page) => page.waitForFunction(() => document.getElementById("changesPanel").classList.contains("open"), null, { timeout: 3000 });
// What the host says of the app's changes, as a message on the stream
const said = (key, list, more = {}) => ({ key, list, more: false, reading: false, failed: null, ...more });
const feed = (page, changes) => page.evaluate((changes) => vibegardenTest.receive({ stage: null, notice: null, changes }), changes);
const ids = (page) => page.locator("#changesList .change").evaluateAll((all) => all.map((li) => li.dataset.id));
const toTop = (page) => page.locator("#changesPanel .panel-body").evaluate((s) => { s.scrollTop = 0; });

const VISUAL_URL = "http://garden.test/vibegarden/visual";
// A history of n commits, newest first, an hour apart
const T0 = Date.now() - 60e3;
const commit = (i, more = {}) => ({ id: `commit:${String(i).padStart(40, "0")}`, kind: "commit", at: new Date(T0 - i * 3600e3).toISOString(), label: `Change ${i}`, labelFrom: "subject", by: "Lovable", files: [], pages: i % 3 ? ["/pricing"] : [], pagesBehind: [], byPage: {}, ...more });
const commits = (n, from = 0) => Array.from({ length: n }, (_, i) => commit(from + i));
// The garden's own answer to a list asked for again
const URL_CHANGES = "http://garden.test/vibegarden/changes";
async function endpoint(page, state) {
  const asked = [];
  await page.route(`${URL_CHANGES}*`, async (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    asked.push(new URL(route.request().url()).search);
    return route.fulfill({ status: 200, headers, contentType: "application/json", body: JSON.stringify(state.head()) });
  });
  return asked;
}
// Five of a history as the host sends them (src/host/stops.mjs), newest first
const five = (list, state = () => ({})) => list.map((c, i) => ({ id: c.id, commit: String(i).repeat(40), state: "ready", ...state(i) }));
// A journey, picked as a person picks it: from the app's menu past a phone,
// from the trail's Person or State there
async function pickJourney(page, name) {
  if (await page.locator("#appMenuToggle").isVisible()) {
    await page.locator("#appMenuToggle").click();
    await page.locator(`#appMenu [data-role="${name}"]`).click();
  } else {
    const state = page.getByRole("combobox", { name: "State", exact: true });
    const picker = await state.locator(`option[value="${name}"]`).count() ? state : page.getByRole("combobox", { name: "Person", exact: true });
    await picker.selectOption(name, { timeout: 3000 });
  }
  await page.waitForFunction((n) => vibegardenTest.role === n && !vibegardenTest.reshaping, name, { timeout: 10000 });
}
// Past a phone the list is the shell's column, folded from the bar; on a
// phone a sheet behind the Changes button
const wide = (page) => page.locator("#columnToggle").isVisible();
async function closeChanges(page) {
  if (await wide(page)) await page.locator("#columnToggle").click();
  else await page.locator('[data-close="changesPanel"]').click();
}
const until = async (check, what) => { for (let i = 0; i < 100; i++) { if (await check()) return; await new Promise((r) => setTimeout(r, 50)); } assert.fail(`never: ${what}`); };

// ---------- The ask for a sign-in, beside the last change's message ---------------------------
// One page of a change before and after, on its own: past the list, whose card opens them all
const openChanged = (page, id, path = null) => page.evaluate(([id, path]) => vibegardenTest.openChanged(id, path ?? undefined), [id, path]);
test("the ask for a sign-in never stands under the last change's message, with Changes closed, at 1440, 1000 and 390", async (t) => {
  for (const [width, height] of [[1440, 900], [1000, 800], [390, 844]]) {
    const { page, errors } = await newPage(t, { viewport: { width, height }, reducedMotion: "reduce" });
    await page.setContent(renderHtml(sampleGraph({ needs: { member: "none" } }), { testHooks: true }));
    await grown(page);
    await pickJourney(page, "member");
    const ask = page.locator('.tape[data-role="member"] .tape-ask');
    await ask.waitFor({ timeout: 4000 });
    // The corner the message will take: the ask is there, with nothing under it yet
    await page.evaluate(() => { document.querySelector('.tape[data-role="member"]')._spot = 1; });
    await feed(page, said("k1", withChanges(sampleGraph()).changes));
    // Past a phone the list is the column, and folded away there is no
    // message: the bar brings it back (shell.js)
    if (await wide(page)) {
      if (await panelOpen(page)) await closeChanges(page);
      await page.waitForTimeout(400);
      assert.equal(await page.locator("#lastChange").isVisible(), false, `at ${width}: no message past a phone`);
      assert.equal(await ask.isVisible(), true);
      assert.deepEqual(errors, []);
      await page.context().browser().close();
      continue;
    }
    if (await panelOpen(page)) await page.locator("#changesToggle").click();
    await page.locator("#lastChange").waitFor({ timeout: 3000 });
    assert.equal(await panelOpen(page), false);
    // Placed again, as a pan or a new page places it
    await page.setViewportSize({ width: width - 2, height });
    await page.waitForTimeout(400);
    const over = await page.evaluate(() => {
      const a = document.querySelector('.tape[data-role="member"] .tape-ask').getBoundingClientRect(), b = document.getElementById("lastChange").getBoundingClientRect();
      return { ask: [a.left, a.top, a.width, a.height].map(Math.round), message: [b.left, b.top, b.width, b.height].map(Math.round), w: Math.min(a.right, b.right) - Math.max(a.left, b.left), h: Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) };
    });
    assert.ok(over.w <= 0 || over.h <= 0, `at ${width}: the ask ${over.ask} is under the message ${over.message}`);
    assert.equal(await ask.isVisible(), true);
    assert.deepEqual(errors, []);
    await page.context().browser().close();
  }
});

// ---------- The list ----------------------------------------------------------------------------
test("the history of changes: every prompt and change under its day, each with how many pages it changed, and its commit where the time is", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.setContent(renderHtml(withChanges(sampleGraph()), { testHooks: true }));
  await grown(page);
  // Open on a wide screen as the shell's column, folded from its bar, the
  // tree framed in the room right of it
  await opened(page);
  assert.equal(await page.locator("#changesToggle").isVisible(), false);
  assert.equal(await page.locator("#columnToggle").getAttribute("aria-expanded"), "true");
  const right = await page.locator("#changesPanel").evaluate((p) => p.getBoundingClientRect().right);
  assert.ok((await page.evaluate(() => vibegardenTest.free.x0)) >= right - 1, "the camera frames the tree beside the list");
  // As a chat: the oldest at the top, the newest at the foot, in view
  const heads = page.locator(".change-head");
  assert.equal(await heads.count(), withChanges(sampleGraph()).changes.length, "every change is listed");
  assert.equal(await page.locator("#changesList .coming, #changesList .change-coming").count(), 0, "none as a grey shape");
  const row = (words) => page.locator(".change").filter({ has: page.locator(".change-label", { hasText: words }) });
  const head = (words) => row(words).locator(".change-head");
  const counts = (words) => row(words).locator(".change-count").allInnerTexts();
  // One with nothing to compare is listed in its words, with no button: a
  // dependency bump, a question, a prompt that changed code no page shows
  for (const words of ["Bump the dependencies", "Where does the pricing page", "Log each failed sign-in"]) {
    assert.equal(await row(words).count(), 1, words);
    assert.deepEqual(await counts(words), []);
  }
  assert.match(await head("Bump the dependencies").innerText(), /No pages changed/);
  assert.equal(await row("Bump the dependencies").locator(".change-none").innerText(), "No pages changed");
  assert.equal(await row("Show yearly prices").locator(".change-none").count(), 0);
  assert.equal(await heads.first().locator(".change-label").innerText(), "Show reading time on posts");
  assert.equal(await heads.last().locator(".change-label").innerText(), "Show yearly prices on the pricing page, with the saving in a badge. Monthly stays the default.");
  await page.waitForFunction(() => { const s = document.getElementById("changesList").parentElement; return s.scrollHeight - s.scrollTop - s.clientHeight < 2; }, null, { timeout: 3000 });
  assert.equal(await page.locator("#changesReading").isVisible(), false, "a saved garden has them all");
  // Each day once, beside the name over its first change, the list starting with one
  const days = await page.locator("#changesList .change-from .change-on").allInnerTexts();
  assert.equal(new Set(days).size, days.length);
  assert.match(days.at(-1), /^(Today|Yesterday)$/);
  assert.equal(await page.locator(".change-day").count(), 0, "no heading of its own");
  assert.equal(await page.locator("#changesList > li").first().locator(".change-on").count(), 1);
  // A prompt: the person's words, then who answered and the pages it changed
  const yearly = row("Show yearly prices");
  // (its name alone: just after midnight this is the day's first change, and says the day too)
  assert.equal(await yearly.locator(".change-from b").innerText(), "Claude Code");
  assert.equal(await yearly.locator(".maker svg").count(), 1);
  assert.deepEqual(await counts("Show yearly prices"), ["1 page"]);
  assert.equal(await yearly.locator(".change-time").innerText(), "3 min ago");
  assert.deepEqual(await counts("Let people sign up"), ["2 pages"]);
  assert.equal(await row("Let people sign up").locator(".change-time").innerText(), "1 hour ago");
  assert.doesNotMatch(await row("Show reading time").locator(".change-time").innerText(), /ago/, "its day is over it already");
  assert.equal(await page.locator(".change-lines").count(), 0, "no lines of code at rest");
  // A change no prompt made: its maker, not where it is kept
  assert.equal(await row("Add an archive button").locator(".change-from b").innerText(), "Lovable");
  assert.equal(await row("Add an archive button").locator(".maker.farmer svg").count(), 1, "a person has a farmer's face, not a letter");
  // The newest alone shows its page
  assert.equal(await page.locator(".change.last").count(), 1);
  assert.equal(await yearly.evaluate((li) => li.classList.contains("last")), true);
  await head("Let people sign up").click();
  // Not committed yet
  await head("Show yearly prices").click();
  assert.equal(await head("Let people sign up").getAttribute("aria-expanded"), "false", "one open at a time");
  assert.equal(await page.locator(".change.open .change-see").count(), 0, "no commit to see yet");

  // A long prompt shows three lines, and all of it once opened, with nothing
  // of its commit, its files or the code behind in words
  const words = head("Let people sign up").locator(".prompt-words");
  assert.ok(await words.evaluate((w) => w.scrollHeight > w.clientHeight + 2), "cut at rest");
  await head("Let people sign up").click();
  assert.ok(await words.evaluate((w) => w.scrollHeight <= w.clientHeight + 2), "whole when open");
  assert.doesNotMatch(await page.locator("#changesList").innerText(), /What changed|In the code|Code behind it|See the commit|commit [0-9a-f]{7}|verify\.tsx/);
  await head("Add an archive button").click();
  // Its commit is an icon in the time's place while that is pointed at, and opens in a tab of its own
  const see = page.locator(".change.open .change-see"), opacity = (part) => page.locator(`.change.open ${part}`).evaluate((x) => Number(getComputedStyle(x).opacity));
  assert.deepEqual([await see.getAttribute("href"), await see.getAttribute("target"), await see.getAttribute("aria-label")], ["https://github.com/sam/app/commit/c2e8a4f6b0d3e9c5a1f7b3d0e6c2a8f4b1d7e3c9", "_blank", "See the commit c2e8a4f6"]);
  assert.equal(await see.innerText(), "c2e8a4f6");
  await page.mouse.move(700, 5);
  await until(async () => (await opacity(".change-time")) === 1 && (await opacity(".change-acts")) === 0, "the time at rest");
  await page.locator(".change.open .change-when").hover();
  await until(async () => (await opacity(".change-time")) === 0 && (await opacity(".change-acts")) === 1, "its icons in the time's place");
  // The time, faded out, is under them: pressed as a person does, once it has gone, the icon takes it
  assert.equal(await see.evaluate((x) => { const b = x.getBoundingClientRect(); return !!document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.closest(".change-see"); }), true, "the commit's icon can be pressed");

  // The box for the next prompt, in beta: a saved garden has no agent to
  // send to, so it copies
  assert.equal(await page.locator("#composeSend").isDisabled(), true, "nothing to send yet");
  await page.locator("#changesPrompt").fill("Make the badge green");
  assert.equal(await page.locator(".compose-beta").innerText(), "Beta");
  assert.equal(await page.locator("#composeSend").innerText(), "Copy prompt");
  assert.equal(await page.locator("#composeTo").isVisible(), false);
  // Typing in it moves nothing on the tree: f is a letter there
  await page.locator("#changesPrompt").press("f");
  assert.equal(await page.locator("#changesPrompt").inputValue(), "Make the badge greenf");

  // An open card has its pages, and a page's button opens it at once, as it is now where there is no host
  // to compare: the column stays beside it, filtered to the changes of that
  // page, and is the app's again with the tree
  await head("Let people sign up").click();
  await row("Let people sign up").locator(".change-chip").first().click();
  await modeIs(page, "replay");
  await page.waitForFunction(() => document.querySelector("#replayTitle").textContent === "Sign up", null, { timeout: 3000 });
  assert.equal(await page.locator(".changed-page").count(), 0);
  assert.equal(await panelOpen(page), true);
  assert.equal(await page.locator("#changesToggle").isVisible(), false);
  const here = await page.locator("#changesList .change-label").allInnerTexts();
  assert.ok(here.length > 0 && here.length < withChanges(sampleGraph()).changes.length, "only the changes of Sign up");
  assert.ok(here.some((w) => w.startsWith("Let people sign up")));
  await page.keyboard.press("Escape");
  await modeIs(page, "tree");
  await opened(page);
  assert.match(await page.locator(".change.open .change-label").innerText(), /^Let people sign up/, "the list as it was left");

  // Folded away, it stays folded when the history grows: a new prompt comes
  // in at the foot, and no row in hand goes
  await closeChanges(page);
  assert.equal(await page.locator("#columnToggle").getAttribute("aria-expanded"), "false");
  const before = await ids(page);
  await page.evaluate(() => {
    const g = JSON.parse(document.getElementById("data").textContent), c = g.changes[0];
    vibegardenTest.receive({ stage: null, notice: null, changes: { key: "k1", list: [{ ...c, id: "prompt:new", text: "Make the badge say Save 20%", at: new Date().toISOString() }, ...g.changes], more: false, reading: false, failed: null } });
  });
  await page.waitForFunction(() => [...document.querySelectorAll(".change-label")].at(-1)?.textContent === "Make the badge say Save 20%", null, { timeout: 3000 });
  assert.deepEqual(await ids(page), [...before, "prompt:new"]);
  assert.equal(await panelOpen(page), false);
  assert.deepEqual(errors, []);
});

// Past a phone the list is the shell's column, and there is no message:
// on a phone the list is a sheet behind its button, and the message stands
// over the dock while it is closed
test("the last change: a message under the closed Changes button naming its pages, one quiet line once seen, back with a count for newer ones, never for one with nothing to open, and a question's own words", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce", viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const graph = withChanges(sampleGraph());
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  const message = page.locator("#lastChange"), words = async () => (await message.innerText()).replace(/\s+/g, " ").trim();
  const quiet = () => message.evaluate((m) => m.classList.contains("quiet"));
  assert.equal(await message.isVisible(), true, "Changes starts closed on a phone");
  assert.match(await words(), /^Claude Code 3 min ago Edited Pricing Open the page/);
  assert.equal(await page.locator("#changesNew").isVisible(), false, "one needs no count");
  // Seen: one line, still there
  await message.locator(".last-fold").click();
  assert.equal(await quiet(), true);
  assert.equal(await words(), "Claude Code edited Pricing · 3 min ago");
  // It goes while the list is open
  await page.locator("#changesToggle").click();
  assert.equal(await message.isVisible(), false);
  await page.locator('[data-close="changesPanel"]').click();
  assert.equal(await quiet(), true);

  // Two more come in: the message again, the newest's, and how many are new
  const add = (key, changes) => page.evaluate(([key, more]) => {
    const g = JSON.parse(document.getElementById("data").textContent), now = new Date().toISOString();
    vibegardenTest.receive({ stage: null, notice: null, changes: { key, list: [...more.map((c) => ({ ...g.changes.find((x) => x.kind === "commit"), at: now, byPage: {}, pagesBehind: [], ...c })), ...g.changes], more: false, reading: false, failed: null } });
  }, [key, changes]);
  const two = { id: "commit:aaaaaaa1", label: "Round the buttons", by: "Lovable", pages: ["/", "/signup"] };
  const three = { id: "commit:aaaaaaa2", label: "A new footer", by: "Lovable", pages: ["/", "/signup", "/pricing", "/blog"] };
  await add("k1", [two, { ...two, id: "commit:aaaaaaa0" }]);
  assert.equal(await quiet(), false);
  assert.match(await words(), /^Lovable just now Edited Home and Sign up Open the page/);
  assert.equal(await page.locator("#changesNew").textContent(), "2 new");
  assert.equal(await panelOpen(page), false, "a message never opens the list");
  // A page's name opens that page
  await message.locator(".last-page", { hasText: "Sign up" }).click();
  await modeIs(page, "replay");
  await page.waitForFunction(() => document.querySelector("#replayTitle").textContent === "Sign up", null, { timeout: 3000 });
  assert.equal(await message.isVisible(), false);
  await page.keyboard.press("Escape");
  await modeIs(page, "tree");
  await message.waitFor();
  assert.equal(await words(), "Lovable edited Home and Sign up · just now");
  assert.equal(await page.locator("#changesNew").isVisible(), false);

  // Many pages: the first, and the rest in the list, at that change
  await add("k2", [three, two, { ...two, id: "commit:aaaaaaa0" }]);
  assert.match(await words(), /Edited Home and 3 more pages/);
  await message.locator(".last-page", { hasText: "3 more pages" }).click();
  await opened(page);
  assert.equal(await page.locator(".change.open .change-label").innerText(), "A new footer");
  assert.equal(await page.locator(".change.open .change-chip").count(), 4);
  // In a row by the same maker: one name over them
  assert.equal(await page.locator(".change.open").evaluate((li) => li.classList.contains("follows")), true);

  // The newest changed no page: nothing to open, so the message stays on the
  // newest that can be opened
  await page.locator('[data-close="changesPanel"]').click();
  await add("k3", [{ id: "commit:aaaaaaa3", label: "Bump the build tools", by: "Lovable", pages: [] }, three, two, { ...two, id: "commit:aaaaaaa0" }]);
  assert.match(await words(), /Edited Home and 3 more pages/);
  // A question is the person's own words: the message, and a click shows it in the list
  await add("k4", [{ id: "prompt:q1", kind: "prompt", text: "Why is the footer blue?", agent: "claude", pages: [] }, { id: "commit:aaaaaaa3", label: "Bump the build tools", by: "Lovable", pages: [] }, three, two]);
  assert.match(await words(), /Why is the footer blue\?/);
  await message.locator(".last-open").click();
  await opened(page);
  assert.equal(await page.locator(".change.open .change-label").innerText(), "Why is the footer blue?");
  assert.deepEqual(errors, []);
});

test("a page from Changes in a live garden: before and after, under the change they show and its other pages", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce", viewport: { width: 1000, height: 760 } });
  const asked = [];
  let release;
  const held = new Promise((r) => { release = r; });
  await page.route("http://garden.test/vibegarden/visual?*", async (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    asked.push(new URL(route.request().url()).searchParams.get("path"));
    await held;
    const side = (revision) => ({ html: `<!doctype html><p>${revision}`, revision });
    return route.fulfill({ status: 200, headers, contentType: "application/json", body: JSON.stringify({ before: side("b4b4b4b4"), after: side("af7eaf7e"), viewport: { width: 1280, height: 800 }, boxes: [{ x: 10, y: 10, w: 90, h: 110 }], groups: [{ name: "Plan card", before: [0, 0, 300, 200], after: [0, 0, 300, 200], lines: [{ text: "Title larger, 18 → 24 px", before: [[10, 10, 90, 30]], after: [[10, 10, 90, 30]] }, { text: "Button added", before: [], after: [[10, 90, 90, 30]] }] }] }) });
  });
  // As a live page has them: the graph says nothing of the changes
  const { changes, ...graph } = withChanges(sampleGraph());
  await page.setContent(renderHtml(graph, { testHooks: true, live: { changes: said("k0", changes), visual: { url: "http://garden.test/vibegarden/visual", token: "tok" } } }));
  await grown(page);
  // Past a phone the column is open from the start, the newest at its foot:
  // its page's button opens before and after
  await opened(page);
  assert.equal(await page.locator("#lastChange").isVisible(), false, "no message beside the column");
  const newest = page.locator("#changesList .change").last();
  assert.match(await newest.locator(".change-label").innerText(), /^Show yearly prices/);
  assert.equal(await newest.locator(".change-count.visual").getAttribute("title"), "Pricing", "its pages by name");
  await openChanged(page, await newest.getAttribute("data-id"));
  await modeIs(page, "replay");
  // Both frames at once, empty until the versions open
  assert.equal(await page.locator(".changed-side.waiting").count(), 2);
  assert.match(await page.locator(".changed-by").innerText(), /^Claude Code\n+3 min ago\n+Show yearly prices on the pricing page/);
  release();
  await page.waitForFunction(() => document.querySelectorAll(".changed-side iframe").length === 2, null, { timeout: 3000 });
  assert.equal(await page.locator(".changed-side.waiting").count(), 0);
  // One on both sides, one on its own side, each cut out of the veil over the rest
  assert.deepEqual(await page.locator(".changed-side").evaluateAll((all) => all.map((s) => s.querySelectorAll(".changed-mark").length)), [1, 2]);
  assert.deepEqual(await page.locator(".changed-side").evaluateAll((all) => all.map((s) => s.querySelectorAll(".changed-veil .changed-hole").length)), [1, 2]);
  assert.equal(await page.locator(".changed-page > .changed-message").innerText(), "Hover over a change to see it alone.");
  const shown = () => page.locator(".changed-mark, .changed-hole").evaluateAll((all) => all.filter((m) => getComputedStyle(m).opacity === "1").map((m) => m.dataset.said));
  // Every change is outlined at rest, each in the colour of its line, and the pages stand clear
  const own = (key) => page.locator(`.changed-mark[data-said="${key}"]`).first().evaluate((m) => m.style.getPropertyValue("--lift"));
  assert.deepEqual([...new Set(await page.locator(".changed-mark").evaluateAll((all) => all.filter((m) => getComputedStyle(m).opacity === "1").map((m) => m.dataset.said)))].sort(), ["0.0", "0.1"]);
  assert.notEqual(await own("0.0"), await own("0.1"));
  assert.deepEqual(await page.locator(".changed-line").evaluateAll((all) => all.map((b) => b.style.getPropertyValue("--lift"))), [await own("0.0"), await own("0.1")]);
  assert.equal(await page.locator(".changed-veil").first().evaluate((v) => getComputedStyle(v).opacity), "0");
  // Each side says which change it is before or after, its commit last
  assert.deepEqual(await page.locator(".changed-side figcaption").evaluateAll((all) => all.map((c) => [...c.children].map((x) => x.textContent))), [
    ["Before", "Show yearly prices on the pricing page, with the saving in a badge. Monthly stays the default.", "Today", "b4b4b4b4"],
    ["After", "Show yearly prices on the pricing page, with the saving in a badge. Monthly stays the default.", "Today", "af7eaf7e"]]);
  // A line pointed at shows its own place alone, and the rest goes under the veil
  await page.locator(".changed-line", { hasText: "Button added" }).hover();
  assert.deepEqual(await shown(), ["0.1", "0.1"]);
  // Each has its outline small before it, and the one pointed at wears its colour
  assert.deepEqual(await page.locator(".changed-line").evaluateAll((all) => all.map((b) => [b.classList.contains("placed"), b.classList.contains("lit")])), [[true, false], [true, true]]);
  await page.mouse.move(0, 0);
  await page.keyboard.press("Escape");
  await modeIs(page, "tree");

  // One that changed two pages: from one to the other
  await opened(page);
  await openChanged(page, await page.locator("#changesList .change").filter({ hasText: "Let people sign up" }).getAttribute("data-id"));
  await page.waitForFunction(() => document.querySelector("#replayTitle").textContent === "Sign up", null, { timeout: 3000 });
  const other = page.locator(".changed-by .change-chip");
  assert.equal(await other.first().getAttribute("aria-current"), "page");
  // Quick steps are asked for only where the person stops, a moment later:
  // stop here until it is, so the next step can't pass this one by
  const wait = async (n) => { for (let i = 0; i < 60 && asked.length < n; i++) await page.waitForTimeout(50); };
  await wait(2);
  assert.deepEqual(asked, ["/pricing", "/signup"]);
  await other.nth(1).click();
  await page.waitForFunction(() => document.querySelector("#replayTitle").textContent === "Verify email", null, { timeout: 3000 });
  await page.waitForFunction(() => document.querySelector(".changed-by [aria-current]")?.textContent === "Verify email", null, { timeout: 3000 });
  await wait(3);
  assert.deepEqual(asked, ["/pricing", "/signup", "/signup/verify"]);
  assert.deepEqual(errors, []);
});

test("Changes while the history is read: open from the first frame with one line, filled in place, and never emptied by a restart of the dev server", async (t) => {
  const { page, errors } = await newPage(t);
  const { changes, ...bare } = withChanges(sampleGraph());
  // Every class the panel has from here on, and how it looked when the script was done
  const html = renderHtml(bare, { testHooks: true, live: { changes: said("k0", [], { more: true, reading: true }) } }).replace("</body>", `<script>
    const panel = document.getElementById("changesPanel"), style = getComputedStyle(panel);
    window.atStart = { open: panel.classList.contains("open"), opacity: style.opacity, transform: style.transform };
    window.closings = 0;
    new MutationObserver(() => { if (!panel.classList.contains("open")) closings++; }).observe(panel, { attributeFilter: ["class"] });
  </script></body>`);
  await page.setContent(html);
  assert.deepEqual(await page.evaluate(() => window.atStart), { open: true, opacity: "1", transform: "none" }, "there at once, with no entrance");
  await grown(page);
  const rows = () => page.locator("#changesList .change").count(), hint = () => page.locator("#changesHint").innerText();
  assert.equal(await rows(), 0);
  assert.equal(await hint(), "Reading the app’s history…");
  assert.equal(await page.locator("#changesList > li.change-coming").count(), 3, "one line, and the newest's places in grey");
  assert.equal(await page.locator("#changesList > li.change-coming[aria-hidden=true]").count(), 3);
  assert.equal(await page.locator("#changesReading").isVisible(), false);
  const x0 = await page.evaluate(() => vibegardenTest.free.x0);
  await feed(page, said("k1", changes));
  assert.equal(await rows(), changes.length);
  assert.equal(await page.locator("#changesList > li.change-coming").count(), 0, "the grey goes once they are in");
  assert.equal(await hint(), "Click a change to see its pages.");
  assert.equal(await page.evaluate(() => vibegardenTest.free.x0), x0, "the tree keeps its room");
  // A restarted dev server reads the history again: its first word has none yet
  await feed(page, said("k2", [], { more: true, reading: true }));
  assert.equal(await rows(), changes.length, "the list on screen stays until it is read again");
  assert.equal(await page.locator("#changesReading").innerText(), "Reading the app’s history…");
  // A new graph says nothing of them, and takes none away
  await page.evaluate((graph) => vibegardenTest.receive({ stage: null, notice: null, graph }), { ...bare, firstCommitDate: "2026-11-19" });
  assert.equal(await rows(), changes.length);
  await feed(page, said("k3", changes));
  assert.equal(await rows(), changes.length);
  assert.equal(await page.locator("#changesReading").isVisible(), false);
  assert.equal(await page.evaluate(() => window.closings), 0);
  // Read, and there is none: no rows. Past a phone the column stays, folded
  // only from its bar (shell.js)
  await feed(page, said("k4", []));
  assert.equal(await rows(), 0);
  assert.equal(await panelOpen(page), true);
  assert.equal(await page.locator("#changesToggle").isVisible(), false);
  assert.deepEqual(errors, []);
});

test("the history of changes: no rows without one, a later message fills the column past a phone, and a sheet behind its button on a phone", async (t) => {
  // Past a phone the list is the shell's column, there with or without a
  // history: no rows without one, no button and no message
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true }));
  await grown(page);
  assert.equal(await page.locator("#changesToggle").isVisible(), false);
  assert.equal(await panelOpen(page), true);
  assert.equal(await page.locator("#changesList .change").count(), 0);
  // The history comes in later: its rows fill the column, and the tree stays
  // where it is
  const cam = () => page.evaluate(() => JSON.stringify(vibegardenTest.cam));
  const at = await cam();
  await feed(page, said("k1", withChanges(sampleGraph()).changes));
  assert.equal(await page.locator("#changesToggle").isVisible(), false);
  assert.equal(await page.locator("#lastChange").isVisible(), false);
  assert.equal(await page.locator("#changesList .change").count(), withChanges(sampleGraph()).changes.length);
  await page.waitForTimeout(300);
  assert.equal(await cam(), at, "the camera doesn't move");
  // It stays open through the next message
  await feed(page, said("k2", withChanges(sampleGraph()).changes.slice(0, 2)));
  assert.equal(await panelOpen(page), true);
  assert.equal(await page.locator("#changesList .change").count(), 2, "the list is what the garden last said");

  const phone = await newPage(t, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: "reduce" });
  await phone.page.setContent(renderHtml(withChanges(sampleGraph()), { testHooks: true }));
  await grown(phone.page);
  assert.equal(await panelOpen(phone.page), false, "closed until asked for");
  assert.equal(await phone.page.locator(".app").evaluate((a) => a.hasAttribute("data-dock")), true, "its button is in the dock");
  await phone.page.locator("#changesToggle").click();
  await opened(phone.page);
  await phone.page.keyboard.press("Escape");
  await phone.page.waitForFunction(() => !document.getElementById("changesPanel").classList.contains("open"), null, { timeout: 3000 });
  assert.deepEqual([...errors, ...phone.errors], []);
});

// ---------- As they come in ---------------------------------------------------------------------
test("a change on no page that is known yet isn't said to have changed none until it is compared", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  // Code that pages only share: git names no page of it
  const list = commits(5).map((c) => ({ ...c, pages: [] })), id = list[2].id;
  const compared = (more = {}) => ({ going: true, why: {}, words: {}, rules: {}, pages: {}, ...more });
  const building = (...ids) => five(list, (i) => ({ state: ids.includes(list[i].id) ? "building" : "ready" })), all = list.map((c) => c.id);
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true, live: { changes: said("k0", list, { stops: building(...all) }), visual: { url: VISUAL_URL, token: "tok", comparisons: compared({ planned: all }) } } }));
  await grown(page);
  await opened(page);
  const card = (one = id) => page.locator(`#changesList .change[data-id="${one}"]`), none = (one) => card(one).locator(".change-none"), note = page.locator(".changed-note");
  const receive = (key, stops, comparisons) => page.evaluate(([changes, comparisons]) => vibegardenTest.receive({ stage: null, notice: null, changes, comparisons }), [said(key, list, { stops }), comparisons]);
  // Its card, and its before and after, open all along
  const says = async (words) => assert.deepEqual([await none().innerText(), await note.textContent()], [words, words]);
  assert.match(await card().locator(".change-head").textContent(), /Not compared yet/);
  assert.equal(await page.locator("#changesList").getByText("No pages changed").count(), 0);
  await card().locator(".change-head").click();
  await note.waitFor({ state: "attached" });
  await says("Not compared yet");
  // Compared, with nothing found: only now is it said, also while its tree is still drawn
  await receive("k1", building(...all), compared({ planned: [all[0]] }));
  await says("No pages changed");
  // Another journey may still find a page of the newest, until it is ready
  await receive("k2", building(all[0]), compared());
  assert.deepEqual([await none().innerText(), await none(all[0]).innerText()], ["No pages changed", "Not compared yet"]);
  await card(all[0]).locator(".change-head").click();
  await page.waitForFunction(() => document.querySelector(".changed-note")?.textContent === "Not compared yet");
  await receive("k3", building(), compared());
  assert.deepEqual([await none(all[0]).innerText(), await note.textContent()], ["No pages changed", "No pages changed"], "also where only the list says something new");
  // Nothing compared it: late or failed, or a garden that compares nothing ahead
  await receive("k3", building(), compared({ prefetch: { [id]: { state: "failed" }, [all[1]]: { state: "late" }, [all[3]]: { state: "done" } }, asOpened: false }));
  assert.deepEqual(await Promise.all([id, all[1], all[3], all[4]].map((one) => none(one).innerText())), ["Not compared", "Not compared", "No pages changed", "No pages changed"]);
  await receive("k3", building(), compared({ prefetch: { [all[3]]: { state: "done" } }, asOpened: true }));
  assert.deepEqual(await Promise.all([id, all[3]].map((one) => none(one).innerText())), ["Not compared", "No pages changed"]);
  // Compared, with a rule found on a page: its count stands there instead
  const at = Object.fromEntries(sampleGraph().roles.map((r) => [r.name, { "/pricing": "rule" }]));
  await receive("k4", building(), compared({ rules: { [id]: [{ kind: "limit", name: "Free shipping over", before: "50", after: "40", pages: ["/pricing"] }] }, pages: { [id]: at } }));
  assert.equal(await none().count(), 0);
  assert.deepEqual(await card().locator(".change-count").allInnerTexts(), ["1 logic"]);
  assert.deepEqual(errors, []);
});

test("the five are the list: a new change takes the last place and moves nothing else, each says its number, which it is and where it stands", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const list = commits(5).map((c) => ({ ...c, pages: ["/pricing"] })), next = commit(-1, { label: "The newest", pages: ["/pricing"] });
  const everyone = Object.fromEntries(sampleGraph().roles.map((r) => [r.name, { "/pricing": "ready" }]));
  const compared = (n, more = {}) => ({ going: true, why: {}, words: {}, rules: {}, planned: list.slice(n).map((c) => c.id), pages: Object.fromEntries(list.slice(0, n).map((c) => [c.id, everyone])), ...more });
  const building = (from) => five(list, (i) => (i >= from ? { state: "building" } : {}));
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true, live: { changes: said("k0", list, { stops: building(0) }), visual: { url: VISUAL_URL, token: "tok", comparisons: compared(0) } } }));
  await grown(page);
  await opened(page);
  const marks = () => page.locator("#changesList .stop-on").evaluateAll((all) => all.map((m) => `${m.dataset.n} ${m.lastChild.textContent.replace(/ · [^·]*$/, "")}`));
  const chips = () => page.locator("#changesList .change").evaluateAll((all) => all.map((li) => Number.parseInt(li.querySelector(".change-count.visual")?.textContent ?? "0", 10)));
  // All five from the first word, in their words, their pages on their way
  assert.deepEqual(await ids(page), list.map((c) => c.id).reverse());
  assert.deepEqual([(await marks())[0], (await marks()).at(-1)], ["5 First · Building", "1 Live · Building"]);
  assert.deepEqual(await chips(), [0, 0, 0, 0, 0]);
  assert.equal(await page.locator("#changesList .coming-chip").count(), 5);
  assert.equal(await page.locator("#changesHint").textContent(), "Getting your latest changes ready…");
  // Two of them are ready
  await page.evaluate(([changes, comparisons]) => vibegardenTest.receive({ stage: null, notice: null, changes, comparisons }), [said("k1", list, { stops: building(2) }), compared(2)]);
  assert.deepEqual(await chips(), [0, 0, 0, 1, 1]);
  assert.deepEqual(await page.locator("#changesList .stop-on.is-building").count(), 3);
  assert.equal((await marks()).at(-1), "1 Live");
  // One that looks the same is one of the five all the same, and says so; one that couldn't be built says why
  const same = compared(5, { planned: [] });
  same.pages[list[3].id] = Object.fromEntries(Object.keys(everyone).map((name) => [name, { "/pricing": "same" }]));
  const why = "This version’s packages couldn’t be installed.";
  await page.evaluate(([changes, comparisons]) => vibegardenTest.receive({ stage: null, notice: null, changes, comparisons }), [said("k2", list, { stops: five(list, (i) => (i === 2 ? { why } : {})) }), same]);
  assert.deepEqual(await chips(), [1, 0, 1, 1, 1]);
  assert.equal(await page.locator(`.change[data-id="${list[3].id}"] .change-none`).innerText(), "No visible changes");
  assert.equal(await page.locator(`.change[data-id="${list[2].id}"] .change-why`).innerText(), why);
  // A new change is the latest, and the one before it leaves
  const now = [next, ...list.slice(1)];
  await feed(page, said("k3", now, { stops: five(now, (i) => (i ? {} : { state: "building" })) }));
  assert.deepEqual(await ids(page), now.map((c) => c.id).reverse());
  assert.equal((await marks()).at(-1), "1 Live · Building");
  // Nothing older is asked for, and nothing says it is loading
  await toTop(page);
  assert.equal(await page.locator("#changesReading").isVisible(), false);
  assert.deepEqual(errors, []);
});

test("one of the five whose comparison came late or failed never says it looks the same, and doesn't show its page, with nothing kept to open; one never reached is a button, and grey while it is still being made ready", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const list = commits(5).map((c, i) => ({ ...c, pages: i === 4 ? ["/pricing", "/blog"] : ["/pricing"] })), at = (state) => Object.fromEntries(sampleGraph().roles.map((r) => [r.name, { "/pricing": state }]));
  const comparisons = { going: false, why: {}, words: {}, rules: {}, pages: { [list[0].id]: at("ready"), [list[4].id]: at("ready") }, prefetch: { [list[1].id]: { state: "late", why: "It took too long to compare." }, [list[2].id]: { state: "failed", why: "x" } }, later: { [list[4].id]: Object.fromEntries(sampleGraph().roles.map((r) => [r.name, ["/blog"]])) } };
  // The third is never reached; the tree of the first can't be built, its pages compared all the same
  const stops = (more = {}) => five(list, (i) => (i === 4 ? { why: "This version couldn’t be built." } : i === 3 ? more : {}));
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true, live: { changes: said("k0", list, { stops: stops({ state: "building" }) }), visual: { url: VISUAL_URL, token: "tok", comparisons } } }));
  await grown(page);
  await opened(page);
  const row = (i) => page.locator(`#changesList .change[data-id="${list[i].id}"]`), chips = async () => Promise.all([4, 3, 2, 1, 0].map((i) => row(i).locator(".change-count.visual").allInnerTexts().then(([words]) => Number.parseInt(words ?? "0", 10))));
  assert.deepEqual(await chips(), [2, 0, 0, 0, 1]);
  assert.equal(await row(3).locator(".coming-chip").count(), 1);
  await feed(page, said("k1", list, { stops: stops() }));
  assert.deepEqual(await chips(), [2, 1, 0, 0, 1]);
  for (const i of [1, 2]) assert.doesNotMatch(await row(i).innerText(), /Pricing|No before and after/, "listed, its page not shown");
  assert.equal(await page.locator("#changesList .change-none").count(), 0);
  assert.deepEqual(errors, []);
});

test("a long maker's name gives way to the row's state and day, at 1440, 1000 and 390", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const list = commits(5).map((c) => ({ ...c, by: "Bartholomew Featherstonehaugh-Cholmondeley", pages: ["/pricing"] }));
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true, live: { changes: said("k0", list, { stops: five(list, (i) => (i > 2 ? { state: "building" } : {})) }) } }));
  await grown(page);
  for (const width of [1440, 1000, 390]) {
    await page.setViewportSize({ width, height: 844 });
    if (!(await panelOpen(page))) await page.locator("#changesToggle").click();
    await opened(page);
    await page.waitForTimeout(300);
    const cut = await page.locator("#changesList .change").evaluateAll((all) => all.map((li) => {
      const say = li.querySelector(".stop-say"), line = li.querySelector(".change-from").getBoundingClientRect(), box = say.getBoundingClientRect();
      return say.scrollWidth > say.clientWidth + 1 || box.right > line.right + 1 || li.querySelector(".change-from b").clientWidth < 20;
    }));
    assert.deepEqual(cut, [false, false, false, false, false], `at ${width}`);
  }
  assert.deepEqual(errors, []);
});

test("the list scrolled up and put straight back at its foot is kept there again as the panel changes size", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce", viewport: { width: 1440, height: 560 } });
  const list = commits(5).map((c, i) => ({ ...c, label: `Change ${i} ${"in words that wrap over a few lines, as real ones do, ".repeat(5)}` }));
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true, live: { changes: said("k0", list, { stops: five(list) }) } }));
  await grown(page);
  await opened(page);
  const body = page.locator("#changesPanel .panel-body"), left = () => body.evaluate((s) => Math.round(s.scrollHeight - s.scrollTop - s.clientHeight));
  await until(async () => await left() < 2, "at its foot");
  await toTop(page);
  await page.waitForTimeout(100);
  assert.ok(await left() > 100, "it stays where it was scrolled to");
  await body.evaluate((s) => { s.scrollTop = s.scrollHeight; });
  await page.waitForTimeout(100);
  await page.setViewportSize({ width: 1440, height: 430 });
  await until(async () => await left() < 2, "kept at its foot");
  assert.deepEqual(errors, []);
});

test("fewer than five are fewer rows, numbered from the latest, the oldest still the first; before the whole history is read the latest stands alone under one line", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const list = commits(3);
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true, live: { changes: said("k0", list.slice(0, 1), { stops: five(list.slice(0, 1)), reading: true }) } }));
  await grown(page);
  await opened(page);
  const marks = () => page.locator("#changesList .stop-on").evaluateAll((all) => all.map((m) => `${m.dataset.n} ${m.lastChild.textContent.split(" · ")[0]}`));
  assert.deepEqual(await marks(), ["1 Live"], "one alone is the latest, not the first");
  assert.equal(await page.locator("#changesReading").innerText(), "Reading the app’s history…");
  await feed(page, said("k1", list, { stops: five(list) }));
  const [first, middle, last] = await marks();
  assert.deepEqual([first, last], ["3 First", "1 Live"]);
  assert.match(middle, /^2 (Today|Yesterday)$/);
  assert.equal(await page.locator("#changesReading").isVisible(), false);
  // A dev server that starts again has read the latest alone: the three stay meanwhile
  await feed(page, said("k2", list.slice(0, 1), { stops: five(list.slice(0, 1)), reading: true }));
  assert.equal((await ids(page)).length, 3);
  assert.equal(await page.locator("#changesReading").isVisible(), true);
  await feed(page, said("k3", list, { stops: five(list) }));
  assert.equal(await page.locator("#changesReading").isVisible(), false);
  assert.deepEqual(errors, []);
});

test("a saved garden lists its five, with the whole history kept for its pages' own", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const list = commits(30).map((c) => ({ ...c, pages: ["/pricing"] })), stops = [0, 7, 15, 22, 29].map((i) => list[i].id);
  await page.setContent(renderHtml({ ...sampleGraph(), changes: list, stops }, { testHooks: true }));
  await grown(page);
  await opened(page);
  assert.deepEqual(await ids(page), [...stops].reverse());
  // Each row's number is kept on it and never shown
  const said = (row) => row.evaluate((m) => `${m.dataset.n} ${m.innerText}`);
  assert.match(await said(page.locator("#changesList .stop-on").last()), /^1 Latest · /, "nothing runs behind a saved file");
  assert.match(await said(page.locator("#changesList .stop-on").first()), /^5 First · /);
  assert.equal(await page.locator("#timeSlider").isVisible(), false);
  // A click opens the card, and again folds it
  const head = page.locator("#changesList .change-head").first();
  await head.click();
  assert.equal(await head.getAttribute("aria-expanded"), "true");
  await page.locator("#changesList .change-head").first().click();
  assert.equal(await page.locator("#changesList .change-head").first().getAttribute("aria-expanded"), "false");
  // Beside a page, every change of it
  await page.locator("#changesList .change-head").first().click();
  await page.locator("#changesList button.change-chip").first().click();
  await modeIs(page, "replay");
  await until(async () => (await ids(page)).length === 30, "the page's whole history");
  assert.deepEqual(errors, []);
});

test("a history that couldn't be read says so, and Try again asks the garden to read it again", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const list = commits(30), failed = "The app’s history couldn’t be read.";
  const state = { head: () => said("k1", list.slice(0, 20), { reading: true }) };
  const asked = await endpoint(page, state);
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true, live: { changes: said("k0", list.slice(0, 20), { more: true, failed }), changesUrl: URL_CHANGES } }));
  await grown(page);
  await opened(page);
  const older = page.locator("#changesReading");
  assert.match(await older.innerText(), /^The app’s history couldn’t be read\.\s*Try again$/);
  assert.equal(await page.locator("#changesList .change").count(), 20, "the newest stay listed");
  assert.deepEqual(asked, []);
  await older.getByRole("button", { name: "Try again" }).click();
  await until(async () => await older.innerText() === "Reading the app’s history…", "read again");
  assert.deepEqual(asked, [""]);
  assert.equal(await page.locator("#changesList .change").count(), 20);

  // With nothing listed: the button and the sentence all the same
  const none = await newPage(t, { reducedMotion: "reduce" });
  await none.page.setContent(renderHtml(sampleGraph(), { testHooks: true, live: { changes: said("k0", [], { failed }), changesUrl: URL_CHANGES } }));
  await grown(none.page);
  await opened(none.page);
  assert.match(await none.page.locator("#changesReading").innerText(), /^The app’s history couldn’t be read\./);
  assert.deepEqual([...errors, ...none.errors], []);
});

// ---------- Its pages ---------------------------------------------------------------------------
test("a change the host still means to look at is grey; one with nothing to show leaves the list; a page it named is a button once settled, and where the host compares nothing beforehand a page is compared as it is opened", async (t) => {
  const { changes, ...graph } = withChanges(sampleGraph());
  const old = { ...changes.find((c) => c.kind === "commit"), id: "commit:0ld0ld0", label: "Drop the old plans page", pages: ["/old-plans"], pagesBehind: [], byPage: {} };
  // Commits: a prompt is the person's own words, always listed
  const first = changes.find((c) => c.kind === "commit" && c.pages?.includes("/")), settings = changes.find((c) => c.kind === "commit" && c.pages?.includes("/settings"));
  const two = { ...first, id: "commit:2pages0", label: "Two pages", pages: ["/signup", "/pricing"], byPage: {} }, list = [two, ...changes, old];
  const everyone = (at) => Object.fromEntries(graph.roles.map((r) => [r.name, at]));
  const pages = { [first.id]: everyone({ "/": "none" }), [two.id]: everyone({ "/signup": "none", "/pricing": "ready" }) };
  const why = { [first.id]: { guest: { "/": "This version’s packages couldn’t be installed." } } };
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const asked = [];
  await page.route("http://garden.test/vibegarden/visual?*", (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const query = new URL(route.request().url()).searchParams;
    asked.push([query.get("id"), query.get("path"), query.get("role")]);
    return route.fulfill({ status: 200, headers, contentType: "application/json", body: JSON.stringify({ kind: "gone", before: { html: "<p>Old" }, after: { reason: "No longer a page", absent: true }, viewport: { width: 1280, height: 800 }, boxes: null }) });
  });
  const compared = (more) => ({ going: true, pages, why, words: {}, rules: {}, planned: [settings.id], ...more });
  const hears = (comparisons) => page.evaluate((comparisons) => vibegardenTest.receive({ stage: null, notice: null, comparisons }), comparisons);
  await page.setContent(renderHtml(graph, { testHooks: true, live: { changes: said("k0", list), visual: { url: "http://garden.test/vibegarden/visual", token: "tok", comparisons: compared() } } }));
  await grown(page);
  await page.evaluate(() => vibegardenTest.setRole("guest"));
  await opened(page);
  const row = (c) => page.locator(`#changesList .change[data-id="${c.id}"]`), grey = (c) => page.locator(`#changesList .change-coming[data-id="${c.id}"]`);
  // Still to be looked at: its place in grey, with nothing to press
  assert.equal(await grey(settings).count(), 1);
  assert.equal(await grey(settings).getAttribute("aria-hidden"), "true");
  assert.equal(await row(settings).count(), 0);
  // Its only page has no before and after: not listed
  assert.equal(await row(first).count(), 0);
  // One page opens: listed with it alone, and nothing said of the other, at rest or opened
  assert.equal(await row(two).locator(".change-count.visual").innerText(), "1 visual");
  assert.doesNotMatch(await row(two).innerText(), /Sign up|No before and after/);
  await row(two).locator(".change-head").click();
  await page.locator(`#changesList .change.open[data-id="${two.id}"]`).waitFor();
  assert.doesNotMatch(await row(two).innerText(), /Sign up|No before and after/);
  // Not planned and never looked at: nothing to show
  assert.equal(await row(old).count(), 0);
  // The host looks at it: a button
  await hears(compared({ pages: { ...pages, [settings.id]: everyone({ "/settings": "ready" }) }, planned: [] }));
  await row(settings).locator(".change-count.visual").waitFor({ timeout: 3000 });
  assert.equal(await page.locator("#changesList .coming").count(), 0);
  assert.equal(await row(settings).evaluate((li) => li.classList.contains("arrived")), true, "it comes in where its grey stood");
  // Another process holds the comparisons: a page is compared as it is opened
  await hears(compared({ planned: [], asOpened: true }));
  assert.equal(await row(old).locator(".change-count.visual").innerText(), "1 page", "nobody has seen it differ yet");
  await row(old).locator(".change-count.visual").click();
  await page.locator(".changed-page:not(.leaving)").getByText("Page removed", { exact: true }).waitFor();
  // The change clicked before asked for its own page
  assert.deepEqual(asked.filter(([id]) => id === old.id), [[old.id, "/old-plans", "guest"]]);
  assert.deepEqual(errors, []);

  // In a saved garden there is nothing to ask: it stays a name
  const saved = await newPage(t, { reducedMotion: "reduce" });
  await saved.page.setContent(renderHtml({ ...graph, changes: list }, { testHooks: true }));
  await grown(saved.page);
  await opened(saved.page);
  await saved.page.locator(`#changesList .change[data-id="${old.id}"] .change-head`).click();
  const chip = saved.page.locator(`#changesList .change[data-id="${old.id}"] .change-chip`);
  assert.equal(await chip.evaluate((x) => x.tagName), "SPAN");
  assert.equal(await chip.innerText(), "/old-plans");
  assert.deepEqual(saved.errors, []);
});

// ---------- The first tree ----------------------------------------------------------------------
test("after the graph with no pages, the first tree opens on the kept journey and Changes takes its place", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const { changes, ...graph } = withChanges(sampleGraph());
  const shell = { ...buildGraph({ repoName: graph.name, scan: { routes: [], roles: [{ name: "guest", kind: "account" }] } }), shell: true };
  assert.equal(shell.name, graph.name);
  // On an address of its own, so the browser keeps the journey
  await page.route("http://garden.test/vibegarden/", (route) => route.fulfill({ status: 200, contentType: "text/html", body: renderHtml(shell, { testHooks: true, live: { changes: said("k0", []) } }) }));
  await page.addInitScript((key) => localStorage.setItem(key, "member"), `vibegarden:${graph.name}:journey`);
  await page.goto("http://garden.test/vibegarden/");
  await page.waitForFunction(() => window.vibegardenTest);
  assert.equal(await page.evaluate(() => vibegardenTest.role), "guest", "the only journey of a graph with no pages");
  assert.equal(await page.locator("#changesToggle").isVisible(), false);
  // Past a phone the column is there from the first frame (shell.js)
  assert.equal(await panelOpen(page), true);
  // The first tree, with the newest changes in the same message
  await page.evaluate(([graph, changes]) => vibegardenTest.receive({ stage: null, notice: null, graph, changes }), [graph, said("k1", changes, { more: true })]);
  await grown(page);
  assert.equal(await page.evaluate(() => vibegardenTest.role), "member");
  assert.equal(await panelOpen(page), true, "open on a wide screen, as at a start with a history");
  assert.equal(await page.locator("#changesList .change").count(), changes.length);
  // A later tree leaves the column as the person put it
  await closeChanges(page);
  await page.evaluate((graph) => vibegardenTest.receive({ stage: null, notice: null, graph }), { ...graph, firstCommitDate: "2026-11-19" });
  assert.equal(await panelOpen(page), false);
  assert.deepEqual(errors, []);
});

// ---------- What a real app showed (18 December 2026) ---------------------------------------------
const DOT = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const VISUAL = { url: "http://garden.test/vibegarden/visual", token: "tok" };
// The host's answer to a comparison, whatever is asked
async function answers(page, body) {
  await page.route("http://garden.test/vibegarden/visual?*", (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    return route.fulfill({ status: 200, headers, contentType: "application/json", body: JSON.stringify(body()) });
  });
}

test("the newest change's picture stands over its row of pages, and only once a before and after is known; a change with none leaves the list, in every journey", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const { changes: all, ...graph } = withChanges(sampleGraph());
  for (const n of graph.nodes) if (n.path === "/pricing") n.evidence = [{ kind: "browser", url: "http://localhost:5175/pricing", screenshot: DOT }];
  // A commit, the newest: a prompt is the person's own words, always listed
  const newest = { ...all.find((c) => c.kind === "commit"), id: "commit:n3west0", label: "Price badge", at: new Date().toISOString(), pages: ["/pricing"], byPage: {} }, changes = [newest, ...all];
  const compared = (more) => ({ going: true, pages: {}, why: {}, words: {}, rules: {}, planned: [newest.id], ...more });
  const hears = (comparisons) => page.evaluate((comparisons) => vibegardenTest.receive({ stage: null, notice: null, comparisons }), comparisons);
  await page.setContent(renderHtml(graph, { testHooks: true, live: { changes: said("k0", changes), visual: { ...VISUAL, comparisons: compared() } } }));
  await grown(page);
  await opened(page);
  const row = page.locator(`#changesList .change[data-id="${newest.id}"]`), grey = page.locator(`#changesList .change-coming[data-id="${newest.id}"]`);
  // Not looked at yet: grey, and no picture that might open nothing
  assert.equal(await grey.count(), 1);
  assert.equal(await row.count(), 0);
  assert.equal(await page.locator(".change-picture").count(), 0);
  // The host has it: the picture, over the row its count is in
  await hears(compared({ planned: [], pages: { [newest.id]: { member: { "/pricing": "ready" }, guest: { "/pricing": "ready" } } } }));
  await row.locator(".change-picture").waitFor({ timeout: 3000 });
  assert.equal(await row.locator(".change-picture").evaluate((p) => p.nextElementSibling.className), "change-foot");
  assert.equal(await row.locator(".change-foot .change-picture").count(), 0);
  assert.equal(await row.locator(".change-foot .change-count.visual").innerText(), "1 visual");
  // Looked at again on each snapshot, it stays the picture it was, in its card
  await row.locator(".change-picture:not(.coming-in) img").waitFor();
  await page.evaluate(() => { window.kept = document.querySelector(".change-picture img"); });
  for (const going of [true, false]) await hears(compared({ going, planned: [], pages: { [newest.id]: { member: { "/pricing": "ready" }, guest: { "/pricing": "ready" } } } }));
  assert.equal(await page.evaluate(() => kept.isConnected && kept.parentElement.matches(".change-picture") && kept.naturalWidth > 0), true, "the card never loses its picture");
  // Its one page can't be compared: nothing to show, so it leaves the list
  await hears(compared({ planned: [], pages: { [newest.id]: { member: { "/pricing": "none" }, guest: { "/pricing": "none" } } }, why: { [newest.id]: { member: { "/pricing": "The browser couldn’t open this page." } } } }));
  await until(async () => await row.count() === 0, "the change goes");
  assert.equal(await page.locator(".change-picture").count(), 0);
  // The version itself can't be opened: not listed in any journey
  await hears(compared({ planned: [], whole: { [newest.id]: "This version has no way to start that the garden can run." } }));
  assert.equal(await row.count(), 0);
  await page.evaluate(() => vibegardenTest.setRole("guest"));
  assert.equal(await row.count(), 0, "in Visitor's journey too");
  assert.deepEqual(errors, []);
});

test("in a journey compared as Visitor, a change Visitor's page shows is listed, and its page opens as Visitor's", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const { changes: all, ...graph } = withChanges(sampleGraph());
  const newest = { ...all.find((c) => c.kind === "commit"), id: "commit:v1s1tor", label: "Price badge", at: new Date().toISOString(), pages: ["/pricing"], pagesBehind: [], byPage: {} }, changes = [newest, ...all];
  const asked = [];
  await page.route("http://garden.test/vibegarden/visual?*", (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    asked.push(new URL(route.request().url()).searchParams.get("role"));
    return route.fulfill({ status: 200, headers, contentType: "application/json", body: JSON.stringify({ before: { html: "<p>Old" }, after: { html: "<p>New" }, viewport: { width: 1280, height: 800 }, boxes: [] }) });
  });
  const comparisons = { going: false, pages: { [newest.id]: { guest: { "/pricing": "ready" } } }, why: {}, words: {}, rules: {}, asVisitor: ["member"] };
  await page.setContent(renderHtml(graph, { testHooks: true, live: { changes: said("k0", changes), visual: { ...VISUAL, comparisons } } }));
  await grown(page);
  await page.evaluate(() => vibegardenTest.setRole("member"));
  await opened(page);
  const row = page.locator(`#changesList .change[data-id="${newest.id}"]`);
  await openChanged(page, newest.id);
  // The page stands before it has asked for its two versions: they are there
  // once it has
  await page.waitForFunction(() => document.querySelectorAll(".changed-side iframe").length === 2);
  assert.deepEqual(asked, ["guest"], "opened in Visitor's journey");
  assert.deepEqual(errors, []);
});

test("before and after: the two pages first under a few lines with the rest behind one button, every change outlined until a line is pointed at, and a side that didn't open says why once", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const { changes, ...graph } = withChanges(sampleGraph());
  const side = (revision) => ({ html: `<!doctype html><p>${revision}`, revision });
  const groups = Array.from({ length: 4 }, (_, g) => ({ name: `Part ${g + 1}`, before: [0, g * 90, 400, 80], after: [0, g * 90, 400, 80], lines: Array.from({ length: 4 }, (_, l) => ({ text: `Line ${g + 1}.${l + 1}`, before: [[10 + l * 60, g * 90 + 10, 50, 30]], after: [[10 + l * 60, g * 90 + 10, 50, 30]] })) }));
  let body = { before: side("b4b4b4b4"), after: side("af7eaf7e"), viewport: { width: 1280, height: 800 }, boxes: [{ x: 10, y: 10, w: 90, h: 110 }], groups };
  await answers(page, () => body);
  await page.setContent(renderHtml(graph, { testHooks: true, live: { changes: said("k0", changes), visual: VISUAL } }));
  await grown(page);
  await opened(page);
  await openChanged(page, changes[0].id);
  await page.waitForFunction(() => document.querySelectorAll(".changed-side iframe").length === 2, null, { timeout: 3000 });
  const lines = page.locator(".changed-said .changed-line"), seen = () => lines.evaluateAll((all) => all.filter((b) => b.getClientRects().length).map((b) => b.lastChild.textContent));
  assert.deepEqual(await seen(), ["Line 1.1", "Line 1.2", "Line 1.3", "Line 1.4", "Line 2.1"], "five, in the host's order");
  assert.deepEqual(await page.locator(".changed-said .changed-group").evaluateAll((all) => all.filter((g) => g.getClientRects().length).map((g) => g.querySelector("h3").textContent)), ["Part 1", "Part 2"]);
  assert.ok(await page.locator(".changed-grid").evaluate((grid) => grid.getBoundingClientRect().top < innerHeight / 2), "both pages in the first screen");
  const lit = () => page.locator(".changed-mark, .changed-around").evaluateAll((all) => all.filter((m) => getComputedStyle(m).opacity === "1").length);
  assert.equal(await lit(), 32, "every one, on each side");
  await lines.nth(1).hover();
  assert.equal(await lit(), 2, "its own place, on each side");
  await page.mouse.move(0, 0);
  assert.equal(await lit(), 32);
  // The one chosen stays lit
  await lines.nth(2).click();
  await page.mouse.move(0, 0);
  assert.equal(await lit(), 2);
  await page.locator(".changed-said").getByRole("button", { name: "11 more", exact: true }).click();
  assert.equal((await seen()).length, 16);
  assert.equal(await page.locator(".changed-said .changed-more").count(), 0);
  await page.keyboard.press("Escape");
  await modeIs(page, "tree");

  // Neither version opened, for one reason: said once, with no empty frames
  const why = "This version has no way to start that the garden can run.";
  body = { before: { reason: why, revision: "b4b4b4b4" }, after: { reason: why, revision: "af7eaf7e" }, viewport: { width: 1280, height: 800 }, boxes: null };
  await openChanged(page, changes.find((c) => c.pages?.includes("/settings")).id);
  await page.waitForFunction((why) => document.querySelector(".changed-page > .changed-message")?.textContent === why, why, { timeout: 3000 });
  assert.equal((await page.locator(".changed-page").innerText()).split(why).length - 1, 1, "once");
  assert.equal(await page.locator(".changed-grid").isVisible(), false);
  await page.keyboard.press("Escape");
  await modeIs(page, "tree");
  // One side opened: the reason over both, naming the side, and the other page shown
  body = { before: { reason: "This version showed a blank page.", retry: true, revision: "b4b4b4b4" }, after: side("af7eaf7e"), viewport: { width: 1280, height: 800 }, boxes: null };
  await openChanged(page, changes.find((c) => c.pages?.includes("/")).id);
  await page.waitForFunction(() => document.querySelector(".changed-page > .changed-message")?.textContent === "Before: This version showed a blank page.", null, { timeout: 3000 });
  assert.equal(await page.locator(".changed-side iframe").count(), 1);
  assert.equal(await page.locator(".changed-side .changed-message", { hasText: "blank page" }).count(), 0, "not under its side as well");
  assert.equal(await page.locator(".changed-page .changed-do").getByRole("button", { name: "Try again" }).count(), 1);
  assert.deepEqual(errors, []);
});

test("a garden that has just started again says nothing of the changes yet: the rows in hand stay while its graph has no pages", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const { changes, ...graph } = withChanges(sampleGraph());
  await page.setContent(renderHtml(graph, { testHooks: true, live: { changes: said("k0", changes, { more: true }) } }));
  await grown(page);
  await opened(page);
  const count = () => page.locator("#changesList .change").count();
  assert.equal(await count(), changes.length);
  const shell = { ...buildGraph({ repoName: graph.name, scan: { routes: [], roles: [{ name: "guest", kind: "account" }] } }), shell: true };
  await page.evaluate(([graph, changes]) => vibegardenTest.receive({ stage: "Reading the code…", notice: null, graph, changes }), [shell, said("k1", [])]);
  assert.equal(await count(), changes.length, "none goes");
  assert.equal(await panelOpen(page), true, "the column stays");
  await page.evaluate(([graph, changes]) => vibegardenTest.receive({ stage: null, notice: null, graph, changes }), [graph, said("k2", changes, { more: true })]);
  assert.equal(await count(), changes.length);
  // A history read and found empty, on a graph with pages, is an empty list
  await feed(page, said("k3", []));
  assert.equal(await count(), 0);
  assert.deepEqual(errors, []);
});

test("a reload during a before and after comes back to it: the address names the change", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const { changes, ...graph } = withChanges(sampleGraph());
  const asked = [];
  await page.route("http://garden.test/vibegarden/visual?*", (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    asked.push(new URL(route.request().url()).searchParams.get("id"));
    return route.fulfill({ status: 200, headers, contentType: "application/json", body: JSON.stringify({ before: { html: "<p>b" }, after: { html: "<p>a" }, viewport: { width: 1280, height: 800 }, boxes: [] }) });
  });
  await page.route("http://garden.test/vibegarden/", (route) => route.fulfill({ status: 200, contentType: "text/html", body: renderHtml(graph, { testHooks: true, live: { changes: said("k0", changes), visual: VISUAL } }) }));
  await page.goto("http://garden.test/vibegarden/");
  await grown(page);
  await opened(page);
  await openChanged(page, changes[0].id);
  await modeIs(page, "replay");
  await until(async () => new URL(page.url()).hash.endsWith(`&change=${encodeURIComponent(changes[0].id)}`), "the address names the change");
  await until(async () => asked.length === 1, "asked");
  await page.reload();
  await modeIs(page, "replay");
  await page.locator(".changed-page").waitFor({ timeout: 3000 });
  await until(async () => asked.length === 2, "asked for again");
  assert.deepEqual(asked, [changes[0].id, changes[0].id]);
  assert.match(await page.locator(".changed-by").innerText(), /Show yearly prices/);
  // Back on the tree the address is the journey's alone
  await page.keyboard.press("Escape");
  await modeIs(page, "tree");
  await until(async () => !new URL(page.url()).hash.includes("change="), "no change in the address");
  assert.deepEqual(errors, []);
});

test("#change=<8 characters> opens the change the end of a Claude Code turn names: its card while it is on its way, then its pages before and after", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const { changes, ...graph } = withChanges(sampleGraph());
  const id = "4f1c2d3e-0000-4000-8000-000000000000", turn = { ...changes.find((c) => c.kind === "prompt" && c.pages?.length), id: `prompt:${id}` };
  const [path] = turn.pages, role = graph.nodes.find((n) => n.type === "page" && n.path === path).role;
  let list = changes.filter((c) => !c.pages?.includes(path) || c.kind !== "prompt");
  const states = (state) => ({ pages: state ? { [turn.id]: { [role]: { [path]: state } } } : {}, planned: state ? [] : [turn.id], rules: {} });
  await page.route("http://garden.test/vibegarden/visual?*", (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    return route.fulfill({ status: 200, headers, contentType: "application/json", body: JSON.stringify({ before: { html: "<p>b" }, after: { html: "<p>a" }, viewport: { width: 1280, height: 800 }, boxes: [] }) });
  });
  await page.route("http://garden.test/vibegarden/", (route) => route.fulfill({ status: 200, contentType: "text/html", body: renderHtml(graph, { testHooks: true, live: { changes: said("k0", list), visual: { ...VISUAL, comparisons: states(null) } } }) }));
  await page.goto("http://garden.test/vibegarden/#change=4f1c2d3e");
  await grown(page);
  // The garden hasn't read the turn yet: the tree, and the address kept
  await modeIs(page, "tree");
  assert.equal(new URL(page.url()).hash, "#change=4f1c2d3e");
  const come = (more) => page.evaluate((next) => vibegardenTest.receive({ stage: null, notice: null, ...next }), more);
  await come({ changes: said("k1", [turn, ...list]), comparisons: states(null) });
  await page.locator(`#changesList .change.open[data-id="${turn.id}"]`).waitFor({ timeout: 5000 });
  await modeIs(page, "tree");
  await come({ comparisons: states("ready") });
  await modeIs(page, "replay");
  await page.locator(".changed-page").waitFor({ timeout: 5000 });
  await page.locator(".changed-part").waitFor({ timeout: 5000 });
  assert.equal(new URL(page.url()).hash, "#change=4f1c2d3e", "the address is the change's own");
  // One the garden has already opens at once; one by the commit it landed in too, and the branch by its name
  const branch = { id: "branch:feat/plans", kind: "branch", at: turn.at, label: "feat/plans", of: "main", ahead: 3, files: [], pages: [path], byPage: {} };
  list = [{ ...turn, landed: ["abcdef0123456789"] }, ...list];
  await page.route("http://garden.test/vibegarden/", (route) => route.fulfill({ status: 200, contentType: "text/html", body: renderHtml(graph, { testHooks: true, live: { changes: said("k2", list, { branch: { row: branch, state: "ready" } }), visual: { ...VISUAL, comparisons: { ...states("ready"), pages: { ...states("ready").pages, [branch.id]: { [role]: { [path]: "ready" } } } } } } }) }));
  for (const hash of ["#change=4f1c2d3e", "#change=abcdef01", "#change=feat%2Fplans"]) {
    await page.goto("about:blank");
    await page.goto(`http://garden.test/vibegarden/${hash}`);
    await modeIs(page, "replay");
    await page.locator(".changed-page").waitFor({ timeout: 5000 });
  }
  assert.match(await page.locator(".changed-by").innerText(), /This branch/);
  // A page by its address, as it is now
  await page.goto("about:blank");
  await page.goto("http://garden.test/vibegarden/#open=/pricing");
  await modeIs(page, "replay");
  assert.equal(await page.locator(".changed-page").count(), 0);
  assert.deepEqual(errors, []);
});

test("a reload on a change older than the list's newest gets who, when and its words once the page's own history knows it", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const { changes, ...graph } = withChanges(sampleGraph());
  const old = changes.find((c) => (c.pages ?? []).includes("/pricing") || Object.keys(c.byPage ?? {}).includes("/pricing")) ?? changes[0];
  let history = () => {};
  const read = new Promise((go) => { history = go; });
  await page.route("http://garden.test/vibegarden/**", async (route) => {
    const url = new URL(route.request().url()), headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (url.pathname.endsWith("/history")) { await read; return route.fulfill({ status: 200, headers, contentType: "application/json", body: JSON.stringify({ file: "src/pages/Pricing.tsx", created: false, changes: [old] }) }); }
    if (url.pathname.endsWith("/visual")) return new Promise(() => {});
    // The list after the reload: its newest, which this change is older than
    return route.fulfill({ status: 200, contentType: "text/html", body: renderHtml(graph, { testHooks: true, live: { changes: said("k0", changes.filter((c) => c.id !== old.id)), visual: VISUAL, history: "http://garden.test/vibegarden/history" } }) });
  });
  const node = graph.nodes.find((n) => n.type === "page" && n.role === "guest" && n.path === "/pricing");
  await page.goto(`http://garden.test/vibegarden/#open=${encodeURIComponent(node.id)}&change=${encodeURIComponent(old.id)}`);
  await modeIs(page, "replay");
  await page.locator(".changed-page").waitFor({ timeout: 3000 });
  assert.equal(await page.locator(".changed-by").count(), 0, "not known yet");
  history();
  await page.locator(".changed-page .changed-by").waitFor({ timeout: 3000 });
  const words = old.kind === "prompt" ? old.text : old.label;
  assert.ok((await page.locator(".changed-by").innerText()).includes(words), "who, when and its words");
  assert.equal(await page.locator(".changed-page > :first-child").evaluate((first) => first.className), "changed-by", "at the top, where it stands for any other change");
  assert.equal(await page.locator(".changed-side figcaption .changed-of").first().innerText(), words, "and each side says which change");
  assert.deepEqual(errors, []);
});

// ---------- The branch checked out --------------------------------------------------------------
test("the branch checked out is a card after the last, with how many commits it is, and opens before and after like a change", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" }), list = commits(5).map((c) => ({ ...c, pages: ["/pricing"] }));
  const row = { id: "branch:feat/plans", kind: "branch", at: list[0].at, label: "feat/plans", of: "main", ahead: 7, pages: [], pagesBehind: [], files: [], byPage: {} };
  const compared = (more = {}) => ({ going: true, why: {}, words: {}, rules: {}, pages: {}, ...more }), told = (key, state, comparisons, more = {}) => page.evaluate(([changes, comparisons]) => vibegardenTest.receive({ stage: null, notice: null, changes, comparisons }), [said(key, list, { stops: five(list), ...(state ? { branch: { row: { ...row, ...more }, state } } : {}) }), comparisons]);
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true, live: { changes: said("k0", list, { stops: five(list), branch: { row, state: "building" } }), visual: { url: VISUAL_URL, token: "tok", comparisons: compared({ planned: [row.id] }) } } }));
  await grown(page);
  await opened(page);
  const card = page.locator("#changesList > li.branch"), from = card.locator(".change-from");
  assert.equal(await page.locator("#changesList > li").last().getAttribute("data-id"), row.id);
  assert.deepEqual([await from.locator("b").innerText(), await from.locator(".change-on").innerText(), await card.locator(".change-label").innerText(), await card.locator(".change-none").innerText()], ["This branch", "Building · 7 commits", "feat/plans", "Not compared yet"]);
  const roles = sampleGraph().roles, pages = { [row.id]: Object.fromEntries(roles.map((r) => [r.name, { "/pricing": "ready" }])) };
  const rules = { [row.id]: [{ kind: "limit", name: "User role checked", before: "admin", after: "none", pages: ["/pricing"] }] };
  await told("k1", "ready", compared({ pages, rules }), { ahead: 8 });
  assert.deepEqual([await from.locator(".change-on").innerText(), ...await card.locator(".change-count").allInnerTexts()], ["8 commits", "1 visual", "1 logic"]);
  await card.locator(".change-head").click();
  await page.locator(".changed-by").waitFor({ timeout: 5000 });
  assert.match(await page.locator(".changed-by").innerText(), /This branch[^]*feat\/plans/);
  assert.equal(await page.locator("#timeline .branch, #changesList .stop-on").count(), 5, "no place on the line under the tree");
  // A commit more, its results taken back and not planned again yet: nothing is said to have changed none
  await told("k2", "building", compared({ planned: [] }));
  assert.equal(await card.locator(".change-none").innerText(), "Not compared yet");
  // Back on main with its pages open: they go with it
  await told("k3", null, compared());
  assert.equal(await card.count(), 0);
  await modeIs(page, "tree");
  // And so does one page of it
  await told("k4", "ready", compared({ pages, rules }));
  await card.locator(".change-head").click();
  await page.locator(".changed-part .changed-name button").first().click();
  await page.waitForFunction(() => !document.querySelector(".changed-part"));
  await told("k5", null, compared());
  await modeIs(page, "tree");
  assert.deepEqual(errors, []);
});

// ---------- What the code says of those between ------------------------------------------------
test("a change between two others whose logic changed is a card in the list, with the rest folded on either side; one that comes in under the keyboard parts the gap that is open", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" }), list = commits(12).map((c) => ({ ...c, pages: ["/pricing"] })), shown = [0, 6, 11];
  const role = { kind: "limit", name: "User role checked", before: "admin", after: "none", access: true }, size = { kind: "limit", name: "Max upload size", before: "10 MB", after: "100 MB" };
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, row = (i) => ({ id: list[i].id, kind: "commit", at: list[i].at, label: list[i].label, by: list[i].by });
  // logic: { place: { lines, linesLeft } }
  const host = (key, logic = {}) => {
    const ends = [...shown, ...Object.keys(logic).map(Number)].sort((a, b) => a - b);
    return said(key, shown.map((i) => list[i]), {
      stops: shown.map((i) => ({ id: list[i].id, commit: list[i].id.slice(7), state: "ready" })),
      gaps: ends.slice(1).map((i, k) => ({ older: list[i].id, newer: list[ends[k]].id, n: i - ends[k] - 1, ...(i - ends[k] === 2 ? { rows: [row(i - 1)] } : {}) })).filter((gap) => gap.n),
      logic: Object.entries(logic).map(([i, lines]) => ({ ...row(i), after: list[ends[ends.indexOf(Number(i)) + 1]].id, ...lines })),
    });
  };
  const asked = [];
  await page.route(`${URL_CHANGES}*`, (route) => {
    const search = new URL(route.request().url()).searchParams, at = (name) => list.findIndex((c) => c.id === search.get(name));
    asked.push([at("newer"), at("older")]);
    return route.fulfill({ status: 200, headers, contentType: "application/json", body: JSON.stringify({ list: list.slice(at("newer") + 1, at("older")).map((_, k) => row(at("newer") + 1 + k)) }) });
  });
  const comparisons = { going: false, planned: [], pages: Object.fromEntries(shown.map((i) => [list[i].id, { guest: { "/pricing": "ready" } }])), why: {}, words: {}, rules: {} };
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true, live: { changes: host("k0"), changesUrl: URL_CHANGES, visual: { url: VISUAL_URL, token: "t0ken", comparisons } } }));
  await grown(page);
  await opened(page);
  // The list as it stands, oldest at the top: a change by its number, a gap by its words
  const stands = () => page.locator("#changesList > li").evaluateAll((all) => all.map((li) => (li.querySelector(".gap-head")?.textContent ?? `${li.classList.contains("lone") ? "alone" : li.classList.contains("found") ? "card" : "change"} ${li.querySelector(".change-label").textContent.replace(/\D/g, "")}`)));
  const number = (i) => list[i].label.replace(/\D/g, "");
  assert.deepEqual(await stands(), [`change ${number(11)}`, "4 changes between", `change ${number(6)}`, "5 changes between", `change ${number(0)}`], "nothing found is never said as nothing changed");
  const head = page.locator("#changesList .gap-head").nth(1), lines = page.locator("#changesList .gap.open .gap-cards > li"), line = (i) => page.locator(`.gap-cards > li[data-id="${list[i].id}"] .change-head`);
  await head.click();
  await lines.first().waitFor({ timeout: 5000 });
  assert.equal(await lines.count(), 5);
  // Read by now. The line in focus stays the one it was, and both parts stay open with the lines in hand
  await line(5).focus();
  await feed(page, host("k1", { 3: { lines: [size, size, size, size, size, size, size, role], linesLeft: 2 }, 9: { lines: [size] }, 8: { lines: [role] } }));
  assert.deepEqual(await stands(), [`change ${number(11)}`, `alone ${number(10)}`, `card ${number(9)}`, `card ${number(8)}`, `alone ${number(7)}`, `change ${number(6)}`, "2 changes between", `card ${number(3)}`, "2 changes between", `change ${number(0)}`], "one alone has no row to open");
  assert.deepEqual([await lines.count(), asked], [4, [[0, 6]]]);
  assert.equal(await page.evaluate(() => document.activeElement.closest("li.change").dataset.id), list[5].id);
  // Two in a row by one maker on one day: one name over them
  const card = (i) => page.locator(`#changesList > .found[data-id="${list[i].id}"]`), rules = (i) => card(i).locator(".rule-line").allInnerTexts();
  const sameDay = new Date(list[9].at).toDateString() === new Date(list[8].at).toDateString();
  assert.deepEqual(await Promise.all([9, 8].map((i) => card(i).evaluate((li) => li.classList.contains("follows")))), [false, sameDay]);
  // Closed it says how many, and who gets in
  assert.deepEqual([await card(3).locator(".change-count").innerText(), await rules(3), await rules(9)], ["10 logic", ["User role checked: admin → none"], []]);
  await card(3).locator(".change-head").scrollIntoViewIfNeeded();
  // A click opens it in the tree's place, to all of its lines: the card itself stays as it is
  const whole = page.locator(".changed-page").last();
  await card(3).locator(".change-head").click();
  await whole.locator(".rule-line").first().waitFor({ timeout: 5000 });
  assert.deepEqual([await whole.locator(".rule-line").count(), await whole.locator(".changed-more").innerText(), await rules(3)], [5, "3 more rules", ["User role checked: admin → none"]]);
  assert.match(await whole.innerText(), /and 2 more[^]*read from the code: some is missed, and a line can be wrong/);
  assert.equal(await card(3).evaluate((li) => li.classList.contains("on")), true);
  // Another, and the same one again: back on the tree
  await card(9).locator(".change-foot").click({ position: { x: 4, y: 4 } });
  await page.waitForFunction(() => document.querySelectorAll(".changed-page .rule-line").length === 1);
  assert.equal(await card(3).evaluate((li) => li.classList.contains("on")), false);
  await card(9).locator(".change-head").click();
  await modeIs(page, "tree");
  // One whose line is in focus becomes a card: the keyboard goes on from that
  await line(5).focus();
  await feed(page, host("k2", { 3: { lines: [size] }, 5: { lines: [size] } }));
  assert.equal(await card(5).locator(".change-head").evaluate((b) => b === document.activeElement), true);
  assert.deepEqual(errors, []);
});

test("a card whose logic changed looks for visual changes when it is asked to, and says so where there are none", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" }), list = commits(5).map((c) => ({ ...c, pages: ["/pricing"] })), size = { kind: "limit", name: "Max upload size", before: "10 MB", after: "100 MB" };
  let shown = [0, 4], down = true;
  const asked = [], headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
  // All three between have logic: nothing is left to fold
  const head = (key, state = "building") => said(key, shown.map((i) => ([0, 4].includes(i) ? list[i] : { ...list[i], lines: [size] })), {
    stops: shown.map((i) => ({ id: list[i].id, commit: list[i].id.slice(7), ...([0, 4].includes(i) ? { state: "ready" } : { state, added: true }) })),
    logic: [1, 2, 3].filter((i) => !shown.includes(i)).map((i) => ({ id: list[i].id, kind: "commit", at: list[i].at, label: list[i].label, by: list[i].by, after: list[i + 1].id, lines: [size] })),
  });
  await page.route(`${URL_CHANGES}*`, async (route) => {
    const request = route.request(), search = new URL(request.url()).searchParams;
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    asked.push(`${request.method()} ${search.get("add")}`);
    if (down) return route.fulfill({ status: 500, headers, body: "{}" });
    shown = [...shown, list.findIndex((c) => c.id === search.get("add"))].sort((a, b) => a - b);
    return route.fulfill({ status: 200, headers, contentType: "application/json", body: JSON.stringify(head(`k${shown.length}`)) });
  });
  const seen = (pages = {}, rules = {}) => ({ going: false, planned: [], pages: { ...Object.fromEntries([0, 4].map((i) => [list[i].id, { guest: { "/pricing": "ready" } }])), ...pages }, why: {}, words: {}, rules });
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true, live: { changes: head("k0"), changesUrl: URL_CHANGES, visual: { url: VISUAL_URL, token: "t0ken", comparisons: seen() } } }));
  await grown(page);
  await opened(page);
  const found = page.locator("#changesList > .found"), find = page.getByRole("button", { name: "Find visual changes" }), card = page.locator(`#changesList > .change[data-id="${list[2].id}"]`);
  assert.deepEqual([await found.count(), await page.locator("#changesList .gap").count(), await find.count()], [3, 0, 0]);
  const whole = page.locator(".changed-page"), note = page.locator(".changed-note"), shape = page.locator(".changed-coming");
  await card.locator(".change-head").click();
  await find.waitFor({ timeout: 5000 });
  assert.match(await whole.innerText(), /It can take a minute or more[^]*10 MB → 100 MB/);
  assert.deepEqual([asked, await shape.count()], [[], 0], "opening it starts nothing");
  // One that couldn't be asked for stays open and says so
  await find.click();
  await whole.getByText("Couldn’t start. Try again.").waitFor({ timeout: 5000 });
  assert.equal(await find.evaluate((b) => b === document.activeElement), true);
  down = false;
  await find.click();
  const done = (states, rules, state = "ready") => page.evaluate(([changes, comparisons]) => vibegardenTest.receive({ stage: null, notice: null, changes, comparisons }), [head(`${state}${JSON.stringify(states)}`, state), seen({ [list[2].id]: states }, rules)]);
  await page.locator(`#changesList > .change:not(.found)[data-id="${list[2].id}"] .stop-say`).waitFor({ timeout: 5000 });
  // What comes of it is in grey, on the card and where it is open. Its logic stays
  assert.deepEqual([await shape.count(), await find.count(), await note.innerText(), await note.evaluate((p) => p === document.activeElement)], [1, 0, "Looking for visual changes… It can take a minute or more.", true]);
  assert.deepEqual([await whole.locator(".rule-line").count(), await card.locator(".change-chips .coming").count(), await card.locator(".change-count").innerText()], [1, 1, "1 logic"]);
  assert.deepEqual(asked, Array(2).fill(`POST ${list[2].id}`));
  assert.match(await card.locator(".stop-say").innerText(), /^Building · /);
  assert.deepEqual([await found.count(), await page.locator("#changesList > li").count()], [2, 5], "in the same place");
  assert.equal(await card.locator(".change-none").count(), 0, "nothing is said before it has looked");
  const rules = { [list[2].id]: [{ ...size, pages: [] }] }, every = (state) => Object.fromEntries(sampleGraph().roles.map((r) => [r.name, { "/pricing": state }]));
  const foot = () => card.locator(".change-chips").first().innerText().then((text) => text.split("\n").map((one) => one.trim()).filter(Boolean));
  // All of it is in, and only then is it said to be ready: nothing else changes with that
  await done(every("same"), rules, "building");
  assert.deepEqual([await foot(), await shape.count()], [["1 logic"], 1]);
  await done(every("same"), rules);
  assert.deepEqual([await foot(), await shape.count(), await note.innerText()], [["1 logic", "No visible changes"], 0, "No visible changes"]);
  await done(every("unsure"), rules);
  assert.deepEqual(await foot(), ["1 logic", "No visible changes seen"]);
  await done(every("none"), rules);
  assert.deepEqual(await foot(), ["1 logic", "There is no before and after of this change."]);
  await done(every("ready"), rules);
  assert.deepEqual([await foot(), await shape.count(), await whole.locator(".changed-part").count()], [["1 visual", "1 logic"], 0, 1]);
  assert.deepEqual(errors, []);
});

// ---------- What stands between two of them ------------------------------------------------------
test("a row between two changes opens to a card for each; a click builds its day, a button a day or all of the row, and each opens once it is in, where anything changed", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  // Three a day, at noon
  const noon = new Date().setHours(12, 0, 0, 0) - 2 * 864e5, list = commits(41).map((c, i) => ({ ...c, at: new Date(noon - Math.floor(i / 3) * 864e5 - i * 1000).toISOString(), pages: ["/pricing"] }));
  // The host's part: the list with its stops and gaps, a gap's lines, and one added
  let shown = [0, 10, 20, 30, 40], down = true;
  const asked = [], headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
  const listed = () => said(`k${shown.length}`, shown.map((i) => list[i]), {
    stops: shown.map((i) => ({ id: list[i].id, commit: list[i].id.slice(7), state: [0, 10, 20, 30, 40].includes(i) ? "ready" : "building", ...([0, 10, 20, 30, 40].includes(i) ? {} : { added: true }) })),
    gaps: shown.slice(1).map((i, k) => ({ older: list[i].id, newer: list[shown[k]].id, n: i - shown[k] - 1 })).filter((gap) => gap.n),
  });
  await page.route(`${URL_CHANGES}*`, async (route) => {
    const request = route.request(), search = new URL(request.url()).searchParams, at = (name) => list.findIndex((c) => c.id === search.get(name));
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    asked.push(`${request.method()} ${[...search.keys()]} ${request.headers()["x-vibegarden-visual"] ?? ""}`.trim());
    if (request.method() === "POST" && down) return route.fulfill({ status: 500, headers, body: "{}" });
    if (request.method() === "POST") shown = [...shown, ...search.getAll("add").map((id) => list.findIndex((c) => c.id === id))].sort((a, b) => a - b);
    return route.fulfill({ status: 200, headers, contentType: "application/json", body: JSON.stringify(request.method() === "POST" ? listed() : { list: list.slice(at("newer") + 1, at("older")).map(({ id, kind, at, label, by }) => ({ id, kind, at, label, by })) }) });
  });
  const comparisons = { going: false, planned: [], pages: Object.fromEntries([0, 10, 20, 30, 40].map((i) => [list[i].id, { guest: { "/pricing": "ready" } }])), why: {}, words: {}, rules: {} };
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true, live: { changes: listed(), changesUrl: URL_CHANGES, visual: { url: VISUAL_URL, token: "t0ken", comparisons } } }));
  await grown(page);
  const gaps = page.locator("#changesList .gap"), words = () => page.locator("#changesList .gap-head").allInnerTexts(), lines = gaps.nth(1).locator(".gap-cards > li");
  assert.deepEqual(await words(), Array(4).fill("9 changes between"));
  assert.deepEqual(asked, [], "nothing is read until one is opened");
  const top = () => gaps.nth(1).evaluate((li) => Math.round(li.getBoundingClientRect().top));
  await gaps.nth(1).scrollIntoViewIfNeeded();
  const stood = await top();
  await gaps.nth(1).locator(".gap-head").click();
  await lines.first().waitFor({ timeout: 5000 });
  assert.ok(Math.abs(await top() - stood) <= 1, "it opens where it is");
  assert.equal(await gaps.nth(1).locator(".gap-head").getAttribute("aria-expanded"), "true");
  assert.deepEqual(await lines.locator(".change-label").allInnerTexts(), [29, 28, 27, 26, 25, 24, 23, 22, 21].map((i) => `Change ${i}`), "the oldest at the top");
  // The same card as any other, in a dotted line
  assert.deepEqual(await Promise.all([lines.first(), page.locator("#changesList > .change").first()].map((li) => li.locator(".change-card").evaluate((card) => [getComputedStyle(card).borderStyle, card.getBoundingClientRect().width, card.getBoundingClientRect().left]))).then(([a, b]) => [a[0], b[0], a[1] - b[1], a[2] - b[2]]), ["dashed", "solid", 0, 0]);
  // Folded and opened again it isn't read again
  await gaps.nth(1).locator(".gap-head").click();
  assert.equal(await lines.count(), 0);
  await gaps.nth(1).locator(".gap-head").click();
  assert.deepEqual(asked, ["GET older,newer"]);
  // A click on one builds its day, and opens nothing. One that couldn't be asked for says so, and is there to be asked for again
  const line = lines.nth(3), nothing = () => page.locator(".changed-page").count();
  await line.locator(".change-head").click();
  await gaps.nth(1).locator(".gap-day").nth(1).getByText("Couldn’t start. Try again.").waitFor({ timeout: 5000 });
  assert.deepEqual([await lines.count(), await nothing()], [9, 0]);
  down = false;
  await line.locator(".change-card").click({ position: { x: 4, y: 4 } });
  const card = page.locator(`#changesList > .change[data-id="${list[26].id}"]`), head = card.locator(".change-head");
  await card.waitFor({ timeout: 5000 });
  assert.match(await card.locator(".stop-say").innerText(), /^Building · /);
  assert.equal(await head.evaluate((b) => b === document.activeElement), true);
  assert.deepEqual([shown, asked], [[0, 10, 20, 24, 25, 26, 30, 40], ["GET older,newer", "POST add,add,add t0ken", "POST add,add,add t0ken"]], "its day, with the lines in hand");
  assert.deepEqual(await words(), ["9 changes between", "3 changes between", "3 changes between", "9 changes between", "9 changes between"]);
  assert.deepEqual([await gaps.nth(1).locator(".gap-cards > li").count(), await gaps.nth(2).locator(".gap-cards > li").count()], [3, 3], "both parts still open");
  // Until it is in there is nothing to open
  const click = async () => { await head.click({ force: true }); await card.locator(".change-foot").click({ position: { x: 4, y: 4 } }); return [await nothing(), await head.getAttribute("aria-disabled"), await card.locator(".change-card").evaluate((one) => getComputedStyle(one).cursor)]; };
  assert.equal(await card.locator(".change-chips .coming").count(), 1);
  assert.deepEqual(await click(), [0, "true", "default"]);
  const settle = (state, key, built = "ready") => page.evaluate(([changes, comparisons]) => vibegardenTest.receive({ stage: null, notice: null, changes, comparisons }), [{ ...listed(), key, stops: listed().stops.map((stop) => ({ ...stop, state: built })) }, { ...comparisons, pages: { ...comparisons.pages, [list[26].id]: { member: { "/pricing": state }, guest: { "/pricing": state } } } }]);
  await settle("ready", "part", "building");
  assert.deepEqual(await click(), [0, "true", "default"], "nor while the rest of it is being built");
  await settle("same", "same");
  await card.getByText("No visible changes").waitFor({ timeout: 5000 });
  assert.deepEqual(await click(), [0, "true", "default"], "nor where nothing changed");
  await settle("ready", "ready");
  await card.getByText("1 visual").waitFor({ timeout: 5000 });
  assert.deepEqual([await head.getAttribute("aria-disabled"), await card.locator(".change-card").evaluate((one) => getComputedStyle(one).cursor)], [null, "pointer"]);
  await head.click();
  await page.locator(".changed-page .changed-part").waitFor({ timeout: 5000 });
  await head.click();
  await modeIs(page, "tree");
  // All of the gap it is pressed in, and of no other
  const every = page.locator(".gap > .build-b");
  assert.deepEqual(await every.allInnerTexts(), ["Build all", "Build all"]);
  down = true;
  await every.first().click();
  await gaps.nth(1).locator(":scope > .gap-say", { hasText: "Couldn’t start. Try again." }).waitFor({ timeout: 5000 });
  assert.equal(await every.first().evaluate((b) => b === document.activeElement), true);
  down = false;
  await every.first().click();
  await page.waitForFunction(() => document.querySelectorAll("#changesList > .change").length === 11);
  assert.deepEqual([await words(), shown], [["9 changes between", "3 changes between", "9 changes between", "9 changes between"], [0, 10, 20, 24, 25, 26, 27, 28, 29, 30, 40]]);
  // Where the date of a day is, while the day is pointed at, what builds that day
  const day = gaps.nth(1).locator(".gap-day"), seen = () => day.evaluate((li) => [".change-on", ".build-b"].map((one) => getComputedStyle(li.querySelector(one)).opacity));
  await page.mouse.move(700, 20);
  await page.evaluate(() => document.activeElement.blur());
  assert.deepEqual(await seen(), ["1", "0"]);
  await day.locator(".change-card").last().hover();
  assert.deepEqual(await seen(), ["0", "1"]);
  assert.equal(await day.locator(".build-b").innerText(), "Build 3");
  await day.locator(".build-b").click();
  await page.waitForFunction(() => document.querySelectorAll("#changesList > .change").length === 14);
  assert.deepEqual(await words(), Array(3).fill("9 changes between"));
  // No version of it could be opened: a person asked for it, so its card says so
  const none = { ...comparisons, pages: { ...comparisons.pages, [list[26].id]: { member: { "/pricing": "none" }, guest: { "/pricing": "none" } } } };
  await page.evaluate(([changes, comparisons]) => vibegardenTest.receive({ stage: null, notice: null, changes, comparisons }), [{ ...listed(), key: "done", stops: listed().stops.map((stop) => ({ ...stop, state: "ready" })) }, none]);
  await card.getByText("There is no before and after of this change.").waitFor({ timeout: 5000 });
  // An open page's own list has no gaps, and a garden that says nothing of any has none
  await feed(page, said("plain", listed().list, { stops: listed().stops }));
  assert.equal(await gaps.count(), 0);
  assert.deepEqual(errors, []);
});
