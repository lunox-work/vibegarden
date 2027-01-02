# Logic for every change

Status: built 1 January 2027, not released.

Since then (2 January 2027): a change with logic is in no gap any more. It stands in the list as a card that opens to all its lines, with a button that looks for visual changes, and the gaps are parted round it ([logic cards](2027-01-02-logic-cards-design.md)). What is said below of a gap's row and lines, `who`, `whoLeft` and "There is nothing to press" is as it was first built.

Adds to [build between](2026-12-30-build-between-design.md). Before and after stays with the five and those a person asks for, since each takes a version of the app. What a change did to the app's logic is read from git alone, in milliseconds, so it need not wait for that.

## Why

Developers who let an agent write the code don't read every commit. The five are picked by their place in the history, so a commit called "Tidy up" that took a role check out most often stood in a gap, where only its title was shown.

## What a person sees

- A gap's row says how many of its changes have logic: "12 changes between · 3 changed logic".
- A change to **who gets in** stands under the folded row: "Who gets in, read from the code:", then "User role checked: admin → none". Three at most, the newest, then "and 2 more".
- An open gap's lines say their logic too: three each, those of who gets in first, then "and 2 more".
- With any logic the hint ends "Logic is read from the code: some is missed, and a line can be wrong."
- **Nothing is said where nothing was found.** The reader misses more than half of the logic changes that matter ([known issues](../known-issues.md)), so neither a gap nor a line ever says that no logic changed.
- A garden that takes no pictures has the rules of its listed changes as well. They used to come with a comparison, which it never makes.

There is nothing to press and nothing to set.

## How

- `logicOf(entry)` in `src/visual-history.mjs` reads one change with the same reader, and the same kept answers, as its card (`src/change-code.mjs`). It leaves out the coding agent's own lines, which the card shows as the agent's word, and statements that weren't read. What it gives has no code and no file.
- `src/change-who.mjs` marks the lines of who gets in, by the words the readers write: a sign-in, a role, a permission, or whom something lets in or is shown to, that was one thing before and is another now; a route that refuses somebody where it didn't, or no longer does; a policy, a grant, or a table's access rules. Not those of a table made in the same change: nobody had got in before.
- `readLogic` in `src/host/stops.mjs` starts once the five are fixed. It reads one change at a time, the newest first, and waits while one of the listed changes is being built. A gap says what was found once all of it is read, so a count never grows under the person's eyes. One that couldn't be read is tried three times, and one that holds something else now (a prompt that gained edits) is read again.
- `gaps` in the list gain `logic`, `who` and `whoLeft`, and a gap's rows `logic` and `logicLeft`. An open gap asks for its rows again when its number changes, and takes them into the row on screen, so that a click or the keyboard's place isn't lost.

## Cost

Every change of four real apps read from git, on a busy machine, two to four at once: 182 to 303 changes took 3 to 16 s each, a median of 10 to 29 ms a change and 1.9 s for the slowest. Kept answers are read again at the next start. Of 984 changes 327 had a line, 845 lines in all, and 11 of those, in 8 changes, were of who gets in: rare enough to stand in the open. One commit, called "Debug the cron apis", had taken the sign-in check off two endpoints.

## Checks

- `test/stops.test.mjs`: nothing is read while the five are made; the newest first and each once; one that can't be read claims nothing; one built leaves its gap's count.
- `test/change-who.test.mjs`: which lines count as who gets in, on what the readers themselves write.
- `test/change-index.test.mjs`: a real commit's lines, who gets in first, with no code or file; the rules of a change nothing compares, also after a prompt gained edits.
- `test/changes-view.test.mjs`: the row, its lines and the folded lines, in a real browser, and an open gap that fills in.

## Not here

- Logic in an open page's own list for changes that aren't listed.
- A way to search or filter by it.
