# 2026-12-23: old and new code in turn

The figures for [the faster before and after](2026-12-22-faster-before-after.md) came from one or two runs a side, on one app and on a machine whose load went from 4 to 68. `npm run bench` ([development](../development.md#tests)) runs the old code and the new in turn, three times each after one run that isn't counted, on a made-up app with a sign-in and on any app given. A difference is clear only where every run of one beats every run of the other. A Mac, loads of 2 to 5, nothing else heavy running.

**The same code against itself** (the made-up app, Member, 6 changes): 14.5 s and 14.5 s, no run more than 0.2 s from another, and nothing on any line called clear.

**The code before that work (`ee9e137`) against the code now:**

| | old | new | change | |
|---|---|---|---|---|
| Made-up app, Member, 6 changes: all | 17.8 s (17.6–17.9) | 15.1 s (14.5–15.2) | -15% | faster |
| first to show | 9.1 s (9.0–9.2) | 8.0 s (7.7–8.3) | -12% | faster |
| A real app, Visitor, newest 6 days: all | 101.4 s (96.9–104.5) | 75.1 s (70.7–84.6) | -26% | faster |
| first to show | 34.0 s (33.1–34.9) | 30.6 s (27.9–33.4) | -10% | not clear |
| second to show | 81.2 s (79.8–81.8) | 64.8 s (62.3–71.6) | -20% | faster |

- **The gain is smaller than was written the day before.** That note's most careful reading was a third less in all (81.9 → 52.6 s), and its best runs had the first change at 20 s, from 33 s. In turn it is a quarter less in all, and the first change isn't clearly sooner. The times themselves are longer than that day's best on both sides; why wasn't looked into.
- On the real app every run came to the same. On the made-up one the new code finds a change to a signed-in list that the old code called the same: the sample rows, as intended.

## A new tab is slow after a visit

On the made-up app "a new tab" is the largest phase, some 0.8 s a tab. The browser's own messages show what it waits for: a tab opened soon after the visit before it ended waits 0.7 s for a new page process of Chromium's to start. A tab opened alone takes 25 to 60 ms, and that wasn't made to happen outside the walk. The phase is longer with the new code on both apps (7.3 → 10.0 s, and 19.1 → 25.4 s, summed over tabs side by side). It grows fast with what else the machine does: in a short check at loads of 4 to 5, with other programs busy, a tab took about 3 s and tabs were most of the run. Not looked into further: whether a tab kept ready, or started while the version before is still being copied, would save it.

## Not done

Next.js and TanStack Start, npm, yarn and bun, and a real app behind a sign-in.
