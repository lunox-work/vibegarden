// What an app is built on, read from its code: names, files and lines, and
// never a value that could be a secret
import assert from "node:assert/strict";
import { test } from "node:test";
import { readAppProfile } from "../src/app-profile.mjs";
import { scanRepository } from "../src/scan.mjs";
import { putFiles, tempFolder } from "./fixtures/folder.mjs";

async function profileOf(t, files, name = "profile") {
  const root = await tempFolder(t, name);
  await putFiles(root, files);
  const scan = await scanRepository(root), profile = await readAppProfile({ repo: root, scan });
  return { ...profile, scan, said: Object.fromEntries(profile.lines.map((l) => [l.id, l.value])), line: (id) => profile.lines.find((l) => l.id === id) };
}
const pkg = (dependencies) => ({ name: "app", dependencies });

test("a server-rendered app: its library, each check on its server, its database, and the personas its pages tell apart", async (t) => {
  const p = await profileOf(t, {
    "package.json": pkg({ next: "^16.1.0", react: "19", "next-auth": "5", "drizzle-orm": "1", postgres: "3" }),
    "app/layout.tsx": "export default function L({ children }) { return children; }\n",
    "app/page.tsx": "export default function P() { return null; }\n",
    "app/client/page.tsx": 'import { auth } from "@/auth";\nimport { redirect } from "next/navigation";\nexport default async function P() {\n  const s = await auth();\n  if (!s) redirect("/login");\n  if (s.user.persona !== "client") redirect("/");\n  return null;\n}\n',
    "app/jobs/page.tsx": 'import { redirect } from "next/navigation";\nexport default async function P({ user }) {\n  if (user.persona !== "recruiter" || user.role !== "admin") redirect("/");\n  return null;\n}\n',
    "auth.ts": 'import NextAuth from "next-auth";\nexport const { auth } = NextAuth({ secret: "s3cret-value" });\nexport const door = process.env.DEV_AUTH_EMAIL;\n',
    "proxy.ts": 'export { auth as proxy } from "@/auth";\n',
    "db.ts": 'import { drizzle } from "drizzle-orm/postgres-js";\nimport postgres from "postgres";\nexport const db = drizzle(postgres("postgres://me:s3cret-value@db.example.com/x"));\n',
  });
  assert.deepEqual(p.said, { framework: "Next.js 16, App Router", rendered: "on the server (SSR)", signin: "Auth.js", checks: "on the server, in 2 places", door: "DEV_AUTH_EMAIL", database: "Postgres through Drizzle", backend: "in the app (Next.js)" });
  assert.deepEqual(p.line("checks").where, ["proxy.ts", "app/client/page.tsx:5"]);
  assert.equal(p.server, true);
  assert.deepEqual(p.people.map((x) => [x.name, x.values]), [["persona", ["client", "recruiter"]], ["role", ["admin"]]]);
  assert.doesNotMatch(JSON.stringify(p.lines), /s3cret|db\.example/);
  assert.deepEqual(p.scan.roles.map((r) => r.name), ["guest", "client", "recruiter"], "each persona is someone who signs in");
  assert.equal(p.scan.standInWhy, "only a Vite app's hook can be swapped in the browser");
});

test("an app in the browser with its backend elsewhere: its own session, and a state of it is no persona", async (t) => {
  const p = await profileOf(t, {
    "package.json": pkg({ vite: "7", react: "19", "react-router-dom": "7" }),
    "vite.config.ts": 'export default { server: { proxy: { "/api": { target: "http://localhost:4000" } } } };\n',
    "src/App.tsx": 'import { Routes, Route } from "react-router-dom";\nexport const App = () => <Routes><Route path="/" element={<A />} /></Routes>;\n',
    "src/api.ts": "export const get = (u, token) => fetch(u, { headers: { Authorization: `Bearer ${token}` } });\n",
    "src/guards.tsx": 'export function RequireTenant() {\n  if (session.status === "loading") return null;\n  if (session.status !== "tenant") return <Navigate to={`/login?r=${x}`} />;\n}\nexport const Admin = () => (session.status !== "superadmin" ? <Navigate to="/" /> : null);\n',
    // Names like a persona's that decide nothing
    "src/avatar.ts": 'export type PersonaState = "idle" | "listening";\nexport const on = (s) => s.kind === "listening";\n',
  });
  assert.deepEqual(p.said, { framework: "Vite 7, React", rendered: "in the browser (no SSR)", signin: "its own, a token it sends as Bearer", checks: "in the browser, in 1 place", door: null, database: null, backend: "another server, at localhost:4000: its code isn't here" });
  assert.deepEqual(p.people.map((x) => [x.name, x.values]), [["status", ["tenant", "superadmin"]]]);
  assert.equal(p.server, false);
});

test("in a monorepo, the database and the API of its other packages, said as no more than dependencies", async (t) => {
  const p = await profileOf(t, {
    "package.json": { name: "mono", private: true, workspaces: ["apps/*", "packages/*"] },
    "apps/web/package.json": pkg({ vite: "8", react: "19", "@tanstack/react-router": "1", "better-auth": "1" }),
    "apps/web/src/auth.ts": 'import { createAuthClient } from "better-auth/react";\nexport const authClient = createAuthClient();\n',
    "apps/api/package.json": pkg({ hono: "4" }),
    "packages/db/package.json": pkg({ "drizzle-orm": "1", pg: "8" }),
  });
  assert.equal(p.said.signin, "Better Auth");
  assert.deepEqual([p.said.database, p.line("database").sure, p.line("database").where], ["Postgres through Drizzle", false, ["packages/db/package.json"]]);
  assert.equal(p.said.backend, "apps/api in this repository (Hono)");
  // Switched off, a framework's pages are drawn in the browser
  const spa = await profileOf(t, { "package.json": pkg({ "@sveltejs/kit": "2", svelte: "5" }), "src/routes/+layout.ts": "export const ssr = false;\n", "src/routes/+page.svelte": "<h1>Hi</h1>\n" }, "kit");
  assert.equal(spa.said.rendered, "in the browser (no SSR)");
});

test("an app whose only sign-in is for an area of its own gets no Member from its library", async (t) => {
  const files = { "package.json": pkg({ next: "16", "@supabase/supabase-js": "2" }), "app/page.tsx": "export default () => null;\n", "lib/auth.ts": "export const who = () => supabase.auth.getUser();\n" };
  assert.deepEqual((await profileOf(t, files)).scan.roles.map((r) => r.name), ["guest", "member"]);
  const p = await profileOf(t, { ...files, "app/admin/page.tsx": "export default () => null;\n" }, "area");
  assert.deepEqual(p.scan.roles.map((r) => r.name), ["guest", "admin"]);
  assert.match(p.said.signin, /^Supabase Auth$/);
});
