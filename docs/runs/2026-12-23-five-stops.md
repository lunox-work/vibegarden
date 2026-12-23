# Five stops, timed (2026-12-23)

[Five stops](../specs/2026-12-23-five-stops-design.md) starts the latest change's before and after beside the tree's pictures, where the garden used to wait for Visitor's pictures first. Two questions: what that costs the pictures, and how long all five take.

Whole gardens (`vibegarden --live` beside the app's own dev server, from an empty output folder), old code (8863585) and new in turn, three rounds, on a Mac at loads of 3 to 5. Seconds from the garden's start: the median, with the fastest and slowest run.

| | before | after | |
|---|---|---|---|
| Real app, 26 pages: Visitor's pictures in | 8.5 (7.7–10.3) | 13.0 (9.6–13.1) | later, not clear |
| first before and after | 40.7 (39.0–43.9) | 30.4 (24.9–32.6) | sooner |
| Made-up app, 7 pages: Visitor's pictures in | 3.4 (3.3–3.4) | 4.2 (4.2–4.5) | later |
| first before and after | 19.7 (19.6–21.4) | 19.0 (18.5–29.3) | not clear |

The tree itself is drawn at 0.6 s either way. The made-up app's newest changes are on pages behind a sign-in, so its first before and after waits for Member's demo login whatever the order. Its slowest run was slow all through.

## One page at a time, tried and taken out

The spec's answer to later pictures was to open the latest change one page at a time, and ask its dev server for two modules at once in place of eight, until Visitor's pictures are in. Three rounds more, at loads of 3 to 6: on the real app the pictures were still 2.4 to 4.9 s later than the old code's in the same round, and on the made-up app still 0.8 to 0.9 s. The first before and after was still 8 to 13 s sooner on the real app. No clear difference, so it isn't in the code.

## All five

One run on the real app (143 changes counted), from zero, then the dev server and the garden started again on what it kept:

| ready at | from zero | started again |
|---|---|---|
| pictures | 9.7 s | 0.8 s |
| change 1 | 30.8 s | 1.0 s |
| change 2 | 54.7 s | 1.1 s |
| change 3 | 76.3 s | 1.2 s |
| change 4 | 306.4 s | 1.2 s |
| change 5 | 308.7 s, says why it can't be built | 4.4 s |

- **Change 4 took 230 s.** Its versions are old ones whose dev server serves each page as thousands of small files: 60 to 90 s for the tree's 22 pictures. Its pick and three neighbours then all looked the same before and after, each found out by opening it on both sides, 14 to 49 s each.
- **Eight picks in all looked the same.** Refactors and dependency bumps touch pages without changing them, and only a browser can tell.
- **Change 5 can't be built**: the installer here no longer reads that version's lockfile.

## Found on the way, and fixed

- A change whose version couldn't be opened, but might on another try, was taken for one that looks the same, and its neighbours were tried in its place.
- Building an old version of a large app ahead printed "Possible EventTarget memory leak" once for each request past 1,500. It was no leak; each request now has a signal of its own.
- Started from a monorepo's root, no change named a page: git names files from the root, the scan from the app's folder. With only changes that touch a page picked, **Changes** was empty there. The app suite's monorepo found it.

## Made faster, the same day

A newcomer's run, step by step: `npm run try -- --keep` (packed, installed into a fresh copy of the real app, 339 changes), with the garden's own log and what the viewer was sent, each with its time, and the CPU every two seconds. Seconds from the start of the app's dev server, one run each.

| ready at | before | after |
|---|---|---|
| change 1 | 51 s | 45 s |
| change 2 | 87 s | 109 s |
| change 3 | 118 s | 144 s |
| change 4 | 410 s | 184 s |
| change 5 | 415 s, couldn't be built | 207 s |

Changes 4 and 5 come far sooner, but **2 and 3 come some 25 s later**. They are other changes now: the first runs settled on the nearest neighbour that showed anything, one-line fixes here, and now it is the one that changed most, a refactor and a feature with more pages and packages of their own to install. With the nearest neighbour and the rest as it is now, they were ready at 80 and 111 s, and change 4 ended on one that shows nothing. All five now show something; before, change 4 showed nothing and 5 couldn't be built.

Six runs while this was worked on took 201 to 223 s in all, with change 1 at 34 to 45 s. Part of that is the machine: the live tree's pictures, which nothing here touches, were in at 11.8 s in the quickest and at 14.5 s in the one in the table.

What took the time, and what was done about it, in the order of what it saved:

- **An old version's pages took 15 s and more each, and a whole round of them was lost.** Its icon package names every icon in an `import()` of its own. Vite's dev server makes a file of each, and every page then asks for all of them: 5,850 requests a page, each looked at by the garden's guard. In the garden's own copy those are now left as they are (`src/change-vite.mjs`): 135 requests, and the version's 22 pictures in 6.7 to 8.7 s in place of 63.6 s.
- **Trees were drawn for picks that then gave their place away, and took the machine from the comparison beside them.** A stop is compared first, and its tree is drawn once it stays, in the copy of the app the comparison left running and beside the next stop's comparison. A page's whole history is no longer compared ahead, only what is clicked.
- **Picks that show nothing cost 15 to 50 s each**, and one stop went through three. A change that shows only under a pointer is passed over from its code alone, and a neighbour is chosen by how many elements, classes and words its code changed. On this history that number is 86 to 909 for the features and 0 to 14 for the fixes and refactors that turned out to show nothing. It is a guess, and a small one can still show: it only says which to open first.
- **The newest change was sometimes opened though its code had ruled it out**, 9 s lost: judged before the whole history was read, it had no neighbour to give its place to. It now waits for that.
- **Change 5 couldn't be installed**: today's pnpm refuses that version's lockfile. It is installed from `package.json`, as an out-of-step lockfile already was, and says its packages may differ.

Tried and taken out: installing the next stop's packages during a comparison. An install and the start of a version take turns, so a visit of 10 s took 35, and nothing was gained in all.

On disk after a run: 1.8 GB of old packages as `du` counts them. Not all of it is taken twice, since pnpm's files are clones of those in its own store: the whole folder and the copy of the app came to over 2 GB by `du`, and 1.3 GB came free when both were removed. Pictures, comparisons and trees are 9 MB.

Found on the way, and fixed: a table column with `max-width: 0` and a width in percent fell to nothing in a kept page, its text over the next; `border-spacing` was lost there too; a page that couldn't be opened yet said "No visible changes"; a date whose version can't be built left the line under the tree on that date; and on a busy machine the list could jump back to its foot as it scrolled to a date just clicked.

## Not done

- The packages of old versions are now most of the time left: some 60 s of installs in a run, one after another.
- The lab's own garden: another session had it running, so this is a copy of its app.
- A real app behind a sign-in, and Next.js.
