# This branch, as one change

Status: built, 1 January 2027. Not for the release of 4 January.

Adds to [five stops](2026-12-23-five-stops-design.md) and [logic for all](2027-01-01-logic-for-all-design.md).

## Why

A developer reviews a branch or a pull request, not a commit. What matters is what it does to the app in the end: a label renamed three times on the way is one new label, and something put in and taken out again is nothing. Changes shows single changes only.

## What a person sees

On any branch but the repository's main one, a card stands at the foot of Changes, under **Live**: **This branch**, its name, and "7 commits". It is a change like the others: every page before and after, side by side, and its logic. Before is where the branch left main; after is its last commit.

- It comes by itself, and there is nothing to press or set.
- It says **Building** until it has been looked at, and is compared right after the latest change, before the other four.
- A new commit brings it up to date in its place. So does main merged into the branch: what came from main isn't the branch's.
- What isn't committed yet isn't in it. That has its own card, as now.
- It has no tree and no place on the line under the tree: the tree as the branch left it is Live.

No card:

- on the main branch, or with no branch checked out;
- for a branch of one commit, which is the latest change, or of more than 200, which is no longer one piece of work;
- where its commits undo each other and nothing differs;
- beside an open page, in a list filtered by behaviour, or in a saved file.

## How

- **Which branch** (`branchOf` in `src/changes.mjs`). Main is what `origin/HEAD` names where that is still there, else `main` or `master`, and none of these gets a card itself. It is taken as `origin` or `upstream` has it, whichever the branch is fewest commits ahead of (a fork's may be behind), as a pull request would. The local one counts only where neither has one, since it may hold commits not pushed yet. Nothing is fetched. A garden that is running reads it again when main moves (`mainsPrint`).
- **The change.** `{ id: "branch:<name>", kind: "branch", recipe: { commit: HEAD, parent: merge-base } }`, with the files of `git diff` between the two and their pages, as a commit has them. `comparisonVersions` takes it as it is. It goes beside the history's list (`history.branch`), never in it, so no pick, page history or count changes.
- **The order** (`src/host/stops.mjs`). It is built like a stop, and is none: no tree, never fixed, never given away. A new commit or another branch ends a comparison of the old one under way, so the latest change never waits for it. In a builder's preview it is compared as the five are. `list()` gains `branch: { row, state }`.
- **The viewer.** `changesHeld.branch`, drawn after the last card.
- **The agent's notes** that differ between the two go with it, as the branch has them now: none that came with main, or that is gone again. A line stands where the code it names is in the branch as a whole.

## Cost

One comparison more at the start and after each commit: two versions of the app, of which the newer is the latest change's too.

## Checks

- `test/changes.test.mjs`: on real repositories, which commit it is measured from with main behind, ahead, merged in, not pushed or named wrongly by `origin/HEAD`; whose notes it has; no card for main, one commit, no branch, or nothing left.
- `test/stops.test.mjs`: after the latest and before the other four; again on a new commit, also one made while it is compared; no tree; the five are still fixed; with pictures off.
- `test/change-index.test.mjs`: one that only reformatted code is compared once a commit does more.
- `test/changes-view.test.mjs`: the card, its states, its before and after, and back to the tree when the branch goes.
- By eye at 1440 and 390 px on a small app, with its before and after open. There a branch of 16 commits was ready 9 s after a commit made while it was compared.
- Not tried: whether a coding agent follows the note's step for a pull request.

## Not here

- Another base than main, or a pull request by its number.
- A GitHub Action or a comment on the pull request.
