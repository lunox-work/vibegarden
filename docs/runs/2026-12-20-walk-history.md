# 2026-12-20: comparisons ahead walked by version, on the lab's app

The lab's app: a Vite app with 339 commits and pnpm. Many of its recent commits are dependency bumps with lockfiles of their own, and most of its recent code changes reorder classes or refactor. Design: [walk the history](../specs/2026-12-19-walk-history-design.md). The machine was shared with other sessions throughout, with load averages of 3 to 14, so each setting was run at least twice and is judged by its own phases as well as its totals.

## The bench: the newest 20 changes, from an empty folder

`node scripts/bench-compare.mjs --app <copy> --n 20 --ahead`, Visitor's journey, the newest 20 changes with a Visitor page, each run in an empty output folder. "Pages compared" counts the pages that came to an answer (different, the same, a rule, new or gone). The baseline is the code at `9277539`, the same as `8020a20` in what compares ahead.

| | baseline | baseline | walk, newest first | walk, newest first | walk, likeliest first, per-file random numbers | the same, again | the same with a second walker |
|---|---|---|---|---|---|---|---|
| load at the start → end | 4.0 → 10.3 | 6.1 → 8.9 | 3.6 → 13.5 | 3.3 → 6.3 | 3.1 → 8.0 | 5.9 → 9.0 | 7.1 → 10.2 |
| in all | 198.1 s | 158.4 s | 371.5 s | 250.1 s | 274.9 s | 294.5 s | 300.2 s |
| pages compared | 30 | 30 | 82 | 82 | 83 | 84 | 84 |
| per page | 6.6 s | 5.3 s | 4.5 s | 3.1 s | 3.3 s | 3.5 s | 3.6 s |
| pages that look different | 8 | 8 | 13 (one wrongly) | 13 (one wrongly) | 12 | 12 | 12 |
| first change showing something | 48.8 s | 30.5 s | 107.2 s | 102.6 s | 45.9 s | 56.8 s | 59.7 s |
| versions opened | 23 | 23 | 47 | 47 | 48 | 48 | 48 |
| dev servers started / started again / switched | 6 / 1 / 18 | 6 / 1 / 18 | 1 / 1 / 38 | 1 / 1 / 38 | 2 / 2 / 37 | 2 / 2 / 37 | 13 / 2 / 17 |

Every side the second run of each setting kept was copied byte for byte as in the first: 60 of 60 for the baseline, 164 of 164 for the walk newest first, 166 of 166 for the walk with per-file random numbers, and 168 of 168 with a second walker. The walk's runs came to the same states as one another but for the two pages below, and to more than the baseline's for the reason first below.

### Where the states differ, and why

- **8 of the 20 changes were never compared by the baseline.** Each has a page with no concrete address and other pages whose versions needed packages of their own. In the old code that change was concluded "done" with the page said, not "left" for its packages, so the round with installs never came to it. The walk compares their pages: 54 more pages, 4 of them different. An improvement.
- **One page wrongly looked different in the first two walk runs, and was the same in the third.** The page is a dashboard that draws its chart from `Math.random`. The capture fixed one run of random numbers for the whole page, so a module that ran a moment sooner or later took a number meant for another, and the chart's bars moved over by one. It is not the walk's doing: the baseline never got to that change. Each of the app's files now draws its own numbers, keyed by its path with any dev-server query or build hash taken off (`src/change-capture.mjs`). The store's version went up so that no side copied the old way is compared with a new one. The two runs since copied every side alike. An improvement.
- **One page came out "This version showed a blank page." once,** at a load of 8, and was the same in the next run. Nothing on the page had come in when the capture judged it. This was not seen again; it is a load flake that predates the walk.

## Measure, then decide

- **The order: likeliest first, kept.** Strictly newest first, the first change showing something came at 103–107 s, after a run of upkeep changes that show nothing. With the likeliest change's two sides visited first (still one after the other) and then the history's order, it came at 46–60 s, and the totals stayed within the runs' spread.
- **A second walker in the other copy: dropped.** 300.2 s against 274.9 and 294.5 s with one. The two walkers kept taking each other's copy, so their dev servers started 13 times against 2.
- **More tabs: not built.** A visit had 3.5 pages on average (168 sides over 48 versions), under the 4 tabs it has.
- **Contexts made ahead: not built.** "A new tab" was 34 to 92 s summed over 140 sides, opened four at a time, so at most about 20 s of a run of 275 s.
- **Walking beside the pictures: not built.** In the lab run below, the walk waited 7.7 s for the pictures.

## The lab from zero

`npm run lab -- reset --keep`, then `VIBEGARDEN_DEBUG=1 npm run lab -- --no-open`, with a reader on the garden's event stream. Load average 6 to 8 throughout. Seconds from the start.

| | at `854e458` | with the walk |
|---|---|---|
| tree drawn | 4.3 | 1.9 |
| first change listed (a rule) | 49.5 | 32.2 |
| first page that opens | 448.5 | 198.5 |
| five changes | 1083.6 | 460.4 |
| ten changes | 1468.1 | 772.3 |
| changes compared by 1,468 s | 31, 10 showing | 67, 24 showing |
| late | 1 | 0 |

The first 130 s of the walk went on one install. All the versions of its first block needed the same set, so with nothing else to visit it waited for that install, and its first comparisons came in at 124–128 s. The walk had first been started with the installs going ahead of its first copy, against the spec. Since then the installs begin once the copy is up, or once only versions that need an install are left.

One difference in the work, not in the code being measured: at `854e458`, Member's demo login got in. The run took Member's pictures, and its comparisons waited 166 s for them. In this run Member needed a sign-in, so no pictures of Member were taken. In both runs Member was compared as Visitor.

The aim in the spec was ten changes worth opening in under 8 minutes from zero. This run took 12.9 minutes, about twice as fast as before, with no change late. It is held back by the installs: the newest 20 changes compare 15 different lockfiles, and the walk visits a version only once its set is in.
