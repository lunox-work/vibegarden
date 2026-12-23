# 2026-12-21: the day grain in the garden itself, grown from zero on the lab's app

Since then (23 December 2026): `VIBEGARDEN_DAYS` and the grain it turned on are gone from the garden, which makes [five changes](../specs/2026-12-23-five-stops-design.md) ready instead.

[The day grain](2026-12-21-day-grain.md) was measured by a bench. This is the same idea inside the garden, behind `VIBEGARDEN_DAYS=1` (off by default; no button, step or setting for the person): the list shows a day of more than one commit as one change, and the comparisons made beforehand open two versions for it, the app as the day's first commit found it and as its last left it. A day's only commit, and every prompt, stay as they were. `daysOf` in `src/change-days.mjs` does it once for each history; the list (`src/garden.mjs`), the comparisons' window (`src/host/core.mjs`) and the engine's lookup by id all read the history through it.

The lab's app, a real app with 339 commits over 76 days, Visitor's journey (Member is "same as Visitor"), a garden grown from an empty output folder on a copy of the app, each run 14 minutes from the start, one run each, machine load 8 to 13 from other sessions. Debug lines of the garden's own comparisons; "showing" is a change with a page that differs.

| | per commit (as before) | per day (`VIBEGARDEN_DAYS=1`) |
|---|---|---|
| entries in the list | 339 | 76 |
| compared with a page in 14 min | 40 | 31 |
| showing something | 10 | 15 |
| the 10th change showing, the list's SHOWN | at 740 s | at 512 s |
| the oldest change showing | August 2025 | April 2025 |
| pages compared | 114 | 153 |
| garden stopped for slowness | no | no |

- The first window of 20 took about 5 minutes with days; what differs is how far back the entries reach: the oldest change compared was August 2025 per commit and January 2025 per day.
- By 450 s the day garden showed 7 and the commit garden 9; by 600 s, 13 against 9. The commit garden went back in blocks of 20 (seven windows of 9 to 28 changes) until it had ten; the day garden needed three.
- The list serves the day entries (`/changes`: label "2026-12-04: 9 commits", the commits as id, label and time under `members`, no commit link). A day of dependency bumps alone stays in the list and says "nothing to compare" as its commits did.
- One run each on a shared machine: the 30 % is a direction, not a figure. What agrees with the bench of the same day: the day grain's gain is in reaching further back, not in a faster side.

Not seen: the viewer drawing a day entry (it draws it as a change with a label and pages; its commits are not listed under it); a day opened by a person, which goes by the same compare as a commit.
