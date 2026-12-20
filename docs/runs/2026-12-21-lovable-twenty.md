# Run: Vibegarden on twenty-one Lovable apps, 2026-12-21

Status: done, with fixes released in 0.6.10. Continues [the run on thirteen apps](2026-12-18-lovable-ten.md), with its journey, rules and numbering. Screenshots: the Notion page "Vibegarden lovable tests".

## What was run

- **Not repeated:** #1, #3, #4, #6, #7 and #8, whose pictures and before and after passed on 0.6.8.
- **Run again:** #2, #5 and #9 to #13, which failed or were never seen.
- **Added:** #14 to #20, seven open-source apps chosen for kinds not covered yet, and #21, built by Lovable from one prompt.

Each got a build of this repository by commit (`github:lunox-work/vibegarden#<commit>`) before anything was released, so a fix was seen working in Lovable first. Keys of other people's backends were replaced by placeholders of the same length through the whole history before an app was pushed, since a before and after runs old versions. #9, #12, #15 and #17 got a Lovable Cloud backend of their own.

## Results

| # | Kind | Stack | Pages | Pictures | Before and after |
|---|---|---|---|---|---|
| 2 | Dashboard | TanStack | 1 | 🟢 | 🟢 was 🔴 |
| 5 | Point of sale, set up on first use | Vite + RR | 28 | 🟡 each is the first-run screen | 🔴 new pages only |
| 9 | Notes, Supabase sign-in, own backend | Vite + RR | 6 | 🟢 public pages | 🟢 public pages |
| 10 | Game library, Supabase sign-in | TanStack | 21 | 🟢 | 🟢 was 🔴 |
| 11 | Portfolio, static HTML from a server route | TanStack | 1 | 🟢 | 🟢 was 🔴 |
| 12 | AI chat, Supabase sign-in, own backend | TanStack | 16 | 🟢 public pages | 🟢 public pages |
| 13 | Booking, Supabase sign-in | TanStack | 2 | 🟢 public pages | 🟢 was 🔴 |
| 14 | Shop | TanStack | 37 | 🟢 | 🟢 |
| 15 | Budget, a database and no sign-in | TanStack | 13 | 🟢 | 🟢 |
| 16 | Planning tool with a guided tour | TanStack | 4 | 🟢 | 🟢 after a fix |
| 17 | Meal checker, Supabase sign-in, two languages | Vite + RR | 14 | 🟢 public pages | 🟢 public pages |
| 18 | Code editor, Firebase sign-in | Vite + RR | 6 | 🟢 public pages | 🟢 public pages |
| 19 | Admin template, sign-in on its own API | Vite + RR | 7 | 🟡 Home alone | 🟡 new pages only |
| 20 | 3D and animated landing page | Vite + RR | 1 | 🟢 | 🟡 drawn without the scene behind it |
| 21 | Client tracker built that day from one prompt, Lovable Cloud sign-in | TanStack | 7 | 🟢 4 public pages | 🟢 the next prompt, listed within seconds and opened two minutes after it was typed |

The skill loaded from a plain request and asked first on each app it was asked on. Straight after setup the editor shows the running app with the leaf, with no refresh. After a restart of the dev server a garden left open goes blank until the preview's refresh button is pressed (#5, #16).

## What was wrong, and the fixes

1. **A change was missed (#2, #10, #13).** The fault in the last run's notes: a warm copy was pictured before its dev server served the version it was switched to, so both sides were the old one. #10 and #13 had been put down to their placeholder keys. They have the same keys now and compare, so it was this. The copy's dev server is started again when it doesn't say it has seen the files within 8 seconds. One too busy to answer had counted as one that had seen them, and files imported as data were never waited for.
2. **A change was made up (#16).** A commit of version numbers was said to add a "Welcome" window. The app's server writes the page without it and the app's code opens it, and one side was frozen before that code had begun. Nothing waited for a server-written page to start, so any TanStack Start app could show this in a slow sandbox. A page is now frozen once React has taken it over. A window opened on a timer under 3 seconds is waited for as well.
3. **A page made from a file imported with `?raw` had no history (#11).** 19 changes are its page's now, where 3 were.

Each has a test that fails on the code before it.

## How many Lovable projects each result stands for

Lovable gives its total (70 million projects on 2026-11-18, 1.2 million new ones a week, so about 75 million now) and no split by kind. The split is from 762 public GitHub repositories read on 2026-12-21: 407 of about 77,000 that name `lovable-tagger`, and 355 of about 18,000 that name `@lovable.dev/vite-tanstack-config`, taken across sizes of `package.json` and weighted back. Their routes, packages and dates were read by script.

- **Stack.** No new repository was on TanStack Start before March, 43% were in May, and 90% have been since June. Laid over Lovable's totals, about a third of all projects are on it.
- **Sign-in.** 47% of the older stack and 32% of TanStack have one, most on Supabase or Lovable Cloud (28% and 22% of all).

| Kind | Share of all | About | Here |
|---|---|---|---|
| No sign-in | 58% | 44 million | 🟢 11 of 13 apps in full. #20 has its before and after drawn incompletely, #5 shows its first-run screen |
| Sign-in on Supabase or Lovable Cloud | 26% | 19 million | 🟢 public pages. 🔴 pages behind the sign-in: in the tree, never pictured |
| Sign-in on Firebase | 4% | 3 million | the same (#18) |
| Another sign-in, or the app's own | 12% | 9 million | the same; one app (#19), 🟡 |

These are estimates: projects synced to a public repository may differ from the rest, the margin on each share is about 5 points, and the sign-in test is a pattern match on file names and routes.

**Trees.** 60 of those repositories, 30 of each stack, drawn at random and scanned on a Mac: every page of every app was in its tree, 658 pages, against the routes in their code.

## What the demo login would add for apps with a sign-in

A builder's preview takes no demo login, so pages behind a sign-in stay bare in Lovable. To see what it would give, 12 of the sample's Supabase sign-in apps, 6 of each stack, were drawn at random and run on a Mac with `npm run corpus -- open` (made-up settings, a backend that knows nobody). One didn't install.

| Stack | Got in | What stopped the rest |
|---|---|---|
| Vite + React Router | 5 of 5 apps, every page tried on the last run | – |
| TanStack Start | 3 of 6: one fully, two in part (12 of 21 pages, 1 of 2) | One sent everyone to its onboarding page, one ran out of time (256 s), one opened no page for a visitor either |

The first pass ran two at a time at a load of 20 to 49, so three TanStack apps and one other were run again alone; the numbers are from the later run of each. Small numbers: they say the older stack is ready for a demo login in previews and TanStack isn't yet.

- The corpus reported 18 writes on one app. They were its own control's, a plain visitor's browser with no guard; the garden's guard let none through in a direct check. The corpus now names the writes it hears.
- On one TanStack app the app's own server passed the made-up token on to its backend 66 times. To be found before a preview offers this ([known issues](../known-issues.md)).

## Left open

Pages behind a sign-in in a preview, an app that opens on a first-run screen, a garden left open through a restart, and the first visit to a sleeping project, whose sandbox slept within about 25 minutes of the last use. All are in [known issues](../known-issues.md). Not tried again: Edit page, and asking Lovable's agent what it changed. #20's missing scene wasn't looked into.

