# Fixed five, timed (2026-12-24)

[Fixed five](../specs/2026-12-24-fixed-five-design.md) compares every page of a listed change ahead, where the garden used to stop at the first few once one showed something. What that costs a newcomer's first run: `npm run fresh` on the lab's app (22 pages), `main` at `d382156` and the branch, on a Mac at loads of 15 to 28 with other work on it. One run each, so a direction and no more. Seconds from the app's dev server starting.

| ready at | main | branch | branch, Member with a demo login |
|---|---|---|---|
| Visitor's pictures | 14.8 | 22.3 | 48.7 |
| change 1 | 21.9 | 39.5 | 114.4 |
| change 2 | 78.4 | 92.3 | 178.8 |
| change 3 | 125.5 | 146.6 | 258.1 |
| change 4 | 167.3 | 224.9 | 362.5 |
| change 5 | 213.1 | 304.3 | 492.9 |
| pages compared | 12 | 15 | 30 |

- **Slower, as expected: all five at 304 s, from 213 s.** A regression in time, taken for pages that open at once. The fifth change has 7 pages; main compared 4 of them and left 3 for a click, the branch compared all 7. Part of the difference is the machine: Visitor's pictures, which nothing here touches, came 7.5 s later in the branch's run, and one set of packages took 43 s where main's slowest took 23 s.
- **The third column is another case, not a slower one.** In that run Member got a demo login and was compared too, in a copy of the app; in the other two Member was found to see what Visitor sees. Which of the two happens differed between runs of the same code, on main's as on the branch's. Not looked into here.
- **Started again on what it kept** (the third column's run): all five ready at 25.6 s, change 1 at 15.1 s. The same garden on main was ready in 1 to 4 s on a quieter machine ([five stops](2026-12-23-five-stops.md)); not measured again on main today, so whether the restart is slower isn't known.
- **Six pages of the fifth change have no before and after for Visitor** ("none"): its version doesn't open them. They are named without a button, where three of them were buttons that would have waited and then said so.

The app suite passed on all six apps. Not done: a run on a quiet machine, and three runs each in turn.
