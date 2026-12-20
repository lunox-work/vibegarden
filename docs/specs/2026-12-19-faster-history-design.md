# Faster history: four ideas, each measured

Status: built on 2026-12-19 (branch faster-history-captures, on top of [warm copies](2026-12-19-warm-copies-design.md)). One of the four ideas is kept, two were measured and dropped, and one was already built.

Since then: comparisons ahead go by version, not by change, and install their packages beside the walk ([walk the history](2026-12-19-walk-history-design.md)).

## Why

With warm copies, a change a running copy can take shows its before and after in about 2.9 s. A change whose versions need other packages still took 8 to 9 s, and on the lab's app (a Vite app with 339 commits) the newest 20 changes span 15 different lockfiles: many of them are a dependency bump, whose before and after each need a set of their own. The aim stays a before and after in 1 to 3 s, made when it is opened.

## How each idea was judged

`scripts/bench-compare.mjs` opens the same changes each run. With `--stable <earlier run>` it also checks that each side's page is copied exactly as in that run. An idea is kept only if it is faster and the copies stay the same. The machine was shared with other sessions (load 6 to 66), so whole-change times swung three to ten times; each idea was judged by its own phases, and wait settings by a script that alternates them page by page in one process, so the load falls on all of them alike. See [the run](../runs/2026-12-19-faster-history.md).

## Kept: packages and modules ready ahead

- **Packages installed ahead.** A garden that takes no pictures, after starting its warm copies, installs the packages of every version in the window (the newest 20 changes), newest first, one at a time, from that version's package files alone (`ahead` in `createWarmCopies`; a scratch folder `warm-<pid>-ahead-*`, swept like a dead copy). A version whose packages are the app's own needs none. A copy started later for such a version finds its set whole.
- **pnpm's sets kept by the dozen.** pnpm makes a set's files as clones or links of its store, so a dozen sets take little more room than one. The set's mark now says which manager made it; twelve of pnpm's are kept, three of any other's, as before. The warm-up stops after two sets of another manager, which would otherwise push each other out.
- **Modules built ahead.** A copy the warm-up starts asks its dev server once for every module the app's start reaches, pages loaded later included, eight at a time, for at most 30 s or 3000 modules (`buildAhead`). Vite builds a module the first time it is asked, so the first page opened in the copy doesn't wait for that.

## Dropped: shorter waits before a picture

The capture waits for the network to be quiet for 500 ms and the page to stand still for 300 ms, twice. Shorter waits (our own count of requests, 100 to 250 ms) were 20 to 40 % faster a page, but copied almost every page of the lab's app differently from the long waits: a loading bar along the top hides itself some time after the page loads, by an animation that changes nothing the waits can see, so a shorter wait copies it half way. Waiting for the page's own short timers didn't catch it either. The long waits stand.

## Dropped: comparing near what a person opened

With pictures off, after a comparison a person opened was answered, the changes just older and newer were compared in that journey, stopped by the next request. Measured with 5 s of reading between changes, it made opening slower: the work held the warm copies, stopping it as a copy started broke that copy, and the change a person opens next is often not the list's neighbour. Comparing ahead with pictures on already covers the newest changes.

## Already built: only the pages a change touches

A change opens only the pages its files reach by the scan's import graph (`byPage`), the pages it adds or removes, and those under a rule it changes. The dev server's module graph would say the same, later.
