// Pages where the app says they are (F8): the base its config or router
// names, and paths that are files, never pages
import assert from "node:assert/strict";
import { test } from "node:test";
import { appPath, baseOf, inPage, pageHref } from "../src/app-base.mjs";
import { notAPage } from "../src/routes/paths.mjs";
import { scanRepository } from "../src/scan.mjs";
import { snapshot } from "../src/screen.mjs";
import { borrowAim, noneAsked, pictureKey, sentHome, shownNotFound, wantedPictures } from "../src/pictures.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const APP = 'import { Routes, Route } from "react-router-dom";\nexport const App = () => (<Routes><Route path="/" element={<a />} /><Route path="/login" element={<a />} /><Route path="/boards" element={<a />} /></Routes>);\n';
const baseIn = async (t, files) => (await scanRepository(await tempFolder(t, "app-base", { "package.json": { name: "x", dependencies: { "react-router-dom": "6" } }, "src/App.tsx": APP, ...files }))).base ?? "";

test("the base is read where the app writes it out: Vite's base, Next's basePath, Astro's base, a router's basename, a hash router", async (t) => {
  assert.equal(await baseIn(t, {}), "", "none");
  assert.equal(await baseIn(t, { "vite.config.ts": 'export default defineConfig({ plugins: [react()], base: "/app/" });\n' }), "/app/");
  assert.equal(await baseIn(t, { "vite.config.js": "export default { base: '/app' }\n" }), "/app/", "Vite serves it with its slash");
  assert.equal(await baseIn(t, { "vite.config.ts": 'export default { base: "/" }\n' }), "", "the root is none");
  assert.equal(await baseIn(t, { "vite.config.ts": 'export default { base: "./" }\n' }), "", "a relative base is served at the root in development");
  assert.equal(await baseIn(t, { "vite.config.ts": "export default { base: env.VITE_PUBLIC_PATH }\n" }), "", "a setting's value isn't read");
  assert.equal(await baseIn(t, { "vite.config.ts": '// base: "/old/",\nexport default { database: "/x" }\n' }), "", "a comment, or another key ending in base, isn't it");
  assert.equal(await baseIn(t, { "next.config.mjs": "const nextConfig = { basePath: '/docs', reactStrictMode: true };\nexport default nextConfig;\n" }), "/docs");
  assert.equal(await baseIn(t, { "astro.config.mjs": "export default defineConfig({\n  site: 'https://a.test',\n  base: '/guide',\n});\n" }), "/guide", "Astro's own");
  assert.equal(await baseIn(t, { "src/main.tsx": 'root.render(<BrowserRouter basename="/portal"><App /></BrowserRouter>);\n' }), "/portal");
  const own = { "src/route.ts": 'export const route = () => window.location.hash.slice(1) || "/";\n' };
  const plain = { "package.json": { name: "x" }, "src/App.tsx": "export const App = () => null;\n" };
  assert.equal(await baseIn(t, { ...plain, "vite.config.ts": 'export default { base: "/app/" }\n', ...own }), "/app/#", "a hash router of the app's own");
  assert.equal(await baseIn(t, { ...own, "src/main.tsx": 'import { BrowserRouter } from "react-router-dom";\n' }), "", "not beside a router that says otherwise");
  assert.equal(await baseIn(t, { ...plain, ...own, "next.config.mjs": "export default {};\n" }), "", "nor in an app its framework routes");
  assert.equal(await baseIn(t, { ...plain, "src/open.ts": 'export const section = () => window.location.hash.slice(1) || "intro";\n' }), "", "a place on a page is no route");
  assert.equal(await baseIn(t, { "src/main.tsx": 'const router = createBrowserRouter(routes, { basename: "/portal" });\n' }), "/portal");
  assert.equal(await baseIn(t, { "src/main.tsx": "<BrowserRouter basename={import.meta.env.BASE_URL}><App /></BrowserRouter>\n", "vite.config.ts": 'export default { base: "/app/" }\n' }), "/app/", "a basename from Vite's own is Vite's");
  assert.equal(await baseIn(t, { "src/main.tsx": '<BrowserRouter basename="/app"><App /></BrowserRouter>\n', "vite.config.ts": 'export default { base: "/app/" }\n' }), "/app/", "the same as Vite's keeps Vite's slash");
  assert.equal(await baseIn(t, { "src/router.ts": 'export default createRouter({ history: createWebHistory("/admin/"), routes });\n' }), "/admin");
  assert.equal(await baseIn(t, { "src/main.tsx": "root.render(<HashRouter><App /></HashRouter>);\n" }), "/#", "a hash router at the root");
  assert.equal(await baseIn(t, { "src/main.tsx": "root.render(<HashRouter><App /></HashRouter>);\n", "vite.config.ts": "export default { base: '/board/' }\n" }), "/board/#", "and under Vite's base");
  assert.equal(await baseIn(t, { "src/main.test.tsx": '<BrowserRouter basename="/test">\n' }), "", "never from a test");
});

test("a page is opened under the base and read back to the app's own path", () => {
  const cases = [
    ["", "/login", "http://127.0.0.1:5173/login"],
    ["/app/", "/login", "http://127.0.0.1:5173/app/login"],
    ["/app/", "/", "http://127.0.0.1:5173/app/"],
    ["/docs", "/", "http://127.0.0.1:5173/docs"],
    ["/docs", "/a?tab=2", "http://127.0.0.1:5173/docs/a?tab=2"],
    ["/#", "/", "http://127.0.0.1:5173/#/"],
    ["/app/#", "/boards/12", "http://127.0.0.1:5173/app/#/boards/12"],
  ];
  for (const [base, path, href] of cases) {
    assert.equal(pageHref(path, "http://127.0.0.1:5173", base), href, `${path} under ${base || "no base"}`);
    assert.equal(appPath(href, base), path.split("?")[0], `${href} read back`);
  }
  assert.equal(pageHref("/login", "http://127.0.0.1:5173/anything", "/app/"), "http://127.0.0.1:5173/app/login", "at the app's origin, whatever address it was given");
  assert.equal(pageHref("http://elsewhere.test/x", "http://127.0.0.1:5173", "/app/"), "http://elsewhere.test/x", "an address is its own");
  assert.equal(appPath("http://127.0.0.1:5173/app", "/app/"), "/", "Home, without its slash");
  assert.equal(appPath("http://127.0.0.1:5173/app/boards/", "/app/"), "/boards");
  assert.equal(appPath("http://127.0.0.1:5173/login", "/app/"), "/login", "outside the base, its own path");
  assert.equal(appPath("http://127.0.0.1:5173/app/", "/app/#"), "/", "a hash router with no hash yet is at Home");
  assert.equal(appPath("http://127.0.0.1:5173/app/#/login?next=%2Fboards", "/app/#"), "/login");
  assert.equal(appPath("http://127.0.0.1:5173/other/#/login", "/app/#"), "/other", "outside its base, the hash says nothing");
  assert.equal(appPath("not an address", "/app/"), null);
  assert.equal(inPage("http://127.0.0.1:5173/app/#/boards?x=1"), "/app/#/boards?x=1");
  assert.equal(baseOf({ vite: "/app/", router: "/app/admin" }), "/app/admin", "a router's basename under Vite's base is where its pages are");
  assert.equal(baseOf({ next: "/docs", router: null }), "/docs");
});

test("a path that names a file is no page; a page's own extension, a dot in a name and a parameter's are", () => {
  for (const path of ["/sw.js", "/firebase-messaging-sw.js", "/manifest.webmanifest", "/site.webmanifest", "/sitemap.xml", "/robots.txt", "/data.json", "/logo.png", "/src/components/Panel.tsx", "/terms/privacy.md", "/styles.css?v=2", "/feed.rss/"]) assert.equal(notAPage(path), true, path);
  for (const path of ["/", "/login", "/index.html", "/legacy/page.php", "/v1.2/notes", "/@jane.doe", "/files/prefix:name.txt", "/docs/:slug.json", null]) assert.equal(notAPage(path), false, String(path));
});

test("the scan keeps a service worker's script, a manifest and a source file out of the pages, and a framework's route that is a file", async (t) => {
  const guessed = await tempFolder(t, "app-base-sw", {
    "package.json": { name: "x", dependencies: { react: "19", firebase: "11" } },
    "src/main.tsx": "navigator.serviceWorker.register('/sw.js');\nnavigator.serviceWorker.register('/firebase-messaging-sw.js');\nconst pages = ['/about', '/admin'];\n",
    "src/pwa/precache.ts": "export const ASSETS = ['/', '/manifest.webmanifest', '/src/components/Panel.tsx', '/v1.2/notes'];\n",
  });
  assert.deepEqual((await scanRepository(guessed)).routes.map((r) => r.path), ["/", "/about", "/admin", "/v1.2/notes"]);
  const next = await tempFolder(t, "app-base-next", {
    "package.json": { name: "x", dependencies: { next: "15" } },
    "pages/index.tsx": "export default function Home() { return null; }\n",
    "pages/sitemap.xml.tsx": "export default function Sitemap() { return null; }\n",
    "pages/about.tsx": "export default function About() { return null; }\n",
  });
  assert.deepEqual((await scanRepository(next)).routes.map((r) => r.path), ["/", "/about"]);
});

const at = (s) => new Date(Date.UTC(2026, 11, 19, 12, 0, s)).toISOString();
test("a sign-in is never judged by a file, even a picture of one kept before the scan knew it, and its check is told the base", () => {
  const graph = { base: "/app/", roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account", signin: "none" }], nodes: [], edges: [] };
  const p = new Map([
    [pictureKey("guest", "/sw.js"), { role: "guest", path: "/sw.js", status: "gate", at: at(10) }],
    [pictureKey("guest", "/manifest.webmanifest"), { role: "guest", path: "/manifest.webmanifest", status: "redirected", landed: "/login", at: at(10) }],
    [pictureKey("guest", "/login"), { role: "guest", path: "/login", status: "gate", at: at(10) }],
  ]);
  assert.equal(borrowAim(graph, p), null, "nothing but files and the sign-in page: no page to judge by");
  p.set(pictureKey("guest", "/boards"), { role: "guest", path: "/boards", status: "redirected", landed: "/login", at: at(10) });
  assert.deepEqual(borrowAim(graph, p), { who: "member", paths: ["/boards"], kept: ["/boards"], seen: {}, base: "/app/" });
});

// `if (!user) router.push("/")`: a visitor sent up to Home, where nothing
// asks to sign in, is a reason to judge a sign-in by opening the page, not
// proof of a gate
test("a visitor sent home is a page a sign-in is judged by, but only one sent up, never to another page or a way in", () => {
  const guest = (path, status, landed) => [pictureKey("guest", path), { role: "guest", path, status, ...(landed ? { landed } : {}), at: at(10) }];
  assert.equal(sentHome(guest("/dashboard", "redirected", "/")[1]), true);
  assert.equal(sentHome(guest("/app/settings", "redirected", "/app")[1]), true, "to a page above it");
  assert.equal(sentHome(guest("/old", "redirected", "/new")[1]), false, "to another place: a redirect for everyone");
  assert.equal(sentHome(guest("/docs", "redirected", "/docs/intro")[1]), false, "down, not up");
  assert.equal(sentHome(guest("/dashboard", "redirected", "/login")[1]), false, "to a sign-in: that is stopped, not sent home");
  assert.equal(sentHome(guest("/sign-up", "redirected", "/")[1]), false, "a way in");
  assert.equal(sentHome(guest("/pricing", "captured")[1]), false, "opened");
  const graph = { roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account", signin: "none" }], nodes: [], edges: [] };
  const p = new Map([guest("/", "captured"), guest("/pricing", "captured"), guest("/dashboard", "redirected", "/"), guest("/settings", "redirected", "/")]);
  assert.equal(noneAsked(p, ["/", "/pricing", "/dashboard"]), false, "a page that sent a visitor home is not 'nothing asks'");
  assert.deepEqual(borrowAim(graph, p), { who: "member", paths: ["/dashboard", "/settings"], kept: [], seen: {} }, "its pages judge a sign-in");
  p.set(...guest("/billing", "gate"));
  assert.deepEqual(borrowAim(graph, p).paths, ["/billing"], "a page a visitor was stopped at comes first, and alone");
});

// A guard that draws the app's not-found page in place of a declared page
test("a visitor shown the app's not-found page at a declared page is a reason to look, judged by that screen again", () => {
  const gone = (path, screen = "k1") => [pictureKey("guest", path), { role: "guest", path, status: "failed", reason: "Showed the app's not-found page", ...(screen ? { screen } : {}), at: at(10) }];
  assert.equal(shownNotFound(gone("/protected")[1]), true);
  assert.equal(shownNotFound(gone("/protected", null)[1]), false, "its screen wasn't kept: nothing to judge by");
  assert.equal(shownNotFound(gone("/boards/:id")[1]), false, "a pattern page");
  assert.equal(shownNotFound(gone("/login")[1]), false, "a way in");
  assert.equal(shownNotFound({ ...gone("/protected")[1], reason: "Answered HTTP 500" }), false);
  const page = (path) => ({ id: path, type: "page", path, label: path, evidence: [{ kind: "source" }], views: {} });
  const graph = { roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account", signin: "none" }], nodes: [page("/"), page("/protected"), page("/linked")], edges: [] };
  const p = new Map([[pictureKey("guest", "/"), { role: "guest", path: "/", status: "captured", at: at(10) }], gone("/protected")]);
  assert.equal(noneAsked(p, ["/", "/protected"]), false, "a page that shows a visitor not-found is not 'nothing asks'");
  assert.equal(noneAsked(p, ["/"]), true, "a page the journey doesn't have says nothing");
  assert.deepEqual(borrowAim(graph, p), { who: "member", paths: ["/protected"], kept: [], seen: { "/protected": "k1" }, notFound: ["/protected"] });
  const noSource = { ...graph, nodes: [page("/"), { ...page("/protected"), evidence: [] }] };
  assert.equal(borrowAim(noSource, p), null, "a page only a link found may simply not exist");
});

test("a pattern page's address, from a picture taken under the base, is the app's own path again", () => {
  const node = { id: "route:guest:/boards/:id", type: "page", role: "guest", path: "/boards/:id", label: "Board", status: "source-only", reason: null, evidence: [] };
  const key = pictureKey("guest", "/boards/:id");
  for (const [base, url] of [["/app/", "http://127.0.0.1:5173/app/boards/12"], ["/app/#", "http://127.0.0.1:5173/app/#/boards/12"], ["", "http://127.0.0.1:5173/boards/12"]]) {
    const graph = { ...(base ? { base } : {}), roles: [{ name: "guest", kind: "account" }], nodes: [node], edges: [] };
    const pictures = new Map([[key, { role: "guest", path: "/boards/:id", status: "captured", url, at: at(10), links: [] }]]);
    assert.deepEqual(wantedPictures(graph, pictures, { again: new Set([key]) }).map((t) => t.url), ["/boards/12"], base || "no base");
  }
});

test("what a browser's screen shows is read at the app's own path under the base", async () => {
  const page = (url) => ({ url: () => url, evaluate: async () => ({ text: "Log in", own: "Log in", heading: "Log in", dialog: "", selected: [], overlay: false }), waitForLoadState: async () => {} });
  assert.equal((await snapshot(page("http://127.0.0.1:5173/app/#/login"), "/app/#")).path, "/login");
  assert.equal((await snapshot(page("http://127.0.0.1:5173/app/boards/"), "/app/")).path, "/boards");
  assert.equal((await snapshot(page("http://127.0.0.1:5173/app/boards/"))).path, "/app/boards", "no base: the address's own path, as before");
});
