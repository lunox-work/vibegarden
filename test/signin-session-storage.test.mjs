// A sign-in kept only in sessionStorage (an app's own token, kept for the
// tab alone, sent as a Bearer token): handed over by the garden's page and
// the bubble, saved beside the copy's localStorage with no refresh token,
// judged like any other copy, and put in place before the app's scripts in
// every browser that uses it (the check, the pictures, the live frame), and
// by the sign-in window. Spec:
// docs/specs/2026-12-18-sign-in-that-holds-design.md (F6)
import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { tempFolder } from "./fixtures/folder.mjs";
import { borrowedState, opensWith, openSignin, saveBorrowed, signinPrint } from "../src/signin.mjs";
import { looksLikeSession } from "../src/signin-words.mjs";
import { copyEnds, withoutRefresh } from "../src/no-refresh.mjs";
import { MAX_SESSION_KEYS, SESSION_MARK, putSessionStorage, sessionSeeds, withSessionStorage } from "../src/session-storage.mjs";
import { createTake, TAKE_HEADER } from "../src/host/take.mjs";
import { createFrameProxy, frameSignin } from "../src/host/frame.mjs";
import { takePictures } from "../src/pictures.mjs";
import { launchBrowser } from "../src/browser.mjs";
import { renderHtml } from "../src/render.mjs";
import { sampleGraph } from "./fixtures/sample-graph.mjs";

const jwt = (sub) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ sub, exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.c2lnbmF0dXJlLWZvci10ZXN0`;
const html = (body) => `<!doctype html><html><head><title>App</title></head><body>${body}</body></html>`;
// The app: its script reads its token from sessionStorage as it starts and
// shows the dashboard to whoever it names, else sends the browser to sign
// in. /login's form keeps a token there, as the app does once signed in
const APP = html(`<h1 id="said"></h1><form id="f" hidden><input id="who"><input type="password" id="pw"><button>Sign in</button></form><script>
  const held = JSON.parse(sessionStorage.getItem("auth") || "{}").token;
  if (location.pathname === "/login") {
    document.getElementById("said").textContent = "Sign in";
    const f = document.getElementById("f");
    f.hidden = false;
    f.onsubmit = (e) => { e.preventDefault(); sessionStorage.setItem("auth", JSON.stringify({ token: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ" + document.getElementById("who").value + "In0.c2lnbmF0dXJl" })); location.replace("/dashboard"); };
  } else if (!held) location.replace("/login");
  else document.getElementById("said").textContent = "Dashboard as " + JSON.parse(atob(held.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).sub;
</script>`);

async function appServer(t) {
  const server = createServer((req, res) => {
    if (new URL(req.url, "http://x").pathname.startsWith("/api/")) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(APP);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => { server.closeAllConnections(); server.close(() => done()); }));
  return `http://127.0.0.1:${server.address().port}`;
}
async function sessions(t) {
  const base = await tempFolder(t, "session-storage"), was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = join(base, "sessions");
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  return { repo: join(base, "my-app"), dir: join(base, "sessions", "my-app") };
}
// One token for each user, the same each time it is asked for
const tokens = new Map();
const auth = (sub) => ({ auth: JSON.stringify({ token: tokens.get(sub) ?? tokens.set(sub, jwt(sub)).get(sub) }) });

test("a key in sessionStorage named for a session, or holding a token, looks like a sign-in; a tab's other keys don't", () => {
  const state = (sessionStorage) => ({ cookies: [], origins: [{ origin: "http://localhost:5173", localStorage: [], sessionStorage }] });
  assert.equal(looksLikeSession(state([{ name: "auth", value: "{}" }])), true, "by its name");
  assert.equal(looksLikeSession(state([{ name: "app", value: JSON.stringify({ token: jwt("u1") }) }])), true, "by its value");
  assert.equal(looksLikeSession(state([{ name: "scroll", value: "120" }, { name: "tab-filter", value: "open" }])), false);
});

test("a state handed over with sessionStorage keeps only the keys that look like a session's, under the app's origin, with no refresh token", () => {
  const app = "http://localhost:5173";
  const supabase = JSON.stringify({ access_token: jwt("u1"), refresh_token: "r-secret", expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: "u1" } });
  const state = borrowedState({ app, session: { ...auth("u1"), "sb-abc-auth-token": supabase, scroll: "120", "vibegarden:bubble": "hidden", "__vibegarden_session": "1" } });
  assert.deepEqual(state.origins.map((o) => [o.origin, o.localStorage, o.sessionStorage.map((e) => e.name)]), [[app, [], ["auth", "sb-abc-auth-token"]]], "the tab's other keys and the garden's own left out");
  assert.doesNotMatch(JSON.stringify(state), /r-secret/, "its refresh token taken out (F2)");
  assert.ok(copyEnds(state) > Date.now(), "its end read, as localStorage's is");
  assert.notEqual(signinPrint(state, app), signinPrint(borrowedState({ app, session: auth("u2") }), app), "two users told apart");
  assert.deepEqual(borrowedState({ app, session: { scroll: "1" } }).origins, [], "nothing that looks like a session: nothing kept");
  // A print of a state with none stays as it was before sessionStorage was carried
  const plain = borrowedState({ app, storage: { token: jwt("u1") } });
  assert.equal(signinPrint(plain, app), signinPrint({ ...plain, origins: plain.origins.map((o) => ({ ...o, sessionStorage: [] })) }, app));
  // Capped: at most MAX_SESSION_KEYS keys, none over 64 KB
  const many = Object.fromEntries(Array.from({ length: MAX_SESSION_KEYS + 10 }, (_, i) => [`token-${i}`, "x"]));
  assert.equal(borrowedState({ app, session: { ...many } }).origins[0].sessionStorage.length, MAX_SESSION_KEYS);
  assert.deepEqual(borrowedState({ app, session: { auth: "x".repeat(70_000) } }).origins, []);
  // withoutRefresh on its own reads sessionStorage too
  const { dropped } = withoutRefresh({ cookies: [], origins: [{ origin: app, localStorage: [], sessionStorage: [{ name: "sb-abc-auth-token", value: supabase }, { name: "refresh_token", value: "r-plain" }] }] });
  assert.deepEqual(dropped.sort(), ["refresh_token", "sb-abc-auth-token"]);
});

test("take saves a sign-in kept in sessionStorage privately, refuses a malformed one, and logs its keys by name alone", async (t) => {
  const { repo, dir } = await sessions(t);
  const roles = [{ name: "guest", kind: "account" }, { name: "member", kind: "account", signin: "none" }], judged = [], said = [];
  const log = { say: (...a) => said.push(a), begin: (...a) => ({ done: (...b) => said.push([...a, ...b]) }) };
  const take = createTake({ repo, log, opens: async (state) => { judged.push(state); return true; }, garden: { graph: { roles }, state: { scan: { roles } }, borrowAim: () => ({ who: "member", paths: ["/dashboard"] }), appAddress: async () => "http://localhost:5173", signedIn: async () => {} } });
  const offer = (body) => take.respond({ method: "POST", action: "take", origin: "http://localhost:5173", header: (name) => ({ [TAKE_HEADER]: take.token, "content-type": "application/json" })[name], text: JSON.stringify({ storage: {}, seen: [], ...body }) });
  assert.equal((await offer({ session: ["auth"] })).status, 400);
  assert.equal((await offer({ session: { auth: 1 } })).status, 400);
  assert.equal((await offer({ session: Object.fromEntries(Array.from({ length: MAX_SESSION_KEYS + 1 }, (_, i) => [`t${i}`, "x"])) })).status, 400);
  const answer = await offer({ session: auth("u1") });
  assert.equal(answer.body.took, true);
  assert.deepEqual(judged[0].origins[0].sessionStorage, [{ name: "auth", value: auth("u1").auth }], "judged with it in place");
  const file = join(dir, "member.json");
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")).origins[0].sessionStorage, [{ name: "auth", value: auth("u1").auth }]);
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.doesNotMatch(JSON.stringify(said), /eyJ/, "names only");
  // The person signed out in their tab: what it holds now has none, and the copy goes
  roles[1].borrowed = true;
  const out = await offer({ ended: true });
  assert.equal(out.body.signedOut, true);
});

test("the seeding script puts the copy's sessionStorage in place for its own origin, once for each tab", () => {
  const store = new Map(), was = { location: globalThis.location, sessionStorage: globalThis.sessionStorage };
  const tab = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  Object.defineProperty(globalThis, "location", { value: { origin: "http://localhost:5173" }, configurable: true, writable: true });
  Object.defineProperty(globalThis, "sessionStorage", { value: tab, configurable: true, writable: true });
  try {
    const state = borrowedState({ app: "http://127.0.0.1:5173", session: auth("u1") });
    assert.deepEqual(sessionSeeds(state).map((s) => s.origin), ["http://127.0.0.1:5173"]);
    // Put at the address the browser opens: another loopback name, or a version's own port
    const seeds = sessionSeeds(state, { at: "http://localhost:5173" });
    putSessionStorage({ seeds: sessionSeeds(state), mark: SESSION_MARK });
    assert.equal(store.size, 0, "another origin's: nothing");
    putSessionStorage({ seeds, mark: SESSION_MARK });
    assert.equal(store.get("auth"), auth("u1").auth);
    assert.equal(store.get(SESSION_MARK), "1");
    // The app changed it in this tab: a page opened again keeps the app's
    store.set("auth", "the app's own");
    putSessionStorage({ seeds, mark: SESSION_MARK });
    assert.equal(store.get("auth"), "the app's own");
    assert.deepEqual(sessionSeeds({ cookies: [], origins: [{ origin: "http://x", localStorage: [] }] }), [], "none kept, none put");
    assert.deepEqual(withSessionStorage({ cookies: [], origins: [] }, "http://x", [{ name: "auth", value: "v" }]).origins, [{ origin: "http://x", localStorage: [], sessionStorage: [{ name: "auth", value: "v" }] }]);
  } finally {
    for (const [k, v] of Object.entries(was)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  }
});

test("a browser holding a copy with its sessionStorage opens the app's signed-in page, and the pictures are taken with it; one without doesn't", { timeout: 90000 }, async (t) => {
  const app = await appServer(t);
  const { chromium } = await import("playwright");
  assert.equal(await opensWith(chromium, borrowedState({ app, session: auth("u1") }), [`${app}/dashboard`], { renewals: false }), true);
  assert.equal(await opensWith(chromium, borrowedState({ app, storage: { theme: "dark" } }), [`${app}/dashboard`], { renewals: false }), false);
  const { repo, dir } = await sessions(t);
  await saveBorrowed(repo, "member", borrowedState({ app, session: auth("u1") }));
  const out = await tempFolder(t, "session-storage-out");
  const got = await takePictures({ baseUrl: app, targets: [{ role: "member", path: "/dashboard", url: "/dashboard" }], out, routes: [{ path: "/dashboard" }, { path: "/login" }], sessions: { member: join(dir, "member.json") }, borrowed: ["member"] });
  assert.deepEqual(got.map((e) => [e.path, e.status, e.heading]), [["/dashboard", "captured", "Dashboard as u1"]]);
});

test("the sign-in window saves a sign-in kept only in sessionStorage", { timeout: 60000 }, async (t) => {
  const app = await appServer(t);
  const { repo } = await sessions(t);
  const result = await openSignin({ repo, app, who: "member", headless: true, waitMs: 20000, settings: {}, onPage: async (page) => {
    await page.goto(`${app}/login`);
    await page.waitForSelector("#pw");
    await page.fill("#who", "u9");
    await page.fill("#pw", "secret");
    await page.click("button");
  } });
  assert.equal(result.opens, null);
  const state = JSON.parse(await readFile(result.file, "utf8"));
  assert.match(state.origins.find((o) => o.origin === app)?.sessionStorage?.find((e) => e.name === "auth")?.value ?? "", /eyJ/);
});

test("a sign-in made while a slow window is first read is still seen as new", { timeout: 60000 }, async (t) => {
  const app = await appServer(t), { repo } = await sessions(t), { chromium } = await import("playwright");
  // The first read of the app's cookies takes as long as a whole sign-in
  let slow = true;
  const held = { launch: (options) => chromium.launch(options), launchPersistentContext: async (...given) => {
    const context = await chromium.launchPersistentContext(...given), cookies = context.cookies.bind(context);
    context.cookies = async (...of) => { if (of.length && slow) { slow = false; await new Promise((r) => setTimeout(r, 2500)); } return cookies(...of); };
    return context;
  } };
  const result = await openSignin({ repo, app, who: "member", headless: true, waitMs: 10000, settings: {}, chromium: held, onPage: async (page) => {
    await page.goto(`${app}/login`);
    await page.fill("#who", "u9");
    await page.fill("#pw", "secret");
    await page.click("button");
  } });
  assert.equal(slow, false, "the read was held up");
  assert.match(await readFile(result.file, "utf8"), /eyJ/);
});

test("in a live frame a sign-in kept in sessionStorage is put in place before the app's scripts run, and a new copy again", { timeout: 60000 }, async (t) => {
  const app = await appServer(t);
  const { repo, dir } = await sessions(t);
  await saveBorrowed(repo, "member", borrowedState({ app, session: auth("u1") }));
  assert.deepEqual((await frameSignin(join(dir, "member.json"), app)).session, [{ name: "auth", value: auth("u1").auth }]);
  const frames = createFrameProxy({ repo, target: async () => app });
  const port = await frames.start();
  t.after(() => frames.close());
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(`http://member.localhost:${port}/dashboard`);
  await page.waitForFunction(() => document.getElementById("said")?.textContent);
  assert.equal(await page.locator("#said").textContent(), "Dashboard as u1");
  await saveBorrowed(repo, "member", borrowedState({ app, session: auth("u2") }));
  await page.reload();
  await page.waitForFunction(() => /u2/.test(document.getElementById("said")?.textContent ?? ""));
  assert.equal(await page.locator("#said").textContent(), "Dashboard as u2");
});

// The garden's page reached in the app's own tab, and the bubble on the
// app's own page: each hands the tab's sessionStorage over, its session's
// keys alone
test("the garden's page and the bubble hand over the tab's sessionStorage, and nothing of the tab's other keys", { timeout: 60000 }, async (t) => {
  const live = { take: { url: "/signin/", token: "tk", header: "x-vibegarden-take" }, mend: { url: "/mend/", token: "tok", header: "x-vibegarden-mend" } };
  const bubble = await readFile(new URL("../src/viewer/bubble.js", import.meta.url), "utf8");
  const took = [];
  const server = createServer(async (req, res) => {
    const send = (type, body) => { res.writeHead(200, { "content-type": type, "cache-control": "no-store" }); res.end(body); };
    const path = new URL(req.url, "http://x").pathname;
    if (req.method === "POST") {
      let text = "";
      for await (const chunk of req) text += chunk;
      took.push({ path, ...JSON.parse(text) });
      return send("application/json", JSON.stringify({ ok: true, took: false }));
    }
    if (path === "/vibegarden/bubble.js") return send("text/javascript", bubble);
    if (path === "/vibegarden/status.json") return send("application/json", JSON.stringify({ pages: 3, signin: "member", take: { url: "/vibegarden/signin/", header: "x-vibegarden-take", token: "tok" } }));
    if (path === "/garden") return send("text/html; charset=utf-8", renderHtml(sampleGraph({ needs: { member: "none" } }), { testHooks: true, live }));
    send("text/html", '<!doctype html><body><p>the app</p><script src="/vibegarden/bubble.js" defer></script></body>');
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const base = `http://localhost:${server.address().port}`;
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await browser.newContext();
  // The bubble draws nothing in a driven browser unless asked to show
  await context.addInitScript(() => { localStorage.setItem("vibegarden:bubble", "show"); });
  const until = async (what) => { for (let i = 0; i < 200 && !what(); i++) await new Promise((r) => setTimeout(r, 25)); assert.ok(what()); };
  const page = await context.newPage();
  await page.goto(`${base}/`);
  await page.evaluate((value) => { sessionStorage.setItem("auth", value); sessionStorage.setItem("scroll", "120"); }, auth("u1").auth);
  await page.reload();
  await until(() => took.some((x) => x.path === "/vibegarden/signin/take" && x.session));
  assert.deepEqual(took.find((x) => x.path === "/vibegarden/signin/take" && x.session).session, auth("u1"), "the session's key, not the tab's scroll");
  // The same tab, on to the garden: its page sees the tab's sessionStorage
  await page.goto(`${base}/garden`);
  await until(() => took.some((x) => x.path === "/signin/take"));
  assert.deepEqual(took.find((x) => x.path === "/signin/take").session, auth("u1"));
  // Another tab holds none of it, and hands none over
  const other = await context.newPage();
  const before = took.length;
  await other.goto(`${base}/garden`);
  await until(() => took.slice(before).some((x) => x.path === "/signin/take"));
  assert.equal(took.slice(before).find((x) => x.path === "/signin/take").session, undefined);
});
