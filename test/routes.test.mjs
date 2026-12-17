import assert from "node:assert/strict";
import { test } from "node:test";
import { readdir } from "node:fs/promises";
import { readRoutes } from "../src/routes/index.mjs";
import { scanRepository } from "../src/scan.mjs";
import { bracketSegment, routeMatcher } from "../src/routes/paths.mjs";
import { parseJsonc, tsconfigAliases } from "../src/routes/imports.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const repo = (t, files) => tempFolder(t, "routes", files);
const pkg = (...deps) => ({ dependencies: Object.fromEntries(deps.map((d) => [d, "1.0.0"])) });
const paths = (read) => read.routes.map((r) => r.path);
const page = "export default function Page() { return null; }\n";

test("bracket segments and pattern matching", () => {
  assert.deepEqual(["[id]", "[[id]]", "[...slug]", "[[...slug]]", "[id=integer]", "plain"].map(bracketSegment), [":id", ":id", ":slug*", ":slug*", ":id", "plain"]);
  assert.ok(routeMatcher("/projects/:id").test("/projects/42"));
  assert.ok(!routeMatcher("/projects/:id").test("/projects/42/settings"));
  assert.ok(routeMatcher("/docs/:slug*").test("/docs/a/b/c"));
});

test("tsconfig paths survive globs, comments and trailing commas", async () => {
  const text = `{
    // the app's compiler settings
    "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["./src/*"], }, /* aliases */ },
    "include": ["src/**/*.ts", "http://not-a-comment"],
    "exclude": ["src/**/*.test.ts",], // tests
  }`;
  assert.deepEqual(parseJsonc(text).include, ["src/**/*.ts", "http://not-a-comment"]);
  assert.deepEqual(await tsconfigAliases(async (name) => (name === "tsconfig.json" ? text : null)), [{ prefix: "@/", exact: false, targets: ["src/"] }]);
  // A target written as a string, not a list, is a list of one; a target or
  // baseUrl of another kind is left out, never the end of the scan
  const loose = JSON.stringify({ compilerOptions: { baseUrl: 1, paths: { "@/*": "./src/*", "~/*": 5, "#lib": ["lib/index.ts", null] } } });
  assert.deepEqual(await tsconfigAliases(async (name) => (name === "tsconfig.json" ? loose : null)), [
    { prefix: "#lib", exact: true, targets: ["lib/index.ts"] },
    { prefix: "@/", exact: false, targets: ["src/"] },
  ]);
});

test("Next.js: app and pages folders, without groups, slots, private folders, intercepts or endpoints", async (t) => {
  const root = await repo(t, {
    "package.json": pkg("next", "react"),
    "app/page.tsx": page, "app/layout.tsx": page,
    "app/(marketing)/pricing/page.tsx": page,
    "app/projects/[id]/page.tsx": page,
    "app/docs/[...slug]/page.mdx": "# Docs\n",
    "app/blog/[[...slug]]/page.tsx": page,
    "app/dashboard/@stats/page.tsx": page,
    "app/@modal/(.)photo/[id]/page.tsx": page,
    "app/_components/page.tsx": page,
    "app/api/items/route.ts": "export function GET() {}\n",
    "pages/legacy/index.tsx": page, "pages/_app.tsx": page, "pages/api/old.ts": page, "pages/404.tsx": page,
  });
  const read = await readRoutes(root);
  assert.deepEqual(read.frameworks, ["next"]);
  assert.deepEqual(paths(read), ["/", "/blog/:slug*", "/dashboard", "/docs/:slug*", "/legacy", "/pricing", "/projects/:id"]);
  assert.deepEqual(read.routes.find((r) => r.path === "/projects/:id"), { path: "/projects/:id", evidence: [{ file: "app/projects/[id]/page.tsx", line: 1, kind: "next-app" }], files: ["app/projects/[id]/page.tsx"] });
});

test("React Router: <Route> trees with layouts, index and relative children, route objects, and each page's component file", async (t) => {
  const root = await repo(t, {
    "package.json": pkg("react-router-dom", "react", "vite"),
    "tsconfig.json": '{\n  // comments are allowed\n  "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["./src/*"] }, },\n}\n',
    "src/App.tsx": [
      'import { Routes, Route } from "react-router-dom";',
      'import Home from "./pages/Home";',
      'import ProtectedRoute from "@/components/ProtectedRoute";',
      'import Layout from "@/components/Layout";',
      'import Projects from "@/pages/Projects";',
      'import Project from "@/pages/Project";',
      "export const App = () => (",
      "  <Routes>",
      '    <Route path="/" element={<Home />} />',
      "    <Route element={<ProtectedRoute><Layout /></ProtectedRoute>}>",
      '      <Route path="/projects" element={<Projects />}>',
      '        <Route path=":id" element={<Project />} />',
      "      </Route>",
      "    </Route>",
      '    <Route path="*" element={<p>Not found</p>} />',
      "  </Routes>",
      ");",
    ].join("\n"),
    "src/admin.tsx": [
      'import { createBrowserRouter } from "react-router-dom";',
      'import Users from "./pages/Users";',
      "export const router = createBrowserRouter([",
      '  { path: "/admin", element: <Users />, children: [',
      "    { index: true, element: <Users /> },",
      '    { path: "audit", lazy: () => import("./pages/Audit") },',
      "  ] },",
      "]);",
    ].join("\n"),
    "src/pages/Home.tsx": page, "src/pages/Projects.tsx": page, "src/pages/Project.tsx": page, "src/pages/Users.tsx": page, "src/pages/Audit.tsx": page,
    "src/components/ProtectedRoute.tsx": page, "src/components/Layout.tsx": page,
    "src/App.test.tsx": 'render(<Route path="/from-a-test" />);\n',
  });
  const read = await readRoutes(root);
  assert.deepEqual(read.frameworks, ["router-code"]);
  assert.deepEqual(paths(read), ["/", "/admin", "/admin/audit", "/projects", "/projects/:id"]);
  const files = Object.fromEntries(read.routes.map((r) => [r.path, r.files]));
  assert.deepEqual(files, { "/": ["src/pages/Home.tsx"], "/admin": ["src/pages/Users.tsx"], "/admin/audit": ["src/pages/Audit.tsx"], "/projects": ["src/pages/Projects.tsx"], "/projects/:id": ["src/pages/Project.tsx"] });
  assert.deepEqual(read.routes.find((r) => r.path === "/projects/:id").evidence, [{ file: "src/App.tsx", line: 12, kind: "router-code" }]);
  // What shows round a page: the layouts it sits inside, outermost first
  const layouts = Object.fromEntries(read.routes.map((r) => [r.path, r.layouts ?? []]));
  assert.deepEqual(layouts, { "/": [], "/admin": [], "/admin/audit": ["src/pages/Users.tsx"], "/projects": ["src/components/Layout.tsx"], "/projects/:id": ["src/components/Layout.tsx", "src/pages/Projects.tsx"] });
});

test("React Router: a page loaded lazily in a const is its route's file", async (t) => {
  const root = await repo(t, {
    "package.json": pkg("react-router-dom", "react", "vite"),
    "src/App.tsx": [
      'import { lazy } from "react";',
      'import * as React from "react";',
      'import { Routes, Route } from "react-router-dom";',
      'const About = lazy(() => import("./pages/About"));',
      'const Contact = React.lazy(() => import("./pages/Contact").then((m) => ({ default: m.Contact })));',
      "const notLazy = load(() => import(\"./pages/Other\"));",
      "export const App = () => (",
      "  <Routes>",
      '    <Route path="about" element={<About />} />',
      '    <Route path="contact" element={<Contact />} />',
      "  </Routes>",
      ");",
    ].join("\n"),
    "src/pages/About.tsx": page, "src/pages/Contact.tsx": page, "src/pages/Other.tsx": page,
  });
  const files = Object.fromEntries((await readRoutes(root)).routes.map((r) => [r.path, r.files]));
  assert.deepEqual(files, { "/about": ["src/pages/About.tsx"], "/contact": ["src/pages/Contact.tsx"] });
});

test("Vue Router: route records with children and lazy components; not-found patterns are skipped", async (t) => {
  const root = await repo(t, {
    "package.json": pkg("vue", "vue-router"),
    "src/router.ts": [
      'import { createRouter } from "vue-router";',
      'import Home from "./views/Home.vue";',
      "export default createRouter({ routes: [",
      '  { path: "/", component: Home },',
      '  { path: "/users/:id", component: () => import("./views/User.vue"), children: [{ path: "posts", component: Home }] },',
      '  { path: "/:pathMatch(.*)*", component: Home },',
      "] });",
    ].join("\n"),
    "src/views/Home.vue": "<template />\n", "src/views/User.vue": "<template />\n",
  });
  const read = await readRoutes(root);
  assert.deepEqual(paths(read), ["/", "/users/:id", "/users/:id/posts"]);
  assert.deepEqual(read.routes.find((r) => r.path === "/users/:id").files, ["src/views/User.vue"]);
});

test("React Router framework mode: routes.ts with layout, prefix and index, plus flat routes; resource routes are skipped", async (t) => {
  const root = await repo(t, {
    "package.json": pkg("react-router", "@react-router/dev"),
    "app/routes.ts": [
      'import { type RouteConfig, route, index, layout, prefix } from "@react-router/dev/routes";',
      'import { flatRoutes } from "@react-router/fs-routes";',
      "export default [",
      '  index("pages/home.tsx"),',
      '  route("about", "pages/about.tsx"),',
      '  layout("pages/shell.tsx", [route("projects/:id", "pages/project.tsx")]),',
      '  ...prefix("admin", [index("pages/admin.tsx")]),',
      "  ...(await flatRoutes()),",
      "] satisfies RouteConfig;",
    ].join("\n"),
    "app/pages/home.tsx": page, "app/pages/about.tsx": page, "app/pages/shell.tsx": page, "app/pages/project.tsx": page, "app/pages/admin.tsx": page,
    "app/routes/blog.$slug.tsx": page,
    "app/routes/api.items.ts": "export async function loader() {}\n",
  });
  const read = await readRoutes(root);
  assert.deepEqual(paths(read), ["/", "/about", "/admin", "/blog/:slug", "/projects/:id"], "api.items has no default export: an endpoint");
  assert.deepEqual(read.routes.find((r) => r.path === "/projects/:id").files, ["app/pages/project.tsx"]);
  assert.deepEqual(read.routes.find((r) => r.path === "/projects/:id").evidence, [{ file: "app/routes.ts", line: 6, kind: "route-config" }]);
  assert.deepEqual(read.routes.find((r) => r.path === "/projects/:id").layouts, ["app/pages/shell.tsx"]);
});

test("Remix flat routes: _index, pathless layouts, opting out of nesting, folders and splats", async (t) => {
  const root = await repo(t, {
    "package.json": pkg("@remix-run/react", "@remix-run/dev"),
    "app/routes/_index.tsx": page,
    "app/routes/_auth.login.tsx": page,
    "app/routes/projects_.$id.edit.tsx": page,
    "app/routes/settings/route.tsx": page,
    "app/routes/settings/form.tsx": page,
    "app/routes/$.tsx": page,
    "app/routes/sitemap[.]xml.ts": "export function loader() {}\n",
  });
  assert.deepEqual(paths(await readRoutes(root)), ["/", "/:splat*", "/login", "/projects/:id/edit", "/settings"]);
});

test("a pages folder named like build output is an address; build output beside the pages is still left out", async (t) => {
  const next = await repo(t, {
    "package.json": pkg("next", "react"),
    "app/page.tsx": page,
    "app/vendor/orders/page.tsx": page, "app/build/page.tsx": page, "app/shop/out/page.tsx": page, "app/target/page.tsx": page, "app/coverage/page.tsx": page,
    "src/pages/dist.tsx": page,
    // Build output and dependencies at the app's root, and beside its pages
    "dist/app/stale/page.tsx": page, "build/server/app/old/page.tsx": page, "node_modules/x/app/dep/page.tsx": page, "app/node_modules/y/page.tsx": page,
  });
  assert.deepEqual(paths(await readRoutes(next)), ["/", "/build", "/coverage", "/dist", "/shop/out", "/target", "/vendor/orders"]);
  const pagesDir = await repo(t, { "package.json": pkg("next", "react"), "src/pages/index.tsx": page, "src/pages/dist.tsx": page, "src/pages/vendor/[id].tsx": page });
  assert.deepEqual(paths(await readRoutes(pagesDir)), ["/", "/dist", "/vendor/:id"]);
  const svelte = await repo(t, { "package.json": pkg("@sveltejs/kit"), "src/routes/+page.svelte": "", "src/routes/build/+page.svelte": "", "build/+page.svelte": "" });
  assert.deepEqual(paths(await readRoutes(svelte)), ["/", "/build"]);
});

test("SvelteKit, Nuxt and Astro read their page files", async (t) => {
  const svelte = await repo(t, {
    "package.json": pkg("@sveltejs/kit"),
    "src/routes/+page.svelte": "", "src/routes/(app)/projects/[id=integer]/+page.svelte": "", "src/routes/blog/[...rest]/+page.svelte": "", "src/routes/api/+server.ts": "",
  });
  assert.deepEqual(paths(await readRoutes(svelte)), ["/", "/blog/:rest*", "/projects/:id"]);
  const nuxt = await repo(t, { "package.json": pkg("nuxt"), "pages/index.vue": "", "pages/users/[id].vue": "", "pages/(admin)/audit.vue": "" });
  assert.deepEqual(paths(await readRoutes(nuxt)), ["/", "/audit", "/users/:id"]);
  const astro = await repo(t, { "package.json": pkg("astro"), "src/pages/index.astro": "", "src/pages/blog/[...slug].md": "", "src/pages/rss.xml.ts": "", "src/pages/_draft.astro": "", "src/pages/404.astro": "", "src/pages/500.md": "" });
  assert.deepEqual(paths(await readRoutes(astro)), ["/", "/blog/:slug*"]);
});

test("in a monorepo the first app with a router is read; --app picks another; evidence paths start at the repository", async (t) => {
  const root = await repo(t, {
    "package.json": { workspaces: ["packages/*", "apps/*"] },
    "packages/ui/package.json": pkg("react"),
    "apps/web/package.json": pkg("next"), "apps/web/app/page.tsx": page, "apps/web/app/pricing/page.tsx": page,
    "apps/admin/package.json": pkg("next"), "apps/admin/app/users/page.tsx": page,
    "apps/api/package.json": pkg("express"),
  });
  const scan = await scanRepository(root);
  assert.equal(scan.app, "apps/admin");
  assert.deepEqual(scan.routes.map((r) => r.path), ["/", "/users"]);
  assert.deepEqual(scan.routes.find((r) => r.path === "/users").evidence, [{ file: "apps/admin/app/users/page.tsx", line: 1, kind: "next-app" }]);
  const web = await scanRepository(root, { app: "apps/web" });
  assert.deepEqual([web.app, web.routes.map((r) => r.path)], ["apps/web", ["/", "/pricing"]]);
  await assert.rejects(scanRepository(root, { app: "apps/none" }), /--app apps\/none is not a folder/);
});

test("an app without a known router falls back to guessing, in its bundled web app", async (t) => {
  const root = await repo(t, {
    "package.json": { workspaces: ["apps/*"] },
    "apps/api/package.json": pkg("express"), "apps/api/src/server.ts": 'app.get("/healthz");\nconst page = "/from-the-api";\n',
    "apps/web/package.json": pkg("react", "vite"), "apps/web/src/main.tsx": 'if (location.pathname === "/account") render();\n',
  });
  const scan = await scanRepository(root);
  assert.deepEqual([scan.app, scan.guessed, scan.frameworks, scan.routes.map((r) => r.path)], ["apps/web", true, [], ["/", "/account"]]);
});

test("the same repository gives the same scan whatever order the file system lists it in", async (t) => {
  const root = await repo(t, {
    "package.json": pkg("next"),
    ...Object.fromEntries(["a", "b", "c", "d", "e", "f"].flatMap((x) => [[`app/${x}/page.tsx`, page], [`app/${x}/[id]/page.tsx`, page]])),
    "src/owner.ts": "export const isOwner = (a, u) => a.ownerId === u.id;\n",
    "src/auth.ts": "export const s = authClient.useSession();\n",
  });
  const shuffled = async (dir, options) => (await readdir(dir, options)).sort(() => Math.random() - 0.5);
  const plain = JSON.stringify(await scanRepository(root));
  for (let i = 0; i < 5; i++) assert.equal(JSON.stringify(await scanRepository(root, { readdir: shuffled })), plain);
});

test("routes in code: a layout with no path of its own, addresses kept by name in one place, and Base44's list of pages", async (t) => {
  const paths = async (files) => {
    const root = await tempFolder(t, "routes-named", { "package.json": { dependencies: { react: "18", "react-router-dom": "6" } }, ...files });
    return (await scanRepository(root)).routes.map((r) => r.path).filter((p) => p !== "/").sort();
  };
  assert.deepEqual(await paths({
    "src/paths.ts": 'export const ROUTES = { login: "/login", app: { home: "/home" } } as const;\nexport const TEAM_PATH = "/team";\n',
    "src/router.tsx": 'import { ROUTES, TEAM_PATH } from "./paths";\nexport const router = createBrowserRouter([{ path: ROUTES.login, element: <Login /> }, { errorElement: <Oops />, children: [{ loader: check, element: <Shell />, children: [{ path: ROUTES.app.home, element: <Home /> }, { path: TEAM_PATH, element: <Team /> }] }] }]);\n',
  }), ["/home", "/login", "/team"]);
  assert.deepEqual(await paths({
    "src/pages.config.js": 'import Dashboard from "./pages/Dashboard";\nimport Team from "./pages/Team";\nexport const PAGES = { "Dashboard": Dashboard, Team };\n',
    "src/pages/Dashboard.jsx": "export default () => <h1>Dashboard</h1>;\n", "src/pages/Team.jsx": "export default () => <h1>Team</h1>;\n",
  }), ["/Dashboard", "/Team"]);
});
