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
- **The fifth was more wrong than `main` too.** 11 of 47 lines, four of them of one commit that moved from SQL written as text to a query builder. All but one had a cause that was mended before the sixth.
- **Only the sixth is close to the engine as it is now,** but for what was mended after it (below). It is small: 31 lines, two of them wrong, where `main` had none wrong in 25. The others are of the engine on its way there.
- **Most of what matters is still not said.** Of the last set, half have no line and a third have a right one.

## What the fourth led to

One check of several in a function that alone is another (50 → 200 characters), what one tRPC procedure checks apart from its router's others, and options of how an app is built, which say nothing now. And a gap in what was read: in 4 of 35 apps cloned no page is known by its file, only by addresses in the code, and their parts said nothing at all. One was a Create React App, whose JSX in plain `.js` files the scan didn't read: its routes are read now. Where most pages have no file, all the app's code counts, on the pages that are known.

After these, over the 299 commits, two lines differ: one of the noise is gone and one limit is said. The fourth set was not judged again.

## What the fifth and sixth led to

Read now: access rules of Firestore and Storage; buttons and fields by their words, in Vue and Svelte markup too; what works only for those who pay; what signed-out people are shown; a list no longer cut short; numbers with a name; SQL written as text; tables joined to another; Convex's functions; links whose address has a name; a part written in a plain `.js` file. Mended: a part put inside a provider was said to be shown to everyone, a filter turned into a check was said to be a check lost, a fallback was taken for a field's name, sorts were said in the wrong order, and a setting a package reads by itself was said not to be read. The sixth set was not judged again after its own mends: over all the commits they took away the two wrong lines and one of the noise, and nine lines are new, which I read against their diffs.

One wrong line of the fifth stands: a table the app's own code had made before (`CREATE TABLE IF NOT EXISTS` in a start-up file) and a migration makes now is said to be new.

## How long it takes

Over 24 commits of the sixth set the engine took 550 ms in all, `main`'s 527 (a file is parsed once for all that read it, and each claim is held against the code it reaches in both versions). The slowest commit found, 13 form actions changed at once, took 1.1 to 1.4 s against 0.26.

## Not said yet

What a button waits for where it is kept in a store or put together from several; what a handler does through a hook; an error or an empty state that came or went; made-up values replaced by real ones; a changed sum; checks on a file in a form's schema; the options of a sign-in package; the rows a migration adds; and in a monorepo anything outside the app's own folder.
