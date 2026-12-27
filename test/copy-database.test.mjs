// The copy of the app's own database (src/demo/database.mjs): which one an
// app has, its tables from that version's declarations, the made-up people
// in it and the sessions their cookies name, read back through a real driver
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { DEMO_EMAIL, DEMO_ID, demoWho } from "../src/demo/account.mjs";
import { DEMO_SECRET, furnish, madeUp } from "../src/demo/copy.mjs";
import { readDemo } from "../src/demo/read.mjs";
import { databaseOf, databaseWords, makeDatabase, membershipsOf, migrationsOf, seedOf, sessionCookie, sessionStyle, statementsOf, unprefixed } from "../src/demo/database.mjs";
import { readShapes } from "../src/demo/shapes.mjs";
import { appContext, walk } from "../src/routes/files.mjs";

// Node 20 has none, and a copy that needs one says so (makeDatabase)
const NO_SQLITE = await import("node:sqlite").then(() => false, () => "this Node.js has no SQLite of its own");
const base = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-copy-db-")));
test.after(() => rm(base, { recursive: true, force: true }));
let n = 0;
async function appOf(files) {
  const dir = join(base, `app${n++}`);
  for (const [file, text] of Object.entries(files)) {
    await mkdir(dirname(join(dir, file)), { recursive: true });
    await writeFile(join(dir, file), typeof text === "string" ? text : JSON.stringify(text));
  }
  return { dir, ctx: appContext(dir, await walk(dir)) };
}
const pkg = (deps) => ({ name: "app", private: true, scripts: { dev: "next dev" }, dependencies: { next: "15", ...deps } });
const PRISMA = (provider) => `datasource db {\n  provider = "${provider}"\n  url      = env("DATABASE_URL")\n  directUrl = env("DIRECT_URL")\n}\ngenerator client {\n  provider = "prisma-client-js"\n}\n`;

test("an app's own database is one a copy can have where it is Postgres or SQLite, through Prisma, Drizzle or a driver", async () => {
  const of = async (files) => databaseOf((await appOf(files)).ctx);
  assert.deepEqual(await of({ "package.json": pkg({ "@prisma/client": "6" }), "prisma/schema.prisma": PRISMA("postgresql") }), { kind: "postgres", orm: "prisma", schema: "prisma/schema.prisma", config: null, envs: ["DATABASE_URL", "DIRECT_URL"] });
  assert.equal((await of({ "package.json": pkg({ "@prisma/client": "6" }), "prisma/schema.prisma": PRISMA("sqlite") })).kind, "sqlite");
  assert.equal(await of({ "package.json": pkg({ "@prisma/client": "6" }), "prisma/schema.prisma": PRISMA("mysql") }), null, "MySQL isn't one");
  assert.equal(await of({ "package.json": pkg({ "@prisma/client": "6" }), "prisma/schema.prisma": PRISMA("mongodb") }), null);
  assert.deepEqual(await of({ "package.json": pkg({ "drizzle-orm": "0.45", postgres: "3" }), "drizzle.config.ts": 'export default { dialect: "postgresql", schema: "./src/db/schema.ts" };' }), { kind: "postgres", orm: "drizzle", schema: null, config: "drizzle.config.ts", envs: [] });
  assert.equal((await of({ "package.json": pkg({ "drizzle-orm": "0.45", "better-sqlite3": "11" }), "drizzle.config.ts": 'export default { dialect: "sqlite" };' })).kind, "sqlite");
  assert.equal((await of({ "package.json": pkg({ pg: "8" }) })).kind, "postgres", "a driver alone");
  assert.equal(await of({ "package.json": pkg({ "@supabase/ssr": "0" }) }), null, "a hosted service's own client");
  assert.equal(await of({ "package.json": pkg({ mongoose: "8" }) }), null);
});

test("a version's tables come from its migrations in the order they run, Prisma's, Drizzle's or plain SQL", async () => {
  const names = async (files, found) => (await migrationsOf((await appOf(files)).ctx, found)).map((m) => m.name);
  const prisma = { kind: "postgres", orm: "prisma", schema: "prisma/schema.prisma" };
  assert.deepEqual(await names({
    "prisma/schema.prisma": PRISMA("postgresql"), "prisma/migrations/migration_lock.toml": 'provider = "postgresql"',
    "prisma/migrations/20260102_roles/migration.sql": "alter table x add column r text;", "prisma/migrations/20260101_init/migration.sql": "create table x (id text);",
  }, prisma), ["prisma/migrations/20260101_init/migration.sql", "prisma/migrations/20260102_roles/migration.sql"]);
  assert.deepEqual(await names({ "prisma/schema.prisma": PRISMA("postgresql"), "prisma/migrations/migration_lock.toml": 'provider = "sqlite"', "prisma/migrations/1_init/migration.sql": "x" }, prisma), [], "another database's");
  const journal = { version: "7", dialect: "postgresql", entries: [{ idx: 1, tag: "0001_more" }, { idx: 0, tag: "0000_first" }] };
  const drizzle = await migrationsOf((await appOf({ "drizzle/meta/_journal.json": journal, "drizzle/0000_first.sql": "create table a (id text);\n--> statement-breakpoint\ncreate table b (id text);", "drizzle/0001_more.sql": "create table c (id text);" })).ctx, { kind: "postgres", orm: "drizzle" });
  assert.deepEqual(drizzle.map((m) => m.name), ["drizzle/0000_first.sql", "drizzle/0001_more.sql"]);
  assert.ok(!drizzle[0].sql.includes("breakpoint"));
  assert.deepEqual(await names({
    "db/migrations/002_more.up.sql": "b", "db/migrations/002_more.down.sql": "drop", "db/migrations/001_init.sql": "a", "supabase/migrations/0001.sql": "auth", "db/seed.sql": "insert",
  }, { kind: "postgres", orm: null }), ["db/migrations/001_init.sql", "db/migrations/002_more.up.sql"]);
  const [dbmate] = await migrationsOf((await appOf({ "db/migrations/1.sql": "-- migrate:up\ncreate table a (id text);\n-- migrate:down\ndrop table a;" })).ctx, { kind: "postgres", orm: null });
  assert.ok(!/drop/.test(dbmate.sql), "dbmate's way down is left out");
  assert.deepEqual(await names({ "db/schema.sql": "create table a (id text);" }, { kind: "sqlite", orm: null }), ["db/schema.sql"], "one schema file");
});

test("a file that failed whole is run statement by statement, a function's body kept whole", () => {
  assert.deepEqual(statementsOf("create table a (x text default 'a;b'); -- c;\ncreate function f() returns int as $$ select 1; $$ language sql;\n/* d; */ select \"e;f\""), [
    "create table a (x text default 'a;b')", "-- c;\ncreate function f() returns int as $$ select 1; $$ language sql", "/* d; */ select \"e;f\"",
  ]);
});

test("a library that keeps sessions as rows is known, and its cookie names one", async () => {
  const style = async (deps, files = {}) => { const { ctx } = await appOf({ "package.json": pkg(deps), ...files }); return sessionStyle(ctx, Object.keys(files)); };
  assert.equal(await style({ "next-auth": "5", "@auth/prisma-adapter": "2" }), "authjs");
  assert.equal(await style({ "next-auth": "5", "@auth/prisma-adapter": "2" }, { "auth.ts": 'export const { auth } = NextAuth({ adapter: PrismaAdapter(db), session: { strategy: "jwt" } });' }), null, "told to keep a token");
  assert.equal(await style({ "next-auth": "4" }), null, "no adapter: a token");
  assert.equal(await style({ "better-auth": "1" }), "better-auth");
  assert.equal(await style({ lucia: "3" }), "lucia");
  const signed = sessionCookie("better-auth", "tok", DEMO_SECRET);
  assert.equal(signed.name, "better-auth.session_token");
  assert.equal(decodeURIComponent(signed.value), `tok.${createHmac("sha256", DEMO_SECRET).update("tok").digest("base64")}`, "signed as better-call signs it");
  assert.deepEqual(sessionCookie("lucia", "tok", DEMO_SECRET), { name: "auth_session", value: "tok" });
  assert.equal(sessionCookie("authjs", "tok", DEMO_SECRET), null, "named for Auth.js's version by the copy");
});

// An app with Auth.js and Prisma's migrations: an enum of roles, a profile
// with one row for each person, a list, and an extension PGlite carries
const AUTHJS_PRISMA = {
  "package.json": pkg({ "next-auth": "5", "@auth/prisma-adapter": "2", "@prisma/client": "6" }),
  "prisma/schema.prisma": `${PRISMA("postgresql")}enum Role {\n  USER\n  ADMIN\n}\nmodel User {\n  id String @id @default(cuid())\n  email String @unique\n  name String?\n  username String @unique\n  role Role @default(USER)\n  emailVerified DateTime?\n  onboarded Boolean\n  createdAt DateTime @default(now())\n  updatedAt DateTime @updatedAt\n}\n`,
  "prisma/migrations/migration_lock.toml": 'provider = "postgresql"',
  "prisma/migrations/20260101000000_init/migration.sql": `CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE TYPE "Role" AS ENUM ('USER', 'ADMIN');
CREATE TABLE "User" ("id" TEXT NOT NULL, "email" TEXT NOT NULL, "name" TEXT, "username" TEXT NOT NULL, "role" "Role" NOT NULL DEFAULT 'USER', "emailVerified" TIMESTAMP(3), "onboarded" BOOLEAN NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "User_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
CREATE TABLE "Account" ("id" TEXT NOT NULL, "userId" TEXT NOT NULL, "provider" TEXT NOT NULL, CONSTRAINT "Account_pkey" PRIMARY KEY ("id"));
CREATE TABLE "Session" ("id" TEXT NOT NULL, "sessionToken" TEXT NOT NULL, "userId" TEXT NOT NULL, "expires" TIMESTAMP(3) NOT NULL, CONSTRAINT "Session_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "Session_sessionToken_key" ON "Session"("sessionToken");
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;`,
  "prisma/migrations/20260102000000_more/migration.sql": `CREATE TABLE "Settings" ("id" UUID NOT NULL DEFAULT uuid_generate_v4(), "userId" TEXT NOT NULL, "theme" TEXT NOT NULL, "plan" TEXT NOT NULL CHECK ("plan" IN ('free', 'pro')), PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "Settings_userId_key" ON "Settings"("userId");
ALTER TABLE "Settings" ADD CONSTRAINT "Settings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id");
CREATE TABLE "Post" ("id" SERIAL PRIMARY KEY, "authorId" TEXT NOT NULL, "title" TEXT NOT NULL);
CREATE POLICY "own" ON "Post" USING (auth.uid() = "authorId");`,
};

test("a copy's Postgres has that version's tables, a made-up person for each journey and the sessions their cookies name, and the app's own driver reads them", async (t) => {
  const { dir, ctx } = await appOf(AUTHJS_PRISMA), sources = [];
  const made = await makeDatabase({ dir, home: join(dir, ".."), ctx, sources, shapes: await readShapes(ctx, sources), journeys: ["guest", "member", "admin"], env: { DATABASE_URL: madeUp("DATABASE_URL", {}) }, secret: DEMO_SECRET });
  t.after(() => made.close());
  assert.equal(made.kind, "postgres");
  assert.equal(made.tables, "migrations");
  assert.equal(made.sessions, "authjs");
  assert.match(made.url, /^postgresql:\/\/postgres:postgres@127\.0\.0\.1:\d+\/postgres/);
  for (const name of ["DATABASE_URL", "DIRECT_URL", "PGHOST", "PGPORT"]) assert.ok(made.env[name], name);
  assert.equal(made.env.DATABASE_URL, made.url, "the setting that said nowhere now says here");
  assert.deepEqual(made.said, ["1 statement of its migrations left out"], "a policy on Supabase's own schema");
  assert.match(databaseWords(made), /^its own Postgres database, tables from its migrations, \d+ rows, sessions for authjs/);

  const client = new pg.Client({ connectionString: made.url });
  await client.connect();
  t.after(() => client.end());
  const users = (await client.query('select * from "User" order by email')).rows;
  assert.deepEqual(users.map((u) => [u.id, u.email, u.role, u.onboarded]), [
    [made.people.get("admin").id, `admin.${DEMO_EMAIL}`, "ADMIN", true],
    [DEMO_ID, DEMO_EMAIL, "USER", true],
  ], "Member has the demo login's own id and address, Admin one of their own and the role the code calls an admin's");
  assert.notEqual(users[0].username, users[1].username, "where only one may have it");
  assert.equal((await client.query('select count(*)::int as n from "Account"')).rows[0].n, 0, "a provider's link to an account is no person");
  assert.equal((await client.query('select count(*)::int as n from "Post"')).rows[0].n, 0, "lists stay empty");
  const settings = (await client.query('select "userId", plan from "Settings" order by "userId"')).rows;
  assert.equal(settings.length, 2, "one row for each person, where the table has one");
  assert.ok(settings.every((s) => s.plan === "pro"));
  // What Auth.js's adapter asks with the cookie's value
  const cookie = made.cookie({ journey: "member" });
  assert.equal(cookie.style, "authjs");
  const found = (await client.query('select u.email, u.role from "Session" s join "User" u on u.id = s."userId" where s."sessionToken" = $1 and s.expires > now()', [cookie.token])).rows;
  assert.deepEqual(found, [{ email: DEMO_EMAIL, role: "USER" }]);
  assert.equal(made.cookie({ journey: "guest" }), null, "a visitor has none");
});

test("a copy's SQLite is a new file in its private folder, filled the same way, with Better Auth's signed session", { skip: NO_SQLITE }, async (t) => {
  const { dir, ctx } = await appOf({
    "package.json": pkg({ "better-auth": "1", "drizzle-orm": "0.45", "better-sqlite3": "11" }),
    "drizzle.config.ts": 'export default { dialect: "sqlite", schema: "./src/schema.ts" };',
    "drizzle/meta/_journal.json": { version: "7", dialect: "sqlite", entries: [{ idx: 0, tag: "0000_init" }] },
    "drizzle/0000_init.sql": "CREATE TABLE `user` (`id` text PRIMARY KEY NOT NULL, `name` text NOT NULL, `email` text NOT NULL, `email_verified` integer NOT NULL, `role` text DEFAULT 'user', `created_at` integer NOT NULL, `updated_at` integer NOT NULL);\n--> statement-breakpoint\nCREATE UNIQUE INDEX `user_email_unique` ON `user` (`email`);\n--> statement-breakpoint\nCREATE TABLE `session` (`id` text PRIMARY KEY NOT NULL, `expires_at` integer NOT NULL, `token` text NOT NULL, `created_at` integer NOT NULL, `updated_at` integer NOT NULL, `ip_address` text, `user_id` text NOT NULL REFERENCES `user`(`id`));",
  });
  const home = join(dir, "private");
  const made = await makeDatabase({ dir, home, ctx, sources: [], shapes: await readShapes(ctx, []), journeys: ["guest", "member"], env: {}, secret: DEMO_SECRET });
  t.after(() => made.close());
  assert.equal(made.kind, "sqlite");
  assert.equal(made.url, join(home, "vibegarden-copy.db"), "better-sqlite3 opens a path");
  assert.deepEqual(await readdir(home), ["vibegarden-copy.db"]);
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(made.url, { readOnly: true });
  t.after(() => db.close());
  const cookie = made.cookie({ journey: "member" });
  assert.equal(cookie.name, "better-auth.session_token");
  const [token] = decodeURIComponent(cookie.value).split(".");
  const row = db.prepare("select u.id, u.email, u.email_verified, s.expires_at from session s join user u on u.id = s.user_id where s.token = ?").get(token);
  assert.deepEqual({ ...row }, { id: DEMO_ID, email: DEMO_EMAIL, email_verified: 1, expires_at: Date.parse("2099-01-01T00:00:00.000Z") / 1000 });
});

test("an app with no database a copy can have gets none", async () => {
  const { dir, ctx } = await appOf({ "package.json": pkg({ "@clerk/nextjs": "6" }) });
  assert.equal(await makeDatabase({ dir, home: dir, ctx, sources: [], shapes: await readShapes(ctx, []), journeys: ["guest", "member"], env: {}, secret: DEMO_SECRET }), null);
});

test("a copy is pointed at its own database, the app's .env taken away first, and each user's cookie names their session there", async (t) => {
  const { dir, ctx } = await appOf({ ...AUTHJS_PRISMA, ".env": "DATABASE_URL=postgresql://someone:secret@db.example.test/real\nNEXT_PUBLIC_NAME=Shop\n", "node_modules/next-auth/package.json": { name: "next-auth", version: "5.0.0-beta.30" } });
  const sources = [], demo = await readDemo(ctx, sources), order = [];
  const clear = async () => { order.push("cleared"); await rm(join(dir, ".env")); };
  const furnished = await furnish({ dir, home: join(dir, ".."), url: "http://localhost:4000", framework: "next", ctx, sources, demo, journeys: ["guest", "member", "admin"], clear });
  t.after(() => furnished.close());
  assert.deepEqual(order, ["cleared"]);
  assert.match(furnished.env.DATABASE_URL, /^postgresql:\/\/postgres:postgres@127\.0\.0\.1:\d+\//, "the copy's own, never the app's");
  assert.equal(furnished.env.DIRECT_URL, furnished.env.DATABASE_URL);
  assert.equal(furnished.env.NEXT_PUBLIC_NAME, "Shop", "a setting meant for its pages keeps its value");
  assert.match(furnished.database, /^its own Postgres database, tables from its migrations/);
  const member = furnished.cookiesFor(demoWho("member", ["guest", "member", "admin"], demo.shapes));
  assert.deepEqual(member.filter((c) => c.name === "authjs.session-token"), [{ name: "authjs.session-token", value: "vibegarden-demo-session-member" }], "the session row's token, not a token of its own");
  const client = new pg.Client({ connectionString: furnished.env.DATABASE_URL });
  await client.connect();
  t.after(() => client.end());
  const admin = furnished.cookiesFor(demoWho("admin", ["guest", "member", "admin"], demo.shapes)).find((c) => c.name === "authjs.session-token");
  assert.deepEqual((await client.query('select u.role from "Session" s join "User" u on u.id = s."userId" where s."sessionToken" = $1', [admin.value])).rows, [{ role: "ADMIN" }]);
});

test("a copy whose database can't be made says why, and its address stays where nothing listens", async (t) => {
  const { dir, ctx } = await appOf({ "package.json": pkg({ "@prisma/client": "6", "next-auth": "5" }), "prisma/schema.prisma": PRISMA("postgresql") });
  const furnished = await furnish({ dir, home: join(dir, ".."), url: "http://localhost:4000", framework: "next", ctx, sources: [], demo: await readDemo(ctx, []), journeys: ["guest", "member"] });
  t.after(() => furnished.close());
  // No migrations, and no Prisma of its own to push with
  assert.match(furnished.database, /prisma push: prisma couldn’t start|prisma push/);
  assert.match(furnished.env.DATABASE_URL, /127\.0\.0\.1:\d+/);
});

// ---- What a person belongs to (F4) ----
// Better Auth's organization plugin, as its own migration makes it: a
// member and a team member join a person to a group, an invitation doesn't
const ORGANIZATIONS = `CREATE TABLE "user" ("id" text PRIMARY KEY NOT NULL, "name" text NOT NULL, "email" text NOT NULL UNIQUE, "email_verified" boolean DEFAULT false NOT NULL, "role" text, "created_at" timestamp DEFAULT now() NOT NULL, "updated_at" timestamp DEFAULT now() NOT NULL);
CREATE TABLE "organization" ("id" text PRIMARY KEY NOT NULL, "name" text NOT NULL, "slug" text NOT NULL UNIQUE, "logo" text, "created_at" timestamp NOT NULL, "metadata" text);
CREATE TABLE "member" ("id" text PRIMARY KEY NOT NULL, "organization_id" text NOT NULL, "user_id" text NOT NULL, "role" text DEFAULT 'member' NOT NULL, "created_at" timestamp NOT NULL);
CREATE TABLE "team" ("id" text PRIMARY KEY NOT NULL, "name" text NOT NULL, "organization_id" text NOT NULL, "created_at" timestamp NOT NULL);
CREATE TABLE "team_member" ("id" text PRIMARY KEY NOT NULL, "team_id" text NOT NULL, "user_id" text NOT NULL, "created_at" timestamp);
CREATE TABLE "invitation" ("id" text PRIMARY KEY NOT NULL, "organization_id" text NOT NULL, "email" text NOT NULL, "role" text, "status" text DEFAULT 'pending' NOT NULL, "expires_at" timestamp NOT NULL, "inviter_id" text NOT NULL);
CREATE TABLE "session" ("id" text PRIMARY KEY NOT NULL, "expires_at" timestamp NOT NULL, "token" text NOT NULL UNIQUE, "created_at" timestamp NOT NULL, "updated_at" timestamp NOT NULL, "user_id" text NOT NULL, "active_organization_id" text, "active_team_id" text);
CREATE TABLE "post" ("id" serial PRIMARY KEY, "title" text NOT NULL);
CREATE TABLE "like" ("user_id" text NOT NULL, "post_id" integer NOT NULL);
ALTER TABLE "member" ADD CONSTRAINT "member_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE cascade;
ALTER TABLE "member" ADD CONSTRAINT "member_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE cascade;
ALTER TABLE "team" ADD CONSTRAINT "team_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "organization"("id");
ALTER TABLE "team_member" ADD CONSTRAINT "team_member_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "team"("id");
ALTER TABLE "team_member" ADD CONSTRAINT "team_member_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "user"("id");
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "organization"("id");
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_inviter_id_fk" FOREIGN KEY ("inviter_id") REFERENCES "user"("id");
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "user"("id");
ALTER TABLE "like" ADD CONSTRAINT "like_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "user"("id");
ALTER TABLE "like" ADD CONSTRAINT "like_post_id_fk" FOREIGN KEY ("post_id") REFERENCES "post"("id");`;
const drizzleApp = (sql, deps = {}, more = {}) => ({
  "package.json": pkg({ "better-auth": "1", "drizzle-orm": "0.45", pg: "8", ...deps }),
  "drizzle.config.ts": 'export default { dialect: "postgresql", schema: "./db/schema.ts" };',
  "drizzle/meta/_journal.json": { version: "7", dialect: "postgresql", entries: [{ idx: 0, tag: "0000_init" }] },
  "drizzle/0000_init.sql": sql,
  ...more,
});

test("in a copy, each made-up person is a member of one made-up organization and its team, and their session names it, read off the foreign keys", async (t) => {
  const { dir, ctx } = await appOf(drizzleApp(ORGANIZATIONS));
  const made = await makeDatabase({ dir, home: join(dir, ".."), ctx, sources: [], shapes: await readShapes(ctx, []), journeys: ["guest", "member", "admin"], env: {}, secret: DEMO_SECRET });
  t.after(() => made.close());
  assert.deepEqual(made.groups, ["organization", "team"]);
  assert.deepEqual(made.said, [], "every row went in");
  assert.match(databaseWords(made), /with the made-up people members of one organization and one team, sessions for better-auth/);
  const client = new pg.Client({ connectionString: made.url });
  await client.connect();
  t.after(() => client.end());
  const orgs = (await client.query('select id, name, slug from "organization"')).rows;
  assert.equal(orgs.length, 1, "one, shared by every made-up person");
  const members = (await client.query('select m.role, u.email, m.organization_id, m.id from "member" m join "user" u on u.id = m.user_id order by u.email')).rows;
  assert.deepEqual(members.map((m) => [m.email, m.role, m.organization_id]), [[`admin.${DEMO_EMAIL}`, "admin", orgs[0].id], [DEMO_EMAIL, "member", orgs[0].id]], "each with their own role in it");
  assert.notEqual(members[0].id, members[1].id, "a membership's own key is its own");
  const teams = (await client.query('select t.organization_id, count(tm.*)::int as n from "team" t join "team_member" tm on tm.team_id = t.id group by t.organization_id')).rows;
  assert.deepEqual(teams, [{ organization_id: orgs[0].id, n: 2 }], "a team in that organization, made after it");
  assert.equal((await client.query('select count(*)::int as n from "invitation"')).rows[0].n, 0, "an invitation joins nobody");
  assert.equal((await client.query('select count(*)::int as n from "like"')).rows[0].n, 0, "nor does a like: a post is no group");
  const token = decodeURIComponent(made.cookie({ journey: "member" }).value).split(".")[0];
  const [session] = (await client.query('select active_organization_id, active_team_id from "session" where token = $1', [token])).rows;
  assert.equal(session.active_organization_id, orgs[0].id, "the session's organization of the moment");
  assert.ok(session.active_team_id);
});

test("a group the database has already is joined, not made again, and a person's own column naming one is filled", async (t) => {
  const sql = `CREATE TABLE "User" ("id" serial PRIMARY KEY, "email" text NOT NULL UNIQUE, "name" text, "currentWorkspaceId" integer);
CREATE TABLE "Workspace" ("id" serial PRIMARY KEY, "name" text NOT NULL, "ownerId" integer NOT NULL REFERENCES "User"("id"));
CREATE TABLE "WorkspaceUser" ("workspaceId" integer NOT NULL REFERENCES "Workspace"("id"), "userId" integer NOT NULL REFERENCES "User"("id"), "role" text NOT NULL, PRIMARY KEY ("workspaceId", "userId"));
ALTER TABLE "User" ADD CONSTRAINT "User_ws_fk" FOREIGN KEY ("currentWorkspaceId") REFERENCES "Workspace"("id");
INSERT INTO "User" ("email", "name") VALUES ('first@example.test', 'First');
INSERT INTO "Workspace" ("name", "ownerId") VALUES ('Already here', 1);`;
  const { dir, ctx } = await appOf(drizzleApp(sql));
  const made = await makeDatabase({ dir, home: join(dir, ".."), ctx, sources: [], shapes: await readShapes(ctx, []), journeys: ["guest", "member"], env: {}, secret: DEMO_SECRET });
  t.after(() => made.close());
  const client = new pg.Client({ connectionString: made.url });
  await client.connect();
  t.after(() => client.end());
  assert.equal(made.people.get("member").id, 2, "counted after the people it has");
  assert.deepEqual((await client.query('select "workspaceId", "userId" from "WorkspaceUser"')).rows, [{ workspaceId: 1, userId: 2 }], "the workspace it had");
  assert.deepEqual((await client.query('select "currentWorkspaceId" from "User" where id = 2')).rows, [{ currentWorkspaceId: 1 }]);
  assert.equal((await client.query('select count(*)::int as n from "Workspace"')).rows[0].n, 1);
});

test("a copy's SQLite joins its people to a group the same way, by the foreign keys SQLite keeps", { skip: NO_SQLITE }, async (t) => {
  const { dir, ctx } = await appOf({
    "package.json": pkg({ "better-sqlite3": "11" }),
    "db/schema.sql": "CREATE TABLE users (id text PRIMARY KEY, email text NOT NULL UNIQUE, name text);\nCREATE TABLE teams (id text PRIMARY KEY, name text NOT NULL);\nCREATE TABLE team_members (id integer PRIMARY KEY AUTOINCREMENT, team_id text NOT NULL REFERENCES teams, user_id text NOT NULL REFERENCES users(id), role text NOT NULL);\nCREATE TABLE projects (id text PRIMARY KEY, name text NOT NULL);\nCREATE TABLE project_stars (user_id text NOT NULL REFERENCES users(id), project_id text NOT NULL REFERENCES projects(id));",
  });
  const made = await makeDatabase({ dir, home: join(dir, "private"), ctx, sources: [], shapes: await readShapes(ctx, []), journeys: ["guest", "member"], env: {}, secret: DEMO_SECRET });
  t.after(() => made.close());
  assert.deepEqual(made.groups, ["teams"]);
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(made.url, { readOnly: true });
  t.after(() => db.close());
  assert.deepEqual(db.prepare("select tm.user_id, t.name is not null as named from team_members tm join teams t on t.id = tm.team_id").all().map((r) => ({ ...r })), [{ user_id: DEMO_ID, named: 1 }]);
  assert.equal(db.prepare("select count(*) as n from project_stars").get().n, 0, "a star isn't a membership: a project is a group only where the table says member");
});

test("tables named with a prefix they all share (Drizzle's pgTableCreator) are read by the names after it: the session and the membership go in", { skip: NO_SQLITE }, async (t) => {
  const { dir, ctx } = await appOf({
    "package.json": pkg({ "better-auth": "1", "drizzle-orm": "0.45", "better-sqlite3": "11" }),
    "drizzle.config.ts": 'export default { dialect: "sqlite", schema: "./src/schema.ts" };',
    "drizzle/meta/_journal.json": { version: "7", dialect: "sqlite", entries: [{ idx: 0, tag: "0000_init" }] },
    "drizzle/0000_init.sql": ["CREATE TABLE `acme_user` (`id` text PRIMARY KEY NOT NULL, `name` text NOT NULL, `email` text NOT NULL UNIQUE, `email_verified` integer NOT NULL, `created_at` integer NOT NULL, `updated_at` integer NOT NULL);",
      "CREATE TABLE `acme_organization` (`id` text PRIMARY KEY NOT NULL, `name` text NOT NULL, `slug` text NOT NULL UNIQUE, `created_at` integer NOT NULL);",
      "CREATE TABLE `acme_member` (`id` text PRIMARY KEY NOT NULL, `organization_id` text NOT NULL REFERENCES `acme_organization`(`id`), `user_id` text NOT NULL REFERENCES `acme_user`(`id`), `role` text NOT NULL, `created_at` integer NOT NULL);",
      "CREATE TABLE `acme_session` (`id` text PRIMARY KEY NOT NULL, `expires_at` integer NOT NULL, `token` text NOT NULL UNIQUE, `created_at` integer NOT NULL, `updated_at` integer NOT NULL, `user_id` text NOT NULL REFERENCES `acme_user`(`id`), `active_organization_id` text);"].join("\n--> statement-breakpoint\n"),
  });
  const made = await makeDatabase({ dir, home: join(dir, "private"), ctx, sources: [], shapes: await readShapes(ctx, []), journeys: ["guest", "member"], env: {}, secret: DEMO_SECRET });
  t.after(() => made.close());
  assert.deepEqual([made.sessions, made.groups], ["better-auth", ["organization"]]);
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(made.url, { readOnly: true });
  t.after(() => db.close());
  const [token] = decodeURIComponent(made.cookie({ journey: "member" }).value).split(".");
  const row = db.prepare("select s.user_id, m.organization_id = s.active_organization_id as same from acme_session s join acme_member m on m.user_id = s.user_id where s.token = ?").get(token);
  assert.deepEqual({ ...row }, { user_id: DEMO_ID, same: 1 });

  const named = (...names) => unprefixed(names.map((name) => ({ name, columns: [] }))).map((t) => t.base ?? t.name);
  assert.deepEqual(named("acme_user", "acme_session", "acme_post", "_journal"), ["user", "session", "post", "_journal"]);
  assert.deepEqual(named("user", "user_settings", "posts", "comments"), ["user", "user_settings", "posts", "comments"], "a prefix needs a table of people after it");
  assert.deepEqual(named("app_users", "orders", "products", "reviews", "carts"), ["app_users", "orders", "products", "reviews", "carts"], "and at least half the tables");
});

test("the tables that join a person to a group are known by their foreign keys and names alone", () => {
  const col = (name, ref = null, more = {}) => ({ name, type: { t: "string", db: "text" }, nullable: false, defaulted: false, ...(ref ? { ref: { table: ref, column: "id" } } : {}), ...more });
  const users = { name: "users", columns: [col("id", null, { primary: true }), col("email")] };
  const table = (name, ...columns) => ({ name, columns: [col("id", null, { primary: true, defaulted: true }), ...columns] });
  const tables = [users, table("organizations", col("name")), table("projects", col("name")), table("organization_members", col("user_id", "users"), col("organization_id", "organizations")),
    table("project_members", col("member_id", "users"), col("project_id", "projects")), table("project_likes", col("user_id", "users"), col("project_id", "projects")),
    table("invites", col("inviter_id", "users"), col("organization_id", "organizations")), table("transfers", col("user_id", "users"), col("organization_id", "organizations"), col("approver_id", "users"))];
  assert.deepEqual(membershipsOf(tables, users).map((m) => [m.table.name, m.group.name]), [["organization_members", "organizations"], ["project_members", "projects"]]);
});

test("an app's own seed runs in the copy against the copy's database, and its people join what it made; one whose code names a database's address doesn't run", async (t) => {
  const seedCode = 'import pg from "pg";\nconst c = new pg.Client({ connectionString: process.env.DATABASE_URL });\nawait c.connect();\nawait c.query(`insert into "organization" (id, name, slug, created_at) values (\'org-seeded\', \'Seeded\', \'seeded\', now())`);\nawait c.end();\n';
  const files = drizzleApp(ORGANIZATIONS, {}, { "scripts-seed.mjs": seedCode });
  files["package.json"] = { ...files["package.json"], scripts: { dev: "next dev", "db:seed": "node scripts-seed.mjs" } };
  const { dir, ctx } = await appOf(files);
  // The app's own packages, as a copy links them: the folder pg is found in
  // from here, wherever that is (a worktree may have none of its own and
  // find the one above it)
  const pgAt = fileURLToPath(import.meta.resolve("pg"));
  await symlink(pgAt.slice(0, pgAt.lastIndexOf(`${sep}node_modules${sep}`) + `${sep}node_modules`.length), join(dir, "node_modules"), "dir");
  assert.deepEqual(await seedOf(ctx, ["scripts-seed.mjs"]), { command: "node scripts-seed.mjs", from: "its db:seed script" });
  const made = await makeDatabase({ dir, home: join(dir, ".."), ctx, sources: ["scripts-seed.mjs"], shapes: await readShapes(ctx, []), journeys: ["guest", "member"], env: { PATH: process.env.PATH }, secret: DEMO_SECRET, copy: true, seedMs: 180_000 });
  t.after(() => made.close());
  assert.equal(made.seed, "its db:seed script", made.said.join("; "));
  assert.match(databaseWords(made), /tables from its migrations, rows from its db:seed script/);
  const client = new pg.Client({ connectionString: made.url });
  await client.connect();
  t.after(() => client.end());
  assert.deepEqual((await client.query('select organization_id from "member"')).rows, [{ organization_id: "org-seeded" }], "the organization its seed made");

  const named = await appOf({ "package.json": { scripts: { seed: "tsx seed.ts" } }, "seed.ts": 'const db = new Pool({ connectionString: "postgresql://me:pw@localhost:5432/mine" });' });
  assert.match((await seedOf(named.ctx, ["seed.ts"])).none, /names a database’s address/);
  const fallback = await appOf({ "package.json": { scripts: { "db:seed": "tsx seed.ts" } }, "seed.ts": 'const url = process.env.DATABASE_URL ?? "postgresql://me:pw@localhost:5432/mine";' });
  assert.equal((await seedOf(fallback.ctx, ["seed.ts"])).command, "tsx seed.ts", "an address only in place of the setting is never used: the copy gives the setting");
  const docker = await appOf({ "package.json": { scripts: { seed: "docker compose exec db psql -f seed.sql" } } });
  assert.match((await seedOf(docker.ctx, [])).none, /reaches more than its database/);
  const prisma = await appOf({ "package.json": { prisma: { seed: "tsx prisma/seed.ts" } } });
  assert.deepEqual(await seedOf(prisma.ctx, []), { command: "tsx prisma/seed.ts", from: "Prisma’s seed" });
});

// Lists: what belongs to a person or their team, what that must refer to,
// and what is never made up. The user's plan leads to no row
const LISTS = {
  "package.json": pkg({ "next-auth": "5", "@auth/prisma-adapter": "2", pg: "8" }),
  "db/migrations/001_init.sql": `create table users (id uuid primary key default gen_random_uuid(), email text not null unique, name text, plan_id uuid);
create table plans (id uuid primary key, name text not null);
alter table users add constraint users_plan foreign key (plan_id) references plans(id);
create table organizations (id uuid primary key, name text not null);
create table organization_members (id uuid primary key, user_id uuid not null references users(id), organization_id uuid not null references organizations(id), role text not null);
create table categories (id serial primary key, name varchar(12) not null unique);
create table products (id uuid primary key, organization_id uuid not null references organizations(id), category_id integer not null references categories(id), title text not null, slug text not null unique, price integer not null, image text not null, shout text generated always as (upper(title)) stored);
create table orders (id serial primary key, user_id uuid not null references users(id), deleted_by uuid references users(id), status text not null default 'open' check (status in ('open', 'paid', 'late')), reference varchar(8) not null, total numeric not null, opens time not null, created_at timestamptz not null default now(), deleted_at timestamptz, unique (user_id, reference));
create table order_items (order_id integer not null references orders(id), product_id uuid not null references products(id), quantity integer not null, primary key (order_id, product_id));
create table projects (id uuid primary key, organization_id uuid not null references organizations(id), created_by uuid not null references users(id), name text not null unique, contact_email text not null unique, upload_id text not null unique);
create table follows (follower_id uuid not null references users(id), followed_id uuid not null references users(id));
create table invitations (id uuid primary key, user_id uuid not null references users(id));
create table bank_links (id uuid primary key, user_id uuid not null references users(id), access_token text not null);
create table bank_payments (id uuid primary key, user_id uuid not null references users(id), bank_link_id uuid not null references bank_links(id));
create table news (id uuid primary key, title text not null);`,
};
async function listsOf(t, samples, files = LISTS) {
  const { dir, ctx } = await appOf(files);
  const made = await makeDatabase({ dir, home: join(dir, ".."), ctx, sources: [], shapes: await readShapes(ctx, []), journeys: ["guest", "member", "admin"], env: {}, secret: DEMO_SECRET, samples });
  const client = new pg.Client({ connectionString: made.url });
  await client.connect();
  t.after(async () => { await client.end(); await made.close(); });
  return { made, rows: async (table) => (await client.query(`select * from ${table} order by 1, 2`)).rows };
}

test("with sample rows a copy's lists hold a few for each person and their team, with what those must refer to, and none of what lets someone in", async (t) => {
  const { made, rows } = await listsOf(t, true), me = made.people.get("member").id;
  assert.deepEqual(made.said, []);
  assert.equal((await rows("users")).length, 2, "a plan no table holds keeps nobody out");
  const orders = (await rows("orders")).filter((o) => o.user_id === me);
  assert.deepEqual(orders.map((o) => [o.status, Number(o.total), o.opens, o.deleted_by, o.deleted_at]), [["paid", 10, "09:00:00", null, null], ["open", 20, "09:00:00", null, null], ["late", 30, "09:00:00", null, null]]);
  assert.equal(new Set(orders.map((o) => o.reference)).size, 3, "no two alike where the table forbids it");
  assert.deepEqual(orders.map((o) => o.created_at.toISOString().slice(0, 10)), ["2026-01-01", "2025-12-31", "2025-12-30"], "never the hour it was made");
  const products = await rows("products");
  assert.deepEqual(products.map((p) => p.title).sort(), ["Sample product 1", "Sample product 2", "Sample product 3"], "a team's are everyone's");
  assert.ok(products.every((p) => p.image.startsWith("data:") && p.shout === p.title.toUpperCase()));
  assert.equal((await rows("categories")).length, 3, "what a product must have");
  assert.equal((await rows("order_items")).length, 6);
  for (const table of ["follows", "invitations", "bank_links", "bank_payments", "news", "plans"]) assert.equal((await rows(table)).length, 0, table);
  const projects = await rows("projects"), named = (list) => list.map((p) => p.name).sort();
  assert.deepEqual(named(projects), ["Sample project 1", "Sample project 2", "Sample project 3", "Sample project 4"], "a team's list says no name twice");
  assert.deepEqual(named(projects.filter((p) => p.created_by !== me)), ["Sample project 4"], "and each of them has one of their own");
  assert.deepEqual([new Set(projects.map((p) => p.contact_email)).size, new Set(projects.map((p) => p.upload_id)).size, projects.every((p) => /@example\.test$/.test(p.contact_email))], [4, 4, true], "each its own where the table asks for it");
  assert.equal(made.sampled, 3 + 3 + 6 + 6 + 4);
  assert.match(databaseWords(made), /, 22 sample rows/);
});

test("sample rows are the same each time, and in a version with a column or a table more", async (t) => {
  const more = { ...LISTS, "db/migrations/002_more.sql": "alter table orders add column note text; create table alerts (id uuid primary key, user_id uuid not null references users(id));" };
  const [a, b, c] = await Promise.all([listsOf(t, true), listsOf(t, true), listsOf(t, true, more)]);
  for (const table of ["orders", "products", "order_items", "projects"]) {
    const had = await a.rows(table);
    assert.deepEqual(await b.rows(table), had, table);
    assert.deepEqual((await c.rows(table)).map(({ note, ...row }) => row), had, table);
  }
  const { made, rows } = await listsOf(t, false);
  assert.equal(made.sampled, 0);
  assert.equal((await rows("orders")).length, 0, "none unless asked for");
});
