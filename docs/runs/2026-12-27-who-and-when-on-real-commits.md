# For whom, and on what: held against real commits

27 December 2026. [Spec](../specs/2026-12-26-change-lines-design.md), step 1. How it is done: [development](../development.md#tests).

## What was tried

The engine read commits of open-source web apps with and without the new conditions. Each condition it said ("for signed-in people", "on pressing “Save”") was given to a reader (an agent) as a claim, with the file as it was and is. Mixed in were claims made false on purpose, half as many, and the reader was told only that some are false.

It was written on 518 commits of 13 other apps, then read in four groups. The first two were read once each, and what was wrong in them was mended before the next. The last two were read after that mending; the third lacks one later edit, to tables of plans, that none of its lines touch.

| Group | Commits | Lines | With a condition | Right: for whom | Right: on what | False ones caught |
|---|---|---|---|---|---|---|
| 1, apps not used before | 461 | 817 | 22 | 7 of 7 | 14 of 15 | 11 of 11 |
| 2, apps not used before | 540 | 564 | 19 | 9 of 9 | 8 of 10 | 9 of 10 |
| 3, apps not used before | 748 | 804 | 7 | 4 of 4 | 3 of 3 | 4 of 4 |
| 4, other commits of the apps of 1 and 2 | 785 | 1,057 | 33 | 17 of 17 | 16 of 16 | 17 of 17 |

(The false one not caught, in the second group, happened to be true.)

## What it shows

- **What it says is right.** 78 of 81 as first read, and 40 of 40 since the mending. The limit was 19 in 20. Those 40 are mostly the fourth group, whose commits were new but whose apps were not: of apps never used before, the engine as it is now has only 7.
- **It says it seldom: about one line in forty.** Most lines are of code that asks nothing, asks in a helper or in the code that calls it, or is a part of a page.
- **Roles and plans beside the changed value are rare.** About one file in a hundred of the 13 apps has one, and no line in the four groups was for people on a plan or for admins: they were for signed-in or signed-out people, or a record's owner. So “for people on Free”, the example the step was drawn up with, works in the tests and hasn't been met in a real commit.
- **No line is worse for it.** Over 539 commits the engine without conditions and the one with them say the same lines, apart from the conditions.
- **It costs no time that can be measured:** 36 commits read in 7.8 s before and 7.6 s after, the best of two runs in turn.

## What was wrong, and mended

- “On pressing it”, of a button with no words, on a part that had others. Only a named button is said now.
- A trigger that wasn't the only one: a second button that did the same, and an effect that ran again whenever somebody picked a theme. It is said only where nothing else on the part does it.
- “For signed-out people: can no longer stop with “Unauthorized””. True, and no news. It isn't said of a refusal.

## Close calls

Several of the “signed-in people” that were judged right also ask for more, such as being in the team. The line is true, and leaves that out.
