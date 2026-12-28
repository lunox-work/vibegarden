# Sample rows in a copy's database

Status: built 28 December 2026, released in 0.6.19.

A copy of the app runs on a database of its own ([D2](2026-12-18-sign-in-that-holds-design.md#d2-a-database-for-the-copy-of-the-app)), with the made-up people and their sessions in it and nothing else. So every list on a signed-in page was empty there, and a change to a card compared as "this page looks the same". Only Supabase lists a browser asks for had sample rows. Now a copy's database has a few as well.

## Why here

On 33 real apps whose pages read data, not picked for how they sign in, the server draws from its own data in 25 and the browser asks the app's own `/api` in 24. Answering `/api` in the browser needs the shape of each answer, and the code gives a type for 123 of 390 such lists. A database's tables are declared whole. Rows put there are read by the app's own server, so a page it draws, its `/api` and tRPC all work the same way, with nothing guessed about an answer's shape.

## The rows

`sampleRows` in `src/demo/database.mjs`, three in each table that:

- belongs to a made-up person or a group they are in, by a foreign key or a column named for one (`user_id`), or belongs to a table that does;
- isn't about who someone is, how they get in or how the app is set up: roles, invitations, bans, sessions, tokens, keys, plans, settings, usage, queues and the like (`WHO`, `NEVER_SAMPLED`), needs no secret or bytes (`SEALED`), and doesn't tie one person to another;
- wasn't filled by the app's own seed. One the seed filled for other people still gets rows for the made-up person, whose lists would be empty otherwise.

Each made-up person has three of their own. In a table a whole group sees, the first of them has three and each other one, numbered on, so a team's list says no name twice.

What a row must refer to is given rows first. A row the database refuses is left out and counted, and never stops the copy.

Each value is the one a demo login gives the same field elsewhere (`varied` in `src/demo/account.mjs`): "Sample order 1", 10, 20 and 30 for money, each of a column's allowed values in turn, a day apart for dates, someone@example.test's own addresses. A column that says a row was deleted, archived, cancelled or approved is left empty where it may be.

**The same rows every time.** They come from each table's own name and columns, never the hour or chance. The version before a change and the one after have the same rows, so what differs is what the change did.

## A page that breaks on a row

A made-up value can break a page that an empty list doesn't. So rows are a way of their own, tried before the empty lists they replace (`COPY_ROWS`, then `COPY`, in `src/change-demo.mjs`):

- **Before and after:** where either side answers a server error or its data fails, both sides are opened again on copies with empty lists. Where that opens no fewer sides, it is the one shown, so a reason given is never one a made-up row caused.
- **The garden's own pictures from a copy:** a page that broke (`brokeOnRows`) is opened again in a second copy with empty lists, started only when one did.

Two copies, not one emptied halfway: Next.js keeps what it read, so emptying a shared one could make the two sides differ by themselves.

A page pictured in a copy before this is pictured once more. A page opened with rows says "with sample data and none of yours", as Supabase's do. No button, step or setting is added.

## What it doesn't do

- Only a copy has them. The live garden's own pictures, where the app's dev server answers a demo login, read the person's own database, which is never written to.
- Postgres and SQLite alone, as a copy's database is.
- A list that asks for more than the rows hold (a join on a table left out, a status no column lists) stays empty.
- Dates that mean "until" are 2099, so nothing is overdue, today or in a year.
