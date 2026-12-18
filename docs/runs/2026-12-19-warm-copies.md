# 2026-12-19: warm copies on the lab's app

The lab's app: a Vite app with 339 commits; a copy of it (APFS clone) pinned at one commit, so its installed packages are a few lockfile changes ahead of the versions compared. Load average 3 to 5 (other sessions were running). Times are from `scripts/bench-compare.mjs`, Visitor's journey, one page per change (pages A, B and C below), each change opened as a person opens it (`compare`).

## Before: a folder of its own for every version

| change | cold | again |
|---|---|---|
| 1 (page A) | 9.3 s | 0.0 s |
| 2 (page A) | 3.7 s | 0.0 s |
| 3 (page A) | 9.0 s | 0.0 s |
| 4 (page B) | 3.9 s | 0.0 s |

Where the time went, over 7 versions (side by side counts twice): its packages 11.5 s, starting its dev server 10.4 s, page standing still 7.6 s, network going quiet 5.6 s, opening 4.1 s, freezing the page 3.0 s, checking out its files 0.5 s, its first page 0.3 s.

## After: warm copies, started ahead

| change | cold | how |
|---|---|---|
| 1 (page A) | 8.2 s | two new copies: the packages differ from those started ahead |
| 2 (page A) | 3.0 s | switched |
| 3 (page A) | 9.1 s | other packages again: a new copy |
| 4 (page B) | 4.0 s | one side switched (2.7 s), one a new copy with packages already installed (3.7 s) |
| 5 (page C) | 4.4 s | as 4 |
| 6 (page C) | 2.9 s | switched |

A switched version: switching its files 0.07–0.12 s, the dev server seeing them 0.03–0.12 s, its page 2.4–2.5 s. A new copy: its packages 2.5–2.8 s (a set installed from the package manager's store), its dev server 1.6–1.7 s, its page 3.0–3.6 s (the first page after a start builds more).

## What this says

- Starting the dev server once and switching versions in it takes the dev server and the packages out of a comparison: 2.7–2.9 s a change, from 3.7–4.0 s.
- This app changes its lockfile often, so neighbouring changes often need other packages, and a new copy then costs as much as before. An app whose lockfile changes rarely would mostly switch.
- What is left of a switched change is the capture's waits, about 2.3 s a page. They keep a picture the same from run to run, and were not shortened.
- The newest commit of this copy names a package manager version that can't be fetched, so its packages can't be installed and it can't be opened with or without warm copies. The warm-up goes on to the next change that can be opened.
- Behaviour comparisons on a 339-commit repository took 0.4 s for three examples on two versions.
