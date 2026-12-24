# 2026-12-24: a second look at backend changes

What Changes and the Claude Code line say of a change to the code behind the pages ([spec](../specs/2026-12-23-backend-changes-design.md)), read again with fresh eyes: the five apps of [the first run](2026-12-23-claude-code-backend-changes.md), their newest 60 commits each, and two of them opened in the viewer (the scratch app and the Next.js app on Drizzle and SQLite) at 1440, 1000 and 390 px, light and dark.

## Wrong, and fixed

| Found | Now |
|---|---|
| "can now answer “that isn’t right” (400)" for `slice(0, 400)`, a timer, a comment or a logged status: any such number in the file counted | Only a status in an answer |
| "no longer answers “sign in first” (401)" when the check moved into a helper that still refuses | Looked for in everything the code calls, in both versions; else only "changed" |
| The code beside a line showed keys: one written in a route, a value under `[vars]` in `wrangler.toml` or `env` in `vercel.json` | Dots |
| A line of a private key in a committed `.env` was given as the name of a new setting | Read as the one value it is |
| A restrictive policy was said to let people in ("who can read: signed-in people: all of them") | "new rule for who can read", with its SQL |
| Six lines in one card reading "Code behind the check before pages open: changed" | "Shared code in auth.ts: changed" |
| "App settings: changed" opened on an import's quotes | On the first line that is no import |

## Said now

The scratch app's commits that said only "changed":

| Commit | Before | Now |
|---|---|---|
| Charge $15 for Team | Code behind /api/plans: changed | Code behind /api/plans, Team “cents”: 1200 → 1500 |
| Limit free accounts | Action create project: changed | …, can now stop with “Upgrade to add more projects” |
| Notes at most 500 characters | Code behind action create project: changed | Notes max length: none → 500 |
| Protect settings | Check before pages open: changed | now runs before /settings, can now send people to /login |
| Email the team | Function send-contact: changed | …, can now contact api.resend.com |

Two there still say only "changed", rightly: a price rounded another way, and a filter.

A false one was made and caught on the way: a Prisma model with a column named `model` made every text column of the schema read as removed. It has a test.

## Time

On a quiet machine, the same code before and after this review:

| | Before | After |
|---|---|---|
| Scan, 40 files | 34 ms | 33 ms |
| Scan, 430 files | 194 ms | 188 ms |
| Lines of 28 changes, 40 files | 1.15 s | 1.16 s |
| Lines of 60 changes, 430 files | 4.6 s | 5.3 s |
| The end of a Claude Code turn, 430 files | 0.94 s | 0.94 s |

The 3 to 8 s measured for the end of a turn the day before was the load of that day's other work. No one step stands out in what is left: loading TypeScript (0.16 s), the scan, and which code each page reaches.

## A real app from zero

The app the [earlier notes](2026-12-20-walk-history.md) call "the lab", grown with an empty output folder at `8863585` (before any of the backend work), at `b7475aa` and with this review, twice for the first and last. Seconds from the start, load average 3 to 9:

| | `8863585` | `b7475aa` | this |
|---|---|---|---|
| first change listed | 67, 80 | 70 | 84, 61 |
| ten that open | 108, 128 | 109 | 124, 99 |
| 20 listed | 108, 129 | 102 | 117, 91 |

The runs of one version differ as much as the versions do: whichever ran first was the fastest. The same 97 pages have the same state and picture in all of them, so no tree or picture is worse. The list is better: it names changes to edge functions' and tables' code that it left out before.
