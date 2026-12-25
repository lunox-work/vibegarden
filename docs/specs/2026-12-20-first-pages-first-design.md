# First pages first

Status: built 20 December 2026, released in 0.6.10. Measured in [the run note](../runs/2026-12-20-first-pages-first.md): on the lab's app from zero, ten changes showing in 374 s where `main` took 497 s, and the first before and after in 87 s where it took 99 s, with every page compared to the same state. Short of the aims of 240 s and 60 s.

Since then (23 December 2026, later): the changes compared beforehand are the five shown, one after another, so there is no window to fill and no `SHOWN` to reach ([five stops](2026-12-23-five-stops-design.md)). The order inside a change stands.

## Why

`npm run fresh` on the lab's app from zero, on `main` after the fixes of 20 December, lists its first change at 37 s, shows its first before and after at 99 s and has ten changes showing at 500 s. The aims are 60 s and 240 s.

The walk compares 20 changes at a time, one window after the next, until ten show something. In that run it went through six windows (120 commits) and compared 40 changes, of which 12 showed something. Read from the run's events:

| | Time |
|---|---|
| Planning six windows, one change and journey after another (`itemOf`) | 66 s (13, 10, 6, 9, 14, 14) |
| Walking them | 425 s (75, 73, 32, 54, 151, 39 until the tenth) |

Of the 28 changes that showed nothing, ten had more than four pages. Their first four came out the same, and then the rest of their pages were compared before the next window: 48 pages, each in a second visit to versions already visited once. The slowest window (151 s) held four of them, one with 22 pages.

Two of the 40 changes only reformatted code: one sorted Tailwind classes (2 pages), one removed a comment (9 pages). A third, whose title says it only formats, is not one of them: the formatter also ran two classes together into one word, which is a change a page can show.

## What changes

1. **A window's changes are planned at once.** Planning a change reads git and the module graph, and no version is started. Up to four are planned at a time, in the same order as now. The walk starts when they all are, as now.
2. **The first pages of every change before the rest of any.** Once the list has a before and after, and while fewer than `SHOWN` changes show something, each window compares only the first `FIRST_PAGES` of each change. Until the first before and after, windows are compared whole as now, so the first one isn't put off when it is past a change's first pages. A change whose first pages all came out the same keeps the rest for later, and stays planned, so the list draws it as a change still on its way. Once ten show something, or there is no further to go (`FURTHER`), one more pass compares the rest of every change that kept some, as now. What one of those shows then is listed in its place.
3. **A commit that only reformats code is not compared.** Its changed files are read from git at both commits, with no version started. It is formatting only when every file it changed that pages are drawn from (not `UNDRAWN`) is a code or style file on both sides, and the two read the same once these are set aside: spaces and line breaks, comments, semicolons, a comma before a closing bracket, the kind of quote, brackets round JSX or round an arrow function's one parameter, and the order of the classes in a list of them (a string or `@apply` whose words all read as classes). Anything else, any other kind of file, a file added or removed, or more than 200 files, and the commit is compared as now. Like a commit of tests or docs alone, it has nothing to show and leaves the list.

Nothing a person sees is new, and no words change. The Dev panel's debug lines say which commits were left as formatting only, and which changes kept the rest of their pages.

## Honest evidence

- A change whose rest is kept is not said to show nothing: it stays a change on its way until its rest is compared, and a person who opens one of its pages has it compared then, as now.
- Formatting only is decided from the code's text, never from the commit's message, and errs towards comparing: a class list a formatter broke (two classes run together) is a change.
- Known limit: JSX drops a line break between text and a tag where a space stays a space, so a commit that changes only that is read as formatting. Formatters add `{" "}` there, which counts as a change.

## Measure

`npm run fresh -- --warm` on the lab's app, against `main` the same way, back to back, with the compared states of every change and page the same. Each of 1–3 is kept only where its own run shows a gain, and the numbers go under Built.

## Files

- `src/visual-history.mjs`: planning at once in `aheadAll`, the first pages first (`firstOnly`, `owed`) in `aheadAll` and `prefetch`, and the formatting check where a window's changes are picked.
- `src/change-formatting.mjs`: new, whether a commit only reformats code.
- `src/change-code.mjs`: `textsAt` exported.
- Tests: `test/change-formatting.test.mjs` (new), `test/change-index.test.mjs`.

## Built

All three are kept. Measured together and apart by their windows' own lines (see the run note): planning at once about 40 s, formatting only about 30 s, the rest kept most of the remaining 50 s. Kept from the first window, the rest put the first before and after off to 167 s in this history, whose first is on a change's fifth page; so windows are compared whole until the list has one (point 2).
