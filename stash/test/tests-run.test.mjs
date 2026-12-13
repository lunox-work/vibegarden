import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../src/browser.mjs";
import { runTests } from "../src/tests/index.mjs";

// A tiny app: a list of items, a form that checks its input before saving,
// and a save endpoint. Every request is logged so a test can prove a
// test that was not allowed to run never reached it
function fixtureApp() {
  const items = [], log = [];
  let flakyAttempts = 0;
  const page = (title, body) => `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`;
  const server = createServer((req, res) => {
    log.push(`${req.method} ${req.url}`);
    const url = new URL(req.url, "http://x");
    if (req.method === "POST" && url.pathname === "/api/items") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const { name } = JSON.parse(body || "{}");
        const id = items.push(name);
        res.writeHead(201, { "content-type": "application/json" }).end(JSON.stringify({ id }));
      });
      return;
    }
    res.setHeader("content-type", "text/html");
    if (url.pathname === "/items") {
      const shown = url.searchParams.has("empty") ? [] : items;
      return res.end(page("Items", shown.length
        ? `<h1>Items</h1><ul>${shown.map((n) => `<li>${n}</li>`).join("")}</ul><a href="/items/new">New item</a>`
        : `<h1>Items</h1><p>No items yet</p><a href="/items/new">Add your first item</a>`));
    }
    if (url.pathname === "/items/new") {
      return res.end(page("New item", `<h1>New item</h1>
<form id="f" novalidate><label>Name <input id="name"></label><button>Save</button><button type="button" disabled>Send later</button><span style="display:none">Archive</span></form>
<p id="msg" role="alert"></p>
<script>
  const f = document.getElementById("f"), msg = document.getElementById("msg"), name = document.getElementById("name");
  f.onsubmit = async (e) => {
    e.preventDefault();
    const v = name.value.trim();
    if (!v) { msg.textContent = "Name is required"; return; }
    if (v.length > 40) { msg.textContent = "Name is at most 40 characters"; return; }
    msg.textContent = "Saving";
    try {
      const r = await fetch("/api/items", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: v }) });
      if (!r.ok) throw new Error("status " + r.status);
      const { id } = await r.json();
      location.href = "/items/" + id;
    } catch { msg.textContent = "Could not save. Try again"; }
  };
</script>`));
    }
    if (url.pathname === "/shows-on-retry") {
      flakyAttempts++;
      return res.end(page("Status", flakyAttempts === 1 ? "<h1>Wait</h1>" : '<h1>Ready</h1><button onclick="this.textContent = &quot;Done&quot;">Continue</button>'));
    }
    // What the browser says about itself, and a clock that has to keep running
    if (url.pathname === "/env") {
      return res.end(page("Env", `<p id="env"></p><script>
  const media = (q) => matchMedia(q).matches;
  document.getElementById("env").textContent = [Intl.DateTimeFormat().resolvedOptions().timeZone, navigator.language, media("(prefers-reduced-motion: reduce)") ? "still" : "moving", media("(prefers-color-scheme: dark)") ? "dark" : "light"].join(" ");
</script>`));
    }
    if (url.pathname === "/today") return res.end(page("Today", `<p id="d"></p><script>document.getElementById("d").textContent = "Today is " + new Date().toISOString().slice(0, 10);</script>`));
    if (url.pathname === "/later") return res.end(page("Later", `<p id="l"></p><script>setTimeout(() => { document.getElementById("l").textContent = "Revealed"; }, 300);</script>`));
    // Never answers, so the browser gives up waiting for it
    if (url.pathname === "/slow") return;
    const m = url.pathname.match(/^\/items\/(\d+)$/);
    if (m && items[m[1] - 1] !== undefined) return res.end(page("Item", `<h1>${items[m[1] - 1]}</h1>`));
    res.statusCode = 404; res.end(page("Not found", "<h1>Not found</h1>"));
  });
  return { server, items, log };
}

const base = { page: "/items/new", role: "guest", source: "generated" };
const tests = [
  { ...base, id: "happy", kind: "happy", title: "Saving a name opens the item", writes: true,
    steps: [{ goto: "/items/new" }, { fill: { label: "Name" }, value: "Fern" }, { click: { role: "button", name: "Save" } }],
    expect: [{ url: "/items/:id" }, { visible: { role: "heading", name: "Fern" } }] },
  { ...base, id: "boundary-wrong", kind: "boundary", title: "41 characters are accepted", writes: false,
    steps: [{ goto: "/items/new" }, { fill: { label: "Name" }, value: { repeat: "a", times: 41 } }, { click: { role: "button", name: "Save" } }],
    expect: [{ hidden: { text: "Name is at most 40 characters" } }] },
  { ...base, id: "invalid", kind: "invalid", title: "An empty name is rejected", writes: false,
    steps: [{ goto: "/items/new" }, { click: { role: "button", name: "Save" } }],
    expect: [{ visible: { text: "Name is required" } }, { url: "/items/new" }] },
  { ...base, id: "writes-blocked", kind: "happy", title: "Would save without the flag", writes: true,
    steps: [{ goto: "/items/new" }, { fill: { label: "Name" }, value: "Moss" }, { click: { role: "button", name: "Save" } }],
    expect: [{ url: "/items/:id" }] },
  { ...base, id: "recovery", kind: "recovery", title: "Retry after a failed save works", writes: true,
    steps: [
      { goto: "/items/new" },
      { fail: { url: "**/api/items", method: "POST", status: 500 } },
      { fill: { label: "Name" }, value: "Ivy" },
      { click: { role: "button", name: "Save" } },
      { wait: { text: "Could not save. Try again" } },
      { unfail: "**/api/items" },
      { click: { role: "button", name: "Save" } },
    ],
    expect: [{ url: "/items/:id" }, { visible: { role: "heading", name: "Ivy" } }] },
  { ...base, id: "missing-target", kind: "failure", title: "Clicks a button that is not there", writes: false,
    steps: [{ goto: "/items/new" }, { click: { role: "button", name: "Publish" } }],
    expect: [{ visible: { text: "Published" } }] },
  { ...base, id: "greyed-out", kind: "custom", title: "Sends later", writes: false,
    steps: [{ goto: "/items/new" }, { click: { role: "button", name: "Send later" } }], expect: [] },
  { ...base, id: "hidden-target", kind: "custom", title: "Archives", writes: false,
    steps: [{ goto: "/items/new" }, { click: { text: "Archive" } }], expect: [] },
  { ...base, page: "/slow", id: "slow", kind: "happy", title: "The slow page opens", writes: false,
    steps: [{ goto: "/slow" }], expect: [] },
  { ...base, page: "/items", id: "too-few", kind: "boundary", title: "The list shows nine items", writes: false,
    steps: [{ goto: "/items" }], expect: [{ count: { role: "listitem" }, min: 9 }] },
  { ...base, page: "/items", id: "list-count", kind: "boundary", title: "The list shows every saved item", writes: false,
    steps: [{ goto: "/items" }],
    expect: [{ count: { role: "listitem" }, min: 2 }, { enabled: { role: "link", name: "New item" } }] },
];

test("tests run in a browser and come back passed, failed or not run", async (t) => {
  const { server, items, log } = fixtureApp();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const out = await mkdtemp(join(tmpdir(), "flow-run-"));
  t.after(async () => { server.closeAllConnections(); server.close(); await rm(out, { recursive: true, force: true }); });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  // Without the flag, writes are refused and never reach the app
  const first = await runTests({ baseUrl, tests: tests.filter((s) => s.id === "writes-blocked"), roles: [{ name: "guest" }], out, allowWrites: false });
  assert.deepEqual(first.map((r) => [r.id, r.status, r.reason, r.notRun]), [["writes-blocked", "not-run", "Didn't run: it saves data, and saving was off", "writes"]]);
  assert.deepEqual(first[0].steps.map((s) => s.screenshot), [null, null, null]);
  assert.equal(first[0].clip, null);
  assert.equal(log.length, 0);

  const results = await runTests({ baseUrl, tests: tests.filter((s) => s.id !== "writes-blocked"), roles: [{ name: "guest" }], out, allowWrites: true, stepMs: 1500, expectMs: 1000, retry: false });
  const by = Object.fromEntries(results.map((r) => [r.id, r]));
  assert.deepEqual(results.map((r) => r.id), ["happy", "boundary-wrong", "invalid", "recovery", "missing-target", "greyed-out", "hidden-target", "slow", "too-few", "list-count"], "results keep test order");

  assert.equal(by.happy.status, "passed", JSON.stringify(by.happy));
  assert.deepEqual(by.happy.steps.map((s) => s.text), ["Go to /items/new", "Fill Name with “Fern”", "Click Save"]);
  for (const s of by.happy.steps) await stat(join(out, s.screenshot));
  assert.ok(by.happy.expect.every((e) => e.held));
  assert.deepEqual(by.happy.visits.map((v) => v.path), ["/items/new", "/items/1"]);
  assert.ok(by.happy.visits.every((v) => Number.isInteger(v.at) && v.at >= 0));

  assert.equal(by.invalid.status, "passed", JSON.stringify(by.invalid));

  assert.equal(by["boundary-wrong"].status, "failed");
  assert.equal(by["boundary-wrong"].steps[1].text, "Fill Name with 41 × “a”");
  assert.equal(by["boundary-wrong"].broken.expect, "The text “Name is at most 40 characters” isn't shown");
  // What broke reads as a plain sentence; the raw error is kept beside it
  assert.equal(by["boundary-wrong"].broken.saw, "The text “Name is at most 40 characters” never went away");
  assert.equal(by["boundary-wrong"].broken.raw, "Still visible");

  assert.equal(by.recovery.status, "passed", JSON.stringify(by.recovery));
  assert.equal(by.recovery.steps[1].text, "Make POST **/api/items fail with 500");
  assert.deepEqual(items, ["Fern", "Ivy"], "the failed save never reached the server; the retry did");

  assert.equal(by["missing-target"].status, "failed");
  assert.equal(by["missing-target"].broken.step, 2);
  assert.equal(by["missing-target"].broken.saw, "Couldn't find the “Publish” button after 1.5 s");
  assert.match(by["missing-target"].broken.raw, /Timeout 1500ms exceeded/);
  assert.equal(by["greyed-out"].broken.saw, "The “Send later” button was there but greyed out");
  assert.equal(by["hidden-target"].broken.saw, "The text “Archive” is on the page but hidden");
  assert.equal(by.slow.broken.saw, "/slow took longer than 1.5 s to load");
  assert.equal(by["too-few"].broken.saw, "Found 2 list items, expected at least 9");
  assert.equal(by["missing-target"].expect[0].held, null, "expectations after a broken step were never checked");

  assert.equal(by["list-count"].status, "passed", JSON.stringify(by["list-count"]));

  const sources = [];
  for (const result of results) {
    assert.ok(result.clip, result.clipError ?? `${result.id} has a clip`);
    assert.equal(result.clip.video, `clips/guest-${result.id}.webm`);
    assert.equal(result.clip.captions, `clips/guest-${result.id}.vtt`);
    assert.equal(result.clip.poster, result.steps.map((st) => st.screenshot).filter(Boolean).at(-1) ?? null);
    for (const entry of [...result.steps, ...result.expect].filter((entry) => entry.at !== undefined)) {
      assert.ok(Number.isInteger(entry.at) && entry.at >= 0);
      assert.ok(Number.isInteger(entry.ms) && entry.ms > 0);
    }
    const vtt = await readFile(join(out, result.clip.captions), "utf8");
    assert.ok(vtt.startsWith("WEBVTT\n\n"));
    assert.equal([...vtt.matchAll(/ --> /g)].length, result.steps.length + result.expect.length);
    sources.push(result.clip.video);
  }
  const fixture = join(out, "check-videos.html");
  await writeFile(fixture, '<!doctype html><meta charset="utf-8">');
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const replay = await browser.newPage();
  await replay.goto(pathToFileURL(fixture).href);
  const videoResults = await replay.evaluate(async (sources) => {
    return Promise.all(sources.map(async (source) => {
      const video = document.createElement("video");
      video.muted = true;
      video.src = source;
      document.body.append(video);
      await video.play();
      video.pause();
      return { width: video.videoWidth, height: video.videoHeight, duration: video.duration };
    }));
  }, sources);
  for (const data of videoResults) {
    assert.equal(data.width, 1280);
    assert.equal(data.height, 800);
    assert.ok(Number.isFinite(data.duration) && data.duration > 0);
  }
});

test("a test against an app that isn't running says so", async (t) => {
  const out = await mkdtemp(join(tmpdir(), "flow-run-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  // A port that was free a moment ago, now closed
  const probe = createServer();
  await new Promise((r) => probe.listen(0, "127.0.0.1", r));
  const port = probe.address().port;
  await new Promise((r) => probe.close(r));
  const [r] = await runTests({ baseUrl: `http://127.0.0.1:${port}`, tests: [{ ...base, id: "down", kind: "happy", title: "Opens", writes: false, steps: [{ goto: "/items" }], expect: [] }], roles: [{ name: "guest" }], out, stepMs: 2000, retry: false });
  assert.equal(r.broken.saw, `The app wasn't running at http://127.0.0.1:${port}/items`);
  assert.match(r.broken.raw, /net::ERR_CONNECTION_REFUSED/);
});


test("a selected test retries once, saves only its passing attempt and keeps the pace", async (t) => {
  const { server, log } = fixtureApp();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const out = await mkdtemp(join(tmpdir(), "flow-run-"));
  t.after(async () => { server.closeAllConnections(); server.close(); await rm(out, { recursive: true, force: true }); });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const flaky = {
    ...base, id: "retry", page: "/shows-on-retry", title: "Opens after a refresh",
    steps: [{ goto: "/shows-on-retry" }, { click: { role: "button", name: "Continue" } }],
    expect: [{ visible: { text: "Done" } }],
  };
  const progress = [];
  const [skipped, result] = await runTests({
    baseUrl, tests: [tests[0], flaky], out, only: "SHOWS-ON", pace: 125, stepMs: 750, expectMs: 250,
    progress: (...args) => progress.push(args),
  });
  assert.deepEqual(progress, [[0, 1], [1, 1]]);
  assert.equal(skipped.notRun, "only");
  assert.equal(skipped.clip, null);
  assert.equal(result.status, "passed", JSON.stringify(result));
  assert.equal(result.flaky, true);
  assert.equal(result.broken, null);
  assert.ok(result.expect[0].held);
  assert.ok(result.steps[1].ms >= 260, "the click includes the requested pause");
  assert.equal(log.filter((line) => line === "GET /shows-on-retry").length, 2);
  assert.deepEqual((await readdir(join(out, "clips"))).sort(), ["guest-retry.vtt", "guest-retry.webm"]);
  assert.ok(!(await readdir(out)).some((name) => name.startsWith(".recording-")));
  const vtt = await readFile(join(out, result.clip.captions), "utf8");
  assert.doesNotMatch(vtt, /Didn't run/);
});

const saveAs = (name) => [{ goto: "/items/new" }, { fill: { label: "Name" }, value: name }, { click: { role: "button", name: "Save" } }];
const posts = (log) => log.filter((line) => line === "POST /api/items").length;

async function serve(t) {
  const app = fixtureApp();
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  const out = await mkdtemp(join(tmpdir(), "flow-run-"));
  t.after(async () => { app.server.closeAllConnections(); app.server.close(); await rm(out, { recursive: true, force: true }); });
  return { ...app, out, baseUrl: `http://127.0.0.1:${app.server.address().port}` };
}

test("a test not marked as saving data can't save; fail steps and listed reads still go through", async (t) => {
  const { log, items, out, baseUrl } = await serve(t);
  const run = (list, settings) => runTests({ baseUrl, tests: list, roles: [{ name: "guest" }], out, allowWrites: true, stepMs: 1500, expectMs: 1000, retry: false, settings });
  const [guarded, faked, saved, unfaked] = await run([
    // The app shows its own error when the save is dropped, so only the guard fails it
    { ...base, id: "guarded", kind: "happy", title: "Saves without saying so", writes: false,
      steps: saveAs("Moss"), expect: [{ visible: { text: "Could not save. Try again" } }] },
    { ...base, id: "faked", kind: "failure", title: "A failed save says so", writes: false,
      steps: [{ fail: { url: "**/api/items", method: "POST", status: 500 } }, ...saveAs("Fake")], expect: [{ visible: { text: "Could not save. Try again" } }] },
    { ...base, id: "saved", kind: "happy", title: "Saves", writes: true, steps: saveAs("Fern"), expect: [{ url: "/items/:id" }] },
    // unfail hands the request back to the guard, not to the app
    { ...base, id: "unfaked", kind: "recovery", title: "Saves after a failure", writes: false,
      steps: [{ fail: { url: "**/api/items", method: "POST", status: 500 } }, ...saveAs("Twice"), { wait: { text: "Could not save. Try again" } }, { unfail: "**/api/items" }, { click: { role: "button", name: "Save" } }],
      expect: [{ url: "/items/new" }] },
  ]);
  assert.equal(guarded.status, "failed");
  assert.deepEqual(guarded.broken, { step: null, expect: null, saw: "Tried to save data (POST /api/items), but this test isn't marked as saving data", raw: "blocked write: POST /api/items" });
  assert.ok(guarded.expect[0].held, "the steps and checks still ran");
  assert.equal(faked.status, "passed", JSON.stringify(faked.broken));
  assert.equal(saved.status, "passed", JSON.stringify(saved.broken));
  assert.equal(unfaked.broken?.raw, "blocked write: POST /api/items");
  assert.deepEqual(items, ["Fern"], "only the test marked as saving reached the app");
  assert.equal(posts(log), 1);

  // A check that waited for the save also fails, but the stopped save is the cause
  const [both] = await run([{ ...base, id: "both", kind: "happy", title: "Saves and moves on", writes: false, steps: saveAs("Ivy"), expect: [{ visible: { role: "heading", name: "Ivy" } }] }]);
  assert.equal(both.expect[0].held, false);
  assert.match(both.broken.saw, /^Tried to save data \(POST \/api\/items\)/);

  const [read] = await run([{ ...base, id: "read", kind: "happy", title: "Searches through POST", writes: false, steps: saveAs("Reed"), expect: [{ url: "/items/:id" }] }], { reads: ["POST /api/*"] });
  assert.equal(read.status, "passed", JSON.stringify(read.broken));
  assert.deepEqual(items, ["Fern", "Reed"]);
});

test("the data is reset before the tests and after every attempt of a test that saves; a failing reset stops the run", async (t) => {
  const { log, out, baseUrl } = await serve(t);
  const resets = [];
  const reset = async () => { resets.push(log.length); };
  const results = await runTests({
    baseUrl, out, allowWrites: true, stepMs: 1500, expectMs: 500, reset, roles: [{ name: "guest" }],
    tests: [
      { ...base, page: "/items", id: "look", kind: "happy", title: "Lists", writes: false, steps: [{ goto: "/items" }], expect: [{ visible: { role: "heading", name: "Items" } }] },
      { ...base, id: "save", kind: "happy", title: "Saves", writes: true, steps: saveAs("Fern"), expect: [{ url: "/items/:id" }] },
      { ...base, id: "save-wrong", kind: "happy", title: "Saves twice", writes: true, steps: saveAs("Ivy"), expect: [{ visible: { text: "Never shown" } }] },
    ],
  });
  assert.deepEqual(results.map((r) => r.status), ["passed", "passed", "failed"]);
  assert.equal(resets.length, 4, "before the run, after the save, after both attempts of the failing save");
  assert.equal(resets[0], 0, "before anything reached the app");
  assert.ok(resets.every((n, i) => i === 0 || n > resets[i - 1]), `each after a test's requests: ${resets}`);
  assert.equal(posts(log), 3);

  let calls = 0;
  const failing = async () => { if (++calls === 2) throw new Error("db:reset exited 1"); };
  const before = log.length;
  await assert.rejects(runTests({
    baseUrl, out, allowWrites: true, stepMs: 1500, expectMs: 500, reset: failing, roles: [{ name: "guest" }],
    tests: [
      { ...base, id: "save", kind: "happy", title: "Saves", writes: true, steps: saveAs("Oak"), expect: [{ url: "/items/:id" }] },
      { ...base, page: "/items", id: "look", kind: "happy", title: "Lists", writes: false, steps: [{ goto: "/items?after" }], expect: [] },
    ],
  }), /db:reset exited 1/);
  assert.ok(!log.slice(before).includes("GET /items?after"), "the run stopped before the next test");
});

test("the browser is pinned: UTC, en-US, light, no motion; settings change the zone, language and clock", async (t) => {
  const { out, baseUrl } = await serve(t);
  const run = (list, settings) => runTests({ baseUrl, tests: list, roles: [{ name: "guest" }], out, stepMs: 3000, expectMs: 2000, retry: false, settings });
  const shows = (id, path, text, steps = [{ goto: path }]) => ({ ...base, page: path, id, kind: "happy", title: id, writes: false, steps, expect: [{ visible: { text } }] });
  const [pinned] = await run([shows("env", "/env", "UTC en-US still light")]);
  assert.equal(pinned.status, "passed", JSON.stringify(pinned.broken));
  const set = await run([
    shows("env-set", "/env", "Asia/Jakarta id-ID still light"),
    shows("today", "/today", "Today is 2030-05-17"),
    // The clock starts at `now` and keeps running, so the app's timers fire
    shows("later", "/later", "Revealed", [{ goto: "/later" }, { wait: { text: "Revealed" } }]),
  ], { timezone: "Asia/Jakarta", locale: "id-ID", now: "2030-05-17T12:00:00Z" });
  for (const r of set) assert.equal(r.status, "passed", `${r.id}: ${JSON.stringify(r.broken)}`);
});

test("the writes guard covers an API on another local port", async (t) => {
  const hits = [];
  const api = createServer((req, res) => { hits.push(req.method); res.writeHead(201, { "access-control-allow-origin": "*" }).end("{}"); });
  await new Promise((r) => api.listen(0, "127.0.0.1", r));
  const web = createServer((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><button onclick="fetch('http://localhost:${api.address().port}/api/notes', { method: 'POST' }).then(() => this.textContent = 'Sent', () => this.textContent = 'Not sent')">Send</button>`));
  await new Promise((r) => web.listen(0, "127.0.0.1", r));
  const out = await mkdtemp(join(tmpdir(), "flow-api-"));
  t.after(async () => { for (const s of [api, web]) { s.closeAllConnections(); s.close(); } await rm(out, { recursive: true, force: true }); });
  const [r] = await runTests({ baseUrl: `http://127.0.0.1:${web.address().port}`, out, roles: [{ name: "guest" }], retry: false, stepMs: 1500, expectMs: 1000,
    tests: [{ id: "send", page: "/", role: "guest", kind: "happy", title: "Sends", writes: false, steps: [{ goto: "/" }, { click: { role: "button", name: "Send" } }], expect: [{ visible: { text: "Not sent" } }] }] });
  assert.equal(r.broken?.raw, "blocked write: POST /api/notes");
  assert.deepEqual(hits, [], "the API never heard of it");
});

test("each test keeps the problems its page reported, once each, without what it asked for", async (t) => {
  const closed = createServer();
  await new Promise((r) => closed.listen(0, "127.0.0.1", r));
  const deadPort = closed.address().port;
  await new Promise((r) => closed.close(r));
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://x").pathname;
    if (path === "/api/missing") return res.writeHead(404).end("no");
    if (path === "/api/broken") return res.writeHead(500).end("no");
    if (path.startsWith("/api/")) return res.writeHead(200, { "content-type": "application/json" }).end("{}");
    res.setHeader("content-type", "text/html");
    res.end(`<!doctype html><title>Noisy</title><h1>Noisy</h1><button id="b">Throw</button><script>
      fetch("/api/missing"); fetch("/api/broken"); fetch("/api/faked");
      fetch("/api/save", { method: "POST", body: "{}" }).catch(() => {});
      fetch("http://127.0.0.1:${deadPort}/api/gone").catch(() => {});
      console.error("Boom 1 at " + location.origin + "/x"); console.error("Boom 2 at " + location.origin + "/x");
      b.onclick = () => { throw new Error("Price is undefined"); };
    </script>`);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  const baseUrl = `http://127.0.0.1:${server.address().port}/`;
  const out = await mkdtemp(join(tmpdir(), "vibegarden-problems-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const [result] = await runTests({ baseUrl, out, retry: false, tests: [{
    id: "noisy", page: "/", role: "guest", kind: "custom", label: "Noisy", title: "Noisy page", writes: false,
    steps: [{ fail: { url: "**/api/faked", status: 500 } }, { goto: "/" }, { wait: 300 }, { click: { role: "button", name: "Throw" } }, { wait: 200 }],
    expect: [{ visible: { text: "Noisy" } }],
  }] });
  // The guarded save still makes the test Broken, as before
  assert.equal(result.status, "failed");
  assert.match(result.broken.saw, /Tried to save data \(POST \/api\/save\)/);
  const seen = result.problems.map(({ at, ...p }) => (assert.ok(Number.isFinite(at)), p)).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  assert.deepEqual(seen, [
    { kind: "console", text: `Boom 1 at ${baseUrl}x`, count: 2 },
    { kind: "error", text: "Price is undefined", count: 1 },
    { kind: "request", method: "GET", host: `127.0.0.1:${deadPort}`, path: "/api/gone", status: 0, count: 1 },
    { kind: "request", method: "GET", host: new URL(baseUrl).host, path: "/api/broken", status: 500, count: 1 },
    { kind: "request", method: "GET", host: new URL(baseUrl).host, path: "/api/missing", status: 404, count: 1 },
  ]);
});

test("a host in settings.writeHosts is guarded like a local one; a host it doesn't list is named", async (t) => {
  // *.localhost reaches this server without DNS but isn't a local address to
  // the guard, so it stands in for a hosted backend such as Supabase
  const log = [];
  const server = createServer((req, res) => {
    log.push(`${req.method} ${req.headers.host.split(":")[0]} ${new URL(req.url, "http://x").pathname}`);
    if (req.method !== "GET") return res.writeHead(200, { "access-control-allow-origin": "*" }).end("{}");
    res.setHeader("content-type", "text/html");
    res.end(`<!doctype html><title>Hosted</title><h1>Hosted</h1>
      <button id="save">Save project</button><button id="note">Save note</button><button id="refresh">Refresh session</button><p id="msg"></p>
      <script>
        const port = location.port, send = (host, path) => fetch("http://" + host + ":" + port + path, { method: "POST", mode: "no-cors", body: "{}" }).then(() => msg.textContent = "Sent", () => msg.textContent = "Not sent");
        save.onclick = () => send("api.localhost", "/rest/v1/projects");
        note.onclick = () => send("other.localhost", "/rest/v1/notes");
        refresh.onclick = () => send("api.localhost", "/auth/v1/token");
      </script>`);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  const baseUrl = `http://127.0.0.1:${server.address().port}/`;
  const out = await mkdtemp(join(tmpdir(), "vibegarden-hosted-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const test_ = (id, button, writes = false) => ({ id, page: "/", role: "guest", kind: "custom", label: id, title: id, writes,
    steps: [{ goto: "/" }, { click: { role: "button", name: button } }, { wait: { text: button === "Save note" || button === "Refresh session" ? "Sent" : "Not sent" } }], expect: [{ visible: { text: "Hosted" } }] });
  const [hosted, saving, read, elsewhere] = await runTests({ baseUrl, out, retry: false, allowWrites: true, stepMs: 3000,
    settings: { writeHosts: ["API.localhost"], reads: ["POST /auth/v1/token"] },
    tests: [test_("hosted", "Save project"), test_("saving", "Save project", true), test_("read", "Refresh session"), test_("elsewhere", "Save note")] });

  assert.equal(hosted.status, "failed");
  assert.deepEqual(hosted.broken, { step: null, expect: null, saw: "Tried to save data (POST /rest/v1/projects on api.localhost), but this test isn't marked as saving data", raw: "blocked write: POST /rest/v1/projects on api.localhost" });
  // Marked as saving and with saving on, a hosted save is still never sent
  assert.equal(saving.status, "not-run");
  assert.equal(saving.notRun, "hosted-save");
  assert.equal(saving.reason, "Didn't run to the end: it saves to api.localhost, and tests only save on this computer");
  assert.equal(read.status, "passed", JSON.stringify(read.broken));
  assert.equal(elsewhere.status, "passed", JSON.stringify(elsewhere.broken));
  assert.deepEqual(elsewhere.uncovered, ["other.localhost"]);
  assert.deepEqual([hosted, saving, read].map((r) => r.uncovered), [[], [], []]);
  assert.deepEqual(log.filter((l) => !l.startsWith("GET")), ["POST api.localhost /auth/v1/token", "POST other.localhost /rest/v1/notes"], "no save ever reached the listed host");
});

test("a clip's clock starts with its steps, however long the first page takes", async (t) => {
  // /slow takes 1.5 s to answer; a click then turns it red
  const server = createServer((req, res) => {
    setTimeout(() => res.writeHead(200, { "content-type": "text/html" }).end('<!doctype html><title>Slow</title><body style="margin:0;background:#fff"><button onclick="document.body.style.background=\'rgb(255,0,0)\'">Paint</button></body>'), req.url === "/slow" ? 1500 : 0);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const out = await mkdtemp(join(tmpdir(), "flow-run-"));
  t.after(async () => { server.closeAllConnections(); server.close(); await rm(out, { recursive: true, force: true }); });
  // It runs second: a browser's first page can get a frame before anything
  // paints, and the pages after it don't
  const shape = { role: "guest", source: "generated", kind: "happy", writes: false, expect: [] };
  const [, result] = await runTests({
    baseUrl: `http://127.0.0.1:${server.address().port}`, out, roles: [{ name: "guest" }], retry: false,
    tests: [
      { ...shape, page: "/fast", id: "fast-start", title: "Opens", steps: [{ goto: "/fast" }] },
      { ...shape, page: "/slow", id: "slow-start", title: "Paints", steps: [{ goto: "/slow" }, { click: { role: "button", name: "Paint" } }] },
    ],
  });
  assert.equal(result.status, "passed");
  const click = result.steps[1];
  assert.ok(click.at >= 1500, "the click came after the slow page");
  // The clip at the click's own times: not red just before it, red just after
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const seen = await page.evaluate(async ({ data, times }) => {
    const video = document.createElement("video");
    video.muted = true;
    video.src = URL.createObjectURL(await (await fetch(`data:video/webm;base64,${data}`)).blob());
    await new Promise((r) => video.addEventListener("loadeddata", r, { once: true }));
    const canvas = document.createElement("canvas"), g = canvas.getContext("2d", { willReadFrequently: true });
    canvas.width = canvas.height = 4;
    const red = [];
    for (const time of times) {
      video.currentTime = Math.min(time, video.duration);
      await new Promise((r) => video.addEventListener("seeked", r, { once: true }));
      g.drawImage(video, video.videoWidth / 2, video.videoHeight / 2, 4, 4, 0, 0, 4, 4);
      const [r, gr] = g.getImageData(2, 2, 1, 1).data;
      red.push(r > 180 && gr < 90);
    }
    return { duration: video.duration, red };
  }, { data: (await readFile(join(out, result.clip.video))).toString("base64"), times: [(click.at - 400) / 1000, (click.at + click.ms + 400) / 1000] });
  assert.ok(seen.duration * 1000 >= click.at + click.ms, `the clip (${seen.duration} s) is as long as its steps (${click.at + click.ms} ms)`);
  assert.deepEqual(seen.red, [false, true], "the picture turns red at the click's time in the clip");
});
