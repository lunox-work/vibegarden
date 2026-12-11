// No background pictures here: pictures.test.mjs covers them
process.env.VIBEGARDEN_PICTURES ??= "0";
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, readdir, readFile, realpath, writeFile, rm, symlink } from "node:fs/promises";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createServer as createVite, build as viteBuild } from "vite";
import { createHost, isLoopbackAddress, isLoopbackHost, PREVIEW_NOTICE } from "../src/host/core.mjs";
import vibegarden from "../src/host/vite.mjs";
import { GET } from "../src/host/next.mjs";
import * as NEXT_PREVIEW from "../src/host/next-preview.mjs";
import { startProxy } from "../src/host/proxy.mjs";
import { AGENT_NOTE, claudeHooks, HOOK_MARK, init as realInit, installCommand, olderVersion, packageManager, vibegardenIn, withAgentNote, withClaudeHooks, withVitePlugin } from "../src/init.mjs";
import { fileURLToPath } from "node:url";

// ---------- Helpers -------------------------------------------------------------------------------
async function folder(t, files) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-host-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, ".."), { recursive: true });
    await writeFile(join(root, path), typeof content === "string" ? content : JSON.stringify(content, null, 2) + "\n");
  }
  return root;
}
const routes = (...paths) => [
  'import { Routes, Route } from "react-router-dom";',
  ...paths.map((p, i) => `import P${i} from "./pages/P${i}";`),
  "export const App = () => (<Routes>",
  ...paths.map((p, i) => `  <Route path="${p}" element={<P${i} />} />`),
  "</Routes>);",
].join("\n");
const page = "export default function Page() { return null; }\n";
const APP = {
  ".git/HEAD": "ref: refs/heads/main\n",
  "package.json": { name: "garden-app", private: true, type: "module", dependencies: { "react-router-dom": "6" }, devDependencies: { vite: "6" } },
  "index.html": '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.js"></script></body></html>',
  "src/main.js": 'document.getElementById("root").textContent = "the app";\n',
  "src/App.tsx": routes("/", "/pricing"),
  "src/pages/P0.tsx": page, "src/pages/P1.tsx": page, "src/pages/P2.tsx": page,
};

// A plain request, with its own Host header
function get(url, { host, headers = {} } = {}) {
  return new Promise((done, fail) => {
    const u = new URL(url);
    const req = request({ host: u.hostname, port: u.port, path: u.pathname + u.search, headers: { ...(host ? { host } : {}), ...headers } }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (body += c));
      res.on("end", () => done({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on("error", fail);
    req.end();
  });
}
// Server-sent events from a stream, one parsed data line per event
function events(url) {
  const seen = [], waiters = [];
  let buffer = "", req;
  const ready = new Promise((done, fail) => {
    const u = new URL(url);
    req = request({ host: u.hostname, port: u.port, path: u.pathname }, (res) => {
      done(res);
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        buffer += chunk;
        let at;
        while ((at = buffer.indexOf("\n\n")) >= 0) {
          const block = buffer.slice(0, at);
          buffer = buffer.slice(at + 2);
          const data = block.split("\n").find((l) => l.startsWith("data: "));
          if (!data) continue;
          seen.push(JSON.parse(data.slice(6)));
          for (const w of [...waiters]) if (w.test(seen.at(-1))) { waiters.splice(waiters.indexOf(w), 1); w.done(seen.at(-1)); }
        }
      });
    });
    req.on("error", fail);
    req.end();
  });
  return {
    ready, seen,
    until: (test, ms = 5000) => {
      const found = seen.find(test);
      if (found) return Promise.resolve(found);
      return new Promise((done, fail) => { const w = { test, done }; waiters.push(w); setTimeout(() => fail(new Error("no such event")), ms); });
    },
    close: () => req.destroy(),
  };
}
const pagePaths = (graph) => [...new Set(graph.nodes.filter((n) => n.type === "page").map((n) => n.path))].sort();

// ---------- Only this machine ---------------------------------------------------------------------
test("only loopback addresses and localhost names are answered", () => {
  for (const host of ["localhost", "localhost:5173", "127.0.0.1:3000", "[::1]:5173", "LOCALHOST"]) assert.ok(isLoopbackHost(host), host);
  for (const host of ["evil.example", "evil.example:5173", "192.168.1.4:5173", "localhost.evil.example", "", undefined]) assert.ok(!isLoopbackHost(host), host);
  for (const a of ["127.0.0.1", "::1", "::ffff:127.0.0.1", "127.0.0.2"]) assert.ok(isLoopbackAddress(a), a);
  for (const a of ["10.0.0.2", "::ffff:192.168.1.4", "", undefined]) assert.ok(!isLoopbackAddress(a), a);
});

test("the host routes /vibegarden and keeps media inside the output folder", async (t) => {
  const root = await folder(t, APP);
  const host = createHost({ repo: root, out: join(root, "..", "out-route") });
  t.after(() => host.close());
  const at = (path, host_ = "localhost:5173", address = "127.0.0.1") => host.route({ method: "GET", path, host: host_, address })?.type ?? null;
  assert.equal(at("/pricing"), null, "the app's own paths go to the app");
  assert.equal(at("/vibegardener"), null);
  assert.equal(at("/vibegarden"), "page");
  assert.equal(at("/vibegarden/"), "page");
  assert.equal(at("/vibegarden/events"), "events");
  assert.equal(at("/vibegarden/media/shots/a.png"), "file");
  assert.equal(at("/vibegarden/media/shots/../../secret.txt"), "missing");
  assert.equal(at("/vibegarden/media/shots/%2e%2e/%2e%2e/secret.txt"), "missing");
  assert.equal(at("/vibegarden/flow.json"), "missing", "only screenshots, clips and history are served");
  assert.equal(at("/vibegarden/", "evil.example:5173"), "refused");
  assert.equal(at("/vibegarden/", "localhost:5173", "192.168.1.9"), "refused");
  assert.equal(host.route({ method: "POST", path: "/vibegarden/", host: "localhost", address: "127.0.0.1" }).type, "not-allowed");
  // A change has an address: the garden with it open, and its one file
  const route = (path) => host.route({ method: "GET", path, host: "localhost:5173", address: "127.0.0.1" });
  assert.deepEqual(route("/vibegarden/change/pricing-annual-savings-3f9a"), { type: "page", change: "pricing-annual-savings-3f9a" });
  assert.deepEqual(route("/vibegarden/change/pricing-annual-savings-3f9a/"), { type: "page", change: "pricing-annual-savings-3f9a" });
  assert.deepEqual(route("/vibegarden/changes/pricing-annual-savings-3f9a.vibegarden.json"), { type: "change", id: "pricing-annual-savings-3f9a" });
  for (const path of ["/vibegarden/change/", "/vibegarden/change/..", "/vibegarden/change/%2e%2e", "/vibegarden/change/A_b", "/vibegarden/change/a/b", "/vibegarden/changes/...vibegarden.json", "/vibegarden/changes/a.json", "/vibegarden/changes/x/pair.json"]) assert.equal(at(path), "missing", path);
  assert.equal(at("/vibegarden/change/pricing-3f9a", "evil.example:5173"), "refused");
});

test("working on Vibegarden itself: pages carry the viewer's fingerprint with VIBEGARDEN_DEV=1 only, never in a preview", async (t) => {
  const root = await folder(t, APP);
  const pageOf = async (env, options = {}) => {
    const before = process.env.VIBEGARDEN_DEV;
    if (env === null) delete process.env.VIBEGARDEN_DEV; else process.env.VIBEGARDEN_DEV = env;
    try {
      const host = createHost({ repo: root, out: join(root, "..", "out-dev"), ...options });
      t.after(() => host.close());
      const res = await host.handleWeb(new Request("http://localhost:5173/vibegarden/"), { address: "127.0.0.1" });
      return await res.text();
    } finally {
      if (before === undefined) delete process.env.VIBEGARDEN_DEV; else process.env.VIBEGARDEN_DEV = before;
    }
  };
  const dev = (html) => /const LIVE = (\{.*?\});\n/.exec(html)?.[1] && JSON.parse(/const LIVE = (\{.*?\});\n/.exec(html)[1]).dev;
  assert.equal(dev(await pageOf(null)), undefined, "off by default");
  assert.equal(dev(await pageOf("0")), undefined);
  const id = dev(await pageOf("1"));
  assert.match(id ?? "", /^[0-9a-f]{12}$/);
  assert.equal(dev(await pageOf("1")), id, "the same code gives the same fingerprint");
  assert.equal(dev(await pageOf("1", { preview: true })), undefined, "never in a builder's preview");
});

// A recorded change as begin and finish leave it in <out>/pairs/<id>/pair.json
const pair = (id, name, createdAt, { after = true, role = "guest" } = {}) => ({
  version: 1, id, name, createdAt,
  frozen: { test: { id: `${id}.test`, page: "/pricing", role, title: `${name} test` }, settings: {} },
  before: { status: "passed", complete: true, at: createdAt, revision: "abc1234" },
  after: after ? { status: "failed", complete: true, at: createdAt.replace(/:00\./, ":30."), revision: "def5678" } : null,
});

test("status.json: counts, broken tests and recorded changes, newest first, under the same rules as the page", async (t) => {
  const root = await folder(t, APP);
  const out = await folder(t, {
    "pairs/annual-savings-3f9a/pair.json": pair("annual-savings-3f9a", "Annual savings", "2026-12-10T03:10:00.000Z"),
    "pairs/popular-badge-0b1c/pair.json": pair("popular-badge-0b1c", "Popular badge", "2026-12-10T04:00:00.000Z", { after: false }),
    "pairs/broken-one-aaaa/pair.json": "{ not json",
    "pairs/Not_A_Change/pair.json": pair("Not_A_Change", "Wrong folder", "2026-12-10T05:00:00.000Z"),
    "pairs/.stage-123/pair.json": pair("stage", "Staging", "2026-12-10T05:00:00.000Z"),
  });
  const host = createHost({ repo: root, out });
  const server = createServer((req, res) => { if (!host.handleNode(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { host.close(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  await host.garden.start();
  const answer = await get(`${base}/vibegarden/status.json`, { host: "localhost" });
  assert.equal(answer.status, 200);
  assert.match(answer.headers["content-type"], /application\/json/);
  assert.equal(answer.headers["cache-control"], "no-store");
  const body = JSON.parse(answer.body);
  assert.deepEqual(body.counts, { works: 0, broken: 0, pending: 0 });
  assert.deepEqual(body.broken, []);
  assert.deepEqual(body.changes.map((c) => c.id), ["popular-badge-0b1c", "annual-savings-3f9a"], "newest first; unreadable and misnamed folders skipped");
  assert.deepEqual(body.changes[1], {
    id: "annual-savings-3f9a", name: "Annual savings", createdAt: "2026-12-10T03:10:00.000Z",
    test: { label: "Annual savings test", page: "/pricing", journey: "Visitor" },
    before: { status: "passed", complete: true, at: "2026-12-10T03:10:00.000Z" },
    after: { status: "failed", complete: true, at: "2026-12-10T03:10:30.000Z" },
  });
  assert.equal(body.changes[0].after, null, "an open change has no after side yet");
  assert.equal((await get(`${base}/vibegarden/status.json`, { host: "evil.example" })).status, 403);
  // Preview mode reads it from any host, like the page
  const preview = createHost({ repo: root, out, preview: true });
  t.after(() => preview.close());
  assert.equal(preview.route({ method: "GET", path: "/vibegarden/status.json", host: "abc.lovableproject.com", address: "10.0.0.7" }).type, "status");
  assert.equal(preview.route({ method: "GET", path: "/vibegarden/bubble.js", host: "abc.lovableproject.com", address: "10.0.0.7" }).type, "bubble");
});

test("status() counts broken tests across journeys and says the stage before the first graph", async () => {
  const { status, testCounts } = await import("../src/status.mjs");
  const graph = {
    roles: [{ name: "guest", label: "Visitor" }, { name: "member", label: "Member · Signed in" }],
    nodes: [
      { id: "p1", type: "page", path: "/help", label: "Help" },
      { id: "t1", type: "test", role: "guest", page: "p1", path: "/help", label: "search ignores case", status: "failed", steps: [{ text: "Go to /help" }, { text: "Fill Search with “HELP”" }], expect: [{ text: "The text “Help centre” shows" }] },
      { id: "t2", type: "test", role: "member", page: "p1", label: "search works", status: "passed" },
      { id: "t3", type: "test", role: "member", page: "p1", label: "never written", status: "missing" },
      { id: "t4", type: "test", role: "guest", page: "p1", label: "didn't run", status: "not-run" },
    ],
  };
  assert.deepEqual(testCounts(graph), { works: 1, broken: 1, pending: 2 });
  const body = await status({ graph });
  assert.deepEqual(body.broken, [{ node: "t1", name: "When a visitor types “HELP” into “Search”, they see “Help centre”", label: "search ignores case", page: "/help", journey: "Visitor" }]);
  assert.deepEqual(body.changes, []);
  assert.equal("stage" in body, false);
  assert.deepEqual(await status({ graph: null, stage: "Reading the code…" }), { counts: { works: 0, broken: 0, pending: 0 }, broken: [], changes: [], stage: "Reading the code…" });
});

test("status() says a recording under way while its marker is fresh and its process alive, never as a change", async (t) => {
  const { status } = await import("../src/status.mjs");
  const { readRecording } = await import("../src/pairs.mjs");
  const out = await folder(t, {});
  const mark = (fields) => writeFile(join(out, "pairs", ".recording.json"), JSON.stringify({ id: "popular-badge-0b1c", name: "Popular badge", side: "before", at: new Date().toISOString(), pid: process.pid, ...fields }));
  await mkdir(join(out, "pairs", ".stage-abc123"), { recursive: true });
  assert.equal("recording" in await status({ graph: null, out }), false, "no marker");
  await mark({});
  const body = await status({ graph: null, out });
  assert.deepEqual(body.recording, { id: "popular-badge-0b1c", name: "Popular badge", side: "before" });
  assert.deepEqual(body.changes, [], "neither the marker nor a staging folder is a change");
  await mark({ side: "after" });
  assert.equal((await status({ graph: null, out })).recording.side, "after");
  await mark({ at: new Date(Date.now() - 3 * 60000).toISOString() });
  assert.equal(await readRecording(out), null, "stale: left by a recording that was killed");
  const { spawn } = await import("node:child_process");
  const gone = spawn(process.execPath, ["-e", "0"]);
  await new Promise((r) => gone.on("exit", r));
  await mark({ pid: gone.pid });
  assert.equal(await readRecording(out), null, "its process is gone");
  await writeFile(join(out, "pairs", ".recording.json"), "not json");
  assert.equal(await readRecording(out), null);
});

test("preview mode: any host may read the garden, nothing may act on it, and the footer says who can see it", async (t) => {
  const root = await folder(t, APP);
  const host = createHost({ repo: root, out: join(root, "..", "out-preview"), preview: true, agentOptions: {} });
  const at = (method, path) => host.route({ method, path, host: "abc.lovableproject.com", address: "10.0.0.7" })?.type ?? null;
  assert.equal(at("GET", "/vibegarden/"), "page");
  assert.equal(at("HEAD", "/vibegarden/"), "page");
  assert.equal(at("GET", "/vibegarden/events"), "events");
  assert.equal(at("GET", "/pricing"), null, "the app's own paths still go to the app");
  assert.equal(at("POST", "/vibegarden/agent"), "not-allowed", "agent actions stay off even when they were asked for");
  assert.equal(at("GET", "/vibegarden/agent/callback/lovable"), "missing");

  const server = createServer((req, res) => { if (!host.handleNode(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { host.close(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await get(`${base}/vibegarden/`, { host: "abc.lovableproject.com" })).status, 200);
  const stream = events(`${base}/vibegarden/events`);
  t.after(() => stream.close());
  await stream.until((e) => e.graph && e.notice === PREVIEW_NOTICE);
  host.setNotice("Your app isn't running at :5173");
  await stream.until((e) => e.notice === "Your app isn't running at :5173");
  host.setNotice(null);
  await stream.until((e) => !e.graph && e.notice === PREVIEW_NOTICE, 2000);
});

// ---------- Vite ----------------------------------------------------------------------------------
test("Vite: the dev server serves /vibegarden and its stream, a route edit brings a new snapshot, and a build has no trace of the plugin", async (t) => {
  // Registered before the folders, so the server closes before their cleanup removes a folder Vite still writes to
  let server;
  t.after(() => server?.close());
  const root = await folder(t, APP);
  const out = await folder(t, { "clips/recording.webm": "0123456789", "private.png": "private" });
  await symlink(join(out, "private.png"), join(out, "clips", "private.png"));
  server = await createVite({ root, configFile: false, logLevel: "silent", plugins: [vibegarden({ out })], server: { port: 0, host: "127.0.0.1", strictPort: false } });
  await server.listen();
  const base = `http://localhost:${server.httpServer.address().port}`;

  const appPage = (await get(`${base}/`)).body;
  assert.match(appPage, /<div id="root">/, "the app still answers");
  assert.match(appPage, /<script src="\/vibegarden\/bubble\.js" defer><\/script>\s*<\/body>/, "the app's pages carry the bubble");
  const bubbleScript = await get(`${base}/vibegarden/bubble.js`);
  assert.equal(bubbleScript.status, 200);
  assert.match(bubbleScript.headers["content-type"], /^text\/javascript/);
  assert.match(bubbleScript.body, /vibegarden-bubble/);
  assert.equal((await get(`${base}/vibegarden/bubble.js`, { host: "evil.example" })).status, 403);
  const moved = await get(`${base}/vibegarden`);
  assert.equal(moved.status, 200);
  const html = await get(`${base}/vibegarden/`);
  assert.equal(html.status, 200);
  assert.match(html.body, /<base href="\/vibegarden\/media\/">/);
  assert.match(html.body, /const LIVE = \{"events":"\/vibegarden\/events","media":"\/vibegarden\/media\/","changes":"\/vibegarden\/changes\/","status":"\/vibegarden\/status.json"\}/);
  assert.equal((await get(`${base}/vibegarden/`, { host: "evil.example" })).status, 403);

  const media = `${base}/vibegarden/media/clips`;
  const clip = await get(`${media}/recording.webm`, { headers: { range: "bytes=2-5" } });
  assert.equal(clip.status, 206);
  assert.equal(clip.headers["content-range"], "bytes 2-5/10");
  assert.equal(clip.body, "2345");
  assert.equal((await get(`${media}/private.png`)).status, 404);
  assert.equal((await get(`${media}/recording.webm`, { headers: { range: "bytes=20-" } })).status, 416);

  // A recorded change: its address opens the garden on it, and its one file is served from the output folder
  await mkdir(join(out, "pairs", "pricing-3f9a"), { recursive: true });
  await writeFile(join(out, "pairs", "pricing-3f9a", "pricing-3f9a.vibegarden.json"), '{"version":1}');
  await writeFile(join(out, "pairs", "pricing-3f9a", "pair.json"), '{"private":true}');
  const changePage = await get(`${base}/vibegarden/change/pricing-3f9a`);
  assert.equal(changePage.status, 200);
  assert.match(changePage.body, /const LIVE = \{[^}]*"changes":"\/vibegarden\/changes\/","status":"\/vibegarden\/status.json","change":"pricing-3f9a"\}/);
  const changeData = await get(`${base}/vibegarden/changes/pricing-3f9a.vibegarden.json`);
  assert.equal(changeData.status, 200);
  assert.match(changeData.headers["content-type"], /^application\/json/);
  assert.equal(changeData.body, '{"version":1}');
  assert.equal((await get(`${base}/vibegarden/changes/nope-0000.vibegarden.json`)).status, 404);
  assert.equal((await get(`${base}/vibegarden/pairs/pricing-3f9a/pair.json`)).status, 404, "only the shareable file, never pair.json");
  assert.equal((await get(`${base}/vibegarden/change/pricing-3f9a`, { host: "evil.example" })).status, 403);

  const stream = events(`${base}/vibegarden/events`);
  t.after(() => stream.close());
  const first = await stream.until((e) => e.graph && e.stage === null);
  assert.deepEqual(pagePaths(first.graph), ["/", "/pricing"]);
  await writeFile(join(root, "src/App.tsx"), routes("/", "/pricing", "/settings"));
  const grown = await stream.until((e) => e.graph && pagePaths(e.graph).includes("/settings"));
  assert.deepEqual(pagePaths(grown.graph), ["/", "/pricing", "/settings"]);
  stream.close();

  const outDir = join(root, "dist");
  await viteBuild({ root, configFile: false, logLevel: "silent", plugins: [vibegarden({ out })], build: { outDir } });
  const built = await Promise.all((await readdir(outDir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => readFile(join(e.parentPath, e.name), "utf8")));
  assert.ok(built.length);
  assert.ok(built.every((text) => !/vibegarden/i.test(text)), "nothing of the plugin is in the build");
});

// ---------- Next ----------------------------------------------------------------------------------
test("Vite: vibegarden({ bubble: false }) leaves the app's pages alone", async (t) => {
  const root = await folder(t, APP);
  const out = await folder(t, {});
  const server = await createVite({ root, configFile: false, logLevel: "silent", plugins: [vibegarden({ out, bubble: false })], server: { port: 0, host: "127.0.0.1", strictPort: false } });
  // Closed here, before the folders' cleanup runs, so Vite isn't writing into a folder being removed
  try {
    await server.listen();
    const html = (await get(`http://localhost:${server.httpServer.address().port}/`)).body;
    assert.match(html, /<div id="root">/);
    assert.doesNotMatch(html, /bubble/);
  } finally {
    await server.close();
  }
});

test("Next: the route answers 404 outside development, and only to this machine in it", async (t) => {
  const root = await folder(t, { ...APP, "package.json": { name: "next-app", dependencies: { next: "15" } }, "app/page.tsx": page, "app/pricing/page.tsx": page });
  t.after(async () => { const key = Symbol.for("vibegarden.next.host"); (await globalThis[key])?.close(); delete globalThis[key]; });
  const ask = (path, options = {}, headers = {}) => GET(new Request(`http://localhost:3000${path}`, { headers: { host: "localhost:3000", ...headers } }), { cwd: root, ...options });
  assert.equal((await ask("/vibegarden/", { env: "production" })).status, 404);
  assert.equal((await ask("/vibegarden/", { env: "test" })).status, 404);
  const ok = await ask("/vibegarden/", { env: "development" });
  assert.equal(ok.status, 200);
  assert.match(await ok.text(), /Pricing/);
  assert.equal((await ask("/vibegarden/", { env: "development" }, { host: "evil.example" })).status, 403);
  assert.equal((await ask("/vibegarden/", { env: "development" }, { "x-forwarded-for": "10.0.0.2" })).status, 403);
  assert.equal((await ask("/vibegarden/", { env: "development" }, { "x-forwarded-for": "127.0.0.1" })).status, 200);
  const stream = await ask("/vibegarden/events", { env: "development" });
  assert.equal(stream.headers.get("content-type"), "text/event-stream; charset=utf-8");
  const reader = stream.body.getReader();
  let text = "";
  while (!text.includes('"graph"')) text += new TextDecoder().decode((await reader.read()).value);
  await reader.cancel();
  assert.match(text, /^retry: 2000/);
});

test("Next preview route: any host in development, 404 outside it, and no POST", async (t) => {
  const root = await folder(t, { ...APP, "package.json": { name: "next-preview-app", dependencies: { next: "15" } }, "app/page.tsx": page, "app/pricing/page.tsx": page });
  t.after(async () => { const key = Symbol.for("vibegarden.next.preview-host"); (await globalThis[key])?.close(); delete globalThis[key]; });
  const ask = (env) => NEXT_PREVIEW.GET(new Request("https://abc.replit.dev/vibegarden/", { headers: { host: "abc.replit.dev", "x-forwarded-for": "34.1.2.3" } }), { cwd: root, env });
  assert.equal((await ask("production")).status, 404);
  const ok = await ask("development");
  assert.equal(ok.status, 200);
  assert.match(await ok.text(), /Pricing/);
  assert.equal(NEXT_PREVIEW.POST, undefined);
  assert.equal(NEXT_PREVIEW.HEAD, NEXT_PREVIEW.GET);
});

// ---------- The proxy -----------------------------------------------------------------------------
test("the live garden: pages and websockets pass through to the app; the garden is at /vibegarden; a stopped app gets a plain 502", async (t) => {
  const root = await folder(t, APP);
  const app = createServer((req, res) => { res.writeHead(200, { "content-type": "text/plain" }); res.end(`app saw ${req.url} for ${req.headers.host}`); });
  app.on("upgrade", (req, socket) => {
    socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n");
    socket.on("data", (d) => socket.write(`echo ${d}`));
    socket.on("end", () => socket.destroy());
  });
  await new Promise((done) => app.listen(0, "127.0.0.1", done));
  const appPort = app.address().port;
  const proxy = await startProxy({ dir: root, url: `http://localhost:${appPort}`, port: 0, out: join(root, "..", "out-proxy") });
  t.after(() => proxy.close());

  const through = await get(`${proxy.address}/pricing?x=1`);
  assert.equal(through.status, 200);
  assert.equal(through.body, `app saw /pricing?x=1 for localhost:${appPort}`);
  assert.match((await get(`${proxy.address}/vibegarden/`)).body, /const LIVE =/);
  assert.equal((await get(`${proxy.address}/vibegarden/`, { host: "evil.example" })).status, 403);

  const echoed = await new Promise((done, fail) => {
    const u = new URL(proxy.address);
    const req = request({ host: u.hostname, port: u.port, path: "/hmr", headers: { connection: "Upgrade", upgrade: "websocket" } });
    req.on("upgrade", (res, socket) => { socket.write("ping"); socket.once("data", (d) => { done(`${res.statusCode} ${d}`); socket.destroy(); }); });
    req.on("error", fail);
    req.end();
  });
  assert.equal(echoed, "101 echo ping");

  await new Promise((done) => { app.closeAllConnections(); app.close(done); });
  const down = await get(`${proxy.address}/pricing`);
  assert.equal(down.status, 502);
  assert.match(down.body, new RegExp(`Your app isn't running at :${appPort}`));
  assert.equal((await get(`${proxy.address}/vibegarden/`)).status, 200, "the garden still answers");
});

// ---------- init ----------------------------------------------------------------------------------
// Never a real browser, a real window or this machine's dev servers: each
// test that wants them passes its own
const init = (argv, options = {}) => realInit(argv, { browser: async () => {}, open: async () => assert.fail("init opened a window in a test"), running: async () => null, ...options });
// A copy of vibegarden installed in the app, as a registry install leaves it
const OWN_VERSION = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).version;
const installedAt = (version) => ({ "node_modules/vibegarden/package.json": { name: "vibegarden", version, exports: { "./package.json": "./package.json" } } });
const INSTALLED = installedAt(OWN_VERSION);
test("init adds the plugin to a plain vite.config and the devDependency; a second run changes nothing", async (t) => {
  const config = 'import { defineConfig } from "vite";\nimport react from "@vitejs/plugin-react";\n\nexport default defineConfig({\n  server: { port: 5190 },\n  plugins: [react()],\n});\n';
  const root = await folder(t, { ...APP, ...INSTALLED, "vite.config.ts": config, "package.json": { name: "a", devDependencies: { vite: "6" } } });
  const said = [];
  const first = await init([], { cwd: root, say: (l) => said.push(l) });
  assert.deepEqual(first.changed, ["package.json", "vite.config.ts", "AGENTS.md", "CLAUDE.md", ".claude/settings.json"].map((name) => join(root, name)));
  assert.equal(await readFile(join(root, "vite.config.ts"), "utf8"), 'import { defineConfig } from "vite";\nimport react from "@vitejs/plugin-react";\nimport vibegarden from "vibegarden/vite";\n\nexport default defineConfig({\n  server: { port: 5190 },\n  plugins: [react(), vibegarden()],\n});\n');
  const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.deepEqual(JSON.parse(await readFile(join(root, "package.json"), "utf8")).devDependencies, { vibegarden: `^${version}`, vite: "6" }, "init adds the version it is");
  assert.deepEqual(said.slice(-2), ["Open http://localhost:5190/vibegarden/ while your dev server runs.", "Then ask your coding agent for a change: it ends with a See it address that shows the change before and after."]);
  said.length = 0;
  const again = await init([], { cwd: root, say: (l) => said.push(l) });
  assert.deepEqual(again.changed, []);
  assert.ok(said.includes("Vibegarden is already set up here. Changed nothing."));
});

test("init gets the recording browser ready after its edits, never with --preview, and a failure there never fails it", async (t) => {
  const config = 'import react from "@vitejs/plugin-react";\nexport default { plugins: [react()] };\n';
  const files = { ...INSTALLED, "vite.config.ts": config, "package.json": { name: "br", devDependencies: { vite: "6" } } };
  const root = await folder(t, files), said = [], calls = [];
  const browser = async ({ say }) => { calls.push(said.length); say("Installing Chromium for the browser run (once)…"); };
  const first = await init([], { cwd: root, say: (l) => said.push(l), browser });
  assert.equal(calls.length, 1);
  assert.ok(said.slice(0, calls[0]).includes("Added the Vibegarden plugin to vite.config.ts"), "after the edits");
  assert.ok(said.indexOf("Installing Chromium for the browser run (once)…") < said.findIndex((l) => l.startsWith("Open ")), "before the last lines");
  assert.equal(first.changed.length, 5);

  // Run again: nothing to change, and the browser is checked again (quick once installed)
  await init([], { cwd: root, say: () => {}, browser });
  assert.equal(calls.length, 2);

  const preview = await folder(t, files);
  await init(["--preview"], { cwd: preview, say: () => {}, browser: () => assert.fail("no browser for a builder's preview") });

  const failing = await folder(t, files);
  said.length = 0;
  const result = await init([], { cwd: failing, say: (l) => said.push(l), browser: async () => { throw new Error("Couldn't install Chromium: the installer exited with 1.\n  network down"); } });
  assert.equal(result.changed.length, 5, "the setup stands");
  assert.ok(said.includes("Couldn't get the browser ready: Couldn't install Chromium: the installer exited with 1. The first recording will try again."), said.join("\n"));
  assert.equal(said.at(-1), "Then ask your coding agent for a change: it ends with a See it address that shows the change before and after.");
});

test("init opens a running Vite app for the bubble, or says to start it; --no-open keeps it closed; Next keeps its lines", async (t) => {
  const config = 'import react from "@vitejs/plugin-react";\nexport default { server: { port: 5210 }, plugins: [react()] };\n';
  const files = { ...INSTALLED, "vite.config.ts": config, "package.json": { name: "op", devDependencies: { vite: "6" } } };
  const app = new URL("http://localhost:5210/");
  const root = await folder(t, files), said = [], opened = [];
  await init([], { cwd: root, say: (l) => said.push(l), running: async (dir) => { assert.equal(dir, root); return app; }, open: async (url) => { opened.push(url); return true; } });
  assert.deepEqual(opened, ["http://localhost:5210/"]);
  assert.deepEqual(said.slice(-3), ["Opened your app: the Vibegarden bubble is in its bottom right corner.", "Open http://localhost:5210/vibegarden/ while your dev server runs.", "Then ask your coding agent for a change: it ends with a See it address that shows the change before and after."]);

  // No terminal to open it from (an agent ran init): the address instead
  said.length = 0;
  await init([], { cwd: root, say: (l) => said.push(l), running: async () => app, open: async () => false });
  assert.ok(said.includes("Your app is at http://localhost:5210/: the Vibegarden bubble is in its bottom right corner."), said.join("\n"));

  said.length = 0;
  await init(["--no-open"], { cwd: root, say: (l) => said.push(l), running: async () => app });
  assert.ok(said.includes("Your app is at http://localhost:5210/: the Vibegarden bubble is in its bottom right corner."));

  said.length = 0;
  await init([], { cwd: root, say: (l) => said.push(l) });
  assert.ok(said.includes("Start your dev server: the Vibegarden bubble is in the bottom right corner of your app."));

  await init(["--preview"], { cwd: await folder(t, files), say: () => {}, running: () => assert.fail("a builder's preview isn't looked for") });
  const next = await folder(t, { ...INSTALLED, "package.json": { name: "nx", dependencies: { next: "15" } }, "src/app/page.tsx": page });
  said.length = 0;
  await init([], { cwd: next, say: (l) => said.push(l), running: () => assert.fail("the bubble is Vite only") });
  assert.ok(said.includes("Start Next.js on loopback with next dev --hostname 127.0.0.1."));
});

test("init leaves an unusual vite.config alone and prints the lines; Next gets a route file; other apps are pointed at a bare vibegarden", async (t) => {
  const odd = 'import { defineConfig } from "vite";\nimport { plugins } from "./plugins";\nexport default defineConfig({ plugins: plugins() });\n';
  const vite = await folder(t, { "vite.config.ts": odd, "package.json": { name: "b", devDependencies: { vite: "6" } } });
  const said = [];
  assert.deepEqual((await init([], { cwd: vite, say: (l) => said.push(l) })).changed, []);
  assert.equal(await readFile(join(vite, "vite.config.ts"), "utf8"), odd);
  assert.match(said.join("\n"), /Couldn't change vite\.config\.ts safely: its plugins aren't a plain list\. Changed nothing\./);
  assert.ok(!JSON.parse(await readFile(join(vite, "package.json"), "utf8")).devDependencies.vibegarden, "nothing at all is changed");

  const next = await folder(t, { ...INSTALLED, "package.json": { name: "c", dependencies: { next: "15" } }, "tsconfig.json": {}, "src/app/page.tsx": page });
  await init([], { cwd: next, say: () => {} });
  const route = await readFile(join(next, "src/app/vibegarden/[[...path]]/route.ts"), "utf8");
  assert.match(route, /export async function GET\(request: Request\)/);
  assert.ok(route.indexOf('status: 404') < route.indexOf('import("vibegarden/next")'));
  assert.match(await readFile(join(next, "next.config.mjs"), "utf8"), /serverExternalPackages: \["vibegarden"\]/);
  assert.deepEqual((await init([], { cwd: next, say: () => {} })).changed, []);

  const plain = await folder(t, { "package.json": { name: "d", devDependencies: { webpack: "5" } } });
  said.length = 0;
  await init([], { cwd: plain, say: (l) => said.push(l) });
  assert.match(said.join("\n"), /Run `vibegarden` beside your dev server instead: it keeps the garden live\./);
});

test("init leaves a note for the coding agent in AGENTS.md and points Claude Code at it; never with --preview", async (t) => {
  const config = 'import react from "@vitejs/plugin-react";\nexport default { plugins: [react()] };\n';
  const files = { ...INSTALLED, "vite.config.ts": config, "package.json": { name: "n", devDependencies: { vite: "6" } } };
  const text = (root, name) => readFile(join(root, name), "utf8").catch(() => null);

  // Neither file: AGENTS.md holds the note, CLAUDE.md imports it
  const bare = await folder(t, files), said = [];
  await init([], { cwd: bare, say: (l) => said.push(l) });
  assert.equal(await text(bare, "AGENTS.md"), `${AGENT_NOTE}\n`);
  assert.equal(await text(bare, "CLAUDE.md"), "@AGENTS.md\n");
  assert.ok(said.includes("Wrote a note for your coding agent in AGENTS.md: it records every change before and after"));
  assert.ok(said.includes("Wrote CLAUDE.md, which points Claude Code at AGENTS.md"));
  for (const part of ["npx vibegarden before <test id>", "npx vibegarden after", "npx vibegarden after --again", "`See it:` address", ".vibegarden/tests.generated.json", "node_modules/vibegarden/skills/vibegarden/tests.md"]) assert.ok(AGENT_NOTE.includes(part), part);

  // Their own files keep every word; a CLAUDE.md that imports AGENTS.md is left alone
  const own = await folder(t, { ...files, "AGENTS.md": "# Our rules\n\nUse tabs.\n", "CLAUDE.md": "Read this first.\n\n@AGENTS.md\n" });
  said.length = 0;
  const first = await init([], { cwd: own, say: (l) => said.push(l) });
  assert.equal(await text(own, "AGENTS.md"), `# Our rules\n\nUse tabs.\n\n${AGENT_NOTE}\n`);
  assert.equal(await text(own, "CLAUDE.md"), "Read this first.\n\n@AGENTS.md\n");
  assert.ok(said.includes("Added a note for your coding agent to AGENTS.md: it records every change before and after"));
  assert.ok(!first.changed.includes(join(own, "CLAUDE.md")));

  // A CLAUDE.md that stands alone gets the note too
  const alone = await folder(t, { ...files, "CLAUDE.md": "# Claude rules\n" });
  said.length = 0;
  await init([], { cwd: alone, say: (l) => said.push(l) });
  assert.equal(await text(alone, "CLAUDE.md"), `# Claude rules\n\n${AGENT_NOTE}\n`);
  assert.ok(said.includes("Added the same note to CLAUDE.md"));

  // An older note is replaced where it stands, and text around it stays
  const older = await folder(t, { ...files, "AGENTS.md": "# Top\n\n<!-- vibegarden:start -->\nold words\n<!-- vibegarden:end -->\n\n## After\n", "CLAUDE.md": "@AGENTS.md\n" });
  said.length = 0;
  await init([], { cwd: older, say: (l) => said.push(l) });
  assert.equal(await text(older, "AGENTS.md"), `# Top\n\n${AGENT_NOTE}\n\n## After\n`);
  assert.ok(said.includes("Updated the note for your coding agent in AGENTS.md: it records every change before and after"));
  assert.deepEqual((await init([], { cwd: older, say: () => {} })).changed, [], "a second run changes nothing");
  assert.equal(withAgentNote(`${AGENT_NOTE}\n`), null);

  // A builder's agent can't run commands: no note
  const preview = await folder(t, files);
  await init(["--preview"], { cwd: preview, say: () => {} });
  assert.equal(await text(preview, "AGENTS.md"), null);
  assert.equal(await text(preview, "CLAUDE.md"), null);
});

test("init writes Claude Code hooks into .claude/settings.json, beside the person's own; a second run changes nothing; never with --preview", async (t) => {
  const config = 'import react from "@vitejs/plugin-react";\nexport default { plugins: [react()] };\n';
  const files = { ".git/HEAD": "ref: refs/heads/main\n", ...INSTALLED, "vite.config.ts": config, "package.json": { name: "k", devDependencies: { vite: "6" } } };
  const settings = (root) => readFile(join(root, ".claude", "settings.json"), "utf8").catch(() => null);
  const command = (event) => `node "\${CLAUDE_PROJECT_DIR}/node_modules/vibegarden/bin/hook.mjs" ${event}`;

  // No settings file: written with the three hooks
  const bare = await folder(t, files), said = [];
  await init([], { cwd: bare, say: (l) => said.push(l) });
  const written = JSON.parse(await settings(bare));
  assert.deepEqual(written, { hooks: {
    UserPromptSubmit: [{ hooks: [{ type: "command", command: command("prompt"), timeout: 10 }] }],
    PreToolUse: [
      { matcher: "Edit|Write|MultiEdit", hooks: [{ type: "command", command: command("edit"), timeout: 10 }] },
      { matcher: "Bash", hooks: [{ type: "command", if: "Bash(npx vibegarden *)", command: command("bash"), timeout: 10 }] },
    ],
    Stop: [{ hooks: [{ type: "command", command: command("stop"), timeout: 30 }] }],
  } });
  assert.ok(!("permissions" in written), "no permission rule: the bash hook approves the recording commands only");
  assert.ok(said.includes("Added Claude Code hooks to .claude/settings.json: they hold your agent to recording every change, and let it record without asking you each time"));
  assert.deepEqual((await init([], { cwd: bare, say: () => {} })).changed, [], "a second run changes nothing");

  // Their own settings and hooks stay as they were, in their indent
  const theirs = { permissions: { allow: ["Bash(npm test)"] }, hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "./guard.sh" }] }], Stop: [{ hooks: [{ type: "command", command: "say done" }] }] } };
  const own = await folder(t, { ...files, ".claude/settings.json": JSON.stringify(theirs, null, "\t") + "\n" });
  await init([], { cwd: own, say: () => {} });
  const merged = await settings(own);
  assert.match(merged, /^\{\n\t"permissions"/, "their indent is kept");
  const parsed = JSON.parse(merged);
  assert.deepEqual(parsed.permissions, theirs.permissions);
  assert.deepEqual(parsed.hooks.PreToolUse.map((g) => g.hooks[0].command), ["./guard.sh", command("edit"), command("bash")]);
  assert.deepEqual(parsed.hooks.Stop.map((g) => g.hooks[0].command), ["say done", command("stop")]);

  // An older Vibegarden entry is replaced where it stands, never doubled
  const older = structuredClone(parsed);
  older.hooks.Stop = [{ hooks: [{ type: "command", command: `node old/${HOOK_MARK} stop`, timeout: 5 }] }, { hooks: [{ type: "command", command: "say done" }] }];
  const updatedDir = await folder(t, { ...files, ".claude/settings.json": JSON.stringify(older, null, 2) + "\n" });
  said.length = 0;
  await init([], { cwd: updatedDir, say: (l) => said.push(l) });
  const updated = JSON.parse(await settings(updatedDir));
  assert.deepEqual(updated.hooks.Stop.map((g) => g.hooks[0].command), [command("stop"), "say done"]);
  assert.equal(updated.hooks.PreToolUse.filter((g) => g.hooks[0].command.includes(HOOK_MARK)).length, 2);
  assert.ok(said.includes("Updated the Claude Code hooks in .claude/settings.json"));

  // The three hooks the last version wrote gain the fourth in place
  const three = { hooks: {
    UserPromptSubmit: [{ hooks: [{ type: "command", command: command("prompt"), timeout: 10 }] }],
    PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "./guard.sh" }] }, { matcher: "Edit|Write|MultiEdit", hooks: [{ type: "command", command: command("edit"), timeout: 10 }] }, { matcher: "Read", hooks: [{ type: "command", command: "./log.sh" }] }],
    Stop: [{ hooks: [{ type: "command", command: command("stop"), timeout: 30 }] }],
  } };
  const lastRound = await folder(t, { ...files, ".claude/settings.json": JSON.stringify(three, null, 2) + "\n" });
  said.length = 0;
  await init([], { cwd: lastRound, say: (l) => said.push(l) });
  const four = JSON.parse(await settings(lastRound));
  assert.deepEqual(four.hooks.PreToolUse.map((g) => g.hooks[0].command), ["./guard.sh", command("edit"), command("bash"), "./log.sh"]);
  assert.equal(Object.values(four.hooks).flat().filter((g) => g.hooks[0].command.includes(HOOK_MARK)).length, 4);
  assert.ok(said.includes("Updated the Claude Code hooks in .claude/settings.json"));

  // A file it can't read safely is left byte for byte, and the rest goes ahead
  for (const [text, reason] of [["{ // comments\n}\n", "it isn't plain JSON"], ['{ "hooks": { "Stop": "say done" } }\n', "its hooks aren't in the usual shape"]]) {
    const broken = await folder(t, { ...files, ".claude/settings.json": text });
    said.length = 0;
    await init([], { cwd: broken, say: (l) => said.push(l) });
    assert.equal(await settings(broken), text);
    assert.ok(said.includes(`Couldn't change .claude/settings.json safely: ${reason}. Left it alone.`), said.join("\n"));
    assert.match(await readFile(join(broken, "vite.config.ts"), "utf8"), /vibegarden\(\)/);
  }

  // A builder's agent can't run commands: no hooks
  const preview = await folder(t, files);
  await init(["--preview"], { cwd: preview, say: () => {} });
  assert.equal(await settings(preview), null);

  // An app inside a repository: the settings at the root, the app named
  const repo = await folder(t, { ".git/HEAD": "ref: refs/heads/main\n", "package.json": { name: "root", private: true } });
  const app = join(repo, "apps", "web");
  for (const [name, body] of Object.entries(files).filter(([name]) => !name.startsWith(".git/"))) {
    await mkdir(dirname(join(app, name)), { recursive: true });
    await writeFile(join(app, name), typeof body === "string" ? body : JSON.stringify(body));
  }
  await init([], { cwd: app, say: () => {} });
  const nested = JSON.parse(await settings(repo));
  assert.equal(nested.hooks.Stop[0].hooks[0].command, `node "\${CLAUDE_PROJECT_DIR}/apps/web/node_modules/vibegarden/bin/hook.mjs" stop --app apps/web`);
  assert.deepEqual(claudeHooks("x/" + HOOK_MARK, "my app").Stop[0].hooks[0].command, `node "\${CLAUDE_PROJECT_DIR}/x/${HOOK_MARK}" stop --app "my app"`);
  assert.deepEqual(withClaudeHooks(JSON.stringify(nested, null, 2) + "\n", { script: `apps/web/${HOOK_MARK}`, app: "apps/web" }), { unchanged: true });
});

test("init changes nothing until the app can load vibegarden, and a linked copy stays out of package.json", async (t) => {
  const config = 'import react from "@vitejs/plugin-react";\nexport default { plugins: [react()] };\n';
  const files = { "vite.config.ts": config, "package.json": { name: "e", devDependencies: { vite: "6" } } };
  const missing = await folder(t, files);
  const said = [];
  const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  const result = await init([], { cwd: missing, say: (l) => said.push(l), ask: null, run: () => assert.fail("nothing runs without --yes") });
  assert.deepEqual(result.changed, []);
  assert.equal(result.missing, true);
  assert.equal(await readFile(join(missing, "vite.config.ts"), "utf8"), config, "a config importing a missing package would stop the dev server");
  assert.deepEqual(said, [
    `To put /vibegarden in ., init will run npm install --save-dev vibegarden@^${version}, then change vite.config.ts, AGENTS.md, CLAUDE.md and .claude/settings.json.`,
    "Changed nothing: a config that imports vibegarden before it is installed would stop your dev server.\n" +
      `Run vibegarden init --yes to go ahead, or run npm install --save-dev vibegarden@^${version} yourself and then vibegarden init.`,
  ]);
  said.length = 0;
  assert.deepEqual((await init([], { cwd: missing, say: (l) => said.push(l), ask: async () => false, run: () => assert.fail("declined") })).changed, []);

  // Linked from this checkout, as npm link leaves it
  const linked = await folder(t, files);
  await mkdir(join(linked, "node_modules"), { recursive: true });
  await symlink(fileURLToPath(new URL("..", import.meta.url)), join(linked, "node_modules", "vibegarden"), "dir");
  assert.equal(vibegardenIn(linked), "linked");
  const done = await init([], { cwd: linked, say: () => {} });
  assert.deepEqual(done.changed, ["vite.config.ts", "AGENTS.md", "CLAUDE.md", ".claude/settings.json"].map((name) => join(linked, name)));
  assert.match(await readFile(join(linked, "vite.config.ts"), "utf8"), /plugins: \[react\(\), vibegarden\(\)\]/);
  assert.equal(JSON.parse(await readFile(join(linked, "package.json"), "utf8")).devDependencies.vibegarden, undefined, "an unpublished version in package.json would break the next install");
});

// Stands in for a package manager: installs vibegarden as a registry would
// and records the devDependency the way npm, pnpm, yarn and bun all do
function fakeInstall(calls, { code = 0, tail = "", version = OWN_VERSION } = {}) {
  return async (command, args, { cwd }) => {
    calls.push([command, ...args, cwd]);
    if (code !== 0) return { code, tail };
    await mkdir(join(cwd, "node_modules", "vibegarden"), { recursive: true });
    await writeFile(join(cwd, "node_modules", "vibegarden", "package.json"), JSON.stringify(installedAt(version)["node_modules/vibegarden/package.json"]));
    const pkg = JSON.parse(await readFile(join(cwd, "package.json"), "utf8"));
    pkg.devDependencies = { ...pkg.devDependencies, vibegarden: args.at(-1).split("@").at(-1) };
    await writeFile(join(cwd, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
    return { code: 0, tail: "" };
  };
}

test("init --yes, or Enter at a terminal, installs vibegarden with the app's package manager, then edits", async (t) => {
  const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  const config = 'import react from "@vitejs/plugin-react";\nexport default { plugins: [react()] };\n';
  const files = { ...APP, "vite.config.ts": config, "package.json": { name: "f", devDependencies: { vite: "6" } } };

  const npm = await folder(t, files), calls = [], said = [];
  const result = await init(["--yes"], { cwd: npm, say: (l) => said.push(l), ask: null, run: fakeInstall(calls) });
  assert.deepEqual(calls, [["npm", "install", "--save-dev", `vibegarden@^${version}`, npm]]);
  assert.deepEqual(result.changed, ["package.json", "vite.config.ts", "AGENTS.md", "CLAUDE.md", ".claude/settings.json"].map((name) => join(npm, name)));
  assert.match(await readFile(join(npm, "vite.config.ts"), "utf8"), /plugins: \[react\(\), vibegarden\(\)\]/);
  assert.equal(JSON.parse(await readFile(join(npm, "package.json"), "utf8")).devDependencies.vibegarden, `^${version}`);
  assert.deepEqual(said.slice(1, 4), ["Installing vibegarden with npm…", "Installed vibegarden in .", "Added the Vibegarden plugin to vite.config.ts"]);
  assert.deepEqual((await init([], { cwd: npm, say: () => {}, ask: null, run: () => assert.fail("installed already") })).changed, []);

  // A pnpm workspace keeps its lockfile at the root; Enter at a terminal goes ahead
  const root = await folder(t, { ".git/HEAD": "ref: refs/heads/main\n", "pnpm-lock.yaml": "lockfileVersion: '9.0'\n", "package.json": { name: "root", private: true } });
  const app = join(root, "apps", "web");
  for (const [name, body] of Object.entries(files).filter(([name]) => !name.startsWith(".git/"))) {
    await mkdir(dirname(join(app, name)), { recursive: true });
    await writeFile(join(app, name), typeof body === "string" ? body : JSON.stringify(body));
  }
  const asked = [], pnpm = [];
  await init([], { cwd: app, say: () => {}, ask: async (prompt) => { asked.push(prompt); return true; }, run: fakeInstall(pnpm) });
  assert.deepEqual(asked, ["Press Enter to go ahead, or Ctrl-C to stop. "]);
  assert.deepEqual(pnpm[0].slice(0, 3), ["pnpm", "add", "--save-dev"]);
  assert.equal(await packageManager(await folder(t, { "package.json": { name: "g", packageManager: "yarn@4.5.0" }, "package-lock.json": {} })), "yarn", "packageManager wins over a lockfile");
  assert.equal(await packageManager(await folder(t, { "package.json": { name: "h" }, "bun.lock": "{}" })), "bun");
  // An app builder's export carries bun's lockfile and npm's
  const builder = { "package.json": { name: "b" }, "bun.lockb": "", "package-lock.json": {} };
  assert.equal(await packageManager(await folder(t, builder), { has: () => false }), "bun", "the first, when this machine has neither");
  assert.equal(await packageManager(await folder(t, builder), { has: (m) => m === "npm" }), "npm", "the one this machine has");
  assert.equal(await packageManager(await folder(t, { ...builder, "node_modules/.package-lock.json": {} }), { has: () => true }), "npm", "the one that installed node_modules");
  assert.equal(await packageManager(await folder(t, { "package.json": { name: "c" }, "bun.lock": "{}" }), { has: () => false }), "bun", "one lockfile keeps its manager");
  assert.deepEqual(installCommand("yarn", "1.2.3"), ["yarn", "add", "--dev", "vibegarden@^1.2.3"]);

  // A failed install leaves the config alone and says why
  const failing = await folder(t, files);
  await assert.rejects(init(["--yes"], { cwd: failing, say: () => {}, ask: null, run: fakeInstall([], { code: 1, tail: "npm error code E404\n" }) }),
    new RegExp(`npm install --save-dev vibegarden@\\^${version.replaceAll(".", "\\.")} exited with 1\\. Changed nothing else\\.\\n  npm error code E404`));
  assert.equal(await readFile(join(failing, "vite.config.ts"), "utf8"), config);
});

test("init updates an older vibegarden in the app before it writes hooks that need this version; never downgrades or touches a linked copy", async (t) => {
  const config = 'import react from "@vitejs/plugin-react";\nimport vibegarden from "vibegarden/vite";\nexport default { plugins: [react(), vibegarden()] };\n';
  const files = { ".git/HEAD": "ref: refs/heads/main\n", "package-lock.json": "{}", ...installedAt("0.0.9"), "vite.config.ts": config, "package.json": { name: "up", devDependencies: { vibegarden: "^0.0.9", vite: "6" } } };
  // Without a terminal or --yes: says what it would do, changes nothing
  const app = await folder(t, files), said = [];
  const declined = await init([], { cwd: app, say: (l) => said.push(l), ask: null, run: () => assert.fail("nothing runs without --yes") });
  assert.deepEqual([declined.changed, declined.outdated], [[], true]);
  assert.equal(said[0], `. has vibegarden 0.0.9. To update it, init will run npm install --save-dev vibegarden@^${OWN_VERSION}, then change AGENTS.md, CLAUDE.md and .claude/settings.json.`);
  assert.equal(said[1], `Changed nothing: what init writes needs vibegarden ${OWN_VERSION} in the app.\nRun vibegarden init --yes to go ahead, or run npm install --save-dev vibegarden@^${OWN_VERSION} yourself and then vibegarden init.`);
  assert.equal(await readFile(join(app, ".claude", "settings.json"), "utf8").catch(() => null), null, "no hooks pointing at a script the app doesn't have");

  // --yes: updated first, then the files
  said.length = 0;
  const calls = [];
  const result = await init(["--yes"], { cwd: app, say: (l) => said.push(l), ask: null, run: fakeInstall(calls) });
  assert.deepEqual(calls, [["npm", "install", "--save-dev", `vibegarden@^${OWN_VERSION}`, app]]);
  assert.deepEqual(said.slice(1, 3), ["Updating vibegarden with npm…", `Updated vibegarden in . to ${OWN_VERSION}`]);
  assert.ok(result.changed.includes(join(app, ".claude", "settings.json")));
  assert.equal(JSON.parse(await readFile(join(app, "package.json"), "utf8")).devDependencies.vibegarden, `^${OWN_VERSION}`);
  assert.deepEqual((await init([], { cwd: app, say: () => {}, ask: null, run: () => assert.fail("up to date now") })).changed, []);

  // An install that leaves the old version says so, and writes nothing
  const stuck = await folder(t, files);
  await assert.rejects(init(["--yes"], { cwd: stuck, say: () => {}, ask: null, run: fakeInstall([], { version: "0.0.9" }) }), /still has vibegarden 0\.0\.9\. Changed nothing else\.$/);
  assert.equal(await readFile(join(stuck, ".claude", "settings.json"), "utf8").catch(() => null), null);

  for (const [a, b, want] of [["0.3.0", "0.4.0", true], ["0.10.0", "0.9.0", false], ["0.4.0", "0.4.0", false], ["0.3.9", "0.4.0", true], ["1.0.0", "0.99.0", false]]) assert.equal(olderVersion(a, b), want, `${a} < ${b}`);
  // A newer copy than this init is left alone
  const newer = await folder(t, { ...files, ...installedAt("99.0.0") });
  await init([], { cwd: newer, say: () => {}, ask: null, run: () => assert.fail("never a downgrade") });
  assert.ok(await readFile(join(newer, ".claude", "settings.json"), "utf8"));
});

test("the vite.config edit: empty lists, trailing commas, configs without imports", () => {
  assert.equal(withVitePlugin("export default { plugins: [] };\n", "vite.config.js").text, 'import vibegarden from "vibegarden/vite";\nexport default { plugins: [vibegarden()] };\n');
  assert.equal(withVitePlugin('import a from "a";\nexport default { plugins: [\n  a(),\n] };\n', "vite.config.mjs").text, 'import a from "a";\nimport vibegarden from "vibegarden/vite";\nexport default { plugins: [\n  a(), vibegarden(),\n] };\n');
  assert.deepEqual(withVitePlugin('module.exports = { plugins: [require("a")()] };\n', "vite.config.js"), { reason: "it uses require" });
  const nested = withVitePlugin("export default { plugins: [a()], build: { rollupOptions: { plugins: [b()] } } };", "vite.config.js");
  assert.match(nested.text, /plugins: \[a\(\), vibegarden\(\)\].*plugins: \[b\(\)\]/);
  assert.deepEqual(withVitePlugin("const unrelated = { plugins: [] }; export default {};", "vite.config.js"), { reason: "it needs one plugins list" });
});

test("init: npm stopping on the app's own peer conflict is tried once more with --legacy-peer-deps", async (t) => {
  const root = await folder(t, { "package.json": { name: "builder", devDependencies: { vite: "6" } }, "package-lock.json": {}, "vite.config.js": "export default { plugins: [] };\n" });
  const calls = [], said = [];
  const succeed = fakeInstall(calls);
  let first = true;
  const run = async (command, args, options) => {
    if (first) { first = false; calls.push([command, ...args, options.cwd]); return { code: 1, tail: "npm error For a full report see:\nnpm error /Users/x/.npm/_logs/2026-12-11T09_32_29_911Z-eresolve-report.txt\n" }; }
    return succeed(command, args, options);
  };
  await init(["--yes", "--no-open"], { cwd: root, say: (l) => said.push(l), ask: null, run, browser: async () => {} });
  assert.deepEqual(calls.map((c) => c.slice(0, -1)), [["npm", "install", "--save-dev", `vibegarden@^${OWN_VERSION}`], ["npm", "install", "--save-dev", "--legacy-peer-deps", `vibegarden@^${OWN_VERSION}`]]);
  assert.ok(said.includes("npm stopped on a conflict between the app's own packages. Trying again with --legacy-peer-deps, which leaves their versions as they are…"));
  assert.match(await readFile(join(root, "vite.config.js"), "utf8"), /vibegarden\(\)/);
  // Any other failure isn't tried again
  const other = await folder(t, { "package.json": { name: "b2" }, "package-lock.json": {}, "vite.config.js": "export default { plugins: [] };\n" });
  const once = [];
  await assert.rejects(init(["--yes", "--no-open"], { cwd: other, say: () => {}, ask: null, run: fakeInstall(once, { code: 1, tail: "npm error code E404" }), browser: async () => {} }), /exited with 1/);
  assert.equal(once.length, 1);
});

test("the vite.config edit: a config made by a function, as Lovable's template writes it", () => {
  const lovable = [
    'import { defineConfig } from "vite";',
    'import react from "@vitejs/plugin-react-swc";',
    'import path from "path";',
    'import { componentTagger } from "lovable-tagger";',
    "",
    "export default defineConfig(({ mode }) => ({",
    '  server: { host: "::", port: 8080 },',
    '  plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),',
    '  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },',
    "}));",
    "",
  ].join("\n");
  const edited = withVitePlugin(lovable, "vite.config.ts").text;
  assert.match(edited, /import \{ componentTagger \} from "lovable-tagger";\nimport vibegarden from "vibegarden\/vite";\n/);
  assert.match(edited, /plugins: \[react\(\), mode === "development" && componentTagger\(\), vibegarden\(\)\]\.filter\(Boolean\),/);
  assert.deepEqual(withVitePlugin(edited, "vite.config.ts"), { unchanged: true });
  // A function whose one statement returns the config
  assert.match(withVitePlugin("export default defineConfig(() => { return { plugins: [a()] }; });", "vite.config.js").text, /plugins: \[a\(\), vibegarden\(\)\]/);
  // One that works the config out first is left to the person
  assert.deepEqual(withVitePlugin("export default defineConfig(() => { const p = [a()]; return { plugins: p }; });", "vite.config.js"), { reason: "its exported config isn't a plain object" });
});

test("init --preview: the plugin's preview mode, switched both ways by init; Next gets the preview route", async (t) => {
  const config = 'import react from "@vitejs/plugin-react";\nexport default { plugins: [react()] };\n';
  const root = await folder(t, { ...INSTALLED, "vite.config.ts": config, "package.json": { name: "p", devDependencies: { vite: "6" } } });
  const said = [];
  const viteText = () => readFile(join(root, "vite.config.ts"), "utf8");
  const first = await init(["--preview"], { cwd: root, say: (l) => said.push(l) });
  assert.equal(first.address, null);
  assert.match(await viteText(), /plugins: \[react\(\), vibegarden\(\{ preview: true \}\)\]/);
  assert.match(said.join("\n"), /open \/vibegarden in your builder's preview\. Anyone with the preview link can see it\./);
  assert.deepEqual((await init(["--preview"], { cwd: root, say: () => {} })).changed, []);
  await init([], { cwd: root, say: () => {} });
  assert.match(await viteText(), /plugins: \[react\(\), vibegarden\(\)\]/);
  await init(["--preview", "."], { cwd: root, say: () => {} });
  assert.match(await viteText(), /vibegarden\(\{ preview: true \}\)/);
  await assert.rejects(init(["--previews"], { cwd: root, say: () => {} }), /unknown argument --previews/);

  const next = await folder(t, { ...INSTALLED, "package.json": { name: "q", dependencies: { next: "15" } }, "tsconfig.json": {}, "app/page.tsx": page });
  const routeText = () => readFile(join(next, "app/vibegarden/[[...path]]/route.ts"), "utf8");
  await init(["--preview"], { cwd: next, say: () => {} });
  assert.match(await routeText(), /import\("vibegarden\/next\/preview"\)/);
  assert.doesNotMatch(await routeText(), /POST/);
  await init([], { cwd: next, say: () => {} });
  assert.match(await routeText(), /import\("vibegarden\/next"\)[\s\S]*export const POST = GET;/);
});
