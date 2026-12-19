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
