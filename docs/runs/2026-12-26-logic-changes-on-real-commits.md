# Logic changes held against what readers saw, on real commits

26 December 2026. [Spec](../specs/2026-12-23-backend-changes-design.md). How it is done: [development](../development.md#tests).

## What was tried

371 commits of 32 open-source web apps that Vibegarden had not been made for: Next.js, Remix, React Router, TanStack, SvelteKit, Nuxt and plain Vite, on Prisma, Drizzle, Supabase, Convex, Firebase and tRPC. For each commit a reader (an agent) listed what it changed of the app's logic, from the diff alone, and only then read the lines of the engine and called each right, vague, noise or wrong. 138 of the commits, of eleven apps, were for finding what to mend, and only where it could be said of any app; the rest were for checking. The engine itself asks no model anything.

## Commits no mending had seen

Six times, on commits not used before, the same reader judged the lines of `main` and of the engine as it then was, not told which was which. The apps of the first two were the same eleven; those of the next two were ten others; those of the last two were twenty of all of these.

| Set | Commits | Engine | Lines | Right | Vague | Noise | Wrong | Changes that matter | Said | Vaguely | Missed |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 40 | main | 47 | 32% | 38% | 15% | 15% | 45 | 16% | 22% | 62% |
| | | new | 46 | 39% | 30% | 11% | 20% | | 22% | 24% | 53% |
| 2 | 41 | main | 42 | 33% | 36% | 17% | 14% | 37 | 16% | 32% | 51% |
| | | new | 41 | 29% | 24% | 15% | **32%** | | 14% | 24% | 62% |
| 3 | 40 | main | 18 | 6% | 89% | 6% | 0% | 46 | 0% | 22% | 78% |
| | | new | 25 | 20% | 68% | 4% | 8% | | 9% | 22% | 70% |
| 4 | 40 | main | 9 | 22% | 56% | 22% | 0% | 43 | 2% | 9% | 88% |
| | | new | 14 | 71% | 14% | 14% | 0% | | 19% | 5% | 77% |
| 5 | 36 | main | 42 | 31% | 43% | 14% | 12% | 59 | 15% | 10% | 75% |
| | | new | 47 | 45% | 26% | 6% | **23%** | | 32% | 8% | 59% |
| 6 | 36 | main | 25 | 44% | 40% | 16% | 0% | 43 | 21% | 21% | 58% |
| | | new | 31 | 55% | 26% | 13% | 6% | | 33% | 16% | 51% |

- **The second was worse than `main`.** 13 of 41 lines were wrong, six of them of one commit. Each had a cause that any app could meet, and each was mended: a file renamed read as all new, an edited migration read as its whole self, a call renamed read as another.
- **The fifth was more wrong than `main` too.** 11 of 47 lines, five of them of one commit that moved from SQL written as text to a query builder. All but one had a cause that was mended before the sixth.
- **Only the sixth is close to the engine as it is now,** but for what was mended after it (below). It is small: 31 lines, two of them wrong, where `main` had none wrong in 25. The others are of the engine on its way there.
- **Most of what matters is still not said.** Of the last set, half have no line and a third have a right one.

## What the fourth led to

One check of several in a function that alone is another (50 → 200 characters), what one tRPC procedure checks apart from its router's others, and options of how an app is built, which say nothing now. And a gap in what was read: in 4 of 35 apps cloned no page is known by its file, only by addresses in the code, and their parts said nothing at all. One was a Create React App, whose JSX in plain `.js` files the scan didn't read: its routes are read now. Where most pages have no file, all the app's code counts, on the pages that are known.

After these, over the 299 commits, two lines differ: one of the noise is gone and one limit is said. The fourth set was not judged again.

## What the fifth and sixth led to

Read now: access rules of Firestore and Storage; buttons and fields by their words, in Vue and Svelte markup too; what works only for those who pay; what signed-out people are shown; a list no longer cut short; numbers with a name; SQL written as text; tables joined to another; Convex's functions; links whose address has a name; a part written in a plain `.js` file. Mended: a part put inside a provider was said to be shown to everyone, a filter turned into a check was said to be a check lost, a fallback was taken for a field's name, sorts were said in the wrong order, and a setting a package reads by itself was said not to be read. The sixth set was not judged again after its own mends: over all the commits they took away the two wrong lines and one of the noise, and nine lines are new, which I read against their diffs.

One wrong line of the fifth stood until the round below: a table the app's own code had made before (`CREATE TABLE IF NOT EXISTS` in a start-up file) and a migration makes now was said to be new. It is “now set up by a migration”.

## Following a press to its end

Asked after the sixth: would fewer lines be missed or wrong if each press were followed through hooks, stores and the app's own API to what it saves, sends or opens, and if “new” and “no longer” were said only where the other version reaches that result by no way at all? Both are built. They were judged on three more sets, against the engine as it was before them.

| Set | Commits | Engine | Lines | Right | Vague | Noise | Wrong | Changes that matter | Said | Vaguely | Missed |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 7 | 40 | after | 17 | 41% | 24% | 18% | 18% | 34 | 21% | 12% | 68% |
| 8 | 41 | before | 24 | 58% | 21% | 8% | 13% | 42 | 21% | 7% | 71% |
| | | after | 27 | 52% | 19% | 7% | **22%** | | 21% | 7% | 71% |
| 9 | 48 | before | 62 | 52% | 16% | 6% | **26%** | 69 | 26% | 6% | 68% |
| | | after | 62 | 53% | 16% | 6% | **24%** | | 26% | 6% | 68% |

Sets 7 and 8 had 48 commits each. 8 and 7 of them turned out to be of apps used before, cloned under another name, and are left out here. Set 9 is of twelve apps whose address was in no earlier set.

- **It hardly moves the score.** In the ninth set the two engines differ on two commits of 48: one wrong line is gone, and one new page's buttons are said with what each is for. The share of what matters that is said is the same.
- **Why:** few changes are of where a button that was there leads. Over the first 521 commits 25 were, and 94 new buttons and fields had an end that could be told.
- **The eighth made it worse before the ninth.** Three wrong lines came with the new reading: a save that waits for something to change was said to happen “opening it” (twice, for it had moved from one part to another), and `setIsFormValid(true)` was read as opening a form. All three were mended, with all but one of those that both engines had, before the ninth was picked.
- **What did go is wrong lines of the older sets.** Of all lines ever judged wrong in sets 1 to 8, one was still said when the ninth was picked.
- **A new app still brings new mistakes.** 15 of 62 lines of the ninth were wrong, none of them told by a press. Five were mended after it and not judged again: over all 665 commits those mends changed three lines and took two away.

The ten that stand: an error caught on the way up is said to stop the caller (three, one commit), a router's address without the `/tickets` it is mounted at (two), a check of one route of a catch-all file said of the whole, a schema of what is sent back read as what is asked for, a filter that moved to the server said to be gone, a setting written into `.env.example` alone, and a field called optional that its own check never lets be empty.

One fault was found by the way, in `main` too: a file commented out from top to bottom made the look for `"use server"` run without end, which would have frozen the garden. It is read in one pass now.

What is left to say is mostly not a press: what is shown when, a schema's rules, sort orders, values passed on, choices in a list, a loop that skips some.

## More rules for plain patterns

Asked after the ninth: what of the misses is a plain pattern a rule could read? Built: sorts, a page loaded at a time, what a form checks, a value always sent, choices in a list, links of a new part, columns of Mongoose and Convex models, whole addresses of routes, classes and chained routes on a server, and the server or data package beside an app in a monorepo. Judged on a tenth set, 47 commits of twelve apps in no earlier set, by judges who wrote down what changed first and had both engines under neutral names (the folder names under them showed, in one judge's case, which was which).

| Set | Commits | Engine | Lines | Right | Vague | Noise | Wrong | Changes that matter | Said | Vaguely | Missed |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 10 | 47 | before | 51 | 59% | 20% | 4% | 18% | 56 | 38% | 7% | 55% |
| | | after | 53 | 62% | 19% | 4% | **15%** | | 39% | 7% | 54% |

- **The gain is small.** On new apps the two engines differ on five commits of 47: one wrong line gone, three right ones more, one vague line that says a little more and is vague still. Over the 665 commits of the earlier sets, whose misses the rules were written from, there are 80 lines more. Rules read what they were written for, and a new app mostly changes something else.
- **Of all lines judged wrong in sets 1 to 9, two are still said:** a check of one address of a catch-all route is said of all of it, and a field that takes an empty text its next check refuses is called optional.
- **Five of the eight wrong lines of the tenth were mended after it and not judged again:** a key remembered under a longer name said to be gone, a field sent once for each of several said to be no longer sent, a text box replaced by an editor said to be removed, a button and fields that were there and did nothing said to be new, and sign-in code put into another file said to be removed. Three stand: a control now off for everyone read as a plan check that went, a text any value passes called required, and a procedure of a tRPC router put on every page that uses the router.
- **What is missed now** needs the meaning of the code, not a pattern: a condition moved from drawing to pressing, a check that never held and does now, a list of things to wait for that was empty, one mail service in place of another.

## How long it takes

Over 24 commits of the sixth set the engine took 550 ms in all, `main`'s 527 (a file is parsed once for all that read it, and each claim is held against the code it reaches in both versions). The slowest commit found, 13 form actions changed at once, took 1.1 to 1.4 s against 0.26. Following each press made no difference that could be told from the noise: 20 commits took 1.0 to 1.1 s with and without it. The rules for plain patterns took the same 20 from 58 to 63 ms each on a quiet computer.

## Not said yet

What a button waits for where it is kept in a store or put together from several; an error or an empty state that came or went; made-up values replaced by real ones; a changed sum; checks on a file in a form's schema; the options of a sign-in package; the rows a migration adds; a commit that touches only a backend outside the app's folder; an ownership test added to a check that was there; a plan's limit that blocks a form by its looks; what is built ahead of time.
