import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { scanRepository } from "../src/scan.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const repo = (t, files) => tempFolder(t, "scan", files);

test("routes come from app code with file and line; test sources and endpoints are skipped", async (t) => {
  const root = await repo(t, {
    "src/routes.ts": 'export const paths = {\n  about: "/about",\n  item: "/items/:id",\n  api: "/api/items",\n  logo: "/logo.svg",\n};\n',
    "src/match.ts": "export const article = /^\\/articles\\/([^/]+)$/;\n",
    "src/routes.test.ts": 'it("opens", () => visit("/from-a-unit-test"));\n',
    "src/__tests__/nav.ts": 'visit("/from-a-test-folder");\n',
    "src/e2e/flow.ts": 'visit("/from-an-e2e-folder");\n',
  });
  const scan = await scanRepository(root);
  assert.deepEqual(scan.routes.map((r) => r.path), ["/", "/about", "/articles/:id", "/items/:id"]);
  assert.deepEqual(scan.routes.find((r) => r.path === "/about").evidence, [{ file: "src/routes.ts", line: 2, kind: "route-string" }]);
  assert.equal(scan.filesScanned, 2);
});

test("journeys are guessed from names in the code, never from words people read", async (t) => {
  const words = await repo(t, {
    "src/hero.tsx": 'export const Hero = () => <figure><p>The owner and their collaborators</p><img alt="owner" /></figure>;\nexport const copy = "Every owner wins";\n',
  });
  assert.deepEqual((await scanRepository(words)).roles.map((r) => r.name), ["guest"]);

  const code = await repo(t, {
    "src/auth.ts": "export const session = authClient.useSession();\n",
    "src/article.ts": "export function canEdit(article, user) {\n  return article.ownerId === user.id || article.collaborators.includes(user.id);\n}\n",
  });
  const roles = (await scanRepository(code)).roles;
  assert.deepEqual(roles.map((r) => [r.name, r.kind]), [["guest", "account"], ["member", "account"], ["owner", "context"], ["collaborator", "context"]]);
  assert.deepEqual(roles.find((r) => r.name === "owner").evidence, [{ file: "src/article.ts", line: 2, kind: "ownership-code" }]);
});

test("a name that only holds an owner (a shop's owner, a picture's) is not ownership: a bare owner counts when compared with someone", async (t) => {
  // A small business's site: who owns the shop, said on About and Contact
  const shop = await repo(t, {
    "src/auth.ts": "export const session = authClient.useSession();\n",
    "src/business.ts": 'export const BUSINESS = { name: "Mitra", owner: "Tarun", owners: ["Tarun"] };\n',
    "src/About.tsx": 'import { BUSINESS } from "./business";\nexport const About = () => <p>{BUSINESS.owner} runs it</p>;\nexport const Hero = ({ photo = "owner" }) => <img alt={photo} />;\n',
    "src/team.ts": "type Props = { owner?: string; collaborators?: string[] };\nexport const team = (p: Props) => p.collaborators?.length;\n",
  });
  assert.deepEqual((await scanRepository(shop)).roles.map((r) => r.name), ["guest", "member"]);
  // A bare owner or collaborators compared with the person is ownership
  const records = await repo(t, {
    "src/doc.ts": "export const mine = (doc, user) => doc.owner === user.id;\nexport const shared = (doc, user) => doc.collaborators.some((c) => c === user.id);\n",
    "src/note.ts": "export const canSee = (note, me) => me.id == note.owner.id;\n",
  });
  const roles = (await scanRepository(records)).roles;
  assert.deepEqual(roles.map((r) => r.name), ["guest", "owner", "collaborator"]);
  assert.deepEqual(roles.find((r) => r.name === "owner").evidence, [{ file: "src/doc.ts", line: 1, kind: "ownership-code" }, { file: "src/note.ts", line: 1, kind: "ownership-code" }]);
});

test("TanStack file routes drop layout and group folders from the address", async (t) => {
  const root = await repo(t, {
    "src/routes/_authenticated/route.tsx": "export const Route = createFileRoute('/_authenticated')({ component: Layout });\n",
    "src/routes/_authenticated/settings/account.tsx": "export const Route = createFileRoute('/_authenticated/settings/account')({});\n",
    "src/routes/(auth)/sign-in.tsx": "export const Route = createLazyFileRoute('/(auth)/sign-in')({});\n",
    "src/routes/_authenticated/users/$userId.tsx": "export const Route = createFileRoute('/_authenticated/users/$userId')({});\n",
    "src/routes/_authenticated/index.tsx": "export const Route = createFileRoute('/_authenticated/')({});\n",
    "src/features/users.tsx": "const route = getRouteApi('/_authenticated/users/')\n",
    "src/routeTree.gen.ts": "const SettingsAccountRoute = { id: '/_authenticated/settings/account', path: '/account' };\n",
  });
  const scan = await scanRepository(root);
  assert.deepEqual(scan.routes.map((r) => r.path), ["/", "/settings/account", "/sign-in", "/users", "/users/:userId"]);
  assert.deepEqual(scan.routes.find((r) => r.path === "/sign-in").evidence, [{ file: "src/routes/(auth)/sign-in.tsx", line: 1, kind: "file-route" }]);
});

test("a parameter inside a segment is a parameter, with the text beside it kept", async (t) => {
  const kit = await tempFolder(t, "scan", {
    "package.json": JSON.stringify({ dependencies: { "@sveltejs/kit": "2.0.0" } }),
    "src/routes/+page.svelte": "", "src/routes/profile/+page.svelte": "", "src/routes/profile/@[user]/+page.svelte": "",
  });
  const scan = await scanRepository(kit);
  assert.deepEqual(scan.routes.map((r) => r.path), ["/", "/profile", "/profile/@:user"]);
  assert.deepEqual(scan.routes.at(-1).evidence, [{ file: "src/routes/profile/@[user]/+page.svelte", line: 1, kind: "sveltekit" }]);
  const tanstack = await tempFolder(t, "scan", { "src/routes/files/prefix{$name}.txt.tsx": "export const Route = createFileRoute('/files/prefix{$name}.txt')({});\n" });
  assert.deepEqual((await scanRepository(tanstack)).routes.map((r) => r.path), ["/", "/files/prefix:name.txt"]);
});

test("a builder's own routes, hidden folders and server-only TanStack routes are no pages", async (t) => {
  const root = await tempFolder(t, "scan", {
    "package.json": JSON.stringify({ dependencies: { "@tanstack/react-router": "1", "@tanstack/react-start": "1" } }),
    "src/routes/__root.tsx": "export const Route = createRootRoute({ component: Root });\n",
    "src/routes/index.tsx": "export const Route = createFileRoute('/')({ component: Home });\n",
    "src/routes/feed.tsx": "export const Route = createFileRoute('/feed')({ server: { handlers: {} }, component: Feed });\n",
    "src/routes/about.tsx": "export const Route = createFileRoute('/about')({ server: { handlers: { GET: () => new Response(html) } } });\n",
    "src/routes/mcp.ts": "export const Route = createFileRoute('/mcp')({ server: { handlers: {} } });\n",
    "src/routes/api/$.ts": "export const Route = createFileRoute('/api/$')({ server: { handlers: { GET: () => new Response('') } } });\n",
    "src/routes/sitemap[.]xml.ts": "export const Route = createFileRoute('/sitemap.xml')({ server: { handlers: {} } });\n",
    "src/routes/[.]well-known.agent[.]json.tsx": "export const Route = createFileRoute('/.well-known/agent.json')({ component: Agent });\n",
    "src/routes/[__mockup].preview.$.tsx": "export const Route = createFileRoute('/__mockup/preview/$')({ component: Mockup });\n",
  });
  assert.deepEqual((await scanRepository(root)).routes.map((r) => r.path), ["/", "/about", "/feed"]);
  const vite = await tempFolder(t, "scan", {
    "package.json": JSON.stringify({ dependencies: { "react-router-dom": "6" } }),
    "src/App.tsx": 'export const App = () => <Routes><Route path="/" element={<Home />} /><Route path="/.lovable/oauth/consent" element={<Consent />} /></Routes>;\n',
  });
  assert.deepEqual((await scanRepository(vite)).routes.map((r) => r.path), ["/"]);
});

test("a builder's generated sign-in scaffold is no sign-in of the app's own", async (t) => {
  const generated = "// This file is automatically generated. Do not edit it directly.\nexport const attach = async () => (await supabase.auth.getSession()).data;\n";
  const scaffold = await repo(t, { "src/integrations/supabase/auth-attacher.ts": generated, "src/routes.ts": 'export const paths = ["/about"];\n' });
  assert.deepEqual((await scanRepository(scaffold)).roles.map((r) => r.name), ["guest"]);
  const own = await repo(t, { "src/integrations/supabase/auth-attacher.ts": generated, "src/pages/Login.tsx": "export const go = () => supabase.auth.signInWithPassword(form);\n" });
  assert.deepEqual((await scanRepository(own)).roles.map((r) => r.name), ["guest", "member"]);
});

test("an area of the app named for an account (/admin) makes that account a journey, after the other accounts", async (t) => {
  const root = await repo(t, {
    "src/auth.ts": "export const session = authClient.useSession();\n",
    "src/routes.ts": 'export const paths = ["/admin", "/admin/posts", "/staff/rota", "/administrators", "/about"];\n',
    "src/article.ts": "export const mine = (a, u) => a.ownerId === u.id;\n",
  });
  const roles = (await scanRepository(root)).roles;
  assert.deepEqual(roles.map((r) => [r.name, r.kind]), [["guest", "account"], ["member", "account"], ["admin", "account"], ["staff", "account"], ["owner", "context"]]);
  assert.deepEqual(roles.find((r) => r.name === "admin").evidence, [{ file: "src/routes.ts", line: 1, kind: "account-area" }]);
});

// ---------- What is read --------------------------------------------------------------------------
const git = (dir, ...args) => promisify(execFile)("git", ["-C", dir, ...args]);
const paths = (scan) => scan.routes.map((r) => r.path);
const ROUTER = {
  "package.json": { dependencies: { "react-router-dom": "6" } },
  "src/App.tsx": 'import { Route } from "react-router-dom";\nexport const App = () => <><Route path="/" element={<A />} /><Route path="/pricing" element={<A />} /></>;\n',
};
const many = (folder, n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${folder}/${i}.json`, "{}"]));

test("what git ignores isn't read, so a large ignored folder never crowds the app out", async (t) => {
  const root = await repo(t, { ...ROUTER, ".gitignore": "data/\n*.local.tsx\n", ...many("data", 12), "src/Old.local.tsx": 'export const Old = () => <Route path="/old" element={<A />} />;\n' });
  await git(root, "init", "-q");
  const scan = await scanRepository(root, { limit: 10 });
  assert.deepEqual(paths(scan), ["/", "/pricing"]);
  assert.equal(scan.fileLimit, undefined, "every file that counts was read");
});

test("a file git tracks is read whatever .gitignore says, and so is an app inside an ignored folder", async (t) => {
  const root = await repo(t, { ...ROUTER, ".gitignore": "src/\nsandbox/\n", ...Object.fromEntries(Object.entries(ROUTER).map(([file, text]) => [`sandbox/app/${file}`, text])) });
  await git(root, "init", "-q");
  await git(root, "add", "-f", "src/App.tsx");
  assert.deepEqual(paths(await scanRepository(root)), ["/", "/pricing"]);
  assert.deepEqual(paths(await scanRepository(join(root, "sandbox", "app"))), ["/", "/pricing"]);
});

test("a scan that stops at its limit says so, and one that just fits doesn't", async (t) => {
  const root = await repo(t, { ...ROUTER, ...many("data", 3), "zz/empty/.keep": "" });
  assert.equal((await scanRepository(root, { limit: 4 })).fileLimit, 4);
  assert.equal((await scanRepository(root, { limit: 6 })).fileLimit, undefined);
});
