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

test("the .sql of a folder of migrations, and schema.sql; none that undoes another or holds sample rows", () => {
  for (const path of ["db/migrations/001_first.sql", "src/db/drizzle/0000_x.sql", "db/schema.sql"]) assert.ok(isMigration(path), path);
  for (const path of ["migrations/001_first.down.sql", "supabase/migrations/seed.sql", "queries/list.sql", "drizzle/meta/_journal.json"]) assert.ok(!isMigration(path), path);
  assert.ok(isMigration("supabase/migrations/20260101_init.sql"));
  assert.ok(isMigration("prisma/migrations/20260101_init/migration.sql"));
  assert.ok(isMigration("drizzle/0001_first.sql"));
  assert.ok(!isMigration("supabase/seed.sql"));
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
alter table public.projects cluster on projects_pkey, add column color text;
grant select on all tables in schema public to anon;
` });
  assert.deepEqual(said(lines), ["Statement not read (sql-unread)", "Projects: new column “color”", "Statement not read (sql-unread)", "Statement not read (sql-unread)"]);
  assert.deepEqual(lines[0].code.after, { file: NEW, line: 4, text: "do $$ begin perform 1; end $$;" });
});

test("a migration kept only to be in step (SELECT 1) says nothing; a select that could do something is still a gap", async () => {
  assert.deepEqual(said(await linesOf(BASE, { [NEW]: "-- made in the dashboard already\nSELECT 1;\nselect 'done' as note, null;" })), []);
  assert.deepEqual(said(await linesOf(BASE, { [NEW]: "select id from public.projects;\nselect 1, public.refresh_totals();\nselect 1 from public.projects;\nselect 1 into kept;" })), Array(4).fill("Statement not read (sql-unread)"));
});

test("what else decides something a person meets", async () => {
  assert.deepEqual(said(await linesOf(BASE, { [NEW]: `
alter table public.projects add column due date not null, add column status text not null default 'open';
alter table public.projects add constraint status_known check (status in ('open', 'done'));
alter table public.projects add constraint one_name unique (owner_id, name);
alter table public.projects add constraint its_owner foreign key (owner_id) references public.profiles(id);
alter table public.projects alter column note set default 'x', alter column note type varchar;
alter table public.projects rename column note to notes;
alter table public.projects rename to boards;
create trigger on_signup after insert or update on auth.users for each row execute function handle_new_user();
grant select, insert on public.projects to anon, authenticated;
revoke execute on function has_role(uuid, app_role) from public;
insert into public.projects (id) values (gen_random_uuid());
update public.projects set name = 'x';
delete from public.projects;
create type public.kind as enum ('a', 'b');
create view public.totals as select count(*) from projects;
alter publication supabase_realtime add table public.projects;
select cron.schedule('nightly', '0 3 * * *', $$ delete from old $$);
select refresh_totals();
create policy "Team can add" on public.projects for insert with check (is_member(id));
` })), [
    "Projects: new column “due”, required",
    "Projects: new column “status”",
    "Projects: status, allowed values: Now open, done",
    "Projects: “owner_id” and “name”: no two rows the same",
    "Projects: “owner_id” must be in Profiles",
    "Projects: “note”, value when left empty: none → x",
    "Projects: “note”, kind of value: changed [SQL]",
    "Projects: column “note” renamed “notes”",
    "Projects: table renamed “boards”",
    "Users: runs handle_new_user when a row is added or changed",
    "Projects: permission to read and add given to visitors and signed-in people",
    "Function has_role: permission to run it taken from everyone",
    "Projects: rows added",
    "Projects: rows changed",
    "Projects: rows deleted",
    "Kind, allowed values: Now a, b",
    "View totals: new [SQL]",
    "Projects: live updates turned on",
    "Scheduled job “nightly”: Now every day at 03:00 UTC",
    "Runs refresh_totals once",
    "Projects: new rule for who can add, “Team can add” [SQL]",
  ]);
  const trigger = (body) => `drop trigger if exists touch on projects;\ncreate trigger touch before update on projects for each row execute function ${body}();`;
  const was = { ...BASE, "supabase/migrations/20260102_t.sql": "create trigger touch before update on projects for each row execute function touch();" };
  assert.deepEqual(said(await linesOf(was, { [NEW]: trigger("touch") })), [], "dropped and made again the same");
  assert.deepEqual(said(await linesOf(was, { [NEW]: trigger("stamp") })), ["Projects: runs stamp when a row is changed [SQL]"]);
  assert.deepEqual(said(await linesOf(was, { [NEW]: "drop trigger touch on projects;" })), ["Projects: automatic step “touch” removed"]);
});

test("Drizzle and Prisma on SQLite: a table made again is its columns' change, never one removed", async () => {
  const older = { "drizzle/0000_a.sql": "CREATE TABLE `tasks` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,\n\t`title` text,\n\t`note` text\n);\n--> statement-breakpoint\nALTER TABLE `tasks` ADD `size` integer;" };
  const again = (name, insert) => `PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE \`${name}\` (\n\t\`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,\n\t\`title\` text NOT NULL,\n\t\`size\` text,\n\t\`due\` integer\n);
--> statement-breakpoint
${insert}--> statement-breakpoint
DROP TABLE \`tasks\`;--> statement-breakpoint
ALTER TABLE \`${name}\` RENAME TO \`tasks\`;--> statement-breakpoint
PRAGMA foreign_keys=ON;`;
  const lines = await linesOf(older, { "drizzle/0001_b.sql": again("__new_tasks", "INSERT INTO `__new_tasks`(\"id\") SELECT \"id\" FROM `tasks`;") });
  const want = ["Tasks: “title”: optional → required", "Tasks: “size”, kind of value: whole number → text", "Tasks: new column “due”", "Tasks: column “note” removed"];
  assert.deepEqual(said(lines), want);
  assert.ok(lines.every((l) => l.on === "table:tasks" && l.file === "drizzle/0001_b.sql"));
  // And what comes after it knows those columns
  const next = await linesOf({ ...older, "drizzle/0001_b.sql": again("new_tasks", "INSERT INTO `new_tasks` SELECT * FROM `tasks`;") }, { "drizzle/0002_c.sql": again("__new_tasks", "").replace("`title` text NOT NULL", "`title` text") });
  assert.deepEqual(said(next), ["Tasks: “title”: required → optional"]);
});

test("a database set up from one file: what its edit made another", async () => {
  const file = "supabase/schema.sql", was = "create table if not exists tasks (id uuid primary key, title text);", now = "create table if not exists tasks (id uuid primary key, title text not null, due date);";
  assert.deepEqual(said(await linesOf({ [file]: was }, { [file]: now })), ["Tasks: “title”: optional → required", "Tasks: new column “due”"]);
});

test("another database's SQL is read too, and what isn't SQL is a gap", async () => {
  const lines = await linesOf({}, {
    "prisma/migrations/1_init/migration.sql": 'CREATE TABLE "User" ("id" TEXT NOT NULL);\nCREATE TYPE "Role" AS ENUM (\'A\');',
    "drizzle/0001_x.sql": "CREATE TABLE `users` (id INT AUTO_INCREMENT);",
    "drizzle/0002_y.sql": "db.users.drop();",
  });
  assert.deepEqual(said(lines), ["User: new table", "Role, allowed values: Now A", "Users: new table", "Statement not read (sql-unread)"]);
  assert.equal(lines[0].on, "table:User");
  assert.deepEqual(lines[3].code.after, { file: "drizzle/0002_y.sql", line: 1, text: "db.users.drop();" });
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

test("a unique index, a file bucket opened, and what goes with a row that goes", async () => {
  const lines = async (sql) => said(await linesOf(BASE, { [NEW]: sql }));
  assert.deepEqual(await lines("create unique index projects_name on public.projects (name);"), ["Projects: “name”: no two rows the same"]);
  assert.deepEqual(await lines("update storage.buckets set public = true where id = 'photos';"), ["File bucket “photos”: now public"]);
  const link = (then) => `alter table public.projects drop constraint if exists projects_owner; alter table public.projects add constraint projects_owner foreign key (owner_id) references auth.users(id)${then};`;
  assert.deepEqual(said(await linesOf({ ...BASE, "supabase/migrations/20260102_link.sql": link("") }, { [NEW]: link(" on delete cascade") })), ["Projects, when its Users row is deleted: not allowed → deleted too"]);
});

test("what a column is given, where it must be, and what may now be twice", async () => {
  const older = { "supabase/migrations/20260101_a.sql": "create table users (id uuid primary key);\ncreate table profiles (id uuid primary key);\ncreate table posts (id uuid primary key, author uuid references users(id), slug text unique, status text not null default 'draft', open boolean default false);\ncreate unique index one_author on posts (author);" };
  assert.deepEqual(said(await linesOf(older, { [NEW]: `
alter table posts alter column status set default 'live';
alter table posts alter column open drop default;
alter table posts drop constraint posts_author_fkey;
alter table posts add constraint posts_author_fkey foreign key (author) references profiles(id);
alter table posts drop constraint posts_slug_key;
drop index one_author;
alter function public.has_role(uuid) set search_path = '';
select cron.unschedule('digest');
` })), [
    "Posts: “status”, value when left empty: draft → live",
    "Posts: “open”, value when left empty: no → none",
    "Posts: “author” must be in: Users → Profiles",
    "Posts: “slug”: two rows may be the same now",
    "Posts: “author”: two rows may be the same now",
    "Scheduled job “digest” removed",
  ]);
  assert.deepEqual(said(await linesOf(older, { [NEW]: "alter table posts drop constraint posts_slug_key;\ncreate unique index posts_slug on posts (slug);" })), [], "kept by an index now");
});

test("nothing is said of what was so already", async () => {
  assert.deepEqual(said(await linesOf(BASE, { [NEW]: `
alter table public.projects enable row level security;
alter table public.projects add column if not exists note text;
alter table public.projects alter column owner_id set not null;
drop policy if exists "Never made" on public.projects;
drop table if exists public.old_things;
drop function if exists public.old_function();
alter table public.projects replica identity full;
` })), []);
});

test("files are said by their bucket, and whom a row of another table lets in", async () => {
  assert.deepEqual(said(await linesOf(BASE, { [NEW]: `
create policy "a" on storage.objects for insert to authenticated with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "b" on storage.objects for select using (bucket_id = 'photos');
update storage.buckets set file_size_limit = 5 * 1024 * 1024, allowed_mime_types = array['image/png'] where id = 'photos';
create policy "c" on public.projects for delete to authenticated using (exists (select 1 from public.profiles where profiles.id = auth.uid() and profiles.role = 'admin'));
create policy "d" on public.projects for update to authenticated using (exists (select 1 from public.members m where m.project_id = projects.id and m.user_id = auth.uid()));
create policy "e" on public.projects for insert to authenticated with check (owner_id = auth.uid() and note = 'new');
` })), [
    "Files in “photos”: who can add: Now signed-in people: their own folder",
    "Files in “photos”: who can read: Now everyone: all of them",
    "File bucket “photos”: largest file: Now 5 MB",
    "File bucket “photos”: kinds of file allowed: Now image/png",
    "Projects: who can delete: Now signed-in people: admins",
    "Projects: who can change: Now signed-in people: those linked to them in Members",
    "Projects: who can add: Now signed-in people: their own, only with note “new”",
  ]);
  // More asked of a row than its words can hold stays the SQL's to say
  assert.deepEqual(said(await linesOf(BASE, { [NEW]: `create policy "f" on public.projects for select using (exists (select 1 from members m where m.user_id = auth.uid() and m.project_id = projects.id and m.seen > 3));` })), ["Projects: new rule for who can read, “f” [SQL]"]);
});

test("a list of values made again to lose one is one line, and so is a job put at another time", async () => {
  const older = { "supabase/migrations/20260101_a.sql": "create type \"Role\" as enum ('ADMIN', 'USER', 'GUEST');\ncreate table users (id uuid primary key, role \"Role\" not null default 'USER');\nselect cron.schedule('digest', '0 3 * * *', 'select 1');\ncreate view totals as select count(*) from users;\ncreate function f() returns int language sql as $$ select 1 $$;" };
  assert.deepEqual(said(await linesOf(older, { [NEW]: `
create type "Role_new" as enum ('ADMIN', 'USER');
alter table users alter column role drop default;
alter table users alter column role type "Role_new" using (role::text::"Role_new");
alter type "Role" rename to "Role_old";
alter type "Role_new" rename to "Role";
drop type "Role_old";
alter table users alter column role set default 'USER';
select cron.unschedule('digest');
select cron.schedule('digest', '0 */6 * * *', 'select 1');
alter view totals set (security_invoker = on);
create or replace function f() returns int language sql security definer set search_path = '' as $$
  -- one
  select 1 $$;
` })), [
    "Role, allowed values: ADMIN, USER, GUEST → ADMIN, USER",
    "Scheduled job “digest”: every day at 03:00 UTC → every 6 hours",
    "View totals: shows each person only what the access rules let them read",
    "Function f: runs with its maker’s permissions",
  ]);
});

test("an edited migration's policy is the one of its name, and a helper it moves is no news", async () => {
  const at = "supabase/migrations/20250103_rules.sql", fn = (schema) => `create or replace function ${schema}.signed_in() returns boolean language sql as $$ select true $$;\n`;
  const rule = (schema, whose = "owner = auth.uid()") => `create policy "Owner can do everything" on public.projects for all to authenticated using (${schema}.signed_in() and ${whose});`;
  const base = [["supabase/migrations/20250102_first.sql", "create table public.projects (id uuid primary key, owner uuid);"], [at, fn("app") + rule("app")]];
  const edited = await linesOf(Object.fromEntries(base), { [at]: `create schema if not exists "own";\n${fn("own")}${rule("own")}` });
  assert.deepEqual(said(edited).filter((l) => /rule|Projects|not read/.test(JSON.stringify(l))), []);
  const loose = await linesOf(Object.fromEntries(base), { [at]: rule("app", "true") });
  assert.ok(said(loose).every((l) => !/new rule/.test(JSON.stringify(l))) && loose.length === 1);
});

test("a function written again by the same change is told once, as it ends", async () => {
  const fn = (body) => `create or replace function public.who() returns text language sql as $$ select ${body} $$;`;
  const lines = await linesOf({ "supabase/migrations/20250101_a.sql": fn("'a'") }, { "supabase/migrations/20250102_b.sql": fn("'b'"), "supabase/migrations/20250103_c.sql": fn("'c'") });
  assert.deepEqual(lines.map((l) => [l.name, l.file]), [["Function who: changed", "supabase/migrations/20250103_c.sql"]]);
});
