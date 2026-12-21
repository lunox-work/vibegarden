# 2026-12-21: bench arm A, the data requests answered from a recording

An experiment on [the day grain](2026-12-21-day-grain.md), not built into the garden. Idea (from how a visual-regression service replays recorded sessions): record the answers to a page's data requests once, as today's version asks, and answer every older version's data requests from that file, never from the backend, so a version is compared as its code draws today's data. `scripts/net-tape.mjs` is the tape and `scripts/bench-compare.mjs --net tally|record|replay --net-file <file>` runs it (`net.tape` in `src/change-capture.mjs` is the one place the capture reads it, and nothing sets it but a bench). A request is kept by method, host where it isn't the app's own, normalised path (numbers, UUIDs and long ids are `{id}`), the names of its query and a GraphQL operation's name. The Nth ask of one key gets the Nth recorded answer, the last again beyond that. One with no answer is failed, so the side is partial and a change that rests on it isn't compared, as a page whose data didn't load isn't. Load averages 13 to 25 throughout, from other sessions.

## The lab's app has no data requests

Tallied over every version the 6-day per-day window opens, 59 sides and 21 pages at today's version: **0 data requests**. Its pages draw sample data in the browser. The recording has nothing to answer, so on this app the arm changes nothing: the same sides, states and time as [the day-grain run](2026-12-21-day-grain.md), and the five pages and four pages that note names are untouched. Of the apps tried for more commits a day, none had both a visitor-visible backend and history, so the mechanism is tried on a made-up one below.

## A made-up backend, to try the mechanism (synthetic)

`scripts/net-fixture.mjs` adds 8 commits on 3 days to a copy of the lab's app, whose 404 page asks a stub backend on this machine; every answer of the stub carries a counter, as data that moves on. The first day's page asks `/items`, the second adds `/items/7`, the third asks `/legacy` and then `/stats` in its place. Today's version asks `/items`, `/items/7` and `/stats`. Nothing in this is a measurement of a real app: it says what the recording does when versions ask what today's doesn't, and what drift costs without it.

| | per commit, as now | per commit, from the recording | per day, as now | per day, from the recording |
|---|---|---|---|---|
| changes compared | 8 | 8 | 3 | 3 |
| changes showing the page | 8 | 6 | 3 | 3 |
| versions opened | 9 | 10 | 4 | 4 |
| sides kept | 16 | 12 | 6 | 6 |
| data requests asked, answered from the recording | 34, none | 52, 44 | 12, none | 12, 12 |
| asked and not in the recording | – | 8, all `GET /api/legacy` | – | 0 |
| sides partial | 0 | 4 | 0 | 0 |
| page standing still and network going quiet, summed | 18 s | 24 s | 8 s | 8 s |
| a second run: sides copied the same as the first | 1 of 16 | 12 of 12 | – | 6 of 6 |
| a second run: states that differ | 0 | 0 | – | 0 |

- **Drift is what it takes away.** Without the recording two runs of one version gave a different page 15 times in 16, since the stub's counter was in the page; from the recording 12 of 12 and 6 of 6 sides came out as before. This is what a backend whose data moves would do to an old version compared twice, or a before opened a moment before its after. A real app's data would move less, or more.
- **A version that asks what today doesn't loses its comparison.** The commit that asked `/legacy` is a version no recording of today can answer: its page is partial, and the two changes either side of it (4 sides) are not compared and show nothing, where they showed the page before. That is a regression for those changes: 6 of 8 showing against 8 of 8, and the card would say why. Per commit a removed endpoint is a gap; no change that exists only in today's code can be shown whole from one recording.
- **The day escapes it here, for the day's sake.** The version that asked `/legacy` stood in the middle of a day, so the day's before and after never opened it, and nothing was unmatched. That holds only where the day's own two ends ask what today asks: a day that begins on a removed endpoint is as lost as the commit.
- **Time didn't change.** The waits before a picture are the same whatever answers; the stub answers at once, and a backend that is slow or far, or an old version that asked one that has gone, is what a recording would save, not tried. The 6 seconds more in the per-commit column are the load (13 to 20 while it ran), not the recording.
- **The same GET asked twice and answered differently:** the page asks each of its three requests twice in the record run (likely React's strict mode running its effect twice; not checked), and the stub answered each differently, 22 keys over the per-commit sides and 6 over the day's. A match by order, as made here, gives each ask its own answer; a match by method and path alone would give the first answer to both and copy a page that never was. Counted, so the next step is the one made.
- **A POST that reads** (a Supabase `rpc`, a GraphQL query) isn't recorded without the person's `settings.reads`, and can't be: the recording opens each page with its network as it is, and a POST that isn't named as a read is dropped there as everywhere ([`guard`](../../src/guard.mjs)), so it would never be seen. Where it is named, it is a data request here and is answered from the recording. A page of that kind shows its list on both sides only where `settings.reads` names it. Not tried, since the stub has none.

## What this says, and what it didn't test

**Arm A is an improvement where an app has a backend whose data moves, and a regression for changes whose versions ask what today's version no longer does.** On the lab's app it is a no-op. It is cheap to build (about 90 lines, one hook in the capture) and not worth building into the garden from this: a side answered from a recording is that version's code with today's data and would need its own words ("drawn with today's data") so nothing from it is shown as observed. It did not test a real backend, a Supabase or GraphQL client, server components or any request an app's server makes, a page whose first request depends on the answer to another, sign-in, or whether such an app's comparisons come out the same as the ones from its own backend.
