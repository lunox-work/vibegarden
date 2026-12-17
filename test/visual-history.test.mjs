// A page before and after a change, opened from Changes in each journey
// (src/visual-history.mjs), and the page it opens on
import assert from "node:assert/strict";
import { chmod, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { launchBrowser } from "../src/browser.mjs";
import { createPackages, samePackages } from "../src/change-packages.mjs";
import { addressOf } from "../src/visual-history.mjs";
import { renderHtml } from "../src/render.mjs";
import { HOOK, SERVED, main, site, VITE } from "./fixtures/change-site.mjs";
import { tempFolder } from "./fixtures/folder.mjs";
import { sampleGraph, withChanges } from "./fixtures/sample-graph.mjs";
import { terminalEnv } from "../src/change-copy.mjs";

// The way the garden's own pictures of this app opened its pages: its hook
const hooked = () => ({ ways: () => ["hook", "answers"] });

test("a signed-in user's page opens before and after a change with a demo login, and a visitor's as a visitor", async (t) => {
  const { open, left } = await site(t, { "src/useAuth.js": HOOK, "src/main.js": main("Old") }, { "src/main.js": main("New") }, hooked);

  for (const path of ["/", "/account"]) {
    const { before, after, boxes } = await open(path, "member");
    assert.match(before.html ?? before.reason, /<h1[^>]*>Old<\/h1>/);
    assert.match(after.html ?? after.reason, /<h1[^>]*>New<\/h1>/);
    assert.match(after.html, /someone@example\.test/);
    assert.deepEqual([before.as, after.as], ["demo", "demo"]);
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

test("a revision from before the app had its sign-in hook opens all the same, both sides in one way", async (t) => {
  const { open } = await site(t, { "src/main.js": main("Old", false) }, { "src/useAuth.js": HOOK, "src/main.js": main("New") }, hooked);
  const { before, after } = await open("/", "member");
  assert.match(before.html ?? before.reason, /Nobody/);
  assert.match(after.html ?? after.reason, /someone@example\.test/);
  assert.deepEqual([before.as, after.as], ["demo", "demo"]);
});

test("an app whose own server checks the sign-in opens before and after a change run with made-up settings, with none of the app's own", async (t) => {
  const app = { "package.json": { scripts: { dev: "vite" }, dependencies: { "@supabase/ssr": "0", "@supabase/supabase-js": "2" }, devDependencies: { vite: "5" } }, ".gitignore": "node_modules\n.env\n",
    "node_modules/.bin/vite": SERVED, "src/server.js": "export const url = process.env.SUPABASE_URL, key = process.env.SECRET_KEY;", ".env": "SUPABASE_URL=http://127.0.0.1:9\nSECRET_KEY=the-real-one\n", "heading.txt": "Old" };
  let ways = ["answers"];
  const { open, repo, left } = await site(t, app, { "heading.txt": "New" }, () => ({ ways: () => ways }));
  // Nobody asked for a copy: the app's own server knows no such user
  assert.deepEqual((await open("/account", "member")).after, { as: "demo", reason: "This version sent the browser to /login.", signin: true });
  ways = ["copy"];
  const { before, after, boxes } = await open("/account", "member");
  assert.match(before.html ?? before.reason, /<h1[^>]*>Old<\/h1>/);
  assert.match(after.html ?? after.reason, /<h1[^>]*>New<\/h1>.*someone@example\.test.*no settings file/s);
  assert.doesNotMatch(after.html, /the-real-one/);
  assert.ok(boxes.length);
  assert.match(await readFile(join(repo, ".env"), "utf8"), /the-real-one/, "the app's own file stays");
  assert.deepEqual(await left(), []);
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

  // Without the switch, on the comparison where the person asked for them
  const asked = await make(withVite("4"), false), query = { id: "c", path: "/", role: "guest" }, graph = { nodes: [], roles: [{ name: "guest" }] };
  const ask = async (more = {}) => (await asked.api.compare({ header: asked.api.token, search: new URLSearchParams({ ...query, ...more }), graph })).body;
  assert.deepEqual([(await ask()).before.packages, (await ask()).after.packages], [true, undefined], "the side that had others offers them");
  assert.match((await ask({ packages: "1" })).before.html ?? "", /Vite 4/);
  assert.match((await ask()).before.html ?? "", /Vite 4/, "kept, and no one is asked again");

  const unlike = await make(withVite("4", "3"), true);
  assert.equal((await unlike.open("/", "guest")).before.reason, "This revision’s lockfile doesn’t match its package.json.");
});

test("a commit that is only on a page's own history opens too; one nobody waits for any more never starts", async (t) => {
  const { api, entry, open } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) }, () => ({ find: async (id) => (id === "inside" ? { ...entry, id } : null) }));
  const graph = { nodes: [], roles: [{ name: "guest" }] };
  const ask = (id, more) => api.compare({ header: api.token, search: new URLSearchParams({ id, path: "/", role: "guest" }), graph, ...more });
  assert.equal((await ask("nowhere")).status, 404);
  const left = await ask("inside", { gone: () => true });
  assert.equal(left.body.after.html, undefined, "nothing was started for it");
  assert.match((await ask("inside")).body.after.html ?? "", /New/);
  assert.match((await open("/", "guest")).after.html ?? "", /New/);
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
const session = (heading) => `const who = localStorage.getItem("k7");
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
    assert.deepEqual(after, { as: "demo", reason: "This version sent the browser to /login.", signin: true });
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

  held = { cookies: [{ name: "sid", value: "1", httpOnly: true }], storage: [{ name: "k7", value: "Sam" }] };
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

// ---------- The page it opens on ----------
async function viewer(t, answers, demo = null) {
  const graph = withChanges(sampleGraph());
  if (demo) graph.roles.find((r) => r.name === "member").demo = demo;
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const asked = { visual: 0, mend: [], first: [] };
  await page.route("http://garden.test/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.has("first")) { asked.first.push(Object.fromEntries(url.searchParams)); return route.fulfill({ json: {} }); }
    if (url.pathname === "/visual") { asked.visual++; asked.change = Object.fromEntries(url.searchParams); return route.fulfill({ json: answers(asked.visual, url.searchParams) }); }
    if (url.pathname === "/mend/signin" || url.pathname === "/mend/demo") { asked.mend.push(route.request().postDataJSON()); return route.fulfill({ status: 202, json: { ok: true } }); }
    return url.pathname === "/" ? route.fulfill({ contentType: "text/html", body: renderHtml(graph, { testHooks: true, live: { visual: { url: "/visual", token: "c" }, mend: { url: "/mend/", header: "x-mend", token: "m" } } }) }) : route.fulfill({ status: 404 });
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
  const say = (visual) => page.evaluate((s) => vibegardenTest.receive({ stage: null, notice: null, visual: s }), visual);
  await say({ done: 0, total: 2, opened: [], waiting: [change] });
  assert.match(await frame.locator(".changed-say").textContent(), /0 of 2/);
  assert.equal(asked.visual, 1);
  await say({ done: 1, total: 2, opened: [change], waiting: [] });
  await frame.getByText("No visible changes in this view.").waitFor();
  assert.equal(await frame.locator(".changed-do").count(), 0);
  assert.equal(await frame.getByText(/^Opened with Member’s sign-in\.$/).count(), 2);
});

test("a changed page its app's own server keeps shut offers a demo login as well, made in a copy", async (t) => {
  const { page, asked } = await viewer(t, (n) => (n === 1 ? stopped("demo") : shown), { state: "copy", opened: 0, of: 4 });
  const frame = await openFirst(page, "member");
  await frame.getByRole("button", { name: "Sign in", exact: true }).waitFor();
  await frame.getByRole("button", { name: "Make a demo login" }).click();
  await page.waitForFunction(() => /private copy of your app is running/.test(document.querySelector(".changed-say").textContent));
  assert.deepEqual(asked.mend, [{ who: "member", on: true }]);
});

test("Changes says how far the index is, and which changes are on screen, and nothing once it is whole", async (t) => {
  const { page, asked } = await viewer(t, () => shown);
  // Open from the start on a wide screen
  assert.ok(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")));
  // Once the footer and the panel have come to their size
  await page.waitForTimeout(700);
  const line = page.locator("#changesIndex");
  assert.equal(await line.isVisible(), false);
  await page.evaluate(() => vibegardenTest.receive({ stage: null, notice: null, history: { done: 120, total: 860 } }));
  assert.equal(await line.textContent(), "Getting before and after ready: 120 of 860");
  assert.equal(await line.isVisible(), true);
  const onScreen = () => page.evaluate(() => { const box = document.querySelector("#changesList").parentElement.getBoundingClientRect(); return [...document.querySelectorAll("#changesList .change")].filter((li) => { const r = li.getBoundingClientRect(); return r.bottom > box.top && r.top < box.bottom; }).map((li) => li.dataset.id).join(","); });
  await page.waitForTimeout(100);
  assert.deepEqual(asked.first, [{ first: await onScreen(), role: await page.evaluate(() => vibegardenTest.role) }]);
  await page.evaluate(() => vibegardenTest.receive({ stage: null, notice: null, history: { done: 121, total: 860 } }));
  await page.waitForTimeout(100);
  assert.equal(asked.first.length, 1, "told once while they are the same");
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

test("each side of a comparison shows as it comes in, stays as it is, and the outlines come last, with nothing moved", async (t) => {
  const { page } = await viewer(t, () => shown);
  await page.evaluate(() => {
    const own = window.fetch;
    window.fetch = (url, options) => {
      if (!String(url).includes("/visual?id=")) return own(url, options);
      const text = new TextEncoder();
      const body = new ReadableStream({ start(c) {
        // In pieces of no particular size, as a network gives them
        window.send = (line, last) => { const bytes = text.encode(JSON.stringify(line) + "\n"); c.enqueue(bytes.slice(0, 9)); c.enqueue(bytes.slice(9)); if (last) c.close(); };
      } });
      return Promise.resolve(new Response(body, { headers: { "content-type": "application/x-ndjson; charset=utf-8" } }));
    };
  });
  const frame = await openFirst(page, "guest"), viewport = { width: 1280, height: 800 };
  await frame.getByText("Opening both versions…").waitFor();
  const tops = () => frame.locator(".changed-window").evaluateAll((all) => all.map((w) => { const r = w.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height)]; }));
  const at = await tops();
  await page.evaluate((v) => window.send({ part: { viewport: v, after: { html: "<p>New café ☕" } } }), viewport);
  await frame.getByText("Opening the other version…").waitFor();
  assert.equal(await frame.locator(".changed-side.waiting figcaption").innerText(), "Before");
  await frame.locator("iframe").evaluate((f) => { f.mine = true; });
  assert.deepEqual(await tops(), at);
  await page.evaluate((v) => window.send({ part: { viewport: v, before: { html: "<p>Old" } } }), viewport);
  await frame.getByText("Looking for what changed…").waitFor();
  await page.evaluate((v) => window.send({ status: 200, body: { viewport: v, before: { shown: true }, after: { shown: true }, boxes: [{ x: 8, y: 8, w: 80, h: 24 }] } }, true), viewport);
  await frame.getByText("Outlines show the visible changes.").waitFor();
  assert.equal(await frame.locator(".changed-mark").count(), 2);
  assert.equal(await frame.locator(".changed-side").last().locator("iframe").evaluate((f) => f.mine), true, "not drawn again");
  assert.equal(await frame.locator(".arriving").count(), 0);
  assert.deepEqual(await tops(), at);
  assert.match(await frame.locator("iframe").last().getAttribute("srcdoc"), /café ☕/);
});

test("a version is started as from a terminal, without what the dev server round the garden keeps for itself", () => {
  // Next 16 with the garden inside it: TURBOPACK beside --webpack stops a version
  const env = { PATH: "/bin", AUTH_SECRET: "s", NEXT_PUBLIC_API: "/api", NODE_ENV: "development", TURBOPACK: "auto", NEXT_RUNTIME: "nodejs", __NEXT_DEV_SERVER: "1", NEXT_PRIVATE_WORKER: "1" };
  assert.deepEqual(terminalEnv(env), { PATH: "/bin", AUTH_SECRET: "s", NEXT_PUBLIC_API: "/api", NODE_ENV: "development" });
});
