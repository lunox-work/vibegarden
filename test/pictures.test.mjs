// The live garden's own pictures: which pages get one, how a picture
// changes its page, the pass in the garden (with a stand-in browser), and
// the pass itself in a real browser against a small local app
import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGarden } from "../src/garden.mjs";
import { PICTURES_FILE, applyPictures, pictureKey, readPictures, takePictures, wantedPictures } from "../src/pictures.mjs";

const at = (s) => new Date(Date.UTC(2026, 11, 10, 12, 0, s)).toISOString();
const pageNode = (path, extra = {}) => ({ id: `route:guest:${path}`, type: "page", role: "guest", path, label: path, status: "source-only", reason: null, evidence: [{ kind: "source", file: "src/App.tsx" }], ...extra });
const graphOf = (...nodes) => ({ roles: [{ name: "guest", kind: "account" }], nodes, edges: [] });
const pics = (...entries) => new Map(entries.map((e) => [pictureKey(e.role ?? "guest", e.path), { role: "guest", ...e }]));
const captured = (path, extra = {}) => ({ path, status: "captured", at: at(10), url: `http://localhost:5210${path}`, screenshot: `shots/live-guest-${path.length}-desktop.png`, heading: null, summary: "", profiles: {}, outcomes: {}, ...extra });

test("a picture opens its page: observed, with the picture as its browser evidence", () => {
  const g = applyPictures(graphOf(pageNode("/"), pageNode("/pricing"), pageNode("/admin"), pageNode("/old"), pageNode("/gone"), pageNode("/new")), pics(
    captured("/"), captured("/pricing", { heading: "Plans" }),
    { path: "/admin", status: "gate", at: at(10) },
    { path: "/old", status: "redirected", landed: "/pricing", at: at(10) },
    { path: "/gone", status: "failed", reason: "Answered HTTP 404", at: at(10) },
  ));
  const by = Object.fromEntries(g.nodes.map((n) => [n.path, n]));
  assert.equal(by["/"].status, "observed");
  assert.deepEqual(by["/"].evidence.map((e) => e.kind), ["source", "browser"]);
  assert.equal(by["/"].evidence[1].screenshot, "shots/live-guest-1-desktop.png");
  assert.equal(by["/"].label, "/", "Home keeps its name");
  assert.equal(by["/pricing"].label, "Plans", "named by the heading it showed");
  assert.deepEqual([by["/admin"].status, by["/admin"].reason], ["blocked", "Sign-in gate"]);
  assert.deepEqual([by["/old"].status, by["/old"].reason, by["/old"].evidence.length], ["observed", "Redirects to /pricing", 1]);
  assert.deepEqual([by["/gone"].status, by["/gone"].reason], ["source-only", "Answered HTTP 404"]);
  assert.equal(by["/new"].status, "source-only", "no picture, still pending");
  assert.equal(g.baseUrl, "http://localhost:5210");
});

test("a heading another page of the journey carries doesn't name a page", () => {
  const g = applyPictures(graphOf(pageNode("/a"), pageNode("/b"), pageNode("/c", { label: "Gather" })), pics(captured("/a", { heading: "Gather" }), captured("/b", { heading: "Gather" })));
  assert.deepEqual(g.nodes.map((n) => n.label), ["/a", "/b", "Gather"]);
});

test("wanted: pages with no picture, or whose code changed after their picture", () => {
  const g = graphOf(
    pageNode("/"), // no picture
    pageNode("/fresh", { lastChange: { at: at(5) } }), // pictured after its change
    pageNode("/stale", { lastChange: { at: at(30) } }), // changed after its picture
    pageNode("/behind", { behind: { at: at(30) } }), // the code behind it changed
    pageNode("/items/:id"), // a pattern, no address known
    pageNode("/projects/:id"), // a pattern pictured before
    { ...pageNode("/m"), role: "member" }, // not a journey asked for
  );
  const wanted = wantedPictures(g, pics(captured("/fresh"), captured("/stale"), captured("/behind"), captured("/projects/:id", { url: "http://localhost:5210/projects/3", lastChange: null, at: at(1) })));
  assert.deepEqual(wanted.map((t) => [t.path, t.url]), [["/", "/"], ["/stale", "/stale"], ["/behind", "/behind"], ["/items/:id", null]]);
  assert.equal(wantedPictures(g, new Map(), { max: 2 }).length, 2);
});

// A stand-in browser: every target captured, each with a small file
function fakeBrowser(calls) {
  return async ({ targets, out, onPicture, onProgress }) => {
    calls.push(targets.map((t) => t.path));
    await mkdir(join(out, "shots"), { recursive: true });
    onProgress(0, targets.length, "pages");
    for (const [i, t] of targets.entries()) {
      const shot = `shots/live-${t.role}-${i}-desktop.png`;
      await writeFile(join(out, shot), "png");
      onPicture({ role: t.role, path: t.path, status: "captured", at: new Date().toISOString(), url: `http://localhost${t.url}`, screenshot: shot, heading: null, summary: "", profiles: { desktop: shot }, outcomes: { desktop: { status: "captured" } } });
      onProgress(i + 1, targets.length, "pages");
    }
  };
}
async function appServer(t) {
  const server = createServer((req, res) => res.end("ok"));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-pictures-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const files = {
    "package.json": JSON.stringify({ dependencies: { "react-router-dom": "6", vite: "5" } }),
    "src/App.tsx": 'import { Routes, Route } from "react-router-dom";\nimport A from "./pages/A";\nimport B from "./pages/B";\nexport const App = () => (<Routes>\n  <Route path="/" element={<A />} />\n  <Route path="/pricing" element={<B />} />\n</Routes>);\n',
    "src/pages/A.tsx": "export default function A() { return null; }\n",
    "src/pages/B.tsx": "export default function B() { return null; }\n",
  };
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, "app", path, ".."), { recursive: true });
    await writeFile(join(root, "app", path), content);
  }
  return { repo: join(root, "app"), out: join(root, "out") };
}
const settle = async (g) => {
  for (let i = 0; i < 200 && !g.picturing; i++) await new Promise((r) => setTimeout(r, 5));
  await g.picturing;
};

test("the garden draws the tree first, then streams each picture in, and keeps them for next time", async (t) => {
  const { repo, out } = await fixture(t);
  const url = await appServer(t);
  const calls = [], seen = [];
  const g = createGarden({ repo, out, appUrl: url, pictures: true, takePictures: fakeBrowser(calls), throttleMs: 0 });
  t.after(() => g.close());
  g.subscribe((s) => seen.push({ stage: s.stage, observed: s.graph.nodes.filter((n) => n.type === "page" && n.status === "observed").length }));
  const first = await g.start();
  assert.ok(first.nodes.filter((n) => n.type === "page").every((n) => n.status === "source-only"), "the tree is drawn before any picture");
  await settle(g);
  assert.deepEqual(calls, [["/", "/pricing"]]);
  assert.ok(seen.some((s) => s.stage === "Taking pictures of the pages… 1 of 2" && s.observed === 1), "pictures arrive one at a time, with a progress line");
  assert.deepEqual(seen.at(-1), { stage: null, observed: 2 });
  assert.equal(g.stage, null);
  const kept = JSON.parse(await readFile(join(out, PICTURES_FILE), "utf8"));
  assert.deepEqual(kept.pages.map((p) => [p.path, p.status]), [["/", "captured"], ["/pricing", "captured"]]);

  // A restarted dev server: the pictures are there at once, none retaken
  const again = [];
  const g2 = createGarden({ repo, out, appUrl: url, pictures: true, takePictures: fakeBrowser(again), throttleMs: 0 });
  t.after(() => g2.close());
  const restarted = await g2.start();
  assert.equal(restarted.nodes.filter((n) => n.type === "page" && n.status === "observed").length, 2);
  await settle(g2);
  assert.deepEqual(again, []);
});

test("no pictures without a local app answering, or with pictures off", async (t) => {
  const { repo, out } = await fixture(t);
  const calls = [];
  const down = createGarden({ repo, out, appUrl: "http://127.0.0.1:9", pictures: true, takePictures: fakeBrowser(calls), throttleMs: 0, pictureRetryMs: 60000 });
  t.after(() => down.close());
  await down.start();
  await settle(down);
  const remote = createGarden({ repo, out, appUrl: "https://example.com", pictures: true, takePictures: fakeBrowser(calls), throttleMs: 0 });
  t.after(() => remote.close());
  await remote.start();
  await settle(remote);
  const off = createGarden({ repo, out, appUrl: await appServer(t), pictures: false, takePictures: fakeBrowser(calls), throttleMs: 0 });
  t.after(() => off.close());
  await off.start();
  await settle(off);
  assert.deepEqual(calls, []);
});

test("a host's first address starts the pictures when the garden had none", async (t) => {
  const { repo, out } = await fixture(t);
  const calls = [];
  const g = createGarden({ repo, out, pictures: true, takePictures: fakeBrowser(calls), throttleMs: 0 });
  t.after(() => g.close());
  await g.start();
  await settle(g);
  assert.deepEqual(calls, []);
  g.appAt(await appServer(t));
  await settle(g);
  assert.deepEqual(calls, [["/", "/pricing"]]);
});

test("an edited page is pictured again; the others keep theirs", async (t) => {
  const { repo, out } = await fixture(t);
  const git = (...args) => execFileSync("git", args, { cwd: repo, stdio: "ignore" });
  git("init", "-q"); git("add", "."); git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "first");
  const calls = [];
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, takePictures: fakeBrowser(calls), throttleMs: 0, pictureDelayMs: 0 });
  t.after(() => g.close());
  await g.start();
  await settle(g);
  assert.deepEqual(calls, [["/", "/pricing"]]);
  await new Promise((r) => setTimeout(r, 20));
  await writeFile(join(repo, "src/pages/B.tsx"), "export default function B() { return 'Plans'; }\n");
  await g.changed([join(repo, "src/pages/B.tsx")]);
  await settle(g);
  assert.deepEqual(calls, [["/", "/pricing"], ["/pricing"]]);
});

// A small app: a home page linking to a record and About, a moved address,
// a page behind a sign-in, one that's gone, and a beacon that tries to save
function smallApp(t) {
  const posts = [];
  const html = (body) => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;
  const server = createServer((req, res) => {
    if (req.method !== "GET") { posts.push(`${req.method} ${req.url}`); res.end("{}"); return; }
    const page = {
      "/": html('<h1>Home</h1><a href="/items/7">Item</a> <a href="/about">About</a>'),
      "/about": html('<h1>About us</h1><script>fetch("/api/visits", { method: "POST" })</script>'),
      "/items/7": html("<h1>Item seven</h1>"),
      "/admin": html("<h1>Welcome back</h1><button>Continue with Google</button>"),
    }[req.url];
    if (req.url === "/old") { res.writeHead(302, { location: "/about" }); res.end(); return; }
    if (!page) { res.writeHead(404, { "content-type": "text/html" }); res.end(html("<h1>Not found</h1>")); return; }
    res.writeHead(200, { "content-type": "text/html" });
    res.end(page);
  });
  t.after(() => server.close());
  return new Promise((done) => server.listen(0, "127.0.0.1", () => done({ url: `http://127.0.0.1:${server.address().port}`, posts })));
}

test("in a real browser: each page at three sizes, a pattern page by a link, and nothing counted that wasn't seen", { timeout: 120000 }, async (t) => {
  const { url, posts } = await smallApp(t);
  const out = await mkdtemp(join(tmpdir(), "vibegarden-pictures-out-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const paths = ["/", "/about", "/items/:id", "/old", "/admin", "/gone"];
  const targets = paths.map((path) => ({ role: "guest", path, url: path.includes(":") ? null : path }));
  const got = [], progress = [];
  await takePictures({ baseUrl: url, targets, out, routes: paths.map((path) => ({ path })), onPicture: (e) => got.push(structuredClone(e)), onProgress: (...p) => progress.push(p.join(" ")) });
  // The pattern page joins the count once Home's link gives it an address
  assert.deepEqual(progress, ["0 5 pages", "1 6 pages", "2 6 pages", "3 6 pages", "4 6 pages", "5 6 pages", "6 6 pages", "0 3 sizes", "1 3 sizes", "2 3 sizes", "3 3 sizes"]);
  const last = new Map(got.map((e) => [e.path, e]));
  assert.deepEqual(paths.map((p) => last.get(p)?.status), ["captured", "captured", "captured", "redirected", "gate", "failed"]);
  assert.equal(last.get("/items/:id").url, `${url}/items/7`);
  assert.equal(last.get("/about").heading, "About us");
  assert.equal(last.get("/old").landed, "/about");
  assert.equal(last.get("/gone").reason, "Answered HTTP 404");
  for (const p of ["/", "/about", "/items/:id"]) {
    const e = last.get(p);
    assert.deepEqual(Object.keys(e.profiles), ["desktop", "tablet", "phone"], p);
    for (const shot of Object.values(e.profiles)) {
      assert.match(shot, /^shots\/live-guest-/);
      assert.ok((await stat(join(out, shot))).size > 0, shot);
    }
  }
  // Desktop first for every page, so the tree fills in before the other sizes
  const firstSized = got.findIndex((e) => e.profiles?.tablet);
  assert.ok(got.slice(0, firstSized).length >= paths.length, "every page's desktop picture comes before any tablet one");
  assert.deepEqual(posts, [], "the writes guard dropped the beacon");
  const read = await readPictures(out);
  assert.equal(read.size, 0, "nothing kept until the garden writes it");
});

test("a save to a host in settings.writeHosts is never sent while a picture is taken; a read through POST is", { timeout: 120000 }, async (t) => {
  // *.localhost reaches this server without DNS but isn't a local address to
  // the guard, so it stands in for a hosted backend such as Supabase
  const log = [];
  const server = createServer((req, res) => {
    const host = req.headers.host.split(":")[0], path = new URL(req.url, "http://x").pathname;
    if (req.method !== "GET") { log.push(`${req.method} ${host} ${path}`); res.writeHead(200, { "access-control-allow-origin": "*" }); res.end("{}"); return; }
    if (path !== "/") { res.writeHead(404, { "content-type": "text/html" }); res.end("<h1>Not found</h1>"); return; }
    res.setHeader("content-type", "text/html");
    res.end(`<!doctype html><title>Hosted</title><h1>Hosted</h1><script>
      const send = (host, path) => fetch("http://" + host + ":" + location.port + path, { method: "POST", mode: "no-cors", body: "{}" }).catch(() => {});
      send("api.localhost", "/rest/v1/views"); send("api.localhost", "/auth/v1/token"); send("other.localhost", "/rest/v1/notes");
    </script>`);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const out = await mkdtemp(join(tmpdir(), "vibegarden-pictures-hosted-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const got = await takePictures({ baseUrl: `http://127.0.0.1:${server.address().port}`, targets: [{ role: "guest", path: "/", url: "/" }], out, settings: { writeHosts: ["API.localhost"], reads: ["POST /auth/v1/token"] } });
  assert.equal(got[0].status, "captured");
  assert.ok(!log.includes("POST api.localhost /rest/v1/views"), `the listed host's save was dropped at every size (${log.join(", ")})`);
  assert.ok(log.includes("POST api.localhost /auth/v1/token"), "a request named in settings.reads goes through");
  assert.ok(log.includes("POST other.localhost /rest/v1/notes"), "a host the guard doesn't cover isn't stopped");
});
