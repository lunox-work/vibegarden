// Working on Vibegarden: the garden's timeline, a reset that grows it again
// from nothing, and the Dev panel: what it resets and what it shows
import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { launchBrowser } from "../src/browser.mjs";
import { existsSync } from "node:fs";
import { chmod, mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createGarden } from "../src/garden.mjs";
import { createHost } from "../src/host/core.mjs";
import { createDevTools, removable } from "../src/host/dev-tools.mjs";
import { devToolsOn } from "../src/host/dev.mjs";
import { PICTURES_FILE, takePictures } from "../src/pictures.mjs";
import { forgetSignins } from "../src/signin.mjs";
import { SIGNIN_LOG } from "../src/signin-report.mjs";
import { NO_LOG, createWorkLog } from "../src/work-log.mjs";
import { removeFolder } from "./fixtures/folder.mjs";
import { oldShape } from "./fixtures/old-shape.mjs";

// asks: the paths whose picture asks a visitor to sign in in the page's place
function fakeBrowser(calls, asks = []) {
  return async ({ targets, out, onPicture, onProgress }) => {
    calls.push(targets.map((t) => t.path));
    await mkdir(join(out, "shots"), { recursive: true });
    onProgress(0, targets.length, "pages");
    for (const [i, t] of targets.entries()) {
      const shot = `shots/live-${t.role}-${i}-${Date.now()}-desktop.png`;
      await writeFile(join(out, shot), "png");
      onPicture({ role: t.role, path: t.path, status: "captured", at: new Date().toISOString(), url: `http://localhost${t.url}`, screenshot: shot, heading: null, summary: "", profiles: { desktop: shot }, outcomes: { desktop: { status: "captured" } }, ...(t.role === "guest" && asks.includes(t.path) ? { asks: true, screen: "form" } : {}) });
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
// Each test removes root itself, once its gardens are closed (removeFolder)
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-dev-"));
  const files = {
    "package.json": JSON.stringify({ scripts: { dev: "vite" }, dependencies: { "react-router-dom": "6", vite: "5" } }),
    "src/App.tsx": 'import { Routes, Route } from "react-router-dom";\nimport A from "./pages/A";\nimport B from "./pages/B";\nexport const App = () => (<Routes>\n  <Route path="/" element={<A />} />\n  <Route path="/pricing" element={<B />} />\n</Routes>);\n',
    "src/pages/A.tsx": "export default function A() { return null; }\n",
    "src/pages/B.tsx": "export default function B() { return null; }\n",
  };
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, "app", path, ".."), { recursive: true });
    await writeFile(join(root, "app", path), content);
  }
  // The output folder sits directly in a stand-in for ~/.vibegarden
  return { root, repo: join(root, "app"), out: join(root, "home", "app") };
}
// Nothing running: the picture pass, and the history built after the tree
const settle = async (g) => {
  for (let i = 0; i < 200 && !g.picturing; i++) await new Promise((r) => setTimeout(r, 5));
  await g.picturing;
  await g.historyDone();
};
const ids = (tl) => tl.steps.map((s) => s.id);

test("the garden's timeline: each stage timed, the tree as a moment, then the pictures", async (t) => {
  const { root, repo, out } = await fixture();
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, takePictures: fakeBrowser([]), throttleMs: 0 });
  t.after(() => g.close());
  t.after(() => removeFolder(root));
  await g.start();
  await settle(g);
  const tl = g.timeline;
  for (const id of ["saved-pictures", "routes", "git", "settings", "tree", "app", "browser", "desktop", "pictures-done"]) assert.ok(ids(tl).includes(id), `has ${id}`);
  assert.ok(ids(tl).indexOf("routes") < ids(tl).indexOf("tree") && ids(tl).indexOf("tree") < ids(tl).indexOf("desktop"));
  for (const s of tl.steps) assert.ok(s.end !== null && s.end >= s.start, `${s.id} ended`);
  assert.equal(tl.steps.find((s) => s.id === "routes").detail, "2 pages · 3 files");
  assert.match(tl.steps.find((s) => s.id === "desktop").detail, /^2 of 2 · [\d.]+ s each · slowest \/\S* [\d.]+ s$/);
});

test("a log of work: phases one after another, rows under a row, totals, and the oldest finished let go", () => {
  const log = createWorkLog({ max: 2 });
  const row = log.row("version", { detail: "a change" });
  row.phase("starting", "app");
  row.phase("its pages", "rows");
  const page = row.row("guest /");
  page.phase("going quiet", "wait");
  page.note("still loading /api");
  assert.equal(row.ran, true);
  assert.equal(row.deep, false);
  row.done("1 page kept");
  row.done("said twice");
  let view = log.view();
  assert.deepEqual(view.rows[0].phases.map((p) => [p.name, p.kind, p.end !== null]), [["starting", "app", true], ["its pages", "rows", true]]);
  assert.equal(view.rows[0].detail, "1 page kept");
  assert.equal(view.rows[0].rows[0].detail, "stopped", "what was open under it stopped with it");
  assert.equal(view.rows[0].rows[0].phases[0].note, "still loading /api");
  assert.deepEqual(view.totals.map((t) => t.name).sort(), ["going quiet", "starting"], "what its rows spent is counted once");
  const open = log.row("open");
  log.row("another").done(null, "warn");
  view = log.view();
  assert.deepEqual([view.dropped, view.rows.map((r) => r.label)], [1, ["open", "another"]]);
  assert.equal(view.rows[1].state, "warn");
  log.clear();
  assert.deepEqual(log.view().rows.map((r) => r.label), ["open"], "what is under way stays");
  open.discard();
  assert.deepEqual(log.view().rows, []);
  // Nobody listening: the same calls keep nothing
  NO_LOG.row("x").row("y").phase("z");
  assert.equal(NO_LOG.view(), null);
});

test("each page of a picture pass says what took its time, for the panel alone", async (t) => {
  const { root, repo, out } = await fixture();
  const page = (script = "") => `<!doctype html><h1>Page</h1><script>${script}</script>`;
  const server = createServer((req, res) => {
    if (req.url === "/never") return;
    res.writeHead(200, { "content-type": "text/html" });
    res.end(req.url === "/pricing" ? page('fetch("/never?token=secret".split("?")[0])') : page());
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const g = createGarden({ repo, out, appUrl: `http://127.0.0.1:${server.address().port}`, pictures: true, takePictures, throttleMs: 0, timings: true });
  t.after(() => { server.closeAllConnections(); server.close(); });
  t.after(() => g.close());
  t.after(() => removeFolder(root));
  await g.start();
  await settle(g);
  const tl = g.timeline, step = tl.steps.find((s) => s.id === "desktop");
  assert.equal(step.log, undefined, "the snapshots carry the steps alone");
  const { run, steps } = g.timelineRows;
  assert.equal(run, tl.run);
  const pricing = steps[step.n].rows.find((r) => r.label === "guest /pricing");
  assert.ok(pricing.start >= step.start && pricing.end <= step.end, "on the timeline's own scale");
  for (const name of ["opening", "going quiet", "taking the picture", "onto the tree"]) assert.ok(pricing.phases.some((p) => p.name === name), `has ${name}`);
  assert.match(pricing.phases.find((p) => p.name === "going quiet").note, /^never went quiet in 2 s: still loading \/never$/);
  assert.ok(steps[tl.steps.find((s) => s.id === "history").n].rows.length, "the history says its parts too");
});

test("an app that doesn't answer is one step, however often it is asked", async (t) => {
  const { root, repo, out } = await fixture();
  const url = await appServer(t), dead = url.replace(/\d+$/, "1");
  const g = createGarden({ repo, out, appUrl: dead, pictures: true, takePictures: fakeBrowser([]), throttleMs: 0, pictureRetryMs: 10, timings: true });
  t.after(() => g.close());
  t.after(() => removeFolder(root));
  await g.start();
  const asked = () => g.timeline.steps.filter((s) => s.id === "app");
  for (let i = 0; i < 400 && !/asked [2-9]/.test(asked()[0]?.detail ?? ""); i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(asked().length, 1);
  assert.equal(asked()[0].end, null);
  assert.match(asked()[0].detail, /^not answering at .* asked \d+ times/);
});

test("a reset grows the garden from nothing on a new timeline; the clean step runs with nothing else running", async (t) => {
  const { root, repo, out } = await fixture();
  const calls = [];
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, takePictures: fakeBrowser(calls), throttleMs: 0, timings: true });
  t.after(() => g.close());
  t.after(() => removeFolder(root));
  await g.start();
  await settle(g);
  const first = g.timeline.run;
  const seen = [];
  g.subscribe((s) => seen.push({ graph: !!s.graph, stage: s.stage }));
  let cleanedWhile = null;
  await g.reset({ kind: "all", clean: async (step) => { const s = step("clear", "Removing"); cleanedWhile = g.picturing; await rm(out, { recursive: true, force: true }); s.done("gone"); } });
  await settle(g);
  assert.equal(cleanedWhile, null, "no picture pass while cleaning");
  const tl = g.timeline;
  assert.notEqual(tl.run, first);
  assert.equal(tl.kind, "all");
  assert.equal(ids(tl)[0], "clear");
  assert.ok(seen.some((s) => !s.graph && s.stage === "Reading the code…"), "an empty snapshot while the code is read again");
  assert.deepEqual(calls, [["/", "/pricing"], ["/", "/pricing"]], "every page pictured again");
  assert.ok(existsSync(join(out, PICTURES_FILE)));
  assert.equal(oldShape(g.graph).nodes.filter((n) => n.type === "page" && n.status === "observed").length, 2);
});

// What was saved before a reset, by what it is: each a file of its own
const SAVED = {
  prompts: "changes/sessions/s.json", visual: "compare/captures/v.json", answers: "behavior/runs/r.json", kept: "behavior/kept/k.json", addresses: "addresses.json",
};
async function save(out) {
  for (const file of Object.values(SAVED)) { await mkdir(join(out, file, ".."), { recursive: true }); await writeFile(join(out, file), "{}"); }
}
const left = (out) => Object.keys(SAVED).filter((name) => existsSync(join(out, SAVED[name])));

test("each reset in the Dev panel removes its own part, and what can't be made again goes with all alone", async (t) => {
  const { root, repo, out } = await fixture();
  const calls = [];
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, takePictures: fakeBrowser(calls), throttleMs: 0 });
  t.after(() => g.close());
  t.after(() => removeFolder(root));
  await g.start();
  await settle(g);
  const tools = createDevTools({ garden: g, out, outRoot: join(out, "..") });
  const ask = (action, method = "POST", token = tools.token) => tools.respond({ method, action, header: () => token });
  assert.equal((await ask("all", "POST", "wrong")).status, 403);
  assert.equal((await ask("state", "GET")).body.output.pictures, 2);
  for (const gone of ["zero", "restart", "pictures", "lab", "constructor"]) assert.equal((await ask(gone)).status, 405, gone);

  // The tree: its pictures, and the pages read and taken again
  await save(out);
  const { run } = g.timeline;
  assert.deepEqual(await ask("tree"), { status: 200, body: { ok: true } });
  await settle(g);
  assert.notEqual(g.timeline.run, run);
  assert.equal(g.timeline.kind, "tree");
  assert.match(g.timeline.steps.find((s) => s.id === "clear").detail, /^2 pictures and pictures\.json$/);
  assert.equal(calls.length, 2);
  assert.equal((await readdir(join(out, "shots"))).length, 2, "the old pictures went");
  assert.deepEqual(left(out), Object.keys(SAVED));

  // The history, visual and logic: the tree isn't touched
  const tree = g.timeline.run, pictures = await readFile(join(out, PICTURES_FILE), "utf8");
  assert.deepEqual(await ask("history"), { status: 200, body: { ok: true, message: "Removed 2 files, 0 KB." } });
  assert.deepEqual(left(out), ["prompts", "kept", "addresses"]);
  assert.equal(g.timeline.run, tree);
  assert.equal(await readFile(join(out, PICTURES_FILE), "utf8"), pictures);

  // All of it
  await save(out);
  assert.deepEqual(await ask("all"), { status: 200, body: { ok: true } });
  await settle(g);
  assert.equal(g.timeline.kind, "all");
  assert.match(g.timeline.steps.find((s) => s.id === "clear").detail, /^\d+ files, /);
  assert.deepEqual(left(out), []);

  assert.match(removable("/somewhere/else", join(out, "..")), /Won't remove/);
  assert.match(removable(join(out, "..", ".sessions"), join(out, "..")), /Won't remove/);
  assert.equal(removable(out, join(out, "..")), null);
  // The real root: a temporary folder is refused, whatever is reset
  const real = createDevTools({ garden: g, out });
  for (const action of ["all", "tree", "history"]) assert.equal((await real.respond({ method: "POST", action, header: () => real.token })).status, 400);
});

// The app with two commits, so there is a history of changes
async function withHistory() {
  const f = await fixture(), git = (...args) => execFileSync("git", ["-C", f.repo, "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { stdio: "ignore" });
  git("init", "-q"); git("add", "."); git("commit", "-qm", "Start");
  await writeFile(join(f.repo, "src/pages/B.tsx"), "export default function B() { return 1; }\n");
  git("add", "."); git("commit", "-qm", "Change pricing");
  return f;
}
async function served(t, host) {
  const server = createServer((req, res) => { if (!host.handleNode(req, res)) res.writeHead(404).end(); });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { host.close(); server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}/vibegarden/`;
}
const env = (t, values) => {
  for (const [key, value] of Object.entries(values)) {
    const was = process.env[key];
    t.after(() => { if (was === undefined) delete process.env[key]; else process.env[key] = was; });
    process.env[key] = value;
  }
};

// The host's part of the comparisons made beforehand, with a visual history
// that notes what it is asked and holds each asking until told to end it
test("a reset of all or of the history compares the newest changes again, and the Dev panel says where that work is", async (t) => {
  const { root, repo } = await withHistory();
  env(t, { VIBEGARDEN_DEVTOOLS: "1", HOME: root });
  const out = join(homedir(), ".vibegarden", "app");
  const garden = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, prompts: false, takePictures: fakeBrowser([]), throttleMs: 0, timings: true });
  const asked = [], held = [];
  let log = null, cleared = 0;
  const end = () => { for (const go of held.splice(0)) go(); };
  const visualHistory = (options) => {
    log = options.log;
    return {
      token: "t0ken", state: null,
      get comparisons() { return { going: held.length > 0, pages: {}, why: {}, words: {}, rules: {} }; },
      async prefetch(wanted) { asked.push(wanted); log.count("askings"); await new Promise((go) => held.push(go)); },
      signedIn: async () => {}, clearWith: (clear) => { cleared++; return clear(); }, compare: async () => ({ status: 404, body: {} }), close: async () => end(),
    };
  };
  const url = await served(t, createHost({ repo, out, garden, visualHistory }));
  t.after(() => removeFolder(root));
  const token = /"devTools":\{"url":"[^"]+","token":"([0-9a-f]+)"/.exec(await (await fetch(url)).text())[1];
  const ask = async (action, method = "GET") => (await fetch(`${url}dev/${action}`, { method, headers: { "x-vibegarden-dev": token } })).json();
  const GOING = "Comparing the newest changes in every journey.";
  const ENDED = "The newest changes are looked at. Older ones are compared as the list is read back.";
  // Asked more often than `from` times, and as often as it will be: once
  // with the newest changes and once more when the whole history says
  // something else, so the count is taken when the history is read
  const askedSince = async (from) => {
    for (let i = 0; i < 300 && (asked.length <= from || !garden.history); i++) await new Promise((r) => setTimeout(r, 100));
    await garden.historyDone();
    await new Promise((r) => setTimeout(r, 200));
    return asked.length - from;
  };
  // Never before the tree and Visitor's pictures, and it says which it waits for
  assert.match((await ask("work")).visual.status, /^(Waiting for the tree\.|Waiting for Visitor’s pictures\.|Waiting for the history of changes\.|Comparing )/);
  const first = await askedSince(0);
  assert.ok(first >= 1);
  assert.equal(garden.firstLeafed, true, "asked once Visitor's pictures were in");
  assert.deepEqual([asked.at(-1).role, asked.at(-1).full, asked.at(-1).graph.name], ["guest", true, garden.graph.name]);
  assert.deepEqual(asked.at(-1).changes.map((c) => c.label), ["Change pricing", "Start"], "the whole history in hand");
  let work = await ask("work");
  assert.equal(work.visual.status, GOING);
  assert.deepEqual(work.visual.counts, { askings: first });
  assert.equal(work.logic.status, "No logic examples: the app's .vibegarden settings name none.");
  end();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal((await ask("work")).visual.status, ENDED);
  for (const [n, action] of [[1, "all"], [2, "history"]]) {
    const before = asked.length;
    assert.equal((await ask(action, "POST")).ok, true);
    assert.equal(cleared, n, `${action}: what the visual history kept was cleared`);
    assert.notEqual((await ask("work")).visual.status, ENDED, `${action}: nothing is said to be looked at`);
    const again = await askedSince(before);
    assert.ok(again >= 1, `${action}: the newest changes are compared again`);
    work = await ask("work");
    assert.equal(work.visual.status, GOING);
    assert.deepEqual(work.visual.counts, { askings: again }, "counted from nothing");
    assert.deepEqual([asked.at(-1).role, asked.at(-1).full, asked.at(-1).changes.length], ["guest", true, 2]);
    end();
    await new Promise((r) => setTimeout(r, 50));
    assert.equal((await ask("work")).visual.status, ENDED);
  }
});

test("a reset during a picture pass empties the list of changes, and its rows come back once the history is read again", async (t) => {
  const { root, repo, out } = await withHistory();
  env(t, { VIBEGARDEN_DEVTOOLS: "1" });
  let pass = null, clean = null;
  const garden = createGarden({
    repo, out, appUrl: await appServer(t), pictures: true, prompts: false, throttleMs: 0, timings: true,
    takePictures: async ({ onProgress }) => { onProgress(0, 2, "pages"); await new Promise((end) => { pass = end; }); },
  });
  const url = await served(t, createHost({ repo, out, garden })), browser = await launchBrowser();
  t.after(() => { pass?.(); clean?.(); });
  t.after(() => browser.close());
  t.after(() => removeFolder(root));
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(url);
  // The app's two commits, though the pass is held and no comparison has been
  // made: their places in grey, the newest at the foot, until they are looked at
  const row = "#changesList > li[data-id]", rows = () => page.locator(row).count();
  const ids = () => page.locator(row).evaluateAll((all) => all.map((li) => li.className));
  await page.waitForFunction(() => document.querySelectorAll("#changesList > li[data-id]").length === 2, null, { timeout: 15000 });
  assert.deepEqual(await ids(), ["change-coming", "change-coming"]);
  for (let i = 0; i < 200 && !pass; i++) await new Promise((r) => setTimeout(r, 10));
  const reset = garden.reset({ kind: "all", clean: () => new Promise((end) => { clean = end; }) });
  await page.locator(".stage.dev-blank").waitFor();
  assert.equal(await rows(), 0);
  // The pass ends while the tree is still blank: what it was drawn on is gone
  pass();
  for (let i = 0; i < 200 && !clean; i++) await new Promise((r) => setTimeout(r, 10));
  await page.waitForTimeout(400);
  assert.equal(await rows(), 0);
  clean();
  await reset;
  await page.waitForFunction(() => document.querySelectorAll("#changesList > li[data-id]").length === 2, null, { timeout: 15000 });
  assert.deepEqual(await ids(), ["change-coming", "change-coming"]);
  // Past a phone the list is the shell's column, open through the reset
  assert.equal(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")), true);
});

test("start from zero says what it couldn't remove, and the garden grows all the same", { skip: process.platform === "win32" || process.getuid?.() === 0 }, async (t) => {
  const { root, repo, out } = await fixture();
  const g = createGarden({ repo, out, pictures: false });
  t.after(() => g.close());
  const held = join(out, "held");
  t.after(async () => { await chmod(held, 0o700); await removeFolder(root); });
  await g.start();
  await g.historyDone();
  await mkdir(held, { recursive: true });
  await writeFile(join(held, "file"), "x");
  await chmod(held, 0o500);
  const tools = createDevTools({ garden: g, out, outRoot: join(out, "..") });
  const { status, body } = await tools.respond({ method: "POST", action: "all", header: () => tools.token });
  assert.equal(status, 500);
  assert.match(body.message, /^Couldn't remove all of /);
  const clear = g.timeline.steps.find((s) => s.id === "clear");
  assert.match(clear.detail, /^failed: /);
  assert.ok(clear.end !== null);
  assert.ok(g.graph, "the tree is back");
});

test("the Dev panel is off by default: VIBEGARDEN_DEVTOOLS=1 from a checkout turns it on, and only the page's token uses it", async (t) => {
  const { root, repo, out } = await fixture();
  const was = { dev: process.env.VIBEGARDEN_DEV, tools: process.env.VIBEGARDEN_DEVTOOLS };
  t.after(() => {
    for (const [key, value] of [["VIBEGARDEN_DEV", was.dev], ["VIBEGARDEN_DEVTOOLS", was.tools]]) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  });
  const ask = (host, path, init) => host.handleWeb(new Request(`http://localhost/vibegarden${path}`, init));
  // An installed package has no .git: the flag alone does nothing there
  assert.equal(devToolsOn({ VIBEGARDEN_DEVTOOLS: "1" }, false), false);
  assert.equal(devToolsOn({ VIBEGARDEN_DEV: "1" }, true), false, "the lab's reload switch isn't this one");
  assert.equal(devToolsOn({}, true), false);
  assert.equal(devToolsOn({ VIBEGARDEN_DEVTOOLS: "1" }, true), true);

  // The lab's own switch (VIBEGARDEN_DEV=1) leaves it off
  delete process.env.VIBEGARDEN_DEVTOOLS;
  process.env.VIBEGARDEN_DEV = "1";
  const plain = createHost({ repo, out, garden: createGarden({ repo, out, pictures: false }) });
  t.after(() => plain.close());
  assert.equal((await ask(plain, "/dev/state")).status, 404);
  assert.doesNotMatch(await (await ask(plain, "/")).text(), /"devTools":\{/);

  delete process.env.VIBEGARDEN_DEV;
  process.env.VIBEGARDEN_DEVTOOLS = "1";
  const dev = createHost({ repo, out, garden: createGarden({ repo, out, pictures: false }) });
  t.after(() => dev.close());
  t.after(() => removeFolder(root));
  const html = await (await ask(dev, "/")).text();
  const token = /"devTools":\{"url":"\/vibegarden\/dev\/","token":"([0-9a-f]+)"/.exec(html)?.[1];
  assert.ok(token, "the page carries the token");
  assert.equal((await ask(dev, "/dev/state")).status, 403);
  const state = await ask(dev, "/dev/state", { headers: { "x-vibegarden-dev": token } });
  assert.equal(state.status, 200);
  assert.ok((await state.json()).output);
  // What the visual and logic history did
  assert.equal((await ask(dev, "/dev/work")).status, 403);
  const work = await (await ask(dev, "/dev/work", { headers: { "x-vibegarden-dev": token } })).json();
  assert.ok(Array.isArray(work.visual.rows) && Array.isArray(work.logic.rows) && work.garden.run);
  assert.equal(work.logic.status, "No logic examples: the app's .vibegarden settings name none.");
  assert.equal((await ask(dev, "/dev/all", { method: "GET", headers: { "x-vibegarden-dev": token } })).status, 405);
});

test("the Dev panel: the tree and the history in a tab each, visual and logic apart, settings at the right, and the resets under them", async (t) => {
  const { root, repo, out } = await withHistory();
  env(t, { VIBEGARDEN_DEVTOOLS: "1" });
  const garden = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, prompts: false, takePictures: fakeBrowser([]), throttleMs: 0, timings: true });
  const url = await served(t, createHost({ repo, out, garden })), browser = await launchBrowser();
  t.after(() => browser.close());
  t.after(() => removeFolder(root));
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }), asked = [];
  await page.route("**/dev/{all,tree,history,auth}", (route) => { asked.push(new URL(route.request().url()).pathname.split("/").at(-1)); return route.fulfill({ json: { ok: true, message: "Removed 2 files, 1 KB." } }); });
  await page.goto(url);
  await page.locator("#devOpen").click();
  const panel = page.locator("#devPanel");
  assert.deepEqual(await panel.locator(".dev-tab").allTextContents(), ["tree", "history", "settings"]);
  await panel.getByRole("button", { name: "history" }).first().click();
  assert.deepEqual(await panel.locator(".dev-part-name").allTextContents(), ["visual", "logic"]);
  // Each says what its work is doing now: no index of the whole history to wait for
  await panel.locator(".dev-doing").nth(1).waitFor();
  const [visualSays, logicSays] = await panel.locator(".dev-doing").allTextContents();
  assert.ok(visualSays && !/every page|index|About to begin/.test(visualSays), visualSays);
  assert.equal(logicSays, "No logic examples: the app's .vibegarden settings name none.");
  const resets = panel.getByRole("group", { name: "reset vibegarden" });
  assert.deepEqual(await resets.getByRole("button").allTextContents(), ["all", "tree", "history", "auth"]);
  for (const name of ["all", "tree", "history", "auth"]) {
    await resets.getByRole("button", { name }).click();
    await page.waitForFunction(() => [...document.querySelectorAll("#devPanel .dev-toolbar .dev-btn")].every((b) => !b.disabled));
  }
  assert.deepEqual(asked, ["all", "tree", "history", "auth"]);
  assert.match(await panel.locator(".dev-note").textContent(), /^Removed 2 files/);
});

test("a reset of auth forgets the sign-ins and what was seen signed in, and nothing else; all forgets them too", async (t) => {
  const { root, repo, out } = await fixture(), sessions = join(root, "sessions");
  env(t, { VIBEGARDEN_DEVTOOLS: "1", VIBEGARDEN_SESSIONS: sessions });
  const save = async () => {
    await mkdir(join(sessions, "app"), { recursive: true });
    await mkdir(join(sessions, ".chrome", "app"), { recursive: true });
    await mkdir(join(sessions, "another"), { recursive: true });
    await writeFile(join(sessions, "app", "member.json"), JSON.stringify({ cookies: [{ name: "session", value: "s3cret-value", domain: "localhost", path: "/" }], origins: [] }));
    await writeFile(join(sessions, "another", "member.json"), "{}");
  };
  await save();
  const calls = [];
  const garden = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, prompts: false, takePictures: fakeBrowser(calls), throttleMs: 0, timings: true });
  const host = createHost({ repo, out, garden }), url = await served(t, host);
  t.after(() => removeFolder(root));
  const token = /"devTools":\{"url":"[^"]+","token":"([0-9a-f]+)"/.exec(await (await fetch(url)).text())[1];
  const ask = async (action, method = "GET") => (await fetch(`${url}dev/${action}`, { method, headers: { "x-vibegarden-dev": token } })).json();
  await settle(garden);
  const member = async () => (await ask("app")).users.find((u) => u.who === "member");
  assert.deepEqual([(await member()).state, (await member()).pages.opened], ["in", 2]);
  assert.doesNotMatch(JSON.stringify(await ask("app")), /s3cret-value/, "never a value");
  const logged = async () => (await readFile(join(out, SIGNIN_LOG), "utf8").catch(() => "")).split("\n").filter(Boolean).map((l) => JSON.parse(l));
  assert.ok((await logged()).some((x) => x.who === "member" && x.outcome === "got in"));

  // auth: theirs alone, and the pages seen with them
  const { run } = garden.timeline, visitor = garden.pictures.get("guest /").screenshot;
  assert.deepEqual(await ask("auth", "POST"), { ok: true, message: "Forgot 1 sign-in. Trying again from none." });
  assert.equal(existsSync(join(sessions, "app")), false);
  assert.equal(existsSync(join(sessions, ".chrome", "app")), false);
  assert.ok(existsSync(join(sessions, "another", "member.json")), "another app's stay");
  assert.equal(garden.timeline.run, run, "the tree isn't grown again");
  assert.deepEqual([...garden.pictures.keys()], ["guest /", "guest /pricing"]);
  assert.deepEqual((await readdir(join(out, "shots"))).filter((f) => f.startsWith("live-member")), []);
  assert.equal(garden.pictures.get("guest /").screenshot, visitor);
  assert.equal((await ask("auth", "POST")).message, "No sign-in was saved. Trying again from none.");
  assert.ok(!(await logged()).some((x) => x.outcome === "got in"), "the log goes with them");

  // all: with everything else
  await save();
  const tools = createDevTools({ garden, out, outRoot: join(out, ".."), forgetSignins: () => forgetSignins(repo) });
  assert.equal((await tools.respond({ method: "POST", action: "all", header: () => tools.token })).status, 200);
  await settle(garden);
  assert.equal(existsSync(join(sessions, "app")), false);
  assert.equal(garden.timeline.steps.find((s) => s.id === "signins").detail, "1 forgotten");
});

test("with the dev tools off a garden still writes its sign-in log, and no marked value from cookies, storage or the environment is in it", async (t) => {
  const { root, repo, out } = await fixture(), sessions = join(root, "sessions"), mark = "m4rked-v4lue";
  env(t, { VIBEGARDEN_DEVTOOLS: "", VIBEGARDEN_SESSIONS: sessions, VIBEGARDEN_MARKED: `env-${mark}` });
  await mkdir(join(sessions, "app"), { recursive: true });
  await writeFile(join(sessions, "app", "member.json"), JSON.stringify({ cookies: [{ name: "session", value: `cookie-${mark}`, domain: "localhost", path: "/" }], origins: [{ origin: "http://localhost", localStorage: [{ name: "token", value: `storage-${mark}` }] }] }));
  const garden = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, prompts: false, takePictures: fakeBrowser([]), throttleMs: 0 });
  const host = createHost({ repo, out, garden });
  await served(t, host);
  t.after(() => removeFolder(root));
  await settle(garden);
  let text = "";
  for (let i = 0; i < 100 && !/got in/.test(text); i++) { await new Promise((r) => setTimeout(r, 20)); text = await readFile(join(out, SIGNIN_LOG), "utf8").catch(() => ""); }
  const rows = text.split("\n").filter(Boolean).map((l) => JSON.parse(l));
  assert.deepEqual(rows.map((x) => [x.who, x.way, x.state, x.outcome]), [["member", "saved", "in", "got in"]]);
  assert.match(rows[0].app.framework, /^Vite 5/);
  assert.doesNotMatch(text, new RegExp(mark), "names only, never a value");
});

test("a request the settings come to let through has its page taken again", async (t) => {
  const { root, repo, out } = await fixture(), calls = [], take = fakeBrowser(calls);
  const dropping = (options) => take({ ...options, onPicture: (p) => options.onPicture({ ...p, links: [], ...(p.path === "/pricing" ? { dropped: ["POST /pricing"] } : {}) }) });
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, prompts: false, takePictures: dropping, throttleMs: 0 });
  t.after(() => g.close());
  t.after(() => removeFolder(root));
  await g.start();
  await settle(g);
  const settings = async (reads) => { await mkdir(join(repo, ".vibegarden"), { recursive: true }); await writeFile(join(repo, ".vibegarden", "tests.json"), JSON.stringify({ settings: { reads } })); await g.changed([".vibegarden/tests.json"]); await new Promise((r) => setTimeout(r, 50)); await g.picturing; };
  await settings(["POST /other"]);
  assert.equal(calls.length, 1);
  await settings(["POST /pricing"]);
  assert.deepEqual(calls, [["/", "/pricing"], ["/pricing"]]);
});

test("the settings tab: who got in and how, what was tried and why not, and what the app is built on", async (t) => {
  const { root, repo, out } = await fixture();
  env(t, { VIBEGARDEN_DEVTOOLS: "1", VIBEGARDEN_SESSIONS: join(root, "sessions") });
  await writeFile(join(repo, "src", "auth.tsx"), 'export const useSession = () => useContext(X);\nexport const Gate = () => { const { session } = useSession(); if (session.user.role !== "recruiter") return <Navigate to="/login" />; };\n');
  // A page that asks a visitor to sign in: Member needs one of its own
  // (one no page asks of is the same as Visitor, and tries nothing)
  const garden = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, prompts: false, takePictures: fakeBrowser([], ["/pricing"]), throttleMs: 0 });
  const url = await served(t, createHost({ repo, out, garden })), browser = await launchBrowser();
  t.after(() => browser.close());
  t.after(() => removeFolder(root));
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(url);
  await settle(garden);
  await page.locator("#devOpen").click();
  const panel = page.locator("#devPanel"), tab = panel.locator(".dev-tab", { hasText: "settings" });
  await tab.click();
  const member = panel.locator(".dev-user", { hasText: "Member" });
  await member.locator(".dev-try").first().waitFor();
  // Over the users no sentence: their marks say it 
  assert.equal(await panel.locator(".dev-doing").count(), 0);
  assert.match(await member.textContent(), /nothing got in/);
  assert.match(await member.textContent(), /demo login waiting for the app and its pictures.*Vibegarden isn't part of the app's dev server/);
  const facts = panel.locator(".dev-facts:not(.dev-signins)");
  assert.match(await facts.first().textContent(), /frameworkVite 5.*renderedin the browser/);
  assert.match(await facts.last().textContent(), /rolerecruiter/);
  // What the person building the app sees, and nothing for them to run
  assert.match(await member.locator(".dev-user-head").getAttribute("title"), /\d+ bare branches and a padlock\. Sign in, while a demo login is being made\.$/);
  const dev = panel.locator(".dev-block", { has: page.locator(".dev-signins") });
  assert.doesNotMatch((await panel.locator(".dev-view").textContent()).replace(await dev.textContent(), ""), /vibegarden signin|settings|--window/);
  // But for a dev sign-in, none set: the setting, and with no door in the
  // code, what to ask a coding agent for
  assert.match(await dev.textContent(), /Membernone set.*no door in the code: ask your coding agent Add a sign-in for development only.*in \.vibegarden\/tests\.json \{"settings":\{"devSignin":\{"member":\{"open":"\/dev\/sign-in\?as=member"\}/);
  assert.doesNotMatch(await dev.textContent(), /vibegarden signin|--window/);
  // The three together as one strip
  const [history, lunox] = await Promise.all([panel.locator(".dev-tab", { hasText: "history" }), tab].map((l) => l.boundingBox()));
  assert.ok(lunox.x - (history.x + history.width) < 4);
  // A user opened or closed by hand stays so
  await member.locator(".dev-user-head").click();
  await member.locator(".dev-try").first().waitFor({ state: "detached" });
  assert.equal(await member.locator(".dev-user-head").getAttribute("aria-expanded"), "false");
});
