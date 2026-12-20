# 2026-12-19: time to ten changes worth opening on the lab's app

The lab's app: a Vite app with 339 commits, its newest ten each a dependency bump with its own pnpm lockfile, so nearly every old version needs packages of its own. Two journeys: Visitor and Member (a demo login). Each run starts from zero (`npm run lab -- reset --keep`, which leaves pnpm's own store in place), with the garden open in a browser that reads the list back. Load average 5 to 40 throughout: other sessions were running test suites. Times are seconds from the start, read from the host's event stream. [The spec](../specs/2026-12-19-faster-to-ten-design.md) says what changed.

| | first run (4656130) | shell, Visitor-like, likeliest first (dc9815b) | rounds by block, installs ahead (e4bed64) | rules first, near packages, kept sets (854e458) |
|---|---|---|---|---|
| tree | 3.6 | 13.4 | 5.8 | 4.3 |
| Visitor's pictures | 26.6 | 60.5 | 29.2 | 33.1 |
| 1 change to show | 88 (a rule) | 172 | 330 | 49.5 (a rule) |
| first page that opens | 469 | — | 330 | 449 |
| 5 changes to show | 1034 | not reached | 799 | 1084 |
| 10 changes to show | never: stopped at 2388 with 8 | not reached: 1 by 2730 | 1575 | 1468 |
| changes late | 3 in a row, then stopped | 2 | 0 | 1 |

Of the page results, the first run had 61 "unsure" in 129: the app scrolls inside a layout box the height of the window, so every capture was cut. With the box let out (dc9815b), 1 of 95 was unsure; nearly all the rest were "same", which is right for this app, whose recent commits mostly reorder classes or refactor.

In the dc9815b run, round 1 walked all 288 picked changes (about 3.5 min) only to leave each for installs, and each change then installed its two versions' packages inside its own deadline: changes came out late, and Member's demo login got in partway, so every change was compared again as Member. In the later runs, Member was compared as Visitor, and nothing was compared twice.

The first run's first change was a rule change 155 commits back, found as its first round walked the whole history; going block by block (e4bed64) lost it until its block came. Reading the rules of every picked change first (854e458) brings it back at 50 s.

No older version of this app was near the packages installed now: its newest code change removed an auth library every older version asks for, and it pins Playwright exactly. With test and lint tools passed over and a version allowed to run on a set installed for another version, 854e458 installed 8 sets for its first 33 changes, where nearly every change had needed its own. Its comparisons took about as long all the same: 860 s for the first 33 against 701 s in the e4bed64 run, at a higher load in its first minutes (Visitor's pictures waited 166 s for Member's).

## What this says

On an app whose old versions each need an install, the install is what the garden waits on first; once installs are shared, starting each version's dev server and taking its pages' pictures is. Ten changes came in 24 to 26 minutes on a loaded machine where the first run never got there, and a change whose rules changed is listed within the first minute.
