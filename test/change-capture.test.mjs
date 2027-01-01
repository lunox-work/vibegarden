// A page frozen for a comparison (src/change-capture.mjs): its pictures and
// fonts go with it however their files are named, the frozen page asks
// nothing of anywhere, and a page drawn without its fonts says so
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { test } from "node:test";
import { launchBrowser } from "../src/browser.mjs";
import { capture, drawnAlike, shotOf, versionAt, waits } from "../src/change-capture.mjs";
import { changesBetween } from "../src/change-match.mjs";
import { createStore } from "../src/change-store.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const FONT = await readFile(new URL("../src/viewer/fonts/overpass-latin.woff2", import.meta.url));
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const CSS = `@font-face{font-family:"Brand";src:url("/fonts/brand font.woff2") format("woff2")}
@font-face{font-family:"Brand";src:url("/fonts/other script.woff2") format("woff2");unicode-range:U+0400-04FF}
body{font-family:Brand,serif}.back{width:50px;height:50px;background:url("/pics/back drop (1).png")}.lost{width:50px;height:50px;background:url("/pics/lost.png")}`;
const PAGE = `<!doctype html><html><head><link rel="stylesheet" href="/site.css"></head><body><h1>Hello</h1>
<img alt="One" src="/pics/my pic.png"><img alt="Moved" src="/pics/moved.png"><img alt="Gone" src="/pics/gone.png"><div class="back">x</div><div class="lost">y</div></body></html>`;

// fonts: whether the app's font files are there
async function frozen(t, { fonts = true } = {}) {
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname), send = (status, type, body) => { res.writeHead(status, type ? { "content-type": type } : {}); res.end(body); };
    if (path === "/") return send(200, "text/html", PAGE);
    if (path === "/site.css") return send(200, "text/css", CSS);
    if (path.startsWith("/fonts/") && fonts) return send(200, "font/woff2", FONT);
    if (path === "/pics/moved.png") { res.writeHead(302, { location: "/pics/my%20pic.png" }); return res.end(); }
    if (/^\/pics\/(?:my pic|back drop \(1\))\.png$/.test(path)) return send(200, "image/png", PNG);
    // As a dev server answers for a file it doesn't have
    send(404, "text/html", "<!doctype html><p>Not here</p>");
  }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false });
  t.after(async () => { await browser.close(); server.close(); });
  const side = await capture(browser, versionAt(new URL(`http://127.0.0.1:${server.address().port}/`), "/nowhere"), { address: "/", at: "2026-01-01T00:00:00Z", role: "guest", journeys: [] });
  assert.equal(side.reason, undefined);
  // As a frame is given it: what was kept back in place
  const store = createStore(await tempFolder(t, "capture-store"));
  await store.load();
  const html = await store.html((await store.set("page", side)).html);
  const page = await browser.newPage(), refused = [], asked = [];
  page.on("console", (message) => { if (message.type() === "error") refused.push(message.text()); });
  page.on("request", (request) => { if (!request.url().startsWith("data:")) asked.push(request.url()); });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  const face = await page.evaluate(() => [...document.fonts].map((font) => font.status));
  return { side, html, refused, asked, face, parts: JSON.parse(side.parts) };
}

test("a picture and a font go into the frozen page whatever their file is called, and it asks for nothing", async (t) => {
  const { side, html, refused, asked, face, parts } = await frozen(t);
  // The font, and one picture under three addresses: with a space, in
  // brackets, and one the app sent on to it
  assert.equal(side.assets.size, 2);
  assert.equal(html.match(/<img[^>]* src="data:image\/png;base64,/g)?.length, 2);
  assert.match(html, /background-image:url\("data:image\/png;base64,/);
  assert.match(html, /@font-face \{ font-family: Brand; src: url\("data:font\/woff2;base64,/);
  assert.deepEqual(face, ["loaded"], "the frozen page is drawn in the app's font, and the one it never used isn't in it");
  // What wasn't kept is left out, not asked for and refused
  assert.match(html, /<img alt="Gone" [^>]*>/);
  assert.doesNotMatch(html.match(/<img alt="Gone" [^>]*>/)[0], / src=/);
  assert.doesNotMatch(html, /(?:url\("?|src=")https?:/);
  assert.deepEqual([refused, asked], [[], []]);
  assert.equal(parts.nofonts, undefined);
  assert.equal(parts.styles[0].f, "Brand");
});

test("a font whose rules stand in another site's stylesheet, linked or imported, is in the frozen page as well", async (t) => {
  // As Google's: a page may use its rules and not read them
  const fonts = createServer((req, res) => {
    if (req.url.startsWith("/css2")) { res.writeHead(200, { "content-type": "text/css; charset=utf-8" }); return res.end("/* cyrillic */\n@font-face {\n  font-family: 'Site';\n  src: url(/s/cyrillic.woff2) format('woff2');\n  unicode-range: U+0400-04FF;\n}\n/* latin */\n@font-face {\n  font-family: 'Site';\n  font-display: swap;\n  src: url(/s/latin.woff2) format('woff2');\n}\n"); }
    res.writeHead(200, { "content-type": "font/woff2", "access-control-allow-origin": "*" }); res.end(FONT);
  }).listen(0, "127.0.0.1");
  await new Promise((done) => fonts.once("listening", done));
  const css = `http://127.0.0.1:${fonts.address().port}/css2?family=Site:wght@100..900&display=swap`;
  const server = createServer((req, res) => {
    const linked = req.url === "/linked";
    res.writeHead(200, { "content-type": "text/html" });
    res.end(`<!doctype html><html><head><title>App</title>${linked ? `<link rel="stylesheet" href="${css.replace("&", "&amp;")}">` : `<style>@import url("${css}");</style>`}<style>h1{font-family:Site,serif}</style></head><body><h1>Monthly Sales</h1></body></html>`);
  }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false });
  t.after(async () => { await browser.close(); server.close(); fonts.close(); });
  const version = versionAt(new URL(`http://127.0.0.1:${server.address().port}/`), "/nowhere"), store = createStore(await tempFolder(t, "capture-fonts"));
  await store.load();
  for (const address of ["/linked", "/imported"]) {
    const side = await capture(browser, version, { address, at: "2026-01-01T00:00:00Z", role: "guest", journeys: [] });
    const page = await browser.newPage();
    await page.setContent(await store.html((await store.set(address, side)).html));
    await page.evaluate(() => document.fonts.ready);
    assert.deepEqual(await page.evaluate(() => [...document.fonts].map((font) => [font.family.replaceAll('"', ""), font.status])), [["Site", "loaded"]], `${address}: the one it used alone`);
    assert.equal(JSON.parse(side.parts).nofonts, undefined);
    await page.close();
  }
});

test("a page its server builds as it is asked for is waited for: that isn't time the page took to load", async (t) => {
  const server = createServer((req, res) => setTimeout(() => { res.writeHead(200, { "content-type": "text/html" }); res.end("<!doctype html><h1>Dashboard</h1>"); }, req.url === "/" ? 1500 : 0)).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false }), was = waits.load;
  waits.load = 700;
  t.after(async () => { waits.load = was; await browser.close(); server.close(); });
  const side = await capture(browser, versionAt(new URL(`http://127.0.0.1:${server.address().port}/`), "/nowhere"), { address: "/", at: "2026-01-01T00:00:00Z", role: "guest", journeys: [] });
  assert.match(side.html ?? side.reason, /<h1[^>]*>Dashboard/);
});

test("a page that is empty until its first answer comes is waited for, one that shows something isn't", async (t) => {
  const PAGES = { "/": "<!doctype html><div id=a></div><script>fetch('/api/session').then((r) => r.text()).then((x) => { document.getElementById('a').innerHTML = '<h1>Hello ' + x + '</h1>'; })</script>", "/shown": "<!doctype html><h1>Your calendars</h1><p id=a>All of them are listed here, with who may open each.</p><script>fetch('/api/session').then((r) => r.text()).then((x) => { document.getElementById('a').textContent = x; })</script>" };
  const server = createServer((req, res) => setTimeout(() => { res.writeHead(200, { "content-type": "text/html" }); res.end(PAGES[req.url] ?? "Mia"); }, req.url === "/api/session" ? 7000 : 0)).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false });
  t.after(async () => { await browser.close(); server.closeAllConnections(); server.close(); });
  const at = versionAt(new URL(`http://127.0.0.1:${server.address().port}/`), "/nowhere");
  const [empty, shown] = await Promise.all(["/", "/shown"].map((address) => capture(browser, at, { address, at: "2026-01-01T00:00:00Z", role: "guest", journeys: [] })));
  assert.match(empty.html ?? empty.reason, /<h1[^>]*>Hello Mia/);
  assert.match(shown.html ?? shown.reason, /All of them are listed here/);
});

test("a page whose own code is still on its way is waited for, though its frame shows already", async (t) => {
  const FILES = { "/": ["text/html", "<!doctype html><a href=/pro>Upgrade to a paid plan and support the work</a><main></main><script type=module>import('/page.js')</script>"], "/page.js": ["text/javascript", "document.querySelector('main').innerHTML = '<h1>Dashboard</h1>'"] };
  const server = createServer((req, res) => setTimeout(() => { const [type, body] = FILES[req.url] ?? ["text/plain", ""]; res.writeHead(200, { "content-type": type }); res.end(body); }, req.url === "/page.js" ? 1500 : 0)).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false }), was = waits.quiet;
  waits.quiet = 700;
  t.after(async () => { waits.quiet = was; await browser.close(); server.close(); });
  const side = await capture(browser, versionAt(new URL(`http://127.0.0.1:${server.address().port}/`), "/nowhere"), { address: "/", at: "2026-01-01T00:00:00Z", role: "guest", journeys: [] });
  assert.match(side.html ?? side.reason, /<h1[^>]*>Dashboard/);
});

test("a page whose font didn't load says it was drawn without its fonts", async (t) => {
  const { html, refused, asked, parts } = await frozen(t, { fonts: false });
  assert.equal(parts.nofonts, true);
  assert.doesNotMatch(html, /@font-face/);
  assert.deepEqual([refused, asked], [[], []]);
});

// A version of a signed-in user's page, opened as a visitor, judged by the
// pictures' own rule (stoppedAt in src/screen.mjs)
test("an earlier version's sign-up page with a provider's button opens, and a few fixed words asking to log in stop it", async (t) => {
  const page = (body) => `<!doctype html><html><head><title>App</title></head><body>${body}</body></html>`;
  const server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(req.url === "/join" ? page("<h1>Make an account</h1><button>Continue with Google</button><p>Or with an email address.</p>")
      : page('<h1>Not here</h1><p>Please log in with the right account to see this page.</p><a href="/">Back to Home</a>'));
  }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false });
  t.after(async () => { await browser.close(); server.close(); });
  const version = versionAt(new URL(`http://127.0.0.1:${server.address().port}/`), "/nowhere");
  const as = (address) => capture(browser, version, { address, at: "2026-01-01T00:00:00Z", role: "member", journeys: ["guest", "member"] });
  const join = await as("/join");
  assert.equal(join.reason, undefined, "the sign-up page is the page itself");
  assert.equal(join.as, "visitor");
  const locked = await as("/locked");
  assert.deepEqual([locked.reason, locked.signin], ["This version asked for a sign-in.", true]);
});

test("a page sent to its own address without the language, or with it, is the page itself, and to another page isn't", async (t) => {
  const to = { "/en/alerts": "/alerts", "/team": "/en/team", "/en/old": "/en/new" };
  const server = createServer((req, res) => {
    if (to[req.url]) { res.writeHead(307, { location: to[req.url] }); return res.end(); }
    res.writeHead(200, { "content-type": "text/html" });
    res.end("<!doctype html><title>App</title><h1>Here it is</h1><p>With enough said for a page of its own.</p>");
  }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false });
  t.after(async () => { await browser.close(); server.close(); });
  const version = versionAt(new URL(`http://127.0.0.1:${server.address().port}/`), "/nowhere");
  const reasons = [];
  for (const address of Object.keys(to)) reasons.push((await capture(browser, version, { address, at: "2026-01-01T00:00:00Z", role: "guest", journeys: [] })).reason);
  assert.deepEqual(reasons, [undefined, undefined, "This version sent the browser to /en/new."]);
});

test("a side whose requests for data failed isn't kept as it stood: it is tried again, while one turned away or a page's own missing file is kept", async (t) => {
  const page = (script) => `<!doctype html><html><head><title>App</title></head><body><h1>Orders</h1><p id="list">Loading</p><script>fetch(${JSON.stringify(script)}).then((r) => r.ok ? r.json() : { error: r.status }).then((d) => { document.getElementById("list").textContent = JSON.stringify(d); }, () => { document.getElementById("list").textContent = "Couldn’t load"; });</script></body></html>`;
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://x").pathname, send = (status, type, body) => { res.writeHead(status, { "content-type": type }); res.end(body); };
    if (path === "/api/down") return send(503, "application/json", '{"error":"down"}');
    if (path === "/api/shut") return send(401, "application/json", '{"error":"sign in"}');
    if (path === "/api/gone") { req.socket.destroy(); return; }
    if (path.startsWith("/api/")) return send(200, "application/json", "[]");
    send(200, "text/html", page(`/api/${path.slice(1)}`));
  }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false });
  t.after(async () => { await browser.close(); server.close(); });
  const version = versionAt(new URL(`http://127.0.0.1:${server.address().port}/`), "/nowhere");
  const at = (address) => capture(browser, version, { address, at: "2026-01-01T00:00:00Z", role: "guest", journeys: [] });
  for (const address of ["/down", "/gone"]) {
    const side = await at(address);
    assert.deepEqual([side.html, side.reason, side.retry], [undefined, "This version couldn’t load this page’s data, so it isn’t compared as it stood.", true], address);
  }
  for (const address of ["/ok", "/shut"]) assert.equal((await at(address)).reason, undefined, `${address}: answered, the app's own answer`);
});

test("a page its server is still building is waited for apart from its loading, and one that never answers says it was waited for", async (t) => {
  // Longer to answer than a page is given to load (12 s), as Next with several to build
  const server = createServer((req, res) => {
    if (req.url === "/never") return;
    if (req.url === "/broken") { res.writeHead(500, { "content-type": "text/html" }); return res.end(`<!doctype html><script type="application/json">{"err":{"message":"Module not found: Can't resolve '@/x'\\nmore"}}</script>`); }
    setTimeout(() => { res.writeHead(200, { "content-type": "text/html" }); res.end("<!doctype html><title>App</title><h1>Orders</h1>"); }, req.url === "/built" ? 12_500 : 0);
  }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false });
  t.after(async () => { await browser.close(); server.closeAllConnections(); server.close(); });
  const version = versionAt(new URL(`http://127.0.0.1:${server.address().port}/`), "/nowhere");
  const at = (address, more = {}) => capture(browser, version, { address, at: "2026-01-01T00:00:00Z", role: "guest", journeys: [], ...more });
  const notes = [], row = { phase() {}, note: (said) => notes.push(said) };
  const [built, never, broken] = await Promise.all([at("/built"), at("/never", { answerMs: 500 }), at("/broken", { row })]);
  assert.deepEqual([broken.reason, broken.retry], ["This version showed an error from the dev server.", true]);
  assert.ok(notes.includes("Module not found: Can't resolve '@/x'"), "what it said, for the Dev panel");
  assert.match(built.html ?? built.reason, /<h1[^>]*>Orders/);
  assert.deepEqual([never.reason, never.retry, never.late], ["The browser couldn’t finish opening this page.", true, true]);
});

test("each file of the app draws the same random numbers each time, whichever ran first", async (t) => {
  // As a dev server serves the app's own file, and a build its hashed one
  const files = { "/one.js": "one", "/two-AbCd1234.js": "two" };
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://x"), name = files[url.pathname];
    if (name) { res.writeHead(200, { "content-type": "text/javascript" }); return res.end(`document.getElementById("${name}").textContent = [Math.random(), Math.random()].join(" ");`); }
    const order = url.pathname === "/two-first" ? ["/two-AbCd1234.js", "/one.js?t=7"] : ["/one.js?t=1", "/two-AbCd1234.js"];
    res.writeHead(200, { "content-type": "text/html" });
    res.end(`<!doctype html><html><head><title>App</title></head><body><p id="one"></p><p id="two"></p>${order.map((src) => `<script src="${src}"></script>`).join("")}</body></html>`);
  }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false });
  t.after(async () => { await browser.close(); server.close(); });
  const version = versionAt(new URL(`http://127.0.0.1:${server.address().port}/`), "/nowhere");
  const drawn = async (address) => {
    const { html } = await capture(browser, version, { address, at: "2026-01-01T00:00:00Z", role: "guest", journeys: [] });
    return Object.fromEntries(["one", "two"].map((name) => [name, new RegExp(`id="${name}"[^>]*>([^<]*)<`).exec(html)?.[1]]));
  };
  const [first, second] = [await drawn("/"), await drawn("/two-first")];
  assert.match(first.one, /^0\.\d+ 0\.\d+$/);
  assert.deepEqual(second, first);
  assert.notEqual(first.one, first.two, "a file's numbers of its own");
});

// What a page shows once frozen, in words, its scripts answered after a wait
async function sideOf(t, pages, slow = {}) {
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://x").pathname, js = path.endsWith(".js");
    setTimeout(() => { res.writeHead(pages[path] === undefined ? 404 : 200, { "content-type": js ? "text/javascript" : "text/html" }); res.end(pages[path] ?? ""); }, slow[path] ?? 0);
  }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false });
  t.after(async () => { await browser.close(); server.closeAllConnections(); server.close(); });
  const version = versionAt(new URL(`http://127.0.0.1:${server.address().port}/`), "/nowhere");
  return capture(browser, version, { address: "/", at: "2026-01-01T00:00:00Z", role: "guest", journeys: [] });
}
async function words(...given) {
  const side = await sideOf(...given);
  return side.reason ?? side.html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

test("a page its server wrote is frozen once the app has begun in it, however slow its code comes", async (t) => {
  const page = '<!doctype html><html><head><title>App</title></head><body><h1 id="t">Replay tour</h1><script>self.$_TSR={}</script><script type="module">import("/late.js")</script></body></html>';
  const late = 'document.body["__reactFiber$x"] = {}; document.getElementById("t").textContent = "Welcome";';
  // Past the four seconds the network is given to go quiet
  const said = await words(t, { "/": page, "/late.js": late }, { "/late.js": 5500 });
  assert.match(said, /Welcome/);
  assert.doesNotMatch(said, /Replay tour/);
});

test("a page its server wrote that loads itself again as its app begins, as Vite asks once it has bundled a package, is waited for through it", async (t) => {
  // The second time its head is slow, so for a while there is no body to look in
  const page = `<!doctype html><html><head><title>App</title><script>self.$_TSR={}; if (sessionStorage.again) document.write('<script src="/head.js"></' + 'script>');</script></head><body><h1>Library</h1><script>
if (sessionStorage.again) document.body["__reactFiber$x"] = {}; else (function wait() { if (performance.now() < 2500) return requestAnimationFrame(wait); sessionStorage.again = 1; location.reload(); })()</script></body></html>`;
  assert.equal(await words(t, { "/": page, "/head.js": "" }, { "/head.js": 1500 }), "Library");
});

test("a page its server wrote is frozen with what its app asks for once it has begun, however long that takes to build", async (t) => {
  const page = '<!doctype html><html><head><title>App</title></head><body><h1>Orders</h1><p id="bell">No news</p><script>self.$_TSR={}</script><script type="module" src="/app.js"></script></body></html>';
  // Begun after the network went quiet; the second is asked for by the first
  const app = 'setTimeout(async () => { document.body["__reactFiber$x"] = {}; await fetch("/api/one"); const more = await fetch("/api/two"); document.getElementById("bell").textContent = await more.text(); }, 900);';
  const said = await words(t, { "/": page, "/app.js": app, "/api/one": "ok", "/api/two": "2 new" }, { "/api/one": 5000, "/api/two": 700 });
  assert.match(said, /2 new/);
});

test("a page React takes over bit by bit, as on a slow computer, is frozen once it has all of it, and one part that never comes isn't waited for long", async (t) => {
  // By a clock no page timer is. React marks the first elements, then says its
  // root is through, then its part, and the graph measures itself a moment later
  const page = (ends) => `<!doctype html><html><head><title>App</title></head><body><h1>Graphs</h1><p id="g"></p><script>self.__next_f=[];
const part = { tag: 13, memoizedState: { dehydrated: {} } }, root = { tag: 3, memoizedState: { isDehydrated: true }, child: { tag: 5, sibling: part } };
const steps = [[700, () => { document["__reactContainer$x"] = { stateNode: { current: root } }; document.body["__reactFiber$x"] = {}; }], [1900, () => { root.memoizedState.isDehydrated = false; }], ${ends ? '[2900, () => { part.memoizedState = null; }], [3050, () => { document.getElementById("g").textContent = "y = x"; }]' : ""}];
for (const [ms, run] of steps) { const clock = new Worker(URL.createObjectURL(new Blob(["setTimeout(() => postMessage(1), " + ms + ")"]))); clock.onmessage = run; }</script></body></html>`;
  assert.equal(await words(t, { "/": page(true) }), "Graphs y = x");
  assert.equal(await words(t, { "/": page(false) }), "Graphs");
});

test("what the app asks for as it starts is waited for, though the network had gone quiet before: a list still empty isn't frozen", async (t) => {
  // Its code begins well after the page is in, as on a busy computer, with no
  // request out meanwhile, and only then asks for the page's list
  const page = `<!doctype html><html><head><title>App</title></head><body><h1>Pricing</h1><ul id="l"></ul><script>self.$_TSR={};
(function begin() { if (performance.now() < 1800) return requestAnimationFrame(begin); document.body["__reactFiber$x"] = {}; fetch("/api/plans").then((r) => r.text()).then((text) => { document.getElementById("l").textContent = text; }); })()</script></body></html>`;
  assert.equal(await words(t, { "/": page, "/api/plans": "Team $15" }, { "/api/plans": 1500 }), "Pricing Team $15");
});

test("words written see-through and shown by a library, as it starts or as they are scrolled to, are in the copy, and a menu nobody opened stays shut", async (t) => {
  // By a clock no page timer is: what shows them begins late, as on a server that is still building
  const page = `<!doctype html><html><head><title>App</title><style>.in { opacity: 0 } .shown { opacity: 1 } #menu { position: absolute; opacity: 0 }</style></head><body>
<div id="top" class="in"><h1>Hello there, this is the first thing on the page</h1></div><div id="menu">Settings, billing and signing out of here</div>
<div style="height:2400px"></div><section id="far" class="in"><h2>What people say about it, further down</h2></section>
<script>const clock = new Worker(URL.createObjectURL(new Blob(["setTimeout(() => postMessage(1), 1800)"]))); clock.onmessage = () => document.getElementById("top").classList.add("shown");
new IntersectionObserver(([e], me) => { if (e.isIntersecting) { e.target.classList.add("shown"); me.disconnect(); } }).observe(document.getElementById("far"));</script></body></html>`;
  const seen = async (html) => { const { parts } = JSON.parse((await sideOf(t, { "/": html })).parts); return parts.filter((part) => part.x).map((part) => part.x).join(" | "); };
  assert.equal(await seen(page), "Hello there, this is the first thing on the page | What people say about it, further down");
  // One in the window that waits to be well inside it, as a person scrolls, isn't waited for before the page is scrolled
  const edge = `<!doctype html><html><head><title>App</title><style>.in { opacity: 0 } .shown { opacity: 1 }</style></head><body style="margin:0"><h1 style="margin:0">Our work</h1><div style="height:calc(100vh - 160px)"></div>
<section class="in" style="height:300px">Shown once it is well inside the window</section><div style="height:1400px"></div><section class="in" style="height:300px">And this one far below it, the same way</section>
<script>for (const one of document.querySelectorAll(".in")) new IntersectionObserver(([e]) => { if (e.isIntersecting) e.target.classList.add("shown"); }, { rootMargin: "0px 0px -200px 0px" }).observe(one);</script></body></html>`;
  assert.equal(await seen(edge), "Our work | Shown once it is well inside the window | And this one far below it, the same way");
  // One that never shows is waited for a little, and left out as nobody sees it
  const began = Date.now();
  assert.equal(await seen('<!doctype html><title>App</title><h1>Plans</h1><p style="opacity:0">Never to be shown to anybody at all</p>'), "Plans");
  assert.ok(Date.now() - began < 12_000);
});

test("a window the page opens after a moment is on every side, and what a timer turns over and over isn't", async (t) => {
  const script = `setTimeout(() => { document.getElementById("w").textContent = "First order 10% off"; }, 1500);
let n = 1; function next() { document.getElementById("c").textContent = "slide " + n++; setTimeout(next, 1200); } next();`;
  const said = await words(t, { "/": '<!doctype html><html><head><title>App</title></head><body><h1>Shop</h1><p id="w"></p><p id="c"></p><script src="/app.js"></script></body></html>', "/app.js": script });
  assert.match(said, /First order 10% off/);
  assert.match(said, /slide 2/, "the carousel's first turn, and no more");
});

// A page's own timers go early once nothing is in flight, so a copy doesn't
// sit through them; what comes by any other way than a timer is still waited for
const COMING = {
  timers: `setTimeout(() => say(performance.now() < 2800 ? "early" : "late"), 2900);`,
  order: `setTimeout(() => say("third"), 900); setTimeout(() => say("first"), 100); setTimeout(() => say("second"), 400);`,
  apart: `setTimeout(() => say("third"), 900); for (const end = performance.now() + 200; performance.now() < end;); setTimeout(() => say("second"), 400);`,
  nested: `setTimeout(() => setTimeout(() => say("inner"), 400), 500);`,
  cleared: `const id = setTimeout(() => say("cleared"), 900); setTimeout(() => clearTimeout(id), 350);`,
  givesup: `const c = new AbortController(), id = setTimeout(() => c.abort(), 2500); fetch("/slow", { signal: c.signal }).then((r) => r.text()).then((x) => { clearTimeout(id); say(x); }, () => say("gave up"));`,
  database: `const o = indexedDB.open("d", 1); o.onupgradeneeded = () => o.result.createObjectStore("s"); o.onsuccess = () => { const s = o.result.transaction("s", "readwrite").objectStore("s"); s.put("kept", 1); s.get(1).onsuccess = (e) => say(e.target.result); };`,
  frames: `let n = 0; const next = () => (++n < 30 ? requestAnimationFrame(next) : say("drawn")); next();`,
};
const CAME = { timers: ["early"], order: ["first", "second", "third"], apart: ["second", "third"], nested: ["inner"], cleared: [], givesup: ["answered"], database: ["kept"], frames: ["drawn"] };
test("a page's timers go early in their order, never ahead of an answer it waits for, and what else it waits for is in the copy", async (t) => {
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://x").pathname.slice(1);
    if (path === "slow") { setTimeout(() => res.end("answered"), 1200); return; }
    res.writeHead(200, { "content-type": "text/html" });
    res.end(`<!doctype html><html><body><h1>Page</h1><script>const say = (text) => { const p = document.createElement("p"); p.textContent = text; document.body.append(p); }; ${COMING[path] ?? ""}</script></body></html>`);
  }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false });
  t.after(async () => { await browser.close(); server.close(); });
  const version = versionAt(new URL(`http://127.0.0.1:${server.address().port}/`), "/nowhere"), came = {};
  await Promise.all(Object.keys(COMING).map(async (name) => {
    const side = await capture(browser, version, { address: `/${name}`, at: "2026-01-01T00:00:00Z", role: "guest", journeys: [] });
    came[name] = side.reason ?? [...side.html.matchAll(/<p[^>]*>([^<]*)<\/p>/g)].map((m) => m[1]);
  }));
  assert.deepEqual(came, CAME);
});

test("two frozen pages that differ in names alone are drawn alike, and anything that may be drawn counts", () => {
  const page = (more) => `<!doctype html><html><head><style>[data-vg-style="0"]{color:red;}</style></head><body data-vg-style="0">${more}</body></html>`;
  const alike = (a, b) => drawnAlike(page(a), page(b));
  assert.ok(alike('<p class="a [&>svg]:b" data-vg-style="0">x</p>', '<p class="b" role="note" aria-label="Say" data-state="on" data-vg-style="0">x</p>'));
  assert.ok(alike('<input class="a" disabled="" data-vg-style="0">', '<input disabled="" data-vg-style="0">'));
  for (const [a, b, what] of [
    ['<p data-vg-style="0">x</p>', '<p data-vg-style="1">x</p>', "its style"],
    ["<p>x</p>", "<p>y</p>", "its words"],
    ["<p>class=a</p>", "<p>class=b</p>", "words that read as a name"],
    ['<img alt="a class=1 title x">', '<img alt="a class=2 title y">', "words in a picture's text"],
    ['<svg><path id="a"></path></svg>', '<svg><path id="b"></path></svg>', "an id"],
    ['<input value="1">', '<input value="2">', "a value"],
    ['<svg><path d="M0"></path></svg>', '<svg><path d="M1"></path></svg>', "a shape"],
  ]) assert.ok(!alike(a, b), what);
});

test("a table column as wide as a percentage says keeps its width though its max-width is less, and still cuts its text short", async (t) => {
  const page = `<!doctype html><html><head><style>table{width:900px;border-spacing:0}td{padding:0}.wide{width:66.6667%;max-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}</style></head><body><h1>Tasks</h1>
<table><tr><td>One</td><td class="wide">${"A long title of a task ".repeat(20)}</td><td>Done</td></tr></table></body></html>`;
  const server = createServer((_, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(page); }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false });
  t.after(async () => { await browser.close(); server.close(); });
  const url = new URL(`http://127.0.0.1:${server.address().port}/`);
  const side = await capture(browser, versionAt(url, "/nowhere"), { address: "/", at: "2026-01-01T00:00:00Z", role: "guest", journeys: [] });
  const tab = await browser.newPage({ viewport: { width: 1280, height: 800 } }), widths = () => tab.evaluate(() => [...document.querySelectorAll("td")].map((e) => Math.round(e.getBoundingClientRect().width)));
  await tab.goto(url.href);
  const live = await widths();
  assert.equal(live[1], 600);
  await tab.setContent(side.html);
  assert.deepEqual(await widths(), live);
});

test("a copy stands as the page did: a share of a column's height, and a last margin that reaches out of its parent", async (t) => {
  const html = `<!doctype html><title>App</title><style>* { box-sizing: border-box } body { margin: 0; font: 16px/20px Arial }</style>
<div id="lead"><div><p style="margin:0 0 24px">Home / Plans</p></div></div><h1 id="title" style="margin:8px 0">Plans</h1>
<div style="height:20px"><p style="margin:0 0 24px">Kept in</p></div><p id="near" style="margin:0">Right under it</p>
<ul style="margin:0;padding:0"><li><div style="display:flex;margin:4px 0">Users</div></li><li id="second" style="margin:0"><div style="display:flex">Teams</div></li></ul>
<div style="display:flex;flex-direction:column;gap:16px"><div><p style="margin:0 0 16px">One</p></div><p id="gap" style="margin:0">Two</p></div>
<form style="display:flex;flex-flow:column wrap;width:400px"><div style="flex:0 0 100%;max-width:100%"><label>Email</label></div><div id="field" style="flex:1 0 100%"><input style="width:100%;height:36px"></div></form>`;
  const ids = ["title", "near", "second", "gap", "field"], where = (page) => page.evaluate((all) => all.map((id) => { const { x, y, width, height } = document.getElementById(id).getBoundingClientRect(); return [x, y, width, height].map(Math.round); }), ids);
  const side = await sideOf(t, { "/": html }), browser = await launchBrowser();
  t.after(() => browser.close());
  const [live, copy] = await Promise.all([html, side.html].map(async (text) => { const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); await page.setContent(text); return where(page); }));
  assert.deepEqual(copy, live);
});

test("a row filled to its last fraction of a pixel stays one row in the copy, however wide it is", async (t) => {
  const { chromium } = await import("playwright"), browser = await chromium.launch();
  const rows = Array.from({ length: 60 }, (_, i) => `<div class="row" style="width:${(200 + i * 13.37).toFixed(2)}px"><label style="width:${(61 + i * 0.29).toFixed(2)}px">Name</label><input value="a"></div><div class="row" style="width:${(301 + i * 11.13).toFixed(2)}px"><i></i><i></i><i></i></div>`).join("");
  const server = createServer((request, response) => response.setHeader("content-type", "text/html").end(`<!doctype html><style>body{margin:0}.row{display:flex;flex-wrap:wrap;gap:8px}.row:has(i){gap:0}input{width:100px;flex-grow:1;box-sizing:border-box}i{width:33.3333%;height:9px}</style>${rows}`));
  await new Promise((listening) => server.listen(0, "127.0.0.1", listening));
  t.after(async () => { await browser.close(); server.closeAllConnections(); server.close(); });
  const url = new URL(`http://127.0.0.1:${server.address().port}/`);
  const side = await capture(browser, versionAt(url, "/nowhere"), { address: "/", at: "2026-01-01T00:00:00Z", role: "guest", journeys: [] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }), boxes = () => page.evaluate(() => [...document.querySelectorAll(".row, .row *")].map((e) => { const { x, y, width, height } = e.getBoundingClientRect(); return [x, y, width, height].join(" "); }));
  await page.goto(url.href);
  const was = await boxes();
  await page.setContent(side.html);
  assert.deepEqual(await boxes(), was);
});

test("what most of a page's elements share is said once, and each is drawn as it was", async (t) => {
  const page = `<!doctype html><html><head><style>.b::before{content:"•";color:red}.a::after{content:"!";color:blue}p{margin:3px 7px}.r{direction:rtl;padding-left:9px}</style></head><body>
${'<p class="b">many</p>'.repeat(6)}<p class="a">after alone</p><p class="r b">the other way</p><section dir="rtl"><p>inside</p></section></body></html>`;
  const server = createServer((_, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(page); }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false });
  t.after(async () => { await browser.close(); server.close(); });
  const url = new URL(`http://127.0.0.1:${server.address().port}/`);
  const side = await capture(browser, versionAt(url, "/nowhere"), { address: "/", at: "2026-01-01T00:00:00Z", role: "guest", journeys: [] });
  assert.equal(side.reason, undefined);
  const tab = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  // Every property of every element, and of what stands before and after it,
  // but two the browser words otherwise once each is set, with nothing drawn
  const drawn = () => tab.evaluate(() => [...document.querySelectorAll("body, body *")].map((e) => [null, "::before", "::after"].map((pseudo) => {
    const style = getComputedStyle(e, pseudo);
    return pseudo && ["none", "normal"].includes(style.content) ? "nothing" : [...style].filter((key) => !/^(?:-|animation|transition|app-region$|text-decoration$)/.test(key)).map((key) => `${key}:${style.getPropertyValue(key)}`).join(";");
  })));
  await tab.goto(url.href);
  const live = await drawn();
  await tab.setContent(side.html);
  assert.deepEqual(await drawn(), live);
  const rules = /<style>([\s\S]*?)<\/style>/.exec(side.html)[1].split("\n"), whole = rules.find((r) => r.startsWith("[data-vg-style]{"));
  assert.ok(whole && rules.filter((r) => /^\[data-vg-style="/.test(r)).every((r) => r.length < whole.length / 2), "each element's own rule holds only what it has otherwise");
});

test("what a canvas shows is in the copy, a frame keeps its place, and what no picture shows is told apart", async (t) => {
  const chart = (height) => `<canvas id="c" width="200" height="100"></canvas><script>const x=document.getElementById("c").getContext("2d");x.fillStyle="teal";x.fillRect(20,${100 - height},60,${height})</script>`;
  const list = (last) => `<div style="height:100px;overflow-y:auto">${"<p>Row</p>".repeat(9)}<p>${last}</p></div>`;
  const pages = { "/low": chart(30), "/high": chart(90), "/one": '<iframe width="300" height="200" src="/low"></iframe>', "/two": '<iframe width="300" height="200" src="/high"></iframe>', "/first": list("First"), "/last": list("Last"), "/plain": "<p>Plans</p>" };
  const server = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(`<!doctype html><body><h1>Plans</h1>${pages[req.url] ?? ""}</body>`); }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false });
  t.after(async () => { await browser.close(); server.close(); });
  const at = versionAt(new URL(`http://127.0.0.1:${server.address().port}/`), "/nowhere");
  const side = async (address) => { const { html, parts, past } = await capture(browser, at, { address, at: "2026-01-01T00:00:00Z", role: "guest", journeys: [] }); return { html, parts: JSON.parse(parts), past }; };
  const [low, again, high, one, two, first, last, plain] = await Promise.all(["/low", "/low", "/high", "/one", "/two", "/first", "/last", "/plain"].map(side));
  assert.match(low.html, /data-vg-drawn="\d+"\]\{background-image:url\("data:image\/png/);
  assert.equal(low.html, again.html);
  assert.notEqual(low.html, high.html);
  assert.deepEqual(one.parts.parts.filter((part) => part.k === "picture").map((part) => part.b.slice(2)), [[304, 204]]);
  assert.ok(one.past && two.past && one.past !== two.past, "a frame of another address");
  assert.ok(first.past && last.past && first.past !== last.past, "a row further down a list");
  assert.equal(plain.past, undefined);
});

test("words no picture has are told apart, a chart that grows is drawn to its end, and a name made up afresh is no news", async (t) => {
  const grows = `<canvas id="c" width="200" height="100"></canvas><script>const x=document.getElementById("c").getContext("2d"),from=Date.now();x.fillStyle="teal";(function draw(){const part=Math.min(1,(Date.now()-from)/200);x.clearRect(0,0,200,100);x.fillRect(20,0,60,90*part);if(part<1)requestAnimationFrame(draw)})()</script>`;
  const pages = {
    "/chart": grows, "/shut": "<div style='display:none'>Delete it?</div>", "/shut-2": "<div style='display:none'>Delete all of it for good?</div>",
    "/faq": "<details><summary>Refunds</summary><p>Within a week</p></details>", "/faq-2": "<details><summary>Refunds</summary><p>Within a month</p></details>",
    "/slides": "<div style='width:300px;overflow:hidden;white-space:nowrap'><p style='display:inline-block;width:300px'>One</p><p style='display:inline-block;width:300px'>Two</p></div>", "/slides-2": "<div style='width:300px;overflow:hidden;white-space:nowrap'><p style='display:inline-block;width:300px'>One</p><p style='display:inline-block;width:300px'>Three</p></div>",
    "/id": "<p hidden>Ref 0b9f1c52-7a3e-4c1d-9a56-1f2e3d4c5b6a</p>", "/id-2": "<p hidden>Ref 7c1d2e3f-1a2b-4c3d-8e9f-a0b1c2d3e4f5</p>",
    "/style": "<x-a></x-a><script>document.querySelector('x-a').attachShadow({mode:'open'}).innerHTML='<style>b{color:red}</style><b>Hi</b>'</script>", "/style-2": "<x-a></x-a><script>document.querySelector('x-a').attachShadow({mode:'open'}).innerHTML='<style>b{color:red;margin:0}</style><b>Hi</b>'</script>",
  };
  const server = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(`<!doctype html><body><h1>Plans</h1>${pages[req.url] ?? ""}</body>`); }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false });
  t.after(async () => { await browser.close(); server.close(); });
  const at = versionAt(new URL(`http://127.0.0.1:${server.address().port}/`), "/nowhere");
  const all = Object.fromEntries(await Promise.all(Object.keys(pages).map(async (address) => [address, await capture(browser, at, { address, at: "2026-01-01T00:00:00Z", role: "guest", journeys: [] })])));
  for (const one of ["/shut", "/faq", "/slides"]) assert.ok(all[one].past && all[one].past !== all[`${one}-2`].past, `${one}: other words`);
  for (const one of ["/id", "/style"]) assert.equal(all[one].past, all[`${one}-2`].past, `${one}: nothing a person would read`);
  // Its last frame, not the first: something is drawn in it
  const drawn = /data-vg-drawn="\d+"\]\{background-image:url\("(data:image\/png[^"]+)"/.exec(all["/chart"].html)?.[1], page = await browser.newPage();
  const filled = await page.evaluate(async (url) => { const image = new Image(); image.src = url; await image.decode(); const c = document.createElement("canvas"); c.width = 200; c.height = 100; const x = c.getContext("2d"); x.drawImage(image, 0, 0); return x.getImageData(50, 88, 1, 1).data[3]; }, drawn);
  assert.equal(filled, 255);
});

test("a font a dev server sends without saying what it is goes into the frozen page, and its toolbar doesn't", async (t) => {
  // As Nuxt's does for its fonts, with a page in place of one it doesn't have
  const server = createServer((req, res) => {
    if (req.url === "/_fonts/site.woff2") return res.end(FONT);
    if (req.url === "/_fonts/lost.woff2") return res.end("<!doctype html><p>Not here</p>");
    res.writeHead(200, { "content-type": "text/html" });
    res.end(`<!doctype html><style>@font-face{font-family:Site;src:url("/_fonts/site.woff2") format("woff2")}@font-face{font-family:Lost;src:url("/_fonts/lost.woff2") format("woff2")}h1{font-family:Site,serif}p{font-family:Lost,serif}</style><h1>Hello</h1><p>There</p><div id="nuxt-devtools-container"><button>12 ms</button></div>`);
  }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false });
  t.after(async () => { await browser.close(); server.close(); });
  const side = await capture(browser, versionAt(new URL(`http://127.0.0.1:${server.address().port}/`), "/nowhere"), { address: "/", at: "2026-01-01T00:00:00Z", role: "guest", journeys: [] });
  assert.equal(side.reason, undefined);
  assert.deepEqual([...side.assets.values()].map((asset) => asset.type), ["font/woff2"]);
  assert.match(side.html, /font-family: Site; src: url\("vibegarden-asset:/);
  assert.doesNotMatch(side.html + side.parts, /12 ms/);
});

test("a link a script put in a link stays in it in the frozen page, and its card is one card", async (t) => {
  const card = (n) => `const card${n} = document.createElement("a"), more${n} = document.createElement("a"); card${n}.href = "/${n}"; more${n}.href = "/code"; card${n}.innerHTML = "<div class=card><h3>Card ${n}</h3><div class=foot></div></div>"; more${n}.textContent = "Code"; card${n}.querySelector(".foot").append(more${n}); document.querySelector("main").append(card${n});`;
  const server = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(`<!doctype html><meta charset="utf-8"><style>main{display:grid;grid-template-columns:repeat(3,1fr);gap:20px}.card{border:1px solid #999;padding:16px}</style><body><h1>Cards</h1><main></main><script>${[1, 2, 3, 4].map(card).join("\n")}</script></body>`); }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false }), base = new URL(`http://127.0.0.1:${server.address().port}/`);
  t.after(async () => { await browser.close(); server.close(); });
  const side = await capture(browser, versionAt(base, "/nowhere"), { address: "/", at: "2026-01-01T00:00:00Z", role: "guest", journeys: [] });
  assert.equal(side.reason, undefined);
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }), places = () => [...document.querySelectorAll("h3, .foot > *")].map((e) => { const r = e.getBoundingClientRect(); return [e.textContent, Math.round(r.x), Math.round(r.y)]; });
  await page.goto(base.href);
  const live = await page.evaluate(places);
  await page.setContent(side.html);
  assert.equal(await page.evaluate(() => document.querySelector("main").children.length), 4, "a card each, none twice");
  assert.deepEqual(await page.evaluate(places), live);
});

// Web components, as libraries and apps make them: a button with its label in
// a slot, one closed to the page, a card with slots in slots, a whole app in one
const COMPONENTS = `const make = (name, mode, html, css) => customElements.define(name, class extends HTMLElement { constructor() { super(); const root = this.attachShadow({ mode }); root.innerHTML = html; if (css) { const sheet = new CSSStyleSheet(); sheet.replaceSync(css); root.adoptedStyleSheets = [sheet]; } } });
make("x-button", "open", "<style>:host{display:inline-block}button{background:var(--back,teal);color:#fff;border:0;padding:10px 20px;font:inherit}button::before{content:'+ '}</style><button><slot></slot></button>");
make("x-closed", "closed", "<p class=a>Closed words</p>", ".a{color:purple;font-size:20px;margin:10px 0}");
make("x-card", "open", "<style>:host{display:block;border:1px solid #999;padding:16px;margin:12px 0}</style><header><slot name=title>No title</slot></header><p><slot></slot></p><x-button><slot name=action>Go</slot></x-button>");
make("x-draw", "open", "<canvas width=120 height=40></canvas>");
make("x-shell", "open", "<style>:host{display:flex;height:100vh}nav{width:140px}main{flex:1;overflow:auto}</style><nav>Menu</nav><main><slot></slot></main>");
make("nextjs-portal", "open", "<b>1 issue</b>");
make("astro-dev-toolbar", "open", "<b>Inspect</b>");
for (const one of document.querySelectorAll("x-draw")) { const c = one.shadowRoot.querySelector("canvas").getContext("2d"); c.fillStyle = "orange"; c.fillRect(0, 0, 100, 30); }`;
const SHOP = (label) => `<h1>Shop</h1><p>In a line <x-button>${label}</x-button> and <a href="/z">a <x-button style="--back:crimson">Link</x-button></a></p>
<x-card><b slot="title">Plan</b>Some <em>words</em><div>and a block</div><span slot="action">Choose</span><i slot="nowhere">In no slot</i></x-card><x-card>Plain</x-card>
<ul><li>One <x-closed></x-closed></li><li>Two</li></ul><x-draw></x-draw><nextjs-portal></nextjs-portal><astro-dev-toolbar></astro-dev-toolbar>`;

test("what a web component shows is in the frozen page as it is drawn, and its words in the parts", async (t) => {
  const pages = { "/shop": SHOP("Buy"), "/shop-2": SHOP("Pay now"), "/only": "<x-closed></x-closed>", "/app": `<x-shell>${"<p>A row</p>".repeat(40)}</x-shell>` };
  const server = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(`<!doctype html><meta charset="utf-8"><body style="font:16px sans-serif">${pages[req.url] ?? ""}<script>${COMPONENTS}</script></body>`); }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false }), base = new URL(`http://127.0.0.1:${server.address().port}/`);
  t.after(async () => { await browser.close(); server.close(); });
  const store = createStore(await tempFolder(t, "capture-components"));
  await store.load();
  const all = Object.fromEntries(await Promise.all(Object.keys(pages).map(async (address) => {
    const side = await capture(browser, versionAt(base, "/nowhere"), { address, at: "2026-01-01T00:00:00Z", role: "guest", journeys: [] });
    assert.equal(side.reason, undefined, address);
    return [address, { ...side, html: await store.html((await store.set(address, side)).html) }];
  })));
  // Pixel for pixel, but for the dev tools' own badges, which are left out
  const live = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await live.goto(new URL("/shop", base).href);
  await live.evaluate(() => document.querySelectorAll("nextjs-portal,astro-dev-toolbar").forEach((e) => e.remove()));
  const shot = (await live.screenshot({ fullPage: true })).toString("base64"), frozen = (await shotOf(browser, all["/shop"].html)).toString("base64");
  const differ = await live.evaluate(async (both) => {
    const [a, b] = await Promise.all(both.map(async (url) => { const image = new Image(); image.src = `data:image/png;base64,${url}`; await image.decode(); const c = document.createElement("canvas"); [c.width, c.height] = [image.width, image.height]; const x = c.getContext("2d"); x.drawImage(image, 0, 0); return { size: `${image.width} ${image.height}`, data: x.getImageData(0, 0, image.width, image.height).data }; }));
    let n = a.size === b.size ? 0 : 1e9;
    for (let i = 0; i < a.data.length; i += 4) if ([0, 1, 2].some((k) => Math.abs(a.data[i + k] - b.data[i + k]) > 24)) n++;
    return n;
  }, [shot, frozen]);
  // A few pixels of an edge, on another machine
  assert.ok(differ < 50, `${differ} pixels differ`);
  assert.doesNotMatch(all["/shop"].html, /1 issue|Inspect|In no slot/);
  assert.match(all["/only"].html, /Closed words/, "a page of nothing else is no blank page");
  assert.ok(all["/app"].height > 1200 && !all["/app"].cut, "an app that scrolls inside one is let out to its full height");
  // The label a page gives a button is the button's
  const [a, b] = ["/shop", "/shop-2"].map((address) => JSON.parse(all[address].parts));
  assert.deepEqual(a.parts.filter((part) => part.k === "button").map((part) => part.x), ["Buy", "Choose", "Go"]);
  assert.deepEqual(changesBetween(a, b).flatMap((group) => group.lines.map((line) => line.text)), ["“Buy” → “Pay now”"]);
});

test("a version's page is opened under the base the app's pages are served at", async (t) => {
  const server = createServer((req, res) => {
    const found = /^\/guide(?:\/lessons)?\/?$/.test(req.url);
    res.writeHead(found ? 200 : 404, { "content-type": "text/html" });
    res.end(`<!doctype html><title>App</title><h1>${found ? `At ${req.url}` : "404: Not Found"}</h1><p>With enough said for a page of its own.</p>`);
  }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false });
  t.after(async () => { await browser.close(); server.close(); });
  const version = versionAt(new URL(`http://127.0.0.1:${server.address().port}/`), "/nowhere");
  const at = (address) => capture(browser, version, { address, base: "/guide", at: "2026-01-01T00:00:00Z", role: "guest", journeys: [] });
  for (const [address, asked] of [["/", "/guide"], ["/lessons", "/guide/lessons"]]) {
    const side = await at(address);
    assert.equal(side.reason, undefined, address);
    assert.match(side.html, new RegExp(`At ${asked}<`));
  }
});

test("a page the app serves only with a slash at its end is opened there, and one it doesn't have is still said not to open", async (t) => {
  const asked = [];
  const server = createServer((req, res) => {
    asked.push(req.url);
    // As Astro's dev server answers with trailingSlash: "always"
    const body = { "/": "<h1>Home</h1>", "/about/": "<h1>About us</h1>", "/about/?tab=team": "<h1>The team</h1>" }[req.url];
    res.writeHead(body ? 200 : 404, { "content-type": "text/html" });
    res.end(`<!doctype html>${body ?? "<p>Not found</p>"}`);
  }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false });
  t.after(async () => { await browser.close(); server.close(); });
  const version = versionAt(new URL(`http://127.0.0.1:${server.address().port}/`), "/nowhere");
  const at = (address) => capture(browser, version, { address, at: "2026-01-01T00:00:00Z", role: "guest", journeys: [] });
  const about = await at("/about");
  assert.equal(about.reason, undefined);
  assert.match(about.html, /About us/);
  assert.match((await at("/about?tab=team")).html, /The team/);
  assert.match((await at("/gone")).reason, /couldn’t open this page/);
  asked.length = 0;
  await at("/feed.xml");
  assert.deepEqual(asked.filter((url) => url.startsWith("/feed")), ["/feed.xml"], "a file's address is asked for as it is");
});

test("an icon drawn again in another place has that place's colour in the frozen page, not the first one's", async (t) => {
  const icon = (color, inside) => `<span style="color:${color}"><svg width="40" height="40" viewBox="0 0 10 10">${inside}</svg></span>`;
  const page = `<!doctype html><style>body{margin:0}span,svg{display:block}.ink{fill:currentColor}</style>${[
    icon("rgb(0,128,0)", '<symbol id="i" viewBox="0 0 10 10"><path fill="currentColor" d="M0 0h10v5H0z"/><path fill="rgb(0,0,255)" d="M0 5h5v5H0z"/><path class="ink" d="M5 5h5v5H5z"/></symbol><use href="#i"/>'),
    icon("rgb(255,0,0)", '<use href="#i"/>'),
    '<svg width="40" height="40" viewBox="0 0 10 10"><symbol id="k" viewBox="0 0 10 10"><path d="M0 0h10v10H0z"/></symbol><use href="#k" fill="rgb(0,200,200)"/></svg>',
  ].join("")}`;
  const server = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(page); }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const browser = await launchBrowser({ installs: false });
  t.after(async () => { await browser.close(); server.close(); });
  const side = await capture(browser, versionAt(new URL(`http://127.0.0.1:${server.address().port}/`), "/nowhere"), { address: "/", at: "2026-01-01T00:00:00Z", role: "guest", journeys: [] });
  assert.equal(side.reason, undefined);
  const shot = (await shotOf(browser, side.html)).toString("base64"), reader = await browser.newPage();
  const at = (x, y) => reader.evaluate(async ([shot, x, y]) => {
    const image = new Image(), canvas = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }), pen = canvas.getContext("2d");
    image.src = `data:image/png;base64,${shot}`;
    await image.decode();
    pen.drawImage(image, -x, -y);
    return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3);
  }, [shot, x, y]);
  assert.deepEqual([await at(20, 10), await at(10, 30), await at(30, 30)], [[0, 128, 0], [0, 0, 255], [0, 128, 0]], "the first");
  assert.deepEqual([await at(20, 50), await at(10, 70), await at(30, 70)], [[255, 0, 0], [0, 0, 255], [255, 0, 0]], "again in red, its own blue kept");
  assert.deepEqual(await at(20, 100), [0, 200, 200], "coloured where it is drawn");
});

test("a dialog drawn over the page is over it in the copy, whatever the page says is above it, with what is behind it", async (t) => {
  const html = `<!doctype html><title>App</title><style>body { margin: 0 } #bar { position: relative; z-index: 9; height: 700px; background: rgb(200, 0, 0) } dialog { width: 300px; height: 200px; border: 0; padding: 0; background: rgb(0, 0, 200) } dialog::backdrop { background: rgb(0, 200, 0) }</style>
<div style="position:relative;z-index:1"><dialog id="ask"><p>Choose a language</p></dialog></div><div id="bar">The editor</div>`;
  const side = await sideOf(t, { "/": `${html}<script>document.getElementById("ask").showModal()</script>` }), browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.setContent(side.html);
  const over = (x, y) => page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x, y).closest("dialog, div")).backgroundColor, [x, y]);
  assert.equal(await over(640, 400), "rgb(0, 0, 200)");
  assert.equal(await over(40, 40), "rgb(0, 200, 0)");
});
