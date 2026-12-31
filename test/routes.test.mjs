import assert from "node:assert/strict";
import { test } from "node:test";
import { readdir } from "node:fs/promises";
import { readRoutes } from "../src/routes/index.mjs";
import { scanRepository } from "../src/scan.mjs";
import { bracketSegment, isPattern, paramIn, routeMatcher } from "../src/routes/paths.mjs";
import { shapeOf } from "../src/change-routes.mjs";
import { parseJsonc, resolveImport, tsconfigAliases, viteAliases } from "../src/routes/imports.mjs";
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

test("a parameter may share its segment with fixed text", () => {
  assert.deepEqual(["@[user]", "[lang]-[slug]", "post-[id=integer]", "[[lang]].html"].map(bracketSegment), ["@:user", ":lang-:slug", "post-:id", ":lang.html"]);
  assert.deepEqual(["@:user", ":lang-:slug", ":id", ":slug*", "plain", "12:30"].map(paramIn), ["part", "part", "all", "rest", null, null]);
  const at = routeMatcher("/profile/@:user");
  assert.ok(at.test("/profile/@ada"));
  assert.ok(!at.test("/profile/ada"), "the fixed text has to be there");
  assert.ok(!at.test("/profile/@"), "and something for the parameter");
  assert.ok(!at.test("/profile/@ada/posts"));
  assert.ok(routeMatcher("/:lang-:slug").test("/en-hello") && !routeMatcher("/:lang-:slug").test("/hello"));
  assert.ok(routeMatcher("/files/:name.json").test("/files/a.json"), "a segment that starts with its one parameter is still that parameter whole");
  assert.deepEqual(["/profile/@:user", "/profile", "/a/:id"].map(isPattern), [true, false, true]);
  // A renamed parameter leaves the page where it was; other fixed text is another page
  assert.equal(shapeOf("/profile/@:user"), shapeOf("/profile/@:name"));
  assert.notEqual(shapeOf("/profile/@:user"), shapeOf("/profile/:user"));
  assert.equal(shapeOf("/blog/:id/:rest*"), "/blog/:/:*");
});

test("tsconfig paths survive globs, comments and trailing commas", async () => {
  const text = `{
    // the app's compiler settings
    "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["./src/*"], }, /* aliases */ },
    "include": ["src/**/*.ts", "http://not-a-comment"],
    "exclude": ["src/**/*.test.ts",], // tests
  }`;
  assert.deepEqual(parseJsonc(text).include, ["src/**/*.ts", "http://not-a-comment"]);
  assert.deepEqual(await tsconfigAliases(async (name) => (name === "tsconfig.json" ? text : null)), [{ prefix: "@/", exact: false, targets: ["src/"] }, { prefix: "", exact: false, targets: [""] }], "and any name from its baseUrl, last");
  // With a baseUrl, "models/invoice" is the app's own file; "react" is still none of it
  const based = await tsconfigAliases(async (name) => (name === "jsconfig.json" ? '{ "compilerOptions": { "baseUrl": "src" } }' : null)), has = (file) => file === "src/models/invoice.ts";
  assert.equal(resolveImport("src/pages/index.tsx", "models/invoice", has, based), "src/models/invoice.ts");
  assert.equal(resolveImport("src/pages/index.tsx", "react", has, based), null);
  assert.equal(resolveImport("src/pages/index.tsx", "models/invoice.js", has, based), "src/models/invoice.ts", "as TypeScript has a module's import written");
  // A target written as a string, not a list, is a list of one; a target or
  // baseUrl of another kind is left out, never the end of the scan
  const loose = JSON.stringify({ compilerOptions: { baseUrl: 1, paths: { "@/*": "./src/*", "~/*": 5, "#lib": ["lib/index.ts", null] } } });
  assert.deepEqual(await tsconfigAliases(async (name) => (name === "tsconfig.json" ? loose : null)), [
    { prefix: "#lib", exact: true, targets: ["lib/index.ts"] },
    { prefix: "@/", exact: false, targets: ["src/"] },
  ]);
});

test("a baseUrl alone lets a file be named from there, and a package's name stays a package's", async () => {
  const from = async (baseUrl) => tsconfigAliases(async (name) => (name === "tsconfig.json" ? JSON.stringify({ compilerOptions: { baseUrl } }) : null));
  const files = new Set(["src/pages/user.tsx", "src/sections/user/view/index.ts"]), has = (f) => files.has(f);
  assert.equal(resolveImport("src/pages/user.tsx", "src/sections/user/view", has, await from(".")), "src/sections/user/view/index.ts");
  assert.equal(resolveImport("src/pages/user.tsx", "sections/user/view", has, await from("./src")), "src/sections/user/view/index.ts");
  assert.equal(resolveImport("src/pages/user.tsx", "react", has, await from(".")), null);
  assert.deepEqual(await from("../shared"), [], "one outside the app leads nowhere in it");
});

test("the folders an app names in its Vite config alone are followed, however they are written", async () => {
  const of = (alias, name = "vite.config.js") => viteAliases(async (asked) => (asked === name ? `import path from "path";\nexport default defineConfig(() => ({ resolve: { alias: ${alias} } }));` : null));
  const files = new Set(["src/ui/Card.jsx", "lib/index.js"]), to = async (alias, asked) => resolveImport("src/App.jsx", asked, (f) => files.has(f), await of(alias));
  for (const at of ['path.resolve(__dirname, "./src")', 'path.join(__dirname, "src")', 'resolve(process.cwd(), "src")', 'path.resolve("src")', 'fileURLToPath(new URL("./src", import.meta.url))', 'new URL("./src/", import.meta.url).pathname', '"/src"']) {
    assert.equal(await to(`{ "@": ${at} }`, "@/ui/Card"), "src/ui/Card.jsx", at);
    assert.equal(await to(`[{ find: "@", replacement: ${at} }]`, "@/ui/Card"), "src/ui/Card.jsx", at);
  }
  assert.equal(await to('{ lib: path.resolve(__dirname, "lib") }', "lib"), "lib/index.js", "the name by itself too");
  assert.equal(await to('[{ find: /^src(.+)/, replacement: path.resolve(process.cwd(), "src/$1") }]', "src/ui/Card"), "src/ui/Card.jsx");
  assert.equal(await to('[{ find: /^@\\//, replacement: "/src/" }]', "@/ui/Card"), "src/ui/Card.jsx");
  // A package under another's name leads to no file, a folder beside the app out of it; one worked out as it runs isn't told
  assert.deepEqual((await of('{ shared: path.resolve(__dirname, "../shared"), "@": folder("src") }')).map((a) => [a.prefix, a.targets]), [["shared", ["../shared"]], ["shared/", ["../shared/"]]]);
  assert.deepEqual(await viteAliases(async () => null), []);
});

test("an alias for the app's own folder, as Next.js writes it with no src folder, leads into the app", async () => {
  const aliases = await tsconfigAliases(async (name) => (name === "tsconfig.json" ? '{ "compilerOptions": { "paths": { "@/*": ["./*"] } } }' : null));
  assert.deepEqual(aliases, [{ prefix: "@/", exact: false, targets: [""] }]);
  const files = new Set(["app/products/page.tsx", "components/products/ProductsView.tsx"]);
  assert.equal(resolveImport("app/products/page.tsx", "@/components/products/ProductsView", (f) => files.has(f), aliases), "components/products/ProductsView.tsx");
  // A file imported for its text or its address, as Vite writes it, is that file
  assert.equal(resolveImport("src/routes/index.tsx", "../../public/index.html?raw", (f) => f === "public/index.html"), "public/index.html");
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

test("React Router: routes a component declares under a path ending in /* are at that path, not at the root", async (t) => {
  const routesIn = (...lines) => ['import { Routes, Route } from "react-router-dom";', ...lines].join("\n");
  const root = await repo(t, {
    "package.json": pkg("react-router-dom", "react", "vite"),
    "src/main.tsx": 'import App from "./App";\nrender(<App />);\n',
    "src/App.tsx": routesIn(
      'import Home from "./pages/Home";',
      'import Protected from "./components/Protected";',
      'import Settings from "./settings/Settings";',
      "export default function App() {",
      "  return (",
      "    <Routes>",
      '      <Route path="/" element={<Home />} />',
      '      <Route path="settings/*" element={<Protected><Settings /></Protected>} />',
      "    </Routes>",
      "  );",
      "}",
    ),
    // The mounted component renders its routes from another file
    "src/settings/Settings.tsx": 'import Shell from "../components/Shell";\nimport SettingsRoutes from "./SettingsRoutes";\nexport default function Settings() { return <Shell><SettingsRoutes /></Shell>; }\n',
    "src/settings/SettingsRoutes.tsx": routesIn(
      'import { lazy } from "react";',
      'import Overview from "./Overview";',
      'import Profile from "./Profile";',
      'import Billing from "./Billing";',
      'const Team = lazy(() => import("./Team"));',
      "export default function SettingsRoutes() {",
      "  return (",
      "    <Routes>",
      "      <Route index element={<Overview />} />",
      '      <Route path="profile" element={<Profile />} />',
      '      <Route path="/billing" element={<Billing />} />',
      '      <Route path="team/*" element={<Team />} />',
      "    </Routes>",
      "  );",
      "}",
    ),
    "src/settings/Team.tsx": routesIn(
      'import Member from "./Member";',
      'export default function Team() { return <Routes><Route path=":member" element={<Member />} /></Routes>; }',
    ),
    "src/settings/Overview.tsx": page, "src/settings/Profile.tsx": page, "src/settings/Billing.tsx": page, "src/settings/Member.tsx": page,
    "src/pages/Home.tsx": page, "src/components/Protected.tsx": page, "src/components/Shell.tsx": page,
  });
  const read = await readRoutes(root);
  assert.deepEqual(paths(read), ["/", "/settings", "/settings/billing", "/settings/profile", "/settings/team/:member"], "none of them at the root, and the /* itself is no page beside them");
  const profile = read.routes.find((r) => r.path === "/settings/profile");
  assert.deepEqual(profile.evidence, [{ file: "src/settings/SettingsRoutes.tsx", line: 11, kind: "router-code" }]);
  assert.deepEqual(profile.files, ["src/settings/Profile.tsx"]);
  assert.deepEqual(profile.layouts, ["src/settings/Settings.tsx"], "the component that mounts them shows round them");
  assert.deepEqual(read.routes.find((r) => r.path === "/settings/team/:member").files, ["src/settings/Member.tsx"]);
});

test("React Router: a component with routes is at every path that mounts it, and at the root only when it is rendered there too", async (t) => {
  const routesIn = (...lines) => ['import { Routes, Route } from "react-router-dom";', ...lines].join("\n");
  const prefs = routesIn('import Theme from "./Theme";', 'export default function Prefs() { return <Routes><Route path="/" element={<Theme />} /><Route path="theme" element={<Theme />} /></Routes>; }');
  const app = (extra = "") => routesIn(
    'import Prefs from "./Prefs";',
    'import Help from "./Help";',
    "export default function App() {",
    "  return (",
    "    <>",
    "      <Routes>",
    '        <Route path="account/*" element={<Prefs />} />',
    '        <Route path="settings/*" Component={Prefs} />',
    '        <Route path="help/*" element={<Help />} />',
    "      </Routes>",
    `      ${extra}`,
    "    </>",
    "  );",
    "}",
  );
  const files = {
    "package.json": pkg("react-router-dom", "react", "vite"),
    "src/Prefs.tsx": prefs, "src/Theme.tsx": page,
    // A mounted component with no routes of its own keeps its /* as today
    "src/Help.tsx": page,
  };
  const twice = await readRoutes(await repo(t, { ...files, "src/App.tsx": app() }));
  assert.deepEqual(paths(twice), ["/account", "/account/theme", "/help/:splat*", "/settings", "/settings/theme"]);
  // Rendered bare beside the routes as well: its routes are at the root too
  const bare = await readRoutes(await repo(t, { ...files, "src/App.tsx": app("<Prefs />") }));
  assert.deepEqual(paths(bare), ["/", "/account", "/account/theme", "/help/:splat*", "/settings", "/settings/theme", "/theme"]);
  // Named by another file that is at the root, in a route that doesn't end in /*
  const other = await readRoutes(await repo(t, { ...files, "src/App.tsx": app(), "src/Embedded.tsx": routesIn('import Prefs from "./Prefs";', 'export const Embedded = () => <Routes><Route path="/prefs" element={<Prefs />} /></Routes>;') }));
  assert.deepEqual(paths(other), ["/", "/account", "/account/theme", "/help/:splat*", "/prefs", "/settings", "/settings/theme", "/theme"]);
  // Route objects mount the same way
  const objects = await readRoutes(await repo(t, { ...files, "src/App.tsx": ['import { createBrowserRouter } from "react-router-dom";', 'import Prefs from "./Prefs";', "export const router = createBrowserRouter([", '  { path: "/", element: <p>Home</p> },', '  { path: "/me/*", element: <Prefs /> },', '  { path: "/lazy/*", lazy: () => import("./Prefs") },', "]);"].join("\n") }));
  assert.deepEqual(paths(objects), ["/", "/lazy", "/lazy/theme", "/me", "/me/theme"]);
});

test("React Router: a mounted file that only hands on another's component is followed to it", async (t) => {
  const routesIn = (...lines) => ['import { Routes, Route } from "react-router-dom";', ...lines].join("\n");
  const inner = (name, ...routes) => routesIn('import Leaf from "@/components/Leaf";', `export default function ${name}() { return <Routes>${routes.map((r) => `<Route ${r} element={<Leaf />} />`).join("")}</Routes>; }`);
  const root = await repo(t, {
    "package.json": pkg("react-router-dom", "react", "vite"),
    "tsconfig.json": { compilerOptions: { paths: { "@/*": ["./src/*"] } } },
    "src/main.tsx": 'import App from "./App";\nrender(<App />);\n',
    "src/App.tsx": routesIn(
      'import Home from "./pages/Home";',
      'import Frame from "./components/Frame";',
      'import Desk from "./pages/Desk";',
      'import Shop from "./pages/Shop";',
      'import Notes from "./pages/Notes";',
      'import Vault from "./pages/Vault";',
      'import { Club, Guild as Hall } from "./areas";',
      'import * as Areas from "./areas";',
      "const Wrapped = Vault;",
      "export default function App() {",
      "  return (",
      "    <Routes>",
      '      <Route path="/" element={<Frame><Home /></Frame>} />',
      '      <Route path="/desk/*" element={<Frame><Desk /></Frame>} />',
      '      <Route path="/shop/*" element={<Shop />} />',
      '      <Route path="/notes/*" element={<Notes />} />',
      '      <Route path="/vault/*" element={<Wrapped />} />',
      '      <Route path="/club/*" element={<Club />} />',
      '      <Route path="/hall/*" element={<Hall />} />',
      '      <Route path="/yard/*" element={<Areas.Yard />} />',
      "    </Routes>",
      "  );",
      "}",
    ),
    // export default of an imported name, whose component renders the routes from a third file
    "src/pages/Desk.tsx": "import DeskArea from '@/components/desk/DeskArea';\n\n// The same component, from the pages folder\nexport default DeskArea;\n",
    "src/components/desk/DeskArea.tsx": 'import DeskRoutes from "./DeskRoutes";\nexport default function DeskArea() { return <main><DeskRoutes kind="a" /></main>; }\n',
    "src/components/desk/DeskRoutes.tsx": inner("DeskRoutes", "index", 'path="inbox"', 'path="inbox/:item"'),
    "src/pages/Shop.tsx": 'export { default } from "../components/ShopRoutes";\n',
    "src/components/ShopRoutes.tsx": inner("ShopRoutes", 'path="/"', 'path="cart"'),
    // a const of the import, exported
    "src/pages/Notes.tsx": 'import NotesRoutes from "../components/NotesRoutes";\nconst Notes = NotesRoutes;\nexport default Notes;\n',
    "src/components/NotesRoutes.tsx": inner("NotesRoutes", 'path="drafts"'),
    // wrapped on its way out
    "src/pages/Vault.tsx": 'import { guarded } from "../guard";\nimport VaultRoutes from "../components/VaultRoutes";\nconst started = guarded(VaultRoutes);\nexport default guarded(VaultRoutes);\n',
    "src/guard.ts": "export const guarded = (C) => C;\n",
    "src/components/VaultRoutes.tsx": inner("VaultRoutes", 'path="keys"'),
    // a list of exports: each name leads to its own file, not to all of them
    "src/areas/index.ts": 'export * from "./more";\nexport { default as Club } from "./ClubRoutes";\nimport GuildRoutes from "./GuildRoutes";\nexport { GuildRoutes as Guild };\n',
    "src/areas/more.ts": 'export { YardRoutes as Yard } from "./YardRoutes";\nexport const unrelated = 1;\n',
    "src/areas/ClubRoutes.tsx": inner("ClubRoutes", 'path="members"'),
    "src/areas/GuildRoutes.tsx": inner("GuildRoutes", 'path="ranks"'),
    "src/areas/YardRoutes.tsx": inner("YardRoutes", 'path="beds"').replace("export default function", "export function"),
    "src/pages/Home.tsx": page, "src/components/Frame.tsx": page, "src/components/Leaf.tsx": page,
  });
  const read = await readRoutes(root);
  assert.deepEqual(paths(read), ["/", "/club/members", "/desk", "/desk/inbox", "/desk/inbox/:item", "/hall/ranks", "/notes/drafts", "/shop", "/shop/cart", "/vault/keys", "/yard/beds"], "every one under the path that mounts it, none at the root");
  const home = read.routes.find((r) => r.path === "/");
  assert.deepEqual(home.evidence, [{ file: "src/App.tsx", line: 14, kind: "router-code" }], "Home is the app's own / alone");
  assert.deepEqual(home.files, ["src/pages/Home.tsx"]);
  const inbox = read.routes.find((r) => r.path === "/desk/inbox");
  assert.deepEqual(inbox.evidence, [{ file: "src/components/desk/DeskRoutes.tsx", line: 3, kind: "router-code" }]);
  assert.deepEqual(inbox.layouts, ["src/components/desk/DeskArea.tsx"], "the component the page file hands on shows round them, not the page file");
});

test("React Router: routes named only from inside a mounted component stay under it, and routes nothing leads to are still pages", async (t) => {
  const routesIn = (...lines) => ['import { Routes, Route } from "react-router-dom";', ...lines].join("\n");
  const files = {
    "package.json": pkg("react-router-dom", "react", "vite"),
    "src/main.tsx": 'import App from "./App";\nrender(<App />);\n',
    "src/App.tsx": routesIn(
      'import Home from "./Home";',
      'import Portal from "./Portal";',
      'export default function App() { return <Routes><Route path="/" element={<Home />} /><Route path="/portal/*" element={<Portal />} /></Routes>; }',
    ),
    // No tag leads from the mounted component to the routes: it picks them from a list
    "src/Portal.tsx": 'import { createElement } from "react";\nimport Staff from "./StaffRoutes";\nimport Guest from "./GuestRoutes";\nconst kinds = { staff: Staff, guest: Guest };\nexport default function Portal({ kind }) { return createElement(kinds[kind]); }\n',
    "src/StaffRoutes.tsx": routesIn('import Leaf from "./Leaf";', 'export default function StaffRoutes() { return <Routes><Route index element={<Leaf />} /><Route path="rota" element={<Leaf />} /></Routes>; }'),
    "src/GuestRoutes.tsx": routesIn('import Leaf from "./Leaf";', 'export default function GuestRoutes() { return <Routes><Route path="visit" element={<Leaf />} /></Routes>; }'),
    "src/Home.tsx": page, "src/Leaf.tsx": page,
  };
  const under = await readRoutes(await repo(t, files));
  assert.deepEqual(paths(under), ["/", "/portal", "/portal/rota", "/portal/visit"]);
  assert.deepEqual(under.routes.find((r) => r.path === "/").evidence.map((e) => e.file), ["src/App.tsx"]);
  assert.deepEqual(under.routes.find((r) => r.path === "/portal/rota").layouts, ["src/Portal.tsx"]);
  // Named at the root as well: that is a place it is known to show, and it is not guessed into the mount beside it
  const both = await readRoutes(await repo(t, { ...files, "src/main.tsx": 'import App from "./App";\nimport Guest from "./GuestRoutes";\nrender(<><App /><Guest /></>);\n' }));
  assert.deepEqual(paths(both), ["/", "/portal", "/portal/rota", "/visit"]);
  // Two files that name only each other, and nothing else names them: where
  // they show is not known, and their routes are kept as pages all the same
  const loop = await readRoutes(await repo(t, { ...files,
    "src/Orphan.tsx": routesIn('import Leaf from "./Leaf";', 'import { helper } from "./orphan-helper";', 'export default function Orphan() { helper(); return <Routes><Route path="lost" element={<Leaf />} /></Routes>; }'),
    "src/orphan-helper.ts": 'import Orphan from "./Orphan";\nexport const helper = () => Orphan;\n',
  }));
  assert.deepEqual(paths(loop), ["/", "/lost", "/portal", "/portal/rota", "/portal/visit"]);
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

test("React Router: a lazy page inside a component of the routes file is its route's file", async (t) => {
  const root = await repo(t, {
    "package.json": pkg("react-router-dom", "react", "vite"),
    "src/App.tsx": [
      'import * as React from "react";',
      'import { Routes, Route } from "react-router-dom";',
      'import { Loading } from "./Loading";',
      'const Learn = React.lazy(() => import("./pages/Learn").then((m) => ({ default: m.Learn })));',
      'const Play = React.lazy(() => import("./pages/Play"));',
      "function LearnWithLoading() { return <React.Suspense fallback={<Loading />}><Learn /></React.Suspense>; }",
      "const PlayWithLoading = () => <React.Suspense fallback={<Loading />}><Play /></React.Suspense>;",
      "const Both = () => <React.Suspense><Learn /><Play /></React.Suspense>;",
      "export const App = () => (",
      "  <Routes>",
      '    <Route path="learn" element={<LearnWithLoading />} />',
      '    <Route path="play" element={<PlayWithLoading />} />',
      '    <Route path="both" element={<Both />} />',
      "  </Routes>",
      ");",
    ].join("\n"),
    "src/Loading.tsx": "export const Loading = () => <p>Loading</p>;\n",
    "src/pages/Learn.tsx": page, "src/pages/Play.tsx": page,
  });
  const files = Object.fromEntries((await readRoutes(root)).routes.map((r) => [r.path, r.files]));
  assert.deepEqual(files, { "/learn": ["src/pages/Learn.tsx"], "/play": ["src/pages/Play.tsx"], "/both": [] });
});

test("React Router: JSX in plain .js files is read, as Create React App writes it", async (t) => {
  const dir = await repo(t, {
    "package.json": pkg("react-router-dom", "react-scripts"),
    "src/App.js": 'import { Switch, Route } from "react-router-dom";\nimport About from "./About";\nexport default function App() { return <Switch><Route exact path="/about" component={About} /></Switch>; }\n',
    "src/About.js": "export default function About() { return <p>Hi</p>; }\n",
  });
  const read = await scanRepository(dir);
  assert.equal(read.guessed, false);
  assert.deepEqual(read.routes.find((r) => r.path === "/about").files, ["src/About.js"]);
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

test("TanStack file routes: a page's layouts are the routes its id goes on from, one with no address of its own too", async (t) => {
  const route = (id) => `import { createFileRoute } from "@tanstack/react-router";\nexport const Route = createFileRoute("${id}")({ component: () => null });\n`;
  const read = await readRoutes(await tempFolder(t, "routes-tanstack", {
    "package.json": { dependencies: { "@tanstack/react-router": "1" } },
    "src/routes/_app/route.tsx": route("/_app"),
    "src/routes/_app/index.tsx": route("/_app/"),
    "src/routes/_app/tasks/index.tsx": route("/_app/tasks/"),
    "src/routes/_app/settings/route.tsx": route("/_app/settings"),
    "src/routes/_app/settings/index.tsx": route("/_app/settings/"),
    "src/routes/_app/settings/account.tsx": route("/_app/settings/account"),
    "src/routes/posts.tsx": route("/posts"),
    "src/routes/posts.$id.tsx": route("/posts/$id"),
    "src/routes/posts_.$id.edit.tsx": route("/posts_/$id/edit"),
    "src/routes/(auth)/sign-in.tsx": route("/(auth)/sign-in"),
  }));
  const app = "src/routes/_app/route.tsx";
  assert.deepEqual(Object.fromEntries(read.routes.map((r) => [r.path, r.layouts ?? []])), {
    // A layout at its page's own address is the page's file, and is said once
    "/": [], "/posts": [], "/posts/:id": ["src/routes/posts.tsx"], "/posts/:id/edit": [], "/settings": [app],
    "/settings/account": [app, "src/routes/_app/settings/route.tsx"], "/sign-in": [], "/tasks": [app],
  });
});

test("SvelteKit, Nuxt and Astro read their page files", async (t) => {
  const svelte = await repo(t, {
    "package.json": pkg("@sveltejs/kit"),
    "src/routes/+page.svelte": "", "src/routes/(app)/projects/[id=integer]/+page.svelte": "", "src/routes/blog/[...rest]/+page.svelte": "", "src/routes/api/+server.ts": "",
  });
  assert.deepEqual(paths(await readRoutes(svelte)), ["/", "/blog/:rest*", "/projects/:id"]);
  // A parameter inside a segment, beside fixed text
  const inside = await repo(t, { "package.json": pkg("@sveltejs/kit"), "src/routes/+page.svelte": "", "src/routes/profile/@[user]/+page.svelte": "", "src/routes/[lang]-[slug]/+page.svelte": "" });
  assert.deepEqual(paths(await readRoutes(inside)), ["/", "/:lang-:slug", "/profile/@:user"]);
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
