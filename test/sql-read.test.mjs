// A migration's text into statements, with PostgreSQL's own parser.
// docs/specs/2026-12-18-sql-changes-design.md
import assert from "node:assert/strict";
import { test } from "node:test";
import { sqlReader } from "../src/sql-read.mjs";

test("each statement with its node, its first line and its own text", async () => {
  const text = "-- The projects\ncreate table projects (id uuid primary key, name text);\n\n/* on */\nalter table projects\n  enable row level security;\ncreate index i on projects (name)";
  const { statements } = await sqlReader().read(text, "a");
  assert.deepEqual(statements.map(({ node, line, text }) => ({ node, line, text })), [
    { node: "CreateStmt", line: 2, text: "create table projects (id uuid primary key, name text);" },
    { node: "AlterTableStmt", line: 5, text: "alter table projects\n  enable row level security;" },
    { node: "IndexStmt", line: 7, text: "create index i on projects (name)" },
  ]);
  assert.equal(statements[1].stmt.relation.relname, "projects", "the node's own object");
});

test("a character of several bytes before a statement moves nothing", async () => {
  const { statements } = await sqlReader().read("comment on table t is 'é café ☕';\ncreate table u (id int);", "b");
  assert.deepEqual(statements.map(({ line, text }) => [line, text]), [[1, "comment on table t is 'é café ☕';"], [2, "create table u (id int);"]]);
});

test("a file that isn't PostgreSQL is one unread place, not an error", async () => {
  const text = "-- Something else\ndb.users.createIndex({ email: 1 });\n";
  assert.deepEqual(await sqlReader().read(text, "c"), { unread: { line: 1, text: text.trim() } });
  assert.deepEqual(await sqlReader().read("", "empty"), { statements: [] });
});

test("SQLite's and MySQL's spelling is read statement by statement, and shown as it is written", async () => {
  const text = "PRAGMA foreign_keys=OFF;--> statement-breakpoint\nCREATE TABLE `notes` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,\n\t`user_id` text DEFAULT 'a;`b`' REFERENCES user(id)\n) STRICT;\n--> statement-breakpoint\nALTER TABLE `notes` ADD `body` text;\nCREATE TRIGGER t AFTER INSERT ON notes BEGIN UPDATE notes SET body = 'x'; END;\nALTER TABLE t MODIFY COLUMN x int;\nCREATE TABLE `m` (`id` int(11) unsigned NOT NULL AUTO_INCREMENT) ENGINE=InnoDB DEFAULT CHARSET=utf8;";
  const { statements } = await sqlReader().read(text, "sqlite");
  assert.deepEqual(statements.map(({ node, line }) => [node, line]), [["CreateStmt", 2], ["AlterTableStmt", 7], ["Unread", 8], ["Unread", 9], ["CreateStmt", 10]]);
  assert.match(statements[0].text, /^CREATE TABLE `notes`[\s\S]*STRICT;$/);
  assert.equal(statements[0].stmt.tableElts[1].ColumnDef.constraints[0].Constraint.raw_expr.A_Const.sval.sval, "a;`b`", "quoted text is left alone");
});

test("without the parser it says so, and that answer isn't kept", async () => {
  let loads = 0;
  const failing = sqlReader({ load: async () => { loads++; throw new Error("Playwright isn't installed"); } });
  assert.deepEqual(await failing.read("create table a (id int);", "d"), { missing: true });
  assert.deepEqual(await failing.read("create table a (id int);", "d"), { missing: true });
  assert.equal(loads, 2, "tried again, not kept");
  const { statements } = await sqlReader().read("create table a (id int);", "d");
  assert.equal(statements.length, 1);
});

test("a file is read once for its key", async () => {
  let parses = 0;
  const real = await import("libpg-query");
  const reader = sqlReader({ load: async () => ({ parse: (text) => { parses++; return real.parse(text); } }) });
  const first = await reader.read("create table a (id int);", "e");
  assert.equal(await reader.read("create table a (id int);", "e"), first);
  assert.equal(parses, 1);
});
