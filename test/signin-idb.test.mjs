// A sign-in kept in IndexedDB (Firebase's firebaseLocalStorageDb): handed
// over by the garden's page and the bubble, saved as Playwright's
// storageState keeps it, judged like any other copy, saved by the sign-in
// window, and put in place in the live frame before the app's scripts run
import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { borrowedState, opensWith, openSignin, saveBorrowed, signinPrint } from "../src/signin.mjs";
import { looksLikeSession } from "../src/signin-words.mjs";
import { createTake, TAKE_HEADER } from "../src/host/take.mjs";
import { createFrameProxy, frameSignin } from "../src/host/frame.mjs";
import { launchBrowser } from "../src/browser.mjs";
import { renderHtml } from "../src/render.mjs";
import { sampleGraph } from "./fixtures/sample-graph.mjs";

const DB = "firebaseLocalStorageDb", STORE = "firebaseLocalStorage";
const USER = (uid) => ({ fbase_key: "firebase:authUser:key:[DEFAULT]", value: { uid, stsTokenManager: { accessToken: `eyJhbGciOiJIUzI1NiJ9.eyJ1aWQiOiIke3VpZH0ifQ.${uid}`, refreshToken: "r-secret" } } });
const dbOf = (uid) => [{ name: DB, version: 1, stores: [{ name: STORE, autoIncrement: false, keyPath: "fbase_key", records: [{ value: USER(uid) }], indexes: [] }] }];
// The same as a copy keeps it: with no refresh token (src/no-refresh.mjs)
const copied = (uid) => { const dbs = dbOf(uid); dbs[0].stores[0].records[0].value.value.stsTokenManager.refreshToken = ""; return dbs; };
const html = (body) => `<!doctype html><html><head><title>App</title></head><body>${body}</body></html>`;
// The app: its script reads the library's database as it starts, and shows
// the dashboard to whoever it holds, else goes to sign in. /login's form
// writes a user there, as the library does once signed in
const APP = html(`<h1 id="said"></h1><form id="f" hidden><input id="who"><input type="password" id="pw"><button>Sign in</button></form><script>
  const opened = new Promise((done) => { const o = indexedDB.open(${JSON.stringify(DB)}, 1); o.onupgradeneeded = () => o.result.createObjectStore(${JSON.stringify(STORE)}, { keyPath: "fbase_key" }); o.onsuccess = () => done(o.result); });
  opened.then((db) => new Promise((done) => { const g = db.transaction(${JSON.stringify(STORE)}).objectStore(${JSON.stringify(STORE)}).getAll(); g.onsuccess = () => done([db, g.result]); })).then(([db, rows]) => {
    const user = rows.find((r) => r.fbase_key.startsWith("firebase:authUser"))?.value;
    if (location.pathname === "/login") {
      document.getElementById("said").textContent = "Sign in";
      const f = document.getElementById("f");
      f.hidden = false;
      f.onsubmit = (e) => {
        e.preventDefault();
        const tx = db.transaction(${JSON.stringify(STORE)}, "readwrite");
        tx.objectStore(${JSON.stringify(STORE)}).put({ fbase_key: "firebase:authUser:key:[DEFAULT]", value: { uid: document.getElementById("who").value, stsTokenManager: { accessToken: "eyJx.eyJ.y", refreshToken: "r" } } });
        tx.oncomplete = () => location.replace("/dashboard");
      };
    } else if (!user) location.replace("/login");
    else document.getElementById("said").textContent = "Dashboard as " + user.uid;
  });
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
  const base = await mkdtemp(join(tmpdir(), "vibegarden-idb-")), was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = join(base, "sessions");
  t.after(async () => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; await rm(base, { recursive: true, force: true }); });
  return { repo: join(base, "my-app"), dir: join(base, "sessions", "my-app") };
}

test("a database named for a session, with something in it, looks like a sign-in; another doesn't", () => {
  const state = (indexedDB) => ({ cookies: [], origins: [{ origin: "http://localhost:5173", localStorage: [], indexedDB }] });
  assert.equal(looksLikeSession(state(dbOf("u1"))), true);
  assert.equal(looksLikeSession(state([{ ...dbOf("u1")[0], name: "keyval-store" }])), false, "an app's cache");
  assert.equal(looksLikeSession(state([{ ...dbOf("u1")[0], stores: [{ ...dbOf("u1")[0].stores[0], records: [] }] }])), false, "an empty one");
});

test("a state handed over with IndexedDB keeps it under the app's origin, and its print tells two users apart", () => {
  const app = "http://localhost:5173";
  const state = borrowedState({ app, indexedDB: dbOf("u1") });
  assert.deepEqual(state.origins, [{ origin: app, localStorage: [], indexedDB: copied("u1") }], "with no refresh token");
  assert.notEqual(signinPrint(state, app), signinPrint(borrowedState({ app, indexedDB: dbOf("u2") }), app));
  assert.deepEqual(borrowedState({ app }).origins, [], "nothing, as before");
});

// The library's neighbours (a heartbeat kept by key, an index on two
// fields), as the page reads them: a key path null or a list. Playwright
// takes neither, so the copy carries them its own way, and a browser and a
// live frame both open with them in place
const NEIGHBOURS = [{ name: "firebase-heartbeat-database", version: 1, stores: [{ name: "firebase-heartbeat-store", autoIncrement: false, keyPath: null, indexes: [{ name: "pair", keyPath: ["a", "b"], multiEntry: false, unique: false }], records: [{ key: "k", value: { a: 1, b: 2 } }] }, { name: "pairs", autoIncrement: false, keyPath: ["a", "b"], indexes: [], records: [{ value: { a: 3, b: 4 } }] }] }];
test("a database whose key path is none or a list is handed over in Playwright's shape, and opens", async (t) => {
  const app = await appServer(t);
  const state = borrowedState({ app, indexedDB: [...dbOf("u1"), ...NEIGHBOURS] });
  const [heartbeat, pairs] = state.origins[0].indexedDB[1].stores;
  assert.equal("keyPath" in heartbeat, false, "none: left out");
  assert.deepEqual(heartbeat.indexes[0].keyPathArray, ["a", "b"]);
  assert.deepEqual(pairs.keyPathArray, ["a", "b"]);
  assert.equal(state.origins[0].indexedDB[0].stores[0].keyPath, "fbase_key");
  const { chromium } = await import("playwright");
  assert.equal(await opensWith(chromium, state, [`${app}/dashboard`], { renewals: false }), true);
  const { repo } = await sessions(t);
  await saveBorrowed(repo, "member", state);
  const frames = createFrameProxy({ repo, target: async () => app });
  const port = await frames.start();
  t.after(() => frames.close());
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(`http://member.localhost:${port}/dashboard`);
  await page.waitForFunction(() => document.getElementById("said")?.textContent);
  assert.equal(await page.locator("#said").textContent(), "Dashboard as u1");
  const kept = await page.evaluate(() => new Promise((done) => { const o = indexedDB.open("firebase-heartbeat-database"); o.onsuccess = () => { const db = o.result, tx = db.transaction(["firebase-heartbeat-store", "pairs"]); const s = tx.objectStore("firebase-heartbeat-store"), p = tx.objectStore("pairs"); const g = s.get("k"); g.onsuccess = () => done({ value: g.result, index: s.index("pair").keyPath, pairs: p.keyPath }); }; }));
  assert.deepEqual(kept, { value: { a: 1, b: 2 }, index: ["a", "b"], pairs: ["a", "b"] });
});

test("take saves a sign-in kept in IndexedDB, refuses a malformed one, and logs its database by name alone", async (t) => {
  const { repo, dir } = await sessions(t);
  const roles = [{ name: "guest", kind: "account" }, { name: "member", kind: "account", signin: "none" }], judged = [];
  const said = [];
  const log = { say: (...a) => said.push(a), begin: (...a) => ({ done: (...b) => said.push([...a, ...b]) }) };
  const take = createTake({ repo, log, opens: async (state) => { judged.push(state); return true; }, garden: { graph: { roles }, state: { scan: { roles } }, borrowAim: () => ({ who: "member", paths: ["/dashboard"] }), appAddress: async () => "http://localhost:5173", signedIn: async () => {} } });
  const offer = (body) => take.respond({ method: "POST", action: "take", origin: "http://localhost:5173", header: (name) => ({ [TAKE_HEADER]: take.token, "content-type": "application/json" })[name], text: JSON.stringify({ storage: {}, seen: [], ...body }) });
  assert.equal((await offer({ indexedDB: "x" })).status, 400);
  assert.equal((await offer({ indexedDB: [{ name: DB, version: 1, stores: "x" }] })).status, 400);
  const answer = await offer({ indexedDB: dbOf("u1") });
  assert.equal(answer.body.took, true);
  assert.deepEqual(judged[0].origins[0].indexedDB, copied("u1"), "judged with its database in place, its refresh token taken out");
  const saved = JSON.parse(await readFile(join(dir, "member.json"), "utf8"));
  assert.deepEqual(saved.origins[0].indexedDB, copied("u1"));
  assert.doesNotMatch(JSON.stringify(saved), /r-secret/, "never saved");
  assert.doesNotMatch(JSON.stringify(said), /r-secret|u1/, "names only");
});

test("a browser holding a copy with the library's database opens the app's signed-in page; one without doesn't", async (t) => {
  const app = await appServer(t);
  const { chromium } = await import("playwright");
  assert.equal(await opensWith(chromium, borrowedState({ app, indexedDB: dbOf("u1") }), [`${app}/dashboard`], { renewals: false }), true);
  assert.equal(await opensWith(chromium, borrowedState({ app }), [`${app}/dashboard`], { renewals: false }), false);
});

test("the sign-in window settles on a sign-in kept only in IndexedDB, and saves it", async (t) => {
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
  assert.equal(state.origins.find((o) => o.origin === app)?.indexedDB?.[0]?.stores[0].records[0].value.value.uid, "u9");
});

test("in a live frame a sign-in kept in IndexedDB is put in place before the app's scripts run, and a new copy again", async (t) => {
  const app = await appServer(t);
  const { repo } = await sessions(t);
  await saveBorrowed(repo, "member", borrowedState({ app, indexedDB: dbOf("u1") }));
  const file = join(process.env.VIBEGARDEN_SESSIONS, "my-app", "member.json");
  assert.equal((await frameSignin(file, app)).usable, true, "usable in a frame now");
  const frames = createFrameProxy({ repo, target: async () => app });
  const port = await frames.start();
  t.after(() => frames.close());
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(`http://member.localhost:${port}/dashboard`);
  await page.waitForFunction(() => document.getElementById("said")?.textContent);
  assert.equal(await page.locator("#said").textContent(), "Dashboard as u1");
  // The person's browser holds a new one: the frame takes it
  await saveBorrowed(repo, "member", borrowedState({ app, indexedDB: dbOf("u2") }));
  await page.reload();
  await page.waitForFunction(() => /u2/.test(document.getElementById("said")?.textContent ?? ""));
  assert.equal(await page.locator("#said").textContent(), "Dashboard as u2");
});

// The garden's page at the app's address, and the bubble on the app's own
// page: each hands the library's database over with the rest
test("the garden's page and the bubble hand over the library's database, and nothing of another", async (t) => {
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
    if (path === "/blank") return send("text/html", "<!doctype html><body></body>");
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
  const seed = await context.newPage();
  await seed.goto(`${base}/blank`);
  await seed.evaluate(([db, store, user]) => Promise.all([[db, store, "fbase_key", user], ["keyval-store", "keyval", null, null]].map(([name, s, keyPath, row]) => new Promise((done) => {
    const o = indexedDB.open(name, 1);
    o.onupgradeneeded = () => o.result.createObjectStore(s, keyPath ? { keyPath } : {});
    o.onsuccess = () => { const tx = o.result.transaction(s, "readwrite"); if (row) tx.objectStore(s).put(row); else tx.objectStore(s).put({ big: "cache" }, "k"); tx.oncomplete = () => { o.result.close(); done(); }; };
  }))), [DB, STORE, USER("u1")]);
  await seed.close();
  const until = async (what) => { for (let i = 0; i < 200 && !what(); i++) await new Promise((r) => setTimeout(r, 25)); assert.ok(what()); };
  const garden = await context.newPage();
  await garden.goto(`${base}/garden`);
  await until(() => took.some((x) => x.path === "/signin/take"));
  const fromGarden = took.find((x) => x.path === "/signin/take");
  assert.deepEqual(fromGarden.indexedDB, dbOf("u1"), "the library's database, and not the app's cache");
  await garden.close();
  const page = await context.newPage();
  await page.goto(`${base}/`);
  await until(() => took.some((x) => x.path === "/vibegarden/signin/take"));
  assert.deepEqual(took.find((x) => x.path === "/vibegarden/signin/take").indexedDB, dbOf("u1"));
});
