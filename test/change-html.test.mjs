// A page before and after a change, opened from Changes in each journey
// (src/change-html.mjs): two revisions of a small app, each started from its
// own worktree. Its "vite" is a file server: no dependency is installed
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { launchBrowser } from "../src/browser.mjs";
import { createPackages, samePackages } from "../src/change-packages.mjs";
import { addressOf, createChangeHtml } from "../src/change-html.mjs";
import { renderHtml } from "../src/render.mjs";
import { tempFolder } from "./fixtures/folder.mjs";
import { sampleGraph, withChanges } from "./fixtures/sample-graph.mjs";

const VITE = `#!/usr/bin/env node
const { createServer } = require("node:http"), { readFile } = require("node:fs");
const port = Number(process.argv[process.argv.indexOf("--port") + 1]);
createServer((req, res) => {
  const path = new URL(req.url, "http://x").pathname, script = path.endsWith(".js");
  readFile(script ? "." + path : "index.html", (error, body) => {
    res.writeHead(error ? 404 : 200, { "content-type": script ? "text/javascript" : "text/html" });
    res.end(body);
  });
}).listen(port, "127.0.0.1");
`;
// The app's own sign-in hook: nobody is signed in
const HOOK = `const supabase = { auth: { getSession: () => null } };
export function useAuth() { return { user: supabase.auth.getSession(), loading: false }; }
`;
// /account sends a visitor to /login; / opens for anyone
const main = (heading, hook = true) => `${hook ? 'import { useAuth } from "/src/useAuth.js";' : "const useAuth = () => ({ user: null });"}
const { user } = useAuth();
if (location.pathname === "/account" && !user) location.replace("/login");
else document.body.innerHTML = "<h1>${heading}</h1><p>" + (user ? user.email : "Nobody") + "</p>";
`;

async function site(t, before, after, options = () => ({})) {
  const repo = await tempFolder(t, "change-html", {
    "package.json": { scripts: { dev: "vite" }, devDependencies: { vite: "5" } },
    ".gitignore": "node_modules\n",
    "index.html": '<!doctype html><body><script type="module" src="/src/main.js"></script></body>',
    "node_modules/.bin/vite": VITE, ...before,
  });
  await chmod(join(repo, "node_modules/.bin/vite"), 0o755);
  const git = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
  git("init", "-q"); git("add", "."); git("commit", "-qm", "Before");
  for (const [file, text] of Object.entries(after)) await writeFile(join(repo, file), text);
  git("add", "."); git("commit", "-qm", "After");
  const out = await tempFolder(t, "change-html-out", {});
  const entry = { id: "c", at: "2026-01-01T00:00:00Z", recipe: { commit: git("rev-parse", "HEAD") }, byPage: { "/": [], "/account": [], "/orders": [] } };
  const api = createChangeHtml({ repo, out, history: async () => ({ changes: [entry] }), ...options(() => api) });
  t.after(() => api.close());
  const graph = { nodes: [], roles: [{ name: "guest" }, { name: "member" }] };
  const open = async (path, role) => (await api.compare({ header: api.token, search: new URLSearchParams({ id: "c", path, role }), graph })).body;
  return { open, api, repo, entry, left: () => readdir(join(out, "worktrees")) };
}

test("a signed-in user's page opens before and after a change, with no sign-in shared, and a visitor's as a visitor", async (t) => {
  const { open, left } = await site(t, { "src/useAuth.js": HOOK, "src/main.js": main("Old") }, { "src/main.js": main("New") });

  for (const path of ["/", "/account"]) {
    const { before, after, boxes } = await open(path, "member");
    assert.match(before.html ?? before.reason, /<h1[^>]*>Old<\/h1>/);
    assert.match(after.html ?? after.reason, /<h1[^>]*>New<\/h1>/);
    assert.match(after.html, /someone@example\.test/);
    assert.deepEqual([before.as, after.as], ["sketch", "sketch"]);
    assert.ok(boxes.length, "the new heading is outlined");
  }

  const home = await open("/", "guest");
  assert.match(home.after.html ?? home.after.reason, /Nobody/);
  assert.equal(home.after.as, undefined);
  // Sent on by the app's own code, after the page loaded
  const account = await open("/account", "guest");
  assert.equal(account.after.reason, "This version sent the browser to /login.");
  assert.deepEqual(await left(), []);
});

test("a revision from before the app had its sign-in hook opens as a visitor, and says so on its side alone", async (t) => {
  const { open } = await site(t, { "src/main.js": main("Old", false) }, { "src/useAuth.js": HOOK, "src/main.js": main("New") });
  const { before, after } = await open("/", "member");
  assert.match(before.html ?? before.reason, /Nobody/);
  assert.match(after.html ?? after.reason, /someone@example\.test/);
  assert.deepEqual([before.as, after.as], ["visitor", "sketch"]);
});

test("a version that stops on an error says it showed a blank page, never that nothing changed", async (t) => {
  const { open } = await site(t, { "src/main.js": 'throw new Error("No key");' }, { "src/main.js": 'throw new Error("Still no key");' });
  const { before, after, boxes } = await open("/", "guest");
  assert.deepEqual([before.reason, after.reason, boxes], ["This version showed a blank page.", "This version showed a blank page.", null]);
});

test("the app's untracked .env files are there for an old version", async (t) => {
  const show = 'document.body.textContent = "Key " + await (await fetch("/.env.js")).text();';
  const { open } = await site(t, { ".gitignore": "node_modules\n.env.js\n", ".env.js": "from the app", "src/main.js": show }, { "src/main.js": show + "\n" });
  const { after } = await open("/", "guest");
  assert.match(after.html ?? after.reason, /Key from the app/);
});

test("a pattern's page opens at an address any journey has for it, its own first", () => {
  const page = (role, path, more) => ({ type: "page", role, path, ...more });
  const seen = (at) => ({ evidence: [{ kind: "source" }, { kind: "browser", url: `http://127.0.0.1:1${at}` }] });
  const roles = [{ name: "guest" }, { name: "member" }, { name: "admin" }];
  const graph = { roles, nodes: [page("guest", "/blog/:slug"), page("member", "/blog/:slug", seen("/blog/m")), page("admin", "/blog/:slug", { sketch: { url: "http://127.0.0.1:1/blog/a" } }),
    page("guest", "/posts/:id"), page("admin", "/posts/:id", { sketch: { url: "http://127.0.0.1:1/posts/1" } }), page("guest", "/none/:id")] };
  assert.deepEqual([["/blog/:slug", "member"], ["/blog/:slug", "guest"], ["/blog/:slug", "admin"], ["/posts/:id", "guest"], ["/none/:id", "guest"], ["/about", "guest"]].map(([path, role]) => addressOf(graph, path, role)),
    ["/blog/m", "/blog/m", "/blog/m", "/posts/1", "/none/:id", "/about"]);
});

// npm as far as a version needs it: "ci" puts in the vite the lockfile names,
// and refuses one that isn't in step with package.json, as npm does
const NPM = `#!/usr/bin/env node
const fs = require("node:fs"), { spawnSync } = require("node:child_process"), [, , command, ...args] = process.argv;
if (command === "ci") {
  const lock = JSON.parse(fs.readFileSync("package-lock.json", "utf8")), pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
  fs.appendFileSync(process.env.TEST_NPM_LOG, JSON.stringify({ args, vite: lock.vite }) + "\\n");
  if (lock.vite !== pkg.devDependencies.vite) { console.error("npm error code EUSAGE"); process.exit(1); }
  fs.mkdirSync("node_modules/.bin", { recursive: true });
  fs.writeFileSync("node_modules/vite.js", "window.VITE = " + JSON.stringify(lock.vite));
  fs.writeFileSync("node_modules/.bin/vite", process.env.TEST_VITE, { mode: 0o755 });
} else process.exit(spawnSync("node_modules/.bin/vite", args.slice(args.indexOf("--") + 1), { stdio: "inherit" }).status ?? 1);
`;
const withVite = (vite, lock = vite) => ({ "package.json": JSON.stringify({ scripts: { dev: "vite" }, devDependencies: { vite } }), "package-lock.json": JSON.stringify({ vite: lock }) });

test("an old version's own packages are installed when asked for, once, with no script run, and cleared after", async (t) => {
  const bin = await tempFolder(t, "fake-npm", { npm: NPM }), log = join(bin, "log");
  await chmod(join(bin, "npm"), 0o755);
  const was = { PATH: process.env.PATH, TEST_NPM_LOG: process.env.TEST_NPM_LOG, TEST_VITE: process.env.TEST_VITE };
  Object.assign(process.env, { PATH: `${bin}:${was.PATH}`, TEST_NPM_LOG: log, TEST_VITE: VITE });
  t.after(() => { for (const [k, v] of Object.entries(was)) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
  const page = { "src/main.js": 'await import("/node_modules/vite.js"); document.body.textContent = "Vite " + window.VITE;', "node_modules/vite.js": 'window.VITE = "now"' };
  const make = async (before, installs) => {
    const out = await tempFolder(t, "old-packages", {});
    return { out, ...await site(t, { ...page, ...before }, withVite("5"), () => ({ out, packages: installs ? createPackages(out) : null })) };
  };

  const off = await (await make(withVite("4"), false)).open("/", "guest");
  assert.equal(off.before.reason, "This revision uses different dependencies.");
  assert.match(off.after.html ?? off.after.reason, /Vite now/);

  const on = await make(withVite("4"), true);
  for (const path of ["/", "/orders"]) {
    const { before, after } = await on.open(path, "guest");
    assert.match(before.html ?? before.reason, /Vite 4/);
    assert.match(after.html ?? after.reason, /Vite now/);
  }
  const ran = (await readFile(log, "utf8")).trim().split("\n").map((line) => JSON.parse(line));
  assert.deepEqual(ran.map((r) => r.vite), ["4"], "one install for both pages");
  assert.ok(ran[0].args.includes("--ignore-scripts"));
  assert.equal((await readdir(join(on.out, "packages"))).length, 1);
  await on.api.index({ roles: [{ name: "guest" }], nodes: [{ type: "page", role: "guest", path: "/" }] });
  assert.deepEqual(await readdir(join(on.out, "packages")), [], "gone once every page is kept");

  const unlike = await make(withVite("4", "3"), true);
  assert.equal((await unlike.open("/", "guest")).before.reason, "This revision’s lockfile doesn’t match its package.json.");
});

test("a version whose predev stops it starts without it", async (t) => {
  const { open } = await site(t, { "package.json": { scripts: { predev: "node -e \"process.exit(1)\"", dev: "vite" }, devDependencies: { vite: "5" } }, "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const { before, after } = await open("/", "guest");
  assert.match(before.html ?? before.reason, /Old/);
  assert.match(after.html ?? after.reason, /New/);
});

test("a lockfile of a manager that didn't install the app's packages may differ, while the app asks for the same ones", async (t) => {
  const pkg = (deps, more) => ({ dependencies: deps, ...more });
  const now = await tempFolder(t, "same-now", { "package.json": pkg({ a: "1" }), "package-lock.json": "{}", "bun.lock": "new", "node_modules/.package-lock.json": "{}" });
  const then = (files) => tempFolder(t, "same-then", { "package-lock.json": "{}", "bun.lock": "old", ...files });
  assert.equal(await samePackages(now, await then({ "package.json": pkg({ a: "1" }, { name: "renamed" }) })), true);
  assert.equal(await samePackages(now, await then({ "package.json": pkg({ a: "2" }) })), false);
  assert.equal(await samePackages(now, await then({ "package.json": pkg({ a: "1" }), "package-lock.json": '{"b":1}' })), false);
});

// No hook to answer: the app reads its session itself, so only a real
// sign-in opens the page
const session = (heading) => `const who = localStorage.getItem("session");
if (location.pathname !== "/" && location.pathname !== "/login" && !who) location.replace("/login");
else document.body.innerHTML = location.pathname === "/login" ? '<input type="password">' : "<h1>${heading}</h1><p>" + (who ?? "Nobody") + '</p><input type="hidden" value="csrf-1">';
`;

test("comparisons a sign-in stopped open again by themselves once one is saved, every one of them", async (t) => {
  let held = null;
  const told = [];
  const { open, api } = await site(t, { "src/main.js": session("Old") }, { "src/main.js": session("New") },
    (it) => ({ signin: async (who) => (who === "member" ? held : null), push: () => told.push(structuredClone(it().state)) }));

  for (const path of ["/account", "/orders"]) {
    const { before, after } = await open(path, "member");
    assert.deepEqual(after, { as: "visitor", reason: "This version sent the browser to /login.", signin: true });
    assert.equal(before.signin, true);
  }
  // A visitor is sent there by the app as built
  assert.equal((await open("/account", "guest")).after.as, undefined);

  // A sign-in that doesn't get in: tried once, and said
  held = { cookies: [], storage: [{ name: "other", value: "x" }] };
  await api.signedIn();
  assert.deepEqual((await open("/account", "member")).after, { as: "signin", reason: "This version sent the browser to /login.", signin: true });
  told.length = 0;
  await api.signedIn();
  assert.equal(told.length, 0, "the same sign-in isn't tried twice");

  held = { cookies: [{ name: "sid", value: "1", httpOnly: true }], storage: [{ name: "session", value: "Sam" }] };
  await api.signedIn();
  assert.deepEqual(told.map((s) => [s.done, s.total]), [[0, 2], [1, 2], [2, 2]]);
  assert.deepEqual(told.at(-1).opened.map((o) => o.path), ["/account", "/orders"]);
  assert.equal(api.state, null);
  for (const path of ["/account", "/orders"]) {
    const asked = Date.now(), { before, after, boxes } = await open(path, "member");
    assert.ok(Date.now() - asked < 500, "opened already");
    assert.match(before.html ?? before.reason, /<h1[^>]*>Old<\/h1>/);
    assert.match(after.html ?? after.reason, /<h1[^>]*>New<\/h1>.*Sam/s);
    assert.deepEqual([before.as, after.as], ["signin", "signin"]);
    assert.doesNotMatch(after.html, /csrf-1/);
    assert.ok(boxes.length);
  }
  assert.doesNotMatch((await open("/", "guest")).after.html, /Sam/, "never a visitor's");
});

// Ids and figures that come out otherwise each time, as a framework's own do,
// a slide that may or may not have come round, and a shape that never rests
const restless = (heading) => `const id = ":r" + Math.floor(performance.timeOrigin % 1e6).toString(36) + ":";
document.body.innerHTML = '<label for="' + id + '">${heading}</label><input id="' + id + '"><p>' + Math.random() + " " + Date.now() + '</p><i>Slide 1</i>';
setInterval(() => { document.querySelector("i").textContent += "+"; }, 1000);
const blob = document.body.appendChild(document.createElement("b"));
blob.style.color = "red";
(function pulse(now) { blob.style.transform = "scale(" + (1 + Math.sin(now / 500) / 5) + ")"; requestAnimationFrame(pulse); })(0);
`;
async function filesOf(dir) {
  const all = {};
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) if (entry.isFile()) {
    const file = join(entry.parentPath, entry.name);
    all[file.slice(dir.length + 1)] = (await readFile(file)).toString("base64");
  }
  return all;
}

test("the index takes every page of every change before it is opened, the same each time, and a later garden starts from it", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": restless("Old") }, { "src/main.js": restless("New") });
  const graph = { roles: [{ name: "guest" }, { name: "member" }], nodes: ["guest", "member"].flatMap((role) => ["/", "/account", "/orders"].map((path) => ({ type: "page", role, path }))) };
  const garden = (out, push) => {
    const api = createChangeHtml({ repo, out, history: async () => ({ changes: [entry] }), push: () => push?.(api.indexing) });
    t.after(() => api.close());
    return api;
  };
  const outs = [await tempFolder(t, "index-a", {}), await tempFolder(t, "index-b", {})], told = [];
  for (const out of outs) {
    const api = garden(out, (at) => told.push(at));
    await api.index(graph);
    assert.equal(api.indexing, null);
    assert.deepEqual(await readdir(join(out, "worktrees")), []);
  }
  assert.deepEqual(told[0], { done: 0, total: 6 });
  const [first, second] = await Promise.all(outs.map((out) => filesOf(join(out, "compare"))));
  assert.equal(Object.keys(first).filter((f) => f.startsWith("captures/")).length, 12);
  assert.deepEqual(Object.keys(second).sort(), Object.keys(first).sort());
  assert.deepEqual(second, first);

  // Nothing is left to take, so it opens with no version started
  const later = garden(outs[0]), asked = Date.now();
  const { body } = await later.compare({ header: later.token, search: new URLSearchParams({ id: "c", path: "/orders", role: "member" }), graph });
  assert.ok(Date.now() - asked < 1000, "opened from what was kept");
  assert.match(body.before.html, /Old<\/label>/);
  assert.match(body.after.html, /New<\/label>/);
  assert.match(body.after.html, /<i [^>]*>Slide 1<\/i>/);
  assert.doesNotMatch(body.after.html, /[^-]transform:matrix/, "the shape is laid at rest");
  assert.ok(body.boxes.length);
  const before = told.length;
  await garden(outs[0], (at) => told.push(at)).index(graph);
  assert.ok(told.slice(before).every((at) => at === null), "an index already whole says nothing");
});

// ---------- The page it opens on ----------
async function viewer(t, answers) {
  const graph = withChanges(sampleGraph());
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const asked = { compare: 0, mend: [] };
  await page.route("http://garden.test/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/compare") { asked.compare++; asked.change = Object.fromEntries(url.searchParams); return route.fulfill({ json: answers(asked.compare, url.searchParams) }); }
    if (url.pathname === "/mend/signin") { asked.mend.push(route.request().postDataJSON()); return route.fulfill({ status: 202, json: { ok: true } }); }
    return url.pathname === "/" ? route.fulfill({ contentType: "text/html", body: renderHtml(graph, { testHooks: true, live: { compare: { url: "/compare", token: "c" }, mend: { url: "/mend/", header: "x-mend", token: "m" } } }) }) : route.fulfill({ status: 404 });
  });
  await page.goto("http://garden.test/");
  return { page, asked };
}
const openFirst = async (page, role) => {
  await page.evaluate((r) => vibegardenTest.setRole(r), role);
  if (!(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")))) await page.locator("#changesToggle").click();
  await page.locator("#changesList button.change-chip:not(.change-more)").last().click();
  return page.locator(".changed-page");
};
const stopped = (as) => { const side = { ...(as ? { as } : {}), reason: "This version sent the browser to /login.", signin: true }; return { viewport: { width: 1280, height: 800 }, before: side, after: side, boxes: null }; };
const shown = { viewport: { width: 1280, height: 800 }, before: { as: "signin", html: "<p>Old" }, after: { as: "signin", html: "<p>New" }, boxes: [] };

test("a changed page stopped at a sign-in offers one, says how it goes, and shows itself once opened again", async (t) => {
  const { page, asked } = await viewer(t, (n) => (n === 1 ? stopped("visitor") : shown));
  const frame = await openFirst(page, "member");
  await frame.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForFunction(() => /Chrome window/.test(document.querySelector(".changed-say").textContent));
  assert.equal(asked.mend[0].who, "member");
  const change = asked.change;
  assert.equal(change.role, "member");
  const say = (compare) => page.evaluate((s) => vibegardenTest.receive({ stage: null, notice: null, compare: s }), compare);
  await say({ done: 0, total: 2, opened: [], waiting: [change] });
  assert.match(await frame.locator(".changed-say").textContent(), /0 of 2/);
  assert.equal(asked.compare, 1);
  await say({ done: 1, total: 2, opened: [change], waiting: [] });
  await frame.getByText("No visible changes in this view.").waitFor();
  assert.equal(await frame.locator(".changed-do").count(), 0);
  assert.equal(await frame.getByText(/^Opened with Member’s sign-in\.$/).count(), 2);
});

test("Changes says how far the index is, and nothing once it is whole", async (t) => {
  const { page } = await viewer(t, () => shown);
  await page.locator("#changesToggle").click();
  const line = page.locator("#changesIndex");
  assert.equal(await line.isVisible(), false);
  await page.evaluate(() => vibegardenTest.receive({ stage: null, notice: null, history: { done: 120, total: 860 } }));
  assert.equal(await line.textContent(), "Getting before and after ready: 120 of 860");
  assert.equal(await line.isVisible(), true);
  await page.evaluate(() => vibegardenTest.receive({ stage: null, notice: null, history: null }));
  assert.equal(await line.isVisible(), false);
});

test("a visitor sent to sign in is offered the page as its user; a sign-in that doesn't get in, another", async (t) => {
  const { page } = await viewer(t, (n, query) => stopped(query.get("role") === "guest" ? null : "signin"));
  const frame = await openFirst(page, "guest");
  await frame.getByRole("button", { name: "Open as Member" }).click();
  await frame.getByRole("button", { name: "Sign in again" }).waitFor();
  assert.equal(await page.evaluate(() => vibegardenTest.role), "member");
});
