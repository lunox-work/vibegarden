# 2026-12-20: first pages first, on the lab's app

Design: [first pages first](../specs/2026-12-20-first-pages-first-design.md). Each run is `npm run fresh -- --warm`: the lab's app set up from zero as a newcomer would, timed from its own dev server starting, then started again on what it kept. The baseline is `main` at `63ace26`, run straight after on the same machine (load 2 to 3 for both).

## A newcomer's first run

| | `main` | first pages first, whole windows to the end | first pages first, built |
|---|---|---|---|
| tree drawn | 3.2 s | 2.7 s | 2.7 s |
| first change listed | 37.8 s | 36.3 s | 36.0 s |
| first before and after | 99.1 s | 167.0 s | **86.8 s** |
| ten changes showing | 497.4 s | 391.1 s | **374.2 s** |
| changes answered by then | 32 | 30 | 28 |
| pages compared by then | 137 | 75 | 81 |
| started again: ten changes showing | 30.4 s | 32.6 s | 32.8 s |

Every page both runs compared came to the same state (81 of 81 against an earlier `main` run of the same code, none different). The only changes `main` compared and this did not are the four that only reformat code (a class sort, a removed comment, two lint comments). Every page of those was the same.

## Where the time went

| Per window of 20 changes | `main` | built |
|---|---|---|
| planning (git and the module graph) | 6–14 s, 66 s in all | 2–5 s, 27 s in all |
| walking (versions opened, pages compared) | 32–165 s | 29–95 s |

- **Planning at once** saved about 40 s over six windows.
- **The rest of a change's pages kept** saved most of the walk. The slowest window had changes with 7 to 22 pages whose first four were the same; their rest is now compared after the tenth.
- **Formatting only:** 4 of 40 changes in this history, about 30 s.
- **The first before and after** in this history is on a change's fifth page or later. With the rest kept from the first window, it came at 167 s. Windows are now compared whole until the list has a before and after, which brought it to 87 s.

## Still short

Ten changes in 374 s, against an aim of 240 s, and the first before and after in 87 s, against 60 s. The walk opens one version at a time; a second walker was measured and dropped in [walk the history](2026-12-20-walk-history.md). What is left is mostly the changes that show nothing: 18 of the 28 answered here.

## Formatting only, on the whole history

Of the lab app's 340 commits, 8 read as formatting only. By their titles: two sort classes, five add or remove comments (two of them lint comments), and one reflows code. Three were read line by line (a class sort of 21 files, the lint comments, the reflow), and the four the baseline compared came out the same on every page. A commit whose title says it only formats is not among them: its formatter also ran two classes together into one word, which is a change a page can show.
