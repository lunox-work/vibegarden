# What was asked, held against what was found

27 December 2026. [Spec](../specs/2026-12-26-change-lines-design.md#b-as-built), step 2B. The code: 5ffe9a8 with step 2B on it.

## What was tried

**The agents.** The 28 tasks in 13 open-source web apps of [the run on change notes](2026-12-27-change-notes-on-real-apps.md): each app at the commit before a real change, with the block `init` writes, and Claude Code asked for that change in a person's words. Nothing was said of notes or requests. Sonnet 5.6 did all 28, Haiku 5.5 did 14: 42 sessions, of which 36 should leave a note. They were run three times, each with another wording of the block. The first wording was dropped early: requests came out as “new” and no more. The figures are of the second and the third, which is the one in the code.

**The code.** Each request was held against the change by the code alone. The apps were not run, so no page was opened, and no line could be “Seen on the page”.

**The pages.** 134 pairs of saved pages with a known change between them. Two agents who didn't see the matcher wrote requests for them, some met and some not. Half the pairs were used to work on it. The other half was scored once, before anything more was changed.

**The readers.** Two agents judged, for each prompt, whether the lines leave out or change something the person asked for.

## Whether the agents write it

| | Second wording | Third |
|---|---|---|
| Sessions that should leave a note, and did | 34 of 36 | 34 of 36 |
| Of these, with what was asked | 34 | 34 |
| Changes nobody would notice, with either | 0 of 6 | 0 of 6 |

Both misses are the monorepo task that was missed in the run before, for the same reason.

## Whether it says what was asked

| Prompts with something left out or changed | Second wording | Third |
|---|---|---|
| The lines without their page | 4 of 34 | 5 of 34 |
| The lines with their page | 1 of 34 | 1 of 34 |

Both readers found the same ones each time. The limit was 1 in 10.

- **The first row is a fault in what the readers were given, and it showed one in the garden.** Their list had left out the page, so “SMTP password: hidden” didn't say that this was about the audit log. The open card left it out as well. It now names the page: “Audit log · SMTP password: hidden”.
- **The third wording is no better than the second.** It was written for what the first row showed, and tried on the same prompts.
- The second row was read by two new readers, both wordings mixed and unnamed. What is left: a duration of “0” that doesn't say it is when the timer is stopped, and a search box put “above the table”, which nobody had asked for.

## What the garden can say of it, by the code alone

| | Second wording | Third |
|---|---|---|
| Lines | 87 | 85 |
| **In the code** | 6 | 4 |
| **Your agent says so** | 76 | 75 |
| **Couldn't be checked** | 5 | 6 |
| **Now …, not …** and **Asked to stay** | 0 | 0 |

- **It seldom speaks: nearly nine lines in ten rest on the agent's word.** The engine never had a line of its own on the code the agent pointed at. All ten claims rest on the value or the words standing in the code that was added.
- **All ten are right,** by my own reading, which is not blind. Ten are too few to show that fewer than 1 in 50 would be wrong.
- One claim more was wrong in part, and led to a stricter check: “3 to 10, 5 by default” was held to be in a list of the numbers from 3 to 10, which says nothing of the default. That check cost two right claims of the second wording.

## What it can say of a page

| Pairs | Seen on the page | Wrong | Now …, not … | Wrong |
|---|---|---|---|---|
| Worked on | 27 | 0 | 8 | 0 |
| Scored once | 43 | 1 | 15 | 0 |

The one that was wrong (2.3%, where the limit is 2%) took a request for one part to be met by a like-named one. It is mended, and the half it came from is no longer unseen. About 3 in 10 of the requests that were met are seen. The rest couldn't be checked.

## One whole run

Two edits pinned on the home page of one of the apps (SvelteKit) and a line typed under them, sent from the garden to an open Claude Code session: a heading to 28 px, a button's words, and a slider's highest value in cm, “and leave the inch one as it is”. The session was driven by a script, so the hook was told that a person was there. Everything else ran as it does for a person.

| Asked | Said |
|---|---|
| The heading, 28 px | **Seen on the page**: Title larger, 24 → 28 px |
| The button, “Read size” | **Seen on the page**: “Parse” → “Read size” |
| The slider in cm, up to 10 | **In the code**: `max: 10,` |
| The slider in inches, stays | **Couldn't be checked** |

Both pinned edits stood over the page with the same lines under them. That took two mends, of faults older than these steps:

- **A turn the garden starts has no checkpoint of its own in Claude Code.** What it changed went to the last prompt typed, and the one that was sent said that no copy was kept.
- **Claude Code writes an edit's lines with spaces for tabs,** so in an app indented with tabs they fit no file.

Until then all four said **Couldn't be checked**, two of them “its page didn't open”, which wasn't so. A change that can't be opened at all no longer says that.

## What this doesn't show

- **How often each is said with the pages opened.** The two halves were measured apart, and [one whole run](#one-whole-run) is no measure.
- **Asked to stay** was never said in the sessions. Only the tests cover it.
- Agents other than Claude Code weren't tried.
