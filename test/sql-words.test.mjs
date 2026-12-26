// The fixed words for a policy and a check's limit: said only where every
// piece is in the table, else nothing guessed.
// docs/specs/2026-12-18-sql-changes-design.md
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkLimit, cronWords, policyWords, tableName } from "../src/sql-words.mjs";
import { sqlReader } from "../src/sql-read.mjs";

const reader = sqlReader();
const one = async (sql) => (await reader.read(sql, sql)).statements[0].stmt;
const policy = async (rest) => policyWords(await one(`create policy "p" on projects ${rest};`));
const check = async (expr) => checkLimit((await one(`alter table projects add constraint c check (${expr});`)).cmds[0].AlterTableCmd.def.Constraint.raw_expr);

test("what a policy lets, and to whom", async () => {
  assert.deepEqual(await policy("for select to authenticated using (auth.uid() = owner_id)"), { what: "who can read", value: "signed-in people: their own" });
  assert.deepEqual(await policy("for insert to anon with check (true)"), { what: "who can add", value: "visitors: all of them" });
  assert.deepEqual(await policy("for update using (owner_id = auth.uid())"), { what: "who can change", value: "everyone: their own" }, "either way round, no role");
  assert.deepEqual(await policy("for select to anon, authenticated using (true)"), { what: "who can read", value: "everyone: all of them" }, "visitors and signed-in people are everyone there is");
  assert.deepEqual(await policy("for delete to public using (false)"), { what: "who can delete", value: "everyone: nobody" });
  assert.deepEqual(await policy("for all to authenticated using (public.has_role(auth.uid(), 'admin'))"), { what: "who can read and change", value: "signed-in people: admins" });
  assert.deepEqual(await policy("to authenticated using (has_role(auth.uid(), 'moderator'::app_role))"), { what: "who can read and change", value: "signed-in people: moderators" }, "no command is all");
  assert.deepEqual(await policy("for select to authenticated using (auth.uid() = owner_id or has_role(auth.uid(), 'admin'))"), { what: "who can read", value: "signed-in people: their own and admins" });
  assert.deepEqual(await policy("for update to authenticated using (auth.uid() = owner_id) with check (auth.uid() = owner_id)"), { what: "who can change", value: "signed-in people: their own" }, "the same check twice");
  assert.deepEqual(await policy("for select to authenticated using ((select auth.uid()) = owner_id)"), { what: "who can read", value: "signed-in people: their own" }, "asked once for all rows, as Supabase advises");
  assert.deepEqual(await policy("for select to authenticated using (auth.uid() = owner_id and archived = false)"), { what: "who can read", value: "signed-in people: their own, only not archived" }, "their own, and of those only some");
});

test("when a job runs, where that is plain", () => {
  const said = Object.fromEntries(["* * * * *", "*/15 * * * *", "*/25 * * * *", "0 * * * *", "0 */6 * * *", "0 9 * * *", "30 9,17 * * *", "0 9 * * 1", "0 9 * * 1-5", "0 0 1 * *", "0 0 1 1 *", "@daily"].map((c) => [c, cronWords(c)]));
  assert.deepEqual(said, {
    "* * * * *": "every minute", "*/15 * * * *": "every 15 minutes", "*/25 * * * *": "*/25 * * * *", "0 * * * *": "every hour", "0 */6 * * *": "every 6 hours",
    "0 9 * * *": "every day at 09:00 UTC", "30 9,17 * * *": "every day at 09:30 and 17:30 UTC", "0 9 * * 1": "every Monday at 09:00 UTC", "0 9 * * 1-5": "Monday to Friday at 09:00 UTC",
    "0 0 1 * *": "on day 1 of every month at 00:00 UTC", "0 0 1 1 *": "0 0 1 1 *", "@daily": "@daily",
  });
});

test("nothing is guessed", async () => {
  assert.deepEqual(await policy("for select to authenticated using (auth.uid() = owner_id and seats > 3)"), { what: "who can read", value: null }, "and, of something with no words");
  assert.deepEqual(await policy("for select to authenticated using (archived = false and live = true)"), { what: "who can read", value: null }, "and, of nobody's own");
  assert.deepEqual(await policy("for select to authenticated using (team_id in (select team_id from members where user_id = auth.uid()))"), { what: "who can read", value: null }, "a sub-select");
  assert.deepEqual(await policy("for select to service_role using (true)"), { what: "who can read", value: null }, "another role");
  assert.deepEqual(await policy("for select to authenticated, service_role using (true)"), { what: "who can read", value: null }, "two roles, one with no words");
  assert.deepEqual(await policy("for update to authenticated using (auth.uid() = owner_id) with check (true)"), { what: "who can change", value: null }, "two conditions that differ");
  assert.deepEqual(await policy("for select using (is_member(auth.uid()))"), { what: "who can read", value: null }, "another function");
});

test("a check's plain limit", async () => {
  assert.deepEqual(await check("char_length(name) <= 80"), { column: "name", name: "max length", value: "80" });
  assert.deepEqual(await check("length(title) <= 120"), { column: "title", name: "max length", value: "120" });
  assert.deepEqual(await check("char_length(name) >= 2"), { column: "name", name: "min length", value: "2" });
  assert.deepEqual(await check("seats <= 50"), { column: "seats", name: "max", value: "50" });
  assert.deepEqual(await check("0 <= seats"), { column: "seats", name: "min", value: "0" }, "either way round");
  assert.equal(await check("seats < 50"), null, "one off from what it says");
  assert.equal(await check("seats <= 50 and seats >= 1"), null);
  assert.deepEqual(await check("status in ('a', 'b')"), { column: "status", name: "allowed values", value: "a, b" });
  assert.deepEqual(await check("status = any (array['a'::text, 'b'::text])"), { column: "status", name: "allowed values", value: "a, b" });
  assert.equal(await check("status not in ('a', 'b')"), null);
});

test("a table's name, said", () => {
  assert.equal(tableName("projects"), "Projects");
  assert.equal(tableName("user_roles"), "User roles");
  assert.equal(tableName("appRole"), "App role");
});
