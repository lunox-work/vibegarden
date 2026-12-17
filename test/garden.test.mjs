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
