// No background pictures here: pictures.test.mjs covers them
process.env.VIBEGARDEN_PICTURES ??= "0";
import { execFileSync } from "node:child_process";
import { instruction } from "../src/agent-instruction.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, readdir, readFile, writeFile, symlink } from "node:fs/promises";
import { createServer, request } from "node:http";
import { dirname, join } from "node:path";
import { createServer as createVite, build as viteBuild } from "vite";
import { createHost, gardenId, isLoopbackAddress, isLoopbackHost, PREVIEW_NOTICE } from "../src/host/core.mjs";
import { createMend, MEND_HEADER } from "../src/host/mend.mjs";
import { TAKE_HEADER } from "../src/host/take.mjs";
import { SEEN_HEADER } from "../src/host/seen.mjs";
import { createGarden } from "../src/garden.mjs";
import { buildGraph } from "../src/graph.mjs";
import { savedRoles, SIGNIN_CANCELLED, SIGNIN_CLOSED } from "../src/signin.mjs";
import { rm, stat } from "node:fs/promises";
import { basename } from "node:path";
import vibegarden from "../src/host/vite.mjs";
import { GET } from "../src/host/next.mjs";
import * as NEXT_PREVIEW from "../src/host/next-preview.mjs";
import { MISSES, SILENT, asked, startProxy } from "../src/host/proxy.mjs";
import { BUBBLE_TAG, injectBubble, passBubble, withBubble } from "../src/host/inject.mjs";
import { gzipSync } from "node:zlib";
import { init as realInit, heldBuilds, installCommand, readsAsBefore, DOCUMENT_BUBBLE, NEXT_BUBBLE_IMPORT, nextBubbleElement, SHOTS_RULE, claudeHooks, nextDocument, olderVersion, packageManager, vibegardenIn, withNextBubble, withNextExternal, withVitePlugin } from "../src/init.mjs";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { putFiles, tempFolder, tempHome } from "./fixtures/folder.mjs";
import { oldShape } from "./fixtures/old-shape.mjs";

// ---------- Helpers -------------------------------------------------------------------------------
const folder = (t, files) => tempFolder(t, "host", files);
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
const pagePaths = (graph) => [...new Set(oldShape(graph).nodes.filter((n) => n.type === "page").map((n) => n.path))].sort();

// ---------- Only this machine ---------------------------------------------------------------------
test("only loopback addresses and localhost names are answered", () => {
  for (const host of ["localhost", "localhost:5173", "127.0.0.1:3000", "[::1]:5173", "LOCALHOST"]) assert.ok(isLoopbackHost(host), host);
  for (const host of ["evil.example", "evil.example:5173", "192.168.1.4:5173", "localhost.evil.example", "", undefined]) assert.ok(!isLoopbackHost(host), host);
  for (const a of ["127.0.0.1", "::1", "::ffff:127.0.0.1", "127.0.0.2"]) assert.ok(isLoopbackAddress(a), a);
  for (const a of ["10.0.0.2", "::ffff:192.168.1.4", "", undefined]) assert.ok(!isLoopbackAddress(a), a);
});

test("the host hears the app's files by where they are in the app, whatever its own folder is called", async (t) => {
  const page = "export default function P() { return null; }\n";
  // An app inside a folder called build: the folder's name has no say
  const outer = await folder(t, {});
  const root = join(outer, "build", "myapp");
  await putFiles(root, { "package.json": { name: "a", dependencies: { next: "15" } }, "app/page.tsx": page });
  const host = createHost({ repo: root, out: join(outer, "out-heard"), batchMs: 10 });
  t.after(() => host.close());
  await host.garden.start();
  const pages = () => oldShape(host.garden.graph).nodes.filter((n) => n.type === "page").map((n) => n.path).sort();
  const heard = async (file) => {
    await putFiles(root, { [file]: page });
    host.changed(join(root, file));
    for (let i = 0; i < 100 && !pages().includes(`/${file.split("/").slice(1, -1).join("/")}`); i++) await new Promise((r) => setTimeout(r, 20));
    return pages();
  };
  assert.deepEqual(await heard("app/new/page.tsx"), ["/", "/new"]);
  // A page under a folder named like build output, inside the pages folder
  assert.deepEqual(await heard("app/build/page.tsx"), ["/", "/build", "/new"]);
});

test("the host hears the folder of a package the app takes in, though it watches the app's own folder alone", async (t) => {
  const root = await folder(t, {}), button = (word) => `export const Button = () => <button>${word}</button>;\n`;
  await putFiles(root, {
    "package.json": { private: true, workspaces: ["apps/*", "packages/*"] }, "apps/web/package.json": { name: "web", dependencies: { next: "15" } },
    "apps/web/app/page.tsx": 'import { Button } from "@acme/ui";\nexport default function P() { return <Button />; }\n',
    "packages/ui/package.json": { name: "@acme/ui", main: "./button.tsx" }, "packages/ui/button.tsx": button("Go"),
  });
  const git = (...args) => execFileSync("git", ["-C", root, "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args]);
  git("init", "-q"); git("add", "."); git("commit", "-qm", "One");
  const host = createHost({ repo: root, app: "apps/web", out: join(await folder(t, {}), "out"), batchMs: 10 });
  t.after(() => host.close());
  await host.garden.start();
  await host.garden.historyDone();
  const dated = () => host.garden.graph.nodes.find((n) => n.path === "/")?.lastChange;
  // The system may take a moment to begin watching: written until it is heard
  for (let i = 0; i < 40 && !dated()?.uncommitted; i++) { await putFiles(root, { "packages/ui/button.tsx": button(`Stop ${i}`) }); await new Promise((r) => setTimeout(r, 250)); }
  assert.equal(dated().uncommitted, true);
  assert.equal(dated().file, "packages/ui/button.tsx");
});

test("a garden that couldn't read the app says why, and the next page asked for tries again", async (t) => {
  const root = await folder(t, APP);
  let failing = true;
  const failingReaddir = async (dir, options) => {
    const entries = await readdir(dir, options);
    return failing ? { [Symbol.iterator]() { throw new Error("The disk went away"); } } : entries;
  };
  const garden = createGarden({ repo: root, out: join(root, "..", "out-failed"), readdir: failingReaddir, throttleMs: 0 });
  const host = createHost({ repo: root, out: join(root, "..", "out-failed"), garden });
  t.after(() => host.close());
  const ask = () => host.handleWeb(new Request("http://localhost:5173/vibegarden/"), { address: "127.0.0.1" });
  // Asked for before the failure is known: the shell, at once. Why nothing
  // grew comes on the stream (the test below)
  const early = await ask();
  assert.equal(early.status, 200);
  assert.match(await early.text(), /"shell":true/);
  for (let i = 0; i < 400 && !garden.failure; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(garden.failure, "The disk went away");
  const down = await ask();
  assert.equal(down.status, 500);
  assert.equal(await down.text(), "Vibegarden couldn't read the app: The disk went away. Save a file in the app or reload this page to try again.");
  failing = false;
  const up = await ask();
  assert.equal(up.status, 200);
  assert.match(await up.text(), /const LIVE =/);
});

// A garden still reading the code, for what a host answers meanwhile: it
// has a shell and no graph until grow() gives it one. fail() ends the start
// under way as a scan that couldn't read the app does
function readingGarden({ closes = () => {}, ...more } = {}) {
  const subscribers = new Set();
  let started = null, settle = null, seq = 0;
  const snapshot = () => ({ seq: ++seq, stage: garden.stage, graph: garden.graph, picturing: null });
  const garden = {
    graph: null, stage: "Reading the code…", failure: null, state: {}, starts: 0,
    shell: { ...buildGraph({ repoName: "garden-app", scan: { routes: [], roles: [{ name: "guest", kind: "account" }] } }), shell: true },
    start() {
      if (started && !garden.failure) return started;
      garden.starts++;
      garden.failure = null;
      const run = (started = new Promise((done, fail) => { settle = { done, fail }; }));
      run.catch((error) => { if (started === run) garden.failure = error.message; });
      return run;
    },
    fail(message) { settle.fail(new Error(message)); },
    grow(graph) { garden.graph = graph; garden.stage = null; settle.done(graph); for (const fn of subscribers) fn(snapshot()); },
    // A snapshot of the garden as it stands, as a publish sends one
    tell() { for (const fn of subscribers) fn(snapshot()); },
    subscribe(fn) { subscribers.add(fn); if (garden.graph) fn(snapshot()); return () => subscribers.delete(fn); },
    changed: async () => garden.graph,
    close: closes,
    ...more,
  };
  return garden;
}
const grown = () => buildGraph({ repoName: "garden-app", scan: { routes: [{ path: "/", evidence: [], files: [] }, { path: "/pricing", evidence: [], files: [] }], roles: [{ name: "guest", kind: "account" }] } });
const graphIn = (html) => JSON.parse(/<script type="application\/json" id="data">(.*?)<\/script>/s.exec(html)?.[1] ?? "null");

test("before the tree: the page answers at once with the garden's shell, and the stream with what the garden is doing", async (t) => {
  const root = await folder(t, APP);
  const garden = readingGarden();
  const host = createHost({ repo: root, out: join(root, "..", "out-shell"), garden, beatMs: 40 });
  const server = createServer((req, res) => { if (!host.handleNode(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { host.close(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.equal(garden.starts, 1, "the garden was asked to start");

  const began = Date.now();
  const html = await get(`${base}/vibegarden/`);
  assert.equal(html.status, 200);
  assert.ok(Date.now() - began < 1000, "the page never waits for the code to be read");
  const shell = graphIn(html.body);
  assert.equal(shell.shell, true);
  assert.deepEqual([shell.name, shell.roles.map((r) => r.name), pagePaths(shell)], ["garden-app", ["guest"], []]);
  const viaWeb = await host.handleWeb(new Request("http://localhost:5173/vibegarden/"), { address: "127.0.0.1" });
  assert.equal(graphIn(await viaWeb.text()).shell, true, "the Next route's page too");
  assert.equal(garden.starts, 1, "a page asked for while the code is read starts nothing again");

  // The stream's first message comes as it opens, with no graph to send
  const stream = events(`${base}/vibegarden/events`);
  t.after(() => stream.close());
  const first = await stream.until(() => true, 1000);
  assert.deepEqual([first.stage, first.notice, "graph" in first], ["Reading the code…", null, false]);
  assert.equal(stream.seen.indexOf(first), 0);
  // And one every beat after, so a quiet stream isn't taken for a lost one
  const beat = await stream.until((e) => e.beat > 1, 2000);
  assert.deepEqual(Object.keys(beat).sort(), ["beat", "notice", "stage"]);
  assert.equal(beat.stage, "Reading the code…");
  // The Next route's stream says the same as it opens, and beats
  const web = await host.handleWeb(new Request("http://localhost:5173/vibegarden/events"), { address: "127.0.0.1" });
  const reader = web.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = "";
  while (!/"beat":/.test(text)) text += (await reader.read()).value ?? "";
  await reader.cancel();
  const said = text.split("\n\n").filter((b) => b.startsWith("data: ")).map((b) => JSON.parse(b.slice(6)));
  assert.deepEqual([said[0].stage, said[0].notice, "graph" in said[0], "beat" in said[0]], ["Reading the code…", null, false, false]);

  // The tree, when the code is read: on the stream, and in the next page
  garden.grow(grown());
  const tree = await stream.until((e) => e.graph);
  assert.deepEqual([pagePaths(tree.graph), tree.stage, tree.notice], [["/", "/pricing"], null, null]);
  assert.deepEqual(pagePaths(graphIn((await get(`${base}/vibegarden/`)).body)), ["/", "/pricing"]);
});

test("a start that failed is said on every open stream until a tree comes; a page asked for then tries again", async (t) => {
  const root = await folder(t, APP);
  const garden = readingGarden();
  const host = createHost({ repo: root, out: join(root, "..", "out-shell-failed"), garden, beatMs: 40 });
  const server = createServer((req, res) => { if (!host.handleNode(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { host.close(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const words = "Vibegarden couldn't read the app: The disk went away. Save a file in the app or reload this page to try again.";
  const stream = events(`${base}/vibegarden/events`);
  t.after(() => stream.close());
  assert.equal((await stream.until(() => true, 1000)).notice, null);
  garden.fail("The disk went away.");
  const told = await stream.until((e) => e.notice);
  assert.deepEqual([told.notice, "graph" in told], [words, false]);
  // A stream opened after it hears it in its first message
  const late = events(`${base}/vibegarden/events`);
  t.after(() => late.close());
  assert.equal((await late.until(() => true, 1000)).notice, words);
  // The app's own notice waits behind it
  host.setNotice("Your app isn't running at :5173");
  assert.equal((await late.until((e) => e.beat)).notice, words);

  // The page: the failure is known, so it starts again and says why when that fails too
  const asked = get(`${base}/vibegarden/`);
  for (let i = 0; i < 200 && garden.starts < 2; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(garden.starts, 2);
  garden.fail("The disk went away.");
  const down = await asked;
  assert.deepEqual([down.status, down.body], [500, words]);
  // And the tree when it is read: the failure's line goes, the app's shows
  const again = get(`${base}/vibegarden/`);
  for (let i = 0; i < 200 && garden.starts < 3; i++) await new Promise((r) => setTimeout(r, 5));
  garden.grow(grown());
  assert.equal((await again).status, 200);
  const tree = await stream.until((e) => e.graph);
  assert.equal(tree.notice, "Your app isn't running at :5173");
});

test("closing: the host's close settles once the garden's work in flight has ended, and the proxy's after it", async (t) => {
  const root = await folder(t, APP);
  const slowly = () => { const ended = { done: false }; return [ended, () => new Promise((done) => setTimeout(() => { ended.done = true; done(); }, 150))]; };
  const [first, closeFirst] = slowly();
  // historyDone: a garden with a history has a visual history, closed too
  const host = createHost({ repo: root, out: join(root, "..", "out-close"), garden: readingGarden({ closes: closeFirst, historyDone: () => new Promise(() => {}) }) });
  const closing = host.close();
  assert.ok(closing instanceof Promise);
  assert.equal(first.done, false);
  assert.equal(host.close(), closing, "closed once");
  assert.equal(await closing, undefined);
  assert.equal(first.done, true, "the garden's close was waited for");
  // A garden whose close throws or fails still lets the host close
  await createHost({ repo: root, out: join(root, "..", "out-close"), garden: readingGarden({ closes: () => { throw new Error("no"); } }) }).close();
  await createHost({ repo: root, out: join(root, "..", "out-close"), garden: readingGarden({ closes: () => Promise.reject(new Error("no")) }) }).close();

  const [second, closeSecond] = slowly();
  const proxy = await startProxy({ dir: root, url: "http://localhost:9", port: 0, out: join(root, "..", "out-close-proxy"), garden: readingGarden({ closes: closeSecond }) });
  assert.match((await get(`${proxy.address}/vibegarden/`)).body, /"shell":true/, "the proxy's page before the tree");
  await proxy.close();
  assert.equal(second.done, true, "the proxy closes after its host has");
  await assert.rejects(get(`${proxy.address}/vibegarden/`), "and answers no more");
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
  assert.equal(at("/vibegarden/media/shots/live-guest-1-a-desktop.jpg"), "file");
  assert.equal(at("/vibegarden/media/shots/live-guest-1-a-desktop.parts.json"), "file", "a picture's parts, fetched for Edit page");
  assert.equal(at("/vibegarden/media/shots/other.json"), "missing");
  assert.equal(at("/vibegarden/media/shots/../../secret.txt"), "missing");
  assert.equal(at("/vibegarden/media/shots/%2e%2e/%2e%2e/secret.txt"), "missing");
  assert.equal(at("/vibegarden/flow.json"), "missing", "only pictures are served");
  assert.equal(at("/vibegarden/", "evil.example:5173"), "refused");
  assert.equal(at("/vibegarden/", "localhost:5173", "192.168.1.9"), "refused");
  assert.equal(host.route({ method: "POST", path: "/vibegarden/", host: "localhost", address: "127.0.0.1" }).type, "not-allowed");
  // Before-and-after is set aside in stash/: a change has no address for now
  for (const path of ["/vibegarden/change/pricing-3f9a", "/vibegarden/changes/pricing-3f9a.vibegarden.json"]) assert.equal(at(path), "missing", path);
});

// ---------- The list of changes -------------------------------------------------------------------
const liveIn = (html) => JSON.parse(/const LIVE = (.*);\nconst TRAFFIC = /.exec(html)?.[1] ?? "null");

test("the list of changes: on a stream as it opens and once for each new key, in the page's first frame, and asked for at /vibegarden/changes", async (t) => {
  const root = await folder(t, APP);
  const FAILED = "The app’s history couldn’t be read.";
  const said = (key, more = {}) => ({ key, list: [], more: false, reading: false, failed: null, ...more });
  let again = 0;
  // The two are the stops: each its own version's commit
  const rows = [{ id: "commit:b", label: "Name the pricing page" }, { id: "commit:a", label: "Start the app" }];
  const { make: noted } = notedVisual();
  // The newest looks different: ready with no wait for the other journeys
  const make = (options) => Object.assign(noted(options), { comparisons: { going: false, pages: { "commit:b": { guest: { "/": "ready" } } }, why: {}, words: {}, rules: {} } });
  const garden = readingGarden({
    changes: said("k1"), changesList: () => rows, historyDone: () => new Promise(() => {}),
    historySoFar: () => ({ changes: rows.map((row) => ({ ...row, kind: "commit", pages: ["/"], recipe: { commit: row.id.slice(7) } })), full: true }),
    changesAgain: () => { again++; garden.changes = said("k5", { reading: true }); },
  });
  const host = createHost({ repo: root, out: join(root, "..", "out-changes"), garden, visualHistory: make, beatMs: 3600000 });
  const server = createServer((req, res) => { if (!host.handleNode(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { host.close(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;

  // Before the tree: the stream's first message has the list, and the page's first frame
  const ids = (changes) => changes.stops.map((stop) => `${stop.id} ${stop.commit} ${stop.state}`);
  const stream = events(`${base}/vibegarden/events`);
  t.after(() => stream.close());
  const first = await stream.until(() => true, 1000);
  assert.deepEqual([first.changes.list, first.changes.stops, "graph" in first], [[], [], false]);
  const live = liveIn((await get(`${base}/vibegarden/`)).body);
  assert.deepEqual([live.changes.list, live.changesUrl], [[], "/vibegarden/changes"]);
  // The tree, and snapshots after it: the list isn't sent again under the key the stream has
  garden.grow(grown());
  const tree = await stream.until((e) => e.graph);
  assert.ok(!("changes" in tree.graph));
  const listed = (await stream.until((e) => e.changes?.list.length)).changes;
  assert.deepEqual([listed.list, listed.reading, listed.failed], [rows, false, null]);
  assert.deepEqual(ids(listed), ["commit:b b building", "commit:a a building"]);
  await stream.until((e) => e.changes?.stops[0]?.state === "ready");
  const sent = () => stream.seen.filter((e) => e.changes).map((e) => e.changes.key), before = sent().length, count = stream.seen.length;
  garden.tell();
  garden.tell();
  await stream.until(() => stream.seen.length >= count + 2);
  assert.equal(sent().length, before);
  garden.changes = said("k2");
  garden.tell();
  garden.tell();
  await stream.until(() => sent().length > before);
  await tick();
  assert.equal(new Set(sent()).size, sent().length, "once for each key");
  // A stream opened later hears the list with the tree, the Next route's too
  const late = events(`${base}/vibegarden/events`);
  t.after(() => late.close());
  const caught = await late.until(() => true, 1000);
  assert.deepEqual([caught.changes.key, !!caught.graph], [sent().at(-1), true]);
  const web = await host.handleWeb(new Request("http://localhost:5173/vibegarden/events"), { address: "127.0.0.1" });
  const reader = web.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = "";
  while (!/"graph":/.test(text)) text += (await reader.read()).value ?? "";
  await reader.cancel();
  assert.ok(text.includes(`"changes":{"key":"${sent().at(-1)}"`));

  // Asked for: the list as it stands
  const json = async (path) => { const answer = await get(`${base}${path}`); return [answer.status, JSON.parse(answer.body)]; };
  assert.deepEqual(await json("/vibegarden/changes"), [200, caught.changes]);
  assert.equal(again, 0, "nothing failed: nothing is read again");
  const viaWeb = await host.handleWeb(new Request("http://localhost:5173/vibegarden/changes"), { address: "127.0.0.1" });
  assert.deepEqual([viaWeb.status, (await viaWeb.json()).key], [200, caught.changes.key]);
  // A read that failed starts again when the list is asked for
  garden.changes = said("k4", { failed: FAILED });
  const [status, retried] = await json("/vibegarden/changes");
  assert.deepEqual([status, retried.reading, retried.failed, retried.list], [200, true, null, rows], "what is listed stays");
  assert.equal(again, 1);

  // Only this machine, and only to read
  const at = (method, name, address) => host.route({ method, path: "/vibegarden/changes", host: name, address }).type;
  assert.equal(at("GET", "localhost:5173", "127.0.0.1"), "changes");
  assert.equal(at("GET", "evil.example:5173", "127.0.0.1"), "refused");
  assert.equal(at("GET", "localhost:5173", "192.168.1.9"), "refused");
  assert.equal(at("PUT", "localhost:5173", "127.0.0.1"), "not-allowed");
  assert.equal((await get(`${base}/vibegarden/changes`, { host: "evil.example" })).status, 403);
});

test("what stands between two changes is asked for as it is opened, and one of them is built only for the garden's own page", async (t) => {
  const root = await folder(t, APP), sha = (i) => String(i).padStart(40, "0"), { make: noted } = notedVisual();
  const rows = Array.from({ length: 9 }, (_, i) => ({ id: `commit:${sha(9 - i)}`, kind: "commit", at: new Date(Date.UTC(2026, 0, 9 - i)).toISOString(), label: `Change ${9 - i}`, by: "Lovable", pages: ["/"], files: [] })), id = (i) => `commit:${sha(i)}`;
  const make = (options) => Object.assign(noted(options), { looked: async () => true, comparisons: { going: false, pages: { [id(9)]: { guest: { "/": "ready" } } }, why: {}, words: {}, rules: {} } });
  const garden = readingGarden({
    changes: { key: "k1", list: [], more: false, reading: false, failed: null }, changesList: () => rows, historyDone: () => new Promise(() => {}), firstLeafed: true, leafed: true, lanesPending: false,
    historySoFar: () => ({ changes: rows.map((row) => ({ ...row, recipe: { commit: row.id.slice(7) } })), full: true }),
  });
  const host = createHost({ repo: root, out: join(root, ".out-between"), garden, visualHistory: make, beatMs: 3600000 });
  const server = createServer((req, res) => { if (!host.handleNode(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { host.close(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}/vibegarden/changes`, token = { "x-vibegarden-visual": "t0ken" };
  const list = async () => (await fetch(url)).json();
  garden.grow(grown());
  let now = await list();
  for (const end = Date.now() + 8000; !now.gaps && Date.now() < end; now = await list()) await tick();
  assert.deepEqual(now.gaps.map((gap) => gap.n), [1, 1, 1, 1]);
  const gap = await fetch(`${url}?${new URLSearchParams({ older: id(3), newer: id(5) })}`);
  assert.deepEqual([gap.status, await gap.json()], [200, { list: [{ id: id(4), kind: "commit", at: rows[5].at, label: "Change 4", by: "Lovable" }] }]);
  assert.equal((await fetch(`${url}?${new URLSearchParams({ older: id(1), newer: id(9) })}`)).status, 404);
  const add = (which, headers = {}) => fetch(`${url}?${new URLSearchParams({ add: which })}`, { method: "POST", headers });
  assert.deepEqual([(await add(id(4))).status, (await add(id(4), { "x-vibegarden-visual": "other" })).status], [403, 403], "no other page can start one");
  assert.equal((await list()).stops.length, 5);
  assert.equal((await add("commit:nothing", token)).status, 404);
  const added = await add(id(4), token), body = await added.json();
  assert.deepEqual([added.status, body.stops.map((stop) => stop.id)], [200, [9, 7, 5, 4, 3, 1].map(id)]);
  const web = (query, init) => host.handleWeb(new Request(`http://localhost:5173/vibegarden/changes?${new URLSearchParams(query)}`, init), { address: "127.0.0.1" });
  assert.deepEqual([(await web({ add: id(2) }, { method: "POST" })).status, (await web({ older: id(1), newer: id(3) })).status], [403, 200]);
  assert.equal((await (await web({ add: id(2) }, { method: "POST", headers: token })).json()).stops.length, 7, "the Next route's too");
  // Several at once
  const both = (ids, headers) => fetch(`${url}?${new URLSearchParams(ids.map((i) => ["add", id(i)]))}`, { method: "POST", headers });
  assert.deepEqual([(await both([8, 6])).status, (await both([8, 12], token)).status, (await (await both([8, 6], token)).json()).stops.length], [403, 404, 9]);
});

test("a real garden's changes reach the page off the graph, and no index of the whole history starts", async (t) => {
  const { execFileSync } = await import("node:child_process");
  const { ".git/HEAD": _, ...files } = APP;
  const root = await folder(t, files);
  const git = (...args) => execFileSync("git", ["-C", root, "-c", "user.name=Sam", "-c", "user.email=sam@example.invalid", "-c", "commit.gpgsign=false", ...args], { stdio: "ignore" });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-qm", "Start the app");
  await putFiles(root, { "src/pages/P1.tsx": `${page}// priced\n` });
  git("commit", "-qam", "Name the pricing page");
  const host = createHost({ repo: root, out: join(root, "..", "out-changes-real") });
  const server = createServer((req, res) => { if (!host.handleNode(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { host.close(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const stream = events(`${base}/vibegarden/events`);
  t.after(() => stream.close());
  const listed = await stream.until((e) => e.changes?.list.length === 2 && !e.changes.reading, 20000);
  assert.deepEqual(listed.changes.list.map((c) => c.label), ["Name the pricing page", "Start the app"]);
  assert.deepEqual([listed.changes.failed, listed.changes.stops.map((s) => [s.id, s.commit.length])], [null, listed.changes.list.map((c) => [c.id, 40])], "each with the commit its tree is of");
  await host.garden.historyDone();
  const html = (await get(`${base}/vibegarden/`)).body;
  assert.ok(!("changes" in graphIn(html)) && !("readingChanges" in graphIn(html)), "the graph carries no history");
  assert.deepEqual(liveIn(html).changes.list, listed.changes.list);
  // The index looked at the garden every 1.5 s and never said it was done.
  // Now the changes shown are compared beforehand, and that ends
  await new Promise((r) => setTimeout(r, 2000));
  const going = async () => liveIn((await get(`${base}/vibegarden/`)).body).visual?.comparisons?.going ?? false;
  for (let i = 0; i < 240 && await going(); i++) await new Promise((r) => setTimeout(r, 250));
  assert.equal(await going(), false);
  assert.ok(stream.seen.every((e) => !("changes" in (e.graph ?? {})) && !("history" in e)), "no graph carries the history, and no message an index");
});

// A visual history that only notes what it is asked, and the options the
// host made it with
function notedVisual() {
  const noted = { options: null, asked: [], planned: [], warmed: [], byHand: 0, closed: 0, ending: null };
  const make = (options) => {
    noted.options = options;
    return {
      token: "t0ken", state: null, comparisons: { going: false, pages: {}, why: {}, words: {}, rules: {} },
      prefetch: (wanted) => { noted.asked.push(wanted); return noted.ending ?? Promise.resolve(); },
      plan: (ids) => { noted.planned.push(ids); }, onlyAsOpened: () => { noted.byHand++; },
      warmUp: (ids) => { noted.warmed.push(ids); },
      signedIn: async () => {}, clearWith: (clear) => clear(), compare: async () => ({ status: 404, body: {} }),
      close: async () => { noted.closed++; },
    };
  };
  return { noted, make };
}
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

// A history of so many commits, newest first, as a garden has it in hand
const commitsOf = (...ids) => ids.map((id) => ({ id, kind: "commit", at: "2026-01-01T00:00:00.000Z", pages: ["/"], byPage: { "/": [] }, recipe: { commit: `sha-${id}` } }));

test("before and after beforehand: the newest change as soon as there is a tree, in every journey, the others once every picture is in, and again when the list of changes says something else", async (t) => {
  const root = await folder(t, APP), { noted, make } = notedVisual();
  const head = { changes: commitsOf("c3", "c2"), full: false }, whole = { changes: commitsOf("c3", "c2", "c1"), full: true };
  let soFar = null;
  const garden = readingGarden({
    firstLeafed: false, leafed: false, lanesPending: true, changes: { key: "k1", list: [], more: true, reading: false, failed: null },
    historySoFar: () => soFar, historyDone: () => new Promise(() => {}),
  });
  const host = createHost({ repo: root, out: join(root, "..", "out-prefetch"), garden, visualHistory: make });
  t.after(() => host.close());
  // What the visual history is made with: the history in hand, never waited
  // for, and ready once there is a tree
  assert.equal(noted.options.soFar(), null);
  assert.equal(noted.options.ready(), false);
  await tick();
  assert.deepEqual(noted.asked, [], "nothing before there is a tree");
  const graph = grown();
  garden.grow(graph);
  assert.equal(noted.options.ready(), true);
  await tick();
  assert.deepEqual(noted.asked, [], "no change is known yet");
  soFar = head;
  garden.changes = { ...garden.changes, key: "k2" };
  garden.tell();
  await tick();
  assert.equal(noted.asked.length, 1);
  assert.deepEqual(Object.keys(noted.asked[0]).sort(), ["changes", "early", "full", "graph", "ids", "role", "roles"]);
  assert.equal(noted.asked[0].graph, graph);
  assert.deepEqual(noted.asked[0].roles, graph.roles.map((r) => r.name), "every journey, Visitor's first");
  assert.deepEqual(noted.options.copiesAhead(), [], "a copy of the app beforehand only for a user the person asked one for");
  assert.deepEqual([noted.asked[0].ids, noted.asked[0].role, noted.asked[0].full, noted.asked[0].early], [["c3"], "guest", false, true], "the newest alone, beside Visitor's pictures");
  // The same list said again asks nothing
  garden.tell();
  garden.tell();
  await tick();
  assert.equal(noted.asked.length, 1);

  // The whole history is read: the newest is looked at again with it, the others wait for the pictures
  soFar = whole;
  garden.changes = { ...garden.changes, key: "k3", more: false };
  garden.tell();
  await tick();
  assert.deepEqual(noted.asked.slice(1).map((a) => [a.ids, a.changes.length, a.full]), [[["c3"], 3, true]]);
  // They are in: every change shown, one at a time
  Object.assign(garden, { firstLeafed: true, leafed: true, lanesPending: false });
  garden.tell();
  await tick();
  assert.deepEqual(noted.asked.slice(2).map((a) => [...a.ids, a.early]), [["c3", false], ["c2", false], ["c1", false]]);
  // Said again: nothing more
  garden.tell();
  await tick();
  assert.equal(noted.asked.length, 5);
  // The stream says nothing of an index any more
  const server = createServer((req, res) => { if (!host.handleNode(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const stream = events(`http://127.0.0.1:${server.address().port}/vibegarden/events`);
  t.after(() => stream.close());
  const first = await stream.until((e) => e.comparisons, 2000);
  assert.ok(!("history" in first));
  assert.equal(first.comparisons.going, false);
  // And closing waits for the visual history's
  await host.close();
  assert.equal(noted.closed, 1);
});

test("the changes the list waits on: the ones it shows are planned before anything is compared, and an open page lists those alone", async (t) => {
  const root = await folder(t, APP), { noted, make } = notedVisual();
  const garden = readingGarden({
    firstLeafed: false, leafed: false, lanesPending: true, changes: { key: "k1", list: [], more: false, reading: false, failed: null },
    pageHistories: { page: async () => ({ file: "src/pricing.tsx", created: true, changes: [{ id: "commit:old" }, { id: "commit:a" }, { id: "commit:b" }] }), entry: () => null },
    historySoFar: () => ({ changes: commitsOf("commit:b", "commit:a"), full: true }), historyDone: () => new Promise(() => {}),
  });
  const host = createHost({ repo: root, out: join(root, "..", "out-planned"), garden, visualHistory: make });
  const server = createServer((req, res) => { if (!host.handleNode(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { host.close(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  garden.grow(grown());
  await tick();
  assert.deepEqual(noted.planned.at(-1), ["commit:b", "commit:a"], "on their way");
  // An open page lists the changes shown that touched it, oldest first, never the commits between
  const own = JSON.parse((await get(`${base}/vibegarden/history?path=/`)).body);
  assert.deepEqual(own.changes.map((c) => c.id), ["commit:a", "commit:b"]);
  assert.equal(own.file, "src/pricing.tsx");
  assert.equal(own.created, false, "the change that made it isn't one of them");
  assert.deepEqual(JSON.parse((await get(`${base}/vibegarden/history?path=/pricing`)).body).changes, [], "none of them touched this one");
  assert.deepEqual(noted.planned.at(-1), ["commit:b", "commit:a"], "and nothing more is planned");
  // A garden that takes no pictures: every page is compared as it is opened,
  // and copies of the app are started for the changes shown
  assert.equal(noted.byHand, 0);
  assert.deepEqual(noted.warmed, [], "none while the garden takes its pictures");
  const asked = noted.asked.length;
  garden.picturesOff = true;
  garden.tell();
  await tick();
  assert.equal(noted.byHand, 1);
  assert.equal(noted.asked.length, asked);
  assert.deepEqual(noted.warmed.at(-1), ["commit:b", "commit:a"]);
});

// A page behind the sign-in was compared as Visitor, who is stopped there,
// and never again: its history stayed empty once the user was in
test("before and after beforehand: asked for again once a user's demo login or sign-in gets in, and not for a journey still trying", async (t) => {
  const root = await folder(t, APP), { noted, make } = notedVisual();
  const garden = readingGarden({
    firstLeafed: true, changes: { key: "k1", list: [], more: false, reading: false, failed: null },
    historySoFar: () => ({ changes: commitsOf("c1"), full: true }), historyDone: () => new Promise(() => {}),
  });
  const host = createHost({ repo: root, out: join(root, "..", "out-prefetch-in"), garden, visualHistory: make });
  t.after(() => host.close());
  const as = async (member) => { garden.grow({ ...grown(), roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account", ...member }] }); garden.tell(); await tick(); return noted.asked.length; };
  assert.equal(await as({ signin: "none", demo: { state: "trying" } }), 1, "Visitor's pictures are in");
  assert.equal(await as({ signin: "none", demo: { state: "trying", of: 2 } }), 1, "still trying: nothing new to open");
  assert.equal(await as({ signin: "demo", demo: { state: "ready" } }), 2, "the demo login is in");
  assert.equal(await as({ signin: "demo", demo: { state: "ready", opened: 2 } }), 2, "said again, asked once");
});

test("a host without Visitor's pictures or without a prefetch asks for nothing, and still answers", async (t) => {
  const root = await folder(t, APP), { noted, make } = notedVisual();
  // A garden that never says firstLeafed
  const quiet = readingGarden({ historyDone: async () => ({ changes: [] }) });
  const first = createHost({ repo: root, out: join(root, "..", "out-prefetch-none"), garden: quiet, visualHistory: make });
  t.after(() => first.close());
  quiet.grow(grown());
  await tick();
  assert.deepEqual(noted.asked, []);
  // A visual history with no prefetch
  const garden = readingGarden({ firstLeafed: true, historyDone: async () => ({ changes: [] }) });
  const host = createHost({ repo: root, out: join(root, "..", "out-prefetch-none"), garden, visualHistory: (options) => { const { prefetch: _, ...rest } = make(options); return rest; } });
  t.after(() => host.close());
  garden.grow(grown());
  await tick();
  const page = await host.handleWeb(new Request("http://localhost:5173/vibegarden/"), { address: "127.0.0.1" });
  assert.equal(page.status, 200);
});

test("Try again for a journey: a retry with a role and no pages starts that journey's pictures again", async (t) => {
  const root = await folder(t, APP), tried = [];
  const garden = readingGarden({ retryJourney: (role) => { tried.push(role); return role === "member"; }, retakePages: (keys) => { tried.push(keys); return keys.length; } });
  const host = createHost({ repo: root, out: join(root, "..", "out-retry-journey"), garden });
  const server = createServer((req, res) => { if (!host.handleNode(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { host.close(); server.close(); });
  const retry = `http://127.0.0.1:${server.address().port}/vibegarden/mend/retry`;
  const json = { "content-type": "application/json", [MEND_HEADER]: host.mend.token };
  const answer = async (body, headers = json) => { const res = await post(retry, body, headers); return [res.status, typeof res.body === "string" ? JSON.parse(res.body) : res.body]; };
  assert.deepEqual(await answer({ role: "member" }), [200, { ok: true }]);
  assert.deepEqual(tried, ["member"], "the journey's pictures were started again");
  assert.deepEqual(await answer({ role: "nobody" }), [404, { ok: false }], "an unknown journey");
  assert.equal((await answer({ role: "Not A Name" }))[0], 400);
  assert.equal((await answer({}))[0], 400);
  assert.equal((await answer({ role: "member" }, { "content-type": "application/json" }))[0], 403, "the page's token, as every mend");
  // With pages, as before: those pages alone
  assert.deepEqual(await answer({ role: "member", paths: ["/account"] }), [200, { ok: true, n: 1 }]);
  assert.deepEqual(tried.at(-1), ["member /account"]);
  assert.equal((await answer({ role: "member", paths: [] }))[0], 400);
  assert.equal((await answer({ role: "member", paths: null }))[0], 400);
  assert.equal(tried.length, 3, "nothing was started by what was refused");
  // A garden with no lanes to start again finds nothing
  const mend = createMend({ repo: root, garden: {} });
  const none = await mend.respond({ method: "POST", action: "retry", header: (name) => ({ [MEND_HEADER]: mend.token, "content-type": "application/json" })[name], text: JSON.stringify({ role: "member" }) });
  assert.deepEqual([none.status, none.body], [404, { ok: false }]);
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

test("status.json: how many pages the garden drew, under the same rules as the page", async (t) => {
  const root = await folder(t, APP);
  const out = await folder(t, {});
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
  // And which app it is of: a fingerprint of its folder, never the path
  const id = await gardenId(root);
  assert.match(id, /^[0-9a-f]{16}$/);
  assert.notEqual(id, await gardenId(out), "another folder, another garden");
  assert.notEqual(id, await gardenId(root, "apps/web"), "and another app in the same repository");
  assert.ok(!answer.body.includes(basename(root)), "the folder's name is not in it");
  assert.deepEqual(JSON.parse(answer.body), { pages: 2, seen: { url: "/vibegarden/seen", header: SEEN_HEADER, token: host.seen.token }, garden: id });
  assert.equal((await get(`${base}/vibegarden/status.json`, { host: "evil.example" })).status, 403);
  // Preview mode reads it from any host, like the page; nothing is seen there
  const preview = createHost({ repo: root, out, preview: true });
  t.after(() => preview.close());
  await preview.garden.start();
  assert.deepEqual(JSON.parse(await preview.handleWeb(new Request("http://abc.lovableproject.com/vibegarden/status.json")).then((r) => r.text())), { pages: 2 });
  assert.equal(preview.route({ method: "POST", path: "/vibegarden/seen", host: "abc.lovableproject.com", address: "10.0.0.7" }).type, "not-allowed");
  assert.equal(preview.route({ method: "GET", path: "/vibegarden/status.json", host: "abc.lovableproject.com", address: "10.0.0.7" }).type, "status");
  assert.equal(preview.route({ method: "GET", path: "/vibegarden/bubble.js", host: "abc.lovableproject.com", address: "10.0.0.7" }).type, "bubble");
});

test("a page the person opened: kept for the garden with the token, from the app's origin, as JSON; the garden decides", async (t) => {
  const root = await folder(t, APP);
  const out = await folder(t, {});
  const paths = [];
  const garden = createGarden({ repo: root, out, pictures: false });
  garden.seenPath = (path) => { paths.push(path); return path === "/events/42"; };
  const host = createHost({ repo: root, out, garden });
  const server = createServer((req, res) => { if (!host.handleNode(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { host.close(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (body, headers = {}) => new Promise((done, fail) => {
    const u = new URL(`${base}/vibegarden/seen`);
    const req = request({ host: u.hostname, port: u.port, path: u.pathname, method: "POST", headers: { host: `localhost:${u.port}`, "content-type": "application/json", [SEEN_HEADER]: host.seen.token, ...headers } }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => done({ status: res.statusCode, body: text ? JSON.parse(text) : null }));
    });
    req.on("error", fail);
    req.end(typeof body === "string" ? body : JSON.stringify(body));
  });
  assert.deepEqual(await post({ path: "/events/42" }), { status: 200, body: { ok: true, kept: true } });
  assert.deepEqual(await post({ path: "/" }), { status: 200, body: { ok: true, kept: false } });
  assert.equal((await post({ path: "/events/1" }, { [SEEN_HEADER]: "wrong" })).status, 403);
  assert.equal((await post({ path: "/events/1" }, { origin: "http://evil.example" })).status, 403);
  assert.equal((await post({ path: "/events/1" }, { "content-type": "text/plain" })).status, 415);
  assert.equal((await post("not json")).status, 400);
  assert.equal((await post({ path: "x".repeat(3000) })).status, 413);
  assert.equal((await get(`${base}/vibegarden/seen`, { host: "localhost" })).status, 405);
  assert.deepEqual(paths, ["/events/42", "/"]);
});

test("status() counts each page once across journeys and says the stage before the first graph", async () => {
  const { status } = await import("../src/status.mjs");
  const graph = { roles: [{ name: "guest" }, { name: "member" }], nodes: ["guest", "member"].flatMap((role) => ["/", "/help"].map((path) => ({ id: `${role}:${path}`, type: "page", role, path }))) };
  assert.deepEqual(status({ graph }), { pages: 2 });
  assert.deepEqual(status({ graph: null, stage: "Reading the code…" }), { pages: 0, stage: "Reading the code…" });
});

test("preview mode: any host may read the garden and open a before and after, nothing else may act on it, and the footer says who can see it", async (t) => {
  const root = await folder(t, APP);
  const host = createHost({ repo: root, out: join(root, "..", "out-preview"), preview: true, agentOptions: {} });
  const at = (method, path) => host.route({ method, path, host: "abc.lovableproject.com", address: "10.0.0.7" })?.type ?? null;
  assert.equal(at("GET", "/vibegarden/"), "page");
  assert.equal(at("HEAD", "/vibegarden/"), "page");
  assert.equal(at("GET", "/vibegarden/events"), "events");
  assert.equal(at("GET", "/pricing"), null, "the app's own paths still go to the app");
  assert.equal(at("POST", "/vibegarden/agent"), "not-allowed", "agent actions stay off even when they were asked for");
  assert.equal(at("GET", "/vibegarden/agent/callback/lovable"), "missing");
  assert.equal(at("GET", "/vibegarden/frame"), "missing", "no live frame: the app isn't on this machine");
  assert.equal(at("POST", "/vibegarden/visual"), "visual", "a before and after, taken in the builder's sandbox");
  assert.equal(at("POST", "/vibegarden/seen"), "not-allowed");

  const server = createServer((req, res) => { if (!host.handleNode(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { host.close(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await get(`${base}/vibegarden/`, { host: "abc.lovableproject.com" })).status, 200);
  const stream = events(`${base}/vibegarden/events`);
  t.after(() => stream.close());
  await stream.until((e) => e.graph && e.notice === PREVIEW_NOTICE);
  host.setNotice("Your app isn't running at :5173");
  const down = await stream.until((e) => e.notice === "Your app isn't running at :5173");
  host.setNotice(null);
  // (one said after it: the stream's first message carries no graph either)
  await stream.until((e) => !e.graph && e.notice === PREVIEW_NOTICE && stream.seen.indexOf(e) > stream.seen.indexOf(down), 2000);
});

// A POST with a body and headers
function post(url, body, headers = {}) {
  return new Promise((done, fail) => {
    const u = new URL(url);
    const req = request({ method: "POST", host: u.hostname, port: u.port, path: u.pathname, headers }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (text += c));
      res.on("end", () => done({ status: res.statusCode, body: text ? JSON.parse(text) : null }));
    });
    req.on("error", fail);
    req.end(typeof body === "string" ? body : JSON.stringify(body));
  });
}

test("two presses of Sign in at once open one window", async () => {
  let opened = 0;
  // The app's address takes a moment to find, as the proxy's does
  const garden = { appAddress: () => new Promise((done) => setTimeout(() => done("http://127.0.0.1:1"), 30)), subscribe() {}, async signedIn() {} };
  const mend = createMend({ repo: ".", garden, openSignin: async () => { opened++; await new Promise((r) => setTimeout(r, 50)); return { opens: true }; } });
  const press = () => mend.respond({ method: "POST", action: "signin", header: (name) => (name === MEND_HEADER ? mend.token : "application/json"), text: JSON.stringify({ who: "member", path: "/" }) });
  const answers = await Promise.all([press(), press()]);
  assert.deepEqual(answers.map((a) => a.status).sort(), [202, 409]);
  await mend.running;
  assert.equal(opened, 1);
});

test("mending a fallen branch: Sign in opens one window at a time, with the page's token, then everything that failed runs again", async (t) => {
  const root = await folder(t, APP);
  const app = createServer((req, res) => res.end("ok"));
  await new Promise((done) => app.listen(0, "127.0.0.1", done));
  t.after(() => app.close());
  // The person signs in once the test says so
  const asked = [];
  let signIn, fails = null;
  const openSignin = (opts) => { asked.push(opts); return fails ? Promise.reject(new Error(fails)) : new Promise((done, fail) => { signIn = done; opts.signal?.addEventListener("abort", () => fail(new Error(SIGNIN_CANCELLED))); }); };
  const host = createHost({ repo: root, out: join(root, "..", "out-mend"), appUrl: `http://127.0.0.1:${app.address().port}`, openSignin });
  let signedIn = 0;
  const realSignedIn = host.garden.signedIn;
  host.garden.signedIn = async () => { signedIn++; return realSignedIn(); };
  const server = createServer((req, res) => { if (!host.handleNode(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { host.close(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  await host.garden.start();
  const page = (await get(`${base}/vibegarden/`)).body;
  assert.match(page, new RegExp(host.mend.token), "the page carries the token");
  const json = { "content-type": "application/json", [MEND_HEADER]: host.mend.token };
  const at = `${base}/vibegarden/mend/signin`;

  assert.equal((await post(at, { who: "member", path: "/admin" }, { "content-type": "application/json" })).status, 403, "no token");
  assert.equal((await post(at, { who: "member", path: "/admin" }, { [MEND_HEADER]: host.mend.token, "content-type": "text/plain" })).status, 415, "not JSON");
  assert.equal((await post(at, { who: "guest", path: "/admin" }, json)).status, 400, "a visitor has no sign-in");
  assert.equal((await post(at, { who: "member", path: "https://evil.example/" }, json)).status, 400, "only a page of the app");
  assert.equal((await post(at, { who: "member", path: "/admin", paths: ["//evil.example/"] }, json)).status, 400, "and only pages of the app to judge it by");
  assert.equal((await post(at, { who: "member", path: "/admin", paths: "/account" }, json)).status, 400);
  assert.equal((await get(at)).status, 405);

  const stream = events(`${base}/vibegarden/events`);
  t.after(() => stream.close());
  assert.equal((await post(at, { who: "member", path: "/admin", paths: ["/account"] }, json)).status, 202);
  await stream.until((e) => e.mend?.state === "waiting" && e.mend.who === "member" && e.mend.path === "/admin");
  assert.equal((await post(at, { who: "admin", path: "/admin" }, json)).status, 409, "one window at a time");
  assert.equal(asked.length, 1);
  assert.equal(asked[0].path, "/admin");
  assert.deepEqual(asked[0].also, ["/account"], "a whole journey's sign-in may be judged by a few pages");
  assert.equal(new URL(asked[0].app).port, String(app.address().port), "the window opens on the app");
  signIn({ file: "member.json", opens: true });
  await stream.until((e) => e.mend?.state === "done" && e.mend.opens === true);
  await host.mend.running;
  assert.equal(signedIn, 1, "then every page that failed runs again");

  // A window that fails says only what a person can read: a browser's own
  // error is said by the page as "Couldn’t open the sign-in window."
  fails = "page.goto: Target page, context or browser has been closed";
  assert.equal((await post(at, { who: "admin", path: "/admin" }, json)).status, 202);
  await stream.until((e) => e.mend?.state === "failed" && e.mend.who === "admin" && e.mend.message === null);
  await host.mend.running;
  fails = SIGNIN_CLOSED;
  assert.equal((await post(at, { who: "admin", path: "/admin" }, json)).status, 202);
  await stream.until((e) => e.mend?.state === "failed" && e.mend.message === SIGNIN_CLOSED);
  await host.mend.running;
  fails = null;

  // Cancel: the waiting window closes, and the line clears with nothing said
  const cancel = `${base}/vibegarden/mend/cancel`;
  assert.equal((await post(cancel, {}, json)).status, 409, "no window waiting");
  assert.equal((await post(at, { who: "admin", path: "/admin" }, json)).status, 202);
  await stream.until((e) => e.mend?.state === "waiting" && e.mend.who === "admin");
  assert.equal((await post(cancel, {}, { "content-type": "application/json" })).status, 403, "no token");
  assert.equal(asked.at(-1).signal.aborted, false);
  const from = stream.seen.length;
  assert.equal((await post(cancel, {}, json)).status, 200);
  assert.equal(asked.at(-1).signal.aborted, true, "the window is told to close");
  assert.equal(host.mend.state, null);
  assert.equal(host.mend.running, null, "answered once the sign-in has ended");
  await stream.until((e) => stream.seen.indexOf(e) >= from && !e.mend);

  // Try again: a page of the garden, by its journey
  const retry = `${base}/vibegarden/mend/retry`;
  assert.equal((await post(retry, { role: "guest", paths: ["/pricing"] }, json)).status, 200);
  assert.equal((await post(retry, { role: "guest", paths: ["/nowhere"] }, json)).status, 404);
  assert.equal((await post(retry, { role: "guest", paths: "/pricing" }, json)).status, 400);

  // A builder's preview has no window to open
  const preview = createHost({ repo: root, out: join(root, "..", "out-mend-preview"), preview: true });
  t.after(() => preview.close());
  assert.equal(preview.route({ method: "POST", path: "/vibegarden/mend/signin", host: "abc.lovableproject.com", address: "10.0.0.7" }).type, "not-allowed");
});

test("this browser's sign-in: handed over by the garden's page, kept only when it gets in, for the first signed-in user, and dropped on request", async (t) => {
  const root = await folder(t, { ...APP, "src/App.tsx": routes("/", "/pricing", "/dashboard"), "src/pages/P2.tsx": page });
  const app = createServer((req, res) => res.end("ok"));
  await new Promise((done) => app.listen(0, "127.0.0.1", done));
  t.after(() => app.close());
  const sessions = join(root, "..", "sessions-take");
  const was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = sessions;
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  const appUrl = `http://127.0.0.1:${app.address().port}`, kept = join(sessions, basename(root));
  // A visitor is sent to sign in at /dashboard; whoever holds a sign-in gets in
  const passes = [];
  const takePictures = async (opts) => {
    passes.push({ targets: opts.targets.map((x) => `${x.role} ${x.path}`), borrowed: opts.borrowed });
    for (const x of opts.targets) {
      const at = new Date().toISOString();
      // A demo login's page is never a real one
      if (x.sketch) opts.onPicture({ role: x.role, path: x.path, status: "sketch", reason: "Went to /login instead", landed: "/login", at });
      else if (x.role === "guest" && x.path === "/dashboard") opts.onPicture({ role: x.role, path: x.path, status: "redirected", landed: "/login", signin: true, at });
      else opts.onPicture({ role: x.role, path: x.path, status: "captured", at, screenshot: `shots/${x.role}${x.path.replace(/\W/g, "-")}.png`, profiles: {}, outcomes: {}, links: [] });
    }
  };
  const out = join(root, "..", "out-take");
  const garden = createGarden({ repo: root, out, appUrl, pictures: true, takePictures, throttleMs: 0 });
  // What the check browser was given, and what it says
  const checked = [];
  let getsIn = false;
  const signinOpens = async (state, hrefs) => { checked.push({ state, hrefs }); return getsIn; };
  const host = createHost({ repo: root, out, garden, signinOpens });
  const server = createServer((req, res) => { if (!host.handleNode(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { host.close(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  await garden.start();
  const html = (await get(`${base}/vibegarden/`)).body;
  assert.match(html, new RegExp(host.take.token), "the page carries the token");
  const settle = async () => { for (let i = 0; i < 400 && (garden.picturing || !garden.graph); i++) { await garden.picturing; await new Promise((r) => setTimeout(r, 5)); } };
  await garden.start();
  // start() only queues the first pass: wait for it to begin, or settle sees nothing running
  for (let i = 0; i < 400 && !garden.picturing; i++) await new Promise((r) => setTimeout(r, 5));
  await settle();
  const journey = (name) => garden.graph.roles.find((r) => r.name === name);
  assert.equal(journey("member")?.signin, "none", "a visitor was stopped at sign-in: Member needs one");

  const at = `${base}/vibegarden/signin/take`;
  const json = { "content-type": "application/json", [TAKE_HEADER]: host.take.token };
  const mine = { ...json, cookie: "session=abc; theme=dark; __vibegarden_seeded=1" };
  const body = { storage: { "sb-app-auth-token": "{\"access_token\":\"a\"}", "vibegarden:theme": "night" }, seen: ["theme"] };
  assert.equal((await post(at, body, { "content-type": "application/json", cookie: mine.cookie })).status, 403, "no token");
  assert.equal((await post(at, body, { ...mine, "content-type": "text/plain" })).status, 415, "not JSON");
  assert.equal((await post(at, body, { ...mine, origin: "https://evil.example" })).status, 403, "only from the garden's own page");
  assert.equal((await post(at, { storage: ["x"] }, mine)).status, 400);
  assert.equal((await post(at, { storage: { a: 1 } }, mine)).status, 400);
  assert.equal((await get(at)).status, 405);
  assert.equal(checked.length, 0, "nothing was opened for a request that was refused");

  // One that doesn't get in is thrown away, and the same isn't tried twice
  let answer = await post(at, body, mine);
  assert.deepEqual(answer.body, { ok: true, took: false, who: "member" });
  assert.equal(checked.length, 1);
  assert.deepEqual(checked[0].hrefs, [`${appUrl}/dashboard`], "judged by a page a visitor is stopped at");
  assert.deepEqual(checked[0].state.cookies.map((c) => [c.name, c.value, c.httpOnly, c.domain]), [["session", "abc", true, "127.0.0.1"], ["theme", "dark", false, "127.0.0.1"]], "the app's cookies, HttpOnly where the page couldn't read them, and none of the garden's");
  assert.deepEqual(checked[0].state.origins, [{ origin: appUrl, localStorage: [{ name: "sb-app-auth-token", value: "{\"access_token\":\"a\"}" }] }], "under the app's own origin, without the garden's own keys");
  assert.deepEqual(await savedRoles(root), [], "nothing saved");
  await post(at, body, mine);
  assert.equal(checked.length, 1, "the same sign-in isn't checked twice");
  assert.equal((await post(at, { storage: {}, seen: [] }, json)).body.took, false, "a browser holding nothing has nothing to hand over");
  assert.equal(checked.length, 1);

  // One that gets in is Member's, saved privately, and pictured
  getsIn = true;
  answer = await post(at, { ...body, storage: { ...body.storage, "sb-app-auth-token": "{\"access_token\":\"b\"}" } }, { ...mine, origin: base });
  assert.deepEqual(answer.body, { ok: true, took: true, who: "member" });
  assert.deepEqual((await savedRoles(root)).map((r) => [r.name, r.borrowed]), [["member", true]]);
  assert.equal((await stat(join(kept, "member.json"))).mode & 0o777, 0o600, "private to this user");
  assert.ok(!JSON.stringify(answer.body).includes("access_token"), "nothing of it comes back");
  // Its pages were tried with a demo login before: the pass after that one
  for (let i = 0; i < 400 && !passes.at(-1).borrowed.length; i++) await new Promise((r) => setTimeout(r, 5));
  await settle();
  assert.equal(journey("member").signin, "ok");
  assert.equal(journey("member").borrowed, true, "said on the journey");
  assert.deepEqual(passes.at(-1).borrowed, ["member"], "the picture browser is told the sign-in isn't its own to renew");
  assert.ok(passes.at(-1).targets.includes("member /dashboard"));
  // The same again: nothing to do
  answer = await post(at, { ...body, storage: { ...body.storage, "sb-app-auth-token": "{\"access_token\":\"b\"}" } }, mine);
  assert.deepEqual(answer.body, { ok: true, took: true, who: "member", same: true });
  assert.equal(checked.length, 2);
  // Renewed in the person's browser: the new copy follows
  answer = await post(at, { ...body, storage: { "sb-app-auth-token": "{\"access_token\":\"c\"}" } }, mine);
  assert.equal(answer.body.took, true);
  assert.equal(checked.length, 3);
  assert.match(await readFile(join(kept, "member.json"), "utf8"), /access_token\\":\\"c/);

  // Don't use it: the copy goes, and no other is taken until the person says so
  const drop = `${base}/vibegarden/signin/drop`;
  assert.equal((await post(drop, { who: "member" }, { "content-type": "application/json" })).status, 403);
  assert.equal((await post(drop, { who: "../member" }, json)).status, 400);
  assert.equal((await post(drop, { who: "member" }, json)).status, 200);
  assert.deepEqual(await savedRoles(root), []);
  assert.equal(journey("member").signin, "none");
  assert.equal(garden.graph.borrowing, "off");
  assert.deepEqual((await post(at, body, mine)).body, { ok: true, took: false, off: true });
  assert.equal((await post(drop, { who: "member" }, json)).status, 404, "nothing borrowed to drop");
  // Use this browser's sign-in: taking is on again
  getsIn = false;
  assert.equal((await post(at, { ...body, use: true }, mine)).body.took, false, "refused before, and the same: not opened again");
  assert.equal(checked.length, 3);
  assert.equal((await post(at, { ...body, use: true, again: true }, mine)).body.took, false);
  assert.equal(checked.length, 4, "asked again, it is tried once more");
  assert.equal(garden.graph.borrowing, "off", "one that doesn't get in turns nothing back on");
  getsIn = true;
  answer = await post(at, { ...body, use: true, again: true }, mine);
  assert.equal(answer.body.took, true);
  assert.equal(garden.graph.borrowing, undefined);
  assert.equal(journey("member").borrowed, true);

  // A sign-in the person made in a window of its own is theirs: nothing is taken over it
  await writeFile(join(kept, "member.json"), JSON.stringify({ cookies: [], origins: [] }));
  await rm(join(kept, "member.borrowed"));
  await garden.signedIn();
  const before = checked.length;
  assert.equal((await post(at, { storage: { fresh: "1" }, seen: [] }, mine)).body.took, false);
  assert.equal(checked.length, before);

  // Never in a builder's preview, and not with VIBEGARDEN_BORROW=0
  const preview = createHost({ repo: root, out: join(root, "..", "out-take-preview"), preview: true });
  t.after(() => preview.close());
  assert.equal(preview.take, null);
  assert.equal(preview.route({ method: "POST", path: "/vibegarden/signin/take", host: "abc.lovableproject.com", address: "10.0.0.7" }).type, "not-allowed");
  process.env.VIBEGARDEN_BORROW = "0";
  const off = createHost({ repo: root, out: join(root, "..", "out-take-off") });
  delete process.env.VIBEGARDEN_BORROW;
  t.after(() => off.close());
  assert.equal(off.take, null);
});

test("the garden inside the app's dev server hears the app's own cookies on the person's requests to it, HttpOnly ones too (F3)", async (t) => {
  const root = await folder(t, { ...APP, "src/App.tsx": routes("/", "/dashboard"), "src/pages/P1.tsx": page });
  const sessions = join(root, "..", "sessions-heard");
  const was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = sessions;
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  // One server for the app and the garden, as a dev server with the garden inside it
  let host = null;
  const server = createServer((req, res) => { if (!host?.handleNode(req, res)) res.end("ok"); });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${server.address().port}`;
  const takePictures = async (opts) => {
    for (const x of opts.targets) {
      const at = new Date().toISOString();
      if (x.role === "guest" && x.path === "/dashboard") opts.onPicture({ role: x.role, path: x.path, status: "redirected", landed: "/login", signin: true, at });
      else opts.onPicture({ role: x.role, path: x.path, status: "captured", at, screenshot: `shots/${x.role}${x.path.replace(/\W/g, "-")}.png`, profiles: {}, outcomes: {}, links: [] });
    }
  };
  const out = join(root, "..", "out-heard");
  const garden = createGarden({ repo: root, out, appUrl: base, pictures: true, takePictures, throttleMs: 0 });
  const checked = [];
  host = createHost({ repo: root, out, garden, signinOpens: async (state, hrefs) => { checked.push({ state, hrefs }); return true; } });
  t.after(() => { host.close(); server.close(); });
  await garden.start();
  for (let i = 0; i < 400 && !garden.picturing; i++) await new Promise((r) => setTimeout(r, 5));
  for (let i = 0; i < 400 && (garden.picturing || !garden.graph); i++) { await garden.picturing; await new Promise((r) => setTimeout(r, 5)); }
  assert.equal(garden.graph.roles.find((r) => r.name === "member")?.signin, "none");

  // Not the person's browser (no sec-fetch-site), nor bubble.js, which the garden's own browsers ask for too
  const cookie = "acme_session=Fe26.2**opaque";
  await get(`${base}/vibegarden/status.json`, { headers: { cookie } });
  await get(`${base}/vibegarden/bubble.js`, { headers: { cookie, "sec-fetch-site": "same-origin" } });
  assert.equal((await get(`${base}/vibegarden/signin/heard`, { headers: { cookie, "sec-fetch-site": "same-origin" } })).status, 403, "the ping needs the page's token");
  await new Promise((r) => setTimeout(r, 3500));
  assert.equal(checked.length, 0, "nothing heard");
  // The bubble's status.json, from the person's browser, with no take after it
  await get(`${base}/vibegarden/status.json`, { headers: { cookie, "sec-fetch-site": "same-origin" } });
  for (let i = 0; i < 100 && !garden.graph.roles.find((r) => r.name === "member")?.borrowed; i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(checked.length, 1, "offered by the host itself, a moment later");
  assert.deepEqual(checked[0].hrefs, [`${base}/dashboard`]);
  assert.deepEqual(checked[0].state.cookies.map((c) => [c.name, c.httpOnly]), [["acme_session", true]]);
  assert.equal(garden.graph.roles.find((r) => r.name === "member").borrowed, true, "taken with no click");
  // The ping answers nothing
  const ping = await get(`${base}/vibegarden/signin/heard`, { headers: { cookie, "sec-fetch-site": "same-origin", [TAKE_HEADER]: host.take.token } });
  assert.equal(ping.status, 204);
  assert.equal(ping.body, "");
});

// ---------- Vite ----------------------------------------------------------------------------------
test("this browser's sign-in for another user, by name and only when asked; status.json hands the bubble where to give it while one is wanted", async (t) => {
  const root = await folder(t, { ...APP, "src/App.tsx": routes("/", "/dashboard", "/admin", "/admin/users"), "src/pages/P2.tsx": page, "src/pages/P3.tsx": page });
  const app = createServer((req, res) => res.end("ok"));
  await new Promise((done) => app.listen(0, "127.0.0.1", done));
  t.after(() => app.close());
  const sessions = join(root, "..", "sessions-take-admin");
  const was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = sessions;
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  const appUrl = `http://127.0.0.1:${app.address().port}`;
  const takePictures = async (opts) => {
    for (const x of opts.targets) {
      const at = new Date().toISOString();
      if (x.role === "guest" && x.path === "/dashboard") opts.onPicture({ role: x.role, path: x.path, status: "redirected", landed: "/login", signin: true, at });
      else opts.onPicture({ role: x.role, path: x.path, status: "captured", at, screenshot: `shots/${x.role}${x.path.replace(/\W/g, "-")}.png`, profiles: {}, outcomes: {}, links: [] });
    }
  };
  const out = join(root, "..", "out-take-admin");
  const garden = createGarden({ repo: root, out, appUrl, pictures: true, takePictures, throttleMs: 0 });
  const checked = [];
  const signinOpens = async (state, hrefs) => { checked.push(hrefs); return true; };
  const host = createHost({ repo: root, out, garden, signinOpens });
  const server = createServer((req, res) => { if (!host.handleNode(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { host.close(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const settle = async () => { for (let i = 0; i < 400 && (garden.picturing || !garden.graph); i++) { await garden.picturing; await new Promise((r) => setTimeout(r, 5)); } };
  await garden.start();
  // start() only queues the first pass: wait for it to begin, or settle sees nothing running
  for (let i = 0; i < 400 && !garden.picturing; i++) await new Promise((r) => setTimeout(r, 5));
  await settle();
  const journey = (name) => garden.graph.roles.find((r) => r.name === name);
  assert.equal(journey("admin")?.signin, "none", "the /admin area is Admin's journey, with no sign-in");
  assert.deepEqual(garden.graph.roles.map((r) => r.name), ["guest", "member", "admin"], "a visitor stopped outside the area brings Member, before the area's account");
  const status = async () => JSON.parse((await get(`${base}/vibegarden/status.json`, { host: "localhost" })).body);
  assert.deepEqual((await status()).take, { url: "/vibegarden/signin/", header: TAKE_HEADER, token: host.take.token }, "while Member's is wanted, the bubble is told where to hand it");

  const at = `${base}/vibegarden/signin/take`;
  const mine = { "content-type": "application/json", [TAKE_HEADER]: host.take.token, cookie: "session=abc" };
  const body = { storage: { "sb-app-auth-token": "{\"access_token\":\"a\"}" }, seen: [] };
  assert.equal((await post(at, { ...body, who: "../admin" }, mine)).status, 400);
  assert.deepEqual((await post(at, { ...body, who: "admin" }, mine)).body, { ok: true, took: false }, "not asked for: nothing taken for Admin");
  assert.equal(checked.length, 0);
  const answer = await post(at, { ...body, who: "admin", use: true }, mine);
  assert.deepEqual(answer.body, { ok: true, took: true, who: "admin" });
  assert.equal(checked[0][0], `${appUrl}/admin`, "judged by Admin's own area first");
  assert.deepEqual((await savedRoles(root)).map((r) => [r.name, r.borrowed]), [["admin", true]]);
  await settle();
  assert.equal(journey("admin").borrowed, true);
  assert.deepEqual((await status()).take.also, ["admin"], "its copy follows the browser's with no click");
  // Asked for again with the same: nothing to do; the person said not to use it: nothing for the bubble
  assert.equal((await post(at, { ...body, who: "admin" }, mine)).body.same, true);
  assert.equal((await post(`${base}/vibegarden/signin/drop`, { who: "admin" }, { "content-type": "application/json", [TAKE_HEADER]: host.take.token })).status, 200);
  assert.equal((await status()).take, undefined);
});

test("Vite: the dev server serves /vibegarden and its stream, a route edit brings a new snapshot, and a build has no trace of the plugin", async (t) => {
  // Registered before the folders, so the server closes before their cleanup removes a folder Vite still writes to
  let server;
  t.after(() => server?.close());
  const root = await folder(t, { ...APP, "public/favicon.svg": `<svg xmlns="http://www.w3.org/2000/svg"><!--${"x".repeat(41 * 1024)}--></svg>` });
  const out = await folder(t, { "shots/home.png": "0123456789", "shots/live-guest-1-a-desktop.jpg": "jpeg", "shots/live-guest-1-a-desktop.parts.json": '{"viewport":[1280,800],"items":[]}', "clips/recording.webm": "clip", "private.png": "private" });
  await symlink(join(out, "private.png"), join(out, "shots", "private.png"));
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
  assert.match(bubbleScript.body, /const FONT = "data:font\/woff2;base64,/, "the bubble carries the garden's typeface");
  assert.equal((await get(`${base}/vibegarden/bubble.js`, { host: "evil.example" })).status, 403);
  const moved = await get(`${base}/vibegarden`);
  assert.equal(moved.status, 200);
  const html = await get(`${base}/vibegarden/`);
  assert.equal(html.status, 200);
  assert.match(html.body, /<base href="\/vibegarden\/media\/">/);
  const liveConfig = /const LIVE = (\{.*?\});/.exec(html.body);
  assert.ok(liveConfig, "the garden includes its live configuration");
  const live = JSON.parse(liveConfig[1]);
  assert.equal(live.events, "/vibegarden/events");
  assert.equal(live.media, "/vibegarden/media/");
  assert.equal(live.frame, "/vibegarden/frame");
  assert.equal(live.parts, "/vibegarden/parts");
  assert.equal(live.visual.url, "/vibegarden/visual");
  assert.match(live.visual.token, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  assert.equal(live.mend.url, "/vibegarden/mend/");
  assert.equal(live.mend.header, "x-vibegarden-mend");
  assert.equal(live.take.url, "/vibegarden/signin/");
  assert.equal(live.take.header, "x-vibegarden-take");
  assert.deepEqual([live.send.url, live.send.header], ["/vibegarden/send", "x-vibegarden-send"]);
  for (const { token } of [live.mend, live.take, live.send]) assert.match(token, /^[0-9a-f]{32}$/);
  if (live.take.appPort !== null) assert.match(live.take.appPort, /^\d+$/);
  assert.equal((await get(`${base}/vibegarden/`, { host: "evil.example" })).status, 403);

  const media = `${base}/vibegarden/media/shots`;
  const shot = await get(`${media}/home.png`, { headers: { range: "bytes=2-5" } });
  assert.equal(shot.status, 206);
  assert.equal(shot.headers["content-range"], "bytes 2-5/10");
  assert.equal(shot.body, "2345");
  assert.equal((await get(`${media}/private.png`)).status, 404, "a link out of the folder isn't followed");
  assert.equal((await get(`${media}/home.png`, { headers: { range: "bytes=20-" } })).status, 416);
  assert.equal((await get(`${base}/vibegarden/media/clips/recording.webm`)).status, 404, "pictures only: clips went to stash/ with the replay");
  // A live picture and its parts are kept by the browser: their names carry their pass
  const jpeg = await get(`${media}/live-guest-1-a-desktop.jpg`), parts = await get(`${media}/live-guest-1-a-desktop.parts.json`);
  assert.deepEqual([jpeg.status, jpeg.headers["content-type"], jpeg.headers["cache-control"]], [200, "image/jpeg", "private, max-age=31536000, immutable"]);
  assert.deepEqual([parts.status, parts.headers["content-type"], parts.headers["cache-control"]], [200, "application/json; charset=utf-8", "private, max-age=31536000, immutable"]);
  assert.deepEqual(JSON.parse(parts.body), { viewport: [1280, 800], items: [] });
  assert.equal((await get(`${media}/home.png`)).headers["cache-control"], "no-store", "an older picture's name isn't its pass");

  const stream = events(`${base}/vibegarden/events`);
  t.after(() => stream.close());
  // (the tree comes first, and what else is read from the code, the icon among it, on a graph after)
  const first = await stream.until((e) => e.graph?.icon && e.stage === null);
  assert.deepEqual(pagePaths(first.graph), ["/", "/pricing"]);
  // The app's icon, too big to travel in a snapshot: served beside the pictures
  assert.match(first.graph.icon, /^shots\/icon-[0-9a-f]{12}\.svg$/);
  const icon = await get(`${base}/vibegarden/media/${first.graph.icon}`);
  assert.deepEqual([icon.status, icon.headers["content-type"], icon.headers["cache-control"]], [200, "image/svg+xml", "private, max-age=31536000, immutable"]);
  assert.match(icon.headers["content-security-policy"], /default-src 'none'.*sandbox/, "a drawing opened by itself runs no script");
  // A page left open through a dev server restart takes the new tokens from the stream
  assert.deepEqual(first.tokens, { take: live.take.token, mend: live.mend.token, send: live.send.token, allow: live.allow.token, visual: live.visual.token });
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
  await tempHome(t);
  const root = await folder(t, { ...APP, "package.json": { name: "next-app", dependencies: { next: "15" } }, "app/page.tsx": page, "app/pricing/page.tsx": page });
  t.after(async () => { const key = Symbol.for("vibegarden.next.host"); (await globalThis[key])?.close(); delete globalThis[key]; });
  const ask = (path, options = {}, headers = {}) => GET(new Request(`http://localhost:3000${path}`, { headers: { host: "localhost:3000", ...headers } }), { cwd: root, ...options });
  assert.equal((await ask("/vibegarden/", { env: "production" })).status, 404);
  assert.equal((await ask("/vibegarden/", { env: "test" })).status, 404);
  assert.equal((await ask("/vibegarden/", { env: "development" })).status, 200, "at once, before the code is read");
  // The tree, once the garden has read the code
  await (await globalThis[Symbol.for("vibegarden.next.host")]).garden.start();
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
  await tempHome(t);
  const root = await folder(t, { ...APP, "package.json": { name: "next-preview-app", dependencies: { next: "15" } }, "app/page.tsx": page, "app/pricing/page.tsx": page });
  t.after(async () => { const key = Symbol.for("vibegarden.next.preview-host"); (await globalThis[key])?.close(); delete globalThis[key]; });
  const ask = (env) => NEXT_PREVIEW.GET(new Request("https://abc.replit.dev/vibegarden/", { headers: { host: "abc.replit.dev", "x-forwarded-for": "34.1.2.3" } }), { cwd: root, env });
  assert.equal((await ask("production")).status, 404);
  assert.equal((await ask("development")).status, 200, "at once, before the code is read");
  // The tree, once the garden has read the code
  await (await globalThis[Symbol.for("vibegarden.next.preview-host")]).garden.start();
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

// A server on a port of its own, and a port nothing answers on
const serving = async (handler) => { const s = createServer(handler); await new Promise((done) => s.listen(0, "127.0.0.1", done)); return s; };
const stopped = (server) => new Promise((done) => { server.closeAllConnections(); server.close(done); });
async function freePort() {
  const s = await serving(() => {});
  const { port } = s.address();
  await stopped(s);
  return port;
}
// The notices a stream has heard, each once as it changed
const notices = (stream) => stream.seen.map((e) => e.notice ?? null).filter((n, i, all) => i === 0 || n !== all[i - 1]);

test("the live garden moves to the app when it comes up on another port: no restart, the garden asks the new address, and the notice goes", async (t) => {
  const root = await folder(t, APP);
  const dead = await freePort();
  const live = { origin: `http://localhost:${dead}` }, moves = [], said = [], looked = [];
  let found = null;
  const garden = createGarden({ repo: root, out: join(root, "..", "out-moving"), appUrl: () => live.origin, pictures: false });
  const proxy = await startProxy({
    dir: root, at: new URL(live.origin), port: 0, out: join(root, "..", "out-moving"), garden, healthMs: 30, say: (line) => said.push(line),
    running: async (dir) => { looked.push(dir); return found; },
    onTarget: (origin) => { moves.push(origin); live.origin = origin; },
  });
  t.after(() => proxy.close());
  const stream = events(`${proxy.address}/vibegarden/events`);
  t.after(() => stream.close());
  // The first pick never answered: said from the first check, and looked for at once
  await stream.until((e) => e.notice === `Your app isn't running at :${dead}`);
  assert.ok(looked.length >= 1 && looked.every((dir) => dir === root), "the app is looked for in its own folder");
  assert.equal((await get(`${proxy.address}/pricing`)).status, 502);
  assert.equal(await garden.appAddress(), `http://localhost:${dead}`);
  assert.deepEqual(moves, []);

  const app = await serving((req, res) => { res.writeHead(200, { "content-type": "text/plain" }); res.end(`app saw ${req.url} for ${req.headers.host}`); });
  t.after(() => stopped(app));
  const appPort = app.address().port;
  found = new URL(`http://localhost:${appPort}`);
  await stream.until((e) => e.notice === null && moves.length > 0);
  assert.deepEqual(moves, [`http://localhost:${appPort}`], "onTarget hears the move, once");
  assert.equal(proxy.target.origin, `http://localhost:${appPort}`);
  assert.equal(await garden.appAddress(), `http://localhost:${appPort}`, "the garden asks the app where it is now");
  assert.equal((await get(`${proxy.address}/pricing`)).body, `app saw /pricing for localhost:${appPort}`, "and so does the proxy, with no restart");
  assert.equal(said.at(-1), `Your app, through the same address: ${proxy.address} → http://localhost:${appPort}`);
  assert.equal(stream.seen[0].app, `http://localhost:${dead}`);
  // (the last message that names it: one of the app's traffic, which names no
  // address, comes once the tree is read, after the move on a busy machine)
  assert.equal(stream.seen.findLast((e) => "app" in e)?.app, `http://localhost:${appPort}`, "an open page hears the app's new address");
  // An app that answers is not looked for
  const before = looked.length;
  await tick(120);
  assert.equal(looked.length, before);

  // A proxy told its address stays on it, and one with no onTarget tells its own garden
  const named = await startProxy({ dir: root, url: `http://localhost:${dead}`, port: 0, out: join(root, "..", "out-named"), healthMs: 30, garden: readingGarden(), running: async () => assert.fail("a named address is never left") });
  await tick(120);
  assert.equal(named.target.port, String(dead));
  await named.close();
  const told = [];
  const own = await startProxy({ dir: root, at: new URL(`http://localhost:${dead}`), port: 0, out: join(root, "..", "out-own"), healthMs: 30, garden: readingGarden({ appAt: (origin) => told.push(origin) }), running: async () => found });
  assert.equal(own.target.port, String(appPort), "moved by the first check");
  assert.ok(told.includes(`http://localhost:${appPort}`));
  // The proxy's own port is never taken for the app
  found = new URL(own.address);
  await stopped(app);
  await tick(30 * (MISSES + 3));
  assert.equal(own.target.port, String(appPort));
  await own.close();
});

test("the garden is told when the app stops answering and when it answers again, and every page hears where the app is", async (t) => {
  const root = await folder(t, APP);
  let app = await serving((req, res) => res.end("app"));
  const port = app.address().port, origin = `http://localhost:${port}`, heard = [];
  const garden = readingGarden({ appGone: (at) => heard.push(["down", at]), appDown: () => assert.fail("appGone is the one asked"), appBack: (at) => heard.push(["back", at]) });
  const proxy = await startProxy({ dir: root, url: origin, port: 0, out: join(root, "..", "out-told"), garden, healthMs: 3600000 });
  t.after(async () => { await proxy.close(); await stopped(app); });
  const stream = events(`${proxy.address}/vibegarden/events`);
  t.after(() => stream.close());
  // The stream's first message and the page itself say where the app is
  await stream.until((e) => "notice" in e);
  assert.equal(stream.seen[0].app, origin);
  assert.match((await get(`${proxy.address}/vibegarden/`)).body, new RegExp(`"app":"${origin}"`));
  // Back is said at every answer (a garden that never thought the app gone
  // does nothing with it); gone only when it is
  const gone = () => heard.filter(([what]) => what === "down");
  assert.deepEqual(gone(), [], "an app that answers is never said to be gone");
  await stopped(app);
  const before = heard.length;
  for (let i = 0; i < MISSES - 1; i++) await proxy.check();
  assert.equal(heard.length, before, "nothing before the garden says it is down");
  await proxy.check();
  await proxy.check();
  assert.deepEqual(heard.slice(before), [["down", origin]], "told once, as the notice appears");
  app = createServer((req, res) => res.end("app"));
  await new Promise((done) => app.listen(port, "127.0.0.1", done));
  await proxy.check();
  await proxy.check();
  assert.deepEqual(heard.at(-1), ["back", origin], "and when it answers again");
  assert.deepEqual(gone(), [["down", origin]]);
  await stream.until((e) => e.notice === null && stream.seen.some((x) => x.notice));
  assert.ok(stream.seen.every((e) => e.app === origin), "every message carries the app's address");
  // A garden with neither method is left alone
  const plain = await startProxy({ dir: root, url: `http://localhost:${await freePort()}`, port: 0, out: join(root, "..", "out-untold"), garden: readingGarden(), healthMs: 3600000 });
  await plain.check();
  await plain.close();
});

test("an app that misses one check is not said to be down; three in a row are, and one answer clears it", async (t) => {
  assert.equal(MISSES, 3);
  const root = await folder(t, APP);
  let app = await serving((req, res) => res.end("app"));
  const port = app.address().port, down = `Your app isn't running at :${port}`;
  // The checks are this test's to make: the proxy's own come an hour apart
  const proxy = await startProxy({ dir: root, url: `http://localhost:${port}`, port: 0, out: join(root, "..", "out-misses"), garden: readingGarden(), healthMs: 3600000 });
  t.after(async () => { await proxy.close(); await stopped(app); });
  const stream = events(`${proxy.address}/vibegarden/events`);
  t.after(() => stream.close());
  await stream.until((e) => "notice" in e);
  assert.deepEqual(notices(stream), [null]);
  // The proxy's own check, run when asked: what its timer runs
  const check = proxy.check;
  await stopped(app);
  await check();
  await check();
  await tick();
  assert.deepEqual(notices(stream), [null], "two misses say nothing");
  app = createServer((req, res) => res.end("app"));
  await new Promise((done) => app.listen(port, "127.0.0.1", done));
  await check();
  await stopped(app);
  await check();
  await check();
  await tick();
  assert.deepEqual(notices(stream), [null], "an answer between them starts the count again");
  await check();
  await stream.until((e) => e.notice === down);
  app = createServer((req, res) => res.end("app"));
  await new Promise((done) => app.listen(port, "127.0.0.1", done));
  await check();
  await stream.until((e) => e.notice === null && stream.seen.some((s) => s.notice === down) && stream.seen.indexOf(e) > stream.seen.findIndex((s) => s.notice === down));
  assert.deepEqual(notices(stream), [null, down, null], "one answer clears it");
});

test("an app that gives no word in time is not taken for one that stopped: a held-up loop still hears it, and only five silent checks in a row say it is down", async (t) => {
  assert.equal(SILENT, 5);
  // A connection made while this process was held up is heard, not timed out
  const listening = await serving((req, res) => res.end("app"));
  t.after(() => stopped(listening));
  const word = asked("127.0.0.1", listening.address().port);
  for (const end = Date.now() + 700; Date.now() < end;);
  assert.equal(await word, "up", "the connection came in while the loop was held up");
  assert.equal(await asked("127.0.0.1", await freePort()), "refused");

  const root = await folder(t, APP), port = await freePort(), origin = `http://localhost:${port}`, heard = [];
  let says = "up";
  const garden = readingGarden({ appGone: () => heard.push("down"), appBack: () => heard.push("back") });
  const proxy = await startProxy({ dir: root, url: origin, port: 0, out: join(root, "..", "out-silent"), garden, healthMs: 3600000, ask: async () => says });
  t.after(() => proxy.close());
  const stream = events(`${proxy.address}/vibegarden/events`);
  t.after(() => stream.close());
  await stream.until((e) => "notice" in e);
  const gone = () => heard.filter((what) => what === "down").length;
  // A busy machine: four checks in a row hear nothing, then one answers
  says = "silent";
  for (let i = 0; i < SILENT - 1; i++) await proxy.check();
  says = "up";
  await proxy.check();
  await tick();
  assert.deepEqual([notices(stream), gone()], [[null], 0], "never said to be down, and no lane is cut");
  // Silent and refused together: three refusals are the app's own word
  for (const said of ["silent", "refused", "silent", "refused"]) { says = said; await proxy.check(); }
  assert.equal(gone(), 0);
  says = "refused";
  await proxy.check();
  await stream.until((e) => e.notice === `Your app isn't running at :${port}`);
  assert.equal(gone(), 1);
  says = "up";
  await proxy.check();
  await stream.until((e) => e.notice === null && stream.seen.some((x) => x.notice));
  // Nothing at all for five checks: it is down
  says = "silent";
  for (let i = 0; i < SILENT - 1; i++) await proxy.check();
  assert.equal(gone(), 1);
  await proxy.check();
  assert.equal(gone(), 2);
  // An app that never answered is said to be down from the first refusal, not from a silence
  says = "silent";
  const fresh = await startProxy({ dir: root, url: origin, port: 0, out: join(root, "..", "out-silent-first"), garden: readingGarden({ appGone: () => heard.push("first down") }), healthMs: 3600000, ask: async () => says });
  t.after(() => fresh.close());
  assert.equal(heard.includes("first down"), false);
  says = "refused";
  await fresh.check();
  assert.equal(heard.includes("first down"), true);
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

test("the proxy lets go of the app when the browser leaves, and of the browser when the app's answer stops halfway", async (t) => {
  const root = await folder(t, APP);
  const app = await leavingApp(t);
  const proxy = await startProxy({ dir: root, url: `http://127.0.0.1:${app.port}`, port: 0, out: join(root, "..", "out-proxy-leaving") });
  t.after(() => proxy.close());
  const port = Number(new URL(proxy.address).port), host = `localhost:${port}`;
  for (let i = 0; i < 5; i++) await leaveStream(port, host);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(app.open, 0, "no stream held open for a browser that left");
  assert.equal(await howItEnds(port, host), "cut off");
});

test("the bubble on a page a server writes: before its last </body>, its length corrected; nothing else touched", async (t) => {
  assert.equal(withBubble("<html><body><p>Hi</p></body></html>"), `<html><body><p>Hi</p>${BUBBLE_TAG}</body></html>`);
  assert.equal(withBubble("<!doctype html><p>no body"), `<!doctype html><p>no body${BUBBLE_TAG}`);
  assert.equal(withBubble(`<html><body>${BUBBLE_TAG}</body></html>`), null, "already there");
  const page = "<!doctype html><html><body><h1>Caf\u00e9</h1></body></html>";
  const answers = {
    "/page": (res) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-length": Buffer.byteLength(page) }); res.end(page); },
    "/chunks": (res) => { res.setHeader("content-type", "text/html"); res.write("<html><body>"); res.write(Buffer.from("<p>streamed</p>")); res.end("</body></html>"); },
    "/json": (res) => { res.writeHead(200, { "content-type": "application/json" }); res.end('{"a":1}'); },
    "/gzip": (res) => { res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" }); res.end(gzipSync(page)); },
    "/same": (res) => { res.writeHead(304, { "content-type": "text/html" }); res.end(); },
    "/fragment": (res) => { res.writeHead(200, { "content-type": "text/html" }); res.end("<li>one</li>"); },
    "/big": (res) => { res.writeHead(200, { "content-type": "text/html" }); res.write("<html><body>"); res.end("x".repeat(2000) + "</body></html>"); },
  };
  const server = createServer((req, res) => { injectBubble(req, res, { max: 1000 }); answers[req.url](res); });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const html = { accept: "text/html,application/xhtml+xml,*/*;q=0.8" };
  const got = await get(`${base}/page`, { headers: html });
  assert.equal(got.body, page.replace("</body>", `${BUBBLE_TAG}</body>`));
  assert.equal(Number(got.headers["content-length"]), Buffer.byteLength(got.body));
  assert.equal((await get(`${base}/chunks`, { headers: html })).body, `<html><body><p>streamed</p>${BUBBLE_TAG}</body></html>`);
  assert.equal((await get(`${base}/page`)).body, page, "a request that isn't a page's");
  assert.equal((await get(`${base}/json`, { headers: html })).body, '{"a":1}');
  assert.equal((await get(`${base}/gzip`, { headers: html })).headers["content-encoding"], "gzip");
  const same = await get(`${base}/same`, { headers: html });
  assert.deepEqual([same.status, same.body], [304, ""]);
  assert.equal((await get(`${base}/fragment`, { headers: html })).body, "<li>one</li>");
  assert.doesNotMatch((await get(`${base}/big`, { headers: html })).body, /bubble/, "too large to hold");
});

test("the bubble on a page sent piece by piece: nothing is held, and the line goes before the end, once", async (t) => {
  const type = { "content-type": "text/html; charset=utf-8" }, open = '<!DOCTYPE html><html><body><p>é</p>', close = "</body></html>", told = {};
  const answers = {
    "/stream": (res) => { res.writeHead(200, type); res.flushHeaders(); res.write(open); told.go = () => { res.write("<p>late</p>"); res.end(close); }; },
    "/counted": (res) => { const all = open + close; res.writeHead(200, { ...type, "Content-Length": Buffer.byteLength(all), "set-cookie": ["a=1", "b=2"] }); res.end(all); },
    "/flat": (res) => { res.writeHead(200, "Fine", ["Content-Type", "text/html", "content-length", "39", "x-a", "1"]); res.end(Buffer.from(open + close).subarray(0, 39)); },
    "/set": (res) => { const all = open + close; res.setHeader("content-type", "text/html"); res.setHeader("content-length", Buffer.byteLength(all)); res.end(all, () => { told.called = true; }); },
    "/strict": (res) => { res.writeHead(200, { ...type, "content-security-policy": "script-src 'nonce-ab+/1=' 'strict-dynamic'" }); res.write(open); res.end(close); },
    "/has": (res) => { res.writeHead(200, type); res.write(open + BUBBLE_TAG); res.end(close); },
    "/split": (res) => { res.writeHead(200, type); res.write(`${open}</bo`); res.write("dy></html>"); res.end(); },
    "/said": (res) => { res.writeHead(200, type); res.write(`${open}<script>x("</body>")</script>`); res.end(close); },
    "/piece": (res) => { res.writeHead(200, type); res.end("<p>a piece</p></body>"); },
    "/json": (res) => { res.writeHead(200, { "content-type": "application/json", "content-length": "9" }); res.end('"</body>"'); },
    "/zip": (res) => { res.writeHead(200, { ...type, "content-encoding": "gzip" }); res.end(close); },
    "/empty": (res) => { res.writeHead(304, type); res.end(); },
  };
  const server = createServer((req, res) => { passBubble(req, res); answers[req.url](res); });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => { server.closeAllConnections(); server.close(done); }));
  const base = `http://127.0.0.1:${server.address().port}`, html = { accept: "text/html" };
  const ask = async (path, headers = html) => { const r = await fetch(base + path, { headers }); return { status: r.status, headers: r.headers, body: await r.text() }; };
  // The first piece is here while the page is still being written
  const streamed = await fetch(`${base}/stream`, { headers: html }), reader = streamed.body.getReader(), words = new TextDecoder();
  assert.equal(words.decode((await reader.read()).value), open);
  told.go();
  let rest = "";
  for (let next = await reader.read(); !next.done; next = await reader.read()) rest += words.decode(next.value);
  assert.equal(rest, `<p>late</p>${BUBBLE_TAG}${close}`);
  const whole = `${open}${BUBBLE_TAG}${close}`, counted = await ask("/counted");
  assert.equal(counted.body, whole, "longer than the length it gave");
  assert.deepEqual(counted.headers.getSetCookie(), ["a=1", "b=2"]);
  assert.match((await ask("/flat")).body, /bubble\.js/);
  assert.equal((await ask("/set")).body, whole);
  assert.equal(told.called, true);
  assert.equal((await ask("/strict")).body, `${open}${BUBBLE_TAG.replace("<script ", '<script nonce="ab+/1=" ')}${close}`);
  assert.equal((await ask("/has")).body, whole, "there already, in an earlier piece");
  assert.equal((await ask("/split")).body, `${open}${close}${BUBBLE_TAG}`);
  assert.equal((await ask("/said")).body, `${open}<script>x("</body>")</script>${BUBBLE_TAG}${close}`);
  for (const [path, body] of [["/piece", "<p>a piece</p></body>"], ["/json", '"</body>"'], ["/empty", ""]]) assert.equal((await ask(path)).body, body, path);
  assert.equal((await ask("/counted", { accept: "*/*" })).body, open + close, "not a browser's page");
  const zip = await new Promise((done) => request(`${base}/zip`, { headers: html }, (res) => { let body = ""; res.on("data", (c) => { body += c; }); res.on("end", () => done(body)); }).end());
  assert.equal(zip, close, "a compressed page goes as it came");
});

test("the proxy puts the bubble on the app's pages, asked for uncompressed, and on nothing else", async (t) => {
  const root = await folder(t, APP);
  const seen = [];
  const app = createServer((req, res) => {
    seen.push(req.headers["accept-encoding"] ?? null);
    if (req.url === "/api") { res.writeHead(200, { "content-type": "application/json" }); res.end("{}"); return; }
    res.writeHead(200, { "content-type": "text/html" });
    res.end("<html><body><h1>App</h1></body></html>");
  });
  await new Promise((done) => app.listen(0, "127.0.0.1", done));
  t.after(() => app.close());
  const proxy = await startProxy({ dir: root, url: `http://localhost:${app.address().port}`, port: 0, out: join(root, "..", "out-proxy-bubble") });
  t.after(() => proxy.close());
  const page = await get(`${proxy.address}/pricing`, { headers: { accept: "text/html", "accept-encoding": "gzip, br" } });
  assert.equal(page.body, `<html><body><h1>App</h1>${BUBBLE_TAG}</body></html>`);
  assert.equal(seen[0], null, "the app is asked for the page uncompressed");
  assert.equal((await get(`${proxy.address}/api`, { headers: { accept: "application/json", "accept-encoding": "gzip" } })).body, "{}");
  assert.equal(seen[1], "gzip", "anything else as it came");
});

test("Vite: a page the server renders itself (no index.html of the app's own) carries the bubble", async (t) => {
  const root = await folder(t, Object.fromEntries(Object.entries(APP).filter(([name]) => name !== "index.html")));
  const out = await folder(t, {});
  // As SvelteKit and React Router's framework mode do: their own middleware writes the page
  const ssr = { name: "ssr", configureServer(server) { return () => server.middlewares.use((req, res) => { res.setHeader("content-type", "text/html"); res.end("<!doctype html><html><body><main>rendered</main></body></html>"); }); } };
  const server = await createVite({ root, configFile: false, logLevel: "silent", plugins: [vibegarden({ out }), ssr], server: { port: 0, host: "127.0.0.1", strictPort: false } });
  try {
    await server.listen();
    const base = `http://localhost:${server.httpServer.address().port}`;
    assert.equal((await get(`${base}/events/42`, { headers: { accept: "text/html" } })).body, `<!doctype html><html><body><main>rendered</main>${BUBBLE_TAG}</body></html>`);
  } finally {
    await server.close();
  }
});

// ---------- init ----------------------------------------------------------------------------------
// Never a real browser, a real window or this machine's dev servers: each
// test that wants them passes its own
const init = (argv, options = {}) => realInit(argv, { browser: async () => {}, sql: async () => {}, open: async () => assert.fail("init opened a window in a test"), running: async () => null, serves: async () => true, ...options });
// A copy of vibegarden installed in the app, as a registry install leaves it
const OWN_VERSION = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).version;
const installedAt = (version) => ({ "node_modules/vibegarden/package.json": { name: "vibegarden", version, exports: { "./package.json": "./package.json" } } });
const INSTALLED = installedAt(OWN_VERSION);
const without = (files, ...names) => Object.fromEntries(Object.entries(files).filter(([name]) => !names.includes(name)));
// What init writes for the coding agent in an app with neither
const NOTED = ["AGENTS.md", "CLAUDE.md", join(".vibegarden", ".gitignore")];
test("init adds the plugin to a plain vite.config and the devDependency; a second run changes nothing", async (t) => {
  const config = 'import { defineConfig } from "vite";\nimport react from "@vitejs/plugin-react";\n\nexport default defineConfig({\n  server: { port: 5190 },\n  plugins: [react()],\n});\n';
  const root = await folder(t, { ...APP, ...INSTALLED, "vite.config.ts": config, "package.json": { name: "a", devDependencies: { vite: "6" } } });
  const said = [];
  const first = await init([], { cwd: root, say: (l) => said.push(l) });
  assert.deepEqual(first.changed, ["package.json", "vite.config.ts", ...NOTED].map((name) => join(root, name)));
  assert.equal(await readFile(join(root, "vite.config.ts"), "utf8"), 'import { defineConfig } from "vite";\nimport react from "@vitejs/plugin-react";\nimport vibegarden from "vibegarden/vite";\n\nexport default defineConfig({\n  server: { port: 5190 },\n  plugins: [react(), vibegarden()],\n});\n');
  const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.deepEqual(JSON.parse(await readFile(join(root, "package.json"), "utf8")).devDependencies, { vibegarden: `^${version}`, vite: "6" }, "init adds the version it is");
  assert.equal(said.at(-1), "Open http://localhost:5190/vibegarden/ while your dev server runs.");
  // The coding agent is asked to write down its changes, whichever it is
  assert.equal(await readFile(join(root, "AGENTS.md"), "utf8"), `${instruction()}\n`);
  assert.equal(await readFile(join(root, "CLAUDE.md"), "utf8"), "@AGENTS.md\n");
  said.length = 0;
  const again = await init([], { cwd: root, say: (l) => said.push(l) });
  assert.deepEqual(again.changed, []);
  assert.ok(said.includes("Vibegarden is already set up here. Changed nothing."));
});

test("init leaves the coding agent no lines, and takes its own out, where the settings go by the code alone", async (t) => {
  const settings = { ".vibegarden/tests.json": { settings: { changes: "deterministic" } } }, config = "export default { plugins: [] };\n";
  const root = await folder(t, { ...APP, ...INSTALLED, ...settings, "vite.config.ts": config, "package.json": { name: "a", devDependencies: { vite: "6" } }, "AGENTS.md": `# Mine\n\n${instruction()}\n` }), said = [];
  await init([], { cwd: root, say: (l) => said.push(l) });
  assert.equal(await readFile(join(root, "AGENTS.md"), "utf8"), "# Mine\n");
  assert.equal(await readFile(join(root, "CLAUDE.md"), "utf8").catch(() => null), null);
  assert.ok(said.includes("Took the Vibegarden note for your coding agent out of AGENTS.md"), said.join("\n"));
});

test("init takes out the note and hooks 0.5.0 wrote for before and after, and nothing of the person's", async (t) => {
  const config = 'import { defineConfig } from "vite";\nexport default defineConfig({ plugins: [] });\n';
  const old = (name, extra = {}) => ({ ...extra, hooks: [{ type: "command", command: `node "\${CLAUDE_PROJECT_DIR}/node_modules/vibegarden/bin/hook.mjs" ${name}`, timeout: 10 }] });
  const mine = { matcher: "Bash", hooks: [{ type: "command", command: "echo mine" }] };
  const settings = { permissions: { allow: ["Bash(ls)"] }, hooks: { UserPromptSubmit: [old("prompt")], PreToolUse: [mine, old("edit", { matcher: "Edit|Write|MultiEdit" }), old("bash", { matcher: "Bash" })], Stop: [old("stop")] } };
  const note = "<!-- vibegarden:start -->\n## Vibegarden: show every change before and after\n\nRun npx vibegarden before.\n<!-- vibegarden:end -->";
  const root = await folder(t, { ...APP, ...INSTALLED, "node_modules/vibegarden/bin/hook.mjs": "", "vite.config.ts": config, "package.json": { name: "a", devDependencies: { vite: "6", vibegarden: "^0.5.0" } },
    "AGENTS.md": `# My rules\n\nKeep it small.\n\n${note}\n`, "CLAUDE.md": "@AGENTS.md\n", ".claude/settings.json": settings });
  const said = [];
  await init([], { cwd: root, say: (l) => said.push(l) });
  assert.equal(await readFile(join(root, "AGENTS.md"), "utf8"), `# My rules\n\nKeep it small.\n\n${instruction()}\n`, "today's in its place");
  assert.equal(await readFile(join(root, "CLAUDE.md"), "utf8"), "@AGENTS.md\n", "an import of AGENTS.md is left as it is");
  assert.deepEqual(JSON.parse(await readFile(join(root, ".claude/settings.json"), "utf8")), { permissions: { allow: ["Bash(ls)", SHOTS_RULE] }, hooks: { PreToolUse: [mine], UserPromptSubmit: [{ hooks: HOOKS.UserPromptSubmit }], Stop: [{ hooks: HOOKS.Stop }], SessionStart: [{ hooks: HOOKS.SessionStart }] } });
  assert.ok(said.join("\n").split("\n").includes("Took the old Vibegarden note out of AGENTS.md: recording every change before and after is set aside for now"));
  assert.ok(said.some((l) => l.startsWith(`Added a Claude Code hook to ${join(".claude", "settings.json")}, in place of the old Vibegarden hooks:`)), said.join("\n"));
  said.length = 0;
  const again = await init([], { cwd: root, say: (l) => said.push(l) });
  assert.deepEqual(again.changed, []);
  // A settings file that isn't plain JSON is left alone, and said
  await writeFile(join(root, ".claude/settings.json"), '{ // mine\n "hooks": { "Stop": [{ "hooks": [{ "command": "node node_modules/vibegarden/bin/hook.mjs stop" }] }] } }');
  said.length = 0;
  await init([], { cwd: root, say: (l) => said.push(l) });
  assert.ok(said.includes(`Couldn't add the Claude Code hook to ${join(".claude", "settings.json")} safely: it isn't plain JSON. Left it alone.`));
});

const HOOKS = claudeHooks("node_modules/vibegarden/bin/hook.mjs");
test("init writes the Claude Code hook beside the person's own, updates it in place, and takes it out when asked", async (t) => {
  const files = { ...APP, ...INSTALLED, "node_modules/vibegarden/bin/hook.mjs": "", "vite.config.ts": 'import { defineConfig } from "vite";\nexport default defineConfig({ plugins: [] });\n', "package.json": { name: "a", devDependencies: { vite: "6" } } };
  const mine = { hooks: [{ type: "command", command: "say done" }] }, root = await folder(t, { ...files, ".claude/settings.json": { model: "opus", hooks: { Stop: [mine] } } });
  const path = join(root, ".claude/settings.json"), shown = join(".claude", "settings.json"), settings = async () => JSON.parse(await readFile(path, "utf8"));
  const run = async (...args) => { const said = []; const { changed } = await init(args, { cwd: root, say: (l) => said.push(l) }); return { said, wrote: changed.includes(path) }; };
  const first = await run();
  const full = { model: "opus", hooks: { Stop: [mine, { hooks: HOOKS.Stop }], SessionStart: [{ hooks: HOOKS.SessionStart }], UserPromptSubmit: [{ hooks: HOOKS.UserPromptSubmit }] }, permissions: { allow: [SHOTS_RULE] } };
  assert.deepEqual(await settings(), full);
  assert.ok(first.said.some((l) => l.startsWith(`Added a Claude Code hook to ${shown}:`) && l.includes("To take it out: vibegarden init --no-hook\n") && l.endsWith("to show you the before and after of what it changed")), first.said.join("\n"));
  assert.equal((await run()).wrote, false, "a second run changes nothing");
  // An earlier version's own, before there was one that waits, put in a group by the person: updated where it stands
  const moved = structuredClone(full);
  moved.hooks.Stop = [{ hooks: [{ ...HOOKS.Stop[0], command: 'node "$CLAUDE_PROJECT_DIR/node_modules/vibegarden/bin/hook.mjs" turn-end', timeout: 3 }, mine.hooks[0]] }];
  await writeFile(path, JSON.stringify(moved));
  assert.ok((await run()).said.includes(`Updated the Vibegarden hook in ${shown}`));
  assert.deepEqual((await settings()).hooks.Stop, [{ hooks: [HOOKS.Stop[0], mine.hooks[0]] }, { hooks: [HOOKS.Stop[1]] }]);
  // A builder's preview leaves today's as it is, and never adds one
  assert.equal((await run("--preview")).wrote, false);
  const out = await run("--no-hook");
  assert.ok(out.said.includes(`Took the Vibegarden hooks out of ${shown}\nTook the rule for npx vibegarden shots out of ${shown}`), out.said.join("\n"));
  assert.deepEqual(await settings(), { model: "opus", hooks: { Stop: [mine] } });
  assert.equal((await run("--no-hook")).wrote, false);
  assert.equal((await run("--preview")).wrote, false);
});

test("init in an app of a monorepo writes the hook to the repository's settings, beside another app's", async (t) => {
  const root = await folder(t, { ".git/HEAD": "ref: refs/heads/main\n", "node_modules/vibegarden/package.json": INSTALLED["node_modules/vibegarden/package.json"], "node_modules/vibegarden/bin/hook.mjs": "", "package.json": { name: "root", workspaces: ["apps/*"] },
    ...Object.fromEntries(["web", "admin"].flatMap((name) => [[`apps/${name}/package.json`, { name, devDependencies: { vite: "6" } }], [`apps/${name}/index.html`, ""], [`apps/${name}/vite.config.ts`, "export default { plugins: [] };\n"]])) });
  for (const name of ["web", "admin", "web"]) await init([], { cwd: join(root, "apps", name), say: () => {} });
  const { hooks } = JSON.parse(await readFile(join(root, ".claude/settings.json"), "utf8")), of = (name) => claudeHooks("node_modules/vibegarden/bin/hook.mjs", `apps/${name}`);
  assert.deepEqual(hooks.Stop.map((g) => g.hooks), [of("web").Stop, of("admin").Stop]);
  // The coding agent's lines: each app's own, and at the top the way to both
  assert.equal(await readFile(join(root, "apps/web/AGENTS.md"), "utf8"), `${instruction("apps/web")}\n`);
  assert.deepEqual((await readFile(join(root, "AGENTS.md"), "utf8")).match(/first read `[^`]+`/g), ["first read `apps/admin/AGENTS.md`", "first read `apps/web/AGENTS.md`"]);
  assert.equal(await readFile(join(root, "CLAUDE.md"), "utf8"), "@AGENTS.md\n");
  await init(["--no-hook"], { cwd: join(root, "apps/web"), say: () => {} });
  const left = async () => JSON.parse(await readFile(join(root, ".claude/settings.json"), "utf8"));
  assert.deepEqual((await left()).hooks.Stop.map((g) => g.hooks), [of("admin").Stop]);
  assert.deepEqual((await left()).permissions, { allow: [SHOTS_RULE] }, "the rule stays while an app has its hooks");
  await init(["--no-hook"], { cwd: join(root, "apps/admin"), say: () => {} });
  assert.equal((await left()).permissions, undefined);
});

test("init asks for no before and after in the chat, and allows no command for it, where the settings turn it off", async (t) => {
  const root = await folder(t, { ...APP, ...INSTALLED, "node_modules/vibegarden/bin/hook.mjs": "", "vite.config.ts": "export default { plugins: [] };\n", "package.json": { name: "a", devDependencies: { vite: "6" } } });
  const run = (...args) => init(args, { cwd: root, say: () => {} }), read = (file) => readFile(join(root, file), "utf8");
  await run();
  assert.ok((await read("AGENTS.md")).includes("npx vibegarden shots") && (await read(".claude/settings.json")).includes(SHOTS_RULE));
  await writeFile(join(root, ".vibegarden/tests.json"), JSON.stringify({ settings: { shots: false } }));
  await run();
  assert.equal(await read("AGENTS.md"), `${instruction("", { shots: false })}\n`);
  assert.deepEqual(Object.keys(JSON.parse(await read(".claude/settings.json"))), ["hooks"]);
  assert.deepEqual((await run()).changed, []);
  // A settings file init can't read is left as it is
  await writeFile(join(root, ".claude/settings.json"), "{ // mine");
  await run();
  assert.equal(await read(".claude/settings.json"), "{ // mine");
  // A builder's preview has no garden a command could ask
  const shown = await folder(t, { ...APP, ...INSTALLED, "vite.config.ts": "export default { plugins: [] };\n", "package.json": { name: "b", devDependencies: { vite: "6" } } });
  await init(["--preview"], { cwd: shown, say: () => {} });
  assert.equal(await readFile(join(shown, "AGENTS.md"), "utf8"), `${instruction("", { shots: false, pulls: false })}\n`);
});

test("the hook's command is silent and exits 0 where vibegarden isn't installed", async (t) => {
  const root = await folder(t, { "package.json": {} });
  for (const { command } of Object.values(claudeHooks("node_modules/vibegarden/bin/hook.mjs", "apps/my web")).flat()) {
    const { stdout, stderr } = await promisify((await import("node:child_process")).execFile)("sh", ["-c", command], { env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
    assert.deepEqual([stdout, stderr], ["", ""]);
  }
});

test("init gets the picture browser ready before its edits, alongside the install, never with --preview, and a failure there never fails it", async (t) => {
  const config = 'import react from "@vitejs/plugin-react";\nexport default { plugins: [react()] };\n';
  const files = { ...INSTALLED, "vite.config.ts": config, "package.json": { name: "br", devDependencies: { vite: "6" } } };
  const root = await folder(t, files), said = [], calls = [];
  const browser = async ({ say }) => { calls.push(said.length); say("Installing Chromium for the browser run (once)…"); };
  const first = await init([], { cwd: root, say: (l) => said.push(l), browser });
  assert.equal(calls.length, 1);
  // Before the config changes: a dev server restarted by them finds the browser there
  assert.ok(said.indexOf("Installing Chromium for the browser run (once)…") < said.indexOf("Added the Vibegarden plugin to vite.config.ts"), said.join("\n"));
  assert.equal(first.changed.length, 2 + NOTED.length);

  // Run again: nothing to change, and the browser is checked again (quick once installed)
  await init([], { cwd: root, say: () => {}, browser });
  assert.equal(calls.length, 2);

  // With vibegarden to install, the two run at once
  const missing = await folder(t, without(files, "node_modules/vibegarden/package.json"));
  const order = [];
  let release;
  const held = new Promise((done) => { release = done; });
  await init(["--yes"], { cwd: missing, say: () => {},
    browser: async () => { order.push("browser starts"); await held; order.push("browser ready"); },
    run: async (...args) => { order.push("install starts"); release(); return fakeInstall([])(...args); } });
  assert.deepEqual(order, ["browser starts", "install starts", "browser ready"]);

  const preview = await folder(t, files);
  await init(["--preview"], { cwd: preview, say: () => {}, browser: () => assert.fail("no browser for a builder's preview") });

  // The SQL reader, beside the browser, only for an app with migrations; a
  // failure says so and the setup stands
  const sqlCalls = [];
  await init([], { cwd: await folder(t, files), say: () => {}, sql: async () => { sqlCalls.push("plain"); } });
  await init(["--preview"], { cwd: await folder(t, { ...files, "supabase/migrations/1_init.sql": "create table a (id int);\n" }), say: () => {}, browser: async () => {}, sql: () => assert.fail("no SQL reader for a builder's preview") });
  const migrating = await folder(t, { ...files, "supabase/migrations/1_init.sql": "create table a (id int);\n" });
  said.length = 0;
  const kept = await init([], { cwd: migrating, say: (l) => said.push(l), sql: async () => { sqlCalls.push("migrations"); throw new Error("Couldn't install the SQL reader: npm exited with 1."); } });
  assert.deepEqual(sqlCalls, ["migrations"]);
  assert.equal(kept.changed.length, 2 + NOTED.length, "the setup stands");
  assert.ok(said.includes("Couldn't get the SQL reader ready: Couldn't install the SQL reader: npm exited with 1. The garden can't say what a change's migrations do until it is: run vibegarden init again to try once more."), said.join("\n"));

  const failing = await folder(t, files);
  said.length = 0;
  const result = await init([], { cwd: failing, say: (l) => said.push(l), browser: async () => { throw new Error("Couldn't install Chromium: the installer exited with 1.\n  network down"); } });
  assert.equal(result.changed.length, 2 + NOTED.length, "the setup stands");
  assert.ok(said.includes("Couldn't get the browser ready: Couldn't install Chromium: the installer exited with 1. The garden has no pictures until it is: run vibegarden init again to try once more."), said.join("\n"));
  assert.match(said.at(-1), /^Open http:\/\/localhost:\d+\/vibegarden\/ while your dev server runs\.$/);
});

test("init opens a running Vite app for the bubble, or says to start it; --no-open keeps it closed; Next keeps its lines", async (t) => {
  const config = 'import react from "@vitejs/plugin-react";\nexport default { server: { port: 5210 }, plugins: [react()] };\n';
  const files = { ...INSTALLED, "index.html": APP["index.html"], "vite.config.ts": config, "package.json": { name: "op", devDependencies: { vite: "6" } } };
  const app = new URL("http://localhost:5210/");
  const root = await folder(t, files), said = [], opened = [], waited = [];
  await init([], { cwd: root, say: (l) => said.push(l), running: async (dir) => { assert.equal(dir, root); return app; }, serves: async (origin) => { waited.push(origin); return true; }, open: async (url) => { opened.push(url); return true; } });
  assert.deepEqual(waited, ["http://localhost:5210"], "opened once the restarted server serves the garden");
  assert.deepEqual(opened, ["http://localhost:5210/"]);
  assert.deepEqual(said.slice(-2), ["Opened your app: the Vibegarden bubble is in its bottom right corner.", "Open http://localhost:5210/vibegarden/ while your dev server runs."]);

  // No terminal to open it from (an agent ran init): the address instead
  said.length = 0;
  await init([], { cwd: root, say: (l) => said.push(l), running: async () => app, open: async () => false });
  assert.ok(said.includes("Your app is at http://localhost:5210/: the Vibegarden bubble is in its bottom right corner."), said.join("\n"));

  said.length = 0;
  await init(["--no-open"], { cwd: root, say: (l) => said.push(l), running: async () => app });
  assert.ok(said.includes("Your app is at http://localhost:5210/: the Vibegarden bubble is in its bottom right corner."));

  // The app runs on another port than its config names: that one is said
  said.length = 0;
  await init(["--no-open"], { cwd: root, say: (l) => said.push(l), running: async () => new URL("http://localhost:5211/") });
  assert.equal(said.at(-1), "Open http://localhost:5211/vibegarden/ while your dev server runs.");

  said.length = 0;
  await init([], { cwd: root, say: (l) => said.push(l) });
  assert.ok(said.includes("Start your dev server: the Vibegarden bubble is in the bottom right corner of your app."));

  // A framework that renders on the server has no index.html and no bubble: the garden is opened
  const ssr = await folder(t, without(files, "index.html"));
  said.length = 0;
  opened.length = 0;
  await init([], { cwd: ssr, say: (l) => said.push(l), running: async () => app, open: async (url) => { opened.push(url); return true; } });
  assert.deepEqual(opened, ["http://localhost:5210/vibegarden/"]);
  assert.equal(said.at(-1), "Opened the garden: http://localhost:5210/vibegarden/");
  assert.ok(!said.some((l) => /bubble/.test(l)), said.join("\n"));
  said.length = 0;
  await init([], { cwd: ssr, say: (l) => said.push(l) });
  assert.ok(!said.some((l) => /bubble/.test(l)));
  assert.equal(said.at(-1), "Open http://localhost:5210/vibegarden/ while your dev server runs.");

  await init(["--preview"], { cwd: await folder(t, files), say: () => {}, running: () => assert.fail("a builder's preview isn't looked for") });
  const next = await folder(t, { ...INSTALLED, "package.json": { name: "nx", dependencies: { next: "15" }, scripts: { dev: "next dev -p 3005" } }, "src/app/page.tsx": page });
  said.length = 0;
  await init([], { cwd: next, say: (l) => said.push(l), open: () => assert.fail("the bubble is Vite only") });
  assert.ok(said.includes("Start Next.js on loopback with next dev --hostname localhost."));
  assert.equal(said.at(-1), "Open http://localhost:3005/vibegarden while your dev server runs.", "the port its dev script names");
});

// The route an earlier init wrote: an app that has one keeps that setup
const nextRouteText = (ext) => `export const dynamic = "force-dynamic";\n\nexport async function GET(request${ext === "ts" ? ": Request" : ""}) {\n  if (process.env.NODE_ENV !== "development") return new Response(null, { status: 404 });\n  const handler = await import("vibegarden/next");\n  return handler.GET(request);\n}\n\nexport const HEAD = GET;\nexport const POST = GET;\n`;
const SET_UP_BEFORE = { "app/vibegarden/[[...path]]/route.ts": nextRouteText("ts") };
test("init leaves an unusual vite.config alone and prints the lines; Next gets one line in its config, or a route file where that can't be; other apps are pointed at a bare vibegarden", async (t) => {
  const odd = 'import { defineConfig } from "vite";\nimport { plugins } from "./plugins";\nexport default defineConfig({ plugins: plugins() });\n';
  const vite = await folder(t, { "vite.config.ts": odd, "package.json": { name: "b", devDependencies: { vite: "6" } } });
  const said = [];
  assert.deepEqual((await init([], { cwd: vite, say: (l) => said.push(l) })).changed, []);
  assert.equal(await readFile(join(vite, "vite.config.ts"), "utf8"), odd);
  assert.match(said.join("\n"), /Couldn't change vite\.config\.ts safely: its plugins aren't a plain list\. Changed nothing\./);
  assert.ok(!JSON.parse(await readFile(join(vite, "package.json"), "utf8")).devDependencies.vibegarden, "nothing at all is changed");

  const next = await folder(t, { ...INSTALLED, "package.json": { name: "c", dependencies: { next: "15" } }, "tsconfig.json": {}, "src/app/page.tsx": page });
  await init([], { cwd: next, say: () => {} });
  assert.equal(await readFile(join(next, "next.config.mjs"), "utf8"), 'const nextConfig = {};\n\nexport default process.env.NODE_ENV === "development" ? async (...args) => (await import("vibegarden/next/config")).withVibegarden(nextConfig, { bubble: true })(...args) : nextConfig;\n');
  assert.equal(await stat(join(next, "src/app/vibegarden")).then(() => true, () => false), false, "no route");
  assert.deepEqual((await init([], { cwd: next, say: () => {} })).changed, []);

  const made = "export default async function config() {\n  return {};\n}\n";
  const worked = await folder(t, { ...INSTALLED, "package.json": { name: "c", dependencies: { next: "15" } }, "tsconfig.json": {}, "src/app/page.tsx": page, "next.config.mjs": made });
  await init([], { cwd: worked, say: () => {} });
  const route = await readFile(join(worked, "src/app/vibegarden/[[...path]]/route.ts"), "utf8");
  assert.equal(route, nextRouteText("ts"));
  assert.match(route, /export async function GET\(request: Request\)/);
  assert.ok(route.indexOf('status: 404') < route.indexOf('import("vibegarden/next")'));
  assert.equal(await readFile(join(worked, "next.config.mjs"), "utf8"), made);
  assert.deepEqual((await init([], { cwd: worked, say: () => {} })).changed, []);

  const plain = await folder(t, { "package.json": { name: "d", devDependencies: { webpack: "5" } } });
  said.length = 0;
  await init([], { cwd: plain, say: (l) => said.push(l) });
  assert.match(said.join("\n"), /Run `vibegarden` beside your dev server instead: it keeps the garden live\./);
});

test("init puts the bubble in the root layout of a Next app that has the route, for development only; leaves a layout it can't read safely and prints the lines", async (t) => {
  const layout = `import "./globals.css";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
      </body>
    </html>
  );
}
`;
  const next = await folder(t, { ...INSTALLED, "package.json": { name: "nb", dependencies: { next: "15" } }, "tsconfig.json": {}, "app/page.tsx": page, "app/layout.tsx": layout, ...SET_UP_BEFORE });
  const said = [];
  await init([], { cwd: next, say: (l) => said.push(l) });
  const edited = await readFile(join(next, "app/layout.tsx"), "utf8");
  assert.equal(edited, layout.replace('import "./globals.css";\n', `import "./globals.css";\n${NEXT_BUBBLE_IMPORT}\n`).replace("        {children}\n      </body>", `        {children}\n        ${nextBubbleElement()}\n      </body>`));
  assert.ok(said.includes("Added the Vibegarden bubble to app/layout.tsx"), said.join("\n"));
  assert.deepEqual((await init([], { cwd: next, say: () => {} })).changed, [], "a second run changes nothing");

  // One line, a directive, an import of next/script already there
  assert.equal(withNextBubble('"use client";\nexport default ({ children }) => <html><body>{children}</body></html>;\n').text,
    `"use client";\n${NEXT_BUBBLE_IMPORT}\nexport default ({ children }) => <html><body>{children}${nextBubbleElement()}</body></html>;\n`);
  assert.equal(withNextBubble('import S from "next/script";\nexport default () => <body><S src="/a.js" /></body>;\n').text,
    `import S from "next/script";\nexport default () => <body><S src="/a.js" />${nextBubbleElement("S")}</body>;\n`);
  // A multi-line import: after its end
  assert.match(withNextBubble('import {\n  Inter,\n} from "next/font/google";\nexport default () => <body></body>;\n').text, /from "next\/font\/google";\nimport Script from "next\/script";\n/);
  // A comment after the last import, and <html> over several lines: the import
  // goes after that import's line, never inside the markup
  const commented = 'import { Geist } from "next/font/google";\nimport "./globals.css"; // Tailwind\n\nexport default function RootLayout({ children }) {\n  return (\n    <html\n      lang="en"\n      className={`x`}\n    >\n      <body>{children}</body>\n    </html>\n  );\n}\n';
  assert.match(withNextBubble(commented).text, /^import "\.\/globals\.css"; \/\/ Tailwind\nimport Script from "next\/script";\n\nexport default/m);
  // A comment above a directive: the import still goes after the directive
  assert.match(withNextBubble('// The root\n"use client";\nexport default ({ children }) => <html><body>{children}</body></html>;\n').text, /^"use client";\nimport Script from "next\/script";\n/m);
  // An edit is made only where the file reads as well after it as before
  const broken = commented.replace("    <html\n", `    <html\n${NEXT_BUBBLE_IMPORT}\n`);
  assert.equal(readsAsBefore(commented, broken, "layout.tsx"), false);
  assert.equal(readsAsBefore(commented, withNextBubble(commented).text, "layout.tsx"), true);
  assert.equal(readsAsBefore("export default {", "export default { a: 1,", "vite.config.js"), true, "a file broken already is no worse");
  assert.deepEqual(withNextBubble("export default ({ children }) => children;\n"), { reason: "it has no </body>" });
  assert.deepEqual(withNextBubble('import { Script } from "./script";\nexport default () => <body><Script /></body>;\n'), { reason: "it already has something named Script" });

  const odd = "export default ({ children }) => <>{children}</>;\n";
  const leftAlone = await folder(t, { ...INSTALLED, "package.json": { name: "nc", dependencies: { next: "15" } }, "app/page.tsx": page, "app/layout.js": odd, "next.config.mjs": "export default async function config() {\n  return {};\n}\n" });
  said.length = 0;
  const result = await init([], { cwd: leftAlone, say: (l) => said.push(l) });
  assert.equal(await readFile(join(leftAlone, "app/layout.js"), "utf8"), odd);
  assert.match(said.join("\n"), /Couldn't add the bubble to app\/layout\.js safely: it has no <\/body>\. Add these two lines yourself:/);
  assert.ok(result.changed.some((f) => f.endsWith("route.js")), "the rest of the setup goes on");
});

test("init puts the bubble on a pages folder beside the app folder where the app has the route: in its _document, or a _document of Next's own; Nuxt is pointed at a bare vibegarden", async (t) => {
  const doc = `import { Html, Head, Main, NextScript } from "next/document";
export default function Document() {
  return (
    <Html lang="en">
      <Head />
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
`;
  const base = { ...INSTALLED, "package.json": { name: "mixed", dependencies: { next: "15" } }, "tsconfig.json": {}, "app/page.tsx": page, "app/layout.tsx": "export default ({ children }) => <html><body>{children}</body></html>;\n", "pages/legacy.tsx": page, ...SET_UP_BEFORE };
  const withDoc = await folder(t, { ...base, "pages/_document.tsx": doc });
  const said = [];
  await init([], { cwd: withDoc, say: (l) => said.push(l) });
  assert.equal(await readFile(join(withDoc, "pages/_document.tsx"), "utf8"), doc.replace("        <NextScript />\n", `        <NextScript />\n        ${DOCUMENT_BUBBLE}\n`));
  assert.ok(said.includes("Added the Vibegarden bubble to pages/_document.tsx"), said.join("\n"));
  assert.deepEqual((await init([], { cwd: withDoc, say: () => {} })).changed, [], "a second run changes nothing");

  const without = await folder(t, base);
  said.length = 0;
  await init([], { cwd: without, say: (l) => said.push(l) });
  assert.equal(await readFile(join(without, "pages/_document.tsx"), "utf8"), nextDocument());
  assert.ok(said.includes("Wrote pages/_document.tsx with the Vibegarden bubble"), said.join("\n"));

  // Only API routes in pages: no pages to put it on
  const api = await folder(t, { ...Object.fromEntries(Object.entries(base).filter(([name]) => name !== "pages/legacy.tsx")), "pages/api/hello.ts": "export default () => {};\n" });
  await init([], { cwd: api, say: () => {} });
  assert.equal(await stat(join(api, "pages/_document.tsx")).then(() => true, () => false), false);

  // With the config alone, neither is touched
  const fresh = await folder(t, Object.fromEntries(Object.entries({ ...base, "pages/_document.tsx": doc }).filter(([name]) => !(name in SET_UP_BEFORE))));
  assert.deepEqual((await init([], { cwd: fresh, say: () => {} })).changed.filter((f) => /\/(?:app|pages)\//.test(f.slice(fresh.length))), []);

  const nuxt = await folder(t, { "package.json": { name: "nx", dependencies: { nuxt: "3" }, devDependencies: { vite: "6" } } });
  said.length = 0;
  assert.deepEqual((await init([], { cwd: nuxt, say: (l) => said.push(l) })).changed, []);
  assert.match(said.join("\n"), /Nuxt serves .*'s pages itself, so \/vibegarden can't go in its dev server\. Run `vibegarden` beside your dev server instead: it keeps the garden live, with the bubble on your app's pages\./);
});

test("init writes a vite.config for Vite's vanilla template; Next 14 gets its own key; Yarn Plug'n'Play counts as installed", async (t) => {
  const vanilla = await folder(t, { ...INSTALLED, "index.html": APP["index.html"], "package.json": { name: "v", type: "module", devDependencies: { vite: "6" } } });
  const said = [];
  const done = await init([], { cwd: vanilla, say: (l) => said.push(l) });
  assert.ok(done.changed.includes(join(vanilla, "vite.config.js")));
  assert.equal(await readFile(join(vanilla, "vite.config.js"), "utf8"), 'import { defineConfig } from "vite";\nimport vibegarden from "vibegarden/vite";\n\nexport default defineConfig({\n  plugins: [vibegarden()],\n});\n');
  assert.ok(said.includes("Wrote vite.config.js"));
  assert.deepEqual((await init([], { cwd: vanilla, say: () => {} })).changed, [], "then it is a config like any other");
  // Not a module package: an .mjs, so Vite loads it as one
  const commonjs = await folder(t, { ...INSTALLED, "index.html": APP["index.html"], "package.json": { name: "w", devDependencies: { vite: "6" } } });
  await init([], { cwd: commonjs, say: () => {} });
  assert.match(await readFile(join(commonjs, "vite.config.mjs"), "utf8"), /plugins: \[vibegarden\(\)\]/);
  // No index.html either: Vite inside something else, left alone
  const inside = await folder(t, { ...INSTALLED, "package.json": { name: "x", devDependencies: { vite: "6" } } });
  said.length = 0;
  assert.deepEqual((await init([], { cwd: inside, say: (l) => said.push(l) })).changed, []);
  assert.match(said[0], /has no vite\.config file/);

  const next14 = await folder(t, { ...INSTALLED, "package.json": { name: "n", dependencies: { next: "^14.2.3" } }, "app/page.tsx": page, "app/vibegarden/[[...path]]/route.js": nextRouteText("js"), "next.config.mjs": "export default {\n  reactStrictMode: true,\n};\n" });
  await init([], { cwd: next14, say: () => {} });
  assert.match(await readFile(join(next14, "next.config.mjs"), "utf8"), /^const nextConfig = \{\n {2}experimental: \{ serverComponentsExternalPackages: \["vibegarden"\] \},\n {2}reactStrictMode: true,\n\};\n\nexport default process\.env\.NODE_ENV === "development" \? /);
  assert.deepEqual((await init([], { cwd: next14, say: () => {} })).changed, []);
  const fresh14 = await folder(t, { ...INSTALLED, "package.json": { name: "m", dependencies: { next: "14.1.0" } }, "app/page.tsx": page, "app/vibegarden/[[...path]]/route.js": nextRouteText("js") });
  await init([], { cwd: fresh14, say: () => {} });
  assert.match(await readFile(join(fresh14, "next.config.mjs"), "utf8"), /^const nextConfig = \{ experimental: \{ serverComponentsExternalPackages: \["vibegarden"\] \} \};\n\nexport default process\.env\.NODE_ENV/);
  assert.equal(withNextExternal('export default { experimental: { ppr: true } };', "next.config.mjs", { legacy: true }), 'export default { experimental: { serverComponentsExternalPackages: ["vibegarden"], ppr: true } };');

  // Yarn Plug'n'Play: no node_modules, so a finished install is taken at its word
  const pnp = await folder(t, { ".pnp.cjs": "", "yarn.lock": "", "vite.config.ts": "export default { plugins: [] };\n", "package.json": { name: "p", packageManager: "yarn@4.5.0", devDependencies: { vite: "6" } } });
  const calls = [];
  const yarn = async (command, args, { cwd }) => {
    calls.push([command, ...args]);
    const pkg = JSON.parse(await readFile(join(cwd, "package.json"), "utf8"));
    pkg.devDependencies.vibegarden = args.at(-1).split("@").at(-1);
    await writeFile(join(cwd, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
    return { code: 0, tail: "" };
  };
  const installed = await init(["--yes"], { cwd: pnp, say: () => {}, run: yarn });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "yarn");
  assert.ok(installed.changed.includes(join(pnp, "vite.config.ts")));
  assert.deepEqual((await init([], { cwd: pnp, say: () => {}, run: () => assert.fail("installed already") })).changed, []);
});

test("init changes the config only once the app can load vibegarden, and a linked copy stays out of package.json", async (t) => {
  const config = 'import react from "@vitejs/plugin-react";\nexport default { plugins: [react()] };\n';
  const files = { "vite.config.ts": config, "package.json": { name: "e", devDependencies: { vite: "6" } } };
  const missing = await folder(t, files);
  const said = [];
  const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  // An install that fails leaves the config alone: a config importing a
  // missing package would stop the dev server
  await assert.rejects(init([], { cwd: missing, say: (l) => said.push(l), run: fakeInstall([], { code: 1 }), browser: async () => {} }), /exited with 1\. Changed nothing else\.$/);
  assert.equal(await readFile(join(missing, "vite.config.ts"), "utf8"), config);
  assert.deepEqual(said.slice(0, 2), [
    `To put /vibegarden in ., init will run npm install --save-dev vibegarden@^${version}, then change vite.config.ts, AGENTS.md, CLAUDE.md, ${join(".vibegarden", ".gitignore")} and ${join(".claude", "settings.json")}.`,
    "Installing vibegarden with npm…",
  ]);

  // Linked from this checkout, as npm link leaves it
  const linked = await folder(t, files);
  await mkdir(join(linked, "node_modules"), { recursive: true });
  await symlink(fileURLToPath(new URL("..", import.meta.url)), join(linked, "node_modules", "vibegarden"), "dir");
  assert.equal(vibegardenIn(linked), "linked");
  const done = await init([], { cwd: linked, say: () => {} });
  assert.deepEqual(done.changed, ["vite.config.ts", ...NOTED, join(".claude", "settings.json")].map((name) => join(linked, name)));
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

test("init says what it will do, then installs vibegarden with the app's package manager and edits, asking nothing", async (t) => {
  const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  const config = 'import react from "@vitejs/plugin-react";\nexport default { plugins: [react()] };\n';
  const files = { ...APP, "vite.config.ts": config, "package.json": { name: "f", devDependencies: { vite: "6" } } };

  const npm = await folder(t, files), calls = [], said = [];
  const result = await init(["--yes"], { cwd: npm, say: (l) => said.push(l), run: fakeInstall(calls) });
  assert.deepEqual(calls, [["npm", "install", "--save-dev", `vibegarden@^${version}`, npm]]);
  assert.deepEqual(result.changed, ["package.json", "vite.config.ts", ...NOTED].map((name) => join(npm, name)));
  assert.match(await readFile(join(npm, "vite.config.ts"), "utf8"), /plugins: \[react\(\), vibegarden\(\)\]/);
  assert.equal(JSON.parse(await readFile(join(npm, "package.json"), "utf8")).devDependencies.vibegarden, `^${version}`);
  assert.deepEqual(said.slice(1, 4), ["Installing vibegarden with npm…", "Installed vibegarden in .", "Added the Vibegarden plugin to vite.config.ts"]);
  assert.deepEqual((await init([], { cwd: npm, say: () => {}, run: () => assert.fail("installed already") })).changed, []);

  // A pnpm workspace keeps its lockfile at the root. No --yes: init asks nothing
  const root = await folder(t, { ".git/HEAD": "ref: refs/heads/main\n", "pnpm-lock.yaml": "lockfileVersion: '9.0'\n", "package.json": { name: "root", private: true } });
  const app = join(root, "apps", "web");
  for (const [name, body] of Object.entries(files).filter(([name]) => !name.startsWith(".git/"))) {
    await mkdir(dirname(join(app, name)), { recursive: true });
    await writeFile(join(app, name), typeof body === "string" ? body : JSON.stringify(body));
  }
  const pnpm = [];
  await init([], { cwd: app, say: () => {}, run: fakeInstall(pnpm) });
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
  await assert.rejects(init(["--yes"], { cwd: failing, say: () => {}, run: fakeInstall([], { code: 1, tail: "npm error code E404\n" }) }),
    new RegExp(`npm install --save-dev vibegarden@\\^${version.replaceAll(".", "\\.")} exited with 1\\. Changed nothing else\\.\\n  npm error code E404`));
  assert.equal(await readFile(join(failing, "vite.config.ts"), "utf8"), config);
});

// What corepack's shim leaves when it can't start the pnpm a package.json
// pins (pnpm 12 ships bin/pnpm.mjs where it looks for bin/pnpm.cjs)
const BUILDS = "--config.strict-dep-builds=false";
const SHIM = "node:internal/modules/cjs/loader:1404\n  throw err;\n  ^\n\nError: Cannot find module '/home/sam/.cache/node/corepack/v1/pnpm/12.23.0/bin/pnpm.cjs'\n    at Function._resolveFilename (node:internal/modules/cjs/loader:1401:15)\n    at Function._load (node:internal/modules/cjs/loader:1211:37) {\n  code: 'MODULE_NOT_FOUND',\n  requireStack: []\n}\n\nNode.js v22.17.1\n";
test("init runs the pinned pnpm or yarn through npx where the one on PATH won't start, and where that won't either says so in one sentence, never with a stack", async (t) => {
  const config = 'import react from "@vitejs/plugin-react";\nexport default { plugins: [react()] };\n';
  const files = (packageManager) => ({ ...APP, "vite.config.ts": config, "package.json": { name: "pm", packageManager, devDependencies: { vite: "6" } } });
  // A machine whose pnpm and yarn won't start; npx starts them when it may
  const machine = (calls, { npx = true } = {}) => async (command, args, options) => {
    calls.push([command, ...args]);
    if (command !== "npx" || !npx) return { code: 1, tail: SHIM };
    if (args.at(-1) === "--version") return { code: 0, tail: "12.23.0\n" };
    return fakeInstall([])(command, args, options);
  };
  const spec = `vibegarden@^${OWN_VERSION}`;

  const app = await folder(t, files("pnpm@12.23.0+sha512.abc")), calls = [], said = [];
  const result = await init([], { cwd: app, say: (l) => said.push(l), run: machine(calls) });
  assert.deepEqual(calls, [
    ["pnpm", "add", "--save-dev", BUILDS, spec],
    ["pnpm", "--version"],
    ["npx", "-y", "-p", "pnpm@12.23.0", "pnpm", "--version"],
    ["npx", "-y", "-p", "pnpm@12.23.0", "pnpm", "add", "--save-dev", BUILDS, spec],
  ]);
  assert.ok(said.includes(`pnpm on this computer couldn't start, so init runs the pnpm 12.23.0 the app names through npx: npx -y -p pnpm@12.23.0 pnpm add --save-dev ${BUILDS} ${spec}`), said.join("\n"));
  assert.ok(result.changed.includes(join(app, "vite.config.ts")));
  assert.match(await readFile(join(app, "vite.config.ts"), "utf8"), /vibegarden\(\)/);

  // Yarn 2 and on is published as @yarnpkg/cli-dist
  const berry = [];
  await init([], { cwd: await folder(t, files("yarn@4.5.0")), say: () => {}, run: machine(berry) });
  assert.deepEqual(berry.at(-1), ["npx", "-y", "-p", "@yarnpkg/cli-dist@4.5.0", "yarn", "add", "--dev", spec]);

  // npx can't start it either: one sentence, and nothing changed
  const stuck = await folder(t, files("pnpm@12.23.0"));
  const error = await init([], { cwd: stuck, say: () => {}, run: machine([], { npx: false }) }).then(() => assert.fail("init went on"), (e) => e);
  assert.equal(error.message, `The package manager pnpm, not Vibegarden, couldn't start here (pnpm --version failed, and so did npx -y -p pnpm@12.23.0 pnpm --version), so init changed nothing; once pnpm starts, run pnpm add --save-dev ${BUILDS} ${spec} and then vibegarden init again.`);
  assert.doesNotMatch(error.message, /MODULE_NOT_FOUND|\n|at Function/);
  assert.equal(await readFile(join(stuck, "vite.config.ts"), "utf8"), config);

  // No pinned version to run instead
  const bare = await folder(t, { ...files(undefined), "pnpm-lock.yaml": "lockfileVersion: '9.0'\n" }), tried = [];
  await assert.rejects(init([], { cwd: bare, say: () => {}, run: machine(tried) }), { message: `The package manager pnpm, not Vibegarden, couldn't start here (pnpm --version failed), so init changed nothing; once pnpm starts, run pnpm add --save-dev ${BUILDS} ${spec} and then vibegarden init again.` });
  assert.equal(tried.length, 2);

  // It starts after all, and the install itself stopped so: said without the stack
  const starts = await folder(t, files("pnpm@12.23.0"));
  const later = async (command, args) => ({ code: args[0] === "--version" ? 0 : 1, tail: SHIM });
  const failed = await init([], { cwd: starts, say: () => {}, run: later }).then(() => assert.fail("init went on"), (e) => e);
  assert.match(failed.message, new RegExp(`^pnpm add --save-dev ${BUILDS} vibegarden@\\^${OWN_VERSION.replaceAll(".", "\\.")} couldn't start\\. Changed nothing else\\.\\n`));
  assert.doesNotMatch(failed.message, /^\s+at /m);
});

// What pnpm 12 says when it stops on the app's own esbuild, and what pnpm 11
// and 12 say when that is a note
const IGNORED = 'Error: ERR_PNPM_IGNORED_BUILDS\n\n  × adding a new package\n  ╰─▶ Ignored build scripts: esbuild@0.25.12\n  help: Run "pnpm approve-builds" to pick which dependencies should be allowed to run scripts.\n';
const NOTE_11 = 'devDependencies:\n+ vibegarden 0.6.9\n\nIgnored build scripts: esbuild@0.25.12, sharp@0.34.1.\nRun "pnpm approve-builds" to pick which dependencies should be allowed to run scripts.\nDone in 699ms using pnpm v11.29.1\n';
const NOTE_12 = 'devDependencies:\n+ vibegarden 0.6.9\n\nPackages awaiting approval:\n  esbuild  build\n  vibegarden  skills\n\nRun "pnpm approve" to review the packages awaiting approval.\nDone in 51ms using pnpm v12.30.1\n';
test("an install that stops puts package.json and the lockfile back and says what else it may have left; pnpm's held-back builds are a note", async (t) => {
  const config = 'import react from "@vitejs/plugin-react";\nexport default { plugins: [react()] };\n';
  const lock = "lockfileVersion: '9.0'\n";
  const files = { ".git/HEAD": "ref: refs/heads/main\n", ...APP, "vite.config.ts": config, "pnpm-lock.yaml": lock, "package.json": { name: "held", devDependencies: { vite: "6" } } };
  // pnpm writes package.json, its lockfile and node_modules, then stops
  const halfway = (tail) => async (command, args, options) => {
    await fakeInstall([])(command, args, options);
    await writeFile(join(options.cwd, "pnpm-lock.yaml"), lock + "importers: {}\n");
    return { code: 1, tail };
  };
  const app = await folder(t, files), pkgText = await readFile(join(app, "package.json"), "utf8");
  const error = await init([], { cwd: app, say: () => {}, run: halfway(IGNORED) }).then(() => assert.fail("init went on"), (e) => e);
  assert.ok(error.message.startsWith(`pnpm add --save-dev ${BUILDS} vibegarden@^${OWN_VERSION} exited with 1. Put back package.json and pnpm-lock.yaml as they were. node_modules may still hold what pnpm added: pnpm install puts it back in step with package.json. Changed nothing else.\n`), error.message);
  assert.match(error.message, /Ignored build scripts: esbuild/);
  assert.equal(await readFile(join(app, "package.json"), "utf8"), pkgText);
  assert.equal(await readFile(join(app, "pnpm-lock.yaml"), "utf8"), lock);
  assert.equal(await readFile(join(app, "vite.config.ts"), "utf8"), config);

  // A lockfile the install wrote where there was none goes again
  const { "pnpm-lock.yaml": _, ...unlocked } = files;
  const npmApp = await folder(t, unlocked);
  const wrote = async (command, args, options) => {
    await writeFile(join(options.cwd, "package-lock.json"), "{}");
    return { code: 1, tail: "" };
  };
  await assert.rejects(init([], { cwd: npmApp, say: () => {}, run: wrote }), { message: `npm install --save-dev vibegarden@^${OWN_VERSION} exited with 1. Put back package-lock.json as it was. Changed nothing else.` });
  await assert.rejects(stat(join(npmApp, "package-lock.json")), { code: "ENOENT" });

  // pnpm 10 and on hold back the app's own build scripts: init goes on and says so
  assert.deepEqual(heldBuilds(NOTE_11), { names: ["esbuild@0.25.12", "sharp@0.34.1"], approve: "pnpm approve-builds" });
  assert.deepEqual(heldBuilds(NOTE_12), { names: ["esbuild"], approve: "pnpm approve" });
  assert.equal(heldBuilds("Done in 1s\n"), null);
  const noted = await folder(t, files), said = [];
  const result = await init([], { cwd: noted, say: (l) => said.push(l), run: async (command, args, options) => ({ ...(await fakeInstall([])(command, args, options)), tail: NOTE_12 }) });
  assert.ok(result.changed.includes(join(noted, "vite.config.ts")));
  assert.ok(said.includes("pnpm didn't run the build scripts of esbuild, as it doesn't until the app allows them (pnpm approve). Vibegarden needs none."), said.join("\n"));
});

test("init updates an older vibegarden in the app before it writes anything; never downgrades or touches a linked copy", async (t) => {
  const config = 'import react from "@vitejs/plugin-react";\nimport vibegarden from "vibegarden/vite";\nexport default { plugins: [react(), vibegarden()] };\n';
  const files = { ".git/HEAD": "ref: refs/heads/main\n", "package-lock.json": "{}", ...installedAt("0.0.9"), "vite.config.ts": config, "package.json": { name: "up", devDependencies: { vibegarden: "^0.0.9", vite: "6" } } };
  // Says what it will do, then updates first, then the files, with no --yes
  const app = await folder(t, files), said = [];
  const calls = [];
  const result = await init([], { cwd: app, say: (l) => said.push(l), run: fakeInstall(calls) });
  assert.deepEqual(calls, [["npm", "install", "--save-dev", `vibegarden@^${OWN_VERSION}`, app]]);
  assert.equal(said[0], `. has vibegarden 0.0.9. To update it, init will run npm install --save-dev vibegarden@^${OWN_VERSION}, then change AGENTS.md, CLAUDE.md, ${join(".vibegarden", ".gitignore")} and ${join(".claude", "settings.json")}.`);
  assert.deepEqual(said.slice(1, 3), ["Updating vibegarden with npm…", `Updated vibegarden in . to ${OWN_VERSION}`]);
  assert.deepEqual(result.changed, ["package.json", ...NOTED].map((name) => join(app, name)));
  assert.equal(JSON.parse(await readFile(join(app, "package.json"), "utf8")).devDependencies.vibegarden, `^${OWN_VERSION}`);
  assert.deepEqual((await init([], { cwd: app, say: () => {}, run: () => assert.fail("up to date now") })).changed, []);

  // An install that leaves the old version says so, and writes nothing
  const stuck = await folder(t, files);
  await assert.rejects(init(["--yes"], { cwd: stuck, say: () => {}, run: fakeInstall([], { version: "0.0.9" }) }), /still has vibegarden 0\.0\.9\. Put back package\.json as it was\. Changed nothing else\.$/);

  for (const [a, b, want] of [["0.3.0", "0.4.0", true], ["0.10.0", "0.9.0", false], ["0.4.0", "0.4.0", false], ["0.3.9", "0.4.0", true], ["1.0.0", "0.99.0", false]]) assert.equal(olderVersion(a, b), want, `${a} < ${b}`);
  // A newer copy than this init is left alone
  const newer = await folder(t, { ...files, ...installedAt("99.0.0") });
  assert.deepEqual((await init([], { cwd: newer, say: () => {}, run: () => assert.fail("never a downgrade") })).changed, NOTED.map((name) => join(newer, name)));
});

test("the vite.config edit: empty lists, trailing commas, configs without imports", () => {
  assert.equal(withVitePlugin("export default { plugins: [] };\n", "vite.config.js").text, 'import vibegarden from "vibegarden/vite";\nexport default { plugins: [vibegarden()] };\n');
  assert.equal(withVitePlugin('import a from "a";\nexport default { plugins: [\n  a(),\n] };\n', "vite.config.mjs").text, 'import a from "a";\nimport vibegarden from "vibegarden/vite";\nexport default { plugins: [\n  a(), vibegarden(),\n] };\n');
  assert.deepEqual(withVitePlugin('module.exports = { plugins: [require("a")()] };\n', "vite.config.js"), { reason: "it uses require" });
  const nested = withVitePlugin("export default { plugins: [a()], build: { rollupOptions: { plugins: [b()] } } };", "vite.config.js");
  assert.match(nested.text, /plugins: \[a\(\), vibegarden\(\)\].*plugins: \[b\(\)\]/);
  // No plugins yet: a list of its own, laid out as the object is
  assert.equal(withVitePlugin("const unrelated = { plugins: [] }; export default {};", "vite.config.js").text, 'import vibegarden from "vibegarden/vite";\nconst unrelated = { plugins: [] }; export default { plugins: [vibegarden()] };');
  assert.equal(withVitePlugin('import { defineConfig } from "vite";\nexport default defineConfig({\n  server: { port: 5190 },\n});\n', "vite.config.ts").text,
    'import { defineConfig } from "vite";\nimport vibegarden from "vibegarden/vite";\nexport default defineConfig({\n  plugins: [vibegarden()],\n  server: { port: 5190 },\n});\n');
  assert.equal(withVitePlugin("export default { base: './' };", "vite.config.js").text, 'import vibegarden from "vibegarden/vite";\nexport default { plugins: [vibegarden()], base: \'./\' };');
  assert.deepEqual(withVitePlugin("export default { plugins: [a()], plugins: [b()] };", "vite.config.js"), { reason: "it needs one plugins list" });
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
  await init(["--yes", "--no-open"], { cwd: root, say: (l) => said.push(l), run, browser: async () => {} });
  assert.deepEqual(calls.map((c) => c.slice(0, -1)), [["npm", "install", "--save-dev", `vibegarden@^${OWN_VERSION}`], ["npm", "install", "--save-dev", "--legacy-peer-deps", `vibegarden@^${OWN_VERSION}`]]);
  assert.ok(said.includes("npm stopped on a conflict between the app's own packages. Trying again with --legacy-peer-deps, which leaves their versions as they are…"));
  assert.match(await readFile(join(root, "vite.config.js"), "utf8"), /vibegarden\(\)/);
  // Any other failure isn't tried again
  const other = await folder(t, { "package.json": { name: "b2" }, "package-lock.json": {}, "vite.config.js": "export default { plugins: [] };\n" });
  const once = [];
  await assert.rejects(init(["--yes", "--no-open"], { cwd: other, say: () => {}, run: fakeInstall(once, { code: 1, tail: "npm error code E404" }), browser: async () => {} }), /exited with 1/);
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
  // One that works the config out first, its list kept in a const: that list
  const worked = 'export default defineConfig(async ({ mode }) => {\n  const env = loadEnv(mode, ".");\n  const plugins = [\n    react(),\n    mode === "development" && tagger(),\n  ];\n  if (mode === "analyze") plugins.push(more());\n  return { plugins: plugins.filter(Boolean), define: { a: env.A } };\n});\n';
  assert.match(withVitePlugin(worked, "vite.config.ts").text, /tagger\(\), vibegarden\(\),\n  \];\n  if \(mode/);
  assert.match(withVitePlugin("const plugins = [a()];\nexport default { plugins };\n", "vite.config.js").text, /const plugins = \[a\(\), vibegarden\(\)\];/);
  assert.match(withVitePlugin("export default defineConfig(() => { const p = [a()]; return { plugins: p }; });", "vite.config.js").text, /const p = \[a\(\), vibegarden\(\)\]/);
  // What can't be read for certain is left to the person: a list that may be
  // another by the time it is used, or a config with more than one return
  assert.deepEqual(withVitePlugin("export default defineConfig(() => { let p = [a()]; p = []; return { plugins: p }; });", "vite.config.js"), { reason: "its plugins aren't a plain list" });
  assert.deepEqual(withVitePlugin("export default defineConfig(() => { const p = more(); return { plugins: p }; });", "vite.config.js"), { reason: "its plugins aren't a plain list" });
  assert.deepEqual(withVitePlugin("export default defineConfig(({ mode }) => { if (mode === 'x') return { plugins: [] }; return { plugins: [a()] }; });", "vite.config.js"), { reason: "its exported config isn't a plain object" });
  // A return in a function of its own is that function's
  assert.match(withVitePlugin("export default defineConfig(() => { const f = () => { return 1; }; return { plugins: [a()] }; });", "vite.config.js").text, /plugins: \[a\(\), vibegarden\(\)\]/);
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

test("the Vite plugin's middlewares come before any other plugin's, wherever init put it in the list", () => {
  // A framework that serves every address itself (TanStack Start) would
  // otherwise answer /vibegarden, and draw its pages before runAs
  assert.equal(vibegarden().enforce, "pre");
});

test("Vite's own client loads the bubble on every page it serves, unless the app's HTML already does or the bubble is off", () => {
  const client = "/app/node_modules/vite/dist/client/client.mjs";
  const on = vibegarden({ preview: true }).transform.handler("export const x = 1;", client);
  assert.match(on.code, /^export const x = 1;/);
  assert.match(on.code, /script\[src\$="\/vibegarden\/bubble\.js"\]/, "not twice where the page has it");
  assert.match(on.code, /__vibegardenFrame/, "never in the garden's live frame");
  assert.equal(vibegarden({ preview: true, bubble: false }).transform.handler("export const x = 1;", client), null);
  assert.equal(vibegarden({ preview: true }).transform.handler("export const x = 1;", "/app/src/main.tsx"), null, "the app's own modules are left alone in a preview");
});

test("a TanStack app's root route loads the bubble too, where a builder's server writes the HTML and has its own client (Lovable's oj)", () => {
  const root = 'import { createRootRouteWithContext } from "@tanstack/react-router";\nexport const Route = createRootRouteWithContext()({});\n';
  const at = "/app/src/routes/__root.tsx";
  const on = (options, code = root, id = at) => vibegarden(options).transform.handler(code, id);
  for (const preview of [true, false]) {
    const { code } = on({ preview });
    assert.ok(code.startsWith(root), "every line where it was");
    assert.match(code, /typeof document === "undefined"/, "nothing on the server, where the same module runs");
    assert.match(code, /\/vibegarden\/bubble\.js/);
  }
  assert.match(on({ preview: true }, root.replace("WithContext", "")).code, /bubble\.js/);
  assert.equal(on({ preview: true, bubble: false }), null);
  assert.equal(on({ preview: true }, root, "/app/node_modules/@tanstack/react-router/dist/route.js"), null, "never a package's own file");
  assert.equal(on({ preview: true }, 'import { createFileRoute } from "@tanstack/react-router";\n', "/app/src/routes/index.tsx"), null, "no other route");
});

test("vite: a check a framework puts ahead of every plugin (Astro's trailing slashes) passes over the garden's own addresses, and Vite's check of the host doesn't", async (t) => {
  const root = await tempFolder(t, "vite-ahead", { ".git/HEAD": "ref: refs/heads/main\n", "package.json": { name: "ahead", private: true, type: "module" }, "index.html": "<!doctype html><p>app</p>" });
  // As Astro's own plugin does, once the others are in
  const slashes = { name: "slashes", configureServer: (server) => () => { server.middlewares.stack.unshift({ route: "", handle: (req, res, next) => { if (new URL(req.url, "http://x").pathname.endsWith("/")) return next(); res.statusCode = 404; res.end("Add a slash"); } }); } };
  const server = await createVite({ root, configFile: false, logLevel: "silent", plugins: [slashes, vibegarden({ out: await tempFolder(t, "vite-ahead-out", {}) })], server: { port: 0, host: "127.0.0.1", strictPort: false } });
  await server.listen();
  t.after(() => server.close());
  const { port } = server.httpServer.address();
  const status = (path, host = `127.0.0.1:${port}`) => new Promise((done, fail) => request({ host: "127.0.0.1", port, path, headers: { host } }, (res) => { res.destroy(); done(res.statusCode); }).on("error", fail).end());
  assert.equal(await status("/vibegarden/events"), 200);
  assert.equal(await status("/vibegarden/"), 200);
  assert.equal(await status("/about"), 404, "the app's own keep the check");
  assert.equal(await status("/vibegardening"), 404);
  assert.equal(await status("/vibegarden/events", "evil.example"), 403);
});

test("a garden in the app's own dev server with no browser to take pictures with says what brings them, and the person's own command doesn't", async (t) => {
  for (const [fronts, noBrowser, said] of [[false, true, /No pictures yet: run npx vibegarden --no-init once/], [true, true, null], [false, false, null]]) {
    const root = await folder(t, APP), garden = readingGarden({ noBrowser });
    const host = createHost({ repo: root, out: join(root, "..", "out-no-browser"), garden, fronts });
    t.after(() => host.close());
    const web = await host.handleWeb(new Request("http://localhost:5173/vibegarden/events"), { address: "127.0.0.1" }), reader = web.body.getReader();
    let heard = "";
    while (!/"notice":/.test(heard)) { const { value, done } = await reader.read(); if (done) break; heard += Buffer.from(value).toString("utf8"); }
    await reader.cancel();
    if (said) assert.match(heard, said); else assert.match(heard, /"notice":null/);
  }
});
