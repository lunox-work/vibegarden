// A demo login kept apart from the app's own server (src/demo/apart.mjs):
// the page reads the made-up session where its code looks for one, and
// nothing that reaches the server holds it, whichever way it is sent
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { test } from "node:test";
import { chromium } from "playwright";
import { demoToken } from "../src/demo/account.mjs";
import { answerDemo, giveCookies } from "../src/demo/answer.mjs";
import { readDemo } from "../src/demo/read.mjs";
import { appContext, walk } from "../src/routes/files.mjs";
import { isSource } from "../src/source-files.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const MARK = demoToken({ role: "user" }, null).split(".").at(-1), REF = "abcdefghijklmnopqrst", NAME = `sb-${REF}-auth-token`;

async function open(t, options) {
  const root = await tempFolder(t, "demo-apart", {
    "package.json": { dependencies: { "@supabase/ssr": "0.5", "@supabase/supabase-js": "2" } },
    "src/client.ts": `import { createBrowserClient } from "@supabase/ssr";\nexport const supabase = createBrowserClient("https://${REF}.supabase.co", "anon");\n`,
  });
  const files = await walk(root), demo = await readDemo(appContext(root, files), files.filter(isSource));
  // What the server was sent, but for the browser's own words
  const heard = [], sockets = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      heard.push({ url: req.url, cookie: req.headers.cookie ?? "", all: JSON.stringify(req.headers) + req.url + body });
      const page = req.headers["sec-fetch-dest"] === "document";
      res.writeHead(200, { "content-type": page ? "text/html" : "application/json", ...(page ? { "set-cookie": "from-server=1; Path=/" } : {}) });
      res.end(page ? "<!doctype html><title>App</title><body>App" : "{}");
    });
  });
  server.on("upgrade", (req, socket) => {
    heard.push({ url: req.url, cookie: req.headers.cookie ?? "", all: JSON.stringify(req.headers) + req.url });
    sockets.push(socket);
    socket.on("error", () => {});
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64")}\r\n\r\n`);
    // One short text frame at a time, unmasked
    socket.on("data", (d) => { if ((d[0] & 15) !== 1) return; const n = (d[1] & 127) === 126 ? 4 : 2, mask = d.subarray(n, n + 4); heard.push({ url: "message", cookie: "", all: Buffer.from(d.subarray(n + 4).map((b, i) => b ^ mask[i % 4])).toString() }); });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const baseUrl = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch(), context = await browser.newContext();
  let answering = null;
  t.after(async () => { answering?.close(); await browser.close(); for (const s of sockets) s.destroy(); server.closeAllConnections(); server.close(); });
  answering = await answerDemo(context, demo, "member", { baseUrl, journeys: ["guest", "member"], ...options });
  const page = await context.newPage();
  await page.goto(`${baseUrl}/dashboard`);
  return { page, context, heard, told: () => heard.filter((h) => h.all.includes(MARK) || h.cookie.includes(NAME)) };
}

// Every way a page has to send what it holds
const sendAll = (page) => page.evaluate(async (name) => {
  const text = document.cookie.split("; ").find((c) => c.startsWith(name))?.slice(name.length + 1) ?? "";
  const token = JSON.parse(atob(text.replace("base64-", "").replaceAll("-", "+").replaceAll("_", "/"))).access_token;
  const said = (asked) => asked.then((r) => r.status, () => "stopped"), headers = { authorization: `Bearer ${token}`, "x-token": token, "x-fine": "kept" };
  const socket = new WebSocket(`${location.origin.replace("http", "ws")}/live`);
  await new Promise((done) => { socket.onopen = done; socket.onerror = done; });
  socket.send(token);
  socket.send("hello");
  await said(fetch("/_serverFn/get", { headers }));
  await said(fetch(`/_serverFn/by-address?token=${token}`));
  await said(fetch(`/_serverFn/by-cookie?session=${encodeURIComponent(text)}`));
  await said(fetch("/_serverFn/post", { method: "POST", headers, body: token }));
  await said(fetch("/parts", { headers: { ...headers, rsc: "1" } }));
  await new Promise((done) => { const image = new Image(); image.onload = image.onerror = done; image.src = `/picture.png?token=${token}`; });
  await new Promise((done) => setTimeout(done, 200));
  return token;
}, NAME);

test("apart: the page has its session, and nothing the app's server is sent holds it", async (t) => {
  const { page, context, heard, told } = await open(t, { apart: true });
  assert.match(await sendAll(page), new RegExp(`${MARK}$`), "the page's own code finds its session");
  assert.deepEqual(told().map((h) => h.url), []);
  assert.deepEqual((await context.cookies()).map((c) => c.name), ["from-server"], "the browser holds the server's own cookies alone");
  const asked = heard.map((h) => h.url);
  for (const url of ["/dashboard", "/_serverFn/get", "/parts", "/live"]) assert.ok(asked.includes(url), `${url} is still asked, without it`);
  assert.match(heard.find((h) => h.url === "/_serverFn/get").all, /"x-fine":"kept"/);
  assert.deepEqual(heard.filter((h) => h.url === "message").map((h) => h.all), ["hello"], "a socket passes on the rest");
});

test("apart: a cookie the page sets is there for the page, a load later too, and goes no further", async (t) => {
  const { page, heard } = await open(t, { apart: true });
  const names = () => page.evaluate(() => document.cookie.split("; ").map((c) => c.split("=")[0]).sort());
  assert.deepEqual(await names(), ["from-server", NAME]);
  await page.evaluate(async () => {
    document.cookie = "role=admin; path=/; max-age=3600";
    document.cookie = "gone=1";
    document.cookie = "gone=; expires=Thu, 01 Jan 1970 00:00:00 GMT";
    await cookieStore.set("theme", "dark");
  });
  assert.equal(await page.evaluate(async () => (await cookieStore.get("role")).value), "admin");
  assert.deepEqual(await names(), ["from-server", "role", NAME, "theme"]);
  await page.reload();
  assert.deepEqual(await names(), ["from-server", "role", NAME, "theme"]);
  // Signed out by the app: it stays out
  await page.evaluate((name) => { document.cookie = `${name}=; max-age=0`; }, NAME);
  await page.reload();
  assert.deepEqual(await names(), ["from-server", "role", "theme"]);
  assert.deepEqual([...new Set(heard.map((h) => h.cookie))].sort(), ["", "from-server=1"]);
});

test("where the app's own server is the one that answers, it is handed the made-up cookies as before", async (t) => {
  const { told } = await open(t, {});
  assert.deepEqual(told().map((h) => h.url), ["/dashboard"]);
});

// Better Auth and Auth.js name their cookie __Secure-… on https, and an
// app's middleware asks for that name beside the plain one, so both are
// made up. The browser refuses such a name not marked secure, which stopped
// every page of the journey
test("a made-up cookie named __Secure- or __Host- is given over http, and one the browser won't take costs the others nothing", async (t) => {
  const server = createServer((req, res) => res.end(req.headers.cookie ?? ""));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const browser = await chromium.launch(), context = await browser.newContext();
  t.after(async () => { await browser.close(); server.closeAllConnections(); server.close(); });
  await giveCookies(context, [{ name: "__Secure-better-auth.session_token", value: "a" }, { name: "__Host-session", value: "b" }, { name: "no;good", value: "c" }, { name: "better-auth.session_token", value: "d" }], "127.0.0.1");
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  assert.deepEqual((await page.innerText("body")).split("; ").sort(), ["__Host-session=b", "__Secure-better-auth.session_token=a", "better-auth.session_token=d"]);
});
