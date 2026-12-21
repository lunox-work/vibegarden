# 2026-12-21: four more ideas for a faster, steadier history, measured on the lab's app

After [the day grain](2026-12-21-day-grain.md) and [the recorded network](2026-12-21-recorded-network.md): which of these would be a significant improvement? Each is a bench option, none is built into the garden. Visitor's journey, from an empty folder, load averages 3 to 23 from other sessions (stated for each run), so clock times are read beside what was done.

| idea | result | significant? |
|---|---|---|
| **The day grain, on a wide window** (the newest 30 days with a Visitor page) | all 30 days settled, 16 pages different, in 835 s; per commit stopped after 37 of 86 changes at 576 s, 11 pages different | **yes** |
| Shorter waits before a copy, and a bar fixed along the top taken out of it | the same copies, 64 of 64 sides; the clock 95 s → 90 s | no |
| A version's nearest earlier or later one standing in where it won't open | 0 of 3 failing days rescued | no |
| Pages by the code that ran (JS coverage) | names twice the pages the scan does; skips none that differ | no (a regression as a selector) |

## The day grain, from the first twelve days to thirty

30 days is as far back as the lab's history goes with a Visitor page (to January 2025), 86 commits that touch one. Load: 5 to 8 for the day run, 16 to 23 for the commit run that followed, so the clock favours the day more than it should.

| | per commit | per day |
|---|---|---|
| changes in the window | 86 | 30 |
| settled | 37 | 30 |
| ended | stopped at 576 s ("three changes in a row took too long") | at 835 s, all settled |
| showing something | 10 | 15 |
| first showing | 53 s | 28 s |
| pages that came out different | 11 | 16 |
| versions opened, sides kept | 83, 272 | 56, 242 |

The per-commit window reached 37 changes before the garden stopped comparing ahead on its own, and the rest of its 86 were left to be compared when opened. The day grain got through its 30 and found five pages different that the commit run never reached. Together with the 12 days of the day-grain note (a third less time and sides, the same nine pages) this is the one clear gain: not time alone but how far back the list is whole in a few minutes. Still true: a day can't say which commit moved a page.

## Shorter waits before a copy: the same copies, but little time

`waits` in `src/change-capture.mjs` (inert in the garden) and `bench-compare --waits still=<ms>,idle=<ms>,bars=1`: how long the page must not change (300 ms now), how long nothing may be in flight (the browser's 500 ms "network idle" now), and a bar fixed along the top, under 7 px high, taken out of the page before it is copied. The newest 6 days per day, 64 sides, each run's sides against the long waits with the same bar setting (`ref`, run twice: 64 of 64, 0 states differ).

| | long waits | 150 / 250 ms, bar out | 100 / 150 ms, bar out | 150 / 250 ms, bar kept |
|---|---|---|---|---|
| in all | 95.1 s, 92.6 s | 90.4 s | 90.9 s | 92.3 s |
| page standing still, network going quiet, summed | 114 s, 113 s | 101 s | 97 s | 101 s |
| sides copied as with the long waits | – | 64 of 64 | 64 of 64 | 64 of 64 |
| states that differ | – | 0 | 0 | 0 |
| load at the start | 3.2, 6.1 | 5.6 | 6.1 | 9.1 |

- **They are safe here, and the bar didn't matter.** [The earlier note](2026-12-19-faster-history.md#shorter-waits-before-a-picture-dropped) dropped shorter waits because a loading bar copied at full width gave a different page; this run, which kept the bar, copied the same 64 of 64, so on the lab's app the bar was not what differed (that run was in one process at load 30 to 60). Whether it is on an app with a bar of its own isn't tested.
- **They save little.** The time on "network going quiet" fell by 45 to 25 s, but "page standing still" didn't move (69 to 72 s over 102 phases, 0.7 s each at 100 ms): the page's own timers and what it draws keep it from being still for longer than the setting, so the setting wasn't the floor. A side costs about 6 s of a version's visit, and a walk is its versions in turn, which these waits are one part of.
- **Not significant:** 5% of the clock, 13 to 15% of the summed waits. Safe to adopt, hardly worth the extra setting.

## A stand-in for a version that won't open: none rescued

Of the 30 days, 3 had a page that showed an error from the dev server (6 pages) or a blank (6), all in the first three months of 2025: the oldest versions of the app, which don't run on today's packages. `--stand-in <k>` (with `--by day`) tries such a day again with the day's own earlier commits as its after, then with the commits before its before, up to 3 each. For the 3 days (up to 6 attempts each) none came out: every attempt showed the same pages broken. These versions are broken throughout that stretch, so nearest is no better; where the pages that fail are a version of the app's own history, this is 10% of the days here and stays so. Not tested: an app where one commit in the middle of a good stretch is broken, which is what a stand-in is for.

## Pages by the code that ran: no better than the scan

`scripts/coverage-pages.mjs` opens each of the 21 Visitor pages at today's version with Chromium's JS coverage and keeps which of the app's `src/` modules ran. A change names a page where a file it changed ran there; set beside the pages the scan names (whatChanged) and the pages that came out different in the run.

| | per commit (24) | per day (12) |
|---|---|---|
| pages named by the scan | 110 | 77 |
| pages named by coverage | 221 | 144 |
| the most pages one change names | 21 of 21 | 21 of 21 |
| pages that came out different that coverage would skip | 0 | 0 |

Skipping none is what it had to do; but it names twice the pages, because the app's layout, header and providers ran on every page (43 modules ran on all 21, 74 on half or more), so a change to any of them names every page. As a selector it opens more than the scan, not fewer. As a veto on the scan's pages (a page the scan names, that coverage doesn't) it was not measured. Modules only; lines weren't tried.

## More tabs for the bigger visits a day makes: no

A day's visit takes more pages of a version than a commit's (up to 12), so the 4 tabs might now be the limit. `VIBEGARDEN_BENCH_TABS` (inert in the garden) sets them; the newest 6 days per day, long waits, the bar out, each setting against the reference sides (every run 64 of 64 the same, 0 states differ).

| tabs | in all | first showing | load at the start |
|---|---|---|---|
| 4 | 97.0 s, 112.2 s | 28 s, 33 s | 14.7, 17.1 |
| 8 | 89.0 s, 96.8 s | 25 s, 30 s | 13.1, 19.3 |
| 12 | 101.7 s | 27 s | 14.1 |

8 tabs is at most 8% quicker and 12 is no quicker than 4, inside what the load moves a run by. Not significant.

## Where a side's time goes now

From one 6-day run's work log: a page's side takes about 3.3 s, in a tab of its own: a new tab 0.1, opening 0.3, the network going quiet 0.9, the page standing still 1.0 and again 0.3, freezing the page about 0.5. A version with 7 pages is two rounds of 4 tabs, about 6 s. The first "standing still" is 1.0 s whatever its setting is (see above): the app's own timers, which the capture waits out so a window that opens late isn't on one side alone, are the floor. What is left of a run is the number of sides times that, spread over the tabs; the day grain, which takes fewer sides, is the one thing in these notes that changed it.

## What would be significant, and what wouldn't

The day grain, in the list, as a header over the commits compared first, is the one measured gain, and it is also what made the list whole to the oldest changes. The rest is within the noise of a shared machine or gives nothing on this app. Not measured: the day grain through the garden's own list and the lab from zero (installs weren't the cost here: "its packages" was 1.7 s of 251), and any of these on an app whose days hold dozens of commits.
