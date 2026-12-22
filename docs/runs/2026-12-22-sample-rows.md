# Run: sample rows in a demo login's lists, 2026-12-22

Status: done, on small apps on a Mac. Not yet seen on a real app.

## Why this one

A demo login gets in, but its lists were empty: the person is made up, so the backend has nothing of theirs. A change to a card in a list then had no before and after ("No visible changes: this page looks the same"), and a record's own page (`/orders/:id`) was never opened, since nothing linked to one.

## What was run

A new app in the demo suite, `supabase-lists` (`test/demo/apps.mjs`): orders as cards with a page each, a reports page that breaks on any row whose title isn't written as it expects, and a guard that shuts out whoever has a row in `user_bans`. Then the same app with a second commit that adds a button to each order's card. Its backend knows nobody.

| | Before | After |
|---|---|---|
| A button added to an order's card, before and after | "No visible changes" over an empty list | "Button “Track this order” added", on each of three cards |
| `/orders/:id` | not tried, for both users | opened, for both |
| The page that breaks on a row | opened, lists empty | the same |
| Demo apps as expected | 21 of 21 | 22 of 22, the new one among them |
| Writes the backend heard, and requests with the made-up token | 0 | 0 |
| The lists app, start to finish | 11 s | 15 to 18 s: the page that breaks is tried in two more ways |
| The other 21 apps, each | 8 to 14 s | 8 to 14 s |

## What it found

- **One page that broke on a row left every page's lists empty.** The ways were ordered by how many pages each opened, so `answers` (three of three) beat `samples` (two of three) for all. A way with sample rows that opened any page now goes first, and each page falls through by itself.
- **The way remembered from last time would have kept sample rows from ever being tried** in a garden that ran before them. A remembered way with a version that has them is looked for again.
- **Two ways wrote their picture to one file.** The page then said "with sample data" over the empty list the later way had pictured. Each way has a file of its own now. Before, two ways that opened a page showed the same, so it never mattered.

## Left open

- A real Supabase app: how many pages take sample rows, how many break on them, and what that costs in time.
- Other backends ([known issues](../known-issues.md)).
