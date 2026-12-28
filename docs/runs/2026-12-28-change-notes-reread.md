# Change notes, with the agent reading its change again

28 December 2026. [Spec](../specs/2026-12-26-change-notes-design.md). It follows the [run on real apps](2026-12-27-change-notes-on-real-apps.md), where a right line stood for 70% of the logic that matters. This asks what would get it further.

## Why the 24 were missed

In that run 24 of 104 things that matter had no right line:

| Cause | Missed | Since |
|---|---|---|
| Beyond what was asked, and not written down | 17 | this run |
| No note | 3 | mended the same day |
| In a note, and left out by the garden | 2 | one mended; the other names code beside the change, not in it |
| Said of what was asked, but untrue | 2 | open |

Of the 17, ten follow from the change as it was meant (an hour edited later now stays in the morning, pictures gone from a list), and seven are bugs it brought in (a shortcut that gets past the button's check). So seven in ten misses are side effects.

## What was tried

One addition to the block `init` writes, before the note's format: read the whole change again as someone who didn't write it; look at where else the code is used, at the other cases that go through it, and at what the old code did that the new doesn't; mend mistakes, and give what stays a line of its own.

Today's block and the new one had the same tasks and models, each session in a new copy of the app: the 28 tasks of the earlier run, and 14 new ones from commits of ten of the same apps, never used before. The new requests were written before any result was seen, and the wording was not changed after its first draft. Sonnet 5.6 did all 42 tasks and Haiku 5.5 21 of them: 126 sessions, 12 of them refactors. Agents could read and write files and see `git diff`.

A reader (Opus 5.6) had every version of one task together, with no word of which was which and the notes taken out. It listed what each changed, from the code. A new session then judged the lines, those of the rules and the notes pooled and shuffled. I checked three of the bugs it reported against the code, and all three were there.

## What came of it

Logic that matters and has a right line:

| Tasks | Sessions each | Today's block | Read again | Difference (95%) |
|---|---|---|---|---|
| Pilot: 7, picked for their misses | 14 | 26 of 47 (55%) | 35 of 47 (74%) | +19 (+5 to +33) |
| The other 17 of the earlier run | 22 | 33 of 47 (70%) | 32 of 51 (63%) | −7 (−24 to +10) |
| **14 never used before** | 21 | 51 of 73 (70%) | 59 of 71 (83%) | **+13 (+3 to +24)** |
| All | 57 | 110 of 167 (66%) | 126 of 169 (75%) | +9 (+1 to +17) |

What the gain is made of, over all:

| | Today's block | Read again |
|---|---|---|
| Asked for | 90% | 91% |
| Beyond it, as meant | 27 of 54 (50%) | 41 of 54 (76%) |
| Beyond it, a bug | 0 of 21 | 1 of 23 |
| Lesser things, logic and looks | 34% | 48% |

- **It finds side effects, not bugs.** An agent that doesn't see its own bug doesn't see it the second time either. Nor did it mend more of them: the readers counted 40 bugs with today's block and 37 with the new one.
- **Both models gain nine points.** Sonnet goes from 73% to 82%, Haiku from 52% to 61%.

What it costs:

| | Today's block | Read again |
|---|---|---|
| The notes' lines | 201 | 238 |
| Right | 97% | 95% |
| Noise | 1% (2) | 3% (8) |
| Wrong | 1% (3) | 1% (3) |
| Time a session | 69 s | 79 s (+14%) |
| Cost a session | $0.23 | $0.26 (+15%) |
| Tokens written | 11,300 | 12,700 (+12%) |
| Tokens read, most from the cache | 432,000 | 517,000 (+20%) |
| Refactors with a note | 0 of 6 | 0 of 6 |

All eight noise lines are Haiku's (11% of its lines). Five of them say that something stayed as it was.

One Haiku session of each block wrote no note. It is the monorepo task that had none in the earlier run. The line at the repository's top did its work, both opened the block, and then didn't do as it says.

## What a second AI reading would add

43 of the 169 are still missed: 22 are bugs, 13 other side effects, 8 what was asked for. So it was estimated, and nothing was built: a new session got the request, the finished change, the code and the note, and was asked what the note doesn't tell. It read the 21 held-out changes made with the new block, and its lines were judged as the others were.

| | Logic that matters | Of it, bugs | Its own lines | Each change |
|---|---|---|---|---|
| The note alone, read again | 59 of 71 (83%) | 1 of 9 | | |
| And a second reading by Sonnet | 66 of 71 (93%) | 5 of 9 | 33: 30 right, 1 noise, 2 wrong | 30 s, $0.20 |
| Or by Haiku | 65 of 71 (92%) | 6 of 9 | 60: 39 right, 9 noise, 12 wrong | 58 s, $0.02 |

Haiku finds as much, but one in five of its lines is wrong, against one in a hundred of the notes'.

This would find most of what is left, bugs above all, for about half of what a Sonnet session here cost ($0.38). It needs a model of Vibegarden's own to ask, or the person's agent to start one, and Vibegarden uses no AI itself. That is a decision for its owner.

## What this doesn't tell

- **The size of the gain is uncertain.** The three sets differ (+19, −7, +13), and the interval over all runs from 1 to 17 points.
- **66% here is not the 70% of the earlier run.** These readers knew the request, had all versions side by side and listed more side effects. Only the columns of one table can be held against each other.
- **The new tasks are new, their apps are not.**
- **One reader a task,** and a model of the same family as the agents'. The second reading was judged against that reader's list, and on 21 changes.
- **Only Claude Code, one request a session,** and the agents could not run the app, its types or its tests, so bugs are likelier here than in real work.
- **The block is 665 characters longer.** Whether an app builder with a cap on its instructions minds was not tried.
