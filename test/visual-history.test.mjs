// A page before and after a change, opened from Changes in each journey
// (src/visual-history.mjs), and the page it opens on
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { launchBrowser } from "../src/browser.mjs";
import { OTHER_PACKAGES } from "../src/change-fit.mjs";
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

// A server with a database of its own: whoever a session row names has their
// orders as cards, and a report that can't be drawn once there is an order
const WITH_ORDERS = `#!/usr/bin/env node
const { createServer } = require("node:http"), { readFileSync } = require("node:fs"), { DatabaseSync } = require("node:sqlite");
const port = Number(process.argv[process.argv.indexOf("--port") + 1]);
createServer((req, res) => {
  const path = new URL(req.url, "http://x").pathname, held = /auth_session=([^;]*)/.exec(req.headers.cookie || "");
  const db = new DatabaseSync(process.env.DATABASE_URL.replace(/^file:/, "")), page = (status, html) => { res.writeHead(status, { "content-type": "text/html" }); res.end(html); };
  const session = held && db.prepare("select * from session where id = ?").get(held[1]);
  if (path === "/login") return page(200, "<form>Sign in<input type=password></form>");
  if (!session) { res.writeHead(302, { location: "/login" }); return res.end(); }
  const orders = db.prepare("select * from orders where user_id = ? order by title").all(session.user_id), card = readFileSync("card.txt", "utf8");
  if (path === "/orders") return page(200, "<main><h1>Orders</h1>" + (orders.map((o) => "<section><h2>" + o.title + "</h2>" + card + "</section>").join("") || "<p>No orders yet</p>") + "</main>");
  if (orders.length) return page(500, "<h1>Internal Server Error</h1>");
  page(200, "<main><h1>Report</h1><p>" + card + "</p></main>");
}).listen(port, "127.0.0.1");
`;
const NO_SQLITE = await import("node:sqlite").then(() => false, () => "this Node.js has no SQLite of its own");

test("a change to a card in a list shows in an app with a database of its own, over sample rows, and a page that breaks on one opens with its lists empty", { skip: NO_SQLITE }, async (t) => {
  const app = { "package.json": { scripts: { dev: "vite" }, dependencies: { lucia: "3", "better-sqlite3": "11" }, devDependencies: { vite: "5" } }, "node_modules/.bin/vite": WITH_ORDERS, "src/server.js": "export const url = process.env.DATABASE_URL;", "card.txt": "<p>Open</p>",
    "db/migrations/001.sql": "create table user (id text primary key, email text not null unique);\ncreate table session (id text primary key, user_id text not null references user(id), expires_at integer not null);\ncreate table orders (id text primary key, user_id text not null references user(id), title text not null);" };
  let ways = ["copy", "copy inside"];
  const { open, left } = await site(t, app, { "card.txt": "<p>Open</p><button>Track this order</button>" }, () => ({ ways: () => ways }));
  const bare = await open("/orders", "member");
  assert.match(bare.after.html ?? bare.after.reason, /No orders yet/);
  assert.equal(bare.alike, "same", "nothing to see in an empty list");
  ways = ["copy rows", "copy rows inside", "copy", "copy inside"];
  const { before, after, boxes } = await open("/orders", "member");
  assert.match(before.html ?? before.reason, /Sample order 1.*Sample order 2.*Sample order 3/s);
  assert.doesNotMatch(before.html, /Track this order/);
  assert.equal(after.html.match(/Track this order/g).length, 3);
  assert.deepEqual([before.samples, after.samples], [true, true]);
  assert.ok(boxes.length);
  const report = await open("/", "member");
  assert.match(report.before.html ?? report.before.reason, /Report/);
  assert.match(report.after.html ?? report.after.reason, /Track this order/);
  assert.equal(report.after.samples, undefined);
  assert.deepEqual(await left(), []);
});

test("a version that stops on an error says it showed a blank page, never that nothing changed", async (t) => {
  const { open } = await site(t, { "src/main.js": 'throw new Error("No key");' }, { "src/main.js": 'throw new Error("Still no key");' });
  const { before, after, boxes } = await open("/", "guest");
  assert.deepEqual([before.reason, after.reason, boxes], ["This version showed a blank page.", "This version showed a blank page.", null]);
});

test("only a page with something to outline has a before and after, however far down it is", async (t) => {
  const page = (more) => `const tall = location.pathname === "/orders" ? "${more}" : "";
document.body.innerHTML = '<h1 data-line="' + ${JSON.stringify(more)}.length + '">Same</h1><div style="height:2000px"></div><p>' + tall + "</p>";`;
  const { open, api } = await site(t, { "src/main.js": page("Old") }, { "src/main.js": page("Brand new") });
  const orders = await open("/orders", "guest");
  assert.equal(orders.alike, undefined);
  assert.ok(orders.after.height > 2000);
  assert.ok(orders.boxes.length && orders.boxes.every((b) => b.y > 800), "outlined below the first screen");
  // Its code changed, and its HTML, and nothing a person sees
  const home = await open("/", "guest");
  assert.notEqual(home.before.html, home.after.html);
  assert.deepEqual([home.alike, home.boxes], ["same", []]);
  // What each was found to be as it was opened, for every open page
  assert.deepEqual(api.comparisons.pages, { c: { guest: { "/": "same", "/orders": "ready" } } });
});

test("a page that scrolls inside a shell the height of the window is compared whole: a change at its foot is outlined, and one nothing shows is the same, never unsure", async (t) => {
  // The window's height, and a box in it that scrolls: as an admin layout does
  const page = (foot, attr) => `document.body.style.margin = "0";
document.body.innerHTML = '<div style="height:100vh;display:flex"><nav style="width:200px">Menu</nav><main ${attr} style="flex:1;overflow-y:auto"><h1>Same</h1><div style="height:3000px"></div><p>${foot}</p></main></div>';`;
  const { open } = await site(t, { "src/main.js": page("Old foot", 'data-a="1"') }, { "src/main.js": page("New foot", 'data-a="2"') });
  const orders = await open("/orders", "guest");
  assert.equal(orders.alike, undefined);
  assert.ok(orders.after.height > 3000, "pictured to its foot");
  assert.ok(!orders.after.cut);
  assert.ok(orders.boxes.length && orders.boxes.every((b) => b.y > 800), "outlined below the first screen");
  const same = await site(t, { "src/main.js": page("Foot", 'data-a="1"') }, { "src/main.js": page("Foot", 'data-a="2"') });
  const home = await same.open("/", "guest");
  assert.notEqual(home.before.html, home.after.html);
  assert.equal(home.alike, "same");
});

test("what is pinned to the window is pinned to the whole page in its picture: a sidebar goes down as far, a button at its foot stands at the page's", async (t) => {
  const page = (foot) => `document.body.style.margin = "0";
document.body.innerHTML = '<nav style="position:fixed;inset:0 auto 0 0;height:100vh;width:200px;display:flex;flex-direction:column;justify-content:space-between"><b>Menu</b><i>Me</i></nav><main style="margin-left:200px"><div style="height:2000px">Same</div><p>${foot}</p></main><div style="position:fixed;right:10px;bottom:12px;height:30px"><u style="position:fixed;right:10px;bottom:12px;height:30px">Chat</u></div><s style="position:fixed;top:0;right:0">Top</s>';`;
  const { open } = await site(t, { "src/main.js": page("Old foot") }, { "src/main.js": page("New foot") });
  const { after } = await open("/", "guest"), { chromium } = await import("playwright"), browser = await chromium.launch();
  t.after(() => browser.close());
  const tab = await browser.newPage({ viewport: { width: 1280, height: after.height } });
  await tab.setContent(after.html);
  const foot = await tab.locator("i").boundingBox();
  assert.ok(after.height > 2000 && Math.abs(foot.y + foot.height - after.height) < 3, "its foot is the page's");
  const chat = await tab.locator("u").boundingBox();
  assert.equal(Math.round(after.height - chat.y - chat.height), 12, "as far from the foot as it was");
  assert.equal((await tab.locator("s").boundingBox()).y, 0, "what is at the top stays");
});

test("a list read through POST is compared once settings.reads lets it through, and until then isn't said to be the same", async (t) => {
  const { createServer } = await import("node:http"), asked = [];
  const backend = createServer((req, res) => {
    asked.push(`${req.method} ${req.url}`);
    res.writeHead(200, { "access-control-allow-origin": "*", "content-type": "application/json" });
    res.end('["One"]');
  }).listen(0, "127.0.0.1");
  await new Promise((done) => backend.once("listening", done));
  t.after(() => backend.close());
  const list = (word) => `const list = await fetch("http://127.0.0.1:${backend.address().port}/rpc/list", { method: "POST" }).then((r) => r.json(), () => null);
document.body.innerHTML = list ? "<h1>${word} " + list[0] + "</h1>" : "<h1>Couldn't load</h1>";`;
  let reads = [];
  const { open } = await site(t, { "src/main.js": list("Old") }, { "src/main.js": list("New") }, () => ({ reads: () => reads }));
  assert.equal((await open("/", "guest")).alike, "unsure");
  assert.deepEqual(asked, [], "nothing that may save is sent");
  reads = ["POST /rpc/list"];
  const { after, boxes, alike } = await open("/", "guest");
  assert.match(after.html, /New One/);
  assert.ok(boxes.length);
  assert.equal(alike, undefined);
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

test("an old version's own packages are installed unless turned off, once, with no script run, and cleared after", async (t) => {
  const bin = await tempFolder(t, "fake-npm", { npm: NPM }), log = join(bin, "log");
  await chmod(join(bin, "npm"), 0o755);
  const was = { PATH: process.env.PATH, TEST_NPM_LOG: process.env.TEST_NPM_LOG, TEST_VITE: process.env.TEST_VITE };
  Object.assign(process.env, { PATH: `${bin}:${was.PATH}`, TEST_NPM_LOG: log, TEST_VITE: VITE });
  t.after(() => { for (const [k, v] of Object.entries(was)) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
  const page = { "src/main.js": 'await import("/node_modules/vite.js"); document.body.textContent = "Vite " + window.VITE;', "node_modules/vite.js": 'window.VITE = "now"' };
  const make = async (before, installs) => {
    const out = await tempFolder(t, "old-packages", {});
    const made = await site(t, { ...page, ...before }, withVite("5"), () => ({ out, find: async (id) => (id === "inside" ? { ...made.entry, id } : null), packages: installs ? createPackages(out) : null }));
    return { out, ...made };
  };

  const off = await (await make(withVite("4"), false)).open("/", "guest");
  assert.equal(off.before.reason, OTHER_PACKAGES);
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
  // Nothing compared beforehand installs any: those are for a page somebody opened
  await on.api.prefetch({ graph: { roles: [{ name: "guest" }], nodes: [{ type: "page", role: "guest", path: "/" }] }, changes: [on.entry], role: "guest", full: true });
  assert.equal((await readFile(log, "utf8")).trim().split("\n").length, 1);
  await on.api.close();
  assert.equal((await readdir(join(on.out, "packages"))).length, 1, "kept for the next garden: the newest few stay (change-packages.mjs)");

  // One only a page's own history has: installed for as it is opened, with no
  // click, and the page is told why it waits
  const alone = await make(withVite("4"), true), graph = { nodes: [], roles: [{ name: "guest" }] };
  const ask = async () => {
    const parts = [];
    await alone.api.compare({ header: alone.api.token, search: new URLSearchParams({ id: "inside", path: "/", role: "guest" }), graph, onPart: (part) => parts.push(part) });
    return { before: parts.find((part) => part.before)?.before, told: parts.filter((part) => part.installing).length };
  };
  const first = await ask(), again = await ask();
  assert.match(first.before?.html ?? "", /Vite 4/);
  assert.deepEqual([first.told, again.told], [1, 0], "said once, and not for one that is kept");

  const unlike = await make(withVite("4", "3"), true);
  // A lockfile out of step with its package.json, and no install that takes
  // (this npm knows "ci" alone): it says so, and never shows another's packages
  const shut = (await unlike.open("/", "guest")).before;
  assert.deepEqual([shut.html, shut.reason], [undefined, "This version’s packages couldn’t be installed."]);

  // Compared beforehand, a version with packages of its own is left for the
  // round with installs, and that round compares it: never left for good
  const ahead = await make(withVite("4"), true), installed = () => readFile(log, "utf8").then((text) => text.trim().split("\n").length);
  const before = await installed();
  // The next one's packages are installed while the first is compared: the
  // same set here, installed once for both
  await ahead.api.prefetch({ graph: { roles: [{ name: "guest" }], nodes: [{ type: "page", role: "guest", path: "/" }] }, changes: [ahead.entry, { ...ahead.entry, id: "d1" }], role: "guest", full: true });
  assert.deepEqual([ahead.api.comparisons.prefetch?.c?.state, ahead.api.comparisons.prefetch?.d1?.state], ["done", "done"]);
  assert.ok(ahead.api.comparisons.pages.c?.guest?.["/"], "its page has a before and after");
  assert.equal(await installed() - before, 1, "one install for both");
  await ahead.api.close();

  // A workspace's are installed with every app in it: never beforehand, and
  // its page is left to be compared once somebody opens it
  const files = withVite("4", "4.1"), many = await make({ ...files, "package.json": JSON.stringify({ ...JSON.parse(files["package.json"]), workspaces: ["apps/*"] }) }, true), had = await installed();
  await many.api.prefetch({ graph: { roles: [{ name: "guest" }], nodes: [{ type: "page", role: "guest", path: "/" }] }, changes: [many.entry], role: "guest", full: true });
  assert.equal(await installed(), had, "nothing installed beforehand");
  assert.deepEqual(many.api.comparisons.later, { c: { guest: ["/"] } });
  await many.open("/", "guest");
  assert.ok(await installed() > had, "installed for the comparison that was opened");
  await many.api.close();
});

test("a change that left its packages alone runs on those installed here where they are in its ranges, said to be loose, with no install; one that changed them installs its own", async (t) => {
  const bin = await tempFolder(t, "fake-npm-near", { npm: NPM }), log = join(bin, "log");
  await chmod(join(bin, "npm"), 0o755);
  const was = { PATH: process.env.PATH, TEST_NPM_LOG: process.env.TEST_NPM_LOG, TEST_VITE: process.env.TEST_VITE };
  Object.assign(process.env, { PATH: `${bin}:${was.PATH}`, TEST_NPM_LOG: log, TEST_VITE: VITE });
  t.after(() => { for (const [k, v] of Object.entries(was)) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
  const show = 'await import("/node_modules/vite.js"); document.body.textContent = "Vite " + window.VITE;';
  const installedHere = { "node_modules/vite.js": 'window.VITE = "now"', "node_modules/vite/package.json": JSON.stringify({ version: "5.2.0" }) };
  const pkg = (range, lock) => ({ "package.json": JSON.stringify({ scripts: { dev: "vite" }, devDependencies: { vite: range } }), "package-lock.json": JSON.stringify({ vite: lock }) });
  const ran = () => readFile(log, "utf8").then((text) => text.trim().split("\n").filter(Boolean).length, () => 0);
  // Since the change, the app's packages moved on: another lockfile, a newer range
  const movedOn = async (made) => {
    for (const [file, text] of Object.entries(pkg("^5.2.0", "5.2.0"))) await writeFile(join(made.repo, file), text);
    execFileSync("git", ["-C", made.repo, "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", "commit", "-qam", "Later"]);
  };
  const out = await tempFolder(t, "near-out", {});
  const alone = await site(t, { "src/main.js": show, ...installedHere, ...pkg("^5.0.0", "5.0.0") }, { "src/main.js": `${show}\n` }, () => ({ out, packages: createPackages(out) }));
  await movedOn(alone);
  const { before, after } = await alone.open("/", "guest");
  assert.match(before.html ?? before.reason, /Vite now/);
  assert.match(after.html ?? after.reason, /Vite now/);
  assert.deepEqual([before.loose, after.loose], [true, true], "the page says its packages may differ");
  assert.equal(await ran(), 0, "nothing installed");

  // A change to its packages is about them: each side has its own
  const bumpOut = await tempFolder(t, "near-bump", {});
  const bump = await site(t, { "src/main.js": show, ...installedHere, ...pkg("^5.0.0", "5.0.0") }, pkg("^5.1.0", "5.1.0"), () => ({ out: bumpOut, packages: createPackages(bumpOut) }));
  await movedOn(bump);
  await bump.open("/", "guest");
  assert.ok(await ran() >= 1, "installed for it");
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
async function viewer(t, answers, comparisons, { changes, live, demo = null } = {}) {
  const sample = withChanges(sampleGraph()), graph = changes ? { ...sample, changes } : sample;
  if (demo) graph.roles.find((r) => r.name === "member").demo = demo;
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const asked = { visual: 0, mend: [] };
  await page.route("http://garden.test/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/visual") { asked.visual++; asked.change = Object.fromEntries(url.searchParams); return route.fulfill({ json: answers(asked.visual, url.searchParams) }); }
    if (url.pathname === "/mend/signin" || url.pathname === "/mend/demo") { asked.mend.push(route.request().postDataJSON()); return route.fulfill({ status: 202, json: { ok: true } }); }
    return url.pathname === "/" ? route.fulfill({ contentType: "text/html", body: renderHtml(graph, { testHooks: true, live: { visual: { url: "/visual", token: "c", ...(comparisons ? { comparisons } : {}) }, mend: { url: "/mend/", header: "x-mend", token: "m" }, ...live } }) }) : route.fulfill({ status: 404 });
  });
  await page.goto("http://garden.test/");
  return { page, asked };
}
// One page of a change before and after, on its own: past the list, whose card opens them all
const openChanged = (page, id, path = null) => page.evaluate(([id, path]) => vibegardenTest.openChanged(id, path ?? undefined), [id, path]);
// The page left stays a moment under the one opened (showFrame, page.js)
const alone = (page) => page.waitForFunction(() => !document.querySelector("#view > .leaving"));
const openFirst = async (page, role) => {
  await page.evaluate((r) => vibegardenTest.setRole(r), role);
  if (!(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")))) await page.locator("#changesToggle").click();
  await openChanged(page, await page.locator("#changesList .change:has(.change-count.visual)").last().getAttribute("data-id"));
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
  await alone(page);
  assert.equal(await frame.locator(".changed-do").count(), 0);
  assert.equal(await frame.getByText(/^Opened with Member’s sign-in\.$/).count(), 2);
});

test("a changed page its app's own server keeps shut offers a demo login as well, made in a copy", async (t) => {
  const { page, asked } = await viewer(t, (n) => (n === 1 ? stopped("demo") : shown), null, { demo: { state: "copy", opened: 0, of: 4 } });
  const frame = await openFirst(page, "member");
  await frame.getByRole("button", { name: "Sign in", exact: true }).waitFor();
  await frame.getByRole("button", { name: "Make a demo login" }).click();
  await page.waitForFunction(() => /private copy of your app is running/.test(document.querySelector(".changed-say").textContent));
  assert.deepEqual(asked.mend, [{ who: "member", on: true }]);
});

// What the host says of every change but those named: before and after ready.
// unseen: a change, or "<id> <path>" for one page of it, the host hasn't looked at
const readyBut = (changes, roles, { unseen = [], none = [], going = false } = {}) => ({ going, pages: Object.fromEntries(changes.filter((c) => !unseen.includes(c.id)).map((c) => [c.id,
  Object.fromEntries(roles.map((r) => [r.name, Object.fromEntries([...(c.pages ?? []), ...(c.pagesBehind ?? [])].filter((p) => !unseen.includes(`${c.id} ${p}`)).map((p) => [p, none.includes(c.id) ? "none" : "ready"]))]))])) });

test("Changes shows a change in grey while the host still means to look at it, in place once it has something to show, and leaves out one with nothing", async (t) => {
  const { changes, roles } = withChanges(sampleGraph()), commits = changes.filter((c) => c.kind === "commit"), paged = commits.filter((c) => c.pages?.length).map((c) => c.id);
  const bare = commits.filter((c) => !c.pages?.length).map((c) => c.id), planned = commits.map((c) => c.id);
  const { page } = await viewer(t, () => shown, { going: true, pages: {}, planned });
  const say = (how, more = {}) => page.evaluate((comparisons) => vibegardenTest.receive({ stage: null, notice: null, comparisons }), { ...readyBut(changes, roles, how), ...more });
  const rows = () => page.locator("#changesList .change").evaluateAll((all) => all.map((li) => li.dataset.id));
  const grey = () => page.locator("#changesList .change-coming").evaluateAll((all) => all.map((li) => li.dataset.id));
  const buttons = (id) => page.locator(`#changesList .change[data-id="${id}"] .change-count.visual`).count();
  const prompts = changes.filter((c) => c.kind === "prompt").map((c) => c.id).reverse();
  // Nothing looked at yet: the prompts, the person's own words, and the
  // commits' places in grey, three of them, with nothing to press
  assert.deepEqual(await rows(), prompts);
  assert.equal((await grey()).length, 3);
  assert.equal(await page.locator("#changesList .change-coming button").count(), 0);
  // The newest two commits are in: real rows where their grey stood
  await say({ unseen: paged.slice(2) }, { going: true, planned: planned.filter((id) => !paged.slice(0, 2).includes(id)) });
  for (const id of paged.slice(0, 2)) assert.ok(await buttons(id) > 0, id);
  assert.ok(!(await grey()).some((id) => paged.slice(0, 2).includes(id)));
  // All looked at: every commit with a page that opens, none in grey, and
  // one that changed no page is left out
  await say({}, { going: false });
  assert.deepEqual(await grey(), []);
  for (const id of paged) assert.ok(await buttons(id) > 0, id);
  for (const id of bare) assert.equal(await page.locator(`#changesList .change[data-id="${id}"]`).count(), 0, id);
  assert.equal(await page.locator("#changesHint").innerText(), "Click a change to see its pages before and after.");
  // Read from the top: one with no before and after leaves, and what is read stays
  const scroller = page.locator("#changesPanel .panel-body");
  await scroller.evaluate((s) => { s.scrollTop = 0; });
  await page.waitForTimeout(50);
  await say({ none: [paged[3]] }, { going: false });
  assert.equal(await page.locator(`#changesList .change[data-id="${paged[3]}"]`).count(), 0);
  assert.equal(await page.locator(".coming").count(), 0);
});

test("a changed page the host hasn't settled is grey in its change and a button once it has; where the host compares nothing beforehand it is a button, made as it is opened", async (t) => {
  const { changes, roles } = withChanges(sampleGraph()), pagesOf = (c) => [...new Set([...(c.pages ?? []), ...(c.pagesBehind ?? [])])];
  const two = changes.find((c) => pagesOf(c).length > 1), path = pagesOf(two)[0];
  const { page, asked } = await viewer(t, () => shown, { ...readyBut(changes, roles, { unseen: [`${two.id} ${path}`] }), planned: [two.id] });
  if (!(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")))) await page.locator("#changesToggle").click();
  const row = page.locator(`#changesList .change[data-id="${two.id}"]`), count = row.locator(".change-count.visual");
  assert.equal(await count.innerText(), `${pagesOf(two).length - 1} visual`, "those that are in");
  // The host compares nothing beforehand: a button, compared as it is opened
  await page.evaluate((comparisons) => vibegardenTest.receive({ stage: null, notice: null, comparisons }), { ...readyBut(changes, roles, { unseen: [`${two.id} ${path}`] }), asOpened: true });
  // Seen by nobody yet, so none of them is called a visual change
  assert.equal(await count.innerText(), `${pagesOf(two).length} pages`);
  assert.equal(await row.locator(".coming-chip").count(), 0);
  assert.equal(asked.visual, 0, "nothing is compared until it is asked for");
  await openChanged(page, two.id, path);
  await page.locator(".changed-side iframe").first().waitFor();
  assert.equal(asked.visual, 1);
  assert.equal(asked.change.path, path);
});

test("a page with nothing to outline is left out of its change, and one that changed for another user opens as them", async (t) => {
  const { changes, roles } = withChanges(sampleGraph()), paged = changes.filter((c) => c.pages?.length);
  const [first, second] = paged, all = readyBut(changes, roles);
  for (const at of Object.values(all.pages[first.id])) for (const path of Object.keys(at)) at[path] = "same";
  const two = paged.find((c) => c !== first && new Set([...c.pages, ...(c.pagesBehind ?? [])]).size > 1);
  for (const at of Object.values(all.pages[two.id])) at[two.pages[0]] = "unsure";
  const { page } = await viewer(t, () => ({ ...shown, alike: "same" }), all);
  if (!(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")))) await page.locator("#changesToggle").click();
  const row = (c) => page.locator(`#changesList .change[data-id="${c.id}"]`);
  assert.equal(await row(first).count(), 1, "a change with no page left is listed all the same");
  assert.equal(await row(first).locator(".change-count").count(), 0);
  assert.equal(await row(two).locator(".change-count").innerText(), `${new Set([...two.pages, ...(two.pagesBehind ?? [])]).size - 1} visual`);
  // One that looks the same goes without a word; one not seen whole may hide a change, and that is said
  await row(first).locator(".change-head").click();
  assert.equal(await row(first).evaluate((li) => li.classList.contains("open")), true);
  assert.equal(await row(first).locator(".change-alike").count(), 0);
  await row(two).locator(".change-head").click();
  assert.equal(await row(two).locator(".change-alike").innerText(), "Part of a page couldn’t be seen, so a change there may be missing here.");

  const role = await page.evaluate(() => vibegardenTest.role), path = second.pages[0];
  const other = withChanges(sampleGraph()).nodes.find((n) => n.type === "page" && n.path === path && n.role !== role).role;
  for (const [name, at] of Object.entries(all.pages[second.id])) at[path] = name === other ? "ready" : "same";
  await page.evaluate((comparisons) => vibegardenTest.receive({ stage: null, notice: null, comparisons }), all);
  await openChanged(page, second.id);
  assert.equal(await page.evaluate(() => vibegardenTest.role), other);
  // Known only once it was opened: the page alone, no before and after
  // The page left may say so too, for the moment it takes to go
  await page.locator(".changed-page:not(.leaving)").getByText("No visible changes: this page looks the same before and after.").waitFor();
  await alone(page);
  assert.equal(await page.locator(".changed-side").count(), 1);
});

test("a change no page of which opens counts a logic change once an example of it comes out otherwise, and none where it comes out the same", async (t) => {
  const { changes, roles } = withChanges(sampleGraph()), [a, b, c] = changes.filter((c) => c.pages?.length);
  const item = (key) => [{ id: "quote", title: "Quote", key }];
  const { page } = await viewer(t, () => shown, null, { changes: changes.map((x) => ({ ...x, ...(x === a ? { logic: item("a") } : x === b ? { logic: item("b") } : {}) })), live: { logic: { url: "/logic", token: "b" } } });
  const say = (how) => page.evaluate((comparisons) => vibegardenTest.receive({ stage: null, notice: null, comparisons }), { ...readyBut(changes, roles, { none: [a.id, b.id] }), logic: how });
  const row = (x) => page.locator(`#changesList .change[data-id="${x.id}"]`), buttons = (x) => row(x).locator(".change-count").allInnerTexts();
  // Still being run: each is listed in its words, with nothing to press yet
  await say({ going: true, states: {} });
  assert.deepEqual([await row(a).count(), await row(b).count(), await row(c).count()], [1, 1, 1]);
  assert.deepEqual([await buttons(a), await buttons(b)], [[], []]);
  await say({ going: false, states: { a: "changed", b: "same" } });
  assert.deepEqual(await buttons(a), ["1 logic"]);
  assert.deepEqual(await buttons(b), []);
  assert.equal(await row(b).count(), 1, "listed all the same");
  assert.equal(await page.locator(".change-coming").count(), 0);
});

test("a page that came or went with a change says so on its button and over its frames, and a removed one opens from Changes alone", async (t) => {
  const { changes, roles } = withChanges(sampleGraph()), [first, second] = changes.filter((c) => c.pages?.length), all = readyBut(changes, roles);
  const path = first.pages[0], blank = (reason) => ({ reason, absent: true });
  // New for everyone, and only a signed-in user gets in
  for (const [name, at] of Object.entries(all.pages[first.id])) at[path] = name === "guest" ? "none" : "new";
  for (const at of Object.values(all.pages[second.id])) at["/old-plans"] = "gone";
  const { page, asked } = await viewer(t, (n, query) => (query.get("path") === path
    ? { ...shown, kind: "new", before: blank("Didn’t exist yet"), boxes: null } : { ...shown, kind: "gone", before: { html: "<p>Old" }, after: blank("No longer a page"), boxes: null }), all);
  await page.evaluate(() => vibegardenTest.setRole("guest"));
  if (!(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")))) await page.locator("#changesToggle").click();
  const row = (c) => page.locator(`#changesList .change[data-id="${c.id}"]`), frame = page.locator(".changed-page");
  await openChanged(page, second.id, "/old-plans");
  assert.equal(await page.locator(".changed-by").getByRole("button", { name: "/old-plans, page removed: see before and after" }).count(), 1);
  assert.deepEqual(await page.locator(".changed-by .chip-set", { has: page.locator('[data-path="/old-plans"]') }).locator(".chip-set-name").allInnerTexts(), ["Removed"], "what happened to them, said once for the line");
  await frame.getByText("Page removed", { exact: true }).waitFor();
  assert.equal(await frame.locator(".changed-side").last().locator(".absent").innerText(), "No longer a page");
  assert.equal(await frame.locator("iframe").count(), 1);
  assert.deepEqual(asked.change, { id: second.id, path: "/old-plans", role: "guest" });
  assert.equal(await page.locator("#replayTitle").innerText(), "/old-plans");
  // A newer tree doesn't have it either, and it stays open
  await page.evaluate((graph) => vibegardenTest.receive({ stage: null, notice: null, graph }), { ...withChanges(sampleGraph()), firstCommitDate: "2026-11-19" });
  assert.equal(await frame.count(), 1);
  await page.goBack();
  await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "tree");

  assert.match(await row(first).locator(".change-count.visual").innerText(), /^\d+ visual$/);
  await openChanged(page, first.id, path);
  await frame.getByText("New page", { exact: true }).waitFor();
  assert.equal(await frame.locator(".changed-side").first().locator(".absent").innerText(), "Didn’t exist yet");
  assert.equal(await page.evaluate(() => vibegardenTest.role), "member");
});

test("a long page shows whole, beside the other, and opens at the first place it changed", async (t) => {
  const tall = { ...shown, before: { html: "<p>Old", height: 4000 }, after: { html: "<p>New", height: 4200 }, boxes: [{ x: 8, y: 3000, w: 80, h: 24 }] };
  const { page } = await viewer(t, () => tall);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const frame = await openFirst(page, "guest");
  await page.waitForFunction(() => document.querySelector(".changed-page")?.scrollTop > 0);
  const [before, after] = await frame.locator(".changed-window").evaluateAll((all) => all.map((w) => { const r = w.getBoundingClientRect(); return { left: r.left, right: r.right, ratio: r.height / r.width }; }));
  assert.ok(before.right < after.left && after.right < 1440, "side by side");
  assert.ok(Math.abs(before.ratio - 4000 / 1280) < 0.01 && Math.abs(after.ratio - 4200 / 1280) < 0.01);
  const [mark, pane] = [await frame.locator(".changed-mark").first().boundingBox(), await frame.boundingBox()];
  assert.ok(mark.y > pane.y && mark.y + mark.height < pane.y + pane.height, "in view");
});

test("the last change's message names the newest change's pages once the host has them, and a prompt's own words where it has none", async (t) => {
  const { changes, roles } = withChanges(sampleGraph()), paged = changes.filter((c) => c.pages?.length).map((c) => c.id);
  const { page } = await viewer(t, () => shown, readyBut(changes, roles));
  // The message stands under a closed Changes button, on a phone: past one,
  // Changes is the column, folded away from the bar (shell.js)
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  const message = page.locator("#lastChange");
  await message.waitFor();
  assert.match(await message.innerText(), /edited\s+Pricing/i);
  // No before and after for its page: still the newest, in its own words
  await page.evaluate((comparisons) => vibegardenTest.receive({ stage: null, notice: null, comparisons }), readyBut(changes, roles, { none: [paged[0]] }));
  assert.match(await message.innerText(), /Show yearly prices on the pricing page/);
  assert.doesNotMatch(await message.innerText(), /Sign up/);
  await page.evaluate((comparisons) => vibegardenTest.receive({ stage: null, notice: null, comparisons }), readyBut(changes, roles));
  assert.match(await message.innerText(), /edited\s+Pricing/i);
});

test("a visitor sent to sign in is offered the page as its user; a sign-in that doesn't get in, another", async (t) => {
  const { page } = await viewer(t, (n, query) => stopped(query.get("role") === "guest" ? null : "signin"));
  const frame = await openFirst(page, "guest");
  await frame.getByRole("button", { name: "Open as Member" }).click();
  await frame.getByRole("button", { name: "Sign in again" }).waitFor();
  assert.equal(await page.evaluate(() => vibegardenTest.role), "member");
});

// Three containers, one with more lines than it shows at first
const GROUPS = [
  { name: "Page", before: [0, 0, 1280, 3000], after: [0, 0, 1280, 3000], lines: [{ text: "Background colour changed", before: [[0, 0, 1280, 3000]], after: [[0, 0, 1280, 3000]] }] },
  { name: "Plans", before: [100, 100, 600, 400], after: [100, 100, 600, 400], lines: [
    { text: "“Trial” removed", before: [[120, 120, 200, 30]], after: [] }, { text: "Button “Buy” added", before: [], after: [[120, 2400, 200, 40]] },
    ...["One", "Two", "Three", "Four", "Five", "Six"].map((name, i) => ({ text: `Text “${name}” moved up`, before: [[120, 160 + i * 20, 200, 20]], after: [[120, 180 + i * 20, 200, 20]] })),
  ] },
  ...Array.from({ length: 7 }, (_, i) => ({ name: `Card ${i}`, before: [0, 600, 100, 100], after: [0, 600, 100, 100], lines: [{ text: "Colour changed", before: [[0, 600, 100, 100]], after: [[0, 600, 100, 100]] }] })),
];

test("what changed stands in lines over the two pages, and a line lights its own places and goes to them", async (t) => {
  const side = { as: "demo", html: "<p>Page", height: 3000 };
  const { page } = await viewer(t, () => ({ viewport: { width: 1280, height: 800 }, before: side, after: side, boxes: [{ x: 120, y: 120, w: 200, h: 30 }], groups: GROUPS, kind: "changed" }));
  const frame = await openFirst(page, "guest"), said = frame.locator(".changed-said");
  await frame.getByText("Hover over a change to see it alone.").waitFor();
  assert.deepEqual((await said.locator("h3").allTextContents()).slice(0, 3), ["Page", "Plans", "Card 0"]);
  // Five lines over the two pages, in the order given: the places after them wait
  const places = () => said.locator("section:not([hidden])").count();
  assert.equal(await places(), 2);
  // Removed on Before alone, added on After alone
  const marks = (which, text) => frame.locator(".changed-side").nth(which).locator(`.changed-mark[data-said="${text}"]`).count();
  assert.deepEqual([await marks(0, "1.0"), await marks(1, "1.0"), await marks(0, "1.1"), await marks(1, "1.1")], [1, 0, 0, 1]);
  const seen = () => frame.locator(".changed-mark").evaluateAll((all) => all.filter((m) => getComputedStyle(m).opacity === "1").map((m) => m.dataset.said));
  await page.waitForFunction(() => [...document.querySelectorAll(".changed-mark")].every((m) => getComputedStyle(m).opacity === "1"));
  assert.equal(new Set(await seen()).size, GROUPS.flatMap((g) => g.lines).length, "every change at once, the whole page's too");
  // Then the rest, at one click
  const plans = said.locator("section").nth(1);
  assert.equal(await said.locator(".changed-line:visible").count(), 5);
  await said.getByRole("button", { name: "11 more" }).click();
  assert.equal(await plans.locator(".changed-line").count(), 8);
  assert.equal(await places(), 9);
  // A click goes to it, with its places alone lit
  await plans.getByRole("button", { name: "Button “Buy” added" }).click();
  await page.waitForFunction(() => { const m = document.querySelector(".changed-mark.lit").getBoundingClientRect(), f = document.querySelector(".changed-page").getBoundingClientRect(); return m.top > f.top && m.bottom < f.bottom; });
  // The marks fade: a busy machine's frames can outlast any fixed wait
  for (let i = 0; i < 40 && (await seen()).join() !== "1.1"; i++) await page.waitForTimeout(100);
  assert.deepEqual(await seen(), ["1.1"]);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

// Two pages of one box that went from the left to the right, and one that came
const TWO = { viewport: { width: 1280, height: 800 }, before: { as: "demo", html: "<p>Old" }, after: { as: "demo", html: "<p>New" }, boxes: [{ x: 100, y: 100, w: 200, h: 100 }], kind: "changed",
  groups: [{ name: "Page", before: null, after: null, lines: [{ text: "Box moved right", before: [[100, 100, 200, 100]], after: [[800, 100, 200, 100]] }, { text: "Link added", before: [], after: [[100, 500, 100, 40]] }] }] };
const picture = (page, x) => page.evaluate((left) => { const c = document.createElement("canvas"); c.width = 1280; c.height = 800; const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 1280, 800); ctx.fillStyle = "#f00"; ctx.fillRect(left, 100, 200, 100); return c.toDataURL(); }, x);

test("before and after stand side by side, under a divider, or as one that turns into the other; the way chosen is kept", async (t) => {
  let pictures = null;
  const asks = [], { page } = await viewer(t, (_, query) => { asks.push(query.get("moving")); return query.has("moving") ? { pictures, moves: [{ from: [100, 100, 200, 100], to: [800, 100, 200, 100], p: -1 }] } : TWO; });
  pictures = [await picture(page, 100), await picture(page, 800)];
  const frame = await openFirst(page, "guest"), opener = frame.getByRole("button", { name: /^Show before and after as: / }), choose = async (name) => { await opener.click(); await frame.getByRole("menuitemradio", { name, exact: true }).click(); }, windows = frame.locator(".changed-window"), grid = frame.locator(".changed-grid");
  await opener.waitFor();
  const at = () => windows.evaluateAll((all) => all.map((w) => Math.round(w.getBoundingClientRect().left)));
  // One icon, for the way it is in; the three are in its menu
  const menu = frame.getByRole("menu", { name: "Show before and after as" });
  assert.equal(await opener.getAttribute("aria-label"), "Show before and after as: Side by side");
  assert.equal(await menu.isVisible(), false);
  await opener.press("Enter");
  assert.deepEqual(await menu.getByRole("menuitemradio").evaluateAll((all) => all.map((i) => [i.textContent, i.getAttribute("aria-checked")])), [["Side by side", "true"], ["Slider", "false"], ["Morph", "false"]]);
  await page.waitForFunction(() => document.activeElement.dataset.view === "side");
  await page.keyboard.press("ArrowUp");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.view), "morph");
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  assert.equal(await opener.evaluate((b) => b === document.activeElement), true, "and the comparison stays open");
  assert.notEqual(...(await at()));
  // Each change has its colour, on its line and its places
  const lift = (all) => all.map((e) => e.style.getPropertyValue("--lift")), lines = await frame.locator(".changed-line").evaluateAll(lift);
  assert.equal(new Set(lines).size, 2);
  assert.deepEqual(await frame.locator(".changed-side").last().locator(".changed-mark").evaluateAll((all) => all.map((m) => [m.dataset.said, m.style.getPropertyValue("--lift")]).sort()), [["0.0", lines[0]], ["0.1", lines[1]]]);

  // The divider: one over the other, neither loaded again
  await frame.locator("iframe").evaluateAll((all) => all.forEach((f) => { f.mine = true; }));
  await choose("Slider");
  assert.equal(...(await at()));
  const box = await frame.locator(".changed-divide").boundingBox(), cut = () => grid.evaluate((g) => Math.round(parseFloat(g.style.getPropertyValue("--cut"))));
  assert.equal(await cut(), 50);
  // How many changes are on each side, each counted once
  const counts = () => frame.locator(".changed-count").allTextContents();
  assert.deepEqual(await counts(), ["2 changes", "0 changes"]);
  await page.mouse.move(box.x + box.width / 2, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 4, box.y + 210, { steps: 3 });
  await page.mouse.up();
  await page.mouse.move(box.x + box.width * 0.9, box.y + 200);
  assert.equal(await cut(), 25, "let go of, it stays");
  assert.deepEqual(await counts(), ["1 change", "1 change"]);
  // What is seen left of it is Before, right of it After
  const side = (x) => page.evaluate(([px, py]) => { const all = [...document.querySelectorAll(".changed-window")]; return all.findIndex((w) => w.contains(document.elementFromPoint(px, py))); }, [box.x + box.width * x, box.y + 300]);
  assert.deepEqual([await side(0.1), await side(0.6)], [0, 1]);
  const knob = frame.getByRole("slider", { name: "How much of Before is shown" });
  await knob.press("ArrowRight");
  assert.equal(await cut(), 27);
  await knob.press("Home");
  assert.equal(await knob.getAttribute("aria-valuetext"), "0% Before with 0 changes, 100% After with 2 changes");
  assert.deepEqual(await counts(), ["0 changes", "2 changes"]);
  assert.deepEqual(await frame.locator(".changed-knob > .changed-count").evaluateAll((all) => all.map((c) => c.classList.contains("tight"))), [true, false], "no room at the edge");
  assert.deepEqual(await frame.locator(".changed-count").evaluateAll((all) => all.map((c) => c.classList.contains("some"))), [false, true], "green where there are some");

  // One into the other: drawn on its way, the real pages at both ends
  assert.ok(!asks.includes("1"), "its pictures are asked for only now");
  await choose("Morph");
  await page.waitForFunction(() => document.querySelector(".changed-grid").dataset.at === "moving");
  const range = frame.getByRole("slider", { name: "From before to after" }), to = (v) => range.evaluate((i, value) => { i.value = value; i.dispatchEvent(new Event("input", { bubbles: true })); }, v);
  await to(500);
  const red = (x) => frame.locator(".changed-turn canvas").evaluate((c, px) => [...c.getContext("2d").getImageData(px, 150, 1, 1).data].slice(0, 3).join(), x);
  assert.deepEqual([await red(200), await red(550), await red(900)], ["255,255,255", "255,0,0", "255,255,255"], "half way, and nowhere else");
  const rings = await frame.locator(".changed-rings .changed-mark").evaluateAll((all) => all.map((m) => [m.style.getPropertyValue("--lift"), Number(m.style.opacity || 1)]));
  assert.deepEqual(rings, [[lines[0], 1], [lines[1], 0.5]]);
  await to(1000);
  assert.equal(await grid.getAttribute("data-at"), "after");
  assert.deepEqual(await windows.evaluateAll((all) => all.map((w) => getComputedStyle(w).opacity)), ["0", "1"]);
  assert.equal(await frame.locator(".changed-play button").count(), 0);
  await page.waitForTimeout(300);
  assert.equal(await range.inputValue(), "1000", "taken hold of, it waits");
  await choose("Morph");
  await page.waitForFunction(() => document.querySelector(".changed-play input").value !== "1000");
  await to(1000);
  // A press on the page goes over to the other and stays
  await windows.last().click({ position: { x: 300, y: 300 } });
  await page.waitForFunction(() => document.querySelector(".changed-grid").dataset.at === "before");
  assert.equal(await frame.locator("iframe").evaluateAll((all) => all.filter((f) => f.mine).length), 2, "the same two frames in all three");

  // Kept for the next
  await page.reload();
  await openFirst(page, "guest");
  await page.waitForFunction(() => document.querySelector('.changed-menu [data-view="morph"]')?.getAttribute("aria-checked") === "true");
});

test("with no pictures to turn, the one page fades into the other; one that came or went goes into an empty frame, or comes out of it", async (t) => {
  const { page } = await viewer(t, (_, query) => (query.has("moving") ? {} : TWO));
  const frame = await openFirst(page, "guest");
  await frame.getByRole("button", { name: /^Show before and after as: / }).click();
  await frame.getByRole("menuitemradio", { name: "Morph", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".changed-grid").dataset.at === "fading");
  const none = { boxes: null, groups: undefined };
  for (const [kind, sides, words] of [["new", { before: { absent: true, reason: "Didn’t exist yet" } }, "Didn’t exist yet"], ["gone", { after: { absent: true, reason: "No longer a page" } }, "No longer a page"]]) {
    const asks = [], { page: other } = await viewer(t, (_, query) => { asks.push(query.get("moving")); return { ...TWO, ...none, ...sides, kind }; });
    await other.evaluate(() => localStorage.setItem("vibegarden:compare", "morph"));
    await other.reload();
    const alone = await openFirst(other, "guest"), windows = alone.locator(".changed-window"), range = alone.getByRole("slider", { name: "From before to after" });
    await range.waitFor();
    // Each end is one of the two, and half way there is half of each
    const seen = async (at) => {
      await range.evaluate((i, value) => { i.value = value; i.dispatchEvent(new Event("input", { bubbles: true })); }, at);
      return windows.evaluateAll((all) => all.map((w) => Number(getComputedStyle(w).opacity)));
    };
    await alone.locator(".changed-window:not(.arriving) iframe").waitFor();
    assert.deepEqual([await seen(0), await seen(500), await seen(1000)], [[1, 0], [0.5, 0.5], [0, 1]], kind);
    assert.equal(await windows.nth(kind === "new" ? 0 : 1).innerText(), words);
    const boxes = await windows.evaluateAll((all) => all.map((w) => { const r = w.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); }));
    assert.deepEqual(boxes[0], boxes[1], "the frame has the page's place and shape");
    assert.ok(!asks.includes("1"), "there are no pictures of it to ask for");
  }
});

test("a part that fills one of the two pages leaves that page's own colour behind it as it goes, not white", async (t) => {
  let pictures = null;
  const { page } = await viewer(t, (_, query) => (query.has("moving") ? { pictures, moves: [{ from: [0, 0, 1280, 800], to: [400, 0, 880, 800], p: -1 }] } : TWO));
  pictures = await page.evaluate(() => [0, 1].map(() => { const c = document.createElement("canvas"); c.width = 1280; c.height = 800; const ctx = c.getContext("2d"); ctx.fillStyle = "#020817"; ctx.fillRect(0, 0, 1280, 800); return c.toDataURL(); }));
  const frame = await openFirst(page, "guest");
  await frame.getByRole("button", { name: /^Show before and after as: / }).click();
  await frame.getByRole("menuitemradio", { name: "Morph", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".changed-grid").dataset.at === "moving");
  await frame.getByRole("slider", { name: "From before to after" }).evaluate((i) => { i.value = 300; i.dispatchEvent(new Event("input", { bubbles: true })); });
  assert.equal(await frame.locator(".changed-turn canvas").evaluate((c) => [...c.getContext("2d").getImageData(20, 400, 1, 1).data].slice(0, 3).join()), "2,8,23");
});

test("a place too small to see is shown larger beside it only while it or its line is pointed at", async (t) => {
  const side = { as: "demo", html: "<p>Page", height: 800 }, corner = [272, 208, 8, 8], line = (text, box) => ({ text, before: [box], after: [box] });
  const small = line("Table: top left corner drawn differently", corner), large = line("Colour changed", [100, 300, 400, 200]);
  const glasses = (frame) => frame.locator(".changed-close").evaluateAll((all) => all.map((g) => [getComputedStyle(g).opacity === "1", !!g.querySelector("iframe[sandbox='']")]));
  const opened = async (lines) => {
    const { page } = await viewer(t, () => ({ viewport: { width: 1280, height: 800 }, before: side, after: side, boxes: [{ x: 272, y: 208, w: 8, h: 8 }], groups: [{ name: "Page", before: null, after: null, lines }], kind: "changed" }));
    const frame = await openFirst(page, "guest");
    await frame.getByRole("button", { name: small.text }).waitFor();
    return { page, frame };
  };
  const shows = (page) => page.waitForFunction(() => { const all = [...document.querySelectorAll(".changed-close")]; return all.length === 2 && all.every((g) => getComputedStyle(g).opacity === "1" && g.querySelector("iframe")); });
  // At its usual size until the pointer is on it, on either page
  const alone = await opened([small]);
  const outlined = (frame) => frame.locator(".changed-mark.small").evaluateAll((all) => all.map((m) => { for (const a of m.getAnimations()) a.finish(); return getComputedStyle(m).opacity; }));
  assert.deepEqual(await glasses(alone.frame), [[false, false], [false, false]]);
  assert.deepEqual(await outlined(alone.frame), ["1", "1"], "outlined, so it can be found");
  await alone.frame.locator(".changed-mark").first().hover();
  await shows(alone.page);
  assert.deepEqual(await glasses(alone.frame), [[true, true], [true, true]]);
  // The place is in the middle of its glass
  assert.deepEqual(await alone.frame.locator(".changed-close iframe").first().evaluate((f) => { const m = new DOMMatrix(getComputedStyle(f).transform); return [276 * m.a + m.e, 212 * m.d + m.f]; }), [0, 0]);
  await alone.page.mouse.move(2, 2);
  await alone.page.waitForFunction(() => [...document.querySelectorAll(".changed-close")].every((g) => getComputedStyle(g).opacity === "0"));
  // The same beside something larger, and from its line
  const both = await opened([large, small]);
  assert.deepEqual(await glasses(both.frame), [[false, false], [false, false]]);
  assert.deepEqual(await outlined(both.frame), ["1", "1"]);
  await both.frame.getByRole("button", { name: small.text }).hover();
  await shows(both.page);
});

test("in Morph a small place is pointed at on its way as it is on the pages: its glass turns with it, and one that goes somewhere waits", async (t) => {
  let pictures = null;
  const side = (words) => ({ as: "demo", html: `<p>${words}`, height: 800 }), still = { text: "Corner drawn differently", before: [[272, 208, 8, 8]], after: [[272, 208, 8, 8]] }, goes = { text: "Dot moved right", before: [[400, 600, 8, 8]], after: [[900, 600, 8, 8]] };
  const { page } = await viewer(t, (_, query) => (query.has("moving") ? { pictures, moves: [{ from: [400, 600, 8, 8], to: [900, 600, 8, 8], p: -1 }] } : { viewport: { width: 1280, height: 800 }, before: side("Old"), after: side("New"), boxes: [{ x: 272, y: 208, w: 8, h: 8 }], groups: [{ name: "Page", before: null, after: null, lines: [still, goes] }], kind: "changed" }));
  pictures = [await picture(page, 100), await picture(page, 100)];
  const frame = await openFirst(page, "guest"), range = frame.getByRole("slider", { name: "From before to after" }), at = () => frame.locator(".changed-grid").getAttribute("data-at");
  const to = (v) => range.evaluate((i, value) => { i.value = value; i.dispatchEvent(new Event("input", { bubbles: true })); }, v);
  const lit = () => frame.locator(".changed-line.lit").allTextContents(), away = async () => { await page.mouse.move(2, 2); await page.waitForFunction(() => !document.querySelector(".changed-line.lit")); };
  await frame.getByRole("button", { name: /^Show before and after as: / }).click();
  await frame.getByRole("menuitemradio", { name: "Morph", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".changed-grid").dataset.at === "moving");
  // Half way: its line, and both pages in its glass, the second half come
  await to(500);
  const ring = (n) => frame.locator(".changed-rings .changed-mark").nth(n), glass = frame.locator(".changed-rings .changed-close");
  await ring(0).hover();
  assert.deepEqual(await lit(), [still.text]);
  assert.deepEqual(await glass.nth(0).locator("iframe").evaluateAll((all) => all.map((f) => [f.srcdoc.includes("Old"), Number(getComputedStyle(f).opacity)])), [[true, 1], [false, 0.5]]);
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".changed-rings .changed-close")).opacity === "1");
  assert.equal(await glass.nth(1).evaluate((g) => getComputedStyle(g).opacity), "0");
  assert.equal(await ring(1).evaluate((m) => getComputedStyle(m).opacity), "0", "the other's place is out of the way");
  await away();
  // At rest the real page's own places take the pointer, not those of the way there
  await to(0);
  assert.equal(await at(), "before");
  await frame.locator(".changed-side").first().locator(".changed-mark.small").first().hover();
  assert.deepEqual(await lit(), [still.text]);
  await away();
  // Playing: one that stays is watched as it turns, one that goes is waited for
  await to(500);
  await frame.getByRole("button", { name: /^Show before and after as: / }).click();
  await frame.getByRole("menuitemradio", { name: "Morph", exact: true }).click();
  // By hand: it moves on under a pointer that is sent to where it was
  await page.waitForFunction(() => new Promise((done) => { const mark = [...document.querySelectorAll(".changed-rings .changed-mark")].find((m) => m.dataset.said === "0.1"); if (document.querySelector(".changed-grid").dataset.at !== "moving") return done(false); mark.dispatchEvent(new PointerEvent("pointerenter")); done(true); }));
  const held = await range.inputValue();
  await page.waitForTimeout(400);
  assert.equal(await range.inputValue(), held, "it waits");
  assert.deepEqual(await lit(), [goes.text]);
  await ring(1).evaluate((m) => m.dispatchEvent(new PointerEvent("pointerleave")));
  await page.waitForFunction((was) => document.querySelector(".changed-play input").value !== was, held);
  await ring(0).evaluate((m) => m.dispatchEvent(new PointerEvent("pointerenter")));
  const on = await range.inputValue();
  await page.waitForFunction((was) => document.querySelector(".changed-play input").value !== was, on);
});

test("a change's card counts its pages, with none of their names and none of what changed", async (t) => {
  const { changes, roles } = withChanges(sampleGraph()), paths = ["/", "/pricing", "/blog", "/docs", "/login"];
  const one = { ...changes.find((x) => x.pages?.length), pages: paths, pagesBehind: [], byPage: Object.fromEntries(paths.map((p) => [p, { files: [] }])) };
  const at = Object.fromEntries(roles.map((r) => [r.name, Object.fromEntries(paths.map((p) => [p, p === "/pricing" ? [0, 1] : [0]]))]));
  const comparisons = { ...readyBut([one], roles, { going: false }), words: { [one.id]: { lines: [{ name: "Header", text: "link “Help” added" }, { name: "Page", text: "“Start” → “Try it free”" }], at } } };
  const { page } = await viewer(t, () => shown, comparisons, { changes: [one] });
  await page.evaluate(() => vibegardenTest.setRole("guest"));
  if (!(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")))) await page.locator("#changesToggle").click();
  const card = page.locator("#changesList .change");
  assert.doesNotMatch(await card.innerText(), /Header|Start/);
  assert.deepEqual(await card.locator(".change-count").allInnerTexts(), ["5 visual"]);
  assert.equal(await card.locator(".change-chip").count(), 0);
  assert.match(await card.locator(".change-count").getAttribute("title"), /^Pricing, /, "its pages by name, the one with something of its own first");
});

test("pages of a change that showed the same content stand once under all their names, whatever their menus and ids; one with another heading, content or line stays apart", async (t) => {
  const { changes, roles } = withChanges(sampleGraph()), paths = ["/", "/pricing", "/blog", "/docs", "/login"];
  const one = { ...changes.find((x) => x.pages?.length), pages: paths, pagesBehind: [], byPage: {} }, all = readyBut([one], roles, { going: false });
  const page1 = (path, { title = "", words = "Add your settings first" } = {}) => `<nav><a class="${path === "/" ? "on" : ""}" href="${path}">${path}</a></nav>${title}<main id="r${path.length}"><h1>${words}</h1></main>`;
  const html = { "/": page1("/"), "/pricing": page1("/pricing"), "/blog": page1("/blog", { title: "<h2>Blog</h2>" }), "/docs": page1("/docs", { words: "Docs" }), "/login": page1("/login") };
  const { page } = await viewer(t, (n, query) => ({ ...shown, kind: "gone", before: { html: html[query.get("path")] }, after: { reason: "No longer a page", absent: true }, boxes: null }), all, { changes: [one] });
  await page.evaluate(() => vibegardenTest.setRole("guest"));
  if (!(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")))) await page.locator("#changesToggle").click();
  await page.locator("#changesList .change-head").click();
  const parts = page.locator(".changed-part:visible"), shared = page.locator(".changed-shared");
  // Each comes in as the ones over it make room
  for (let i = 0; i < 20 && await page.locator(".changed-part iframe").count() < 5; i++) { await parts.evaluateAll((all) => all.at(-1)?.scrollIntoView()); await page.waitForTimeout(100); }
  await page.waitForFunction(() => [...document.querySelectorAll(".changed-part")].filter((x) => !x.hidden).length === 3);
  assert.equal(await shared.count(), 1);
  assert.equal(await shared.locator(".changed-message").count(), 0);
  const names = await parts.filter({ has: shared }).locator(".changed-name").allInnerTexts();
  assert.equal(names.length, 3);
  assert.equal(new Set(await parts.filter({ has: shared }).locator(".changed-name").evaluateAll((all) => all.map((x) => Math.round(x.getBoundingClientRect().top)))).size, 1, "along one line");
  for (const path of ["/blog", "/docs"]) assert.ok(!names.some((name) => name.includes(path)), `${path} stands apart`);
  assert.equal(await page.locator(".changed-by .change-chip").count(), 5, "each keeps its button");
  // A name under the first still opens its own page
  await shared.getByRole("button").first().click();
  await page.locator(".changed-page > .changed-grid iframe").waitFor();
  assert.notEqual(await page.locator("#pageHere").textContent(), "In page /");
});

test("pages with the same content under one address have one name, unless another changed page there differs", async (t) => {
  const { changes, roles } = withChanges(sampleGraph()), paths = ["/docs", "/docs/api", "/docs/quickstart", "/pricing"];
  const one = { ...changes.find((x) => x.pages?.length), pages: paths, pagesBehind: [], byPage: {} }, all = readyBut([one], roles, { going: false });
  for (const [apart, expected] of [[["/pricing"], ["/docs/*"]], [["/pricing", "/docs/api"], []]]) {
    const { page } = await viewer(t, (n, query) => ({ ...shown, kind: "gone", before: { html: `<main><h1>${apart.includes(query.get("path")) ? query.get("path") : "Same"}</h1></main>` }, after: { reason: "No longer a page", absent: true }, boxes: null }), all, { changes: [one] });
    await page.evaluate(() => vibegardenTest.setRole("guest"));
    if (!(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")))) await page.locator("#changesToggle").click();
    await page.locator("#changesList .change-head").click();
    const parts = page.locator(".changed-part:visible");
    for (let i = 0; i < 20 && await page.locator(".changed-part iframe").count() < 4; i++) { await parts.evaluateAll((all) => all.at(-1)?.scrollIntoView()); await page.waitForTimeout(100); }
    await page.waitForFunction((n) => [...document.querySelectorAll(".changed-part")].filter((x) => !x.hidden).length === n, apart.length + 1);
    const names = await parts.locator(".changed-name:visible").allInnerTexts();
    assert.deepEqual(names.filter((name) => name.includes("*")), expected);
    assert.equal(names.length, expected.length ? 2 : 4);
  }
});

test("a change's card opens every page it changed before and after, asked for as they come near; one of the buttons over them leaves that page alone, and again brings them back", async (t) => {
  const { changes, roles } = withChanges(sampleGraph()), paths = ["/", "/pricing", "/blog", "/docs", "/login"];
  const [first, second] = changes.filter((x) => x.pages?.length).map((c, i) => ({ ...c, pages: i ? ["/pricing"] : paths, pagesBehind: [], byPage: {} }));
  const list = [first, second], all = readyBut(list, roles, { going: false }), tall = (n, query) => ({ ...shown, before: { html: `<p>b ${query.get("path")}`, height: 1600 }, after: { html: `<p>a ${query.get("path")}`, height: 1600 } });
  const { page, asked } = await viewer(t, tall, all, { changes: list });
  await page.evaluate(() => vibegardenTest.setRole("guest"));
  if (!(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")))) await page.locator("#changesToggle").click();
  const row = (c) => page.locator(`#changesList .change[data-id="${c.id}"]`), parts = page.locator(".changed-part"), names = () => parts.locator(".changed-name code").allInnerTexts();
  const mode = () => page.evaluate(() => document.querySelector(".app").dataset.mode), hash = () => page.evaluate(() => location.hash);
  await row(first).locator(".change-head").click();
  await parts.first().locator("iframe").nth(1).waitFor();
  assert.equal(await mode(), "replay");
  const over = page.locator(".changed-by button.change-chip"), one = page.locator('.changed-by .change-chip[data-path="/pricing"]');
  const chips = await over.evaluateAll((all) => all.map((b) => b.dataset.path));
  assert.deepEqual([...chips].sort(), [...paths].sort());
  assert.deepEqual(await names(), chips, "in the order of the buttons over them");
  // The list is still the app's, this change marked in it
  assert.equal(await page.locator("#changesList .change").count(), 2);
  assert.equal(await page.locator("#changesList .change.on").getAttribute("data-id"), first.id);
  assert.match(await page.locator("#pageHere").textContent(), /^In change ./);
  const fill = (c) => row(c).locator(".change-card").evaluate((x) => { for (const a of x.getAnimations()) a.finish(); return getComputedStyle(x).backgroundColor; });
  assert.notEqual(await fill(first), await fill(second), "its card is filled");
  // Those far down wait until they come near
  await page.waitForTimeout(400);
  assert.ok(asked.visual < paths.length, `${asked.visual} asked for`);
  await parts.last().scrollIntoViewIfNeeded();
  await parts.last().locator("iframe").nth(1).waitFor();
  // One of its pages alone, and all of them again by the same button
  const whole = await hash();
  assert.match(whole, /^#change=/);
  // The list beside it isn't touched, from page to page: the same rows, and nothing put in or taken out
  const line = await page.locator("#pageHere").textContent();
  await page.evaluate(() => { window.moved = []; const list = document.getElementById("changesList"); window.rows = [...list.children]; new MutationObserver((all) => moved.push(...all.flatMap((m) => [...m.addedNodes, ...m.removedNodes]).filter((n) => n.nodeType === 1).map((n) => n.className))).observe(list, { childList: true, subtree: true }); });
  const untouched = async () => assert.deepEqual([await page.evaluate(() => [moved, rows.every((li, i) => li === document.getElementById("changesList").children[i])]), await page.locator("#pageHere").textContent(), await page.locator("#changesList .change.on").getAttribute("data-id")], [[[], true], line, first.id]);
  await one.click();
  await page.locator(".changed-page > .changed-grid iframe").nth(1).waitFor();
  await alone(page);
  assert.equal(await parts.count(), 0);
  await untouched();
  await page.locator('.changed-by .change-chip[data-path="/blog"]').click();
  await page.waitForFunction(() => location.hash.includes("blog"));
  await alone(page);
  await untouched();
  await one.click();
  await page.waitForFunction(() => location.hash.includes("pricing"));
  await alone(page);
  await one.click();
  await parts.first().waitFor();
  assert.deepEqual([await names(), await hash()], [chips, whole]);
  await untouched();
  // Back and Forward stay in it too; back to live, the list is the page's
  await page.goBack();
  await page.waitForFunction(() => location.hash.includes("pricing"));
  await untouched();
  await page.goForward();
  await parts.first().waitFor();
  await untouched();
  await alone(page);
  await one.click();
  await page.locator("#backLive").click();
  assert.equal(await page.locator("#pageHere").textContent(), "In page /pricing");
  await page.goBack();
  await parts.first().waitFor();
  await alone(page);
  // One found to look the same goes; another change takes its place; the tree is a step back
  const without = structuredClone(all);
  for (const at of Object.values(without.pages[first.id])) at["/docs"] = "same";
  await page.evaluate((comparisons) => vibegardenTest.receive({ stage: null, notice: null, comparisons }), without);
  await page.waitForFunction(() => document.querySelectorAll(".changed-part").length === 4);
  assert.equal((await names()).includes("/docs"), false);
  await row(second).locator(".change-head").click();
  await page.waitForFunction(() => document.querySelectorAll(".changed-part").length === 1);
  assert.deepEqual(await names(), ["/pricing"]);
  // The card clicked again lets go of it, from all of its pages and from one alone: the tree, and no card marked
  for (const from of ["whole", "page"]) {
    if (from === "page") { await one.click(); await page.waitForFunction(() => location.hash.includes("pricing")); await alone(page); }
    await row(second).locator(".change-head").click();
    await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "tree");
    assert.deepEqual([await page.locator("#changesList .change.on, #changesList .change.open").count(), await page.locator("#changesList .change").count()], [0, 2]);
    await row(second).locator(".change-head").click();
    await page.waitForFunction(() => document.querySelectorAll(".changed-part").length === 1);
  }
  await page.locator("#back").click();
  await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "tree");
  assert.equal(await page.locator("#pageHere").isVisible(), false);
});

test("a rule that changed is said as behind the scenes, with its place on a page that looks different too, and one no page reaches is listed alone", async (t) => {
  const { changes, roles } = withChanges(sampleGraph()), [a, b] = changes.filter((c) => c.pages?.length);
  const bare = (c, id) => ({ ...c, id, kind: "commit", label: `Change ${id}`, by: "Sam", pages: [], pagesBehind: [], logic: undefined, byPage: {} }), list = [bare(a, "one"), bare(b, "two")];
  const at = (text, value, line = 3) => ({ file: "src/limits.ts", line, text, mark: [text.indexOf(value), text.indexOf(value) + value.length] });
  const rule = { kind: "limit", file: "src/upload.ts", name: "Max upload size", before: "10 MB", after: "100 MB", code: { before: at("export const MAX_UPLOAD_SIZE = 10 * 1024 * 1024;", "10 * 1024 * 1024"), after: at("export const MAX_UPLOAD_SIZE = 100 * 1024 * 1024;", "100 * 1024 * 1024") } };
  const hidden = { kind: "limit", name: "Daily emails limit", before: "20", after: "50" };
  const comparisons = { going: false, pages: { one: Object.fromEntries(roles.map((r) => [r.name, { "/pricing": "ready" }])) }, words: {}, rules: { one: [{ ...rule, pages: ["/pricing"] }], two: [{ ...hidden, pages: [] }] } };
  // On the page: a field's rule pinned on both, and a pattern that reads better as code
  const field = { kind: "field", name: "Full name max length", before: "40", after: "60", pins: { before: [100, 300, 400, 40], after: [100, 300, 400, 40] }, code: { before: at("<input maxLength={40} />", "40", 12), after: at("<input maxLength={60} />", "60", 12) } };
  const pattern = { kind: "field", name: "Code pattern", before: "[a-z]+", after: "[a-z0-9]+", plain: false, code: { before: at('<input pattern="[a-z]+" />', '"[a-z]+"'), after: null } };
  const side = { as: "demo", html: "<p>Page", height: 800 };
  const { page } = await viewer(t, () => ({ viewport: { width: 1280, height: 800 }, before: side, after: side, boxes: [{ x: 8, y: 8, w: 80, h: 24 }], kind: "changed", rules: [rule, field, pattern] }), comparisons, { changes: list });
  await page.evaluate(() => vibegardenTest.setRole("guest"));
  if (!(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")))) await page.locator("#changesToggle").click();
  const card = (id) => page.locator(`#changesList .change[data-id="${id}"]`);
  assert.deepEqual(await card("one").locator(".change-count").allInnerTexts(), ["1 visual", "1 logic"]);
  assert.equal(await card("two").locator(".rule-line").innerText(), "Daily emails limit: 20 → 50");
  assert.equal(await card("two").locator(".change-logic .eyebrow").textContent(), "Rules, behind the scenes");
  assert.equal(await card("two").locator(".change-chip").count(), 0);
  // Clicked, with no page to show: its two values, in the tree's place
  await card("two").locator(".change-head").click();
  const whole = page.locator(".changed-page");
  await whole.getByText("No pages changed", { exact: true }).waitFor();
  assert.equal(await whole.locator(".rule-line").textContent(), "Daily emails limit: 20 → 50");
  assert.equal(await whole.locator(".rule-line b").getAttribute("data-times"), "×2.5");
  assert.equal(await whole.locator(".changed-side").count(), 0);
  await openChanged(page, "one");
  const frame = page.locator(".changed-page");
  await frame.getByText("Outlines show the visible changes.").waitFor();
  await alone(page);
  const rules = frame.locator(".changed-rules");
  assert.ok(await frame.evaluate((f) => f.querySelector(".changed-grid").getBoundingClientRect().bottom <= f.querySelector(".changed-rules").getBoundingClientRect().top), "under the two pages");
  assert.equal(await frame.locator("iframe").count(), 2);
  // A limit: what it is and its values, side by side, and how many times it is
  const limit = rules.locator(".rule-item").nth(0);
  assert.deepEqual([await limit.locator(".rule-name").innerText(), await limit.locator(".rule-says").innerText()], ["Max upload size", "10 MB → 100 MB"]);
  assert.ok(await limit.evaluate((i) => i.querySelector(".rule-part").getBoundingClientRect().right <= i.querySelector(".rule-says").getBoundingClientRect().left));
  assert.equal(await limit.locator("b").getAttribute("data-times"), "×10");
  // A row each, one under another, all as wide
  assert.deepEqual(await rules.locator(".rule-item").evaluateAll((all) => all.map((i, n) => i.offsetWidth === i.parentElement.clientWidth && (!n || i.getBoundingClientRect().top >= all[n - 1].getBoundingClientRect().bottom))), [true, true, true]);
  // A field: its line lights its tags on both pages, which say where they come from
  const pinned = rules.locator(".rule-item").nth(1);
  assert.deepEqual(await frame.locator(".rule-pin b").allInnerTexts(), ["40", "60"]);
  assert.equal(await frame.locator(".rule-pins.few").count(), 2, "few enough to show at rest");
  assert.equal(await pinned.locator("button").getAttribute("aria-label"), "Full name max length: 40 → 60, behind the scenes: show it on the pages");
  await pinned.locator("button").hover();
  assert.equal(await frame.locator(".rule-pin.lit").count(), 2);
  assert.match(await pinned.locator("button").getAttribute("class"), /\bplaced lit\b/, "its line is lit with them");
  assert.equal(await frame.evaluate((f) => f.classList.contains("pinning")), true);
  // A pattern is code: that it changed is said, never what it is
  assert.equal(await rules.locator(".rule-line").nth(2).textContent(), "Code pattern: changed");
  // No code anywhere, over the pages or in the card
  assert.equal(await page.locator("#changesList .change details, .changed-page details, .changed-page pre").count(), 0);
  assert.doesNotMatch(await page.locator("body").innerText(), /\[a-z|MAX_UPLOAD_SIZE|limits\.ts|maxLength/);
});

test("a line on several of a change's pages stands once, after them all, with how many; on one page alone, under it", async (t) => {
  const { changes, roles } = withChanges(sampleGraph()), a = changes.find((c) => c.pages?.length);
  const list = [{ ...a, id: "menu", kind: "commit", label: "Change menu", by: "Sam", pages: [], pagesBehind: [], logic: undefined, byPage: {} }];
  const menu = { kind: "backend", file: "src/menu.ts", name: "Menu: changed, no longer links to /old", means: "no longer links to /old", before: null, after: null, pages: ["/", "/pricing"] }, limit = { kind: "limit", file: "src/upload.ts", name: "Max upload size", before: "10 MB", after: "100 MB", pages: ["/pricing"] };
  const comparisons = { going: false, asOpened: true, words: {}, pages: { menu: Object.fromEntries(roles.map((r) => [r.name, { "/": "ready", "/pricing": "ready" }])) }, rules: { menu: [menu, limit] } };
  const side = (path) => ({ as: "demo", html: `<main>Page ${path}</main>`, height: 800 }), said = ({ pages, ...rule }) => rule;
  const { page } = await viewer(t, (n, query) => { const path = query.get("path"); return { viewport: { width: 1280, height: 800 }, before: side(path), after: side(path), boxes: [{ x: 8, y: 8, w: 80, h: 24 }], kind: "changed", rules: [menu, limit].filter((r) => r.pages.includes(path)).map(said) }; }, comparisons, { changes: list });
  await page.evaluate(() => vibegardenTest.setRole("guest"));
  if (!(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")))) await page.locator("#changesToggle").click();
  await page.locator('#changesList .change[data-id="menu"] .change-head').click();
  const frame = page.locator(".changed-page:not(.leaving)"), part = (label) => frame.locator(".changed-part", { has: page.locator(".changed-name", { hasText: label }) });
  await part("Pricing").scrollIntoViewIfNeeded();
  await part("Pricing").locator(".rule-line").waitFor();
  assert.deepEqual(await part("Pricing").locator(".rule-line").allTextContents(), ["Max upload size: 10 MB → 100 MB"]);
  assert.equal(await frame.locator(".changed-part .rule-line").count(), 1, "the menu's is under neither page");
  const last = frame.locator(":scope > .changed-last .rule-line");
  assert.equal(await last.count(), 1);
  assert.match(await last.textContent(), /^Menu: changed, no longer links to \/old, on \S.* and \S/);
  // Alone in its group, it has the whole row
  assert.deepEqual(await frame.locator(".changed-rules").evaluateAll((all) => all.map((s) => s.querySelector(".rule-item").offsetWidth === s.clientWidth)), [true, true]);
  // One page by itself has all of its lines
  await openChanged(page, "menu", "/pricing");
  await page.waitForFunction(() => document.querySelectorAll(".changed-page:not(.leaving) .changed-last .rule-line").length === 2);
});

test("a page that looks the same is no two pictures: among a change's others its lines stand last with its name, and alone it has only them", async (t) => {
  const { changes, roles } = withChanges(sampleGraph()), a = changes.find((c) => c.pages?.length);
  const list = ["both", "none", "partly", "late"].map((id) => ({ ...a, id, kind: "commit", label: `Change ${id}`, by: "Sam", pages: [], pagesBehind: [], logic: undefined, byPage: {} }));
  const rule = { kind: "limit", file: "src/upload.ts", name: "Max upload size", before: "10 MB", after: "100 MB", pages: ["/pricing"] }, loose = { kind: "limit", name: "Daily emails limit", before: "20", after: "50", pages: [] };
  const all = (pages) => Object.fromEntries(roles.map((r) => [r.name, pages]));
  const comparisons = { going: false, asOpened: true, words: {}, pages: { both: all({ "/": "ready", "/pricing": "rule" }), none: all({ "/pricing": "rule" }), partly: all({ "/pricing": "rule" }) }, partly: { partly: all({ "/pricing": true }) }, rules: { both: [rule, loose], none: [rule], partly: [rule], late: [rule] } };
  const side = { as: "demo", html: "<p>Page", height: 800 }, size = { viewport: { width: 1280, height: 800 }, before: side, after: side };
  const { page, asked } = await viewer(t, (n, query) => (query.get("path") === "/" ? { ...size, boxes: [{ x: 8, y: 8, w: 80, h: 24 }], kind: "changed" } : { ...size, boxes: [], alike: "same", kind: "rule", rules: [{ ...rule, pins: { before: [0, 0, 9, 9], after: [0, 0, 9, 9] } }] }), comparisons, { changes: list });
  await page.evaluate(() => vibegardenTest.setRole("guest"));
  if (!(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")))) await page.locator("#changesToggle").click();
  const frame = page.locator(".changed-page:not(.leaving)"), open = async (id) => { await page.locator(`#changesList .change[data-id="${id}"] .change-head`).click(); await page.waitForFunction((id) => location.hash.includes(id), id); await alone(page); };
  const lines = () => frame.locator(".changed-last .rule-line").allTextContents();

  await open("both");
  await frame.locator("iframe").nth(1).waitFor();
  assert.equal(await frame.locator(".changed-part").count(), 1, "the page that looks different");
  assert.deepEqual(await lines(), ["Max upload size: 10 MB → 100 MB, on Pricing", "Daily emails limit: 20 → 50"]);
  // Behind the scenes: only what is on none of its pages
  const loosely = frame.locator(".change-chip.logic", { hasText: "Behind the scenes" });
  await loosely.click();
  await page.waitForFunction(() => document.querySelectorAll(".changed-last .rule-line").length === 1);
  assert.deepEqual(await lines(), ["Daily emails limit: 20 → 50"]);
  await loosely.click();
  // Its own button: its lines alone
  await frame.locator('.change-chip.logic[data-path="/pricing"]').click();
  await page.waitForFunction(() => location.hash.includes("pricing"));
  await alone(page);
  assert.deepEqual(await frame.locator(".rule-line").allTextContents(), ["Max upload size: 10 MB → 100 MB"]);
  assert.equal(await frame.locator("iframe, .changed-side, .changed-message").count(), 0);

  await open("none");
  await frame.getByText("No visible changes", { exact: true }).waitFor();
  assert.deepEqual([await lines(), await frame.locator(".changed-part").count()], [["Max upload size: 10 MB → 100 MB, on Pricing"], 0]);
  assert.equal(asked.visual, 1, "nothing opened for a page known to look the same");
  // One not seen whole may hide a change, and that is said
  await open("partly");
  await frame.getByText("Part of a page couldn’t be seen, so a change there may be missing here.").waitFor();
  await openChanged(page, "partly");
  await frame.getByText("No visible changes seen. Some of this page couldn’t be seen, so a change there may be missing here.").waitFor();
  assert.equal(await frame.locator("iframe").count(), 0);

  // One not compared yet: once it is found to look the same, its pictures go
  await open("late");
  await frame.getByText("No visible changes", { exact: true }).waitFor();
  assert.deepEqual([await lines(), await frame.locator(".changed-part, iframe").count()], [["Max upload size: 10 MB → 100 MB, on Pricing"], 0]);
  await openChanged(page, "late");
  await frame.locator(".rule-line").first().waitFor();
  assert.equal(await frame.locator("iframe, .rule-pin, .changed-grid").count(), 0);
  assert.equal(asked.visual, 3);
});

test("an edit pinned on a page has what was seen on its part, in the browser's own lines", async (t) => {
  const page = (size, more) => `document.body.innerHTML = '<main><h1 style="font-size:${size}px;width:300px">Pricing</h1><p style="margin-top:200px">Three plans${more}</p></main>';`;
  const made = await site(t, { "src/main.js": page(18, "") }, { "src/main.js": page(28, " for you") });
  const at = { box: [0, 0, 300, 24], tag: "h1", role: "heading", name: "Pricing" };
  made.entry.pinned = [{ path: "/", text: "make it 28 px", part: "Heading “Pricing”", at }, { path: "/", text: "add a footer", part: "Part", at: { box: [0, 0, 10, 10], tag: "div" } }, { path: "/docs", text: "blue", part: "Link", at }];
  const { asked, groups } = await made.open("/", "guest");
  assert.deepEqual(asked.map(({ found, ...edit }) => edit), [{ path: "/", text: "make it 28 px", part: "Heading “Pricing”" }, { path: "/", text: "add a footer", part: "Part" }], "this page's, without where they were");
  assert.deepEqual(asked.map(({ found }) => found.map(([g, l]) => groups[g].lines[l].text)).map((all) => all.some((x) => /18 → 28 px/.test(x))), [true, false]);
  const all = groups.reduce((n, g) => n + g.lines.length, 0);
  assert.ok(asked[0].found.length < all, "and the rest is no part of it");
  assert.deepEqual(asked[1].found, []);
});

test("what was asked for on a part stands in the person's words over what was seen there, the rest under Also changed, and nothing says it wasn't done", async (t) => {
  const { changes, roles } = withChanges(sampleGraph()), a = changes.find((c) => c.pages?.length);
  const title = { path: "/", text: "make it 28 px", part: "Heading “Home”" }, foot = { path: "/", text: "add a footer", part: "Footer" }, buy = { path: "/pricing", text: "limit it to 5", part: "Button “Buy”" };
  const prompt = { ...a, id: "asked", kind: "prompt", agent: "claude-code", text: "Three edits", pages: [], pagesBehind: [], logic: undefined, byPage: {}, pinned: [title, foot, buy] };
  const rule = { kind: "limit", file: "src/a.ts", name: "Max items", before: "10", after: "5", pages: ["/pricing"] }, all = (pages) => Object.fromEntries(roles.map((r) => [r.name, pages]));
  const comparisons = { going: false, words: {}, pages: { asked: all({ "/": "ready", "/pricing": "rule" }) }, rules: { asked: [rule] } };
  const side = { html: "<p>Page", height: 800 }, line = (text, y) => ({ text, before: [[8, y, 80, 24]], after: [[8, y, 80, 24]] });
  const groups = [{ name: "Main", lines: [line("Larger, 18 → 28 px", 8), line("Button moved left", 60)] }, { name: "Header", lines: [line("Bold", 8)] }];
  const { page } = await viewer(t, () => ({ viewport: { width: 1280, height: 800 }, before: side, after: side, boxes: [{ x: 8, y: 8, w: 80, h: 24 }], kind: "changed", groups, asked: [{ ...title, found: [[0, 0], [1, 0]] }, { ...foot, found: [] }] }), comparisons, { changes: [prompt] });
  await page.evaluate(() => vibegardenTest.setRole("guest"));
  if (!(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")))) await page.locator("#changesToggle").click();
  await page.locator('#changesList .change[data-id="asked"] .change-head').click();
  const frame = page.locator(".changed-page:not(.leaving)"), part = frame.locator(".changed-part");
  await part.locator(".changed-asked").first().waitFor();
  assert.deepEqual(await part.locator(".asked-words").allInnerTexts(), ["make it 28 px Heading “Home”", "add a footer Footer"]);
  assert.deepEqual(await part.locator(".changed-asked").nth(0).locator("h3, .changed-line").allInnerTexts(), ["Seen on the page", "Larger, 18 → 28 px", "Bold"]);
  assert.equal(await part.locator(".changed-asked").nth(1).locator("h3, li, .changed-message").count(), 0, "nothing seen: the words alone");
  assert.equal(await part.locator(".asked-rest").innerText(), "Also changed");
  assert.deepEqual(await part.locator(".changed-group:not(.changed-asked) .changed-line").allInnerTexts(), ["Button moved left"]);
  // A line lights its place, there as anywhere
  await part.locator(".changed-asked .changed-line").first().hover();
  assert.equal(await part.locator('.changed-mark.lit[data-said="0.0"]').count(), 2);
  // On a page that looks the same: said under the words, with no pictures
  const same = frame.locator(".changed-asked-same");
  assert.deepEqual([await same.locator(".asked-words").allInnerTexts(), await same.locator(".changed-message").allInnerTexts()], [["limit it to 5 Pricing · Button “Buy”"], ["This page looks the same. What changed behind it is below."]]);
  assert.deepEqual(await frame.evaluate((f) => [...f.children].slice(-2).map((x) => x.classList.contains("changed-asked-same"))), [true, false], "right over the lines of what did");
  await openChanged(page, "asked", "/pricing");
  await page.waitForFunction(() => location.hash.includes("pricing"));
  await alone(page);
  assert.deepEqual([await same.locator(".changed-message").allInnerTexts(), await frame.locator(".rule-line :is(.rule-was, b)").allInnerTexts(), await frame.locator("iframe").count()], [["This page looks the same. What changed behind it is below."], ["10", "5"], 0]);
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
  // The viewer asks a moment after it says so
  await page.waitForFunction(() => typeof window.send === "function");
  await page.evaluate((v) => window.send({ part: { viewport: v, after: { html: "<p>New café ☕" } } }), viewport);
  await frame.getByText("Opening the other version…").waitFor();
  assert.equal(await frame.locator(".changed-side.waiting figcaption .changed-which").innerText(), "Before");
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

test("a date in Changes moves the tree, and the card opens the change wherever it is clicked; each page with a logic change has a button of its own over the pages", async (t) => {
  const { changes, roles } = withChanges(sampleGraph()), paths = ["/", "/pricing"];
  const list = changes.filter((x) => x.pages?.length).slice(0, 2).map((c, i) => ({ ...c, id: `commit:${String(i + 1).repeat(40)}`, kind: "commit", label: `Change ${i}`, pages: paths, pagesBehind: [], byPage: {} })), [first, second] = list;
  const rule = (name, pages) => ({ kind: "limit", name, before: "20", after: "50", pages }), rules = [rule("Daily emails limit", ["/pricing"]), rule("Weekly emails limit", [])];
  const comparisons = { ...readyBut(list, roles, { going: false }), rules: { [first.id]: rules } };
  const stops = list.map((c) => ({ id: c.id, commit: c.id.slice(7), state: "ready" }));
  const { page } = await viewer(t, (n, query) => ({ ...shown, boxes: [{ x: 1, y: 1, w: 9, h: 9 }], ...(query.get("path") === "/pricing" ? { rules: [rules[0]] } : {}) }), comparisons, { changes: list, live: { changes: { key: "k", list, stops, reading: false, failed: null }, timeUrl: "/time" } });
  await page.evaluate(() => vibegardenTest.setRole("guest"));
  if (!(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")))) await page.locator("#changesToggle").click();
  const row = (c) => page.locator(`#changesList .change[data-id="${c.id}"]`), modeIs = (mode) => page.waitForFunction((mode) => document.querySelector(".app").dataset.mode === mode, mode);
  const asks = (c) => page.waitForRequest((r) => r.url().includes(`/time?at=${c.id.slice(7)}`) && !r.url().includes("stored"));
  assert.deepEqual(await row(first).locator(".change-count").allInnerTexts(), ["2 visual", "2 logic"]);
  // The date: the tree, at that version
  await Promise.all([asks(second), row(second).locator(".stop-on").click()]);
  await modeIs("tree");
  // The card's edge, its count and its time: all of the change
  for (const part of [".change-card", ".change-count.visual", ".change-time"]) {
    await row(second).locator(part).click({ position: { x: 3, y: 3 } });
    await modeIs("replay");
    assert.equal(await page.locator("#changesList .change.on").getAttribute("data-id"), second.id, part);
    // and the date is a way back to the tree from there
    await row(first).locator(".stop-on").click();
    await modeIs("tree");
  }
  // Its logic: the card turned over, and the change opened, what is on no page said over the pages
  await row(first).locator(".change-turn").click();
  await row(first).locator(".change-logic").waitFor();
  const pills = page.locator(".changed-by .change-chip"), rulesOver = page.locator(".changed-page > .changed-said");
  assert.deepEqual((await pills.allInnerTexts()).sort(), ["Behind the scenes", "Home", "Pricing", "Pricing"]);
  assert.equal(await page.locator(".changed-by .change-chip.logic").count(), 2);
  assert.match(await rulesOver.innerText(), /Weekly emails limit/);
  assert.ok(await rulesOver.evaluate((r) => r.previousElementSibling.matches(".changed-list")), "after all of the pages");
  assert.doesNotMatch(await rulesOver.innerText(), /Daily emails limit/, "said with its own page");
  // Behind the scenes: that alone, its button marked, and the pages back when pressed again
  const loose = page.locator(".changed-by .change-chip.logic", { hasText: "Behind the scenes" }), parts = page.locator(".changed-part");
  await loose.click();
  assert.deepEqual([await loose.getAttribute("aria-current"), await parts.first().isVisible(), await rulesOver.isVisible()], ["true", false, true]);
  await loose.click();
  assert.deepEqual([await loose.getAttribute("aria-current"), await parts.first().isVisible(), await rulesOver.isVisible()], [null, true, true]);
  // A page's own: that page alone, this button marked and not the one for how it looks
  const its = page.locator('.changed-by .change-chip.logic[data-path="/pricing"]'), looks = page.locator('.changed-by .change-chip:not(.logic)[data-path="/pricing"]');
  await its.click();
  await page.locator(".changed-page > .changed-said").getByText("Daily emails limit").first().waitFor();
  await alone(page);
  assert.deepEqual([await its.getAttribute("aria-current"), await looks.getAttribute("aria-current")], ["page", null]);
  await looks.click();
  await alone(page);
  assert.deepEqual([await its.getAttribute("aria-current"), await looks.getAttribute("aria-current")], [null, "page"]);
  // From a page alone it goes there too, and the page's button brings back the whole change
  await loose.click();
  await page.locator('.changed-by .change-chip.logic[aria-current]', { hasText: "Behind the scenes" }).waitFor();
  assert.equal(await parts.first().isVisible(), false);
  await alone(page);
  await loose.click();
  await parts.first().waitFor();
  await alone(page);
  await looks.click();
  await page.locator(".changed-page > .changed-grid").waitFor();
  await alone(page);
  await looks.click();
  await page.locator(".changed-part").first().waitFor();
});
