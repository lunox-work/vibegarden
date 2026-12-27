# Sample rows in a copy's database, on real apps

28 December 2026. [Spec](../specs/2026-12-28-copy-rows-design.md).

## What was counted first

36 open-source web apps not picked for how they sign in, read by Vibegarden's own scanner. 33 have pages that read data. An app may be in more than one row.

| Where the data comes from | Apps |
|---|---|
| The server draws it from its own database | 25 |
| The browser asks the app's own `/api` | 24 |
| tRPC | 3 |
| Convex | 3 |
| Supabase, from the browser | 1 |

Of 390 lists those pages ask `/api` for, the browser's code gives a type for 123. So making up answers from types was dropped, and rows in the copy's database built instead.

## The databases

25 apps whose tables can be made from their migrations alone, each made with and without sample rows:

- 13 have them, 6 to 603 rows. The other 12 hold little but sign-in, plans and settings, which are given none.
- Four tables in all refused a row, for a rule across columns (`check`) or a key to a table left empty. The rest of each database was made.
- In four apps the made-up person had never got into the copy's database: a column that may be empty was given an id that doesn't exist. It is left empty now.
- Filling all 25 took about 25 s against 23 s without; the largest 6 s against 4 s.

## Pages opened

- Two small Next.js apps, Prisma and Drizzle, each with a page listing a person's invoices: three rows drawn by the app's own server, with their states, amounts and dates.
- A Next.js app with Better Auth and Drizzle: its Projects page went from "No projects yet" to six cards, its home page shows recent projects and activity, and a project's own page opened, which had no address before. Three pages of five opened, the same with rows and without.
- A Next.js app with Prisma answered HTTP 500 on eight pages of ten, the same with rows and without. Not looked into.
- Before and after a change to a card: "this page looks the same" over an empty list, and three outlined cards over sample rows. A page that breaks when there is a row opened with its lists empty. This is a test (`test/visual-history.test.mjs`), with a server written for it.

The first try gave each of four made-up people three rows in a table their team shares: 12 cards, each name four times. A shared table now has three for the first person and one for each other, numbered on.

## Not tried

A whole garden on one of these apps: with no database of its own, the live app answers HTTP 500, so nothing asks for a copy. Changes made by real commits, opened before and after.
