# 2026-12-19: time to ten changes worth opening on the lab's app

The lab's app: a Vite app with 339 commits, its newest ten each a dependency bump with its own pnpm lockfile, so nearly every old version needs packages of its own. Two journeys: Visitor and Member (a demo login). Each run starts from zero (`npm run lab -- reset --keep`, which leaves pnpm's own store in place), with the garden open in a browser that reads the list back. Load average 20 to 40 throughout: other sessions were running test suites. Times are seconds from the start, read from the host's event stream. [The spec](../specs/2026-12-19-faster-to-ten-design.md) says what changed.

| | first run (4656130) | shell, Visitor-like, likeliest first (dc9815b) | rounds by block, installs ahead (e4bed64) |
|---|---|---|---|
| tree | 3.6 | 13.4 | 5.8 |
| Visitor's pictures | 26.6 | 60.5 | 29.2 |
| 1 change to show | 88 | 172 | 330 |
| 5 changes to show | 1034 | not reached | 799 |
| 10 changes to show | never: stopped at 2388 with 8 | not reached: 1 by 2730 | 1575 |
| changes late | 3 in a row, then stopped | 2 | 0 |

Of the page results, the first run had 61 "unsure" in 129: the app scrolls inside a layout box the height of the window, so every capture was cut. With the box let out (dc9815b), 1 of 95 was unsure; nearly all the rest were "same", which is right for this app, whose recent commits mostly reorder classes or refactor.

In the dc9815b run, round 1 walked all 288 picked changes (about 3.5 min) only to leave each for installs, and each change then installed its two versions' packages inside its own deadline: changes came out late, and Member's demo login got in partway, so every change was compared again as Member. In the e4bed64 run, Member's demo login didn't get in, so Member was compared as Visitor, and nothing was compared twice.

## What this says

On an app whose old versions each need an install, the install is what the garden waits on. Starting a block's installs after its own first round, and installing the next change's packages while one is compared, reached ten changes in 26 minutes where the first run never did. The first change to show still takes minutes, because the newest commits are dependency bumps that show nothing.
