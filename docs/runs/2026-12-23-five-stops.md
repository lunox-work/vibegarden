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

## Not done

- A stop's picks aren't chosen by how likely they are to show something. Trying a likelier neighbour before a refactor would have saved most of change 4.
- The lab's own garden: another session had it running, so this is a copy of its app.
- A real app behind a sign-in, and Next.js.
