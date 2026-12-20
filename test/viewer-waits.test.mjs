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
// Whether a button was held at any moment from now on: what is seen right
// after a click on a slow machine may already be after its deadline, so the
// page itself watches for it. name: its words, where the selector has others
const watchHeld = (page, selector, name = null) => page.evaluate(([selector, name]) => {
  window.heldWatch?.disconnect();
  const held = () => [...document.querySelectorAll(selector)].some((b) => (!name || b.textContent.trim() === name) && b.disabled);
  window.heldSeen = held();
  window.heldWatch = new MutationObserver(() => { if (held()) window.heldSeen = true; });
  window.heldWatch.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["disabled"] });
}, [selector, name]);
const wasHeld = (page) => page.evaluate(() => window.heldSeen);
// The host's answer to a sign-in handed over (/signin/take), from `answer`.
// The page also tells the host every few seconds what this browser sends
// (/signin/heard): no offer, and not counted as one
const takes = (answer) => ({ url, json }) => { if (url.pathname !== "/signin/take") return json({ ok: true }); json(...answer()); };
// Until the page has nothing more to hand over: no offer under way, read,
// queued or waiting to be asked again. What was asked by then is all it
// asks, however slow the machine
const settled = (page) => page.waitForFunction(() => vibegardenTest.borrowIdle(), null, { timeout: 10000 });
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
  await watchHeld(page, ".mend.on button", "Sign in again");
  await signIn.click();
  assert.equal(await wasHeld(page), true, "held while it is asked");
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
  await watchHeld(page, ".tape .tape-use");
  await use.click();
  assert.equal(await wasHeld(page), true, "held while it is asked");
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
  const { page, errors, base } = await host(t, () => renderHtml(sampleGraph({ needs: { member: "none" } }), { testHooks: true, live }), takes(() => { asked++; return [{ ok: false, busy: true }, 409]; }));
  await page.addInitScript(() => { try { localStorage.setItem("sb-app-auth-token", "t1"); } catch {} });
  await page.goto(`${base}/`);
  await grown(page);
  await until(page, () => asked >= 3, "three tries");
  await settled(page);
  assert.equal(asked, 3, "and no more");
  assert.equal(await page.locator(".tape .tape-go").count(), 1);
  // A change in what the browser holds is a new ask, with its own tries
  await page.evaluate(() => { localStorage.setItem("sb-app-auth-token", "t2"); dispatchEvent(new StorageEvent("storage", { key: "sb-app-auth-token", storageArea: localStorage })); });
  await until(page, () => asked >= 6, "three more");
  await settled(page);
  assert.equal(asked, 6, "and no more");
  assert.deepEqual(errors, []);
});

test("a sign-in handed over with no click whose check took too long is handed over again, so many times at most", async (t) => {
  let asked = 0;
  const live = { take: { url: "/signin/", token: "tk", header: "x-vibegarden-take" }, mend: { url: "/mend/", token: "tok", header: "x-vibegarden-mend" }, waits: { busyTries: 3, busy: 80, late: 120 } };
  const { page, errors, base } = await host(t, () => renderHtml(sampleGraph({ needs: { member: "none" } }), { testHooks: true, live }), takes(() => { asked++; return [{ ok: true, took: false, retry: true, reason: "That took too long. Try again." }]; }));
  await page.addInitScript(() => { try { localStorage.setItem("sb-app-auth-token", "t1"); } catch {} });
  await page.goto(`${base}/`);
  await grown(page);
  await until(page, () => asked >= 3, "three tries");
  await settled(page);
  assert.equal(asked, 3, "and no more");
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

test("a page's changes and a before and after the host never answers each end: said where it was asked, with Try again", async (t) => {
  const asked = { history: 0, visual: 0 };
  const live = { history: "/history", visual: { url: "/visual", token: "tok" }, waits: { pageHistory: 300, compare: 500 } };
  const { page, errors, left, base } = await host(t, () => renderHtml(withChanges(sampleGraph()), { testHooks: true, live }), ({ url, res, json }) => {
    // Its changes: never the first time
    if (url.pathname === "/history") { if (++asked.history > 1) json({ file: FILE, created: true, changes: CHANGES }); return; }
    // The comparison: nothing at all, then a part and nothing after it
    if (++asked.visual === 1) return;
    res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8" });
    res.write(`${JSON.stringify({ part: { viewport: { width: 1280, height: 800 }, installing: true } })}\n`);
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/`);
  await grown(page);
  await page.evaluate(() => { location.hash = `#open=${encodeURIComponent(vibegardenTest.model.branches.find((b) => b.page.path === "/pricing").page.id)}`; });
  await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "replay");
  // The page's own history is a sheet on a phone (past one the column is Changes, filtered to the page)
  await page.locator(".toggles [data-panel=historyPanel]").click();
  const line = page.locator("#historyList .story-say");
  await line.waitFor({ timeout: 5000 });
  await until(page, async () => (await line.innerText()).startsWith(LATE), "the read ends with its sentence");
  await until(page, () => left["/history"] === 1, "and is let go of");
  const retry = line.getByRole("button", { name: "Try again" });
  assert.equal(await retry.isDisabled(), false);
  await retry.click();
  const row = page.locator("#historyList .story-item", { hasText: "Compare the plans" });
  await row.waitFor({ timeout: 5000 });

  assert.equal(asked.visual, 0, "nothing is compared until a change is opened");

  await row.click();
  const words = "Opening both versions took too long, so the garden stopped.";
  await said(page, ".changed-page > .changed-message", words);
  assert.equal(asked.visual, 1);
  assert.equal(await page.locator(".changed-page .changed-grid").count(), 0, "the empty frames go");
  const again = page.locator(".changed-page .changed-do").getByRole("button", { name: "Try again" });
  assert.equal(await again.isDisabled(), false);
  // Again: it says a part, then nothing more, and ends the same way
  await again.click();
  await said(page, ".changed-page > .changed-message", "Installing that version’s packages, then opening it. This can take up to a minute and a half.");
  await said(page, ".changed-page > .changed-message", words);
  assert.equal(asked.visual, 2);
  assert.equal(await page.locator(".changed-page .changed-do").getByRole("button", { name: "Try again" }).count(), 1);
  assert.deepEqual(errors, []);
});

test("a stream gone silent says so in the footer, is opened again, and the line goes with the next message", async (t) => {
  const streams = [];
  // Well over the 200 ms between the host's messages, which a busy runner
  // stretches: only a stream that has truly stopped is silent for this long
  const silent = 1000;
  // The host says something every 200 ms from the moment a stream opens,
  // on its own timer, until told to stop: a slow test never makes it silent
  const live = { events: "/events", waits: { silent } };
  const { page, errors, base } = await host(t, () => renderHtml(sampleGraph(), { testHooks: true, live }), ({ res }) => {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
    res.write(": open\n\n");
    const stream = { at: Date.now(), closed: false, say: (message) => res.write(`data: ${JSON.stringify(message)}\n\n`) };
    let beat = 0;
    // what: the host's state, said again with each beat, as a host does
    stream.talk = (on, what = { stage: null, notice: null }) => { clearInterval(stream.talking); if (on) stream.talking = setInterval(() => stream.say({ ...what, beat: beat++ }), 200); };
    res.on("close", () => { stream.closed = true; stream.talk(false); });
    if (streams.length === 0) stream.talk(true);
    streams.push(stream);
  });
  await page.goto(`${base}/`);
  await grown(page);
  const footer = () => page.locator("#headLine").innerText();
  // The host says something now and then: no line
  await until(page, () => streams.length === 1, "the stream opens");
  await page.waitForTimeout(800);
  assert.doesNotMatch(await footer(), /Lost touch/);
  assert.equal(streams.length, 1);
  // Then nothing
  streams[0].talk(false);
  await until(page, async () => (await footer()).includes(LOST), "the footer says it lost touch");
  await until(page, () => streams.length === 2, "and the stream is opened again");
  assert.equal(streams[0].closed, true, "the silent one is closed");
  assert.ok(streams[1].at - streams[0].at >= 1000, "a second later");
  assert.match(await footer(), /Lost touch/, "still said until the garden answers");
  // Silent again: once more, a little later
  await until(page, () => streams.length === 3, "opened a third time");
  assert.equal(streams[1].closed, true);
  // Two seconds and the silence, where the first was one: when each
  // request reaches the host varies by a little on a busy machine
  assert.ok(streams[2].at - streams[1].at >= 2000 + silent / 2, "after two seconds this time");
  streams[2].say({ stage: "Reading the code…", notice: null, beat: 9 });
  // And stays away while the garden keeps saying something
  streams[2].talk(true, { stage: "Reading the code…", notice: null });
  await until(page, async () => !(await footer()).includes(LOST), "the line goes with a message");
  assert.match(await footer(), /Reading the code…/);
  await page.waitForTimeout(800);
  assert.doesNotMatch(await footer(), /Lost touch/);
  assert.equal(streams.length, 3);
  streams[2].talk(false);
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

// ---------- What a real app showed (18 December 2026) ---------------------------------------------
const DOT = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const DOWN = "Your app isn't running at :6351";
const hears = (page, message) => page.evaluate((message) => vibegardenTest.receive({ stage: null, notice: null, ...message }), message);

test("with the app down an open page is its saved picture and says so: no live frame, no Edit page, and the frame goes on leaving the page", async (t) => {
  const graph = sampleGraph();
  for (const n of graph.nodes) if (n.path === "/pricing") n.evidence = [{ kind: "browser", url: "http://localhost:5175/pricing", screenshot: DOT }];
  const live = { frame: "/frame", history: "/history", app: "http://localhost:6351" };
  let frames = 0;
  const { page, errors, base } = await host(t, () => renderHtml(graph, { testHooks: true, live }), ({ url, json }) => {
    if (url.pathname === "/frame") { frames++; json({ port: 1, journeys: [{ name: "member", usable: true }, { name: "guest", usable: true }] }); return; }
    if (url.pathname === "/history") json({ file: FILE, created: true, changes: CHANGES });
  });
  // The app's own frames: asked for, never answered here
  const framed = [];
  page.on("request", (r) => { if (/^http:\/\/\w+\.localhost:1\//.test(r.url())) framed.push(r.url()); });
  await page.goto(`${base}/`);
  await grown(page);
  await page.evaluate(() => { location.hash = `#open=${encodeURIComponent(vibegardenTest.model.branches.find((b) => b.page.path === "/pricing").page.id)}`; });
  await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "replay");
  // The address bar names the page's path; its title is the app's address as the host has it now
  assert.equal(await page.locator("#url").innerText(), "/pricing");
  assert.equal(await page.locator("#url").getAttribute("title"), "localhost:6351/pricing");
  await page.locator("#view .live iframe").waitFor({ state: "attached", timeout: 5000 });
  assert.equal(framed.length, 1);
  assert.equal(await page.locator("#pointAsk").isVisible(), true);
  // The page's own history, with its Live row, is the phone's sheet: past a
  // phone it is drawn there all the same, out of sight
  const row = page.locator("#historyLive .story-live"), text = (part) => row.locator(part).evaluate((e) => e.textContent);
  await row.waitFor({ state: "attached", timeout: 5000 });
  assert.equal(await text(".story-name"), "Live");

  // The host says the app stopped answering
  await hears(page, { notice: DOWN });
  await until(page, async () => await page.locator("#view .live").count() === 0, "the live frame goes");
  assert.equal(await page.locator("#view .app-down-note").innerText(), "Your app isn't running. This is the picture the garden saved.");
  assert.equal(await page.locator("#view img").count(), 1, "the picture stays");
  assert.equal(await page.locator("#pointAsk").isVisible(), false, "nothing to edit");
  assert.equal(await page.locator("#liveMark").isVisible(), false);
  assert.deepEqual([await text(".story-name"), await text(".story-title")], ["Saved picture", "Your app isn't running."]);
  assert.doesNotMatch(await page.locator("#replay").innerText(), /as it is now|what you do here saves/);
  // Drawn again while it is down: still no frame asked for
  const was = [frames, framed.length];
  await hears(page, { notice: DOWN, graph: { ...graph, generatedAt: "2026-12-18T10:00:00Z", firstCommitDate: "2026-11-19" } });
  await page.waitForTimeout(300);
  assert.deepEqual([frames, framed.length], was);

  // Back, on another port: the address follows, and the frame is asked for again
  await hears(page, { app: "http://localhost:6356" });
  await until(page, async () => await page.locator("#url").getAttribute("title") === "localhost:6356/pricing", "the address bar has the new port");
  await page.locator("#view .live iframe").waitFor({ state: "attached", timeout: 5000 });
  assert.equal(await page.locator("#view .app-down-note").count(), 0);
  assert.equal(await text(".story-name"), "Live");
  // Back on the tree the frame is let go of
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "tree");
  assert.equal(await page.locator(".live iframe").count(), 0);
  assert.deepEqual(errors, []);
});

test("a garden that refuses the stream twice running is said to be out of touch at once, not after the silence", async (t) => {
  // Nothing listens there
  const gone = createServer();
  await new Promise((done) => gone.listen(0, "127.0.0.1", done));
  const port = gone.address().port;
  await new Promise((done) => gone.close(done));
  const live = { events: `http://127.0.0.1:${port}/events`, waits: { silent: 60000 } };
  const { page, errors, base } = await host(t, () => renderHtml(sampleGraph(), { testHooks: true, live }), () => {});
  await page.goto(`${base}/`);
  await grown(page);
  const started = Date.now();
  for (let i = 0; i < 400 && !(await page.locator("#headLine").innerText()).includes(LOST); i++) await page.waitForTimeout(50);
  assert.match(await page.locator("#headLine").innerText(), /Lost touch with the garden\. Trying again…/);
  assert.ok(Date.now() - started < 20000, "well inside the silence it would have waited out");
  assert.deepEqual(errors, []);
});

test("this browser's sign-in is not offered again for each page a visitor is stopped at, and with nothing here that looks like a session it is offered once", async (t) => {
  for (const holds of [false, true]) {
    let asked = 0;
    const live = { take: { url: "/signin/", token: "tk", header: "x-vibegarden-take" }, mend: { url: "/mend/", token: "tok", header: "x-vibegarden-mend" } };
    const graph = sampleGraph({ needs: { member: "none" } });
    const { page, errors, base } = await host(t, () => renderHtml(graph, { testHooks: true, live }), ({ json }) => { asked++; json({ ok: true, took: false }); });
    if (holds) await page.addInitScript(() => { try { localStorage.setItem("sb-app-auth-token", "t1"); } catch {} });
    await page.goto(`${base}/`);
    await grown(page);
    await until(page, () => asked === 1, "offered on load");
    // Visitor's pictures come in, one more page stopped at a sign-in each time
    const open = graph.nodes.filter((n) => n.type === "page" && n.role === "guest" && n.status === "observed").slice(0, 6);
    for (let i = 1; i <= open.length; i++) {
      const stopped = new Set(open.slice(0, i).map((n) => n.id));
      await hears(page, { graph: { ...graph, nodes: graph.nodes.map((n) => (stopped.has(n.id) ? { ...n, status: "blocked", reason: "Went to /login instead", evidence: [] } : n)) } });
      await page.waitForTimeout(120);
    }
    await page.waitForTimeout(400);
    assert.equal(asked, 1, holds ? "what it holds was judged by the pages there at the start" : "nothing here to offer a second time");
    // The person's own ask is always made
    await page.evaluate(() => vibegardenTest.borrowOffer({ use: true, again: true }));
    await until(page, () => asked === 2, "asked when pressed");
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test("a journey that needs a sign-in: no word of a demo login before its turn, its stopped pictures said on an opened page with Try again, and its turn's set-up said in the footer", async (t) => {
  const asked = [];
  const live = { mend: { url: "/mend/", token: "tok", header: "x-vibegarden-mend" } };
  const graph = sampleGraph({ needs: { member: "none" } });
  const withMember = (more) => ({ ...graph, roles: graph.roles.map((r) => (r.name === "member" ? { ...r, ...more } : r)) });
  // The first seconds: a demo login may be tried, and nothing says where Member's pictures are
  const { page, errors, base } = await host(t, () => renderHtml(withMember({ demo: { state: "trying", opened: 0, of: 12 } }), { testHooks: true, live }), ({ url, body, json }) => { asked.push([url.pathname, body]); json({ ok: true }); });
  await page.goto(`${base}/`);
  await grown(page);
  await page.evaluate(() => vibegardenTest.setRole("member"));
  const tape = page.locator('.tape[data-role="member"]');
  await tape.locator(".tape-go").waitFor({ timeout: 3000 });
  assert.doesNotMatch(await tape.innerText(), /demo login/i);
  // Its turn: the footer says what the garden is at before the first picture
  await hears(page, { stage: "Taking pictures of Member’s pages… 0 of 12", picturing: { role: "member", pages: [], done: 0, total: 12 }, graph: withMember({ demo: { state: "trying", opened: 0, of: 12 }, filling: { state: "taking", done: 0, of: 12 } }) });
  await until(page, async () => (await page.locator("#headLine").innerText()).startsWith("Making a demo login for Member…"), "the set-up is said");
  await hears(page, { stage: "Taking pictures of Member’s pages… 3 of 12", picturing: { role: "member", pages: [], done: 3, total: 12 } });
  await until(page, async () => (await page.locator("#headLine").innerText()).startsWith("Taking pictures of Member’s pages… 3 of 12"), "then the count");
  // The separator is set in a face whose dot has a width
  assert.doesNotMatch(await page.locator("#headLine .sep").first().evaluate((s) => getComputedStyle(s).fontFamily), /Overpass/);
  assert.ok(await page.locator("#headLine .sep").first().evaluate((s) => { const r = document.createRange(); r.selectNodeContents(s); return r.getBoundingClientRect().width > 8; }), "the dot stands clear of the count");

  // Stopped: an opened page of it says so, with Try again beside Sign in
  await hears(page, { picturing: null, graph: withMember({ demo: { state: "trying", opened: 0, of: 12 }, filling: { state: "stopped", done: 0, of: 12, why: "It took too long, so the garden stopped." } }) });
  await tape.locator(".fill-again").waitFor({ timeout: 3000 });
  assert.doesNotMatch(await tape.innerText(), /Making a demo login/);
  await page.locator('.pt[aria-label^="Team,"]').dispatchEvent("click");
  await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "replay");
  assert.equal(await page.locator("#view .noshot .next").innerText(), "Next: Stopped: It took too long, so the garden stopped.");
  assert.deepEqual(await page.locator("#view .noshot .mend-do button").evaluateAll((all) => all.map((b) => b.textContent)), ["Sign in", "Try again"]);
  await page.locator("#view .noshot .mend-do").getByRole("button", { name: "Try again" }).click();
  await until(page, () => asked.length === 1, "asked to start again");
  assert.deepEqual(asked[0], ["/mend/retry", { role: "member" }]);
  assert.deepEqual(errors, []);
});

test("a page's names are there at once, and the heading its picture showed is in the card under the pointer", async (t) => {
  const graph = sampleGraph();
  for (const n of graph.nodes) if (n.path === "/pricing") n.heading = "Plans for every team";
  const { page, errors, base } = await host(t, () => renderHtml(graph, { testHooks: true }), () => {});
  // Motion as a person has it: the tree takes a second and a half to grow
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(`${base}/`);
  await page.waitForFunction(() => document.querySelectorAll(".pt").length > 3);
  const seen = await page.evaluate(() => [...document.querySelectorAll(".pt:not(.quiet):not([hidden])")].filter((b) => getComputedStyle(b).opacity === "1").length);
  assert.ok(seen > 8, `names on the first paint, not after the tree has grown: ${seen}`);
  await grown(page);
  await page.waitForFunction(() => [...document.querySelectorAll(".pt")].every((b) => b.style.opacity === ""), null, { timeout: 8000 });
  await page.waitForTimeout(400);
  await page.locator('.pt[aria-label^="Pricing,"] .tag').hover();
  await page.locator(".peek.on").waitFor({ timeout: 3000 });
  assert.equal(await page.locator(".peek .peek-heading").innerText(), "Plans for every team");
  assert.deepEqual(errors, []);
});
