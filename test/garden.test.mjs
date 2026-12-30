// No background pictures here: pictures.test.mjs covers them
process.env.VIBEGARDEN_PICTURES ??= "0";
import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { createGarden, HISTORY_FAILED, STAGES } from "../src/garden.mjs";
import { buildChanges } from "../src/changes.mjs";
import { putFiles, tempFolder } from "./fixtures/folder.mjs";
import { oldShape } from "./fixtures/old-shape.mjs";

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
const pages = (g) => [...new Set(oldShape(g).nodes.filter((n) => n.type === "page").map((n) => n.path))].sort();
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
  assert.ok(oldShape(final).nodes.every((n) => n.type === "page" && n.status === "source-only"), "found in the code: no browser has opened one yet");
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
  // Pictures on, with no app to picture: asking for a journey's pictures
  // again is then a snapshot and nothing else, made with no wait at all
  const g = createGarden({ repo: root, out: join(root, "..", "out-throttle"), pictures: true, sketches: false, history: false });
  t.after(() => g.close());
  const seen = [];
  g.subscribe((s) => seen.push({ ...s, at: Date.now() }));
  await g.start();
  for (const n of [3, 4, 5]) { await putFiles(root, { "src/App.tsx": routes(...["/", "/projects", "/a", "/b", "/c"].slice(0, n)) }); await g.changed(["src/App.tsx"]); }
  // However long git and the disk took over those, on any machine: every
  // snapshot is at least the throttle after the one before it
  const settled = async () => { let n; do { n = seen.length; await new Promise((r) => setTimeout(r, 350)); } while (seen.length !== n); };
  await settled();
  assert.deepEqual(pages(seen.at(-1).graph), ["/", "/a", "/b", "/c", "/projects"], "the last snapshot is the garden as it stands");
  // Five snapshots asked for in one go, with nothing between them that takes
  // time: one goes at once at the most, the rest are merged into one more,
  // and that one, the last, always goes
  const had = seen.length, from = seen.at(-1).seq;
  for (let i = 0; i < 5; i++) assert.equal(g.retryJourney("guest"), true);
  assert.ok(seen.length - had <= 1, "at most one went at once");
  await settled();
  assert.ok(seen.at(-1).seq >= from + 5, "the last snapshot is of everything asked for");
  assert.ok(seen.length - had <= 2 && seen.length - had < seen.at(-1).seq - from, "five in one go came out as two at the most: merged");
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i].at - seen[i - 1].at >= 240, `snapshot ${i} came ${seen[i].at - seen[i - 1].at} ms after the one before`);
  const late = [];
  g.subscribe((s) => late.push(s));
  assert.equal(late.length, 1);
  assert.equal(late[0].graph, g.graph);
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
// Long enough for a git that takes a second to answer (a busy machine)
const until = async (ok, ms = 30000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 10))) if (ok()) return true; return ok(); };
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
  assert.deepEqual(oldShape(shell).nodes, []);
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
  assert.equal(oldShape(g.graph).nodes.some((n) => n.lastChange), false);
  dates.release();
  const final = await whole;
  assert.equal(final, g.graph);
  assert.notEqual(final, tree, "the dates landed as an update to the graph");
  assert.deepEqual(oldShape(final).nodes.filter((n) => n.lastChange).map((n) => n.path), ["/projects"]);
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
  assert.ok(oldShape(tree).nodes.every((n) => n.status === "observed"), "the kept pictures are on the first graph");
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
  // The tree once, or again as git's dates land on it
  assert.deepEqual(seen.map((s) => s.stage).filter((stage, i, all) => stage !== all[i - 1]), [STAGES.code, null], "reading again, then the tree");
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

// ---- The changes: off the graph, the newest at once, older ones in pages ----
// The history's builds, each held until let go: the newest changes (a build
// with a limit) and the whole history. builds counts them
const heldHistory = ({ head = false, full = true } = {}) => {
  const held = { builds: { head: 0, full: 0 } };
  const gate = (on) => { let open; const waits = on ? new Promise((done) => { open = done; }) : Promise.resolve(); return [waits, open ?? (() => {})]; };
  let headGate, fullGate;
  [headGate, held.letHead] = gate(head);
  [fullGate, held.letFull] = gate(full);
  held.holdFull = () => { [fullGate, held.letFull] = gate(true); };
  held.build = async (options) => {
    held.builds[options.limit ? "head" : "full"]++;
    await (options.limit ? headGate : fullGate);
    return buildChanges(options);
  };
  return held;
};
const labels = (list) => list.map((c) => c.label);
const numbered = (n) => Array.from({ length: n }, (_, i) => `Change ${String(i + 1).padStart(2, "0")}`);

test("the changes: never on the graph; being read with the tree, the newest 20 listed first, then the whole history, kept with its recipes", async (t) => {
  const { readFile } = await import("node:fs/promises");
  const root = await repo(t, APP);
  await commits(root, ...numbered(23));
  const out = join(root, "..", "out-history");
  const history = heldHistory({ head: true });
  t.after(() => { history.letHead(); history.letFull(); });
  const g = garden(t, root, { out, prompts: false, buildHistory: history.build });
  assert.deepEqual(g.changes, { key: g.changes.key, list: [], more: false, reading: true, failed: null, commits: [] }, "being read from the first thing a page hears, before git was asked: never an app with no changes");
  assert.equal(g.historySoFar(), null);
  const keys = [g.changes.key];
  const first = await g.treeDone();
  assert.ok(!("changes" in first) && !("readingChanges" in first), "the tree carries no history, and never waits for one");
  assert.ok(await until(() => g.changes.reading));
  assert.deepEqual(g.changes, { key: g.changes.key, list: [], more: true, reading: true, failed: null, commits: [] });
  keys.push(g.changes.key);

  // The newest 20, as soon as they are read: the whole history is still on its way
  history.letHead();
  assert.ok(await until(() => g.changes.list.length));
  const head = g.changes;
  keys.push(head.key);
  assert.deepEqual([head.reading, head.more, head.failed], [false, true, null]);
  assert.deepEqual(labels(head.list), numbered(23).reverse().slice(0, 20));
  assert.deepEqual(head.list[0].pages, ["/projects"]);
  assert.deepEqual(head.list[0].byPage, { "/projects": { files: ["src/pages/P1.tsx"] } });
  assert.ok(head.list.every((c) => !("recipe" in c)), "recipes stay in changes.json");
  assert.deepEqual([g.historySoFar().full, g.historySoFar().changes[0].recipe.commit.length], [false, 40]);
  assert.equal(g.history, null);
  assert.deepEqual(labels(g.changesList()), labels(head.list), "the list so far is the newest changes");

  // The whole history
  history.letFull();
  await g.historyDone();
  const whole = g.changes;
  keys.push(whole.key);
  assert.equal(new Set(keys).size, keys.length, "each state has its own key");
  assert.deepEqual([whole.reading, whole.more, whole.failed, labels(whole.list)], [false, true, null, labels(head.list)]);
  assert.ok(!("changes" in g.graph) && !("readingChanges" in g.graph));
  assert.deepEqual(labels(g.changesList()), numbered(23).reverse());
  assert.ok(g.changesList().every((c) => !("recipe" in c)));
  assert.deepEqual([g.historySoFar().full, g.historySoFar().changes.length], [true, 23]);
  const kept = JSON.parse(await readFile(join(out, "changes", "changes.json"), "utf8"));
  assert.equal(kept.changes.length, 23);
  assert.equal(kept.changes[0].recipe.commit.length, 40);
});

test("the changes: a logic example the settings name is on the rows it matches, newest and older; settings that land give the list a new key", async (t) => {
  const root = await repo(t, APP);
  await commits(root, ...numbered(22));
  // The settings' file is an edit too, saved and told of once the files are quiet: not here
  const g = garden(t, root, { prompts: false, workingQuietMs: 3600000, workingWaitMs: 60000 });
  await g.start();
  await g.historyDone();
  const plain = g.changes;
  assert.ok(plain.list.every((c) => !c.logic));
  const seen = [];
  g.subscribe((s) => seen.push(s));
  seen.length = 0;
  const example = { id: "projects", title: "Projects listed", module: "src/lib/projects.ts", watch: ["src/pages"], path: "/api/projects", observe: [], cases: [{ id: "all", title: "All of them" }] };
  await putFiles(root, { ".vibegarden/tests.json": { settings: { behavior: [example] } } });
  await g.changed([".vibegarden/tests.json"]);
  assert.notEqual(g.changes.key, plain.key);
  assert.equal(seen.length, 1, "told with the one snapshot the settings bring");
  const row = g.changes.list[0].logic;
  assert.deepEqual([row.length, row[0].id, row[0].title, typeof row[0].key], [1, "projects", "Projects listed", "string"]);
  assert.deepEqual(g.changesList().slice(20).map((c) => c.logic?.[0].id), ["projects", "projects"], "and on the older ones");
  assert.ok(g.changesList().every((c) => c.logic?.length === 1));
});

test("the changes: a read of the whole history that never ends is given up on, the list keeps what it has, and it can be read again", async (t) => {
  const root = await repo(t, APP);
  await commits(root, "Start the app", "Name the projects page");
  const history = heldHistory();
  t.after(() => history.letFull());
  const g = garden(t, root, { prompts: false, buildHistory: history.build, historyMs: 6000 });
  await g.treeDone();
  // The newest are listed first, however slow the machine
  assert.ok(await until(() => g.changes.failed && g.changes.list.length));
  const failed = g.changes;
  assert.deepEqual([failed.failed, failed.reading, failed.more, labels(failed.list)], [HISTORY_FAILED, false, false, ["Name the projects page", "Start the app"]]);
  assert.equal(HISTORY_FAILED, "The app’s history couldn’t be read.");
  assert.equal(await g.historyDone(), null, "nothing waits for it any more");
  assert.deepEqual([g.historySoFar().full, labels(g.changesList())], [false, ["Name the projects page", "Start the app"]]);

  // Tried again: said to be reading, with the list still there
  const seen = [];
  g.subscribe((s) => seen.push(s));
  seen.length = 0;
  history.letFull();
  history.holdFull();
  assert.equal(g.changesAgain(), true);
  assert.deepEqual([g.changes.failed, g.changes.reading, labels(g.changes.list)], [null, true, ["Name the projects page", "Start the app"]]);
  assert.notEqual(g.changes.key, failed.key);
  assert.equal(seen.length, 1, "and published");
  // Once what isn't committed is saved (src/working-tree.mjs)
  assert.ok(await until(() => history.builds.full === 2), "the whole history is read again");
  history.letFull();
  await g.historyDone();
  assert.deepEqual([g.changes.failed, g.changes.reading, g.changes.more, g.historySoFar().full], [null, false, false, true]);
  assert.equal(g.changesAgain(), false, "nothing failed: nothing to read again");
});

test("the changes: a reset puts the list back where it began, under a new key", async (t) => {
  const root = await repo(t, APP);
  await commits(root, "Start the app");
  const g = garden(t, root, { prompts: false });
  await g.start();
  await g.historyDone();
  const before = g.changes;
  assert.deepEqual(labels(before.list), ["Start the app"]);
  const seen = [];
  g.subscribe((s) => seen.push({ graph: !!s.graph, changes: g.changes }));
  seen.length = 0;
  const growing = g.reset();
  assert.deepEqual([g.changes.list, g.changes.reading, g.changes.more, g.changes.failed], [[], true, true, null], "being read again, never an app with no history");
  assert.notEqual(g.changes.key, before.key);
  await growing;
  assert.deepEqual([seen[0].graph, seen[0].changes.list], [false, []], "said with the reset's first snapshot");
  await g.historyDone();
  assert.deepEqual(labels(g.changes.list), ["Start the app"]);
  assert.notEqual(g.changes.key, before.key, "the same list after a reset is a new one to whoever holds the old");
});

test("the changes: a file saved with no commit and the same pages doesn't read the history again; a new page or a commit does", async (t) => {
  const { execFileSync } = await import("node:child_process");
  const root = await repo(t, APP);
  await commits(root, "Start the app");
  const history = heldHistory({ full: false });
  // The edit itself is saved and read once the files are quiet (src/working-tree.mjs): not here
  const g = garden(t, root, { prompts: false, buildHistory: history.build, historyPollMs: 3600000, workingQuietMs: 3600000, workingWaitMs: 60000 });
  await g.start();
  await g.historyDone();
  // The first look at git's HEAD is taken as the garden starts
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(history.builds, { head: 1, full: 1 });
  const key = g.changes.key;
  await putFiles(root, { "src/pages/P0.tsx": `${page}// saved\n` });
  await g.changed(["src/pages/P0.tsx"]);
  await g.historyDone();
  assert.deepEqual(history.builds, { head: 1, full: 1 }, "HEAD and the pages are where they were");
  assert.equal(g.changes.key, key);
  // Another page: which changes touch which pages may read differently
  await putFiles(root, { "src/App.tsx": routes("/", "/projects", "/settings") });
  await g.changed(["src/App.tsx"]);
  await g.historyDone();
  assert.equal(history.builds.full, 2);
  // And a commit, heard with the file it saved
  await putFiles(root, { "src/pages/P0.tsx": `${page}// committed\n` });
  execFileSync("git", ["-C", root, "-c", "user.name=Sam", "-c", "user.email=sam@example.invalid", "commit", "-qam", "Tidy the home page"]);
  await g.changed(["src/pages/P0.tsx"]);
  await g.historyDone();
  assert.equal(history.builds.full, 3);
  assert.ok(await until(() => g.changes.list.length === 2));
  assert.deepEqual(labels(g.changes.list), ["Tidy the home page", "Start the app"]);
});

test("the changes: a save slower than a read waits for reads the history again only where something isn't committed", async (t) => {
  for (const edited of [false, true]) {
    const root = await repo(t, APP);
    await commits(root, "Start the app");
    if (edited) await putFiles(root, { "src/pages/P0.tsx": `${page}// not committed\n` });
    const history = heldHistory({ full: false }), out = await tempFolder(t, "garden-late");
    const g = garden(t, root, { out, prompts: false, buildHistory: history.build, historyPollMs: 3600000, workingQuietMs: 3600000, workingWaitMs: 0 });
    await g.start();
    // By a second read, or by the first where the save was done before it after all
    if (edited) assert.ok(await until(() => g.changes.list.length === 2), "the edit joins the list");
    else {
      assert.ok(await until(() => existsSync(join(out, "changes", "working.json"))), "saved");
      await g.historyDone();
      await new Promise((r) => setTimeout(r, 300));
      assert.equal(history.builds.full, 1, "read once");
    }
  }
});

test("the changes: an app with no commit says one is being read only until git was asked; a garden that keeps no history never does", async (t) => {
  const root = await repo(t, APP);
  for (const options of [{}, { out: null }, { history: false }]) {
    const g = garden(t, root, { prompts: false, ...options });
    const said = [g.changes], kept = !Object.keys(options).length;
    g.subscribe(() => said.push(g.changes));
    await g.start();
    await g.historyDone();
    await new Promise((r) => setTimeout(r, 100));
    assert.ok(said.every((c) => !c.more && !c.failed && !c.list.length), JSON.stringify(options));
    // Where a history is kept, the first word is that it is being read:
    // git hasn't said yet that there is nothing. Then, once, that there is none
    assert.deepEqual(said.map((c) => c.reading).filter((r, i, all) => r !== all[i - 1]), kept ? [true, false] : [false], JSON.stringify(options));
    assert.equal(new Set(said.map((c) => c.key)).size, kept ? 2 : 1, "nothing more to tell");
    assert.deepEqual(g.changesList(), []);
  }
});

test("where no pictures are taken no journey says where its lane is, nothing waits for a first lane, and the garden still has a browser to give", async (t) => {
  const root = await repo(t, APP);
  const g = garden(t, root, { pictures: false, history: false, launch: async () => ({ close: async () => {}, on() {}, isConnected: () => true, mine: true }) });
  const graph = await g.start();
  assert.equal(graph.roles.some((r) => "filling" in r), false);
  assert.equal(oldShape(graph).nodes.some((n) => "coming" in n), false);
  assert.deepEqual([g.firstLeafed, g.leafed, g.picturing], [false, false, null]);
  assert.equal(g.retryJourney("guest"), false);
  assert.equal("stuck" in g, false);
  // One browser, launched when first asked for and the same for everyone, closed with the garden
  const [a, b] = await Promise.all([g.browser(), g.browser()]);
  assert.ok(a.mine && a === b);
  await g.close();
  await assert.rejects(g.browser());
});

test("pictureLimit: at most that many pages are pictured for a journey, over every pass", async (t) => {
  const { createServer } = await import("node:http");
  const paths = ["/", "/a", "/b", "/c", "/d"];
  const root = await repo(t, { ...APP, "src/App.tsx": routes(...paths), "src/pages/P3.tsx": page, "src/pages/P4.tsx": page }), out = await tempFolder(t, "garden-out");
  const server = createServer((req, res) => res.end("ok"));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const appUrl = `http://127.0.0.1:${server.address().port}`, taken = [];
  const takePictures = async ({ targets, onPicture, onProgress }) => {
    for (const [i, p] of targets.entries()) {
      taken.push(p.path);
      onPicture({ role: p.role, path: p.path, status: "captured", at: new Date().toISOString(), url: `${appUrl}${p.path}`, screenshot: null, heading: null, summary: "", links: [] });
      onProgress(i + 1, targets.length, "pages");
    }
  };
  const g = garden(t, root, { out, appUrl, pictures: true, sketches: false, takePictures, pictureLimit: 2, readDates: () => ({ pages: new Map(), behind: new Map(), shared: new Map() }) });
  await g.start();
  assert.ok(await until(() => g.leafed && !g.picturing));
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(new Set(taken).size, 2, `two pages pictured, not ${taken.join(", ")}`);
});
