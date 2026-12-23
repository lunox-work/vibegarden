# The Claude Code line, tried on three apps (2026-12-23)

The hook of [this spec](../specs/2026-12-23-change-hook-design.md), as `vibegarden init` writes it, with Claude Code 2.1.310 on a Mac with 8 cores and 16 GB, at loads of 15 to 100 from other sessions' work.

| App | Stack |
|---|---|
| A booking site made for this, with a `CLAUDE.md` | Vite, React Router, Tailwind 4, an `api/` route, Supabase migrations, a zod rule |
| [BetterShift](https://github.com/panteLx/BetterShift) | Next.js 16, Drizzle on SQLite, 10 pages, 67 API routes and tables |
| [fintrack](https://github.com/pxzin/fintrack) | SvelteKit, UnoCSS, libsql |

Both real apps have a `CLAUDE.md` and ran on local databases with nothing sent out.

## Real sessions

Eight turns of `claude -p` (Haiku), each with the app's dev server and garden running unless said.

| Turn | The line | Right |
|---|---|---|
| Change a heading on Contact | edited Contact | yes |
| "Which file has the room prices?" | none | yes |
| Add an About page, routed and in the menu | added About; edited every page | yes; now "edited every other page" |
| Change a heading on Rooms | none | **no**: the hook gave up at 8 s, at a load of 63. It now has 12 s, and leaves the rule out after 6 |
| Change a sentence on Home | edited Home | yes |
| BetterShift: a larger heading | edited System Unavailable | yes |
| A fresh clone, garden open for 12 s: a heading (twice, before and after a fix) | edited Contact | yes |

The link opened the change on its page before and after (booking site) and at its card, still being compared (BetterShift, whose Next.js server sends `/vibegarden/` on to `/vibegarden` and keeps the `#change=`).

## Recorded turns

The rest went through the same command with recorded input: `turn-start`, the edit, a transcript, `turn-end`. 50 turns, every one with exit 0 and nothing printed by `turn-start`. Expected and actual are the same but where said.

| Turn | Booking site | BetterShift | fintrack |
|---|---|---|---|
| A page | edited Home | edited Login | edited Login |
| A shared component | edited Home and Rooms | edited Login and Register | edited Home, Demo and 4 more pages |
| A shared helper | edited price.ts, behind Home and Rooms | | |
| CSS alone | edited every page | edited every page ¹ | edited every page ¹ |
| Root layout | | edited every page ¹ | edited every page ¹ |
| API route | edited /api/bookings, behind Book | edited /api/notes, behind Home | none ² |
| Server action | | | edited Login ¹ |
| Migration | Bookings: new column “notes” ¹ | a database migration ² | none ² |
| Schema file | | edited the database schema | |
| Rule | edited Book; Name max length: 40 → 60 | | |
| New page | added Team | added Help | added Help |
| Removed page | removed Contact | removed Register | removed Test |
| Page file deleted by shell, route left | edited Contact ¹ | | |
| `sed` through the shell | edited Rooms | | |
| Committed in the turn | edited Home | | |
| By a subagent | edited Home | | |
| Formatting, comment or types alone; docs, tests, config; edited and put back; a question; uncommitted edits from before | none | none | none |

¹ Wrong at first, and fixed: silent, or for the migration "new column “notes”: removed".
² `src/behind.mjs` and `src/change-sql.mjs` don't know SvelteKit's `+server.ts` or a `migrations/` folder outside Supabase, Prisma and Drizzle, and don't read this Drizzle migration's statement. The backend changes built beside this one (pull request 127) do: with both merged the lines are "edited /api/db-test", "Users: new column “motto”" and "Calendars: new column “motto”".

## What it costs

Processor time, which the load doesn't stretch as it does the clock:

| | Before a prompt | A question, docs, tests | A comment | An edit |
|---|---|---|---|---|
| Booking site | 0.25 s | 0.25 s | 0.7 s | 1.1 to 2.1 s |
| fintrack | 0.25 s | 0.25 s | 0.75 s | 1.2 to 1.5 s |
| BetterShift (430 files) | 0.3 s | 0.3 s | 0.8 s | 3.7 to 5.1 s, 2 to 3.5 s by the clock |

With pull request 127 merged an edit in BetterShift takes about 2 s more, most of it reading which code each page reaches for the rules.

## Found on the way, and fixed

- **A prompt in a garden already open was never compared.** The garden lists it as it is typed, found nothing to compare, and counted it as done. Three of the first three turns read "No visible changes". A fresh clone showed it again; with the fix the same turn was ready to look at 5 s after it ended.
- **The garden was empty in BetterShift.** Its middleware sends a Content-Security-Policy with a nonce, and `init` had left its `next.config` alone because of a spread in it, so nothing answered ahead of the middleware. `init` now reads through such a spread.
- **Layouts, global CSS and SvelteKit's `+page.server.ts` were on no page** in Changes.
- **With no dev server, `npx vibegarden` saves the tree and ends.** The line now names the app's own dev command where `init` set the garden up in it.

## Not checked

- The line on the screen of an interactive session. Claude Code's first-run setup stood in the way on this Mac, and is a person's to answer. In `claude -p`'s own record it comes as "Stop says: Vibegarden: …".
- A monorepo with a real session: recorded input and tests alone.
- Next.js with a `next.config` that `init` still can't go round (one that exports from several places) behind such a policy: the garden stays empty there.
