// The steps an agent left with its note, played on both versions of a change
// (src/change-replay.mjs)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { launchBrowser } from "../src/browser.mjs";
import { framesOf, isFrame, readReplay } from "../src/change-replay.mjs";
import { renderHtml } from "../src/render.mjs";
import { site, VITE } from "./fixtures/change-site.mjs";
import { sampleGraph, withChanges } from "./fixtures/sample-graph.mjs";

const click = (name) => ({ click: { role: "button", name } });

test("steps are read whole or not at all: the first opens a page of the app, and each names one thing", () => {
  const good = [{ goto: "/checkout?a=1" }, click("Details"), { fill: { label: "Email" }, value: "" }, { select: { text: "Size" }, value: "L" }, { press: "Enter", on: { placeholder: "Search" } }, { wait: { text: "Done" } }, { wait: 300 }];
  assert.deepEqual(readReplay({ lines: [], replay: good }), good);
  const bad = [[click("Details")], [click("Details"), { goto: "/" }], [{ goto: "/" }], [{ goto: "//example.org" }, click("x")], [{ goto: "/\t/example.org" }, click("x")], [{ goto: "https://example.org" }, click("x")], [{ goto: "/orders/:id" }, click("x")],
    [{ goto: "/" }, { click: {} }], [{ goto: "/" }, { click: { role: "button", text: "a" } }], [{ goto: "/" }, { click: "Details" }], [{ goto: "/" }, { evaluate: "x" }], [{ goto: "/" }, { click: { text: "a" }, press: "Enter" }],
    [{ goto: "/" }, { wait: 60000 }], [{ goto: "/" }, ...Array(12).fill(click("x"))], "x", null];
  for (const replay of bad) assert.equal(readReplay({ replay }), null, JSON.stringify(replay));
  assert.equal(readReplay(null), null);
});

test("a page is kept after each step that may show another, by a name beside the change's own", () => {
  const route = (address) => ({ "/": "/", "/orders/7": "/orders/:id" })[address] ?? null;
  const steps = [{ goto: "/" }, { fill: { label: "Email" }, value: "secret words" }, click("Next"), { wait: { text: "Thanks" } }, { goto: "/orders/7" }, { press: "Enter" }];
  const frames = framesOf([steps], route);
  assert.deepEqual(frames.map((f) => [f.path, f.page, f.address, f.steps.length, f.said]), [
    ["/#step-1", "/", "/", 3, "after a click on “Next”"], ["/orders/:id#step-2", "/orders/:id", "/", 4, "after going on to /orders/7"], ["/orders/:id#step-3", "/orders/:id", "/", 5, "after pressing Enter"]]);
  assert.ok(!JSON.stringify(frames.map((f) => f.said)).includes("secret"), "what is typed is never said");
  assert.ok(frames.every((f) => isFrame(f.path)) && !isFrame("/orders/:id"));
  assert.equal(framesOf([[{ goto: "/gone" }, click("x")]], route).length, 0, "a page the app hasn't");
  assert.equal(framesOf([[{ goto: "/" }, ...Array(6).fill(click("x"))]], route).length, 4, "the last few");
  assert.deepEqual(framesOf([[{ goto: "/" }, { fill: { label: "Email" }, value: "a" }]], route).map((f) => f.said), ["after filling in “Email”"]);
});

// The site's server, writing down each request that isn't a GET
const WRITES = VITE.replace("const path =", 'if (req.method !== "GET") require("node:fs").appendFileSync(process.env.HOME_WRITES || "/dev/null", req.method + "\\n"); const path =');
const page = (dialog, more = "") => `document.body.innerHTML = '<h1>Shop</h1><button id="d">Details</button> <button id="s">Save</button> <a id="out" href="https://example.org/">Elsewhere</a>${more}<div id="x"></div>';
const x = document.getElementById("x");
document.getElementById("d").onclick = () => { x.innerHTML = '<div role="dialog"><p>${dialog}</p></div>'; };
document.getElementById("s").onclick = async () => { socket?.send("save"); const ok = await fetch("/save", { method: "POST", body: "1" }).then((r) => r.ok, () => false); x.textContent = ok ? "Saved" : "${dialog}"; };
const at = new URLSearchParams(location.search).get("socket"), socket = at && new WebSocket("ws://127.0.0.1:" + at);
if (socket) socket.onopen = () => socket.send("hello");
`;
const played = async (t, before, after, replay, more = {}) => {
  const note = JSON.stringify({ version: 1, lines: [], replay }), NOTE = "note.json";
  const made = await site(t, { "node_modules/.bin/vite": WRITES, "src/main.js": before, [NOTE]: "{}" }, { "src/main.js": after, [NOTE]: note }, () => ({ notes: () => true, scan: () => ({ routes: [{ path: "/" }] }), ...more }));
  made.entry.notes = [{ path: ".vibegarden/changes/a.json", blob: execFileSync("git", ["-C", made.repo, "rev-parse", `HEAD:${NOTE}`], { encoding: "utf8" }).trim() }];
  return made;
};

test("a dialog only a click opens is compared on both versions, and nothing it would save leaves the browser", async (t) => {
  // A server the page talks to over a socket: what comes in is kept
  const heard = [], server = createServer();
  server.on("upgrade", (req, socket) => {
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64")}\r\n\r\n`);
    socket.on("data", (bytes) => { if ((bytes[0] & 15) === 1) { const mask = bytes.subarray(2, 6); heard.push(Buffer.from(bytes.subarray(6, 6 + (bytes[1] & 127)).map((b, i) => b ^ mask[i % 4])).toString()); } });
    socket.on("error", () => {});
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const start = `/?socket=${server.address().port}`;
  const { open, repo, api } = await played(t, page("Ships in 5 days"), page("Ships in 2 days"), [{ goto: start }, click("Details"), click("Save")], { scan: () => ({ routes: [{ path: "/" }] }) });
  process.env.HOME_WRITES = join(repo, "..", "writes.txt");
  t.after(() => { delete process.env.HOME_WRITES; });

  const plain = await open("/", "guest");
  assert.equal(plain.alike, "same", "as it opens nothing differs");
  const dialog = await open("/#step-1", "guest");
  assert.match(dialog.before.html ?? dialog.before.reason, /Ships in 5 days/);
  assert.match(dialog.after.html ?? dialog.after.reason, /Ships in 2 days/);
  assert.ok(dialog.boxes.length, "and it is outlined");
  assert.equal(dialog.after.unsaved, undefined);
  const saved = await open("/#step-2", "guest");
  assert.equal(saved.after.unsaved, true);
  assert.doesNotMatch(saved.after.html, /Saved/);
  assert.equal(await readFile(process.env.HOME_WRITES, "utf8").catch(() => ""), "", "no save reached the app's own server");
  assert.ok(heard.includes("hello"), "a page that loads over a socket still loads");
  assert.ok(!heard.includes("save"), "nothing a step sends does");
  const { pages, frames } = api.comparisons;
  assert.equal(pages.c.guest["/#step-1"], "ready");
  assert.deepEqual(frames.c["/#step-1"], { page: "/", said: "after a click on “Details”" });
});

test("what a change brought has nothing to click before it; steps that lead nowhere say nothing", async (t) => {
  const { open, api } = await played(t, page("a"), page("a", ' <button onclick="this.nextSibling.textContent = String.fromCharCode(72,105)">Gift</button><b></b>'), [{ goto: "/" }, click("Gift")]);
  const { before, after, kind } = await open("/#step-1", "guest");
  assert.deepEqual([kind, before.absent, before.reason], ["new", true, "There was no “Gift” to click."]);
  assert.match(after.html ?? after.reason, /Hi/);
  assert.equal(api.comparisons.pages.c.guest["/#step-1"], "new");

  // There on both sides, and switched off before: never said to be missing
  const off = await played(t, page("a", ' <button disabled>Gift</button>'), page("a", ' <button onclick="this.textContent = String.fromCharCode(72,105)">Gift</button>'), [{ goto: "/" }, click("Gift")]);
  const was = await off.open("/#step-1", "guest");
  assert.deepEqual([was.kind, was.before.absent, was.before.reason], ["new", true, "“Gift” was switched off."]);
  // One that something lies over: not a finding
  const over = '<div style="position:fixed;inset:0"></div>';
  const covered = await played(t, page("a", over), page("a"), [{ goto: "/" }, click("Details")]);
  assert.equal((await covered.open("/#step-1", "guest")).before.reason, "“Details” couldn’t be reached.");
  assert.equal(covered.api.comparisons.pages.c?.guest?.["/#step-1"], undefined);

  const nowhere = await played(t, page("a"), page("b"), [{ goto: "/" }, click("Nothing of this name")]);
  await nowhere.open("/#step-1", "guest");
  assert.equal(nowhere.api.comparisons.pages.c?.guest?.["/#step-1"], undefined);
  assert.equal(await nowhere.open("/#step-9", "guest").then((body) => body.after), undefined, "a step the note hasn't");
});

test("a step that leaves the app stops there, and with the notes turned off none is played", async (t) => {
  const { open } = await played(t, page("a"), page("b"), [{ goto: "/" }, { click: { role: "link", name: "Elsewhere" } }]);
  assert.equal((await open("/#step-1", "guest")).after.reason, "This step leaves the app, so it stopped there.");
  const off = await played(t, page("a"), page("b"), [{ goto: "/" }, click("Details")], { notes: () => false });
  assert.deepEqual(await off.open("/#step-1", "guest"), {});
});

test("a signed-in user's steps are never played with the person's own sign-in", async (t) => {
  const held = { cookies: [], storage: [{ name: "k7", value: "Sam" }] };
  const app = (words) => `const who = localStorage.getItem("k7");
if (location.pathname === "/account" && !who) location.replace("/login");
else { document.body.innerHTML = location.pathname === "/login" ? '<input type="password">' : "<h1>${words}</h1><p>" + (who ?? "Nobody") + "</p><button>Details</button>"; }`;
  const { open } = await played(t, app("Old"), app("New"), [{ goto: "/account" }, click("Details")], { signin: async (who) => (who === "member" ? held : null), scan: () => ({ routes: [{ path: "/account" }] }) });
  // The page itself opens with it
  assert.match((await open("/account", "member")).after.html, /Sam/);
  const { after } = await open("/account#step-1", "member");
  assert.deepEqual([after.html, after.as, after.signin], [undefined, "demo", true]);
});

test("what steps lead to stands among a change's pages by the page's name and what was done there", async (t) => {
  const graph = withChanges(sampleGraph()), change = graph.changes.at(-1), on = (change.pages ?? change.pagesBehind)[0], path = `${on}#step-1`;
  const sides = { viewport: { width: 1280, height: 800 }, before: { absent: true, reason: "There was no “Gift” to click." }, after: { html: "<p>Hi", unsaved: true }, boxes: null, kind: "new" };
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const view = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = [];
  view.on("pageerror", (error) => errors.push(error.message));
  const comparisons = { pages: { [change.id]: { guest: { [path]: "new" } } }, frames: { [change.id]: { [path]: { page: on, said: "after a click on “Gift”" } } }, words: {}, rules: {} };
  await view.route("http://garden.test/**", (route) => {
    const url = new URL(route.request().url());
    return url.pathname === "/visual" ? route.fulfill({ json: sides }) : url.pathname === "/" ? route.fulfill({ contentType: "text/html", body: renderHtml(graph, { testHooks: true, live: { visual: { url: "/visual", token: "c", comparisons } } }) }) : route.fulfill({ status: 404 });
  });
  await view.goto("http://garden.test/");
  await view.evaluate(([id, at]) => vibegardenTest.openChanged(id, at), [change.id, path]);
  await view.locator(".changed-steps").waitFor();
  assert.match(await view.locator("#replayTitle").textContent(), /, after a click on “Gift”$/);
  const text = await view.locator(".changed-page").innerText();
  assert.match(text, /These steps work only after this change\./);
  assert.match(text, /There was no “Gift” to click\./);
  assert.match(text, /played in copies of both versions\. What they would have saved was stopped/);
  assert.doesNotMatch(await view.locator("body").innerText(), /New page|Not in your app today|#step-/);
  // Its address brings it back
  await view.reload();
  await view.locator(".changed-steps").waitFor();
  assert.deepEqual(errors, []);
});
