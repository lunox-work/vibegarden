# Every backend change says something

Status: built 23 December 2026. Checked on four apps and in the viewer at 1440, 1000 and 390 px ([run](../runs/2026-12-23-claude-code-backend-changes.md)).
Since then (24 December 2026): **Behind this page** is **Backend**, and "from the code" is "behind the scenes" (in the card, **Backend, behind the scenes**).

[Rules](2026-12-17-logic-before-after-design.md) and [migrations](2026-12-18-sql-changes-design.md) say some changes to the code behind an app. The rest said nothing: a commit to an API route, a check before pages open, an edge function or a scheduled job had no line, no page looked different, and Changes left it out. On three real apps built with Claude Code and one made for the purpose, 38 of 187 commits touched the backend and said nothing, and every SQLite migration read "Statement not read" ([run](../runs/2026-12-23-claude-code-backend-changes.md)).

## What the person sees

A third kind of line, under **Behind this page** over a page's Before and After, and **Behind the pages, from the code** in the change's card, beside rules and migrations. Each says which part changed, on which pages, and folds open to its code before and after.

| The change | The line |
|---|---|
| An API route | "/api/plans: changed" ("new", "removed") |
| … that can newly refuse, or no longer does | "/api/profile: changed, can now answer “sign in first” (401)" |
| A server action | "Action create project: changed" |
| An edge function | "Function send-contact: changed" |
| Code only those reach (the first and how many more: “and 3 more”) | "Code behind /api/plans: changed" |
| Code that reads or saves data | "Code for the projects table: changed" |
| The proxy or middleware | "Check before pages open: changed", on the pages its matcher names |
| A redirect in the Next.js config | "/plans leads to: no redirect → /pricing" |
| A scheduled job | "Scheduled job /api/cron/reminders: every day at 09:00 UTC → every day at 09:00 and 17:00 UTC" |
| An example of the environment | "New setting STRIPE_SECRET_KEY" |
| Settings, table definitions with no migration, access rules in a file, a server in another language | "App settings: changed", "Table definitions: changed", "Access rules: changed", "Server code: changed" |

- **Read from the code, and said so.** Never an outline, never counted as a visible change.
- **Only what behaves otherwise.** Both versions are compared with types, comments and formatting taken out. A change of imports alone is said only where nothing else in the file changed.
- **Not said twice.** A part whose every changed line is already a rule's gives no line.
- **An environment file gives names only**, never a value and no code.

## Which pages

`src/code-reach.mjs` follows names, not files: from a page's files into each function, constant or method it imports, and on from there. A page that imports `listProjects` doesn't reach `countProjects` beside it. This decides the pages of every line, rules included, and which addresses, tables and functions a page uses through a layer of the app's own (`lib/api.ts`, a hook).

- An import that can't be told apart (a whole module handed on, `import *` passed as a value) counts whole.
- A wrapper's base is followed where it is written out: `get("/plans")` over `` fetch(`/api${path}`) `` is `/api/plans`.
- A name that no longer exists today falls back to the pages that reach its file.
- Prisma's and Drizzle's tables are a page's where its code names the model or table, or in SQL text.
- **Code behind it** on the tree follows the same calls, except a part that more than half of the pages (and more than three) reach only through shared code: a menu that asks who is signed in would otherwise light the whole tree.

## SQL

- A file PostgreSQL's parser refuses is read again statement by statement, with SQLite's and MySQL's spelling set right (backticks, `AUTOINCREMENT`, `PRAGMA`). What still doesn't parse stays a gap of its own.
- SQLite can't alter a column, so Drizzle and Prisma make a new table, copy the rows, drop the old and rename. The four are one change: the columns of the two tables compared. Nothing is said to be removed.
- Any `.sql` in a folder named `migrations` or `drizzle`, and `schema.sql`, is read. Undoing files (`down`) are not.
- Triggers, grants, renames, views, unique columns, allowed values, rows changed and scheduled jobs now have lines.

## Left out

- Netting out what a change does and undoes.
- What an API answers, before and after: a [behaviour example](2026-12-16-behavior-history-design.md) does that.
- tRPC and GraphQL calls tie to no page.
