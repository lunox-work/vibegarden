# Changes

What a live garden shows of your app's history, and how it compares a page before and after. The [README](../../README.md#changes) has the short version.

## The list

Past a phone's width, **Changes** is the column down the left of the tree; the button at the right of the bar over it folds it away and back. On a phone it is a sheet, and when something changes a message under the **Changes** button says who did it, when, and to which pages ("Lovable · 1 min ago · Edited Home and Super Admin"): click it, or a page's name, to see that page before and after.

It reads like a chat under its days, the newest at the foot: the prompts you typed to Claude Code in the app, and under each a button for every page that looks different after it. Commits no prompt made are there too (one built in Lovable, a hand edit), by their subject, under whoever made them. A change is listed once it has something to show: a page that looks different, a page it added or removed, a rule it changed, or a behaviour example that comes out otherwise. Until the garden has compared it, its place is a grey row; one that shows nothing (a dependency bump, a page that looks the same) leaves the list. Your prompts are always there. A page that looks the same before and after is left off its card, and one whose versions can’t be opened here is named without a button, with the reason in the open card. Click a page to see it before and after, with what changed outlined; click a change's words for its commit, its files and the code behind that changed. A box at the foot takes your next prompt; sending it from the garden is coming soon.

**Timeline**, in the bar over the list, opens the same prompts and changes as a timeline, a line or two each, in a panel of its own over the list.

## What changed, in lines

Over the two pages the garden says what changed, in lines: “Button “Later” added”, “Title larger, 18 → 24 px”, “Start” → “Try it free”, each under the part of the page it is in. Click a line to go to it. In Changes a header that changed on twelve pages is one line. The lines come from comparing the two pages, part by part; no model writes them.

Some changes show on no page: an upload limit, a field that is now required, where a link leads. The garden reads those from the code of both revisions and says them as “From the code: Max upload size: 10 MB → 100 MB”, on the pages that use that code. It reads JavaScript and TypeScript, and leaves out what it can’t tell for sure.

A change that adds a database migration (in `supabase/migrations`, `prisma/migrations` or `drizzle`) is said the same way, “From the migrations”: one line for each new statement, such as “Projects: who can read: signed-in people: their own → signed-in people: their own and admins” or “Projects: “name”: optional → required”, with its SQL. Supabase’s lines go on the pages whose code uses that table, function or file bucket. Statements it can’t say are counted as not read, never left out. Nothing asks the database, so a change made in Supabase’s dashboard isn’t seen. The SQL reader (PostgreSQL’s own parser, about 2 MB) is installed by `vibegarden init`; a garden in your dev server never installs it itself, and says a change’s migrations couldn’t be read until it is there.

A page that a change added or removed says **New** or **Removed**, and opens beside an empty frame. That comes from the routes of both revisions, never from how a page failed to open.

## An open page's changes

Open a page and the list stays where it is, filtered to that page: when it was created, every prompt and commit that changed it since, the newest at the foot, and **Live**, the page as it is now. Click any change to see the page before and after it, the same view as from the tree. It looks inside merged branches and follows a file that was renamed, so it goes back to the page's first commit.

## The app on a past day

Click a day in **Changes**, or pick one on the reel under the tree, and the garden shows the app as that day's last commit left it: the pages it had then, with their pictures. **Live** goes back. It only looks: your app and its files stay as they are.

- A day the garden hasn't opened yet reads **Building**, and what you were looking at stays until it is ready. The day you are on is built before any other you passed. One that can't be built says why.
- A day shows what was committed by its end. A prompt's work counts from the day it was committed, so a day with prompts alone goes to the last day before it that changed the app.
- A signed-in user's pages are on a past day's tree with no picture.
- The newest 60 past days are made ready in the background once the newest changes are compared, two versions at a time; an older one when you pick it. They are kept in the output folder, where a version nobody has opened for a day goes once there are more than 90. `VIBEGARDEN_WARM_PICTURES=0` makes one only when you pick it or the day beside it. In an app builder's preview that is always so.

## How the garden compares

The local garden opens each changed page at both revisions, works out where they differ and keeps the result, so a comparison opens at once.

- **The newest first, ahead of you.** Once Visitor’s pictures are in, it compares the newest twenty changes by itself, in every journey, and twenty more at a time further back while fewer than ten of them have something to show (two hundred at most), so a run of dependency bumps never leaves the list empty. Older ones are compared as you scroll back to them, and all of a page’s changes when you open that page.
- **The likeliest first.** In each twenty it takes first those likeliest to show something (a feature, a style change, your own prompt), and never starts one that changed only tests, docs or tooling. A change whose rules changed is listed as soon as they are read, before its pages are compared. Of a change’s pages it compares the four likeliest first; once one shows something the change is listed, and the rest are compared when you open them.
- **By version.** It opens each revision it needs once, with every page any change wants of it, in a copy of the app that stays running.
- **As Visitor where it is the same.** A user who sees what a visitor sees (no sign-in, no demo login that gets in) is compared only on their own pages.
- **Signed-in pages** open with a demo login made from that version's code, showing none of your data. On Supabase their lists have the same few sample rows on both sides, so a change to a card or a table row shows. A version that still stops at a sign-in opens with the one the garden has saved, or offers **Sign in**; once you have signed in, every change that stopped there opens again.
- **A deadline.** A comparison has a minute and a half: past that it says “Opening both versions took too long, so the garden stopped.”, with **Try again**. After three revisions in a row that take too long the garden stops comparing ahead, and reading the list further back starts it again. Where another garden on the same app already compares, every page is a button, compared when you open it.
- “Loading history…” stands at the top of the list while older changes are fetched; a history that couldn’t be read says so, with **Try again**.

## Old versions' packages

A revision that used other packages than those installed now needs them to run.

- Where its change left its packages alone, it runs on those installed now, or on a set the garden installed for another version, as long as they are in every range its `package.json` asks for (test, lint and type tools aside). Its page says “This version’s packages may differ from the ones it ran with.”
- Otherwise its own are installed from its lockfile into the output folder (`packages/`), one set at a time while the other revisions are compared, and its revisions are compared once they are in; for a change you open that the garden didn't compare by itself, when you open it. Where the lockfile is out of step with its `package.json`, they are installed from `package.json` instead, and the page says the same line.
- This downloads from your registry, makes that first open slower and never runs a package’s install scripts. The newest few sets are kept for next time, as long as they take no more than 2 GB of the output folder together (pnpm’s, linked from its store, take little of their own); past that, or unused for two weeks, the one used longest ago goes, and never one a garden is using. The summary says how much they take: “Old versions’ packages: 1.2 GB, cleared past 2 GB”.
- `VIBEGARDEN_OLD_PACKAGES=0` turns it off. A page on either side of such a revision then says it has no before and after, unless the change added or removed a page that opens without them.

## Where the prompts come from

The prompts come from Claude Code's sessions on this computer (`~/.claude/projects/`). Claude Code deletes old sessions after a month, so Vibegarden keeps its own copy of what it uses in the output folder (`changes/`), and the history is built again the same way every time from that copy and git. Prompts never leave your computer, and a builder's preview reads none. `VIBEGARDEN_PROMPTS=0` turns reading them off; the commits are still listed.

## Behaviour

**Behaviour** under a change replays examples you name in your settings, before and after. See [behaviour before and after](behaviour.md).
