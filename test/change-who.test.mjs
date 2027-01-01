// Which lines say that who gets in is another now (src/change-who.mjs), on what
// the readers themselves write: a reader that words one otherwise fails here
import assert from "node:assert/strict";
import { test } from "node:test";
import { backendLines } from "../src/change-backend.mjs";
import { rulesBetween } from "../src/change-rules.mjs";
import { sqlLines } from "../src/change-sql.mjs";
import { whoFirst } from "../src/change-who.mjs";
import { sqlReader } from "../src/sql-read.mjs";

// What is marked of a change, as "name: before → after"
const marked = (lines) => whoFirst(lines).filter((line) => line.access).map(({ name, before, after }) => (before === null && after === null ? name : `${name}: ${before} → ${after}`));
const page = (body) => `export function Team({ user }) { ${body} return <main><h1>Team</h1></main>; }`;
const code = (before, after, file = "src/pages/Team.tsx") => marked(rulesBetween([file], ...[before, after].map((text) => ({ text: (f) => (f === file ? text : null), resolve: () => null }))));

test("a role, a permission or a kind of user asked for in the code", () => {
  const gone = (check) => code(page(`if (${check}) return null;`), page(""));
  assert.deepEqual(gone("!user.isAdmin"), ["Role checked: admin → none"]);
  assert.deepEqual(gone('!hasRole("admin")'), ["Role checked: admin → none"]);
  assert.deepEqual(gone('!hasPermission("team.edit")'), ["Permission checked: team.edit → none"]);
  assert.deepEqual(gone('user.role !== "admin"'), ["User role checked: admin → none"]);
  assert.deepEqual(gone('user.type !== "admin"'), ["User type checked: admin → none"]);
  assert.deepEqual(code(page("if (items.length > 10) return null;"), page("if (items.length > 20) return null;")), []);
});

test("a server's own: a procedure, a function's settings, a route that no longer refuses, a database's rules", () => {
  const server = (file, before, after) => marked(backendLines({ files: [{ file, before, after }] }));
  const fire = (who) => `rules_version = '2';\nservice cloud.firestore {\n  match /databases/{d}/documents {\n    match /notes/{id} { allow read: if ${who}; }\n  }\n}\n`;
  assert.deepEqual(server("firestore.rules", fire("request.auth != null"), fire("true")), ["Who may read notes: anyone signed in → anyone"]);
  assert.deepEqual(server("supabase/config.toml", "[functions.pay]\nverify_jwt = true\n", "[functions.pay]\nverify_jwt = false\n"), ["Function pay, “sign-in asked first”: yes → no"]);
  const procedure = (kind) => `export const post = createTRPCRouter({ remove: ${kind}.mutation(async ({ ctx }) => ctx.db.post.delete()) });`;
  assert.deepEqual(server("src/server/routers/post.ts", procedure("protectedProcedure"), procedure("publicProcedure")), ["Remove sign-in: needed → not needed"]);
  const route = (check) => `export async function GET(req) { ${check}return Response.json(await db.plan.findMany()); }`;
  assert.deepEqual(server("app/api/plans/route.ts", route('const user = await getUser(); if (!user) return new Response("Unauthorized", { status: 401 }); '), route("")), ["/api/plans: changed, can no longer answer “sign in first” (401)"]);
});

test("a migration: a policy, the access rules, a grant and a view; none of a table made in the same change", async () => {
  const reader = sqlReader(), read = async (sql, n) => [{ file: `supabase/migrations/${n}.sql`, ...(await reader.read(sql, `${n}${sql}`)) }];
  const table = "create table projects (id int, user_id uuid); alter table projects enable row level security;", own = "create policy mine on projects for select to authenticated using (auth.uid() = user_id);", all = "create policy every on projects for select using (true);";
  const sql = async (older, added) => marked(sqlLines({ older: await read(older, 1), added: await read(added, 2) }));
  assert.deepEqual(await sql(table + own, all), ["Projects: who can read: null → everyone: all of them"]);
  assert.equal((await sql(table + own, "drop policy mine on projects;")).length, 1);
  assert.deepEqual(await sql(table, "alter table projects disable row level security;"), ["Projects: access rules turned off"]);
  assert.deepEqual(await sql(table, "grant select on projects to anon;"), ["Projects: permission to read given to visitors"]);
  for (const off of ["off", "false"]) assert.deepEqual(await sql(table, `alter view public.v set (security_invoker = ${off});`), ["View v: shows everything, whatever the access rules say"], off);
  assert.deepEqual(await sql(table, "alter view public.v set (security_invoker = on);"), ["View v: shows each person only what the access rules let them read"]);
  assert.deepEqual(await sql("select 1;", table + all), []);
});
