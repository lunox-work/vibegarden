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

Measured after those changes: the scan of that Vite app with the old reader and the new, 270 to 310 ms of processor time before and 460 to 540 ms after (730 to 780 ms and 820 to 840 ms on the other, whose 54 routes are the same); one loose install with real npm, 3.4 s, and its set found again by a second process in 10 ms. The apps themselves were not grown again from zero after the changes, so the right-hand column is what the code and its tests say, not a second measurement; that came next, in [Confirmed on real apps](#confirmed-on-real-apps).

Still open from these runs, each in [known issues](../known-issues.md): a before and after on Next can still run out of its 90 seconds on a busy machine; signed-in journeys end later than Visitor's, since each waits for the one in front (the second journey's first picture came at 205 s on one app); the whole graph still goes out with each picture; pattern pages can share a name with their list page; the app suite has no app whose old versions start, so before and after, paging and an app going down are tested only in the unit files.

## Confirmed on real apps

The changes in the table above were then run on the same apps, grown from zero, by three more runs on a machine shared between them (load average 4 to 99; every time is an upper bound). What held, as measured:

| What | Measured |
|---|---|
| A Vite app with 60 commits (load 15 to 23) | Listening 1.5 s, the page 2.5 s, the tree with 29 of 29 names 3.5 s, the newest 20 changes 3.7 s, Visitor's pictures 3.7 to 21.3 s, all three journeys ended 119.0 s. Its 29 pages match its route table; none of the 16 that didn't exist is left |
| A Next app with 275 commits (load 27 to 83) | "Live garden" printed 4.0 s, the tree with 21 of 21 names 6.9 s, 25 changes 7.7 s, Visitor's pictures 8.3 to 58.0 s, every journey ended 314.8 s. After `init` a strict type-check passes and the app starts |
| A SvelteKit app with 261 commits (load 5) | "Live garden" 1.0 s, the tree 1.4 s, the changes 1.65 s, Visitor's 9 of 9 pictures 4.5 s, the second journey in need of a sign-in 12.2 s, the newest change's before and after ready 21.7 s |
| The dev server stopped for 25 s in the second journey's pictures | The journey began again with nothing pressed, 1.2 to 2.9 s after the app answered on both Vite apps and 9 to 14 s after on the Next app (twice), and ended as in an undisturbed run. No journey was left on "needs a real sign-in" |
| An open page with the app stopped | "Your app isn’t running. This is the picture the garden saved." 4.6 to 5.2 s after the stop, no frame, no Edit page; live again 1.2 to 7.4 s after the start |
| A version that needs its own packages (a Vite app with 118 commits, load 11 to 16) | Both pages in 25.5 s, the install included; the same comparison after a restart in 18.8 s with nothing installed again; a version with a stale lockfile in 18.5 s, with its line said once |
| Before and after on the Next app | 39.1 s and 47.3 s at load 21 to 28. With the machine made busier it ran out at 90.8 s; Try again then took 13.1 s, the build kept |
| Page names | One set of names a run, there from the first tree, the same across runs and a restart |
| The app suite | 6 of 6 apps and every rule in 322 s at load 16 to 25 (207 s at load 4 to 10) |

What these runs found wrong was changed the same day and run again on the app where it was seen, on a quiet machine (load average 1 to 5), so part of each gain in time is the machine's:

| Found | After the change, on the same app |
|---|---|
| With the app stopped while a journey still wanted a demo login, the garden asked the dead port 130 to 600 times a second: 10,079 asks in 25 s on one Vite app, 17,942 in 31 s on the other when started before its dev server, 5,383 on the Next app, 5,083 on the app suite's single-page app; 43 to 118 % of a core | 2, 4, 3 and 1 asks, 15 s apart; under 10 % of a core. The journeys began again when the app answered and ended as before |
| The five compared beforehand started in the outage and ran beside the journeys taken up again (57 to 91 s), and lost their time | They wait for the app and for every journey; the newest alone goes straight after Visitor's pictures. On the Vite app with 116 commits: the newest compared in 10.3 s, the other four after the last journey in 3.6 s each |
| The first ready-made before and after came at 86.6 s, and the fifth at 218.3 s, on the app suite's single-page app with 32 commits (load 43 to 99; 14.2 s before the wait was added) | 7.4 s and 36.2 s |
| A change whose older version named 42 pages that never existed took the whole 90 s (43 pages) and ended the five | 5 pages in 8.6 s: of the pages no tree has today, four are compared beforehand. Its card still lists the 42 as removed |
| A one-page change left for its packages ended "failed" with a programmer's sentence | "left", with "This version’s packages aren’t installed here. Opening it installs them." |
| At 1000 px the ask for a sign-in stood under the last change's message (193 × 17 px covered) | No overlap at 1440, 1000 and 390 |
| A reload on a comparison of a change older than the newest 20 lost who made it, when and its words | There 0.2 s after the reload, at 1440 and 1000 |
| A run that found the garden already open printed "Visitor: Waiting its turn" | "Journeys: Visitor · Member: needs a sign-in …", with no state of a walk it doesn't take |
| `--port` on a port held by a dev server on `::1` started the garden beside it | "Port N is busy. Choose another with --port.", exit 1 |

Two changes were not seen on a real app. On a very busy machine (load 27 to 83) an app that was running had been taken for stopped five times in one run, which cut the journey in hand each time (828 s for what took 315 s); a connection refused now counts after three checks and one that gets no word in time after five, and each loopback address is asked by itself. That was checked against an event loop held for 600 ms (stopped before, running after), not under that load. And a before and after that runs out of its 90 seconds now keeps the side that came in and says "This version took too long to open, so the garden stopped." for the other; that was checked with a stand-in dev server only.

What is still open from these runs is in [known issues](../known-issues.md).

## Notes

- The app suite (`npm run test:apps`, six small apps the suite writes itself, one commit each) times the same things from each garden's start. On a shared machine: the first page after 0.01 to 0.03 s, the shell every time; the first tree after 0.03 to 0.05 s; the first changes after 0.27 to 0.29 s; Visitor's pictures after 3.8 to 5.5 s. These say the path works, not how a large app behaves.
- What is still open after this work is in [known issues](../known-issues.md): a history read past its deadline keeps running, an install can use up a comparison's 90 seconds, a not-found screen with no words still counts as opened.
- Something for the product page: the first real run of a garden that opens before it has read anything. The person who keeps `LUNOX.md` adds it there.
