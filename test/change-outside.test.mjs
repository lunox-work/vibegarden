// What a historical page asks of other sites (src/change-outside.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";
import { launchBrowser } from "../src/browser.mjs";
import { capture } from "../src/change-capture.mjs";
import { createOutside, isTracker } from "../src/change-outside.mjs";

test("ads and trackers are told by their host, whole", () => {
  for (const host of ["pagead2.googlesyndication.com", "www.googletagmanager.com", "region1.google-analytics.com", "ep2.adtrafficquality.google"]) assert.ok(isTracker(new URL(`https://${host}/x.js`)), host);
  for (const host of ["fonts.gstatic.com", "maps.googleapis.com", "images.unsplash.com", "notdoubleclick.net", "doubleclick.net.example.test"]) assert.ok(!isTracker(new URL(`https://${host}/x.js`)), host);
});

// A route as the browser gives it, and how it was answered
const asked = (url, { type = "image", headers = {}, method = "GET", fetch = async () => { throw new Error("Not fetched"); } } = {}) => {
  const said = {};
  return { said, request: () => ({ url: () => url, method: () => method, resourceType: () => type, headers: () => headers }), fetch,
    abort: async (why) => { said.abort = why; }, fulfill: async (answer) => { said.fulfill = answer; } };
};
const answer = (body, headers = {}, status = 200) => ({ status: () => status, headers: () => headers, body: async () => Buffer.from(body) });

test("a file of another site is fetched once for every page, allowed to each, and what is a page's own goes its own way", async () => {
  const outside = createOutside();
  let fetched = 0;
  const fetch = async () => { fetched++; return answer("font", { "access-control-allow-origin": "http://127.0.0.1:1", "set-cookie": "a=1", "content-length": "9" }); };
  const pages = [1, 2, 3].map((n) => asked("https://cdn.test/a.woff2", { type: "font", headers: { origin: `http://127.0.0.1:${n}` }, fetch }));
  assert.deepEqual(await Promise.all(pages.map((page) => outside(page))), [true, true, true]);
  assert.equal(fetched, 1);
  assert.deepEqual(pages.map(({ said }) => said.fulfill.headers), [1, 2, 3].map((n) => ({ "access-control-allow-origin": `http://127.0.0.1:${n}` })));
  for (const own of [asked("http://127.0.0.1:5/a.png"), asked("https://api.test/rows", { type: "fetch" }), asked("https://cdn.test/a.png", { headers: { authorization: "x" } })]) assert.equal(await outside(own), false);
  const ad = asked("https://pagead2.googlesyndication.com/ad.js", { type: "script" });
  assert.equal(await outside(ad), true);
  assert.equal(ad.said.abort, "blockedbyclient");
});

test("a site that doesn't answer is waited for once; a page closed on the way says nothing of it; an error isn't kept", async () => {
  const outside = createOutside();
  let tries = 0;
  const dead = () => asked("https://slow.test/a.png", { fetch: async () => { tries++; throw new Error("Timeout 8000ms exceeded"); } });
  const all = [dead(), dead(), dead()];
  await Promise.all(all.map((one) => outside(one)));
  await outside(dead());
  assert.equal(tries, 1);
  assert.ok(all.every(({ said }) => said.abort === "failed"));
  const closed = asked("https://cdn.test/b.png", { fetch: async () => { throw new Error("Target page, context or browser has been closed"); } });
  const next = asked("https://cdn.test/b.png", { fetch: async () => answer("b") });
  await Promise.all([outside(closed), outside(next)]);
  assert.equal(String(next.said.fulfill.body), "b");
  let missing = 0;
  for (let i = 0; i < 2; i++) { const one = asked("https://cdn.test/c.png", { fetch: async () => { missing++; return answer("", {}, 404); } }); await outside(one); assert.equal(one.said.fulfill.status, 404); }
  assert.equal(missing, 2);
});

test("a page keeps the picture it was given", async (t) => {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const { createServer } = await import("node:http");
  const server = createServer((req, res) => res.writeHead(200, { "content-type": "text/html" }).end('<h1>Shop</h1><img src="https://cdn.test/a.svg">'));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const url = new URL(`http://127.0.0.1:${server.address().port}/`);
  const outside = createOutside();
  const given = async (route) => outside({ request: () => route.request(), abort: (why) => route.abort(why), fulfill: (said) => route.fulfill(said),
    fetch: async () => answer('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>', { "content-type": "image/svg+xml" }) });
  const side = await capture(browser, { url, dir: "/none", standIn: null }, { address: "/", at: null, role: "guest", journeys: [], outside: given });
  assert.match(side.html ?? side.reason, /<img[^>]*src="vibegarden-asset:/);
  assert.equal(side.assets.size, 1);
});
