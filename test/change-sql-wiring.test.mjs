// A change's migrations read out of git beside its rules, each line on the
// pages that use what it changed. docs/specs/2026-12-18-sql-changes-design.md
process.env.VIBEGARDEN_PICTURES ??= "0";
import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { promisify } from "node:util";
import { createRules, SQL_MISSING } from "../src/change-code.mjs";
import { scanRepository } from "../src/scan.mjs";
import { sqlReader } from "../src/sql-read.mjs";
import { createVisualHistory } from "../src/visual-history.mjs";

const exec = promisify(execFile);

async function gitApp(t, files) {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-sql-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const git = async (...args) => (await exec("git", ["-C", root, ...args], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", HOME: root } })).stdout.trim();
  await git("init", "-q", "-b", "main");
  await git("config", "user.name", "Sam Lee");
  await git("config", "user.email", "sam@example.com");
  const write = async (changes) => {
    for (const [path, text] of Object.entries(changes)) {
      if (text === null) { await rm(join(root, path)); continue; }
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), text);
    }
  };
  // A commit as a change: its files and its two versions
  const commit = async (changes) => {
    const before = await git("rev-parse", "HEAD").catch(() => null);
    await write(changes);
    await git("add", "-A");
    await git("commit", "-q", "-m", "change");
    const after = await git("rev-parse", "HEAD");
    return { entry: { id: after, files: Object.keys(changes).map((path) => ({ path })) }, versions: [{ rev: before, key: before }, { rev: after, key: after }] };
  };
  return { root, commit };
}

const store = () => {
  const kept = new Map();
  return { kept, key: (...parts) => JSON.stringify(parts), rules: (key) => kept.get(key), setRules: async (key, list) => { kept.set(key, list); } };
};

const APP = {
  "package.json": JSON.stringify({ name: "app", dependencies: { react: "^18.0.0", "react-router-dom": "^6.0.0", "@supabase/supabase-js": "^2.0.0" } }),
  "src/App.tsx": `import { Routes, Route } from "react-router-dom";
import Projects from "./pages/Projects";
import Profile from "./pages/Profile";
export default function App() { return <Routes><Route path="/projects" element={<Projects />} /><Route path="/profile" element={<Profile />} /></Routes>; }
`,
  "src/lib/projects.ts": `import { supabase } from "./client";\nexport const listProjects = () => supabase.from("projects").select("*");\n`,
  "src/lib/client.ts": "export const supabase = {} as any;\n",
  "src/pages/Projects.tsx": `import { listProjects } from "../lib/projects";\nexport default function Projects() { listProjects(); return null; }\n`,
  "src/pages/Profile.tsx": `import { supabase } from "../lib/client";\nexport default function Profile() { supabase.storage.from("avatars").upload("a", null); return null; }\n`,
  "supabase/migrations/20260101_init.sql": `create table public.projects (id uuid primary key, owner_id uuid, name text check (char_length(name) <= 80));
create policy "Owners can view" on public.projects for select to authenticated using (auth.uid() = owner_id);
`,
};
const said = (lines) => lines.map((l) => `${l.name}${l.before !== undefined && (l.before !== null || l.after !== null) ? `: ${l.before ?? "—"} → ${l.after ?? "—"}` : ""} [${l.pages.join(", ")}]`);

test("a change's migrations, added, edited and removed, with the pages that use what they changed", async (t) => {
  const app = await gitApp(t, {});
  await app.commit(APP);
  const scan = await scanRepository(app.root);
  const kept = store(), rules = createRules({ repo: app.root, out: app.root, store: kept, scan: () => scan });

  const added = await app.commit({ "supabase/migrations/20260201_more.sql": `alter table public.projects drop constraint projects_name_check, add constraint projects_name_check check (char_length(name) <= 120);
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', false);
grant select on public.projects to anon;
` });
  const lines = await rules.between(added.entry, added.versions);
  assert.deepEqual(said(lines), ["Projects: name, max length: 80 → 120 [/projects]", "New file bucket “avatars”, private [/profile]", "Projects: permission to read given to visitors [/projects]"]);
  assert.equal(kept.kept.size, 1, "kept");
  assert.deepEqual(await rules.known(added.entry, added.versions), lines);

  // An edited file says only what it didn't have
  const edited = await app.commit({ "supabase/migrations/20260201_more.sql": `alter table public.projects drop constraint projects_name_check, add constraint projects_name_check check (char_length(name) <= 120);
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', false);
grant select on public.projects to anon;
alter table public.projects alter column name set not null;
` });
  assert.deepEqual(said(await rules.between(edited.entry, edited.versions)), ["Projects: “name”: optional → required [/projects]"]);

  // A file removed says nothing
  const removed = await app.commit({ "supabase/migrations/20260201_more.sql": null });
  assert.deepEqual(await rules.between(removed.entry, removed.versions), []);

  // Prisma's are on the pages that use the table, as Supabase's are
  const prisma = await app.commit({ "prisma/migrations/1_init/migration.sql": 'CREATE TABLE "projects" ("id" TEXT NOT NULL);\n' });
  assert.deepEqual(said(await rules.between(prisma.entry, prisma.versions)), ["Projects: new table [/projects]"]);
});

test("the rules of the changes picked to compare are read first, with no version started: one whose rules changed is listed before its turn comes", async (t) => {
  const app = await gitApp(t, {});
  await app.commit(APP);
  const scan = await scanRepository(app.root);
  const added = await app.commit({ "supabase/migrations/20260201_more.sql": "alter table public.projects drop constraint projects_name_check, add constraint projects_name_check check (char_length(name) <= 120);\n" });
  const plain = await app.commit({ "src/lib/client.ts": "export const supabase = {} as any; // again\n" });
  const changes = [plain, added].map(({ entry }) => ({ ...entry, at: "2026-02-01T00:00:00Z", recipe: { commit: entry.id }, byPage: {} }));
  // A journey's pictures are being taken: the change after the newest waits
  // for them. Its own waits don't keep a process alive: a host's server does
  let taking = true;
  const alive = setInterval(() => {}, 1000);
  t.after(() => clearInterval(alive));
  const out = await mkdtemp(join(tmpdir(), "vibegarden-sql-out-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const api = createVisualHistory({ repo: app.root, out, scan: () => scan, history: async () => ({ changes }), busy: () => taking });
  t.after(() => api.close());
  const run = api.prefetch({ graph: { roles: [{ name: "guest" }], nodes: [] }, changes, role: "guest", full: true });
  for (const end = Date.now() + 30000; Date.now() < end && !api.comparisons.rules[added.entry.id];) await new Promise((go) => setTimeout(go, 50));
  // Listed while the pictures are still being taken, with no version started.
  // Whether it is still planned then isn't asked: the walk says at once a
  // change it has nothing to compare for, or no version it can open
  assert.deepEqual(said(api.comparisons.rules[added.entry.id] ?? []), ["Projects: name, max length: 80 → 120 [/projects]"]);
  assert.ok(taking, "while the pictures are still being taken");
  assert.equal(api.comparisons.rules[plain.entry.id], undefined);
  taking = false;
  await run;
  assert.equal(api.comparisons.planned, undefined);
});

test("without the SQL reader a change with migrations says so and nothing is kept; one without never asks for it", async (t) => {
  const app = await gitApp(t, {});
  await app.commit(APP);
  const scan = await scanRepository(app.root);
  let loads = 0;
  const missing = sqlReader({ load: async () => { loads++; throw new Error("The SQL reader isn't installed"); } });
  const kept = store(), rules = createRules({ repo: app.root, out: app.root, store: kept, scan: () => scan, sql: missing });

  const code = await app.commit({ "src/pages/Projects.tsx": `import { listProjects } from "../lib/projects";\nexport default function Projects() { listProjects(); return <p>Projects</p>; }\n` });
  assert.deepEqual(await rules.between(code.entry, code.versions), []);
  assert.equal(loads, 0, "no migration, no reader");

  const sql = await app.commit({ "supabase/migrations/20260301_x.sql": "alter table public.projects enable row level security;\n" });
  const lines = await rules.between(sql.entry, sql.versions);
  assert.deepEqual(lines.map(({ kind, name, file }) => ({ kind, name, file })), [{ kind: "sql-missing", name: SQL_MISSING, file: "supabase/migrations/20260301_x.sql" }]);
  assert.equal(await rules.known(sql.entry, sql.versions), undefined, "still to be read");

  // Once the reader is there, read again
  const ready = createRules({ repo: app.root, out: app.root, store: kept, scan: () => scan });
  assert.deepEqual(said(await ready.between(sql.entry, sql.versions)), ["Projects: access rules turned on [/projects]"]);
});
