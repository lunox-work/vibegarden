# 2026-12-22: a faster before and after, on the lab's app

Small experiments, each tried in about a minute and kept or dropped. The machine was shared throughout, with load averages of 4 to 68, so a whole run's time is a direction at most: what is relied on is measured in pairs, or is a part of a run that load doesn't explain. Visitor's journey, by day (`--by day`), each run in an empty output folder. "The same" means copied byte for byte as the code before this work copied it.

| idea | result | |
|---|---|---|
| A page's own timers go early, and the waits before a copy overlap | 2.36 s → 1.36 s a page (12 pages, each setting straight after the other) | **kept** |
| Native files shared between sets of packages | a new set's dev server answers in 0.93 s, from 1.6 s | **kept** |
| The next version's copy started beside the pages of the one before | the walk stood still 1.3 and 1.6 s, from 11.4 s, over the same 9 gaps | **kept** |
| A style's property names listed once a page, not for each element | about 300 of 520 ms on a page of 1,500 elements was the listing | **kept** |
| The browser's virtual time | 0.74 s a page, and wrong | dropped |
| Whole sets hard-linked from pnpm's store | the server starts sooner, the install takes 13 s, from 2 s | dropped |

With all four kept, the newest 6 days came to the same states, and 64 of 64 sides were the same. One run each, at loads of 5 and 4: 62.5 s, from 81.9 s, and the second change to show came at 50 s, from 66 s.

## A page's timers

The notes before this one found the page's own timers were the floor under shorter waits. A timer of 300 ms to 3 s is now fired as soon as nothing is in flight, in the order it would have fired, each 300 ms after it was set at the soonest, so a shorter one set with it goes first. One that gives up on an answer never goes ahead of the answer. The document is watched from the page's start, so standing still and the network going quiet are waited for at once. No wait was made shorter.

## Virtual time

Chromium can run a page's clock ahead whenever no request is in flight. All 21 pages of the lab's app came out the same. On made-up pages it failed twice: with a short network wait, a page that reads IndexedDB was copied before its data came, and a worker that loops until `performance.now()` passes a time never ended, since the clock stands still while code runs. That one took the browser with it, for 92 s.

## macOS checks each new program file

The first visit of one run took 57 s for 4 pages. Its dev server had been up for 45 s at under 1% of a processor and wasn't listening yet, while `syspolicyd` used 80%. macOS checks a native file the first time it is loaded, by file and not by contents, and each set of packages holds clones of its own of the bundler, the CSS tools and more.

| the bundler's native file, first load | |
|---|---|
| a fresh clone | 562 to 677 ms (8 of 8); over 15 s twice, earlier, while the checks were queued up |
| a hard link to one already loaded | 3 to 235 ms (8 of 8) |
| loaded again | 3 to 34 ms |

`src/change-natives.mjs` makes each such file a link to the one kept in `<out>/natives/`, in about 60 ms a set. The dev server's gain was measured with the checks not queued up. What it saves when they are was not.

## The next version beside this one

The walk stood still while a copy of the app was started for a version with other packages, 2 to 5 s each time, and nothing in the work log said so (it does now). The copy not in use is started meanwhile. Only for the very next version, with no install under way and nobody waiting for a comparison, and only after a version that opened in time: a machine that can't keep up isn't given two at once. Where the next version still waits for its install there is nothing to start, as in the newest 3 days here.

## Not done

- **An install is still waited for.** The same install took 3 s in one run and 41 s in the next. Where every version left needs one, the walk has nothing else to do.
- **A version is visited twice,** for a change's first pages and then for the rest: 5 of the 13 visits here.
- **The lab from zero** wasn't run: other sessions were using the machine.
- **Signed-in journeys, Next.js, and npm, yarn or bun** weren't timed.
