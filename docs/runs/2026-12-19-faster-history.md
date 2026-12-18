# 2026-12-19: four ideas for a faster history, measured on the lab's app

The lab's app: a Vite app with 339 commits; a copy of it (APFS clone) pinned at one commit, its packages installed with pnpm. Times are from `scripts/bench-compare.mjs`, Visitor's journey, the newest 10 changes with a Visitor page, warm copies started ahead (`--warm`), each change opened as a person opens it. Other sessions ran app suites on the same machine throughout: load averages of 6 to 66, so whole-change times swung three to ten times between runs, and the runs that are compared below were made back to back, each in an empty output folder. Design: [faster history](../specs/2026-12-19-faster-history-design.md).

## What the history needs

The newest 20 changes compare 15 different lockfiles (with `package.json`): many of them are dependency bumps, whose before and after each need a set of their own. A warm copy only takes a version with its own packages, so these changes start a copy of their own whatever else is done.

## Shorter waits before a picture: dropped

All 21 Visitor pages of one version, each opened once per setting in turn, twice over, in one process (load 30 to 60). "Same" is the copy the long waits gave.

| still / network quiet | page, median | same as the long waits |
|---|---|---|
| 300 ms / 500 ms (as now), again | 2.6–4.8 s | 41–42 of 42 |
| 300 / 250 | 2.3 s | 14 of 42 |
| 300 / 150 | 2.0 s | 4 of 42 |
| 150 / 150 | 2.2 s | 1 of 42 |
| 100 / 100 | 1.8 s | 1 of 42 |
| 150 / 150, waiting for the page's short timers too | 3.5 s | 1 of 42 |

Every shorter setting is repeatable on its own but copies a different moment: a loading bar along the top of every page hides itself a while after the page loads, without changing anything the waits can see in the meantime, and a shorter wait copies it at full width. The long waits stay.

## Packages and modules ready ahead: kept

| | base | packages installed and modules built ahead |
|---|---|---|
| load averages | 53–64 | 44–53 |
| the 10 changes, in all | 230.9 s | 122.9 s |
| its packages (10 versions) | 31.0 s | 9.5 s |
| opening (16 pages) | 74.1 s | 34.7 s |
| starting its dev server (10) | 62.5 s | 44.5 s |
| the warm-up, before the first is opened | 16.9 s | 147.8 s |
| sides copied as in an earlier run | | 20 of 20 |

The warm-up takes longer, in the background: it installs the window's package sets one at a time. A change opened then mostly finds its set whole, and the copy started ahead has its modules built. Some of the difference is the lower load of the second run; the packages and opening phases fell further than the load did.

## Comparing near what a person opened: dropped

With nothing compared beforehand (`--as-opened`) and 5 s of reading after each change (`--read 5000`), at load 32–48: 338.7 s in all, starting dev servers 138.5 s over 12 starts. The work near one change held the warm copies; the next request stopped it, and a copy stopped as it started was broken and started again. Two of 20 sides were also copied otherwise than in the earlier run, likely pages that waited out their 4 s at that load.

## Only the pages a change touches: already so

A change opens only the pages its files reach (`byPage`), those it adds or removes and those under a rule it changes.
