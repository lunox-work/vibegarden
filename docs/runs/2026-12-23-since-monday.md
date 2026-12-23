# Since Monday, timed directly (2026-12-23)

Monday morning's code (2176637, 21 December) against the released 0.6.11 (a7605d1), in turn, three rounds each after one that isn't counted, at loads of 3 to 7. Before this the gain was joined from two separate timings, as about 40%.

2176637 has no `src/change-days.mjs`, which the bench loads to pick a day's changes: a copy of today's was put beside it. Nothing in the timed code uses it.

| | Monday | 0.6.11 | |
|---|---|---|---|
| Made-up app, Visitor, 6 changes: all of it | 21.7 s (17.6–26.0) | 11.4 s (10.4–19.4) | not clear |
| first to show | 16.6 s (13.6–20.8) | 9.3 s (8.5–16.0) | not clear |
| Made-up app, Member, 6 changes: all of it | 19.2 s (18.9–21.4) | 11.2 s (10.5–11.2) | 42% less |
| first to show | 10.4 s (10.0–12.2) | 6.5 s (6.4–6.5) | 37% less |
| A real app, Visitor, newest 6 days: all of it | 117.5 s (109.9–184.7) | 62.1 s (60.4–90.4) | 47% less |
| first to show | 40.8 s (36.8–69.7) | 27.8 s (27.2–38.6) | not clear |
| second to show | 95.0 s (85.8–151.0) | 55.5 s (54.1–80.8) | 42% less |

Where it says "not clear", the middle run is a third to a half less, but the slowest run of 0.6.11 was slower than the fastest of Monday's.

Every change came to the same on the real app. On the made-up one 0.6.11 finds a change to a signed-in list that Monday's code called the same: the sample rows, as intended.

Not in it: [the first result sooner](2026-12-23-first-result-sooner.md), which came after 0.6.11.
