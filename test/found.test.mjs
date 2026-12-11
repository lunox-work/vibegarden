import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scanRepository } from "../src/scan.mjs";
import { findTests } from "../src/found/index.mjs";
import { pathOf } from "../src/found/place.mjs";
import { buildGraph } from "../src/graph.mjs";

async function repo(t, files) {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-found-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, ".."), { recursive: true });
    await writeFile(join(root, path), typeof content === "string" ? content : JSON.stringify(content));
  }
  return root;
}
const page = "export default function Page() { return null; }\n";
// A small React Router app: four pages, a shared Button, a card only the
// projects page uses, and a helper nothing renders
const APP = {
  "package.json": { dependencies: { "react-router-dom": "6", vite: "5" } },
  "tsconfig.json": { compilerOptions: { baseUrl: ".", paths: { "@/*": ["./src/*"] } } },
  "src/App.tsx": [
    'import { Routes, Route } from "react-router-dom";',
    'import Home from "./pages/Home";', 'import Projects from "./pages/Projects";', 'import Project from "./pages/Project";', 'import Settings from "./pages/Settings";',
    "export const App = () => (<Routes>",
    '  <Route path="/" element={<Home />} />', '  <Route path="/projects" element={<Projects />} />', '  <Route path="/projects/:id" element={<Project />} />', '  <Route path="/settings" element={<Settings />} />',
    "</Routes>);",
  ].join("\n"),
  "src/pages/Home.tsx": 'import { Button } from "@/components/Button";\nexport default function Home() { return <Button />; }\n',
  "src/pages/Projects.tsx": 'import { Button } from "@/components/Button";\nimport { ProjectCard } from "@/components/ProjectCard";\nexport default function Projects() { return <><Button /><ProjectCard /></>; }\n',
  "src/pages/Project.tsx": page, "src/pages/Settings.tsx": page,
  "src/components/Button.tsx": "export const Button = () => null;\n",
  "src/components/ProjectCard.tsx": 'import { Badge } from "./Badge";\nexport const ProjectCard = () => <Badge />;\n',
  "src/components/Badge.tsx": "export const Badge = () => null;\n",
  "src/lib/money.ts": "export const cents = (n) => Math.round(n * 100);\n",
};

test("a test's runner comes from what it imports; titles keep their describe path; skips, loops and computed titles are told apart", async (t) => {
  const root = await repo(t, {
    ...APP,
    "e2e/fixtures.ts": 'import { test as base } from "@playwright/test";\nexport const test = base.extend({});\n',
    "e2e/projects.spec.ts": [
      'import { test, expect } from "./fixtures";',
      'test.describe("Projects", () => {',
      '  test("lists projects", async ({ page }) => { await page.goto("/projects"); });',
      '  test.skip("archives a project", async ({ page }) => { await page.goto("/projects"); });',
      '  test("is slow", async ({ page }) => { test.slow(); await page.goto("/projects"); });',
      "  for (const id of [1, 2]) test(`opens ${id}`, async ({ page }) => { await page.goto(`/projects/${id}`); });",
      '  test(name, async () => {});',
      "});",
    ].join("\n"),
    "cypress/e2e/settings.cy.ts": 'describe("Settings", () => { it("saves", () => { cy.visit("/settings"); }); });\n',
    "src/components/ProjectCard.test.tsx": 'import { ProjectCard } from "./ProjectCard";\ndescribe("ProjectCard", () => { it.each([1, 2])("renders %s", () => {}); it("renders", () => {}); it.todo("handles a long name"); });\n',
  });
  const found = await findTests(root, await scanRepository(root));
  const all = [...found.placed, ...found.unplaced].map((x) => [x.file, x.runner, [...x.path, x.title].join(" › "), x.skipped]);
  assert.deepEqual(all.sort(), [
    ["cypress/e2e/settings.cy.ts", "cypress", "Settings › saves", false],
    ["e2e/projects.spec.ts", "playwright", "Projects › archives a project", true],
    ["e2e/projects.spec.ts", "playwright", "Projects › is slow", false],
    ["e2e/projects.spec.ts", "playwright", "Projects › lists projects", false],
    ["src/components/ProjectCard.test.tsx", "unit", "ProjectCard › handles a long name", true],
    ["src/components/ProjectCard.test.tsx", "unit", "ProjectCard › renders", false],
  ]);
  assert.deepEqual(found.problems.map((p) => [p.file, p.reason]).sort(), [
    ["e2e/projects.spec.ts", "has a title worked out when it runs"],
    ["e2e/projects.spec.ts", "is built in a loop"],
    ["src/components/ProjectCard.test.tsx", "is built in a loop"],
  ]);
});

test("e2e tests go on the page they open first: literals, constants, templates, full URLs and beforeEach hooks", async (t) => {
  assert.deepEqual(["/projects?tab=1", "http://localhost:5173/settings/", "projects", "./projects#x", "/"].map(pathOf), ["/projects", "/settings", "/projects", "/projects", "/"]);
  const root = await repo(t, {
    ...APP,
    "tests/flow.spec.ts": [
      'import { test } from "@playwright/test";',
      'const SETTINGS = "/settings";',
      "const BASE = 'http://localhost:5173';",
      'test("constant", async ({ page }) => { await page.goto(SETTINGS); });',
      'test("template with an id", async ({ page }) => { const id = await make(); await page.goto(`/projects/${id}`); });',
      'test("full url", async ({ page }) => { await page.goto(`${BASE}/projects`); });',
      'test("a path the app does not have", async ({ page }) => { await page.goto("/login"); });',
      'test("opens nothing", async ({ page }) => { await signIn(page); });',
      'test("worked out at run time", async ({ page }) => { await page.goto(where()); });',
      'test.describe("Home", () => {',
      '  test.beforeEach(async ({ page }) => { await page.goto("/"); });',
      '  test("hero", async ({ page }) => { await page.click("text=Start"); await page.goto("/projects"); });',
      "});",
    ].join("\n"),
  });
  const found = await findTests(root, await scanRepository(root));
  const where = Object.fromEntries([...found.placed.map((x) => [x.title, x.page]), ...found.unplaced.map((x) => [x.title, x.reason])]);
  assert.deepEqual(where, {
    constant: "/settings",
    "template with an id": "/projects/:id",
    "full url": "/projects",
    "a path the app does not have": "opens /login, which isn't a page we found",
    "opens nothing": "doesn't open a page",
    "worked out at run time": "opens an address worked out when it runs",
    hero: "/projects",
  });
});

test("a component test goes on the one page nearest what it tests; a shared part or a helper no page uses stays off the tree", async (t) => {
  const root = await repo(t, {
    ...APP,
    "src/components/Badge.test.tsx": 'import { Badge } from "./Badge";\nit("shows a count", () => {});\n',
    "src/components/Button.test.tsx": 'import { Button } from "@/components/Button";\nit("clicks", () => {});\n',
    "src/lib/money.test.ts": 'import { cents } from "./money";\nit("rounds", () => {});\n',
    "src/pages/Settings.test.tsx": 'import Settings from "./Settings";\nit("renders", () => {});\n',
  });
  const found = await findTests(root, await scanRepository(root));
  assert.deepEqual(found.placed.map((x) => [x.title, x.page, x.role]).sort(), [["renders", "/settings", "guest"], ["shows a count", "/projects", "guest"]]);
  assert.deepEqual(found.unplaced.map((x) => [x.title, x.reason]).sort(), [["clicks", "reaches 2 pages"], ["rounds", "reaches no page"]]);
});

test("a test that loads a saved sign-in is on the member journey, from the file or the Playwright project", async (t) => {
  const root = await repo(t, {
    ...APP,
    "playwright.config.ts": 'import { defineConfig } from "@playwright/test";\nexport default defineConfig({ projects: [\n  { name: "setup", testMatch: /.*\\.setup\\.ts/ },\n  { name: "signed-in", testMatch: /signed-in\\/.*\\.spec\\.ts/, use: { storageState: ".auth/user.json" } },\n  { name: "public", testMatch: /public\\/.*\\.spec\\.ts/ },\n] });\n',
    "e2e/signed-in/settings.spec.ts": 'import { test } from "@playwright/test";\ntest("saves", async ({ page }) => { await page.goto("/settings"); });\n',
    "e2e/public/home.spec.ts": 'import { test } from "@playwright/test";\ntest("loads", async ({ page }) => { await page.goto("/"); });\n',
    "e2e/public/own.spec.ts": 'import { test } from "@playwright/test";\ntest.use({ storageState: "a.json" });\ntest("mine", async ({ page }) => { await page.goto("/projects"); });\n',
  });
  const scan = await scanRepository(root);
  assert.deepEqual(scan.roles.map((r) => r.name), ["guest"], "the app itself has no sign-in code");
  const found = await findTests(root, scan);
  assert.deepEqual(found.placed.map((x) => [x.title, x.role]).sort(), [["loads", "guest"], ["mine", "member"], ["saves", "member"]]);
  const g = buildGraph({ repoName: "demo", scan, repoTests: found });
  assert.deepEqual(g.roles.map((r) => r.name), ["guest", "member"], "a signed-in test brings its journey");
  assert.equal(g.nodes.find((n) => n.id === "repo:e2e/signed-in/settings.spec.ts:saves").role, "member");
});

test("results come from reports on disk, matched by file and full title; the rest are pending", async (t) => {
  const root = await repo(t, {
    ...APP,
    "e2e/projects.spec.ts": 'import { test } from "@playwright/test";\ntest.describe("Projects", () => {\n  test("lists", async ({ page }) => { await page.goto("/projects"); });\n  test("opens", async ({ page }) => { await page.goto("/projects/1"); });\n  test("archives", async ({ page }) => { await page.goto("/projects"); });\n  test("flakes", async ({ page }) => { await page.goto("/projects"); });\n});\n',
    "src/pages/Settings.test.tsx": 'import Settings from "./Settings";\ndescribe("Settings", () => { it("renders", () => {}); it("saves", () => {}); });\n',
    "src/pages/Home.test.tsx": 'import Home from "./Home";\nit("greets", () => {});\n',
    "playwright.config.ts": 'export default { reporter: [["json", { outputFile: "out/pw.json" }]] };\n',
    "out/pw.json": { config: {}, stats: { startTime: "2026-12-02T10:00:00.000Z" }, suites: [{ title: "projects.spec.ts", file: "projects.spec.ts", specs: [], suites: [{ title: "Projects", file: "projects.spec.ts", specs: [
      { title: "lists", file: "projects.spec.ts", tests: [{ status: "expected", results: [{ status: "passed" }] }] },
      { title: "opens", file: "projects.spec.ts", tests: [{ status: "unexpected", results: [{ status: "failed", error: { message: "\u001b[31mTimed out\u001b[39m waiting for heading\n" } }] }] },
      { title: "flakes", file: "projects.spec.ts", tests: [{ status: "flaky", results: [] }] },
    ] }] }] },
    "test-results.json": { startTime: Date.parse("2026-12-03T08:00:00Z"), testResults: [{ name: `/somewhere/else/src/pages/Settings.test.tsx`, assertionResults: [
      { ancestorTitles: ["Settings"], title: "renders", status: "passed" },
      { ancestorTitles: ["Settings"], title: "saves", status: "failed", failureMessages: ["expected 1 to be 2"] },
    ] }] },
    "junit.xml": '<?xml version="1.0"?><testsuites><testsuite name="src/pages/Home.test.tsx" timestamp="2026-12-04T09:00:00"><testcase name="greets" classname="src/pages/Home.test.tsx"/></testsuite></testsuites>',
  });
  const scan = await scanRepository(root);
  const found = await findTests(root, scan);
  assert.deepEqual(found.reports.sort(), ["junit.xml", "out/pw.json", "test-results.json"]);
  const g = buildGraph({ repoName: "demo", scan, repoTests: found });
  const leaf = (title) => g.nodes.find((n) => n.source === "repo" && n.label === title);
  assert.deepEqual(["lists", "opens", "archives", "flakes", "renders", "saves", "greets"].map((x) => [x, leaf(x).status, leaf(x).reason]), [
    ["lists", "passed", "From your test run on 2 Dec"],
    ["opens", "failed", "From your test run on 2 Dec"],
    ["archives", "not-run", "Not run yet"],
    ["flakes", "passed", "From your test run on 2 Dec"],
    ["renders", "passed", "From your test run on 3 Dec"],
    ["saves", "failed", "From your test run on 3 Dec"],
    ["greets", "passed", "From your test run on 4 Dec"],
  ]);
  assert.equal(leaf("flakes").flaky, true);
  assert.equal(leaf("opens").broken.saw, "Failed in your test run on 2 Dec");
  assert.equal(leaf("opens").broken.raw, "Timed out waiting for heading");
  assert.equal(leaf("opens").page, g.nodes.find((n) => n.type === "page" && n.role === "guest" && n.path === "/projects/:id").id);
  assert.deepEqual(g.nodes.filter((n) => n.type === "test" && n.source !== "repo"), [], "no rubric leaves without the agent's suite");
});
