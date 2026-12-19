// A sign-in that ran out with no tab open: the garden never renews it.
// Meanwhile that user's tree shows its demo login where one is ready, said
// as such, its pages still sketches; a fresh sign-in takes its place.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md, D1
import assert from "node:assert/strict";
import { test } from "node:test";
import { pageIn } from "../src/pages.mjs";
import { applyPictures, pictureKey, sketchKey } from "../src/pictures.mjs";
import { launchBrowser } from "../src/browser.mjs";
import { renderHtml } from "../src/render.mjs";
import { sampleGraph } from "./fixtures/sample-graph.mjs";

const at = "2026-01-01T00:00:00.000Z";
const graph = () => ({ roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account" }], nodes: ["/home", "/login"].flatMap((path) => ["guest", "member"].map((role) => ({ type: "page", role, path, label: path, status: "source-only", evidence: [] }))) });
const visitor = [pictureKey("guest", "/home"), { role: "guest", path: "/home", status: "redirected", landed: "/login", signin: true, at }];
// It opened /home before, and is sent to sign in there now
const ranOut = [pictureKey("member", "/home"), { role: "member", path: "/home", status: "redirected", landed: "/login", signin: true, opened: true, at }];
const sketch = [sketchKey("member", "/home"), { role: "member", path: "/home", status: "sketch", at, url: "http://localhost:1/home", screenshot: "shots/home.jpg" }];
const member = (pictures, more = {}) => applyPictures(graph(), new Map(pictures), { saved: new Set(["member"]), borrowed: new Set(["member"]), demos: new Set(), ...more });

test("a copy that ran out shows the demo login where one is ready, said as ran out, its pages sketches", () => {
  const g = member([visitor, ranOut, sketch]), r = g.roles[1];
  assert.deepEqual([r.signin, r.ranOut, r.borrowed, r.demo.state], ["demo", true, true, "ready"]);
  const home = pageIn(g, "member", "/home");
  assert.equal(home.evidence.find((e) => e.kind === "browser")?.demo, true, "a sketch, never what a sign-in saw");
  // None ready yet, or the person stopped using it: the tape, as before
  assert.equal(member([visitor, ranOut]).roles[1].signin, "out");
  const stopped = member([visitor, ranOut, sketch], { stopped: new Set(["member"]) }).roles[1];
  assert.deepEqual([stopped.signin, stopped.ranOut], ["out", undefined]);
  // A sign-in that never ran out is no stand-in's
  assert.equal(member([visitor, sketch], { saved: new Set(), borrowed: new Set() }).roles[1].ranOut, undefined);
});

test("the tree of a copy that ran out says so over its demo login, and the app is opened out of sight to renew its own", async (t) => {
  const live = { mend: { url: "/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" }, take: { url: "/vibegarden/signin/", token: "tk", header: "x-vibegarden-take" } };
  const g = sampleGraph();
  Object.assign(g.roles.find((r) => r.name === "member"), { signin: "demo", ranOut: true, borrowed: true, demo: { state: "ready", opened: 3, of: 3 } });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://garden.test/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/vibegarden/") return route.fulfill({ contentType: "text/html; charset=utf-8", body: renderHtml(g, { testHooks: true, live }) });
    if (url.pathname.startsWith("/vibegarden/")) return route.fulfill({ contentType: "application/json", body: '{"ok":true,"took":false}' });
    return route.fulfill({ contentType: "text/html", body: "<!doctype html><p>app</p>" });
  });
  await page.goto("http://garden.test/vibegarden/");
  await page.waitForFunction(() => document.querySelectorAll(".pt").length > 3);
  await page.evaluate(() => vibegardenTest.enterTree("member"));
  await page.waitForFunction(() => !document.getElementById("demoBar").hidden, null, { timeout: 3000 });
  assert.equal(await page.locator("#demoBar p").first().textContent(), "Member’s sign-in ran out, so you’re seeing their pages with a demo login meanwhile: a made-up account, with none of your data.");
  assert.equal(await page.locator(".tape").count(), 0, "no tape over the tree");
  await page.waitForFunction(() => document.querySelectorAll("iframe[hidden][sandbox]").length === 1, null, { timeout: 3000 });
  assert.deepEqual(errors, []);
});

// F2: the copy holds no refresh token, so the garden's page keeps it fresh
// from the person's own browser: a change to the sign-in here is handed
// over without a storage event (the app's own tab, a cookie its server
// renewed), and before this browser's session is due the app is opened out
// of sight to renew it, a few times at most for each end
test("the garden's page hands over a renewed sign-in by itself, and has the app renew this browser's session before the copy runs out", async (t) => {
  const live = { take: { url: "/vibegarden/signin/", token: "tk", header: "x-vibegarden-take" }, waits: { tick: 150, aheadAgain: 300 } };
  const g = sampleGraph();
  Object.assign(g.roles.find((r) => r.name === "member"), { signin: "ok", borrowed: true });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const errors = [], took = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://garden.test/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/vibegarden/") return route.fulfill({ contentType: "text/html; charset=utf-8", body: renderHtml(g, { testHooks: true, live }) });
    if (url.pathname === "/vibegarden/signin/take") { took.push({ ...JSON.parse(route.request().postData()), cookie: route.request().headers().cookie ?? "" }); return route.fulfill({ contentType: "application/json", body: '{"ok":true,"took":true,"who":"member","same":true}' }); }
    if (url.pathname.startsWith("/vibegarden/")) return route.fulfill({ contentType: "application/json", body: "{}" });
    return route.fulfill({ contentType: "text/html", body: "<!doctype html><p>app</p>" });
  });
  const session = (secs, token) => JSON.stringify({ access_token: token, refresh_token: "r", expires_at: Math.floor(Date.now() / 1000) + secs });
  await page.addInitScript((v) => { if (!localStorage.getItem("sb-a-auth-token")) localStorage.setItem("sb-a-auth-token", v); }, session(3600, "t1"));
  await page.goto("http://garden.test/vibegarden/");
  await page.waitForFunction(() => document.querySelectorAll(".pt").length > 3);
  await page.waitForTimeout(800);
  const first = took.length;
  assert.ok(first >= 1, "handed over as the page opens");
  // Renewed in this very page: no storage event, still handed over
  await page.evaluate((v) => localStorage.setItem("sb-a-auth-token", v), session(3600, "t2"));
  for (let i = 0; i < 30 && !took.slice(first).some((x) => /t2/.test(x.storage?.["sb-a-auth-token"] ?? "")); i++) await page.waitForTimeout(100);
  assert.ok(took.slice(first).some((x) => /t2/.test(x.storage["sb-a-auth-token"])), "the renewed one");
  // A cookie its server renewed, base64- prefixed as Supabase's SSR client
  // writes it: the same name, a new value
  const b64 = (v) => Buffer.from(v).toString("base64url");
  await page.evaluate((v) => { document.cookie = `sb-b-auth-token=base64-${v}; path=/`; }, b64(session(3600, "c1")));
  for (let i = 0; i < 30 && !took.some((x) => x.cookie.includes(b64(session(3600, "c1")).slice(0, 20))); i++) await page.waitForTimeout(100);
  const before = took.length;
  await page.evaluate((v) => { document.cookie = `sb-b-auth-token=base64-${v}; path=/`; }, b64(session(3500, "c2")));
  for (let i = 0; i < 30 && took.length === before; i++) await page.waitForTimeout(100);
  assert.ok(took.length > before, "a cookie's new value is handed over");
  assert.equal(await page.locator("iframe[hidden][sandbox]").count(), 0, "nothing due yet: the app isn't opened");
  // Due within the margin: the app, out of sight, renews this browser's own
  await page.evaluate((v) => localStorage.setItem("sb-a-auth-token", v), session(60, "t3"));
  await page.waitForFunction(() => document.querySelectorAll("iframe[hidden][sandbox]").length === 1, null, { timeout: 3000 });
  assert.deepEqual(errors, []);
});
