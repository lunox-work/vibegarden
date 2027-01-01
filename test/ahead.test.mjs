// /vibegarden answered ahead of a Next.js app's router (src/host/ahead.mjs),
// on a server of a class of its own, so the process's own servers stay as
// they are. The real check, on Next 14, 15 and 16 with a middleware that
// sends everything to sign in, is node test/next-ahead.mjs
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { connect } from "node:net";
import { answerAhead, gardenPath, ownServer } from "../src/host/ahead.mjs";

// A server like Next's: everything it hears is the app's
async function serve(Server, t) {
  const server = new Server((req, res) => { res.writeHead(307, { location: "/login" }); res.end("the app"); });
  server.on("upgrade", (req, socket) => { socket.end("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n"); });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => { server.closeAllConnections?.(); server.close(done); }));
  return `http://127.0.0.1:${server.address().port}`;
}
const ask = async (url) => { const r = await fetch(url, { redirect: "manual" }); return { status: r.status, text: await r.text() }; };
const garden = (req, res) => { res.writeHead(200, { "content-type": "text/plain" }); res.end(`garden ${req.url}`); };

test("the garden's addresses are /vibegarden and what is under it", () => {
  for (const url of ["/vibegarden", "/vibegarden/", "/vibegarden/events", "/vibegarden?x=1", "/vibegarden/media/shots/a.png"]) assert.ok(gardenPath(url), url);
  for (const url of ["/", "/vibegardens", "/en/vibegarden", "/api/vibegarden", "", undefined]) assert.ok(!gardenPath(url), String(url));
});

test("a request for /vibegarden is the garden's, before the app hears it", async (t) => {
  class Server extends http.Server {}
  assert.equal(answerAhead(garden, { servers: [Server], env: { NODE_ENV: "development" } }), true);
  const url = await serve(Server, t);
  assert.deepEqual(await ask(`${url}/vibegarden/status.json`), { status: 200, text: "garden /vibegarden/status.json" });
  assert.deepEqual(await ask(`${url}/vibegarden`), { status: 200, text: "garden /vibegarden" });
  // Everything else is the app's, its middleware and all
  assert.equal((await ask(`${url}/dashboard`)).status, 307);
  assert.equal((await ask(`${url}/en/vibegarden`)).status, 307);
  // and a websocket (Next's HMR) is never a request
  const first = await new Promise((done) => {
    const socket = connect(new URL(url).port, "127.0.0.1", () => socket.write("GET /vibegarden/x HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n"));
    let said = "";
    socket.on("data", (c) => { said += c; });
    socket.on("close", () => done(said.split("\r\n")[0]));
  });
  assert.equal(first, "HTTP/1.1 101 Switching Protocols");
  // A server of another class is left alone
  const other = await serve(http.Server, t);
  assert.equal((await ask(`${other}/vibegarden/`)).status, 307);
});

test("once a process, only in development, never on the garden's own servers", async (t) => {
  class Server extends http.Server {}
  const env = { NODE_ENV: "development" };
  assert.equal(answerAhead(garden, { servers: [Server], env }), true);
  assert.equal(answerAhead(() => { throw new Error("a second handler"); }, { servers: [Server], env }), false, "Next loads its config again");
  const url = await serve(Server, t);
  assert.equal((await ask(`${url}/vibegarden/`)).text, "garden /vibegarden/");
  env.NODE_ENV = "production";
  assert.equal((await ask(`${url}/vibegarden/`)).status, 307, "outside development the app answers, as its route does");
  env.NODE_ENV = "development";
  // The frame proxy is the garden's own: the app's pages pass through it whole
  const own = ownServer(new Server((req, res) => { res.writeHead(204); res.end(); }));
  await new Promise((done) => own.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => { own.closeAllConnections(); own.close(done); }));
  assert.equal((await ask(`http://127.0.0.1:${own.address().port}/vibegarden/bubble.js`)).status, 204);
});

test("the app's own requests pass through page first, in development alone, and the garden's never do", async (t) => {
  class Server extends http.Server {}
  const env = { NODE_ENV: "development" }, heard = [];
  answerAhead(garden, { servers: [Server], env, page: (req, res) => { heard.push(req.url); res.setHeader("x-page", "1"); } });
  const url = await serve(Server, t);
  assert.equal((await fetch(`${url}/dashboard`, { redirect: "manual" })).headers.get("x-page"), "1");
  await ask(`${url}/vibegarden/status.json`);
  env.NODE_ENV = "production";
  await ask(`${url}/other`);
  assert.deepEqual(heard, ["/dashboard"]);
});

test("a garden that fails to answer says so, and the app never hears it", async (t) => {
  class Server extends http.Server {}
  answerAhead(async () => { throw new Error("no host"); }, { servers: [Server], env: { NODE_ENV: "development" } });
  const url = await serve(Server, t);
  assert.deepEqual(await ask(`${url}/vibegarden/`), { status: 500, text: "Vibegarden couldn't read the app." });
});

test("a garden init set up that doesn't answer is said as the garden goes beside the app", async (t) => {
  const { setUpInside } = await import("../src/host/proxy.mjs");
  const { INSIDE_SILENT } = await import("../src/cli.mjs");
  const { tempFolder } = await import("./fixtures/folder.mjs");
  const next = await tempFolder(t, "ahead-next", { "package.json": {}, "src/app/vibegarden/[[...path]]/route.ts": 'const handler = await import("vibegarden/next");\n' });
  const vite = await tempFolder(t, "ahead-vite", { "package.json": {}, "vite.config.ts": 'import vibegarden from "vibegarden/vite";\n' });
  const none = await tempFolder(t, "ahead-none", { "package.json": {}, "vite.config.ts": "export default {};\n", "app/vibegarden/[[...path]]/route.ts": "export const GET = () => new Response();\n" });
  assert.equal(await setUpInside(next), true);
  assert.equal(await setUpInside(vite), true);
  assert.equal(await setUpInside(none), false, "a route of the app's own isn't the garden's");
  assert.match(INSIDE_SILENT, /beside your app/);
});
