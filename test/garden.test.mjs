// No background pictures here: pictures.test.mjs covers them
process.env.VIBEGARDEN_PICTURES ??= "0";
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, readdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGarden, STAGES } from "../src/garden.mjs";

async function repo(t, files) {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-garden-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await put(root, files);
  return root;
}
async function put(root, files) {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, ".."), { recursive: true });
    await writeFile(join(root, path), typeof content === "string" ? content : JSON.stringify(content));
  }
}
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
  "e2e/home.spec.ts": 'import { test, expect } from "@playwright/test";\ntest("opens home", async ({ page }) => { await page.goto("/"); });\n',
};
const report = (status) => ({
  config: {}, stats: { startTime: "2026-12-02T10:00:00.000Z" },
  suites: [{ title: "home.spec.ts", file: "home.spec.ts", specs: [{ title: "opens home", file: "home.spec.ts", tests: [{ status: status === "passed" ? "expected" : "unexpected", results: [{ status }] }] }] }],
});
const leaves = (g) => g.nodes.filter((n) => n.type === "test");
const pages = (g) => [...new Set(g.nodes.filter((n) => n.type === "page").map((n) => n.path))].sort();
const garden = (t, root, options = {}) => {
  const g = createGarden({ repo: root, out: join(root, "..", "out-" + Math.random().toString(36).slice(2)), throttleMs: 0, ...options });
  t.after(() => g.close());
  return g;
};

test("start publishes pages first, then pending leaves, then results; each stage is said", async (t) => {
  const root = await repo(t, { ...APP, "test-results/results.json": report("passed") });
  const said = [], seen = [];
  const g = garden(t, root, { onStage: (text) => said.push(text) });
  g.subscribe((s) => seen.push(s));
  const final = await g.start();
  assert.deepEqual(said, [STAGES.code, STAGES.tests, "Finding tests… 1 file", STAGES.results, null]);
  assert.deepEqual(seen.map((s) => [s.stage, leaves(s.graph).map((n) => n.status).join()]), [
    [STAGES.tests, ""],
    ["Finding tests… 1 file", ""],
    [STAGES.results, "not-run"],
    [null, "passed"],
  ]);
  assert.deepEqual(pages(seen[0].graph), ["/", "/projects"]);
  assert.ok(seen.every((s, i) => i === 0 || s.seq > seen[i - 1].seq));
  assert.equal(final, g.graph);
  assert.equal(final.run, undefined, "the first output has no browser run to compare");
});

test("the same app gives the same garden whatever order the file system lists it in", async (t) => {
  const root = await repo(t, { ...APP, "test-results/results.json": report("failed") });
  const shuffled = async (dir, options) => (await readdir(dir, options)).sort(() => Math.random() - 0.5);
  const a = await garden(t, root).start(), b = await garden(t, root, { readdir: shuffled }).start();
  const strip = (g) => JSON.stringify({ ...g, generatedAt: null, out: null });
  assert.equal(strip(a), strip(b));
});

test("changes: a route, a test file and a report each bring one snapshot; other output is ignored", async (t) => {
  const root = await repo(t, APP);
  const g = garden(t, root);
  await g.start();
  const seen = [];
  g.subscribe((s) => seen.push(s));
  seen.length = 0;

  await put(root, { "src/App.tsx": routes("/", "/projects", "/settings") });
  await g.changed([join(root, "src/App.tsx")]);
  assert.deepEqual(pages(g.graph), ["/", "/projects", "/settings"]);
  assert.equal(seen.length, 1);

  await put(root, { "e2e/settings.spec.ts": 'import { test } from "@playwright/test";\ntest("opens settings", async ({ page }) => { await page.goto("/settings"); });\n' });
  await g.changed(["e2e/settings.spec.ts"]);
  assert.deepEqual(leaves(g.graph).map((n) => `${n.path} ${n.status}`).sort(), ["/ not-run", "/settings not-run"]);

  await put(root, { "test-results/results.json": report("failed") });
  await g.changed(["test-results/results.json"]);
  assert.equal(leaves(g.graph).find((n) => n.path === "/").status, "failed");
  assert.equal(seen.length, 3);

  await g.changed(["node_modules/x/index.js", "dist/app.js", "../elsewhere.ts"]);
  assert.equal(seen.length, 3, "dependencies, build output and outside paths change nothing");
});

test("changes during an update are merged into the next one", async (t) => {
  const root = await repo(t, APP);
  const g = garden(t, root);
  await g.start();
  const seen = [];
  g.subscribe((s) => seen.push(s));
  seen.length = 0;
  await put(root, { "src/App.tsx": routes("/", "/projects", "/settings") });
  const first = g.changed(["src/App.tsx"]);
  g.changed(["src/pages/P2.tsx"]);
  g.changed(["test-results/results.json"]);
  await first;
  await g.changed([]);
  assert.ok(seen.length <= 2, `${seen.length} snapshots`);
  assert.deepEqual(pages(seen.at(-1).graph), ["/", "/projects", "/settings"]);
});

test("snapshots go out at most every 250 ms, and the last always goes; a late subscriber gets the garden at once", async (t) => {
  const root = await repo(t, { ...APP, "test-results/results.json": report("passed") });
  const g = createGarden({ repo: root, out: join(root, "..", "out-throttle") });
  t.after(() => g.close());
  const seen = [];
  g.subscribe((s) => seen.push({ ...s, at: Date.now() }));
  await g.start();
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(seen.length < 4, "the stages land faster than four a second, so some are merged");
  assert.equal(seen.at(-1).stage, null, "the last snapshot is the finished garden");
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i].at - seen[i - 1].at >= 240);
  const late = [];
  g.subscribe((s) => late.push(s));
  assert.equal(late.length, 1);
  assert.equal(late[0].graph, g.graph);
});

test("the action channel refuses everything in this version", async (t) => {
  const g = garden(t, await repo(t, APP));
  assert.deepEqual(await g.act("change-page", { page: "/" }), { ok: false, error: "“change-page” isn't available yet" });
});

// The last CLI run, in the output folder: flow.json and the run history
const { createHash } = await import("node:crypto");
const pageId = (path) => `route:guest:${createHash("sha1").update(path).digest("hex").slice(0, 12)}`;
const suiteTest = (over = {}) => ({
  id: "projects.lists", page: "/projects", role: "guest", kind: "happy", title: "Lists projects", writes: false,
  steps: [{ goto: "/projects" }], expect: [{ visible: { text: "Projects" } }], ...over,
});
async function lastRun(out, { test = suiteTest(), status = "passed", at = "2026-12-08T09:30:00.000Z" } = {}) {
  const { fingerprint } = await import("../src/history.mjs");
  await put(out, {
    "flow.json": {
      generatedAt: at, baseUrl: "http://localhost:5173",
      nodes: [
        { id: pageId("/projects"), type: "page", path: "/projects", label: "Your projects", status: "ok", reason: null, evidence: [{ kind: "browser", url: "/projects" }] },
        { id: `test:guest:${test.id}`, type: "test", status, steps: [], expect: [], broken: null, clip: null, flaky: false },
      ],
      roles: [{ name: "guest", status: "ok", reason: null }, { name: "newcomer", user: "New account", state: "Signed in", label: "New account · Signed in", status: "observed", reason: null }],
      edges: [{ from: pageId("/"), to: pageId("/projects"), status: "observed", action: "click Projects" }],
    },
    "history/history.json": {
      runs: [{ at }],
      tests: { [`guest:${test.id}`]: { versions: [{ n: 3, status, fingerprint: { steps: fingerprint(test.steps), checks: fingerprint(test.expect) } }] } },
    },
  });
}
const suiteFiles = (test = suiteTest()) => ({ ".vibegarden/tests.generated.json": { version: 1, tests: [test] } });
const node = (g, id) => g.nodes.find((n) => n.id === id);

test("the last CLI run's result carries over while its test is unchanged, and says when it ran", async (t) => {
  const root = await repo(t, { ...APP, ...suiteFiles() });
  const out = join(root, "..", "out-" + Math.random().toString(36).slice(2));
  t.after(() => rm(out, { recursive: true, force: true }));
  await lastRun(out);
  const g = await garden(t, root, { out }).start();
  const leaf = node(g, "test:guest:projects.lists");
  assert.equal(leaf.status, "passed");
  assert.equal(leaf.reason, "From your last run on 8 Dec");
  assert.equal(g.lastRun.at, "2026-12-08T09:30:00.000Z");
  const projects = g.nodes.find((n) => n.type === "page" && n.path === "/projects");
  assert.equal(projects.status, "ok");
  assert.equal(projects.label, "Your projects");
  assert.ok(projects.evidence.some((e) => e.kind === "browser"));
  assert.ok(g.edges.some((e) => e.status === "observed" && e.to === projects.id), "the transitions it saw");
  const newcomer = g.roles.find((r) => r.name === "newcomer");
  assert.equal(newcomer?.label, "New account · Signed in", "a journey the run was given with --config");
  assert.equal(newcomer.status, "observed");
});

test("a test edited since the last run is pending and says so", async (t) => {
  const edited = suiteTest({ expect: [{ visible: { text: "All projects" } }] });
  const root = await repo(t, { ...APP, ...suiteFiles(edited) });
  const out = join(root, "..", "out-" + Math.random().toString(36).slice(2));
  t.after(() => rm(out, { recursive: true, force: true }));
  await lastRun(out);
  const g = await garden(t, root, { out }).start();
  const leaf = node(g, "test:guest:projects.lists");
  assert.equal(leaf.status, "not-run");
  assert.equal(leaf.reason, "Changed since your last run");
  assert.deepEqual(leaf.lastRun, { n: 3, status: "passed" }, "the viewer says how it did in that run");
});

test("a CLI run finishing brings its results into the live garden", async (t) => {
  const root = await repo(t, { ...APP, ...suiteFiles() });
  const out = join(root, "..", "out-" + Math.random().toString(36).slice(2));
  t.after(() => rm(out, { recursive: true, force: true }));
  const g = garden(t, root, { out });
  const before = await g.start();
  assert.equal(node(before, "test:guest:projects.lists").status, "not-run");
  await lastRun(out, { status: "failed" });
  const after = await g.changed([join(out, "flow.json")]);
  assert.equal(node(after, "test:guest:projects.lists").status, "failed");
});
