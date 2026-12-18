// What a change's migrations do, a line for each new statement, with Before
// found by name. docs/specs/2026-12-18-sql-changes-design.md
import assert from "node:assert/strict";
import { test } from "node:test";
import { isMigration, sqlLines } from "../src/change-sql.mjs";
import { sqlReader } from "../src/sql-read.mjs";

const reader = sqlReader();
// files: { path: sql }, in the order given
const read = async (files) => Promise.all(Object.entries(files).map(async ([file, sql]) => ({ file, ...(await reader.read(sql, `${file}\n${sql}`)) })));
async function linesOf(older, added) {
  return sqlLines({ older: await read(older), added: await read(added) });
}
// "Projects: who can read: a → b", "…: Now b", "…: a, removed", or the name alone
const said = (lines) => lines.map(({ kind, name, before, after, plain }) => {
  if (kind !== "sql") return `${name} (${kind})`;
  const values = before !== null && after !== null ? `: ${before} → ${after}` : after !== null ? `: Now ${after}` : before !== null ? `: ${before}, removed` : "";
  return `${name}${values}${plain === false ? " [SQL]" : ""}`;
});
const BASE = {
  "supabase/migrations/20260101_init.sql": `
create table public.projects (
  id uuid primary key,
  owner_id uuid not null,
  name text check (char_length(name) <= 80),
  note text
);
alter table public.projects enable row level security;
create policy "Owners can view their projects" on public.projects for select to authenticated using (auth.uid() = owner_id);
create type public.app_role as enum ('admin', 'user');
create or replace function public.has_role(_user uuid, _role app_role) returns boolean language sql stable as $$ select true $$;
`,
};
const NEW = "supabase/migrations/20260201_next.sql";

test("only the three folders are migrations", () => {
  assert.ok(isMigration("supabase/migrations/20260101_init.sql"));
  assert.ok(isMigration("prisma/migrations/20260101_init/migration.sql"));
  assert.ok(isMigration("drizzle/0001_first.sql"));
  assert.ok(!isMigration("supabase/seed.sql"));
  assert.ok(!isMigration("db/schema.sql"));
});

test("each kind said, with Before where an earlier statement made the same thing", async () => {
  const lines = await linesOf(BASE, { [NEW]: `
drop policy "Owners can view their projects" on public.projects;
create policy "Owners and admins can view projects" on public.projects for select to authenticated
  using (auth.uid() = owner_id or public.has_role(auth.uid(), 'admin'));
alter table public.projects add column archived boolean default false, alter column name set not null;
alter table public.projects drop constraint projects_name_check;
alter table public.projects add constraint projects_name_check check (char_length(name) <= 120);
alter table public.projects drop column note;
create table public.tags (id uuid primary key);
alter type public.app_role add value 'moderator';
create or replace function public.has_role(_user uuid, _role app_role) returns boolean language sql stable as $$ select false $$;
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true);
create index projects_name on public.projects (name);
comment on table public.projects is 'Projects';
` });
  assert.deepEqual(said(lines), [
    "Projects: who can read: signed-in people: their own → signed-in people: their own and admins",
    "Projects: new column “archived”",
    "Projects: “name”: optional → required",
    "Projects: name, max length: 80 → 120",
    "Projects: column “note” removed",
    "Tags: new table",
    "App role: new value “moderator”",
    "Function has_role: changed [SQL]",
    "New file bucket “avatars”, public",
  ]);
  const [policy, , , limit] = lines;
  assert.deepEqual(policy.code.before, { file: "supabase/migrations/20260101_init.sql", line: 9, text: 'create policy "Owners can view their projects" on public.projects for select to authenticated using (auth.uid() = owner_id);' });
  assert.equal(policy.code.after.line, 3);
  assert.equal(policy.on, "table:projects");
  assert.equal(limit.code.before.line, 2, "an unnamed check found by the name Postgres gives it");
  assert.deepEqual(lines.map((l) => l.on), ["table:projects", "table:projects", "table:projects", "table:projects", "table:projects", "table:tags", undefined, "function:has_role", "bucket:avatars"]);
});

test("where nothing earlier is found, Now; what is removed, removed", async () => {
  assert.deepEqual(said(await linesOf({}, { [NEW]: `
create policy "Anyone can read" on public.posts for select using (true);
alter table public.posts disable row level security;
drop policy "Gone" on public.posts;
drop function public.old_thing(uuid);
drop table public.drafts;
alter table public.posts drop constraint posts_title_check;
` })), [
    "Posts: who can read: Now everyone: all of them",
    "Posts: access rules turned off",
    "Posts: access rule “Gone” removed",
    "Function old_thing: removed [SQL]",
    "Drafts: table removed",
    "Posts: constraint “posts_title_check” removed",
  ]);
  assert.deepEqual(said(await linesOf(BASE, { [NEW]: 'drop policy "Owners can view their projects" on public.projects;' })), ["Projects: who can read: signed-in people: their own, removed"]);
});

test("a policy replaced under another name is one line, and one the words can't say opens on its SQL", async () => {
  assert.deepEqual(said(await linesOf(BASE, { [NEW]: `
drop policy if exists "Owners can view their projects" on public.projects;
create policy "Team can view" on public.projects for select to authenticated
  using (owner_id in (select user_id from members where team = 'x'));
` })), ["Projects: who can read changed [SQL]"]);
  // Dropped and made again the same says nothing
  assert.deepEqual(said(await linesOf(BASE, { [NEW]: `
drop policy "Owners can view their projects" on public.projects;
create policy "Owners can view their projects" on public.projects for select to authenticated using (owner_id = auth.uid());
` })), []);
  // An ALTER POLICY, looked back through
  assert.deepEqual(said(await linesOf(BASE, { [NEW]: 'alter policy "Owners can view their projects" on public.projects to anon using (true);' })), ["Projects: who can read: signed-in people: their own → visitors: all of them"]);
});

test("what isn't said is a gap with its file and line; what nobody meets is left out", async () => {
  const lines = await linesOf(BASE, { [NEW]: `
set statement_timeout = 0;
create extension if not exists pg_trgm;
do $$ begin perform 1; end $$;
grant select on public.projects to anon;
insert into public.projects (id) values (gen_random_uuid());
alter table public.projects alter column note set default 'x', add column color text;
` });
  assert.deepEqual(said(lines), ["Statement not read (sql-unread)", "Statement not read (sql-unread)", "Statement not read (sql-unread)", "Projects: new column “color”", "Statement not read (sql-unread)"]);
  assert.deepEqual(lines[0].code.after, { file: NEW, line: 4, text: "do $$ begin perform 1; end $$;" });
});

test("a file that isn't PostgreSQL is a gap; Prisma and Drizzle lines have no pages", async () => {
  const lines = await linesOf({}, {
    "prisma/migrations/1_init/migration.sql": 'CREATE TABLE "User" ("id" TEXT NOT NULL);\nCREATE TYPE "Role" AS ENUM (\'A\');',
    "drizzle/0001_x.sql": "CREATE TABLE `users` (id INT AUTO_INCREMENT);",
  });
  assert.deepEqual(said(lines), ["User: new table", "Statement not read (sql-unread)", "Statement not read (sql-unread)"]);
  assert.equal(lines[0].on, undefined);
  assert.deepEqual(lines[2].code.after, { file: "drizzle/0001_x.sql", line: 1, text: "CREATE TABLE `users` (id INT AUTO_INCREMENT);" });
});

test("statements made earlier in the same change count as Before, and the same input says the same", async () => {
  const added = { [NEW]: `
create table public.notes (id uuid, body text check (length(body) <= 500));
alter table public.notes drop constraint notes_body_check, add constraint notes_body_check check (length(body) <= 2000);
create table if not exists public.projects (id uuid);
` };
  const first = await linesOf(BASE, added);
  assert.deepEqual(said(first), ["Notes: new table", "Notes: body, max length: 500 → 2000"], "a table already made says nothing");
  assert.deepEqual(await linesOf(BASE, added), first);
});
