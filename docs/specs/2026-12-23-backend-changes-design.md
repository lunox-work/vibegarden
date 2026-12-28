# Every backend change says something

Status: built 23 December 2026, released in 0.6.13. Checked on four apps and in the viewer at 1440, 1000 and 390 px ([run](../runs/2026-12-23-claude-code-backend-changes.md)).
Since then (24 December 2026): **Behind this page** is **Backend**, and "from the code" is "behind the scenes" (in the card, **Backend, behind the scenes**).
Since then (24 December 2026): in the card these lines are its **Logic changes**, a list the card turns over to from its time, a line each opening on its code; a change on no page has that list at once.
Since then (25 December 2026): the heading is **Logic change**, and the card turns over from its count of logic, not its time.
Since then (25 December 2026): a file renamed or moved is held against what it was (`middleware.ts` to `proxy.ts`, a route into a group); a check inside a helper that came or went is said; tRPC’s procedures and a server’s `app.use(auth)` say who they are for; the pages a check names, a webhook’s events, an email sent and up to four values at once have words; what a rule says already isn’t said again. Code is compared without its local names, the order of its imports, what it logs, one-line braces and which way a function is written, so tidying says nothing; an action or a table moved to another file as it was says nothing either. An option only one side has says its value (“none → 0.2”) and a long text says “reworded”. A route’s sign-in and role lines carry its address.
Since then (26 December 2026): what a query asks for is held against what it asked before (`src/change-queries.mjs`): whose rows, which, how many, in what order and what is saved. A part of a page is said where it can newly do something, by its name. A guard says what it stops for or asks first, and a refusal in other words, a function renamed and a value used in place of a constant say nothing. “Their own” is said only where the value comes from the sign-in. What a part has the app’s server do, a form’s address, and each tRPC procedure’s own checks are said too. Where most of an app’s pages have no file the scan knows, all its code counts. Checked on real commits against lists written by readers who hadn't seen the lines ([how](../development.md#tests), [run](../runs/2026-12-26-logic-changes-on-real-commits.md)).
Since then (26 December 2026, later): Firestore’s and Storage’s access rules say who may do what (`src/change-access.mjs`), in place of “Access rules: changed”. A part of a page says which buttons and fields it newly has or no longer has, by their words, in Vue and Svelte markup too (`src/change-controls.mjs`), and a list cut to its first few. A host’s rewrite to the app’s one page is said. Convex’s queries, mutations and actions are said by their names, and SQL written as text is read for what it does to which table. A file is parsed once for all that read it (`src/parse-code.mjs`).
Since then (26 December 2026, last): what a button, a form or a field leads to is followed to its end and the ends are compared (`src/change-clicks.mjs`): “pressing it can now send to /api/favorites/… and open the login modal”. What the change’s code reaches anywhere in the other version is no news, by whichever way it got there.
Since then (26 December 2026, after that): sorts, paging, what a form checks, values always sent and lists of choices are said; Mongoose’s and Convex’s models are read as tables; a route has its whole address; and a server or data package beside the app’s folder is read where the change touched the app too (`src/beside-app.mjs`). An example settings file edited by itself says nothing.
Since then (27 December 2026): a tRPC procedure is said to be open to anyone only where its own code asks nobody who they are, and one renamed is no new one. Words caught where they are thrown stop nobody, the shape an AI model answers in is no form, and an address asked another way is no news ([run](../runs/2026-12-27-wrong-logic-lines.md)).
Since then (28 December 2026): no line opens on its code, on the card or over the pages: the garden is for people who don’t read code ([decision](../architecture.md#decisions)).
Since then (28 December 2026, later): a line on what a layout draws (a menu, a header) is on the pages that layout goes round, in Next.js, SvelteKit and Nuxt too, where it was on none (in Nuxt where the import is written out, [known issue](../known-issues.md)).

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

## What it means

Added 24 December 2026. "/api/plans: changed" says where to look, not what happened. Where the code settles that, the line says it first, in bold, and the code stays under it:

- **What it can now do, or no longer**: refuse (“sign in first”), stop with a message, send people to a page, delete from, change, add to or read a table, contact another service. Only what is spelled out in a call: a status in an answer, never a number or a comment.
- **Held against what it calls.** A check moved into a helper is not gone, and one the helper made already is not new, so each is looked for in everything the code reaches in the other version. Where that can't be read, or a package's call came or went with it, the line says only "changed".
- **One value written otherwise**: "Code behind /api/plans, Team “cents”: 1200 → 1500", where nothing else in the code differs.
- **The pages the check before pages open now runs before**, where both matchers are written out.
- **Tables written in code** (Prisma's schema, Drizzle's tables) with no migration in the change: the column or table, as a migration's line says it.
- Of something new, what it does; that it can refuse is no news.
- Lines that say what a change does come before those that say only that something changed.

**No key is shown.** The code beside a line has a key's value as dots: by its form, by the name it is given to, and in settings files every value handed to the app (`src/change-secrets.mjs`).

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
