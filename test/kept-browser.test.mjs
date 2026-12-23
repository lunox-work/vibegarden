// One browser kept for the garden's own work (keptBrowser), and a sign-in
// check that always ends: it uses the browser it is given and leaves it
// open, stops when it is told to, and the host answers by its deadline,
// stays busy until the check has really ended, and holds nothing against a
// sign-in it never got an answer about
import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BROWSER_CLOSED, keptBrowser, launchBrowser, systemChromium } from "../src/browser.mjs";
import { previewOut, ROOM_BYTES } from "../src/suite-paths.mjs";
import { OPENS_LATE, borrowedState, opensWith } from "../src/signin.mjs";
import { snapshot } from "../src/screen.mjs";
import { createSigninLog } from "../src/signin-report.mjs";
import { TAKE_HEADER, TAKE_LATE, createTake } from "../src/host/take.mjs";

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// A browser as far as keptBrowser knows one
function fakeBrowser() {
  const heard = [];
  const browser = {
    connected: true, closed: 0,
    isConnected: () => browser.connected,
    on: (name, fn) => { if (name === "disconnected") heard.push(fn); },
    close: async () => { browser.closed++; browser.connected = false; },
    // Gone by itself: a crash, or closed by something else
    die: () => { browser.connected = false; heard.forEach((fn) => fn()); },
  };
  return browser;
}

test("a system Chromium is found at the first usual place that has one", async () => {
  if (process.platform === "win32") return;
  const has = async (file) => file === "/usr/bin/chromium-browser" || file === "/usr/bin/google-chrome";
  assert.equal(await systemChromium({ has }), "/usr/bin/chromium-browser");
  assert.equal(await systemChromium({ has: async () => false }), null);
});

test("a builder's preview keeps its garden under the temporary folder when home has no room", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "vg-room-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const roomy = await previewOut(dir, { free: async () => ROOM_BYTES });
  assert.ok(!roomy.startsWith(tmpdir()), roomy);
  const was = process.env.VIBEGARDEN_RUNTIME;
  delete process.env.VIBEGARDEN_RUNTIME;
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_RUNTIME; else process.env.VIBEGARDEN_RUNTIME = was; });
  const small = await previewOut(dir, { free: async () => 16 * 1024 ** 2 });
  assert.equal(small, join(tmpdir(), "vibegarden", roomy.split(/[\\/]/).pop()));
  assert.equal(process.env.VIBEGARDEN_RUNTIME, join(tmpdir(), "vibegarden", ".runtime"));
});

test("a kept browser is launched once for everyone who asks at the same time", async () => {
  const made = [];
  let land = null;
  const kept = keptBrowser({ launch: () => new Promise((done) => { land = () => { made.push(fakeBrowser()); done(made.at(-1)); }; }) });
  const both = [kept.get(), kept.get()];
  await sleep(5);
  land();
  const [a, b] = await Promise.all(both);
  assert.equal(made.length, 1);
  assert.equal(a, b);
  assert.equal(await kept.get(), a, "and it is the same one afterwards");
  assert.equal(made.length, 1);
  await kept.close();
});

test("a kept browser that has gone is launched again", async () => {
  const made = [];
  const kept = keptBrowser({ launch: async () => { made.push(fakeBrowser()); return made.at(-1); } });
  const first = await kept.get();
  first.die();
  const second = await kept.get();
  assert.notEqual(second, first);
  assert.equal(made.length, 2);
  // Gone without a word: asked, it says it isn't connected
  second.connected = false;
  const third = await kept.get();
  assert.notEqual(third, second);
  assert.equal(made.length, 3);
  assert.equal(await kept.get(), third);
  await kept.close();
  assert.equal(third.closed, 1, "only the one it holds is closed");
  assert.equal(first.closed, 0);
});

test("a launch that fails is tried again by the next to ask", async () => {
  let n = 0;
  const browser = fakeBrowser();
  const kept = keptBrowser({ launch: async () => { if (++n === 1) throw new Error("no Chromium here"); return browser; } });
  await assert.rejects(kept.get(), /no Chromium here/);
  assert.equal(await kept.get(), browser);
  assert.equal(n, 2);
  await kept.close();
});

test("a closed kept browser gives no browser, one being launched included", async () => {
  const browser = fakeBrowser();
  const kept = keptBrowser({ launch: async () => browser });
  await kept.get();
  await kept.close();
  await kept.close();
  assert.equal(browser.closed, 1);
  await assert.rejects(kept.get(), new RegExp(BROWSER_CLOSED));
  // Closed while it launches: the launch is closed as it lands
  let land = null;
  const late = fakeBrowser(), slow = keptBrowser({ launch: () => new Promise((done) => { land = () => done(late); }) });
  const asked = slow.get();
  asked.catch(() => {});
  await sleep(5);
  const closing = slow.close();
  land();
  await closing;
  await assert.rejects(asked, new RegExp(BROWSER_CLOSED));
  assert.equal(late.closed, 1);
  // Never launched: nothing to close
  let launches = 0;
  const unused = keptBrowser({ launch: async () => { launches++; return fakeBrowser(); } });
  await unused.close();
  assert.equal(launches, 0);
});

// An app whose pages open for anyone (/open) or never answer (anything else)
async function app(t) {
  const asked = [];
  const server = createServer((req, res) => {
    asked.push(req.url);
    if (req.url === "/open") res.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><html><head><title>App</title></head><body><h1>Open</h1></body></html>");
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { origin: `http://127.0.0.1:${server.address().port}`, asked };
}
async function realBrowser(t) {
  const kept = keptBrowser({ launch: () => launchBrowser({ installs: false }) });
  t.after(() => kept.close());
  return { kept, browser: await kept.get() };
}

test("a sign-in check uses the browser it is given and leaves it open, with nothing of its own in it", async (t) => {
  const { origin } = await app(t), { kept, browser } = await realBrowser(t);
  const { chromium } = await import("playwright");
  const state = borrowedState({ app: origin, storage: { token: "member" } });
  // No launch of its own: one would throw here
  const none = { launch: async () => { throw new Error("launched its own"); } };
  assert.equal(await opensWith(none, state, [`${origin}/open`], { renewals: false, browser }), true);
  assert.equal(browser.isConnected(), true);
  assert.equal(browser.contexts().length, 0);
  assert.equal(await opensWith(none, state, [`${origin}/open`], { renewals: false, browser: () => kept.get() }), true, "or a function giving one");
  assert.equal(browser.contexts().length, 0);
  // None to be had: it launches its own, as before, and closes it
  assert.equal(await opensWith(chromium, state, [`${origin}/open`], { renewals: false, browser: async () => { throw new Error("no browser"); } }), true);
  assert.equal(browser.contexts().length, 0);
});

test("a sign-in check told to stop ends at once, as one that didn't answer in time", async (t) => {
  const { origin, asked } = await app(t), { browser } = await realBrowser(t);
  const state = borrowedState({ app: origin, storage: { token: "member" } });
  const stopping = new AbortController(), tried = [];
  // Told to stop once the page is on its way: a busy machine can take longer
  // than any fixed wait to get a tab that far
  let began = Date.now();
  const watch = setInterval(() => { if (!asked.includes("/never")) return; clearInterval(watch); began = Date.now(); setTimeout(() => stopping.abort(), 300); }, 20);
  t.after(() => clearInterval(watch));
  const opened = await opensWith(null, state, [`${origin}/never`, `${origin}/open`], { renewals: false, browser, signal: stopping.signal, onTry: (x) => tried.push(x) });
  assert.equal(opened, false);
  assert.ok(Date.now() - began < 8000, `ended in ${Date.now() - began} ms, long before the page's own 15 s`);
  assert.deepEqual(tried, [{ path: "/never", why: OPENS_LATE }], "and the next address isn't tried");
  assert.deepEqual(asked, ["/never"]);
  assert.equal(browser.isConnected(), true);
  assert.equal(browser.contexts().length, 0, "its context is closed");
  // Stopped before it began: nothing is opened
  assert.equal(await opensWith(null, state, [`${origin}/open`], { browser, signal: AbortSignal.abort() }), false);
  assert.deepEqual(asked, ["/never"]);
});

// An app with no sign-in at all: one page of a few fixed words asking to
// log in, the same for everyone, and one that says the same to everyone
async function wordsApp(t) {
  const page = (body) => `<!doctype html><html><head><title>App</title></head><body>${body}</body></html>`;
  const server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(req.url === "/locked" ? page('<h1>Not here</h1><p>Please log in with the right account to see this page.</p><a href="/">Back to Home</a>') : page("<h1>Open</h1><p>The same for everyone.</p>"));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}`;
}

test("a sign-in check judges a page by the pictures' own rule: a few fixed words asking to log in stop it, whatever the browser holds", async (t) => {
  const origin = await wordsApp(t), { browser } = await realBrowser(t);
  // Another app's cache, and no cookie: nothing of a sign-in
  const state = borrowedState({ app: origin, storage: { "cache:list": "[1,2]" } }), tried = [];
  assert.equal(await opensWith(null, state, [`${origin}/locked`], { renewals: false, browser, onTry: (x) => tried.push(x) }), false);
  assert.deepEqual(tried, [{ path: "/locked", why: "asked to sign in on the page" }]);
});

test("a sign-in check counts a page only where it shows something a visitor wasn't shown", async (t) => {
  const origin = await wordsApp(t), { browser } = await realBrowser(t);
  // The screen a visitor was shown there, as the pictures keep it
  const visitor = await browser.newPage();
  await visitor.goto(`${origin}/open`);
  const seen = { "/open": (await snapshot(visitor)).key };
  await visitor.close();
  const state = borrowedState({ app: origin, storage: { token: "member" } }), tried = [];
  assert.equal(await opensWith(null, state, [`${origin}/open`], { renewals: false, browser, seen, onTry: (x) => tried.push(x) }), false);
  assert.deepEqual(tried, [{ path: "/open", why: "shows what a visitor is shown" }]);
  assert.equal(await opensWith(null, state, [`${origin}/open`], { renewals: false, browser, seen: { "/open": "000000000000" } }), true, "another screen opens it");
  assert.equal(await opensWith(null, state, [`${origin}/open`], { renewals: false, browser }), true, "with none kept, the rule alone judges it");
  assert.equal(browser.contexts().length, 0);
});

// Seen on a real app (Vite, Supabase): an account of neither kind it knows
// was told so on every page, in Portuguese, and kept as a member's sign-in
// with 25 pictures of the refusal
test("a sign-in shown the very same screen on three pages got into none; two alike, or one that differs, is in", async (t) => {
  const { browser } = await realBrowser(t);
  const server = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(`<!doctype html><title>App</title>${req.url === "/tasks" ? "<h1>Tarefas</h1>" : "<h1>Conta sem perfil</h1><p>Este email não está vinculado a uma paciente.</p>"}`); });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const origin = `http://127.0.0.1:${server.address().port}`, state = borrowedState({ app: origin, storage: { token: "member" } });
  const judge = async (...paths) => { const tried = []; return [await opensWith(null, state, paths.map((p) => origin + p), { renewals: false, browser, onTry: (x) => tried.push(x) }), tried]; };
  assert.deepEqual(await judge("/plan", "/chat", "/feed"), [false, [{ path: "/plan", why: "shows the same screen on every page" }]]);
  assert.deepEqual(await judge("/plan", "/chat", "/tasks"), [true, [{ path: "/plan", why: null }]]);
  assert.equal((await judge("/plan", "/chat"))[0], true, "two are too few to say");
  assert.equal(browser.contexts().length, 0);
});

// The host's side of it, with the real check in the kept browser
async function taking(t, { origin, kept, opensMs, opens = undefined, leaveMs = undefined }) {
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-kept-")), was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = dir;
  t.after(async () => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; await rm(dir, { recursive: true, force: true }); });
  const roles = [{ name: "guest", kind: "account" }, { name: "member", kind: "account", signin: "none" }];
  const log = createSigninLog(), signedIn = { n: 0 };
  const take = createTake({ repo: join(dir, "code", "app"), log, opensMs, ...(opens ? { opens } : {}), ...(leaveMs ? { leaveMs } : {}), garden: { graph: { roles }, state: { scan: { roles } }, borrowAim: () => ({ who: "member", paths: ["/never"] }), appAddress: async () => origin, signedIn: async () => { signedIn.n++; }, ...(kept ? { browser: () => kept.get() } : {}) } });
  const offer = (cookie, body = {}) => take.respond({ method: "POST", action: "take", origin, header: (name) => ({ [TAKE_HEADER]: take.token, "content-type": "application/json", cookie })[name], text: JSON.stringify({ storage: {}, seen: [], ...body }) });
  return { take, offer, log, signedIn, said: () => log.view().tries.map((x) => [x.way, x.state, x.outcome, x.n]) };
}

test("a check of an app that never answers ends within its time, is busy meanwhile, and is tried again the next time", async (t) => {
  const { origin, asked } = await app(t), { kept, browser } = await realBrowser(t);
  const a = await taking(t, { origin, kept, opensMs: 1500 });
  const began = Date.now(), first = a.offer("session=x");
  // Not for ever: on a machine too busy to get a tab to the app within the
  // check's time the app is never asked, and the test says so and ends
  while (!asked.length && Date.now() - began < 20000) await sleep(10);
  assert.equal(asked.length, 1, "the check asked the app within its time");
  assert.deepEqual(await a.offer("session=x"), { status: 409, body: { ok: false, busy: true } }, "a second offer during it is busy");
  assert.deepEqual(await a.offer("session=other"), { status: 409, body: { ok: false, busy: true } });
  assert.deepEqual(await first, { status: 200, body: { ok: true, took: false, retry: true, reason: TAKE_LATE } });
  assert.ok(Date.now() - began < 1500 + 1000, `answered in ${Date.now() - began} ms`);
  await a.take.checking;
  assert.equal(a.take.checking, null);
  assert.equal(browser.isConnected(), true);
  assert.equal(browser.contexts().length, 0, "nothing of the check is left in the kept browser");
  assert.equal(a.signedIn.n, 0);
  assert.deepEqual(a.said(), [["browser", "off", "took too long", 1]]);
  // Not held against it: the same sign-in is checked again, with no "again"
  const second = await a.offer("session=x");
  assert.deepEqual(second.body, { ok: true, took: false, retry: true, reason: TAKE_LATE });
  assert.equal(asked.length, 2, "the app was asked a second time");
  await a.take.checking;
  assert.equal(browser.contexts().length, 0);
  assert.deepEqual(a.said(), [["browser", "off", "took too long", 2]]);
});

test("the answer goes at the deadline though the check hasn't ended, and every offer is busy until it has", async (t) => {
  let end = null, calls = 0, got = null;
  const opens = (_state, _hrefs, _settings, more) => { calls++; got = more; return new Promise((done) => { end = done; }); };
  const a = await taking(t, { origin: "http://localhost:5173", opensMs: 200, opens });
  const began = Date.now(), answer = await a.offer("session=x");
  assert.deepEqual(answer.body, { ok: true, took: false, retry: true, reason: TAKE_LATE });
  assert.ok(Date.now() - began >= 190 && Date.now() - began < 2000, `answered in ${Date.now() - began} ms`);
  assert.equal(got.signal.aborted, true, "the check was told to stop before the answer went");
  assert.equal(typeof got.browser, "function");
  assert.equal(await got.browser(), undefined, "a garden with no kept browser gives none");
  assert.equal((await a.offer("session=x")).status, 409, "still ending: busy");
  assert.equal((await a.offer("session=x", { again: true })).status, 409);
  assert.equal(calls, 1);
  // It got in after all, too late: not kept, and not refused either
  end(true);
  await a.take.checking;
  assert.equal(a.take.checking, null);
  assert.equal(a.signedIn.n, 0);
  assert.deepEqual(a.said(), [["browser", "off", "took too long", 1]]);
  const next = a.offer("session=x");
  while (calls < 2) await sleep(5);
  end(true);
  assert.deepEqual((await next).body, { ok: true, took: true, who: "member" });
  assert.equal(a.signedIn.n, 1);
});

test("a check that never ends holds the next off only a while past its deadline, and what it finds after that goes (F7)", async (t) => {
  let end = null, calls = 0;
  const opens = () => { calls++; return new Promise((done) => { end = done; }); };
  const a = await taking(t, { origin: "http://localhost:5173", opensMs: 100, leaveMs: 200, opens });
  assert.equal((await a.offer("session=x")).body.retry, true);
  assert.equal((await a.offer("session=x")).status, 409, "busy while it may still end");
  await sleep(350);
  assert.equal(a.take.checking, null, "left behind");
  const stuck = end;
  const next = a.offer("session=y");
  while (calls < 2) await sleep(5);
  end(true);
  assert.deepEqual((await next).body, { ok: true, took: true, who: "member" }, "the next is checked");
  // The one left behind ends at last, with a yes: not kept over the newer
  stuck(true);
  await sleep(20);
  assert.equal(a.signedIn.n, 1);
});

test("a check that answers in time is not cut short by what comes after it, and a refusal in time is remembered", async (t) => {
  let calls = 0;
  const a = await taking(t, { origin: "http://localhost:5173", opensMs: 300, opens: async () => { calls++; return false; } });
  assert.deepEqual((await a.offer("session=x")).body, { ok: true, took: false, who: "member" });
  assert.deepEqual((await a.offer("session=x")).body, { ok: true, took: false, who: "member" });
  assert.equal(calls, 1, "refused before, and the same: not opened again");
  // Slow to be kept (the garden takes its pictures again), quick to answer
  const slow = createTake({ repo: join(process.env.VIBEGARDEN_SESSIONS, "code", "slow"), opensMs: 150, opens: async () => true, garden: { graph: { roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account", signin: "none" }] }, state: { scan: { roles: [] } }, borrowAim: () => ({ who: "member", paths: ["/home"] }), appAddress: async () => "http://localhost:5173", signedIn: () => sleep(400) } });
  const answer = await slow.respond({ method: "POST", action: "take", origin: "http://localhost:5173", header: (name) => ({ [TAKE_HEADER]: slow.token, "content-type": "application/json", cookie: "session=x" })[name], text: JSON.stringify({ storage: {}, seen: [] }) });
  assert.deepEqual(answer.body, { ok: true, took: true, who: "member" });
});

test("nothing that looks like a session, nothing to try: no browser opens for an empty state, a cache, or a visitor's own", async (t) => {
  let calls = 0;
  const a = await taking(t, { origin: "http://localhost:5173", opensMs: 300, opens: async () => { calls++; return true; } });
  assert.deepEqual((await a.offer("")).body, { ok: true, took: false }, "an empty state");
  assert.deepEqual((await a.offer("", { storage: { "cache:list": "[1,2]", lang: "en" } })).body, { ok: true, took: false }, "another app's cache");
  assert.deepEqual((await a.offer("theme=dark", { storage: { lang: "en" }, seen: ["theme"] })).body, { ok: true, took: false }, "a visitor's own: a cookie its script reads");
  assert.equal(calls, 0, "no check was run for any of them");
  assert.deepEqual(a.log.view().tries.filter((x) => x.why === "nothing this browser keeps for the app looks like a sign-in").map((x) => [x.state, x.outcome, x.n]), [["no", "none here", 2]]);
  // A real one is tried
  assert.deepEqual((await a.offer("sid=abc", { seen: [] })).body, { ok: true, took: true, who: "member" }, "an HttpOnly cookie");
  assert.equal(calls, 1);
});

test("a script runs with a real Node: this process's own, or the node on PATH where Vite runs inside another program", async () => {
  const { nodeBinary } = await import("../src/util.mjs");
  assert.equal(nodeBinary("/usr/local/bin/node"), "/usr/local/bin/node");
  assert.equal(nodeBinary("/opt/node24/bin/node24"), "/opt/node24/bin/node24");
  assert.equal(nodeBinary("/home/me/.bun/bin/bun"), "/home/me/.bun/bin/bun");
  assert.equal(nodeBinary("/usr/bin/oj"), "node", "Lovable's dev server runs Vite inside oj");
});
