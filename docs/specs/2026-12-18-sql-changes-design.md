# SQL changes, from the migrations

Status: built 18 December 2026, released in 0.6.2.

Since then (23 December 2026, [every backend change says something](2026-12-23-backend-changes-design.md)): any `migrations` or `drizzle` folder is read, SQLite's and MySQL's spelling too, and Prisma's and Drizzle's lines are on the pages that use the table; a file the parser refuses is read statement by statement; triggers, grants, renames, views, allowed values and rows changed have words.
Since then (25 December 2026): a default’s value on both sides, a foreign key to another table, two rows that may now be the same, a scheduled job removed, and a policy by one plain column (“those with status “live””) have words; `alter function … set search_path` says nothing. Prisma’s and Drizzle’s tables say the same, and a field renamed in code alone says nothing. A statement that changes nothing the migrations before it had not done says nothing (`if not exists`, rules turned on twice). Files go by their bucket; a row of another table (`exists (…)`), `is_admin()` and one’s own rows narrowed by a plain column (“their own, only not archived”) have words; a type or a scheduled job made again is one line, before and after; `security definer`, `security_invoker` and `force row level security` are said.
Since then (26 December 2026): a statement inside `DO $$ … $$`, as Drizzle writes one that may have run, is read; a constraint added and taken back in one change says nothing; migrations written over as one say only what they newly do; numbered SQL files in a `supabase`, `db`, `sql` or `migrate` folder are migrations too.
Since then (28 December 2026): no line opens on its SQL, on the card or over the pages: the garden is for people who don’t read code ([decision](../architecture.md#decisions)).

A change that edits the code can already show [rules from the code](2026-12-17-logic-before-after-design.md) ("Max upload size: 10 MB → 100 MB"). A change that adds a database migration shows nothing today, though it may decide who can read a table, which fields are required or how long a name may be. This design reads a change's SQL migrations and says each new statement as a line, beside the rules.

## What the person sees

A change that adds or edits a migration gets one line per new statement that decides something a person meets. The lines sit in the change's card and over the Before and After of each page that uses the table, and read the same way as rules.

| The statement | The line |
|---|---|
| A policy created, dropped or replaced | "Projects: who can read", Before and After in words |
| Row-level security turned on or off | "Projects: access rules turned on" |
| A column added, removed, made required or optional | "Projects: new column “archived”", "“name”: optional → required" |
| A check with a plain limit | "Projects: name, max length", 80 → 120 |
| A table created or dropped | "Projects: new table" |
| An enum value added | "App role: new value “moderator”" |
| A function created, replaced or dropped | "Function has_role: changed", with its code |
| A storage bucket inserted | "New file bucket “avatars”, public" |

- **Every line says "from the migrations".** No database is asked, so a line is never an outline on a picture and never counted as a visible change. A change made in the Supabase dashboard is not in the migrations and is not seen.
- **Before comes from a look-back by name** (below). Where none is found, the line says **Now** and gives no Before.
- **Each line folds open to its SQL**, with its file and line, in the code fold rules already use.

## Which files

| Tool | Files |
|---|---|
| Supabase | `supabase/migrations/*.sql` |
| Prisma | `prisma/migrations/**/migration.sql` |
| Drizzle | `drizzle/*.sql` |

Paths are relative to the scanned app. Other folders are not read.

## Say each new statement

Migrations are append-only, so a change's new statements say what it did. No model of the whole database is built.

- **New statements** are every statement in a file the change added and, in a file the change edited, each statement whose text (whitespace aside) was not in the file before.
- A file the change deleted says nothing.
- A column added then dropped in the same change is said twice, once each way. Netting these out is not in this version.

## Look back by name

Only a statement that drops, alters or replaces a named thing looks back: a policy (by table and name), a column (by table and name), a check (by table and constraint name), a function (by name). It takes the newest earlier statement that created or last changed the same thing, searching the files of the older version in their file-name order, and newest first. That statement's value is the Before.

A `DROP POLICY` followed in the same change by a `CREATE POLICY` on the same table and command is one line with a Before and an After, even when the name changed; this is how Supabase migrations usually replace a policy.

Before is looked for only in the same tool's folder: a Prisma table is never the Before of a Supabase one. A statement made earlier in the same change counts too.

If nothing earlier is found (the thing was made in the dashboard, or in a folder not read), the line says Now with only the After, or "removed" with no Before.

## Policy words

A policy line's Before and After are said in words only when every piece of the condition is in one fixed table, tested row by row:

| In the SQL | Said as |
|---|---|
| `FOR SELECT`, `INSERT`, `UPDATE`, `DELETE`, `ALL` | who can read, add, change, delete, read and change |
| `TO authenticated`, `TO anon`, no role or `TO public` | signed-in people, visitors, everyone |
| `true`, `false` | all of them, nobody |
| `auth.uid() = <column>`, either way round | their own |
| `has_role(auth.uid(), '<role>')` | the role's name in plural, as "admins" |
| pieces joined by `OR` | joined by "and" |

Anything else is not guessed: the line reads "Projects: who can read changed" and its fold opens on the SQL before and after. The check limits read the same way: `char_length(<column>) <= n` and `<column> <= n` give "max length" and "max"; `>=` gives "min"; anything else opens on the SQL.

## Said, skipped and kept as a gap

- **Said:** the eight kinds in the first table.
- **Skipped without a word:** indexes, comments, `SET`, extensions, `ANALYZE`, and `BEGIN` and `COMMIT`. They decide nothing a person meets.
- **Kept as a gap:** every other statement, such as a `DO` block, an insert outside storage buckets, a grant, a trigger, or a file that does not parse (MySQL or SQLite in a Prisma or Drizzle folder). The change says "3 statements not read", and each opens on its file and line.
- **Parser missing:** when the parser is not installed (a garden set up before this, a setup that was offline, or an app builder's preview where nothing installs), a change with migrations says "The database setup changed. It couldn't be read here." The gap stays visible, and the lines are read once the parser is there: a missing parser's answer is never kept.

## Pages

Supabase lines take their pages from what `src/behind.mjs` already knows: the pages whose code uses `.from("<table>")` or `.rpc("<function>")`, as for a rule's backend part. A storage bucket line takes the pages that use `.storage.from("<bucket>")`. Prisma and Drizzle lines are listed on the change with no page, since nothing ties pages to their tables today.

## How it is built

| Module | What it does | Depends on |
|---|---|---|
| `src/sql-read.mjs` | Turns one file's text into statements: kind, table, name, line, its own source text and the parsed pieces a line needs. The only module that loads the parser. Results are kept by the file's git blob hash. | `libpg-query`, through `optionalImport` |
| `src/sql-words.mjs` | The fixed tables: policy words and check limits. | nothing |
| `src/change-sql.mjs` | Takes a change's new statements and the older version's statements, pairs a drop with a create, looks back by name and returns the lines. No git, no browser. | the two above |
| `src/change-code.mjs` | Beside the rules, reads the migration files of both versions out of git (as `textsAt` does) and hands them to `change-sql.mjs`. Lines are kept with the rules in `<out>/compare/rules/`, so the store's `READ` number goes up by one. | the above |

A line has a rule's shape, so it passes through `src/visual-history.mjs` untouched: `{ kind: "sql", file, name, before, after, code: { before, after }, plain, on }`. `before` or `after` is null where there is none (a line with no Before says Now), `code` holds each side's statement with its file and line, `plain: false` opens the fold where no words were certain, and `on` names the table, function or bucket its pages come from (`"table:projects"`). A statement not read is `{ kind: "sql-unread", file, name, code }` and a missing parser `{ kind: "sql-missing", file, name }`. `src/viewer/rule-views.js` draws the three kinds under "From the migrations"; its cards and code fold are reused.

The regexes in `src/behind.mjs` that find tables and functions in migrations stay. That file runs in the first scan, which must not wait on an install, and leaving it keeps this work clear of the `incremental-garden` branch.

## Package

`libpg-query` (MIT, PostgreSQL's own parser built to WebAssembly, no install script) joins `OPTIONAL` in `src/optional.mjs` at `^18.3.0`, installed into `~/.vibegarden/.runtime` as Playwright is: by `vibegarden init` at setup, or by a bare `vibegarden` at a terminal on first need. A garden in the app's dev server never installs anything itself, the parser included; there it loads the parser or says it is missing. It goes into `devDependencies` in the same commit, since `test/optional.test.mjs` compares the two. Reading seven statements took 5 ms and 3 MB in a trial.

## Words

Every string above is added to [Words people see](../words.md) before the viewer or summary shows it: "from the migrations", "Now", the policy words, "statements not read" and the parser-missing sentence.

## Tests

A new `test/change-sql.test.mjs`, with the parser installed as a dev dependency:

- each said kind gives its line;
- the policy words table, row by row, and a condition outside it opening on the SQL;
- the look-back: found, not found, and a policy replaced under a new name;
- skipped statements give nothing, unread ones a gap with file and line;
- a file that is not PostgreSQL gives a gap, not an error;
- the same input gives the same lines twice;
- with `optionalImport` failing, the parser-missing sentence.

One test on a throwaway git repository covers the wiring through `src/change-code.mjs`.

## Not in this version

- Netting out a thing added and removed in the same change.
- A warning tone for a policy that opens a table to everyone.
- Tying Prisma or Drizzle tables to pages.
- Asking a database (a copy of the app's own database is a separate spike).
