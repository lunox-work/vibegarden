// The live frame's proxy (src/host/frame.mjs): a host name per journey, the
// app's own Host on every request, redirects and cookies kept on the
// journey's host, a saved sign-in put in place once and written back
import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer, request } from "node:http";
import { connect } from "node:net";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFrameProxy, frameSignin, SEED_COOKIE, SEED_PATH } from "../src/host/frame.mjs";
import { updateSaved } from "../src/signin.mjs";
import { PART_CAP } from "../src/notes.mjs";
import { createHost } from "../src/host/core.mjs";

// A small app: an HTML page, a script, a redirect to its own address, a
// cookie with a Domain, and a websocket that answers with the Host it got
async function appServer(t) {
  const seen = [];
  const server = createServer((req, res) => {
    seen.push({ url: req.url, host: req.headers.host, origin: req.headers.origin, cookie: req.headers.cookie });
    if (req.url === "/script.js") { res.writeHead(200, { "content-type": "text/javascript" }); res.end("console.log(1)"); return; }
    if (req.url === "/go") { res.writeHead(302, { location: `http://localhost:${server.address().port}/login?next=%2Fgo` }); res.end(); return; }
    if (req.url === "/cookie") { res.writeHead(200, { "set-cookie": ["sid=1; Domain=localhost; Path=/; HttpOnly"], "content-type": "text/plain" }); res.end("ok"); return; }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": "script-src 'self'", "x-frame-options": "DENY" });
    res.end("<!doctype html><html><head><title>App</title></head><body>Hi</body></html>");
  });
  server.on("upgrade", (req, socket) => {
    socket.end(`HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nx-host: ${req.headers.host}\r\nx-origin: ${req.headers.origin}\r\n\r\n`);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  return { origin: `http://127.0.0.1:${server.address().port}`, port: server.address().port, seen };
}

// A request with any Host header (fetch can't set one)
function ask(port, host, path = "/", { method = "GET", headers = {}, body = null } = {}) {
  return new Promise((done, fail) => {
    const req = request({ host: "127.0.0.1", port, path, method, headers: { host, ...headers } }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => done({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", fail);
    req.end(body);
  });
}

async function sessions(t, state) {
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-frame-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "member.json");
  await writeFile(file, JSON.stringify(state));
  return { dir, file };
}

async function proxyFor(t, app, { file = null, saved = [], borrowed = false } = {}) {
  const frames = createFrameProxy({
    target: async () => app.origin,
    sessions: async () => (file ? [{ name: "member", storageState: file, ...(borrowed ? { borrowed: true } : {}) }] : []),
    save: async (name, origin, entries) => { saved.push({ name, origin, entries }); },
  });
  const port = await frames.start();
  t.after(() => frames.close());
  return { frames, port };
}

const memberState = (appPort) => ({
  cookies: [
    { name: "session", value: "abc", domain: "localhost", path: "/", expires: -1, httpOnly: true, secure: false, sameSite: "Lax" },
    { name: "other", value: "x", domain: "example.com", path: "/", expires: -1, httpOnly: false, secure: false, sameSite: "Lax" },
  ],
  origins: [
    { origin: `http://localhost:${appPort}`, localStorage: [{ name: "sb-app-auth-token", value: "{\"access_token\":\"t1\"}" }] },
    { origin: "https://elsewhere.example", localStorage: [{ name: "keep", value: "1" }] },
  ],
});

// An app with an event stream that counts the streams it holds open, and an
// answer that stops halfway (its server crashed, or restarted)
async function leavingApp(t) {
  const app = { open: 0 };
  const server = createServer((req, res) => {
    if (req.url === "/events") {
      app.open++;
      res.writeHead(200, { "content-type": "text/event-stream" });
      const tick = setInterval(() => res.write("data: x\n\n"), 20);
      res.on("close", () => { app.open--; clearInterval(tick); });
      return;
    }
    res.writeHead(200, { "content-type": "application/json", "content-length": "100" });
    res.write("{");
    setTimeout(() => res.destroy(), 50);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  app.port = server.address().port;
  return app;
}
// Through the proxy at port with this Host: a stream left after its first
// part, or how an answer ended ("ended", "cut off", or "still waiting")
const leaveStream = (port, host) => new Promise((done) => {
  const req = request({ host: "127.0.0.1", port, path: "/events", headers: { host } }, (res) => res.once("data", () => { req.destroy(); done(); }));
  req.on("error", () => {});
  req.end();
});
const howItEnds = (port, host, path = "/half") => new Promise((done) => {
  const timer = setTimeout(() => done("still waiting"), 2000);
  const req = request({ host: "127.0.0.1", port, path, headers: { host } }, (res) => {
    res.resume();
    res.on("end", () => { clearTimeout(timer); done("ended"); });
    res.on("error", () => { clearTimeout(timer); done("cut off"); });
    res.on("aborted", () => { clearTimeout(timer); done("cut off"); });
  });
  req.on("error", () => { clearTimeout(timer); done("cut off"); });
  req.end();
});

test("a frame lets go of the app when the browser leaves, and of the browser when the app's answer stops halfway", async (t) => {
  const app = await leavingApp(t);
  const { port } = await proxyFor(t, { origin: `http://127.0.0.1:${app.port}` });
  const host = `guest.localhost:${port}`;
  for (let i = 0; i < 5; i++) await leaveStream(port, host);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(app.open, 0, "no stream held open for a frame that left");
  assert.equal(await howItEnds(port, host), "cut off");
});

test("a journey's host goes to the app with the app's own Host, and its pages carry the seed script", async (t) => {
  const app = await appServer(t);
  const { port, frames } = await proxyFor(t, app);
  frames.allowParent("http://localhost:5173");
  const page = await ask(port, `guest.localhost:${port}`, "/", { headers: { origin: `http://guest.localhost:${port}` } });
  assert.equal(page.status, 200);
  assert.equal(app.seen.at(-1).host, new URL(app.origin).host, "the app sees its own Host");
  assert.equal(app.seen.at(-1).origin, app.origin, "and its own Origin");
  assert.match(page.text, /^<!doctype html><html><head><script data-vibegarden="[^"]*">/);
  const config = JSON.parse(/data-vibegarden="([^"]*)"/.exec(page.text)[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
  assert.deepEqual(config, { journey: "guest", storage: [], seed: null, post: null, parents: ["http://localhost:5173"], cap: PART_CAP });
  assert.match(page.text, /const collectParts = function collectParts\(cap\)/, "the parts collector, for Edit page");
  assert.equal(page.headers["content-security-policy"], undefined);
  assert.equal(page.headers["x-frame-options"], undefined);
  assert.equal(page.headers["set-cookie"], undefined, "Visitor gets no sign-in");
  const script = await ask(port, `guest.localhost:${port}`, "/script.js");
  assert.equal(script.text, "console.log(1)", "anything but a page goes through untouched");
});

test("a redirect to the app's address and a cookie's Domain stay on the journey's host", async (t) => {
  const app = await appServer(t);
  const { port } = await proxyFor(t, app);
  const host = `guest.localhost:${port}`;
  const go = await ask(port, host, "/go");
  assert.equal(go.status, 302);
  assert.equal(go.headers.location, `http://${host}/login?next=%2Fgo`);
  const cookie = await ask(port, host, "/cookie");
  assert.deepEqual(cookie.headers["set-cookie"], ["sid=1; Path=/; HttpOnly"]);
});

test("only a known journey under .localhost at the proxy's own port is answered", async (t) => {
  const app = await appServer(t);
  const { port } = await proxyFor(t, app);
  for (const host of ["evil.example", `evil.example:${port}`, `admin.localhost:${port}`, `guest.localhost:${port + 1}`, `localhost:${port}`, `guest.localhost.evil.example:${port}`]) {
    assert.equal((await ask(port, host)).status, 421, host);
  }
  assert.equal(app.seen.length, 0, "none of them reached the app");
});

test("a saved sign-in is put in place on the journey's first page only", async (t) => {
  const app = await appServer(t);
  const { file } = await sessions(t, memberState(app.port));
  const { port } = await proxyFor(t, app, { file });
  const host = `member.localhost:${port}`;
  const first = await ask(port, host);
  assert.deepEqual(first.headers["set-cookie"], ["session=abc; Path=/; HttpOnly; SameSite=Lax", `${SEED_COOKIE}=1; Path=/; SameSite=Lax`], "cookies for the app's host only, and the mark");
  const config = JSON.parse(/data-vibegarden="([^"]*)"/.exec(first.text)[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
  assert.deepEqual(config.storage, [{ name: "sb-app-auth-token", value: "{\"access_token\":\"t1\"}" }], "the app origin's storage, on another loopback name");
  assert.equal(config.post, SEED_PATH);
  const again = await ask(port, host, "/", { headers: { cookie: `${SEED_COOKIE}=1` } });
  assert.equal(again.headers["set-cookie"], undefined);
});

// A server that checks the session itself: only its cookie opens /private,
// and each answer renews it
async function serverRendered(t) {
  const seen = [];
  const server = createServer((req, res) => {
    const cookie = req.headers.cookie ?? "";
    seen.push({ url: req.url, cookie });
    if (req.url === "/renew") { res.writeHead(200, { "content-type": "text/html", "set-cookie": ["session=def; Path=/; Max-Age=3600; HttpOnly", "theme=dark; Path=/"] }); res.end("<head></head>"); return; }
    if (req.url === "/out") { res.writeHead(200, { "content-type": "text/html", "set-cookie": ["session=; Path=/; Max-Age=0"] }); res.end("<head></head>"); return; }
    if (req.url === "/home") { res.writeHead(302, { location: "/private" }); res.end(); return; }
    const signedIn = /(?:^|; )session=(?:abc|def)(?:;|$)/.test(cookie);
    if (!signedIn && req.url === "/private") { res.writeHead(307, { location: "/login" }); res.end(); return; }
    res.writeHead(200, { "content-type": "text/html" });
    res.end(`<head></head>${req.url}`);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  return { origin: `http://127.0.0.1:${server.address().port}`, port: server.address().port, seen };
}

test("a page the server draws knows the saved sign-in from its first request, over whatever the browser still held", async (t) => {
  const app = await serverRendered(t);
  const { file } = await sessions(t, memberState(app.port));
  const { port } = await proxyFor(t, app, { file });
  const host = `member.localhost:${port}`, mark = `${SEED_COOKIE}=1; Path=/; SameSite=Lax`;
  const first = await ask(port, host, "/private", { headers: { cookie: "session=stale; theme=dark" } });
  assert.equal(first.status, 200, "not sent to sign in");
  assert.equal(app.seen.at(-1).cookie, "theme=dark; session=abc");
  assert.deepEqual(first.headers["set-cookie"], ["session=abc; Path=/; HttpOnly; SameSite=Lax", mark]);
  // A redirect carries them too: the page after it is asked for with them
  const sent = await ask(port, host, "/home");
  assert.equal(sent.status, 302);
  assert.deepEqual(sent.headers["set-cookie"], ["session=abc; Path=/; HttpOnly; SameSite=Lax", mark]);
  // Once in place, the browser's own go as they are: a sign-out stays one
  assert.equal((await ask(port, host, "/private", { headers: { cookie: `${SEED_COOKIE}=1` } })).status, 307);
  // Visitor is never given them
  assert.equal((await ask(port, `guest.localhost:${port}`, "/private")).status, 307);
});

test("a cookie the app's server renews in the frame is written into the saved sign-in; one it clears, or another, isn't", async (t) => {
  const app = await serverRendered(t);
  const { dir, file } = await sessions(t, memberState(app.port));
  const kept = [];
  const frames = createFrameProxy({ target: async () => app.origin, sessions: async () => [{ name: "member", storageState: file }], save: async (...args) => { kept.push(args); } });
  const port = await frames.start(), host = `member.localhost:${port}`, seeded = { headers: { cookie: `${SEED_COOKIE}=1; session=abc` } };
  t.after(() => frames.close());
  await ask(port, host, "/out", seeded);
  await ask(port, host, "/renew", seeded);
  for (let i = 0; i < 50 && !kept.length; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(kept.length, 1);
  assert.deepEqual([kept[0][0], kept[0][2], kept[0][3].map((c) => [c.name, c.value])], ["member", [], [["session", "def"]]]);
  assert.ok(kept[0][3][0].expires > Date.now() / 1000 + 3000);
  // A sign-in made anew is put in place over the earlier one
  await writeFile(join(dir, "member.since"), "later\n");
  assert.match((await ask(port, host, "/private", seeded)).headers["set-cookie"].at(-1), new RegExp(`^${SEED_COOKIE}=later;`));
});

test("a sign-in copied from the person's browser is put in place again when it changes, never renews and writes nothing back", async (t) => {
  const app = await appServer(t);
  const { file } = await sessions(t, memberState(app.port));
  const saved = [];
  const { port } = await proxyFor(t, app, { file, saved, borrowed: true });
  const host = `member.localhost:${port}`;
  const configOf = (answer) => JSON.parse(/data-vibegarden="([^"]*)"/.exec(answer.text)[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
  const first = await ask(port, host);
  const config = configOf(first);
  assert.match(config.seed, /^[0-9a-f]{12}$/, "the copy's own mark");
  assert.equal(config.renew, false, "the person's browser renews it, never the frame");
  assert.equal(config.post, null, "and nothing the frame does is written back");
  assert.deepEqual(first.headers["set-cookie"], ["session=abc; Path=/; HttpOnly; SameSite=Lax", `${SEED_COOKIE}=${config.seed}; Path=/; SameSite=Lax`]);
  assert.equal((await ask(port, host, "/", { headers: { cookie: `${SEED_COOKIE}=${config.seed}` } })).headers["set-cookie"], undefined, "once for this copy");
  assert.equal((await ask(port, host, SEED_PATH, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ entries: [{ name: "sb-app-auth-token", value: "x" }] }) })).status, 404);
  assert.equal(saved.length, 0);
  // Renewed in the person's browser, and handed over again
  const next = memberState(app.port);
  next.origins[0].localStorage[0].value = "{\"access_token\":\"t2\"}";
  await writeFile(file, JSON.stringify(next));
  const again = await ask(port, host, "/", { headers: { cookie: `${SEED_COOKIE}=${config.seed}` } });
  const config2 = configOf(again);
  assert.notEqual(config2.seed, config.seed);
  assert.deepEqual(again.headers["set-cookie"], ["session=abc; Path=/; HttpOnly; SameSite=Lax", `${SEED_COOKIE}=${config2.seed}; Path=/; SameSite=Lax`], "the new copy is put in place");
  assert.deepEqual(config2.storage, [{ name: "sb-app-auth-token", value: "{\"access_token\":\"t2\"}" }]);
});

test("a refreshed sign-in goes back to the saved one, and nothing else does", async (t) => {
  const app = await appServer(t);
  const { file } = await sessions(t, memberState(app.port));
  const saved = [];
  const { port } = await proxyFor(t, app, { file, saved });
  const entries = [{ name: "sb-app-auth-token", value: "{\"access_token\":\"t2\"}" }];
  const post = (host, body) => ask(port, host, SEED_PATH, { method: "POST", headers: { "content-type": "application/json" }, body });
  assert.equal((await post(`member.localhost:${port}`, JSON.stringify({ entries }))).status, 204);
  assert.deepEqual(saved, [{ name: "member", origin: app.origin, entries }]);
  assert.equal((await post(`guest.localhost:${port}`, JSON.stringify({ entries }))).status, 404, "Visitor has no sign-in to write");
  assert.equal((await post(`member.localhost:${port}`, "{")).status, 400);
  assert.equal((await post(`member.localhost:${port}`, JSON.stringify({ entries: [{ name: 1 }] }))).status, 400);
  assert.equal((await ask(port, `member.localhost:${port}`, SEED_PATH)).status, 405);
  assert.equal(saved.length, 1);
});

test("updateSaved changes the app origin's keys in the saved sign-in and leaves the rest", async (t) => {
  const appPort = 5173;
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-sessions-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = dir;
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  const repo = join(dir, "my-app");
  const { mkdir } = await import("node:fs/promises");
  await mkdir(join(dir, "my-app"), { recursive: true });
  const file = join(dir, "my-app", "member.json");
  await writeFile(file, JSON.stringify(memberState(appPort)));
  assert.equal(await updateSaved(repo, "member", `http://127.0.0.1:${appPort}`, [{ name: "sb-app-auth-token", value: "t2" }, { name: "new", value: "n" }, { name: "gone", value: null }]), true);
  const state = JSON.parse(await readFile(file, "utf8"));
  assert.deepEqual(state.origins[0].localStorage, [{ name: "sb-app-auth-token", value: "t2" }, { name: "new", value: "n" }]);
  assert.deepEqual(state.origins[1], memberState(appPort).origins[1]);
  assert.deepEqual(state.cookies, memberState(appPort).cookies);
  assert.equal(await updateSaved(repo, "member", "http://localhost:9999", [{ name: "x", value: "y" }]), false, "another app's address changes nothing");
  assert.equal(await updateSaved(repo, "member", `http://localhost:${appPort}`, [], [{ name: "session", value: "new", expires: 99 }, { name: "other", value: "no" }, { name: "unknown", value: "no" }]), true);
  const renewed = JSON.parse(await readFile(file, "utf8")).cookies;
  assert.deepEqual(renewed.map((c) => [c.name, c.value, c.expires]), [["session", "new", 99], ["other", "x", -1]], "the app's own cookies, none another site's or new");
  await assert.rejects(updateSaved(repo, "../x", `http://localhost:${appPort}`, []));
});

test("a sign-in kept only in IndexedDB can be used in a frame: its databases go to the seed (test/signin-idb.test.mjs)", async (t) => {
  const dbs = [{ name: "firebaseLocalStorageDb", version: 1, stores: [] }];
  const { file } = await sessions(t, { cookies: [], origins: [{ origin: "http://localhost:5173", localStorage: [], indexedDB: dbs }] });
  const signin = await frameSignin(file, "http://localhost:5173");
  assert.equal(signin.usable, true);
  assert.deepEqual(signin.dbs, dbs);
  assert.equal((await frameSignin(null, "http://localhost:5173")).usable, true, "Visitor needs nothing");
});

test("websockets reach the app with its own Host and Origin", async (t) => {
  const app = await appServer(t);
  const { port } = await proxyFor(t, app);
  const answer = await new Promise((done, fail) => {
    const socket = connect({ host: "127.0.0.1", port }, () => {
      socket.write(`GET /hmr HTTP/1.1\r\nHost: guest.localhost:${port}\r\nOrigin: http://guest.localhost:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`);
    });
    let text = "";
    socket.on("data", (d) => { text += d; });
    socket.on("close", () => done(text));
    socket.on("error", fail);
  });
  assert.match(answer, /^HTTP\/1\.1 101/);
  assert.match(answer, new RegExp(`x-host: ${new URL(app.origin).host.replace(/\./g, "\\.")}`));
  assert.match(answer, new RegExp(`x-origin: ${app.origin.replace(/[.:/]/g, "\\$&")}`));
});

// Edit page on a live page: the parts the frame read, placed in the code by
// the host through the app's own source maps
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const vlq = (n) => { let v = n < 0 ? (-n << 1) | 1 : n << 1, s = ""; do { let d = v & 31; v >>>= 5; if (v) d |= 32; s += B64[d]; } while (v); return s; };
const inlineMap = (source, [gl, gc], [ol, oc]) => `//# sourceMappingURL=data:application/json;base64,${Buffer.from(JSON.stringify({ version: 3, sources: [source], names: [], mappings: ";".repeat(gl - 1) + [gc - 1, 0, ol - 1, oc - 1].map(vlq).join("") })).toString("base64")}`;

test("POST /vibegarden/parts places a frame's parts in the code, reading modules only at the app's address", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-parts-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "src", "components"), { recursive: true });
  await writeFile(join(root, "src", "components", "PlanCard.tsx"), "export function PlanCard() {}\n");
  const read = [];
  const app = createServer((req, res) => {
    read.push(req.url);
    res.writeHead(200, { "content-type": "text/javascript" });
    res.end(`export const Plan = 1;\n${inlineMap("/src/components/PlanCard.tsx", [1, 1], [24, 3])}`);
  });
  await new Promise((done) => app.listen(0, "127.0.0.1", done));
  t.after(() => app.close());
  const appOrigin = `http://127.0.0.1:${app.address().port}`;
  const host = createHost({ repo: root, out: join(root, "out"), garden: { start: async () => {}, subscribe: () => () => {}, close() {}, graph: null, stage: null, state: {}, appAddress: async () => appOrigin } });
  t.after(() => host.close());
  const server = createServer((req, res) => { if (!host.handleNode(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/vibegarden`;
  const framePort = (await (await fetch(`${base}/frame`)).json()).port;
  assert.ok(framePort, "the frame proxy started");

  const item = (url) => ({ tag: "button", role: "button", name: "Choose Pro", box: [10, 20, 100, 30], url, line: 1, col: 1 });
  const raw = { viewport: [1280, 800], items: [item(`http://guest.localhost:${framePort}/src/components/PlanCard.tsx?t=1`), item("http://example.com/evil.js"), item(`http://guest.localhost:${framePort + 1}/x.js`)] };
  const post = (body, type = "application/json") => fetch(`${base}/parts`, { method: "POST", headers: { "content-type": type }, body });
  const answer = await post(JSON.stringify({ raw }));
  assert.equal(answer.status, 200);
  const { elements } = await answer.json();
  assert.equal(elements.items[0].file, "src/components/PlanCard.tsx");
  assert.equal(elements.items[0].line, 24);
  assert.equal(elements.items[1].file, undefined, "another site's module is never read");
  assert.equal(elements.items[2].file, undefined, "nor another port's");
  assert.deepEqual(read, ["/src/components/PlanCard.tsx?t=1"], "only the app's own module, at the app's address");

  assert.equal((await post(JSON.stringify({ raw }), "text/plain")).status, 415, "JSON only");
  assert.equal((await post("{")).status, 400);
  assert.equal((await post(JSON.stringify({ raw: { items: 1 } }))).status, 400);
  assert.equal((await fetch(`${base}/parts`)).status, 405);
});
