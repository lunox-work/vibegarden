# Run: the garden grown in stages, 2026-12-18

What a first run cost before the garden grew in stages, measured on a real app with 4,800 commits and 45 routes, and what it costs after. The design is in [a garden that grows in the open](../specs/2026-12-18-incremental-garden-design.md).

## Setup

- A real app with 4,800 commits and 45 routes.
- Grown from zero: no output folder, no saved sign-in, the app's dev server already running.
- The machine was under load from other work while the before numbers were taken, so they are upper bounds. Where two figures are given they are a quiet run and a loaded one.

## Before

| What | Measured |
|---|---|
| The browser opens after `vibegarden` is run | 32 to 61 s: the command read the code, the dates and the whole history, and saved both files, before it started the proxy |
| The route scan and the graph, by themselves | 3.0 to 7.4 s |
| The first graph published | after 30 s and more: the dates read ran into its 3 s limit and was read again for 4 to 15 s, ahead of the first build |
| The history built (`buildChanges`) | 11 to 29 s, 11 to 26 s of it one `git rev-list` a merge, one after another. All parents in one read of git: under 0.1 s |
| The newest 20 changes, by themselves | 57 ms, and 21 KB for the viewer, against 1,563 KB for the whole list |
| The graph sent with every picture | 1.7 MB, 1.5 MB of it the list of changes |
| Comparisons planned by the background index | 22,387, for every page of every change in every journey. Changes showed grey rows for 35 minutes, and the index never said it was done |
| Old versions that need packages of their own | 1,015 of 1,020. One install that failed took 238 s |

What followed from these:

- Nothing could be seen for half a minute to a minute, though the tree itself was known within seconds.
- The list of changes waited for the whole history, then held each change back until a comparison of it was in.
- Every journey was pictured in one pass, so a slow or failing sign-in slowed Visitor's pictures too, and several waits (a sign-in check, an older version starting, the index) had no end.

## After

The same app from zero on 2026-12-18, once the whole suite was green, with the garden inside the app's dev server and a headless browser at 1440 × 900 opening it as soon as the server answered. The machine was quieter than for the before numbers (load average 4), so part of the gain in the pictures is the machine's. Times are from the browser asking for the page, unless they say otherwise; the server answered 1.2 s after its command.

| What | Before | After |
|---|---|---|
| The browser opens | 32 to 61 s | not measured again for the bare command: in the dev server the page answered as soon as the server did, 1.2 s after its command |
| The page paints (the graph with no pages) | not before the first graph | 0.2 s, saying "Reading the code…" |
| The first tree | after 30 s and more | 0.7 s on the stream, 0.8 s on screen with its pages named (the route scan took 0.5 s) |
| The newest 20 changes listed | after the whole history, 11 to 29 s later | 1.4 s on the stream, 1.6 s on screen, 22 KB. The whole history was read 2.7 s after the server started |
| Visitor's pictures in | 22 minutes, in one pass with every other journey | 29 s: 39 pages tried, 10 opened and 29 sent to sign in; 5 more have no address |
| Every journey ended (done, stopped or in need of a sign-in) | 22 minutes | 126 s: the second journey done with a demo login at 67 s, the third in need of a sign-in at 126 s, each with something to press |
| The graph sent with a picture | 1.7 MB | 37 KB for the first tree, 182 KB once every picture is on it; 117 graphs and 18 MB in four minutes |
| Comparisons made before anyone asks | 22,387 planned | those of the newest five changes of Visitor's journey: four looked at in 16 s, none made (see below) |

What a person saw: a bare tree growing and an empty list saying "Reading the app’s history…" at 1 s; the tree with its page names, the people on the lawn and the newest changes at 3 s; leaves in outline and the footer counting from 6 s; Visitor's tree in leaf at 25 s; the footer naming the journey being pictured at 60 s and 120 s; a settled garden at 240 s. The list of changes held its 20 rows from 1.6 s on and was never emptied. No console error and no failed request. Started again with what it kept, the tree, its pictures and the changes were on screen within 1.3 s and every journey had ended by 2.6 s.

Still wrong on this app:

- No before and after could be seen. One opened by hand ended with "This revision’s lockfile doesn’t match its package.json." on both sides, and what the garden compares beforehand found only pages with no address ([known issues](../known-issues.md)).
- A whole graph still goes out with each picture.

## Notes

- The app suite (`npm run test:apps`, six small apps the suite writes itself, one commit each) times the same things from each garden's start. On a shared machine: the first page after 0.01 to 0.03 s, the shell every time; the first tree after 0.03 to 0.05 s; the first changes after 0.27 to 0.29 s; Visitor's pictures after 3.8 to 5.5 s. These say the path works, not how a large app behaves.
- What is still open after this work is in [known issues](../known-issues.md): an old version with a stale lockfile has no before and after, a history read past its deadline keeps running, an install can use up a comparison's 90 seconds, a not-found screen with no words still counts as opened.
- Something for the product page: the first real run of a garden that opens before it has read anything. The person who keeps `LUNOX.md` adds it there.
