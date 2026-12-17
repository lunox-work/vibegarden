// No wait in the viewer is without an end: a question the host never answers
// is let go of after its deadline (LIVE.waits), says so where it was asked,
// and leaves its control to be pressed again (src/viewer/live.js, mend.js,
// borrow.js, visual.js, page-history.js)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { test } from "node:test";
import { launchBrowser } from "../src/browser.mjs";
import { renderHtml } from "../src/render.mjs";
import { sampleGraph, withChanges } from "./fixtures/sample-graph.mjs";

const LATE = "That took too long. Try again.";
const LOST = "Lost touch with the garden. Trying again…";

// A garden's host on this machine: the page at /, and whatever `routes`
// answers. A request it returns nothing for is never answered. `left` counts
// those the page let go of, by path
async function host(t, html, routes) {
  const left = {}, sockets = new Set();
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://garden.test");
    if (url.pathname === "/") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(html()); return; }
    // A picture or an icon of the app's: none here
    if (/\.\w+$/.test(url.pathname)) { res.writeHead(404); res.end(); return; }
    let text = "";
    for await (const piece of req) text += piece;
    res.on("close", () => { if (!res.writableEnded) left[url.pathname] = (left[url.pathname] ?? 0) + 1; });
    const json = (body, status = 200) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    await routes({ req, res, url, json, body: text ? JSON.parse(text) : null });
  });
  server.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { for (const s of sockets) s.destroy(); server.close(); });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" }), errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return { page, errors, left, base: `http://127.0.0.1:${server.address().port}` };
}
const grown = (page) => page.waitForFunction(() => document.querySelectorAll(".pt").length > 3);
const until = async (page, what, words) => { for (let i = 0; i < 200 && !(await what()); i++) await page.waitForTimeout(25); assert.ok(await what(), words); };
const said = (page, selector, words) => page.waitForFunction(([selector, words]) => document.querySelector(selector)?.textContent === words, [selector, words], { timeout: 5000 });

test("a sign-in window, a retry and a cancel the host never answers end with the sentence, and their buttons can be pressed again", async (t) => {
  const asked = [];
  const live = { mend: { url: "/mend/", token: "tok", header: "x-vibegarden-mend" }, waits: { mend: 300 } };
  // Member's journey alone, so Billing lies on the ground with its card
  const { page, errors, left, base } = await host(t, () => renderHtml(sampleGraph({ roles: ["member"] }), { testHooks: true, live }), ({ url }) => { asked.push(url.pathname); });
  await page.goto(`${base}/`);
  await grown(page);
  await page.keyboard.press("Shift");
  await page.locator('.pt[aria-label^="Billing,"]').focus();
  const card = page.locator(".mend.on");
  await card.waitFor({ timeout: 3000 });
  const signIn = card.getByRole("button", { name: "Sign in again", exact: true });
  await signIn.click();
  assert.equal(await signIn.isDisabled(), true, "held while it is asked");
  await said(page, ".mend .mend-say", LATE);
  assert.equal(await signIn.isDisabled(), false);
  assert.equal(await card.locator(".mend-cancel").count(), 0, "nothing to cancel");
  await until(page, () => left["/mend/signin"] === 1, "and the question is let go of");
  // Again: the same end, not a wait
  await signIn.click();
  await said(page, ".mend .mend-say", LATE);
  await until(page, () => left["/mend/signin"] === 2, "let go of again");

  await page.locator('.pt[aria-label^="Terms,"]').focus();
  const again = card.getByRole("button", { name: "Try again" });
  await again.waitFor({ timeout: 3000 });
  await again.click();
  await said(page, ".mend .mend-say", LATE);
  assert.equal(await again.isDisabled(), false);
  assert.deepEqual(asked, ["/mend/signin", "/mend/signin", "/mend/retry"]);

  // Cancel, while the window waits
  await page.locator('.pt[aria-label^="Billing,"]').focus();
  await signIn.waitFor({ timeout: 3000 });
  await page.evaluate(() => vibegardenTest.receive({ mend: { who: "member", path: "/dashboard/billing", state: "waiting", opens: null, message: null } }));
  const cancel = card.locator(".mend-cancel");
  await cancel.press("Enter");
  await said(page, ".mend .mend-say", LATE);
  assert.equal(await cancel.isDisabled(), false);
  assert.deepEqual(errors, []);
});

test("this browser's sign-in the host never answers about ends, and its button can be pressed again", async (t) => {
  const asked = [];
  const live = { take: { url: "/signin/", token: "tk", header: "x-vibegarden-take" }, mend: { url: "/mend/", token: "tok", header: "x-vibegarden-mend" }, waits: { take: 300 } };
  // The person said not to use it: theirs to turn back on, on the tape
  const graph = { ...sampleGraph({ needs: { member: "none" } }), borrowing: "off" };
  const { page, errors, left, base } = await host(t, () => renderHtml(graph, { testHooks: true, live }), ({ url, body }) => { asked.push({ path: url.pathname, body }); });
  await page.addInitScript(() => { try { localStorage.setItem("sb-app-auth-token", "t1"); } catch {} });
  await page.goto(`${base}/`);
  await grown(page);
  await page.evaluate(() => vibegardenTest.setRole("member"));
  const use = page.locator(".tape .tape-use");
  await use.waitFor({ timeout: 3000 });
  assert.equal(asked.length, 0, "nothing handed over unasked");
  await use.click();
  assert.equal(await use.isDisabled(), true);
  await until(page, async () => !(await use.isDisabled()), "the button comes back");
  assert.equal(asked.length, 1);
  assert.equal(asked[0].body.use, true);
  await until(page, () => left["/signin/take"] === 1, "the question is let go of");
  assert.equal(await page.locator(".tape .tape-go").count(), 1, "the tape keeps its Sign in");
  // What the ask ends with: the sentence, and that it can be tried again
  const answer = await page.evaluate(() => vibegardenTest.borrowOffer({ use: true }));
  assert.deepEqual(answer, { ok: false, late: true, retry: true, reason: LATE });
  assert.deepEqual(errors, []);
});

test("a host busy with another sign-in check is asked again only so many times, and the tape keeps its Sign in", async (t) => {
  let asked = 0;
  const live = { take: { url: "/signin/", token: "tk", header: "x-vibegarden-take" }, mend: { url: "/mend/", token: "tok", header: "x-vibegarden-mend" }, waits: { busyTries: 3, busy: 80 } };
  const { page, errors, base } = await host(t, () => renderHtml(sampleGraph({ needs: { member: "none" } }), { testHooks: true, live }), ({ json }) => { asked++; json({ ok: false, busy: true }, 409); });
  await page.addInitScript(() => { try { localStorage.setItem("sb-app-auth-token", "t1"); } catch {} });
  await page.goto(`${base}/`);
  await grown(page);
  await until(page, () => asked === 3, "three tries");
  await page.waitForTimeout(700);
  assert.equal(asked, 3, "and no more");
  assert.equal(await page.locator(".tape .tape-go").count(), 1);
  // A change in what the browser holds is a new ask, with its own tries
  await page.evaluate(() => { localStorage.setItem("sb-app-auth-token", "t2"); dispatchEvent(new StorageEvent("storage", { key: "sb-app-auth-token", storageArea: localStorage })); });
  await until(page, () => asked === 6, "three more");
  await page.waitForTimeout(500);
  assert.equal(asked, 6);
  assert.deepEqual(errors, []);
});

test("a journey shown with a demo login offers this browser's sign-in with no click", async (t) => {
  const asked = [];
  const live = { take: { url: "/signin/", token: "tk", header: "x-vibegarden-take" }, mend: { url: "/mend/", token: "tok", header: "x-vibegarden-mend" } };
  const graph = sampleGraph();
  Object.assign(graph.roles.find((r) => r.name === "member"), { signin: "demo" });
  const { page, errors, base } = await host(t, () => renderHtml(graph, { testHooks: true, live }), ({ url, body, json }) => { asked.push({ path: url.pathname, body }); json({ ok: true, took: false, who: "member" }); });
  await page.addInitScript(() => { try { localStorage.setItem("sb-app-auth-token", "t1"); } catch {} });
  await page.goto(`${base}/`);
  await grown(page);
  await until(page, () => asked.length === 1, "handed over once");
  assert.deepEqual(asked[0], { path: "/signin/take", body: { storage: { "sb-app-auth-token": "t1" }, seen: [] } });
  // A real sign-in made in another tab follows, as for a journey with none
  await page.evaluate(() => { localStorage.setItem("sb-app-auth-token", "t2"); dispatchEvent(new StorageEvent("storage", { key: "sb-app-auth-token", storageArea: localStorage })); });
  await until(page, () => asked.length === 2, "and again when it changes");
  assert.deepEqual(asked[1].body.storage, { "sb-app-auth-token": "t2" });
  assert.deepEqual(errors, []);
});

const FILE = "src/routes/pricing.tsx";
const change = (n, at, label) => ({ id: `commit:${String(n).repeat(40)}`, kind: "commit", at, label, labelFrom: "subject", by: "Lovable", url: `https://example.test/${n}`,
  files: [{ path: FILE, added: 5, removed: 2 }], pages: ["/pricing"], pagesBehind: [], byPage: { "/pricing": { files: [FILE] } } });
const CHANGES = [change(1, "2026-03-02T10:00:00Z", "Add a pricing page"), change(4, "2026-04-20T10:00:00Z", "Compare the plans")];

test("a page's changes, the changes to take first and a before and after the host never answers each end: said where it was asked, with Try again", async (t) => {
  const asked = { history: 0, first: 0, visual: 0 };
  const live = { history: "/history", visual: { url: "/visual", token: "tok" }, waits: { pageHistory: 300, first: 300, compare: 500 } };
  const { page, errors, left, base } = await host(t, () => renderHtml(withChanges(sampleGraph()), { testHooks: true, live }), ({ url, res, json }) => {
    // Its changes: never the first time
    if (url.pathname === "/history") { if (++asked.history > 1) json({ file: FILE, created: true, changes: CHANGES }); return; }
    if (url.searchParams.has("first")) { asked.first++; return; }
    // The comparison: nothing at all, then a part and nothing after it
    if (++asked.visual === 1) return;
    res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8" });
    res.write(`${JSON.stringify({ part: { viewport: { width: 1280, height: 800 }, installing: true } })}\n`);
  });
  await page.goto(`${base}/`);
  await grown(page);
  await page.evaluate(() => { location.hash = `#open=${encodeURIComponent(vibegardenTest.model.branches.find((b) => b.page.path === "/pricing").page.id)}`; });
  await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "replay");
  const line = page.locator("#historyList .story-say");
  await line.waitFor({ timeout: 5000 });
  await until(page, async () => (await line.innerText()).startsWith(LATE), "the read ends with its sentence");
  await until(page, () => left["/history"] === 1, "and is let go of");
  const retry = line.getByRole("button", { name: "Try again" });
  assert.equal(await retry.isDisabled(), false);
  await retry.click();
  const row = page.locator("#historyList .story-item", { hasText: "Compare the plans" });
  await row.waitFor({ timeout: 5000 });

  // Which changes to take first: said once, let go of quietly
  await until(page, () => left["/visual"] === 1, "the ask is let go of");
  assert.equal(asked.first, 1);
  assert.equal(asked.visual, 0);

  await row.click();
  const words = "Opening both versions took too long, so the garden stopped.";
  await said(page, ".changed-page > .changed-message", words);
  assert.equal(asked.visual, 1);
  assert.equal(await page.locator(".changed-page .changed-grid").count(), 0, "the empty frames go");
  const again = page.locator(".changed-page .changed-do").getByRole("button", { name: "Try again" });
  assert.equal(await again.isDisabled(), false);
  // Again: it says a part, then nothing more, and ends the same way
  await again.click();
  await said(page, ".changed-page > .changed-message", "Installing that version’s packages, then opening it. The first time can take a few minutes…");
  await said(page, ".changed-page > .changed-message", words);
  assert.equal(asked.visual, 2);
  assert.equal(await page.locator(".changed-page .changed-do").getByRole("button", { name: "Try again" }).count(), 1);
  assert.deepEqual(errors, []);
});

test("a stream gone silent says so in the footer, is opened again, and the line goes with the next message", async (t) => {
  const streams = [];
  const live = { events: "/events", waits: { silent: 400 } };
  const { page, errors, base } = await host(t, () => renderHtml(sampleGraph(), { testHooks: true, live }), ({ res }) => {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
    res.write(": open\n\n");
    const stream = { at: Date.now(), closed: false, say: (message) => res.write(`data: ${JSON.stringify(message)}\n\n`) };
    res.on("close", () => { stream.closed = true; });
    streams.push(stream);
  });
  await page.goto(`${base}/`);
  await grown(page);
  const footer = () => page.locator("#headLine").innerText();
  // The host says something now and then: no line
  await until(page, () => streams.length === 1, "the stream opens");
  for (let i = 0; i < 4; i++) { streams[0].say({ stage: null, notice: null, beat: i }); await page.waitForTimeout(200); }
  assert.doesNotMatch(await footer(), /Lost touch/);
  // Then nothing
  await until(page, async () => (await footer()).includes(LOST), "the footer says it lost touch");
  await until(page, () => streams.length === 2, "and the stream is opened again");
  assert.equal(streams[0].closed, true, "the silent one is closed");
  assert.ok(streams[1].at - streams[0].at >= 1000, "a second later");
  assert.match(await footer(), /Lost touch/, "still said until the garden answers");
  // Silent again: once more, a little later
  await until(page, () => streams.length === 3, "opened a third time");
  assert.equal(streams[1].closed, true);
  assert.ok(streams[2].at - streams[1].at >= 2000 + 400, "after two seconds this time");
  streams[2].say({ stage: "Reading the code…", notice: null, beat: 9 });
  await until(page, async () => !(await footer()).includes(LOST), "the line goes with a message");
  assert.match(await footer(), /Reading the code…/);
  // And stays away while the garden keeps saying something
  for (let i = 0; i < 4; i++) { streams[2].say({ stage: null, notice: null, beat: 10 + i }); await page.waitForTimeout(200); }
  assert.doesNotMatch(await footer(), /Lost touch/);
  assert.equal(streams.length, 3);
  // The host's own notice comes back with its message
  await until(page, async () => (await footer()).includes(LOST), "silent again");
  await until(page, () => streams.length === 4, "opened again");
  streams[3].say({ stage: null, notice: "Your app isn't running at :5175", beat: 20 });
  await until(page, async () => (await footer()).includes("Your app isn't running at :5175"), "the notice is the host's again");
  assert.doesNotMatch(await footer(), /Lost touch/);
  assert.deepEqual(errors, []);
});

test("the picture pass keeps the journey it is on", () => {
  // The viewer's parts share one scope no test reads: the function by itself
  const source = /\nfunction setTaking\(p\) \{[\s\S]*?\n\}\n/.exec(readFileSync(new URL("../src/viewer/live.js", import.meta.url), "utf8"))[0];
  const taking = new Function(`let liveTaking = null, treeNeedsPaint = false; ${source}; return (p) => { setTaking(p); return liveTaking; };`)();
  assert.deepEqual(taking({ role: "member", pages: ["a", "a", "b"], done: 2, total: 9, nos: 1 }), { role: "member", pages: ["a", "b"], done: 2, total: 9 });
  assert.deepEqual(taking({ page: "a", done: 3, total: 9 }), { role: null, pages: ["a"], done: 3, total: 9 }, "a host that names none");
  assert.equal(taking(null), null);
});
