// The copy of the app's own database (src/demo/database.mjs): which one an
// app has, its tables from that version's declarations, the made-up people
// in it and the sessions their cookies name, read back through a real driver
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import pg from "pg";
import { DEMO_EMAIL, DEMO_ID, demoWho } from "../src/demo/account.mjs";
import { DEMO_SECRET, furnish, madeUp } from "../src/demo/copy.mjs";
import { readDemo } from "../src/demo/read.mjs";
import { databaseOf, databaseWords, makeDatabase, migrationsOf, sessionCookie, sessionStyle, statementsOf } from "../src/demo/database.mjs";
import { readShapes } from "../src/demo/shapes.mjs";
import { appContext, walk } from "../src/routes/files.mjs";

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

test("a copy's SQLite is a new file in its private folder, filled the same way, with Better Auth's signed session", async (t) => {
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
