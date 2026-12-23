# 2026-12-23: backend changes in apps built with Claude Code

What Changes says of a commit to the code behind an app. Four apps, their newest commits (60 at most) read with the code of 0.6.11 and with [this change](../specs/2026-12-23-backend-changes-design.md):

- **A scratch app** made for this: Next.js on Supabase, a `CLAUDE.md`, 29 commits, one for each kind of change below.
- **Three public apps** whose repositories carry a `CLAUDE.md`: a Next.js app on Drizzle and SQLite (38 changes), another with Better Auth and a proxy (60), and a Next.js app on Supabase with Python beside it (60).

| commits to the backend that say nothing | before | after |
|---|---|---|
| Scratch app | 13 of 29 | 0 |
| Drizzle and SQLite | 13 of 38 | 0 |
| Drizzle, SQLite, Better Auth | 9 of 60 | 2 of 60 |
| Supabase | 3 of 60 | 0 |

The two left are right: a migration tool's own journal, and a comment in `.env.example`. A commit that says nothing and changes no picture is left out of Changes, so these were missing from it.

## By kind

What the scratch app's commit said, each checked against its diff. "Nothing" is a change missing from the list.

| The change | Before | Now | On |
|---|---|---|---|
| Access policy added | the policy's words | the same | the pages that read the table |
| Column added, required, limit raised | right | right | the same pages |
| New column with allowed values | "Statement not read" for the values | "Projects: status, allowed values: none → open, done" | the same pages |
| Table nobody uses yet | "Comments: new table" | the same | no page |
| Database function | right, on both project pages | right, on the one page that calls it | New |
| Public file bucket | right | right | no page |
| Trigger, grant | "Statement not read" | "Users: runs handle_new_user when a row is added", "Projects: permission to read given to visitors" | none; the table's pages |
| API route's logic | nothing | "/api/plans: changed" | Pricing |
| API route's answer | nothing | "/api/profile: changed, can now answer “sign in first” (401)" | Settings |
| Shared server code (a price) | nothing | "Code behind /api/plans: changed" | Pricing |
| Server action | nothing | "Action create project: changed" | New |
| Validation limit | right | right | New |
| Check before pages open | nothing | "Check before pages open: changed" | the three pages it guards |
| Redirect in an action | right | right | New |
| Redirect in the config | nothing | "/plans leads to: no redirect → /pricing" | Pricing |
| Edge function | nothing | "Function send-contact: changed" | Contact |
| Scheduled job | nothing | "every day at 09:00 UTC → every day at 09:00 and 17:00 UTC" | no page |
| Webhook | nothing | "/api/webhooks/stripe: new" | no page |
| Setting | nothing | "New setting STRIPE_SECRET_KEY", never a value | no page |

Two kinds were wrong and not only missing. Every SQLite migration read "Statement not read" (backticks and `AUTOINCREMENT` aren't PostgreSQL's), so neither Drizzle app had one database line. And a rule in a file many pages import was on all of them.

## In the viewer

The scratch app's live garden, at 1440, 1000 and 390 px:

- Every commit in the table is a card with its line, those on no page too. An opened card shows each line with its code; nothing scrolls sideways.
- A card whose line was on a page said "No pages changed" until that page had been compared. It now has a grey shape there, as other pages on their way do.
- A new file's code was highlighted from its first line to its last. It has no highlight now.
- Over a page: "This page looks the same. The change is in the code behind it.", with the line and its code under **Behind this page**. Seen from commit to page on Contact, for the edge function.
- **A change was claimed that never was.** The commit that adds a redirect said "“Free Free” added; “Team $15 a month” added" on Pricing, and so did the one that rounds prices up. The page's code began after the network had first gone quiet, and only then asked for its plans; Before was frozen with the list still empty. The garden knew (`partial`) and said it all the same. What a page asks for as it starts is now waited for, up to 8 s (`src/change-capture.mjs`).

With that, the 13 changes the garden compared, in both journeys, are as their diffs say. Eleven look the same and say what is behind them. Two show: "“Team $12 a month” → “Team $15 a month”", and for the 401 a visitor's Settings without its name.

At a load of 40 to 60 on 8 cores, no old version opened in time at first, and the garden said so. The three public apps were read, not opened in the viewer.

## On a real PostgreSQL

Later the same day, a fifth app: a public Next.js CRM on Prisma with a `CLAUDE.md`, its own seven migrations and seed run on a local PostgreSQL, and `test/corpus/backends/supabase.mjs` as its sign-in service. Its newest 60 commits: 16 said nothing with 0.6.11's code, none now.

- One migration is `SELECT 1`, there only to keep Prisma in step, and read "Statement not read". Constants alone change nothing, so it now says nothing.
- As a visitor every page is sent to its sign-in, and each card says so in place of a before and after. With the admin's sign-in, handed over from the browser, its pages were pictured over the database's rows and compared again.
- Dashboard, for a new table: "This page looks the same. The change is in a rule it follows.", with "Llm usage: new table". Commerciaux, for a change to its form, its route and its action at once: the form's changes first, then **Behind this page** with both. Seen at 1440, 1000 and 390 px; nothing scrolls sideways.
- The first try at using the browser's sign-in ended in "That took too long. Try again.", while the dev server was compiling each page for the first time. The second worked.
- One page answers 500: no migration makes the table it reads. Its branch fell, as it should.

## Time

One after the other on a busy machine, the rules of 60 changes took 7.1 s before and 13.9 s now (10.5 and 16.5 s of processor time): about 0.1 s more for each change, once, since what is read is kept. They are read in the background, with no version of the app started. Not timed on a quiet machine.

## Left as it is

- A line says which part changed and shows its code; it doesn't say what the change means to a person using the app, beyond a refusal, a limit or a schedule. A non-expert learns where to look, not always why.
- A table a shared part reads (the session, in the app with Better Auth) is on every page under it. That is true, and says little.
- A backend outside the app's folder, tRPC, GraphQL and `DO` blocks: [known issues](../known-issues.md#scan).
