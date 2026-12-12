// The live frame's proxy (src/host/frame.mjs): a host name per journey, the
// app's own Host on every request, redirects and cookies kept on the
// journey's host, a saved sign-in put in place once and written back
import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer, request } from "node:http";
import { connect } from "node:net";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFrameProxy, frameSignin, SEED_COOKIE, SEED_PATH } from "../src/host/frame.mjs";
import { updateSaved } from "../src/signin.mjs";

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

async function proxyFor(t, app, { file = null, saved = [] } = {}) {
  const frames = createFrameProxy({
    target: async () => app.origin,
    sessions: async () => (file ? [{ name: "member", storageState: file }] : []),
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
  assert.deepEqual(config, { journey: "guest", storage: [], post: null, parents: ["http://localhost:5173"] });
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
  await assert.rejects(updateSaved(repo, "../x", `http://localhost:${appPort}`, []));
});

test("a sign-in kept only in IndexedDB can't be used in a frame", async (t) => {
  const { file } = await sessions(t, { cookies: [], origins: [{ origin: "http://localhost:5173", localStorage: [], indexedDB: [{ name: "firebaseLocalStorageDb" }] }] });
  assert.equal((await frameSignin(file, "http://localhost:5173")).usable, false);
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
