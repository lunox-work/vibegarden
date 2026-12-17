// Working on Vibegarden: the garden's timeline, a reset that grows it again
// from nothing, retaking its pictures, and the Dev panel's host actions
import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { launchBrowser } from "../src/browser.mjs";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createGarden } from "../src/garden.mjs";
import { createHost } from "../src/host/core.mjs";
import { createDevTools, removable } from "../src/host/dev-tools.mjs";
import { devToolsOn } from "../src/host/dev.mjs";
import { PICTURES_FILE, takePictures } from "../src/pictures.mjs";
import { NO_LOG, createWorkLog } from "../src/work-log.mjs";
import { removeFolder } from "./fixtures/folder.mjs";

function fakeBrowser(calls) {
  return async ({ targets, out, onPicture, onProgress }) => {
    calls.push(targets.map((t) => t.path));
    await mkdir(join(out, "shots"), { recursive: true });
    onProgress(0, targets.length, "pages");
    for (const [i, t] of targets.entries()) {
      const shot = `shots/live-${t.role}-${i}-${Date.now()}-desktop.png`;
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
// Each test removes root itself, once its gardens are closed (removeFolder)
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-dev-"));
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
  assert.equal(tl.fresh, true);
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
  await g.reset({ kind: "zero", clean: async (step) => { const s = step("clear", "Removing"); cleanedWhile = g.picturing; await rm(out, { recursive: true, force: true }); s.done("gone"); } });
  await settle(g);
  assert.equal(cleanedWhile, null, "no picture pass while cleaning");
  const tl = g.timeline;
  assert.notEqual(tl.run, first);
  assert.equal(tl.kind, "zero");
  assert.equal(ids(tl)[0], "clear");
  assert.ok(seen.some((s) => !s.graph && s.stage === "Reading the code…"), "an empty snapshot while the code is read again");
  assert.deepEqual(calls, [["/", "/pricing"], ["/", "/pricing"]], "every page pictured again");
  assert.ok(existsSync(join(out, PICTURES_FILE)));
  assert.equal(g.graph.nodes.filter((n) => n.type === "page" && n.status === "observed").length, 2);
});

test("retaking the pictures keeps the tree and takes every page again on a timeline of its own", async (t) => {
  const { root, repo, out } = await fixture();
  const calls = [];
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, takePictures: fakeBrowser(calls), throttleMs: 0 });
  t.after(() => g.close());
  t.after(() => removeFolder(root));
  await g.start();
  await settle(g);
  const tools = createDevTools({ garden: g, out, outRoot: join(out, "..") });
  const res = await tools.respond({ method: "POST", action: "pictures", header: () => tools.token });
  assert.equal(res.status, 200);
  await settle(g);
  assert.equal(calls.length, 2);
  const tl = g.timeline;
  assert.equal(tl.kind, "pictures");
  assert.equal(tl.fresh, false);
  assert.equal(tl.steps[0].id, "clear");
  assert.match(tl.steps[0].detail, /^2 pictures and pictures\.json$/);
  assert.equal((await readdir(join(out, "shots"))).length, 2, "the old pictures went");
});

test("the Dev panel's actions: a token, start from zero only inside the output root, the state", async (t) => {
  const { root, repo, out } = await fixture();
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, takePictures: fakeBrowser([]), throttleMs: 0 });
  t.after(() => g.close());
  t.after(() => removeFolder(root));
  await g.start();
  await settle(g);
  const tools = createDevTools({ garden: g, out, outRoot: join(out, "..") });
  assert.equal((await tools.respond({ method: "POST", action: "zero", header: () => "wrong" })).status, 403);
  const before = await tools.respond({ method: "GET", action: "state", header: () => tools.token });
  assert.equal(before.body.output.pictures, 2);
  assert.equal(before.body.lab, null);
  assert.equal((await tools.respond({ method: "POST", action: "zero", header: () => tools.token })).status, 200);
  await settle(g);
  assert.equal(g.timeline.kind, "zero");
  assert.match(g.timeline.steps.find((s) => s.id === "clear").detail, /^\d+ files, /);
  assert.equal((await tools.respond({ method: "POST", action: "history", header: () => tools.token })).status, 400, "the history index is the lab's");

  assert.match(removable("/somewhere/else", join(out, "..")), /Won't remove/);
  assert.match(removable(join(out, "..", ".sessions"), join(out, "..")), /Won't remove/);
  assert.equal(removable(out, join(out, "..")), null);
  // The real root: a temporary folder is refused
  const real = createDevTools({ garden: g, out });
  assert.equal((await real.respond({ method: "POST", action: "zero", header: () => real.token })).status, 400);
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

test("start from zero takes every comparison again, not the pictures alone", { skip: process.platform === "win32" && "HOME isn't the home folder there" }, async (t) => {
  const { root, repo } = await withHistory();
  env(t, { VIBEGARDEN_DEVTOOLS: "1", HOME: root });
  const out = join(homedir(), ".vibegarden", "app");
  const garden = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, prompts: false, takePictures: fakeBrowser([]), throttleMs: 0, timings: true });
  const url = await served(t, createHost({ repo, out, garden }));
  t.after(() => removeFolder(root));
  const token = /"devTools":\{"url":"[^"]+","token":"([0-9a-f]+)"/.exec(await (await fetch(url)).text())[1];
  const ask = async (action, method = "GET") => (await fetch(`${url}dev/${action}`, { method, headers: { "x-vibegarden-dev": token } })).json();
  const done = async () => {
    for (let i = 0; i < 300; i++) {
      const { compare } = await ask("work");
      if (/^All [1-9]/.test(compare.status)) return compare.status;
      await new Promise((r) => setTimeout(r, 100));
    }
    return null;
  };
  const first = await done();
  assert.ok(first);
  assert.deepEqual(await ask("zero", "POST"), { ok: true });
  assert.doesNotMatch((await ask("work")).compare.status, /^All/);
  assert.equal(await done(), first);
});

test("a reset during a picture pass empties the list of changes until the history is read again", async (t) => {
  const { root, repo, out } = await withHistory();
  env(t, { VIBEGARDEN_DEVTOOLS: "1", VIBEGARDEN_COMPARE: "0" });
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
  const rows = () => page.locator("#changesList .change").count();
  await page.locator("#changesList .change").first().waitFor();
  for (let i = 0; i < 200 && !pass; i++) await new Promise((r) => setTimeout(r, 10));
  const reset = garden.reset({ kind: "zero", clean: () => new Promise((end) => { clean = end; }) });
  await page.locator(".stage.dev-blank").waitFor();
  assert.equal(await rows(), 0);
  // The pass ends while the tree is still blank: what it was drawn on is gone
  pass();
  for (let i = 0; i < 200 && !clean; i++) await new Promise((r) => setTimeout(r, 10));
  await page.waitForTimeout(400);
  assert.equal(await rows(), 0);
  assert.equal(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")), false);
  clean();
  await reset;
  await page.locator("#changesList .change").first().waitFor();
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
  // What the before and after index and the behaviour examples did
  assert.equal((await ask(dev, "/dev/work")).status, 403);
  const work = await (await ask(dev, "/dev/work", { headers: { "x-vibegarden-dev": token } })).json();
  assert.ok(Array.isArray(work.compare.rows) && Array.isArray(work.behavior.rows) && work.garden.run);
  assert.equal(work.behavior.status, "No behaviour examples: the app's .vibegarden settings name none.");
  assert.equal((await ask(dev, "/dev/zero", { method: "GET", headers: { "x-vibegarden-dev": token } })).status, 405);
});
