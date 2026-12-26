# Logic changes held against what readers saw, on real commits

26 December 2026. [Spec](../specs/2026-12-23-backend-changes-design.md). How it is done: [development](../development.md#tests).

## What was tried

299 commits of 32 open-source web apps that Vibegarden had not been made for: Next.js, Remix, React Router, TanStack, SvelteKit, Nuxt and plain Vite, on Prisma, Drizzle, Supabase, Convex, Firebase and tRPC. For each commit a reader (an agent) listed what it changed of the app's logic, from the diff alone, and only then read the lines of the engine and called each right, vague, noise or wrong. 138 of the commits, of eleven apps, were for finding what to mend, and only where it could be said of any app; the rest were for checking. The engine itself asks no model anything.

## Commits no mending had seen

Four times, on commits not used before, the same reader judged the lines of `main` and of the engine as it then was, not told which was which. The apps of the first two were the same eleven; those of the last two were ten others.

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

- **The second was worse than `main`.** 13 of 41 lines were wrong, six of them of one commit. Each had a cause that any app could meet, and each was mended: a file renamed read as all new, an edited migration read as its whole self, a call renamed read as another.
- **Only the fourth is of the engine as it is now,** but for a few small things mended after it (below). It is small: 14 lines. The first three are of the engine on its way there.
- **Most of what matters is still not said.** Of the last set, three changes in four have no line and one in five has a right one.

## What the fourth led to

One check of several in a function that alone is another (50 → 200 characters), what one tRPC procedure checks apart from its router's others, and options of how an app is built, which say nothing now. And a gap in what was read: in 4 of 35 apps cloned no page is known by its file, only by addresses in the code, and their parts said nothing at all. One was a Create React App, whose JSX in plain `.js` files the scan didn't read: its routes are read now. Where most pages have no file, all the app's code counts, on the pages that are known.

After these, over the 299 commits, two lines differ: one of the noise is gone and one limit is said. The fourth set was not judged again.

## Not said yet

What a button waits for where it is kept in a store or put together from several; what is shown or not to whom (`{!user && <Link>}`); a part, an error or an empty state that came or went; a list no longer cut short; a constant with no comparison near it; what access rules of Firestore say; and in a monorepo anything outside the app's own folder.
