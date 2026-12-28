# Change notes, judged on real apps

27 December 2026. [Spec](../specs/2026-12-26-change-notes-design.md). The code: `main` at c76909d.

## What was tried

28 tasks in 13 open-source web apps, chosen because their addresses are in none of the lists of earlier runs that are left (the lists of the ten logic sets are gone, so an overlap can't be ruled out): Next.js, SvelteKit, Nuxt, TanStack Start and plain Vite, four of them monorepos. Each app was put at the commit before a real change, with the block `init` writes for the coding agent, and Claude Code was asked for that change in a person's words. Nothing was said of notes. 24 tasks change what the app does or shows, 4 don't (a component pulled out, a hook renamed, constants moved, comments). Sonnet 5.6 did all 28, Haiku 5.5 did 14 of them: 42 sessions, 36 of which should leave a note.

Six readers (agents) had six changes each, never both models' answers to one task. A reader first listed what the change did, from the diff alone with the note taken out. Only then did they get the lines, those of the rules alone and those with the note, pooled, shuffled and with no source named, and called each right, vague, noise or wrong. A rule's line and an agent's sentence don't read alike, so a reader could guess which was which.

## Whether a note is written

| | Should have one | Had one |
|---|---|---|
| Sonnet | 24 | 23 |
| Haiku | 12 | 11 |
| Changes nobody would notice | 0 of 6 | 0 |

Both misses are one task, in a monorepo. `init` puts the block in the app's own folder, and Claude Code reads that file only once it opens something there. This change was all in the server's package beside it. Two other sessions changed only a shared package and did leave a note, having looked into the app's folder on the way.

## What the lines are worth

| Lines | All | Right | Vague | Noise | Wrong |
|---|---|---|---|---|---|
| The rules alone | 35 | 11% | 49% | 20% | 20% |
| The rules with the notes | 116 | 78% | 9% | 4% | 9% |
| Of these, the notes' own | 90 | 96% | 0 | 0 | 4% (4) |

| What matters | All | Said by the rules alone | Said with the notes |
|---|---|---|---|
| Logic | 71 | 6% | 70% |
| Visual | 33 | not theirs to say | 91% |

- **The rules' 6% is not the 39% of the [last run](2026-12-26-logic-changes-on-real-commits.md).** These changes were asked for one at a time, and most are small and inside a page. Only the two rows of one table can be held against each other.
- **For visual changes the rules are no measure here.** Those are found by the browser, which was not run on these.
- **Haiku's notes were no worse:** none of its 29 lines was wrong, against 4 of Sonnet's 61. The numbers are too small to call it better.
- **Seven of the eleven wrong lines left are the rules' own.** Two say that a delete button “can no longer” delete or ask first, where it now asks in the page instead of in the browser's box.

## Where a note is wrong

I read all four against the code.

- **Two say what the agent meant, of code that doesn't do it.** A function is called and never imported, so the request fails; a colour is used that the app's theme doesn't have, so nothing is drawn. The browser would show the second. Nothing in the garden would show the first.
- **One is likely the same:** a link given an address in a form its component probably takes for a page of the app. That rests on the reader's knowledge of the library and wasn't run.
- **One has the old state wrong.** It repeats what the person had said of it (“stays until I reload”), which was not quite so.

No line made something up about code that isn't there.

## What the notes leave out

24 of the 104 things that matter had no right line. Three are the task with no note. Most of the others are what the agent didn't know it had done: a shortcut that gets past the check on the button, a setting that used to be hidden whole and now shows in part, an older account that can no longer be reached. A note is the agent's account of its own work, so it can't be relied on for these, and no wording of the block will change that. (Tried since: [some wording does](2026-12-28-change-notes-reread.md), for side effects, not for bugs.)

Two were in a note, and the garden left the line out:

- the file was given from the app's folder, as `../../packages/api/…`, which isn't followed;
- the code named was beside the change, not in it. That is the check working, though the line was right.

One app has its language in front of every address (`/:locale/app`). Notes that said `/app/calendar` were shown, but on no page.

## The steps

Three of 36 notes had them. At least five more changes needed a click or a key to be seen (a confirmation, a shortcut, a tooltip) and had none. Two of the three were in an app that needs no sign-in and were played there:

- **One worked.** The page looks the same as it opens. Filled in as the steps say, the new line was seen: “102 out of 150 selected airlines” added.
- **One stopped at a welcome dialog** that lies over the page on a first visit, which every visit of the garden's browser is. It was left out and nothing was said, as meant.

## What this doesn't tell

- **Only Claude Code.** Lovable, Bolt, Replit, Cursor and Codex were not tried.
- **One prompt a session.** In a long one an instruction read at the start may be forgotten. (Tried since: [it isn't](2026-12-27-change-notes-in-long-sessions.md).)
- **The agents could read and write files and nothing else.** They could not run the app, its types or its tests, so faults like the missing import are likelier here than in real work.
- **The person's own instructions were loaded too,** as they are for any Claude Code user.
- **One reader a change,** and a model of the same family as the agents'.

## What it led to

Built the same day, and tried on the same tasks. The table above is from before.

- **At the top of a monorepo, a line leads to the app's block.** The task that had no note was asked again, twice of each model: four notes of four, their lines all kept. Two refactors in monorepos, asked of both models again, still had none.
- **`../` in a note's file is followed.** The line that was lost is shown.
- **A page is found behind a language.** The notes of the app with one are shown on their pages.

Of the other sessions' lines nothing changed. The new notes were read by the one who built this, not by a blind reader.

The rest holds: the notes are worth having on, and should go on being shown as the agent's word.
