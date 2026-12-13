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
import { PICTURES_FILE, applyPictures, borrowAim, brokenOf, pictureKey, readPictures, takePictures, wantedPictures } from "../src/pictures.mjs";

const at = (s) => new Date(Date.UTC(2026, 11, 10, 12, 0, s)).toISOString();
const pageNode = (path, extra = {}) => ({ id: `route:guest:${path}`, type: "page", role: "guest", path, label: path, status: "source-only", reason: null, evidence: [{ kind: "source", file: "src/App.tsx" }], ...extra });
const graphOf = (...nodes) => ({ roles: [{ name: "guest", kind: "account" }], nodes, edges: [] });
const pics = (...entries) => new Map(entries.map((e) => [pictureKey(e.role ?? "guest", e.path), { role: "guest", ...e }]));
const captured = (path, extra = {}) => ({ path, status: "captured", at: at(10), url: `http://localhost:5210${path}`, screenshot: `shots/live-guest-${path.length}-desktop.png`, heading: null, summary: "", profiles: {}, outcomes: {}, links: [], ...extra });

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
  assert.deepEqual([by["/old"].status, by["/old"].reason, by["/old"].evidence.length], ["blocked", "Went to /pricing instead", 1], "sent elsewhere: no picture, so pending");
  assert.deepEqual([by["/gone"].status, by["/gone"].reason], ["source-only", "Answered HTTP 404"]);
  assert.equal(by["/new"].status, "source-only", "no picture, still pending");
  assert.equal(g.baseUrl, "http://localhost:5210");
});

test("links between pictured pages are edges, and a page is reached by clicking from where a visit starts", () => {
  const g = applyPictures(graphOf(
    pageNode("/"), pageNode("/pricing"), pageNode("/settings"), pageNode("/settings/billing"), pageNode("/hidden"),
    pageNode("/admin"), pageNode("/new"), pageNode("/projects/:id"),
  ), pics(
    captured("/", { links: ["/pricing", "/admin", "/new", "/projects/:id", "/nowhere"] }),
    captured("/pricing", { links: ["/", "/settings/billing"] }),
    captured("/settings", { links: ["/settings/billing"] }), // pictured, nothing links to it
    captured("/settings/billing"),
    captured("/hidden"),
    { path: "/admin", status: "gate", at: at(10) },
    captured("/projects/:id", { url: "http://localhost:5210/projects/3" }),
  ));
  const by = Object.fromEntries(g.nodes.map((n) => [n.path, n]));
  const id = (path) => by[path].id;
  assert.deepEqual(g.edges.filter((e) => e.from === id("/")).map((e) => by[Object.keys(by).find((k) => by[k].id === e.to)].path), ["/pricing", "/admin", "/new", "/projects/:id"], "a link to a route the app hasn't got is left out");
  assert.ok(g.edges.every((e) => e.action === "link" && e.role === "guest" && e.status === "observed"));
  assert.deepEqual(by["/"].reach, { from: null }, "a visit starts at Home");
  assert.deepEqual(by["/pricing"].reach, { from: id("/") });
  assert.deepEqual(by["/projects/:id"].reach, { from: id("/") });
  assert.deepEqual(by["/settings/billing"].reach, { from: id("/pricing") }, "reached from another branch: its parent isn't reachable");
  assert.equal(by["/settings"].reach, null, "pictured, but only by its address");
  assert.equal(by["/hidden"].reach, null);
  assert.equal(by["/admin"].reach, null, "linked, but the browser was stopped there");
  assert.equal(by["/new"].reach, null, "linked, but never opened");
});

test("a page's tree parent is its way in when it links there; a visit starts where Home sends it", () => {
  const g = applyPictures(graphOf(pageNode("/"), pageNode("/home"), pageNode("/docs"), pageNode("/docs/api"), pageNode("/blog")), pics(
    { path: "/", status: "redirected", landed: "/home", at: at(10) },
    captured("/home", { links: ["/blog", "/docs", "/docs/api"] }),
    captured("/docs", { links: ["/docs/api"] }),
    captured("/docs/api"),
    captured("/blog", { links: ["/docs/api"] }),
  ));
  const by = Object.fromEntries(g.nodes.map((n) => [n.path, n]));
  assert.equal(by["/"].reach, null);
  assert.deepEqual(by["/home"].reach, { from: null });
  assert.deepEqual(by["/docs/api"].reach, { from: by["/docs"].id }, "its parent on the tree links to it");
});

test("a picture kept before links were is taken again", () => {
  const g = graphOf(pageNode("/"), pageNode("/gate"));
  const old = captured("/");
  delete old.links;
  assert.deepEqual(wantedPictures(g, pics(old, { path: "/gate", status: "gate", at: at(10) })).map((t) => t.path), ["/"]);
});

test("a signed-in user's page stopped at sign-in before its sign-in was saved is taken again", () => {
  const member = (path) => pageNode(path, { id: `route:member:${path}`, role: "member" });
  const g = { roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account" }], edges: [], nodes: [member("/m"), member("/n")] };
  const p = new Map([
    [pictureKey("member", "/m"), { role: "member", path: "/m", status: "gate", at: at(10) }],
    [pictureKey("member", "/n"), { role: "member", ...captured("/n") }],
  ]);
  const wanted = (sessionAt) => wantedPictures(g, p, { roles: ["member"], sessionAt }).map((t) => t.path);
  assert.deepEqual(wanted({}), []);
  assert.deepEqual(wanted({ member: Date.parse(at(5)) }), [], "a sign-in older than the stop changes nothing");
  assert.deepEqual(wanted({ member: Date.parse(at(20)) }), ["/m"], "one saved since: the stop is tried again, the picture kept");
});

test("this browser's sign-in goes to the first signed-in user while it has none, a copy, or one that ran out, judged by pages a visitor is stopped at, never the sign-in page", () => {
  const graph = (signin, extra = {}) => ({ roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account", signin, ...extra }], nodes: [], edges: [] });
  const p = new Map([
    [pictureKey("guest", "/auth"), { role: "guest", path: "/auth", status: "gate", at: at(10) }],
    [pictureKey("guest", "/dashboard"), { role: "guest", path: "/dashboard", status: "redirected", landed: "/auth", at: at(10) }],
    [pictureKey("guest", "/projects/:id"), { role: "guest", path: "/projects/:id", status: "redirected", landed: "/auth", at: at(10) }],
  ]);
  assert.deepEqual(borrowAim(graph("none"), p), { who: "member", paths: ["/dashboard"] });
  assert.deepEqual(borrowAim(graph("out"), p), { who: "member", paths: ["/dashboard"] }, "its own sign-in ran out");
  assert.deepEqual(borrowAim(graph("ok", { borrowed: true }), p), { who: "member", paths: ["/dashboard"] });
  assert.equal(borrowAim(graph("ok"), p), null, "one made in a window of its own that gets in is the person's");
  assert.equal(borrowAim(graph("none"), new Map([[pictureKey("guest", "/auth"), { role: "guest", path: "/auth", status: "gate", at: at(10) }]])), null, "the sign-in page alone judges nothing");
});

test("a pattern page that failed for what may pass is tried again at the address a link gave it", () => {
  const g = graphOf(pageNode("/"), pageNode("/projects/:id"));
  const failed = { path: "/projects/:id", status: "failed", reason: "page.goto: Timeout", retry: true, url: "http://localhost:5210/projects/3", at: at(10) };
  assert.deepEqual(wantedPictures(g, pics(captured("/"), failed)).map((t) => [t.path, t.url]), [["/projects/:id", "/projects/3"]]);
  assert.deepEqual(wantedPictures(g, pics(captured("/"), { ...failed, tries: 3 })), [], "after its last try it waits for Try again");
});

test("a heading another page of the journey carries doesn't name a page", () => {
  const g = applyPictures(graphOf(pageNode("/a"), pageNode("/b"), pageNode("/c", { label: "Gather" })), pics(captured("/a", { heading: "Gather" }), captured("/b", { heading: "Gather" })));
  assert.deepEqual(g.nodes.map((n) => n.label), ["/a", "/b", "Gather"]);
});

test("a page the garden tried and couldn't open is broken, with why; never a Visitor's page for want of a sign-in", () => {
  const member = (path, extra = {}) => pageNode(path, { id: `route:member:${path}`, role: "member", ...extra });
  const g = applyPictures({ roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account" }], edges: [], nodes: [
    pageNode("/"), pageNode("/admin"), pageNode("/profile"), pageNode("/settings"), pageNode("/home"), pageNode("/gone"), pageNode("/later"), pageNode("/down"),
    member("/admin"), member("/profile"), member("/billing"), member("/down"),
  ] }, pics(
    captured("/"),
    { path: "/admin", status: "redirected", landed: "/login", signin: true, at: at(1) },
    { path: "/profile", status: "gate", at: at(1) },
    // Kept before the browser looked for a password field: told by its address
    { path: "/settings", status: "redirected", landed: "/auth/sign-in", at: at(1) },
    { path: "/home", status: "redirected", landed: "/", at: at(1) },
    { path: "/gone", status: "failed", reason: "Answered HTTP 404", at: at(1) },
    { path: "/down", status: "failed", reason: "Answered HTTP 500", at: at(1) },
    { role: "member", ...captured("/admin") },
    { role: "member", path: "/profile", status: "redirected", landed: "/", at: at(1) },
    { role: "member", path: "/billing", status: "gate", at: at(1) },
    { role: "member", ...captured("/down") },
  ));
  const of = (role, path) => g.nodes.find((n) => n.role === role && n.path === path).broken;
  assert.equal(of("guest", "/"), null);
  assert.equal(of("guest", "/admin"), null, "a visitor is sent to sign in: the app as built");
  assert.equal(of("guest", "/profile"), null, "a gate for a visitor is the app as built");
  assert.equal(of("guest", "/settings"), null);
  assert.equal(of("guest", "/home"), null, "a redirect elsewhere is the app working: it stays on the tree");
  assert.deepEqual(of("guest", "/gone"), { why: "failed", reason: "Answered HTTP 404" });
  assert.equal(of("guest", "/down"), null, "a member opened it: nothing to mend for a visitor");
  assert.equal(of("guest", "/later"), null, "not tried yet");
  assert.equal(of("member", "/profile"), null);
  assert.equal(g.roles[1].signin, "ok", "Member's sign-in got into /admin");
  assert.deepEqual(of("member", "/billing"), { why: "signin", reason: "Sign-in gate" }, "this account gets into the rest and not into this page");
  // Worked out again with every application of the pictures
  brokenOf(g, new Map());
  assert.equal(of("guest", "/gone"), null);
});

test("a signed-in user's journey says whether it has a sign-in: none, one that ran out, or one that gets in", () => {
  const member = (path) => pageNode(path, { id: `route:member:${path}`, role: "member" });
  const graph = () => ({ roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account" }, { name: "admin", kind: "account" }, { name: "owner", kind: "context" }], edges: [], nodes: [
    pageNode("/"), pageNode("/account"), pageNode("/billing"), member("/"), member("/account"), member("/billing"),
    pageNode("/admin", { id: "route:admin:/admin", role: "admin" }),
  ] });
  const signin = (g) => Object.fromEntries(g.roles.map((r) => [r.name, r.signin]));
  const broken = (g, path) => g.nodes.find((n) => n.role === "member" && n.path === path).broken ?? null;
  const visitor = [captured("/"), { path: "/account", status: "gate", at: at(1) }, { path: "/billing", status: "redirected", landed: "/login", signin: true, at: at(1) }];
  const m = (entry) => ({ role: "member", ...entry });

  // Visitor has no sign-in to have, and a state of a user isn't pictured, so neither says
  assert.deepEqual(signin(applyPictures(graph(), new Map(), { saved: new Set() })), { guest: undefined, member: "none", admin: "none", owner: undefined });
  assert.deepEqual(signin(applyPictures(graph(), pics(...visitor), { saved: new Set(["member"]) })), { guest: undefined, member: "ok", admin: "none", owner: undefined }, "saved, not tried yet");

  const in1 = applyPictures(graph(), pics(...visitor, m(captured("/")), m(captured("/account")), m({ path: "/billing", status: "gate", at: at(2) })), { saved: new Set(["member"]) });
  assert.equal(signin(in1).member, "ok", "it opened a page a visitor couldn't");
  assert.deepEqual(broken(in1, "/billing"), { why: "signin", reason: "Sign-in gate" });

  const out1 = applyPictures(graph(), pics(...visitor, m(captured("/")), m({ path: "/account", status: "gate", at: at(2) })), { saved: new Set(["member"]) });
  assert.equal(signin(out1).member, "out", "stopped at sign-in, and it opened nothing a visitor couldn't");
  assert.equal(broken(out1, "/account"), null, "the journey's trouble, not the page's: it stays on the tree");

  const out2 = applyPictures(graph(), pics(...visitor, m(captured("/account")), m({ path: "/billing", status: "gate", opened: true, at: at(2) })), { saved: new Set(["member"]) });
  assert.equal(signin(out2).member, "out", "a page it opened before is stopped at sign-in now");
  assert.equal(broken(out2, "/billing"), null);

  // Without the saved names, a journey with a picture had a sign-in
  assert.deepEqual(signin(applyPictures(graph(), pics(...visitor, m(captured("/account"))))), { guest: undefined, member: "ok", admin: "none", owner: undefined });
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
  // The journeys are pictured side by side: the cap is each journey's, so a
  // big Visitor tree never leaves Member's without pictures
  assert.deepEqual(wantedPictures(g, new Map(), { roles: ["guest", "member"], max: 2 }).map((t) => `${t.role} ${t.path}`), ["guest /", "guest /fresh", "member /m"]);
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
      onPicture({ role: t.role, path: t.path, status: "captured", at: new Date().toISOString(), url: `http://localhost${t.url}`, screenshot: shot, heading: null, summary: "", profiles: { desktop: shot }, outcomes: { desktop: { status: "captured" } }, links: [] });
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
test("a visitor stopped at sign-in makes Member a journey that needs one; a saved sign-in pictures it, and one that runs out is said", async (t) => {
  const { repo, out } = await fixture(t);
  const url = await appServer(t);
  const was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = join(out, "..", "sessions");
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  // A visitor is sent to sign in at /pricing; a member gets in, until the sign-in runs out
  const calls = [], capture = fakeBrowser([]);
  let ranOut = false;
  const takePictures = async (opts) => {
    calls.push(opts.targets.map((t) => `${t.role} ${t.path}`));
    const sent = opts.targets.filter((t) => t.path === "/pricing" && (t.role === "guest" || ranOut));
    for (const t of sent) opts.onPicture({ role: t.role, path: t.path, status: "redirected", landed: "/login", signin: true, at: new Date().toISOString() });
    await capture({ ...opts, targets: opts.targets.filter((t) => !sent.includes(t)) });
  };
  const g = createGarden({ repo, out, appUrl: url, pictures: true, takePictures, throttleMs: 0 });
  t.after(() => g.close());
  await g.start();
  assert.deepEqual(g.graph.roles.map((r) => r.name), ["guest"], "no sign-in in the code, and none seen yet");
  await settle(g);
  const page = (role, path) => g.graph.nodes.find((n) => n.type === "page" && n.role === role && n.path === path);
  const journey = (name) => g.graph.roles.find((r) => r.name === name);
  assert.equal(page("guest", "/pricing").status, "blocked");
  assert.equal(page("guest", "/pricing").broken, null, "the app as built for a visitor: it stays on the tree");
  assert.equal(journey("member")?.signin, "none", "a visitor was sent to sign in, so someone signs in");
  assert.equal(page("member", "/pricing").status, "source-only");
  assert.deepEqual(calls, [["guest /", "guest /pricing"]], "nothing is opened as Member without a sign-in");

  // The garden's Sign in saved Member's sign-in
  await mkdir(join(out, "..", "sessions", "app"), { recursive: true });
  await writeFile(join(out, "..", "sessions", "app", "member.json"), JSON.stringify({ cookies: [], origins: [] }));
  await g.signedIn();
  for (let i = 0; i < 200 && calls.length < 2; i++) await new Promise((r) => setTimeout(r, 5));
  await settle(g);
  assert.deepEqual(calls[1], ["member /", "member /pricing"]);
  assert.equal(page("member", "/pricing").status, "observed");
  assert.equal(journey("member").signin, "ok");

  // The sign-in ran out: the page it opened before is stopped at sign-in
  ranOut = true;
  assert.equal(g.retakePages([pictureKey("member", "/pricing")]), 1);
  await settle(g);
  assert.equal(journey("member").signin, "out");
  assert.equal(page("member", "/pricing").broken, null, "the journey's trouble: nothing falls");
  assert.equal(JSON.parse(await readFile(join(out, PICTURES_FILE), "utf8")).pages.find((p) => p.role === "member" && p.path === "/pricing").opened, true, "kept for the next start");

  // Signed in again: what was stopped at sign-in is taken again
  ranOut = false;
  await g.signedIn();
  await settle(g);
  assert.deepEqual(calls.at(-1), ["member /pricing"]);
  assert.equal(journey("member").signin, "ok");

  // Try again: the page alone, taken again
  assert.equal(g.retakePages([pictureKey("member", "/pricing"), "member /nowhere"]), 1);
  await settle(g);
  assert.deepEqual(calls.at(-1), ["member /pricing"]);
});

test("a sign-in saved outside the garden (a terminal, a reset) is picked up with no click", async (t) => {
  const { repo, out } = await fixture(t);
  const url = await appServer(t);
  const was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = join(out, "..", "sessions");
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  const calls = [], capture = fakeBrowser([]);
  const takePictures = async (opts) => {
    calls.push(opts.targets.map((t) => `${t.role} ${t.path}`));
    const sent = opts.targets.filter((t) => t.path === "/pricing" && t.role === "guest");
    for (const t of sent) opts.onPicture({ role: t.role, path: t.path, status: "redirected", landed: "/login", signin: true, at: new Date().toISOString() });
    await capture({ ...opts, targets: opts.targets.filter((t) => !sent.includes(t)) });
  };
  const g = createGarden({ repo, out, appUrl: url, pictures: true, takePictures, throttleMs: 0, sessionsPollMs: 20 });
  t.after(() => g.close());
  await g.start();
  await settle(g);
  const journey = (name) => g.graph.roles.find((r) => r.name === name);
  assert.equal(journey("member")?.signin, "none");

  // vibegarden signin member, in a terminal: nothing tells the garden
  await mkdir(join(out, "..", "sessions", "app"), { recursive: true });
  await writeFile(join(out, "..", "sessions", "app", "member.json"), JSON.stringify({ cookies: [], origins: [] }));
  for (let i = 0; i < 400 && calls.length < 2; i++) await new Promise((r) => setTimeout(r, 5));
  await settle(g);
  assert.deepEqual(calls[1], ["member /", "member /pricing"], "Member's pages are pictured");
  assert.equal(journey("member").signin, "ok");

  // Removed: the journey needs a sign-in again
  await rm(join(out, "..", "sessions", "app", "member.json"));
  for (let i = 0; i < 400 && journey("member")?.signin !== "none"; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(journey("member").signin, "none");
});

test("a picture that failed for what may pass is tried again by itself, pending meanwhile, and falls only after its last try", async (t) => {
  const { repo, out } = await fixture(t);
  const url = await appServer(t);
  const calls = [], capture = fakeBrowser([]);
  let downFor = 2;
  const takePictures = async (opts) => {
    calls.push(opts.targets.map((t) => t.path));
    const failing = downFor-- > 0 ? opts.targets.filter((t) => t.path === "/pricing") : [];
    for (const t of failing) opts.onPicture({ role: t.role, path: t.path, status: "failed", reason: "page.goto: net::ERR_CONNECTION_REFUSED", url: new URL(t.url, opts.baseUrl).href, retry: true, at: new Date().toISOString() });
    await capture({ ...opts, targets: opts.targets.filter((t) => !failing.includes(t)) });
  };
  // Long enough that the page is seen pending between tries on a busy machine
  const g = createGarden({ repo, out, appUrl: url, pictures: true, takePictures, throttleMs: 0, pictureRetryMs: 1000 });
  t.after(() => g.close());
  await g.start();
  // The first pass, and no other: the next is a second away
  for (let i = 0; i < 400 && !calls.length; i++) await new Promise((r) => setTimeout(r, 5));
  while (g.picturing) await g.picturing;
  const pricing = () => g.graph.nodes.find((n) => n.type === "page" && n.path === "/pricing");
  assert.equal(calls.length, 1);
  assert.equal(pricing().status, "source-only");
  assert.equal(pricing().broken, null, "it will be tried again: pending, not on the ground");
  for (let i = 0; i < 1200 && pricing().status !== "observed"; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(pricing().status, "observed", "the third try opened it");
  assert.deepEqual(calls, [["/", "/pricing"], ["/pricing"], ["/pricing"]]);

  // Always down: it falls after its last try, for the person's Try again
  downFor = Infinity;
  g.retakePages([pictureKey("guest", "/pricing")]);
  for (let i = 0; i < 1200 && !pricing().broken; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(pricing().broken?.why, "failed");
  await settle(g);
  assert.equal(calls.length, 6, "tried three times, then left");
});

test("a change to the code gives every failed page one more try", async (t) => {
  const { repo, out } = await fixture(t);
  const url = await appServer(t);
  const calls = [], capture = fakeBrowser([]);
  let broken = true;
  const takePictures = async (opts) => {
    calls.push(opts.targets.map((t) => t.path));
    const failing = broken ? opts.targets.filter((t) => t.path === "/pricing") : [];
    for (const t of failing) opts.onPicture({ role: t.role, path: t.path, status: "failed", reason: "Showed the app's not-found page", at: new Date().toISOString() });
    await capture({ ...opts, targets: opts.targets.filter((t) => !failing.includes(t)) });
  };
  const g = createGarden({ repo, out, appUrl: url, pictures: true, takePictures, throttleMs: 0, pictureDelayMs: 0 });
  t.after(() => g.close());
  await g.start();
  await settle(g);
  const pricing = () => g.graph.nodes.find((n) => n.type === "page" && n.path === "/pricing");
  assert.equal(pricing().broken?.why, "failed", "not a failure that passes by itself: on the ground");
  // A fix in a file no page owns
  broken = false;
  await writeFile(join(repo, "src/App.tsx"), `${await readFile(join(repo, "src/App.tsx"), "utf8")}// fixed\n`);
  await g.changed([join(repo, "src/App.tsx")]);
  await settle(g);
  assert.deepEqual(calls.at(-1), ["/pricing"]);
  assert.equal(pricing().status, "observed");
});

test("in a real browser: a page that sends the browser to a sign-in form says so", { timeout: 60000 }, async (t) => {
  const html = (body) => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;
  const server = createServer((req, res) => {
    if (req.url === "/profile") { res.writeHead(302, { location: "/login" }); res.end(); return; }
    res.writeHead(200, { "content-type": "text/html" });
    res.end(req.url === "/login" ? html('<h1>Sign in</h1><input type="email"><input type="password">') : html("<h1>Home</h1>"));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const out = await mkdtemp(join(tmpdir(), "vibegarden-pictures-out-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const got = await takePictures({ baseUrl: `http://127.0.0.1:${server.address().port}`, targets: [{ role: "guest", path: "/profile", url: "/profile" }], out, routes: [{ path: "/profile" }, { path: "/login" }] });
  assert.deepEqual(got.map((e) => [e.status, e.landed, e.signin]), [["redirected", "/login", true]]);
});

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

// A small app whose pages answer slowly, counting how many are asked for at once
async function slowApp(t, slow = {}) {
  const html = (body) => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;
  const seen = { now: 0, most: 0 };
  const server = createServer((req, res) => {
    const send = (body) => { res.writeHead(200, { "content-type": "text/html" }); res.end(html(body)); };
    const wait = slow[req.url];
    if (wait == null && req.url !== "/") { res.writeHead(404, { "content-type": "text/html" }); res.end(html("<h1>Not found</h1>")); return; }
    seen.most = Math.max(seen.most, ++seen.now);
    setTimeout(() => { seen.now--; send(`<h1>${req.url}</h1>`); }, wait ?? 0);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const out = await mkdtemp(join(tmpdir(), "vibegarden-pictures-out-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  return { url: `http://127.0.0.1:${server.address().port}`, out, seen };
}

test("in a real browser: the journeys are pictured side by side, each in its own context", { timeout: 120000 }, async (t) => {
  // Slow enough to outlast the not-found looks and Member's pages, which
  // share the pass's tabs with it, on a busy machine
  const { url, out } = await slowApp(t, { "/slow": 6000, "/fast": 0 });
  const targets = [{ role: "guest", path: "/slow", url: "/slow" }, { role: "member", path: "/", url: "/" }, { role: "member", path: "/fast", url: "/fast" }];
  const got = [], taking = [], progress = [];
  await takePictures({
    baseUrl: url, targets, out, routes: [{ path: "/" }, { path: "/slow" }, { path: "/fast" }],
    onPicture: (e) => got.push(`${e.role} ${e.path} ${e.status}`), onTaking: ({ role, path }) => taking.push(`${role} ${path}`), onProgress: (...p) => progress.push(p.join(" ")),
  });
  assert.deepEqual(got.slice(0, 2).sort(), ["member / captured", "member /fast captured"], "Member's tree grows while Visitor's slow page is still loading");
  assert.equal(got[2], "guest /slow captured");
  assert.deepEqual(taking.slice(0, 3).sort(), ["guest /slow", "member /", "member /fast"], "both journeys, and both of Member's pages, start at once");
  assert.ok(taking.includes("member null") && taking.includes("guest null"), "each tab says when it is done");
  assert.deepEqual(progress, ["0 3 pages", "1 3 pages", "2 3 pages", "3 3 pages"], "one count across the journeys");
});

test("in a real browser: a journey's branches are pictured at once, never more pages than the pass allows", { timeout: 120000 }, async (t) => {
  const slow = { "/a": 800, "/b": 800, "/c": 800, "/d": 800, "/e": 800, "/f": 800 };
  const paths = Object.keys(slow);
  const targets = paths.map((path) => ({ role: "guest", path, url: path }));
  const routes = paths.map((path) => ({ path }));
  const wide = await slowApp(t, slow);
  const got = await takePictures({ baseUrl: wide.url, targets, out: wide.out, routes, pagesAtOnce: 3 });
  assert.deepEqual(got.map((e) => e.status), paths.map(() => "captured"));
  assert.equal(wide.seen.most, 3, "three pages asked for at once, and no more");
  const narrow = await slowApp(t, slow);
  await takePictures({ baseUrl: narrow.url, targets: targets.slice(0, 3), out: narrow.out, routes, pagesAtOnce: 1 });
  assert.equal(narrow.seen.most, 1, "one at a time when the pass allows one");
});

test("in a real browser: each page at desktop size, a pattern page by a link, and nothing counted that wasn't seen", { timeout: 120000 }, async (t) => {
  const { url, posts } = await smallApp(t);
  const out = await mkdtemp(join(tmpdir(), "vibegarden-pictures-out-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const paths = ["/", "/about", "/items/:id", "/old", "/admin", "/gone"];
  const targets = paths.map((path) => ({ role: "guest", path, url: path.includes(":") ? null : path }));
  const got = [], progress = [];
  await takePictures({ baseUrl: url, targets, out, routes: paths.map((path) => ({ path })), onPicture: (e) => got.push(structuredClone(e)), onProgress: (...p) => progress.push(p.join(" ")) });
  // The pattern page joins the count once Home's link gives it an address;
  // the pages are pictured side by side, so the count moves in any order
  assert.equal(progress[0], "0 5 pages");
  assert.equal(progress.at(-1), "6 6 pages", "one pass, at desktop: tablet and phone are the live frame's");
  assert.deepEqual(progress.slice(1).map((p) => Number(p.split(" ")[0])), [1, 2, 3, 4, 5, 6]);
  const last = new Map(got.map((e) => [e.path, e]));
  assert.deepEqual(paths.map((p) => last.get(p)?.status), ["captured", "captured", "captured", "redirected", "gate", "failed"]);
  assert.equal(last.get("/items/:id").url, `${url}/items/7`);
  assert.equal(last.get("/about").heading, "About us");
  assert.equal(last.get("/old").landed, "/about");
  assert.equal(last.get("/old").signin, undefined, "sent to a page with no password field");
  assert.equal(last.get("/gone").reason, "Answered HTTP 404");
  assert.deepEqual(last.get("/").links, ["/about", "/items/:id"], "each picture keeps the routes its page links to");
  assert.deepEqual(last.get("/about").links, []);
  for (const p of ["/", "/about", "/items/:id"]) {
    const e = last.get(p);
    assert.deepEqual(Object.keys(e.profiles), ["desktop"], p);
    for (const shot of Object.values(e.profiles)) {
      assert.match(shot, /^shots\/live-guest-/);
      assert.ok((await stat(join(out, shot))).size > 0, shot);
    }
  }
  assert.equal(got.length, paths.length, "each page once");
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
