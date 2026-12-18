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

The same app from zero on 2026-12-18, after each test file had passed when run alone (no single run of the whole suite was green then: under load `test/change-index.test.mjs` ran out of the 360 seconds a file gets), with the garden inside the app's dev server and a headless browser at 1440 × 900 opening it as soon as the server answered. The machine was quieter than for the before numbers (load average 4), so part of the gain in the pictures is the machine's. Times are from the browser asking for the page, unless they say otherwise; the server answered 1.2 s after its command.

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

- No before and after could be seen. One opened by hand ended with "This revision’s lockfile doesn’t match its package.json." on both sides, and what the garden compares beforehand found only pages with no address. Both were changed after the re-measure below; this app was not grown again to see it.
- A whole graph still goes out with each picture.

## The re-measure

The same day three more runs went over the rework on other real apps, none of them the app above: two Vite apps (60 and 116 commits), a Next 16 app (275 commits, 23 pages), a SvelteKit app (261 commits, 10 pages), and the app suite's own six apps. On all of them the tree with its page names and the newest 20 changes arrived within one to two seconds, the list matched `git log -20` and was never emptied, and no wait stayed without an end. The app suite passed 6 of 6 in 383 s (1,072 s with three failures before the rework).

What they found wrong, and what was changed for it the same day:

| Found | Now |
|---|---|
| A dev server stopped for a moment during the pictures left a journey on "needs a real sign-in" for good | A page the app never answered for is no try; the lane is cut, and every lane has its turn again when the app answers |
| On one Vite app 16 of 27 pages didn't exist: routes of a component reached through a re-exporting file were put at the root | The component is followed through such files: 29 routes, the 16 gone and 18 real ones in their place |
| No before and after on a version with a stale lockfile; installed sets thrown away at the next start; after `init` every old version counted as having other packages | Installed from `package.json` and said so; sets kept across gardens; compared with HEAD's lockfile |
| The five compared beforehand produced nothing in eight minutes and starved two journeys' pictures | Only changes with a page the browser opened are picked, the run waits for the pictures and ends at the first that is too slow |
| On Next a comparison failed three times running on a busy machine, and Try again began from nothing | Started means the port accepts; the first page is asked for once and waited for; Next's build is kept for the next try |
| A bare `vibegarden` reported another app's garden as "(already open)" | It takes the next free port |
| `init` wrote a `next.config.ts` line that failed a strict type-check | Typed parameters |
| With the app stopped an open page showed a saved picture as "Live", with Edit page | "Saved picture", a note over it, no frame, no Edit page |
| The terminal said "Signed in" of journeys nobody was signed in to, and named the saved file before it existed | The journey's own state; the file's line once it is written |
| Pages named after headings, an empty list's message among them, changing as pictures came in | The code's name stays; the heading is in the hover card |
| A failed comparison said its reason three times in maintainer's words; the pictures sat below a long list | Once, over both pages, in sentences that say what follows; five lines first |
| The sign-in card covered the tree, and its page names did nothing | A clear corner; a name opens the page pending, with the same buttons |

Measured after those changes: the scan of that Vite app with the old reader and the new, 270 to 310 ms of processor time before and 460 to 540 ms after (730 to 780 ms and 820 to 840 ms on the other, whose 54 routes are the same); one loose install with real npm, 3.4 s, and its set found again by a second process in 10 ms. The apps themselves were not grown again from zero after the changes, so the right-hand column is what the code and its tests say, not a second measurement.

Still open from these runs, each in [known issues](../known-issues.md): a before and after on Next can still run out of its 90 seconds on a busy machine; signed-in journeys end later than Visitor's, since each waits for the one in front (the second journey's first picture came at 205 s on one app); the whole graph still goes out with each picture; pattern pages can share a name with their list page; the app suite has no app whose old versions start, so before and after, paging and an app going down are tested only in the unit files.

## Notes

- The app suite (`npm run test:apps`, six small apps the suite writes itself, one commit each) times the same things from each garden's start. On a shared machine: the first page after 0.01 to 0.03 s, the shell every time; the first tree after 0.03 to 0.05 s; the first changes after 0.27 to 0.29 s; Visitor's pictures after 3.8 to 5.5 s. These say the path works, not how a large app behaves.
- What is still open after this work is in [known issues](../known-issues.md): a history read past its deadline keeps running, an install can use up a comparison's 90 seconds, a not-found screen with no words still counts as opened.
- Something for the product page: the first real run of a garden that opens before it has read anything. The person who keeps `LUNOX.md` adds it there.
