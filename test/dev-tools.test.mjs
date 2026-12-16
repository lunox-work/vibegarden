// Working on Vibegarden: the garden's timeline, a reset that grows it again
// from nothing, retaking its pictures, and the Dev panel's host actions
import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { chmod, mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGarden } from "../src/garden.mjs";
import { createHost } from "../src/host/core.mjs";
import { createDevTools, removable } from "../src/host/dev-tools.mjs";
import { devToolsOn } from "../src/host/dev.mjs";
import { PICTURES_FILE } from "../src/pictures.mjs";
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
  const { status, body } = await tools.respond({ method: "POST", action: "zero", header: () => tools.token });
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
  assert.equal((await ask(dev, "/dev/zero", { method: "GET", headers: { "x-vibegarden-dev": token } })).status, 405);
});
