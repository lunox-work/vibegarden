// No background pictures here: pictures.test.mjs covers them
process.env.VIBEGARDEN_PICTURES ??= "0";
import assert from "node:assert/strict";
import { test } from "node:test";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { createGarden, STAGES } from "../src/garden.mjs";
import { putFiles, tempFolder } from "./fixtures/folder.mjs";

const repo = (t, files) => tempFolder(t, "garden", files);
const page = "export default function Page() { return null; }\n";
const routes = (...paths) => [
  'import { Routes, Route } from "react-router-dom";',
  ...paths.map((p, i) => `import P${i} from "./pages/P${i}";`),
  "export const App = () => (<Routes>",
  ...paths.map((p, i) => `  <Route path="${p}" element={<P${i} />} />`),
  "</Routes>);",
].join("\n");
const APP = {
  "package.json": { dependencies: { "react-router-dom": "6", vite: "5" } },
  "src/App.tsx": routes("/", "/projects"),
  "src/pages/P0.tsx": page, "src/pages/P1.tsx": page, "src/pages/P2.tsx": page,
};
const pages = (g) => [...new Set(g.nodes.filter((n) => n.type === "page").map((n) => n.path))].sort();
const garden = (t, root, options = {}) => {
  const g = createGarden({ repo: root, out: join(root, "..", "out-" + Math.random().toString(36).slice(2)), throttleMs: 0, ...options });
  t.after(() => g.close());
  return g;
};

test("start says it is reading the code, then publishes the pages", async (t) => {
  const root = await repo(t, APP);
  const said = [], seen = [];
  const g = garden(t, root, { onStage: (text) => said.push(text) });
  g.subscribe((s) => seen.push(s));
  assert.equal(g.graph, null);
  const final = await g.start();
  assert.deepEqual(said, [STAGES.code, null]);
  assert.deepEqual(seen.map((s) => s.stage), [null]);
  assert.deepEqual(pages(seen[0].graph), ["/", "/projects"]);
  assert.equal(final, g.graph);
  assert.ok(final.nodes.every((n) => n.type === "page" && n.status === "source-only"), "found in the code: no browser has opened one yet");
  assert.deepEqual(final.edges, []);
});

test("the same app gives the same garden whatever order the file system lists it in", async (t) => {
  const root = await repo(t, APP);
  const shuffled = async (dir, options) => (await readdir(dir, options)).sort(() => Math.random() - 0.5);
  const a = await garden(t, root).start(), b = await garden(t, root, { readdir: shuffled }).start();
  const strip = (g) => JSON.stringify({ ...g, generatedAt: null, out: null });
  assert.equal(strip(a), strip(b));
});

test("changes: a route and the app's settings each bring one snapshot; other output is ignored", async (t) => {
  const root = await repo(t, APP);
  const g = garden(t, root);
  await g.start();
  const seen = [];
  g.subscribe((s) => seen.push(s));
  seen.length = 0;

  await putFiles(root, { "src/App.tsx": routes("/", "/projects", "/settings") });
  await g.changed([join(root, "src/App.tsx")]);
  assert.deepEqual(pages(g.graph), ["/", "/projects", "/settings"]);
  assert.equal(seen.length, 1);

  // What the picture browser runs with, from the app's .vibegarden folder; a bad value is dropped
  assert.deepEqual(g.state.settings, {});
  await putFiles(root, { ".vibegarden/tests.json": { settings: { timezone: "Asia/Jakarta", locale: "not a locale", writeHosts: ["abc.supabase.co"] } } });
  await g.changed([".vibegarden/tests.json"]);
  assert.deepEqual(g.state.settings, { timezone: "Asia/Jakarta", writeHosts: ["abc.supabase.co"] });
  assert.ok(g.log.some((l) => l.level === "warn" && /settings\.locale must be a language tag/.test(l.text)));
  // ...and carried on the graph, so the summary and the footer say it
  assert.deepEqual(g.graph.settingProblems, ["tests.json: settings.locale must be a language tag, like id-ID"]);
  assert.equal(seen.length, 2);

  await g.changed(["node_modules/x/index.js", "dist/app.js", "../elsewhere.ts"]);
  assert.equal(seen.length, 2, "dependencies, build output and outside paths change nothing");
});

// A folder listing that fails while it is read, until told to stop: a
// start that ends with an error nothing foresaw
const failingOnce = () => {
  const disk = { failing: true };
  disk.readdir = async (dir, options) => {
    const entries = await readdir(dir, options);
    return disk.failing ? { [Symbol.iterator]() { throw new Error("The disk went away"); } } : entries;
  };
  return disk;
};

test("a start that failed is tried again on the next change to a file, and when it is asked for again", async (t) => {
  const root = await repo(t, APP);
  const disk = failingOnce();
  const g = garden(t, root, { readdir: disk.readdir });
  await assert.rejects(g.start(), /The disk went away/);
  assert.equal(g.failure, "The disk went away");
  disk.failing = false;
  await g.changed([join(root, "src/App.tsx")]);
  assert.deepEqual(pages(g.graph), ["/", "/projects"]);
  assert.equal(g.failure, null);

  const again = failingOnce();
  const h = garden(t, root, { readdir: again.readdir });
  await assert.rejects(h.start());
  again.failing = false;
  assert.deepEqual(pages(await h.start()), ["/", "/projects"]);
});

test("changes during an update are merged into the next one", async (t) => {
  const root = await repo(t, APP);
  const g = garden(t, root);
  await g.start();
  const seen = [];
  g.subscribe((s) => seen.push(s));
  seen.length = 0;
  await putFiles(root, { "src/App.tsx": routes("/", "/projects", "/settings") });
  const first = g.changed(["src/App.tsx"]);
  g.changed(["src/pages/P2.tsx"]);
  g.changed([".vibegarden/tests.json"]);
  await first;
  await g.changed([]);
  assert.ok(seen.length <= 2, `${seen.length} snapshots`);
  assert.deepEqual(pages(seen.at(-1).graph), ["/", "/projects", "/settings"]);
});

test("snapshots go out at most every 250 ms, and the last always goes; a late subscriber gets the garden at once", async (t) => {
  const root = await repo(t, APP);
  const g = createGarden({ repo: root, out: join(root, "..", "out-throttle") });
  t.after(() => g.close());
  const seen = [];
  g.subscribe((s) => seen.push({ ...s, at: Date.now() }));
  await g.start();
  for (const n of [3, 4, 5]) { await putFiles(root, { "src/App.tsx": routes(...["/", "/projects", "/a", "/b", "/c"].slice(0, n)) }); await g.changed(["src/App.tsx"]); }
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(seen.length < 4, "four gardens in well under a second, so some are merged");
  assert.deepEqual(pages(seen.at(-1).graph), ["/", "/a", "/b", "/c", "/projects"], "the last snapshot is the garden as it stands");
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i].at - seen[i - 1].at >= 240);
  const late = [];
  g.subscribe((s) => late.push(s));
  assert.equal(late.length, 1);
  assert.equal(late[0].graph, g.graph);
});

test("the history of changes: built after the tree, on the graph, kept in the output folder", async (t) => {
  const { execFileSync } = await import("node:child_process");
  const { readFile } = await import("node:fs/promises");
  const root = await repo(t, APP);
  const git = (...args) => execFileSync("git", ["-C", root, ...args], { env: { ...process.env, GIT_AUTHOR_NAME: "Sam", GIT_AUTHOR_EMAIL: "sam@example.invalid", GIT_COMMITTER_NAME: "Sam", GIT_COMMITTER_EMAIL: "sam@example.invalid" } });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-qm", "Start the app");
  await putFiles(root, { "src/pages/P1.tsx": "export default function Projects() { return <h1>Projects</h1>; }\n" });
  git("commit", "-qam", "Name the projects page");
  const out = join(root, "..", "out-history");
  const g = garden(t, root, { out, prompts: false });
  const first = await g.start();
  assert.equal(first.changes, undefined, "the tree never waits for the history");
  assert.equal(first.readingChanges, true, "and says one is coming, so Changes opens with the tree");
  await g.historyDone();
  const changes = g.graph.changes;
  assert.equal(g.graph.readingChanges, undefined);
  assert.deepEqual(changes.map((c) => c.label), ["Name the projects page", "Start the app"]);
  assert.deepEqual(changes[0].pages, ["/projects"]);
  assert.deepEqual(changes[0].byPage, { "/projects": { files: ["src/pages/P1.tsx"] } });
  assert.ok(changes.every((c) => !("recipe" in c)), "recipes stay in changes.json");
  const kept = JSON.parse(await readFile(join(out, "changes", "changes.json"), "utf8"));
  assert.equal(kept.changes[0].recipe.commit.length, 40);
});

// ---- The tree first, what else the code says after it ----
// A reader of the pages' dates that answers when told to, in place of git:
// empty until given dates
const heldDates = (given = () => ({})) => {
  const held = { calls: 0 };
  held.landed = new Promise((release) => { held.release = release; });
  held.read = async () => {
    held.calls++;
    await held.landed;
    return { pages: new Map(Object.entries(given())), behind: new Map(), shared: new Map() };
  };
  return held;
};
const until = async (ok, ms = 5000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 10))) if (ok()) return true; return ok(); };
const commits = async (root, ...subjects) => {
  const { execFileSync } = await import("node:child_process");
  const git = (...args) => execFileSync("git", ["-C", root, ...args], { env: { ...process.env, GIT_AUTHOR_NAME: "Sam", GIT_AUTHOR_EMAIL: "sam@example.invalid", GIT_COMMITTER_NAME: "Sam", GIT_COMMITTER_EMAIL: "sam@example.invalid" } });
  git("init", "-q", "-b", "main");
  for (const [i, subject] of subjects.entries()) {
    await putFiles(root, { "src/pages/P1.tsx": `${page}// ${i}\n` });
    git("add", "-A");
    git("commit", "-qm", subject);
  }
};

test("the shell: a graph to paint from before anything is read, under the name every later graph has", async (t) => {
  const root = await repo(t, APP);
  const g = garden(t, root, { name: "my-app" });
  const shell = g.shell;
  assert.equal(shell.shell, true);
  assert.deepEqual(shell.roles.map((r) => r.name), ["guest"]);
  assert.deepEqual(shell.nodes, []);
  assert.equal(g.graph, null, "nothing was read for it");
  const built = await g.start();
  assert.equal(shell.name, "my-app");
  assert.equal(built.name, shell.name);
  assert.equal(built.shell, undefined);
});

test("the tree is published right after the scan, while the dates are still being read; start waits for them", async (t) => {
  const root = await repo(t, APP);
  const dates = heldDates(() => ({ "/projects": { at: "2026-12-01T10:00:00.000Z", file: "src/pages/P1.tsx", files: 1, subject: "Name the projects page" } }));
  const g = garden(t, root, { readDates: dates.read });
  t.after(() => dates.release());
  const seen = [];
  g.subscribe((s) => seen.push({ ...s, dated: dates.calls }));
  let started = false;
  const whole = g.start().then((graph) => { started = true; return graph; });
  const tree = await g.treeDone();
  assert.deepEqual(pages(tree), ["/", "/projects"], "every page is on the first graph");
  assert.equal(seen.length, 1);
  assert.equal(seen[0].graph, tree);
  assert.equal(seen[0].stage, null);
  assert.equal(seen[0].dated, 0, "published before the dates were asked for");
  assert.ok(await until(() => dates.calls === 1));
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(started, false, "start is still reading");
  assert.equal(g.graph.nodes.some((n) => n.lastChange), false);
  dates.release();
  const final = await whole;
  assert.equal(final, g.graph);
  assert.notEqual(final, tree, "the dates landed as an update to the graph");
  assert.deepEqual(final.nodes.filter((n) => n.lastChange).map((n) => n.path), ["/projects"]);
  assert.equal(seen.at(-1).graph, final, "and went out");
  assert.equal(await g.treeDone(), tree);
});

test("a saved sign-in is on the first graph: its journey never needs one, and no journey joins later", async (t) => {
  const { mkdir, rm, writeFile } = await import("node:fs/promises");
  const { sessionsDir } = await import("../src/signin.mjs");
  const root = await repo(t, APP);
  await mkdir(sessionsDir(root), { recursive: true });
  t.after(() => rm(sessionsDir(root), { recursive: true, force: true }));
  await writeFile(join(sessionsDir(root), "member.json"), JSON.stringify({ cookies: [], origins: [] }));
  const dates = heldDates();
  const g = garden(t, root, { readDates: dates.read });
  t.after(() => dates.release());
  const seen = [];
  g.subscribe((s) => seen.push(s.graph));
  const whole = g.start();
  const tree = await g.treeDone();
  dates.release();
  const final = await whole;
  assert.deepEqual(tree.roles.map((r) => r.name), ["guest", "member"]);
  assert.deepEqual(final.roles.map((r) => r.name), tree.roles.map((r) => r.name), "the same journeys on the first graph as on the settled one");
  assert.ok(seen.length >= 1);
  for (const graph of [...seen, final]) assert.equal(graph.roles.find((r) => r.name === "member").signin, "ok");
});

test("a kept picture older than its page's code is taken again once the dates land, and the pictures aren't called done before", async (t) => {
  const { createServer } = await import("node:http");
  const { PICTURES_FILE } = await import("../src/pictures.mjs");
  const root = await repo(t, APP), out = await tempFolder(t, "garden-out");
  const server = createServer((req, res) => res.end("ok"));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const appUrl = `http://127.0.0.1:${server.address().port}`;
  const kept = (path, n) => ({ role: "guest", path, status: "captured", at: "2026-12-01T10:00:00.000Z", url: `${appUrl}${path}`, screenshot: `shots/live-guest-${n}-desktop.png`, heading: null, summary: "", profiles: { desktop: `shots/live-guest-${n}-desktop.png` }, outcomes: { desktop: { status: "captured" } }, links: [] });
  const saved = { [PICTURES_FILE]: { version: 1, pages: [kept("/", 0), kept("/projects", 1)] }, "shots/live-guest-0-desktop.png": "png", "shots/live-guest-1-desktop.png": "png" };
  await putFiles(out, saved);
  const taking = (calls) => async ({ targets, onPicture, onProgress }) => {
    calls.push(targets.map((p) => p.path));
    onProgress(0, targets.length, "pages");
    for (const [i, p] of targets.entries()) {
      onPicture({ ...kept(p.path, p.path === "/" ? 0 : 1), at: new Date().toISOString() });
      onProgress(i + 1, targets.length, "pages");
    }
  };
  // Projects' code was committed after its picture was taken
  const changed = () => ({ "/projects": { at: "2026-12-05T10:00:00.000Z", file: "src/pages/P1.tsx", files: 1, subject: "Name the projects page" } });

  const dates = heldDates(changed), calls = [];
  const g = garden(t, root, { out, appUrl, pictures: true, sketches: false, takePictures: taking(calls), readDates: dates.read });
  t.after(() => dates.release());
  const tree = await g.treeDone();
  assert.ok(tree.nodes.every((n) => n.status === "observed"), "the kept pictures are on the first graph");
  assert.ok(await until(() => !!g.picturing), "a pass began with the tree");
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(calls, [], "nothing is judged current or stale without the dates");
  assert.equal(g.leafed, false);
  dates.release();
  assert.ok(await until(() => g.leafed && !g.picturing));
  assert.deepEqual(calls, [["/projects"]], "taken again, and Home's kept");
  await g.close();

  // Git too slow for the first read: the pass goes on without dates, and
  // the page is taken again when the longer read brings them
  const late = heldDates(changed), again = [];
  let reads = 0;
  const h = garden(t, root, { out: await tempFolder(t, "garden-out", saved), appUrl, pictures: true, sketches: false, takePictures: taking(again), readDates: (scan, options) => (reads++ ? late.read(scan, options) : { pages: new Map(), behind: new Map(), shared: new Map(), failed: true }) });
  t.after(() => late.release());
  await h.start();
  assert.ok(await until(() => h.leafed && !h.picturing));
  assert.deepEqual(again, [], "with no dates, no kept picture is stale");
  assert.equal(late.calls, 1, "read once more, with longer to finish");
  late.release();
  assert.ok(await until(() => again.length === 1 && !h.picturing));
  assert.deepEqual(again, [["/projects"]]);
});

test("the history asked for as the garden starts is the one being read, never an early nothing", async (t) => {
  const root = await repo(t, APP);
  await commits(root, "Start the app", "Name the projects page");
  const g = garden(t, root, { prompts: false });
  const whole = g.start();
  const history = await g.historyDone();
  assert.deepEqual(history.changes.map((c) => c.label), ["Name the projects page", "Start the app"]);
  await whole;
  // A garden that keeps none says so, once its tree is drawn
  const none = garden(t, root, { history: false });
  none.start();
  assert.equal(await none.historyDone(), null);
  assert.ok(none.graph, "it waited for the tree");
});

test("a start that failed says so to whoever is listening: no stage, and why", async (t) => {
  const root = await repo(t, APP);
  const disk = failingOnce();
  const said = [], seen = [];
  const g = garden(t, root, { readdir: disk.readdir, onStage: (text) => said.push(text) });
  g.subscribe((s) => seen.push({ stage: s.stage, pages: s.graph ? pages(s.graph) : null }));
  const whole = g.start(), tree = g.treeDone();
  await assert.rejects(whole, /The disk went away/);
  await assert.rejects(tree, /The disk went away/);
  assert.deepEqual(seen, [{ stage: null, pages: null }], "a host showing the shell hears that the reading ended");
  assert.deepEqual(said, [STAGES.code, null]);
  assert.equal(g.stage, null);
  assert.equal(g.failure, "The disk went away");
  disk.failing = false;
  seen.length = 0;
  const graph = await g.start();
  assert.equal(g.failure, null);
  assert.deepEqual(seen.map((s) => s.stage), [STAGES.code, null], "reading again, then the tree");
  assert.deepEqual(seen.at(-1).pages, ["/", "/projects"]);
  assert.equal(await g.treeDone(), graph);
});

test("a reset while the code is first read: the tree waited for is the one the reset grows, never nothing", async (t) => {
  const root = await repo(t, APP);
  const g = garden(t, root);
  const tree = g.treeDone();
  // Before the first scan has ended; the reset begins again only after its
  // cleaning, by when the start it dropped has ended with no graph
  const reset = g.reset({ clean: () => new Promise((done) => setTimeout(done, 150)) });
  const graph = await tree;
  assert.ok(graph, "not the nothing the dropped start had");
  assert.deepEqual(pages(graph), ["/", "/projects"]);
  assert.equal(await reset, g.graph);
  assert.deepEqual(pages(await g.historyDone().then(() => g.graph)), ["/", "/projects"]);
});
