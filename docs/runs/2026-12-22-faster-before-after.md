# 2026-12-22: a faster before and after, on the lab's app

Since then (23 December 2026): timed again with old and new code in turn, three runs each, the 6 days take a quarter less, not a third, and the first change isn't clearly sooner ([the run](2026-12-23-bench-in-turn.md)).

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

## Later the same day: work that needn't be done

The machine's load went from 6 to 62 with other sessions' browser tests, so these were judged by counting where they could be.

| idea | result | |
|---|---|---|
| No pictures of two pages that differ only in names that draw nothing (a class, a role, a label, a `data-` name) | 7 of 15 pairs of the 6 days, none that a picture finds different | **kept** |
| One set of packages for lockfiles that agree on all a page can load | the newest 20 commits need 14 sets, from 15 | dropped |
| Pages left out where their own files were only reformatted, in a commit that does more | 13 of some 150 pages in 40 changes, 12 of them in one commit | dropped |
| Each code file asked of the dev server once a version, handed to every page | the bench's own processor time 3.5 s, from 2.3 s, and the pages later (one round) | dropped |
| A tab's context kept for the next page, its storage wiped, for the browser's cache | nothing came from the cache while requests go through the guard | dropped |

A frozen page's only rules go by names of its own, so what the app called its parts can't change how it is drawn. An `id` still counts, since a shape may be filled from one. With this the 6 days came to the same states and 64 of 64 sides, with 8 pairs pictured. That run took 190 s at loads of 17 to 29, with nearly every phase 1.5 to 5 times as long as at a load of 5, so what it saves in time isn't known.

An install takes 0.75 s on a quiet machine and took over 12 s at a load of 33: what it waits for is the machine.

## A smaller frozen page

A frozen page gave each distinct element a rule with every property a browser has, nearly all of them the same from one element to the next. What most elements share is now one rule ahead of the others (`shared` in `copyOf`), and each keeps what it has otherwise.

| | before | now |
|---|---|---|
| 21 pages of the lab's app, as HTML | 120.8 MB | 7.7 MB |
| the same, as kept (gzip) | 1.91 MB | 0.82 MB |
| a frame shows one (8 pages, 4 times each, in pairs, load 20) | 459 ms | 140 ms |
| a picture of one (the same) | 560 ms | 291 ms |

With the shared rule written back into the others, 21 of 21 pages are the page the code before froze, to the letter, and 8 of 8 pictures have the same pixels. On the 6 days 0 states differ. That run took 97 s at a load of 7 to 18, the app's own steps taking about twice as long as in the run of 62.5 s, so no whole run says yet what it saves. What was kept in the older form is made again.

Looked into beside it and dropped:

- **Shorter waits, now the page's timers go early:** 1,456 → 1,297 ms a page at best (150 and 100 ms, from 500 and 300; 16 of 16 the same). Working out that nothing is left that could change a page would save no more than that.
- **A picture encoded faster** (`optimizeForSpeed`): 39 ms, from 65, and the browser's own way of taking it gave other pixels in 11 of 12.
- **Fewer requests looked at by the guard:** a page with 196 requests loads in 756 ms, and in 575 with none looked at. It is what keeps the browser from writing, so it stays.

## All of it together

The newest 6 days again, the code before this work and the code after it in turn, twice each, each in an empty output folder. Every run came to the same states.

| in the order run | load at the start | in all | first showing | second showing |
|---|---|---|---|---|
| before | 5.7 | 204.1 s | 50 s | 167 s |
| after | 11.7 | 71.4 s | 29 s | 63 s |
| after | 7.7 | 52.6 s | 20 s | 45 s |
| before | 6.4 | 165.6 s | 33 s | 148 s |

The code before took 81.9 s in its best run, at a load of 4, so the most careful reading is 81.9 → 52.6 s, a third less. The rest of the difference is how it does on a busy machine: in its second run here the walk stood still for 65 s before one version, and in its first for 26 and 16 s. The code after stood still for 6.5 s at most between the visits that could be told apart. Why the long one stood still wasn't looked into; the earlier one like it was macOS checking native files.

## Not done

- **An install is still waited for.** The same install took 3 s in one run and 41 s in the next, by how busy the machine was. Where every version left needs one, the walk has nothing else to do.
- **A version is visited twice,** for a change's first pages and then for the rest: 5 of the 13 visits here.
- **The lab from zero** wasn't run: other sessions were using the machine.
- **Signed-in journeys, Next.js, and npm, yarn or bun** weren't timed.
