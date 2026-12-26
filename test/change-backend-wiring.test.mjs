// The lines on the code behind an app, from commits in a real repository to
// the pages each is on. docs/specs/2026-12-23-backend-changes-design.md
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { createRules } from "../src/change-code.mjs";
import { scanRepository } from "../src/scan.mjs";

const exec = promisify(execFile);
const FILES = {
  "package.json": JSON.stringify({ name: "app", dependencies: { next: "^16.0.0", react: "^19.0.0", "drizzle-orm": "^0.40.0" } }),
  "app/layout.tsx": "export default function Layout({ children }) { return <html><body>{children}</body></html>; }\n",
  "app/page.tsx": "export default function Home() { return <h1>Home</h1>; }\n",
  "app/pricing/page.tsx": `"use client";\nimport { api } from "@/lib/api";\nexport default function Pricing() { api.getPlans(); return <h1>Pricing</h1>; }\n`,
  "app/settings/page.tsx": `"use client";\nimport { api } from "@/lib/api";\nexport default function Settings() { api.getProfile(); return <h1>Settings</h1>; }\n`,
  "app/projects/page.tsx": `import { listProjects } from "@/lib/projects";\nexport default async function Projects() { const all = await listProjects(); return <h1>{all.length}</h1>; }\n`,
  "app/projects/new/page.tsx": `import { createProject } from "@/app/actions/projects";\nimport { countProjects } from "@/lib/projects";\nexport default async function New() { await countProjects(); return <form action={createProject}><input name="name" /></form>; }\n`,
  "app/actions/projects.ts": `"use server";\nimport { db, projects } from "@/lib/db";\nexport async function createProject(form) { await db.insert(projects).values({ name: form.get("name") }); }\n`,
  "app/api/plans/route.ts": `import { prices } from "@/lib/billing";\nexport async function GET() { return Response.json(prices()); }\n`,
  "app/api/profile/route.ts": `export async function GET() { return Response.json({ name: "Sam" }); }\n`,
  "lib/api.ts": `const get = (path) => fetch(\`/api\${path}\`).then((r) => r.json());\nexport const api = { getPlans: () => get("/plans"), getProfile: () => get("/profile") };\n`,
  "lib/billing.ts": "export const prices = () => [{ name: \"Team\", price: 12 }];\n",
  "lib/db.ts": `import { sqliteTable, text } from "drizzle-orm/sqlite-core";\nexport const projects = sqliteTable("projects", { name: text("name") });\nexport const db = open();\n`,
  "lib/projects.ts": `import { db, projects } from "@/lib/db";\nexport async function listProjects() { return db.select().from(projects); }\nexport async function countProjects() { return db.$count(projects); }\n`,
  "tsconfig.json": JSON.stringify({ compilerOptions: { paths: { "@/*": ["./*"] } } }),
  "drizzle/0000_init.sql": "CREATE TABLE `projects` (`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL, `name` text NOT NULL);\n",
};

test("each kind of change behind an app says a line, on the pages that use it", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-backend-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const git = async (...args) => (await exec("git", ["-C", root, ...args], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", HOME: root } })).stdout.trim();
  await git("init", "-q", "-b", "main");
  await git("config", "user.name", "Sam Lee");
  await git("config", "user.email", "sam@example.com");
  const now = { ...FILES }, made = [];
  const commit = async (changes) => {
    for (const [path, text] of Object.entries(changes)) { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), text); now[path] = text; }
    await git("add", "-A");
    await git("commit", "-q", "-m", "change");
    return { id: await git("rev-parse", "HEAD"), files: Object.keys(changes).map((path) => ({ path })) };
  };
  let last = await commit(FILES);
  const change = async (path, from, to) => {
    const text = from === null ? to : now[path].replace(from, to);
    assert.notEqual(text, now[path], path);
    const entry = await commit({ [path]: text });
    made.push([entry, last.id]);
    last = entry;
  };
  await change("app/api/profile/route.ts", "{ return", "{ if (!user) return new Response(null, { status: 401 }); return");
  await change("lib/billing.ts", "price: 12", "price: 15");
  await change("app/actions/projects.ts", "{ await", "{ if (full()) return; await");
  await change("lib/projects.ts", "return db.$count(projects)", "return db.$count(projects, open)");
  await change("proxy.ts", null, 'export function proxy(req) { return check(req); }\nexport const config = { matcher: ["/projects/:path*"] };\n');
  await change("drizzle/0001_due.sql", null, "ALTER TABLE `projects` ADD `due_date` text;\n");
  await change("app/api/webhooks/pay/route.ts", null, "export async function POST() { return new Response(null); }\n");
  await change("lib/billing.ts", "export", "// What Team costs\nexport");

  // The refusal moved into a helper, and one the helper had already
  await change("lib/guard.ts", null, "export function need(user) { if (!user) throw new Response(null, { status: 401 }); }\n");
  await change("app/api/profile/route.ts", 'export async function GET() { if (!user) return new Response(null, { status: 401 });', 'import { need } from "@/lib/guard";\nexport async function GET() { need(user);');
  await change("app/api/profile/route.ts", "need(user);", "need(user); if (gone) return new Response(null, { status: 401 }); if (off) return new Response(null, { status: 403 });");
  await change("proxy.ts", '["/projects/:path*"]', '["/projects/:path*", "/settings"]');
  const both = { "lib/api.ts": now["lib/api.ts"], "lib/one/index.ts": "export const one = () => 1;\n", "lib/two/index.ts": "export const two = () => 2;\n" };
  last = await commit({ ...both, "app/api/plans/route.ts": 'import { one } from "@/lib/one";\nimport { two } from "@/lib/two";\nimport { prices } from "@/lib/billing";\nexport async function GET() { return Response.json([one(), two(), prices()]); }\n' });
  const twice = await commit({ "lib/one/index.ts": "export const one = () => 1 + 1;\n", "lib/two/index.ts": "export const two = () => 2 + 2;\n" });
  made.push([twice, last.id]);

  // Renamed: what it did already is no news; and one check put before three
  const rename = async (from, to, edit) => { const text = edit(now[from]); await rm(join(root, from)); delete now[from]; const entry = await commit({ [to]: text }); entry.files.push({ path: from }); made.push([entry, last.id]); last = entry; };
  await change("proxy.ts", "return check(req);", 'if (busy(req)) return new Response("Slow down", { status: 429 }); return check(req);');
  await rename("proxy.ts", "middleware.ts", (text) => text.replace("function proxy", "function middleware").replace("return check(req)", "return check(req, true)"));
  const posts = (top, first) => `"use server";\n${top}${["add", "edit", "drop"].map((verb) => `export async function ${verb}Post(id) { ${first}await post(id, "${verb}"); }\n`).join("")}`;
  last = await commit({ "app/actions/posts.ts": posts("", "") });
  await change("app/actions/posts.ts", now["app/actions/posts.ts"], posts('import { need } from "@/lib/guard";\n', "need(who()); "));
  // An example of the settings, by itself, changes nothing the app does
  await change(".env.example", null, "PLAN_URL=\n");
  last = await commit({ "lib/billing.ts": `${now["lib/billing.ts"]}export const at = process.env.PLAN_KEY;\n` });
  // PLAN_KEY is read by the code already: written down, and not new
  await change(".env.production", null, "PLAN_KEY=\nPLAN_NAME=\n");

  const scan = await scanRepository(root), kept = new Map();
  const rules = createRules({ repo: root, out: root, store: { key: (...p) => JSON.stringify(p), rules: (k) => kept.get(k), setRules: async (k, list) => { kept.set(k, list); } }, scan: () => scan });
  const said = [];
  for (const [entry, before] of made) said.push((await rules.between(entry, [{ rev: before, key: before }, { rev: entry.id, key: entry.id }])).map((l) => `${l.name}${l.after === null ? "" : `: ${l.before} → ${l.after}`} [${l.pages.join(", ")}]`));
  assert.deepEqual(said, [
    // Through a client's own wrapper and base address: api.getProfile
    ["/api/profile: changed, can now answer “sign in first” (401) [/settings]"],
    ["Code behind /api/plans, Team “price”: 12 → 15 [/pricing]"],
    ["Action create project: changed [/projects/new]"],
    // countProjects alone, not every page that imports its file
    ["Code for the projects table: changed [/projects/new]"],
    ["Check before pages open: new [/projects, /projects/new]"],
    ["Projects: new column “due_date” [/projects, /projects/new]"],
    // Nobody calls it: on no page, and still said
    ["/api/webhooks/pay: new []"],
    // A comment
    [],
    // A helper of its own: news once something calls it
    [],
    // Moved into a helper: never "no longer"; nor "now", where it did already
    ["/api/profile: changed [/settings]"],
    ["/api/profile: changed, can now answer “not allowed” (403) [/settings]"],
    ["Check before pages open: now runs before /settings [/projects, /projects/new, /settings]"],
    // Two that read alike, told apart
    ["Code behind /api/plans, in one/index.ts: changed [/pricing]", "Code behind /api/plans, in two/index.ts: changed [/pricing]"],
    ["Check before pages open: changed, can now answer “too many requests” (429) [/projects, /projects/new, /settings]"],
    ["Check before pages open: changed [/projects, /projects/new, /settings]"],
    ["Actions add post and 2 more: changed, can now answer “sign in first” (401) []"],
    [],
    ["New setting PLAN_NAME []"],
  ]);
});
