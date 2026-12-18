// The app signs in by itself, through a dev sign-in the person set in its
// tests.json: a path of its own that signs in a made-up user in
// development, or a cookie it takes in development. The setting is checked
// strictly, tried after a saved sign-in, judged as any sign-in is, saved
// with a mark of its own when it gets in, and not tried again when it
// doesn't, until it changes. Nothing of its value is in the log or the tab
import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadSettings } from "../src/settings.mjs";
import { devMade, devPrint, devRefused, devSigninProblem, devSigninReport, saveDev, tryDevSignin } from "../src/dev-signin.mjs";
import { savedRoles, saveBorrowed } from "../src/signin.mjs";
import { launchBrowser } from "../src/browser.mjs";
import { createGarden } from "../src/garden.mjs";
import { createSigninLog } from "../src/signin-report.mjs";
import { pictureKey, readPictures } from "../src/pictures.mjs";

// What the tests look for anywhere they mustn't be
const MARKED = "marked-7f3a9c";

test("a dev sign-in setting: a path of the app's own or a cookie, and nothing else", async () => {
  for (const ok of [
    { member: { open: "/dev/sign-in?as=member" } },
    { admin: { cookie: "dev_user", value: "admin@example.test" } },
    { member: { open: "/api/dev-login" }, "client-admin": { cookie: "x", value: "1" } },
  ]) assert.equal(devSigninProblem(ok), null, JSON.stringify(ok));
  for (const [bad, said] of [
    [[], /must name each user/],
    [{}, /must name each user/],
    [{ guest: { open: "/x" } }, /never guest/],
    [{ Member: { open: "/x" } }, /lowercase/],
    [{ member: "/dev/sign-in" }, /must be \{ "open"/],
    [{ member: { open: "http://localhost:3000/dev/sign-in" } }, /a path on your app.*not a full address/],
    [{ member: { open: "https://elsewhere.example/sign-in" } }, /not a full address/],
    [{ member: { open: "//elsewhere.example/sign-in" } }, /not a full address/],
    [{ member: { open: "/\\elsewhere.example" } }, /not a full address/],
    [{ member: { open: "javascript:alert(1)" } }, /not a full address/],
    [{ member: { open: "/dev sign in" } }, /a path on your app/],
    [{ member: { open: "/vibegarden/status.json" } }, /not the garden's/],
    [{ member: { open: "/dev/sign-in?email=a@b.test&password=hunter2" } }, /mustn't carry a password/],
    [{ member: { open: "/x", cookie: "a", value: "b" } }, /and nothing else/],
    [{ member: { cookie: "a" } }, /and nothing else/],
    [{ member: { cookie: "a b", value: "c" } }, /a cookie's name/],
    [{ member: { cookie: "password", value: "c" } }, /mustn't be a password/],
    [{ member: { cookie: "dev_user", value: `${MARKED} x` } }, /the cookie's value/],
    [{ member: { cookie: "dev_user", value: "" } }, /the cookie's value/],
    [{ member: { form: { email: "a", password: "b" } } }, /and nothing else/],
  ]) {
    const problem = devSigninProblem(bad);
    assert.match(problem ?? "", said, JSON.stringify(bad));
    assert.ok(!problem.includes(MARKED) && !problem.includes("hunter2"), "no value in what is said");
  }
});

test("a dev sign-in is read from the person's tests.json alone, and a bad one is said and left out", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-dev-settings-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const at = (name) => join(dir, name);
  await writeFile(at("tests.generated.json"), JSON.stringify({ settings: { devSignin: { member: { open: "/agent/door" } }, timezone: "UTC" } }));
  await writeFile(at("tests.json"), JSON.stringify({ settings: { devSignin: { member: { cookie: "dev_user", value: "member@example.test" } } } }));
  const { settings, problems } = await loadSettings({ generated: at("tests.generated.json"), user: at("tests.json") });
  assert.deepEqual(settings, { timezone: "UTC", devSignin: { member: { cookie: "dev_user", value: "member@example.test" } } });
  assert.deepEqual(problems, ["tests.generated.json: settings.devSignin is read only from tests.json, the file you write by hand"]);
  await writeFile(at("tests.json"), JSON.stringify({ settings: { devSignin: { member: { open: `https://elsewhere.example/?${MARKED}` } } } }));
  const bad = await loadSettings({ generated: null, user: at("tests.json") });
  assert.deepEqual(bad.settings, {});
  assert.equal(bad.problems.length, 1);
  assert.match(bad.problems[0], /^tests\.json: settings\.devSignin\.member\.open must be a path on your app/);
  assert.ok(!bad.problems[0].includes(MARKED));
});

// A small app: /account and /pricing need a session (else it sends the
// browser to /login, a sign-in form);
// a session comes from /dev/sign-in?as=… (in development only: dev false
// answers 404), or from the dev_user cookie the app reads in development.
// /dev/nothing answers and sets nothing. /api/auth/session says who it is
const FORM = "<h1>Sign in</h1><form><input name=email><input type=password name=pw><button>Sign in</button></form>";
async function devApp(t, { dev = true } = {}) {
  const heard = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://x"), cookies = Object.fromEntries((req.headers.cookie ?? "").split(/;\s*/).filter(Boolean).map((c) => c.split("=")));
    heard.push(`${req.method} ${url.pathname}`);
    const who = cookies.sid?.startsWith("s-") ? cookies.sid.slice(2) : dev && cookies.dev_user ? cookies.dev_user.split("@")[0] : null;
    const html = (body) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(`<!doctype html><html><head><title>App</title></head><body>${body}</body></html>`); };
    if (url.pathname === "/dev/sign-in") {
      if (!dev) { res.writeHead(404); res.end(); return; }
      res.writeHead(302, { location: "/", "set-cookie": `sid=s-${url.searchParams.get("as")}; Path=/; HttpOnly; SameSite=Lax` });
      res.end();
      return;
    }
    if (url.pathname === "/api/auth/session") { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(who ? { user: { kind: who } } : {})); return; }
    if (url.pathname === "/dev/nothing") return html("<p>Nothing here</p>");
    if (url.pathname === "/login") return html(FORM);
    if (url.pathname === "/account" || url.pathname === "/pricing") {
      if (!who) { res.writeHead(302, { location: `/login?next=${url.pathname}` }); res.end(); return; }
      return html(`<h1>Your ${url.pathname.slice(1)}</h1><p>Signed in as ${who}. ${"Plenty of words about your plan and its settings. ".repeat(4)}</p>`);
    }
    return html("<h1>Home</h1><p>Welcome</p>");
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => { server.closeAllConnections(); server.close(() => done()); }));
  return { app: `http://127.0.0.1:${server.address().port}`, heard };
}

test("a dev sign-in opens the app's own path, or sets its cookie, and is judged by the pages a visitor was stopped at", async (t) => {
  const { app, heard } = await devApp(t);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const aim = { paths: ["/account"], kept: [], seen: {} };
  const roles = [{ name: "member", fields: { kind: "member" } }, { name: "client", fields: { kind: "client" } }];

  const byPath = await tryDevSignin({ who: "member", how: { open: "/dev/sign-in?as=member" }, app, aim, browser, roles });
  assert.equal(byPath.opened, true, byPath.why);
  assert.deepEqual(byPath.state.cookies.map((c) => [c.name, c.httpOnly]), [["sid", true]], "what the app set, and nothing else");
  assert.equal(byPath.is, null, "the app says it is theirs, or nothing");
  assert.ok(heard.includes("GET /dev/sign-in"));

  const byCookie = await tryDevSignin({ who: "member", how: { cookie: "dev_user", value: "member@example.test" }, app, aim, browser, roles });
  assert.equal(byCookie.opened, true, byCookie.why);
  assert.deepEqual(byCookie.state.cookies.map((c) => [c.name, c.domain, c.httpOnly]), [["dev_user", "127.0.0.1", true]]);

  // Another user's, by what the app says: not this one's
  const theirs = await tryDevSignin({ who: "member", how: { open: "/dev/sign-in?as=client" }, app, aim, browser, roles });
  assert.equal(theirs.opened, true);
  assert.equal(theirs.is, "client");

  // A path that sets nothing, and one that isn't there: nothing to judge
  const nothing = await tryDevSignin({ who: "member", how: { open: `/dev/nothing?as=${MARKED}` }, app, aim, browser, roles });
  assert.deepEqual([nothing.opened, nothing.why], [false, "opening /dev/nothing left nothing for the app"]);
  const shut = await devApp(t, { dev: false });
  const none = await tryDevSignin({ who: "member", how: { open: `/dev/sign-in?as=${MARKED}` }, app: shut.app, aim, browser, roles });
  assert.deepEqual([none.opened, none.why], [false, "/dev/sign-in answered 404"]);
  // A cookie the app doesn't take: it opens none of the pages
  const ignored = await tryDevSignin({ who: "member", how: { cookie: "dev_user", value: `${MARKED}@example.test` }, app: shut.app, aim, browser, roles });
  assert.equal(ignored.opened, false);
  assert.match(ignored.why, /^\/account: /);
  assert.ok(!ignored.why.includes(MARKED));

  // Never another site, nor an app off this machine, and nothing without a page to judge it by
  assert.deepEqual((await tryDevSignin({ who: "member", how: { open: "//elsewhere.example/x" }, app, aim, browser })).opened, false);
  assert.deepEqual((await tryDevSignin({ who: "member", how: { open: "/x" }, app: "http://app.example.test", aim, browser })).why, "the app isn't on this machine");
  assert.deepEqual((await tryDevSignin({ who: "member", how: { open: "/x" }, app, aim: { paths: [] }, browser })).opened, null);
});

test("the lunox tab: the door the code shows, each user's dev sign-in by name alone, and what to set where none is", () => {
  const graph = { roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account" }, { name: "admin", kind: "account", user: "Admin" }, { name: "owner", kind: "context" }] };
  const settings = { devSignin: { member: { open: `/dev/sign-in?as=${MARKED}` }, admin: { cookie: "dev_user", value: `${MARKED}@example.test` }, client: { open: "/x" } } };
  const door = { lines: [{ id: "door", label: "dev sign-in", value: "DEV_AUTH_USER", where: ["lib/auth.ts:4"], sure: true }] };
  const said = devSigninReport({ profile: door, settings, graph });
  assert.deepEqual(said.users, [{ who: "member", name: "Member", set: { way: "open", at: "/dev/sign-in" } }, { who: "admin", name: "Admin", set: { way: "cookie", at: "dev_user" } }]);
  assert.deepEqual(said.stray, ["client"]);
  assert.deepEqual(said.door, { names: "DEV_AUTH_USER", where: ["lib/auth.ts:4"] });
  assert.equal(said.copy, null);
  assert.equal(said.prompt, null);
  assert.ok(!JSON.stringify(said).includes(MARKED), "no value from the settings");
  // None set: the setting to copy; no door in the code: words for a coding agent too
  const none = devSigninReport({ profile: { lines: [{ id: "door", value: null, where: [] }] }, settings: {}, graph });
  assert.deepEqual(JSON.parse(none.copy), { settings: { devSignin: { member: { open: "/dev/sign-in?as=member" }, admin: { open: "/dev/sign-in?as=admin" } } } });
  assert.match(none.prompt, /development only/);
  assert.match(none.prompt, /only when the app runs in development and the request comes from this machine/);
  assert.equal(devSigninReport({ profile: door, settings: {}, graph }).prompt, null, "a door found: what to set, no prompt");
});

// The app beside a garden: its code has Home and /pricing, its server is
// devApp, and its tests.json is written by the test
async function gardenApp(t, devSignin) {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-dev-garden-"));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  const repo = join(root, "app"), out = join(root, "out");
  const files = {
    "package.json": JSON.stringify({ dependencies: { "react-router-dom": "6", vite: "5" } }),
    "src/App.tsx": 'import { Routes, Route } from "react-router-dom";\nimport A from "./pages/A";\nimport B from "./pages/B";\nexport const App = () => (<Routes>\n  <Route path="/" element={<A />} />\n  <Route path="/pricing" element={<B />} />\n</Routes>);\n',
    "src/pages/A.tsx": "export default function A() { return null; }\n",
    "src/pages/B.tsx": "export default function B() { return null; }\n",
    ".vibegarden/tests.json": JSON.stringify({ version: 1, settings: { devSignin } }),
  };
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(repo, path, ".."), { recursive: true });
    await writeFile(join(repo, path), content);
  }
  const was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = join(root, "sessions");
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  return { repo, out, root };
}
const settle = async (g) => {
  for (let i = 0; i < 200 && !g.picturing; i++) await new Promise((r) => setTimeout(r, 5));
  await g.picturing;
};
const until = async (ok, ms = 30_000) => { for (const end = Date.now() + ms; !(await ok()) && Date.now() < end;) await new Promise((r) => setTimeout(r, 25)); };

test("with a dev sign-in set, a signed-in user's pages are observed with no person: tried, judged, saved with its mark, and logged as dev", async (t) => {
  const { app } = await devApp(t);
  const { repo, out } = await gardenApp(t, { member: { cookie: "dev_user", value: `member${MARKED}@example.test` } });
  const log = createSigninLog({ file: join(out, "signin", "log.jsonl") });
  const g = createGarden({ repo, out, appUrl: app, pictures: true, throttleMs: 0, sketches: false, history: false, signinLog: log });
  t.after(() => g.close());
  await g.start();
  const page = (role, path) => g.graph?.nodes.find((n) => n.type === "page" && n.role === role && n.path === path);
  await until(async () => page("member", "/pricing")?.status === "observed", 90_000);
  await settle(g);
  assert.notEqual(page("guest", "/pricing").status, "observed", "a visitor is stopped at it");
  assert.equal(page("member", "/pricing").status, "observed", "evidence: a browser holding the app's own sign-in saw it");
  assert.equal((await readPictures(out)).get(pictureKey("member", "/pricing")).status, "captured");
  const member = g.graph.roles.find((r) => r.name === "member");
  assert.deepEqual([member.signin, member.dev, member.borrowed], ["ok", true, undefined]);
  assert.deepEqual((await savedRoles(repo)).map((r) => [r.name, r.dev]), [["member", true]]);
  assert.equal(await devMade(repo, "member"), devPrint("member", { cookie: "dev_user", value: `member${MARKED}@example.test` }));
  const tries = log.view().tries.filter((x) => x.way === "dev");
  assert.deepEqual(tries.map((x) => [x.who, x.state, x.outcome]), [["member", "in", "got in"]]);
  await log.settled();
  const file = await readFile(join(out, "signin", "log.jsonl"), "utf8");
  assert.match(file, /"way":"dev"/);
  assert.ok(!file.includes(MARKED), "nothing of the setting's value in the log");
});

test("a dev sign-in that opens nothing is logged with why, not kept, and not tried again until its setting changes", async (t) => {
  const { app } = await devApp(t);
  const { repo, out } = await gardenApp(t, { member: { open: `/dev/nothing?as=${MARKED}` } });
  const log = createSigninLog();
  const asked = [];
  const tryDev = async (args) => { asked.push(args.how); return tryDevSignin(args); };
  const grow = async () => {
    const g = createGarden({ repo, out, appUrl: app, pictures: true, throttleMs: 0, sketches: false, history: false, signinLog: log, tryDevSignin: tryDev });
    t.after(() => g.close());
    await g.start();
    await until(async () => (g.graph?.roles ?? []).some((r) => r.name === "member") && !g.picturing);
    await settle(g);
    return g;
  };
  const first = await grow();
  assert.equal(asked.length, 1);
  assert.deepEqual(log.view().tries.filter((x) => x.way === "dev").map((x) => [x.who, x.state, x.outcome, x.why]), [["member", "no", "didn't get in", "opening /dev/nothing left nothing for the app"]]);
  assert.deepEqual(await savedRoles(repo), [], "not kept");
  assert.equal(await devRefused(repo, "member"), devPrint("member", { open: `/dev/nothing?as=${MARKED}` }));
  assert.equal(first.graph.roles.find((r) => r.name === "member").signin, "none");
  first.close();
  // The next garden: not tried again
  const second = await grow();
  assert.equal(asked.length, 1, "not tried again");
  second.close();
  // Its setting changed: tried afresh, and this one gets in
  await writeFile(join(repo, ".vibegarden", "tests.json"), JSON.stringify({ settings: { devSignin: { member: { open: "/dev/sign-in?as=member" } } } }));
  const third = await grow();
  await until(async () => third.graph.nodes.find((n) => n.role === "member" && n.path === "/pricing")?.status === "observed", 60_000);
  assert.equal(asked.length, 2);
  assert.equal(third.graph.nodes.find((n) => n.role === "member" && n.path === "/pricing").status, "observed");
  assert.equal(await devRefused(repo, "member"), null, "its refusal went with the one that got in");
  third.close();
  // Its setting gone: the sign-in it made is let go
  await writeFile(join(repo, ".vibegarden", "tests.json"), JSON.stringify({ settings: {} }));
  const fourth = await grow();
  await until(async () => (await savedRoles(repo)).length === 0);
  assert.deepEqual(await savedRoles(repo), []);
  assert.ok(log.view().tries.some((x) => x.way === "dev" && x.outcome === "forgotten" && x.why === "its setting is gone"));
  fourth.close();
});

test("a saved sign-in comes first: a dev sign-in isn't tried over it, and one saved in its place takes its mark away", async (t) => {
  const { app } = await devApp(t);
  const { repo, out } = await gardenApp(t, { member: { open: "/dev/sign-in?as=member" } });
  await saveDev(repo, "member", { cookies: [], origins: [] }, "old");
  await saveBorrowed(repo, "member", { cookies: [{ name: "sid", value: "s-member", domain: "127.0.0.1", path: "/", expires: -1, httpOnly: true, secure: false, sameSite: "Lax" }], origins: [] });
  assert.equal(await devMade(repo, "member"), null);
  assert.deepEqual((await savedRoles(repo)).map((r) => [r.name, r.borrowed, r.dev]), [["member", true, undefined]]);
  const asked = [];
  const g = createGarden({ repo, out, appUrl: app, pictures: true, throttleMs: 0, sketches: false, history: false, judgeBorrowed: async () => true, tryDevSignin: async (args) => { asked.push(args.who); return { opened: false, why: "x", tried: [] }; } });
  t.after(() => g.close());
  await g.start();
  await until(async () => g.graph?.nodes.find((n) => n.role === "member" && n.path === "/pricing")?.status === "observed", 60_000);
  await settle(g);
  assert.deepEqual(asked, []);
});
