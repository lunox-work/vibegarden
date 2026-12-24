# Only what has loaded, again

Status: built 18 December 2026, released in 0.6.9. It brings back what [only what has loaded](2026-12-16-loaded-only-design.md) did for Changes, which [a garden that grows in the open](2026-12-18-incremental-garden-design.md) had taken out, and keeps the rest of that work: the tree first, the newest changes read off git at once.
Since then (23 December 2026): the list has five changes, each listed from the start, and the garden compares those alone beforehand; the window, `SHOWN` and `further` are gone ([five stops](2026-12-23-five-stops-design.md)).
Since then (19 December 2026, later): the likeliest to show something are compared first in each block of 20, a change only to tests, docs or tooling is never started, a journey that opens pages as a visitor does is compared as Visitor, every change that is in is listed with the newest three on their way in grey, and three late in a row no longer make every page a button ([faster to ten](2026-12-19-faster-to-ten-design.md)).
Since then (19 December 2026): where the window has fewer than ten changes with something to show, the host compares the next twenty older ones, and again, back to 200 changes looked at (`SHOWN`, `FURTHER`, `further` in `src/visual-history.mjs`): an app whose newest commits were dependency bumps had an empty list. And a change left for its packages in the first round is compared in the round with installs, where it had stayed "left" for good: the first round counted its pages as tried.

## Why

With every change listed and every page a button before anything was compared, Changes filled with commits that show nothing (a dependency bump, a page that looks the same), and a click on a page could wait up to 90 seconds on "Opening both versions…". People read that as broken. The list is for changes you can see.

## What a person sees

| When | What |
| --- | --- |
| The tree is drawn | **Changes** holds three grey rows while the history is read. |
| A moment later | The newest 20 changes are on their way: each commit is a grey row with nothing to press, three at most before the list stops, under "Getting your latest changes ready…" while nothing else is there. A prompt is the person's own words and is listed at once; its pages are grey buttons until they are known. |
| As each change is compared | Its grey row becomes the change, in place (`.change.arrived`), with a button for each page that looks different, a page the change added or removed, a page whose rule changed, and **Behaviour** where an example comes out otherwise. A change with none of these leaves the list. |
| Reading back | Older changes, 100 at a time as before, join the changes the garden compares, newest first, and come in the same way. |
| An open page's History | The same rule: the page's changes with something to show, the newest few still on their way in grey, the change that created the page always. Opening the page asks the garden to compare all of its changes, newest first. |
| The last change's message | The newest change with something to open, or a prompt's own words. Never one still on its way, never one with nothing to show. |

A page opens only once it is compared, so it opens at once. A page with no before and after (`none`) is named on its card with no button, as before, where another page of the change opens; a change whose every page is `none` isn't listed.

## The host

`createVisualHistory` keeps a **window**: the newest `WINDOW` (20) changes of the list, then the ones asked for since (`widen(ids)`: a page of older ones read back, a page's own history). It compares the window change by change, newest first, every journey of a change in their order (Visitor's first) before the next change. Every page a change touched is compared in each journey, whether or not that journey's browser opened it, so nothing is left on its way for want of a picture; a page with no address says why without a version started, as before. A version that needs packages of its own is left for a second round, with installs, once the rest of the window is in.

`comparisons` gains:

- `planned`: the ids the window still has to look at, newest first. Set from the first list (`plan(ids)`, which the host calls on every snapshot, before Visitor's pictures are in) so the list is grey from the first moment, not empty. A change leaves `planned` once every journey has looked at it, whatever came of that, or once it can't be compared at all (no version; a prompt once the whole history is read).
- `asOpened: true`: nothing is compared beforehand here, so a page not looked at is a button compared as it is opened. Said where another process holds the app's comparisons (`compare/index.lock`), where the garden takes no pictures (`VIBEGARDEN_PICTURES=0`, no browser: `garden.picturesOff`, `onlyAsOpened()`), since Visitor's pictures the window waits on never come, and once three changes in a row (`LATE_RUN`) took longer than 90 seconds each, when the run ends and `planned` is emptied. The Dev panel says "Three changes in a row took too long to compare, so the garden stopped. Any other is compared when it is opened."

The host passes every journey (`roles`) to `prefetch`, calls `plan` on every snapshot, and `widen` from `GET /vibegarden/changes?before=` and `GET /vibegarden/history`.

## The viewer

`comparedState` (ready.js): what the host found; `"coming"` while the change is in `planned`; `"open"` where `asOpened`; else `"unseen"`, left out like a page that looks the same. `changeState`: `"open"` where anything shows, `"coming"` while it still may, else `null`, and `listedChanges` keeps only the truthy. A prompt is always `"open"`. A saved garden, with no host, lists and opens everything, as before. The grey shapes (`comingRow`, `comingBar`, `changesSoFar`, `.coming` in viewer.css) are the 17 December ones.

## Cost

Twenty changes in every journey is more work than five in Visitor's: on a real app with three journeys at 10 to 30 seconds a change and journey, the window can take 10 to 30 minutes on a quiet machine, newest first. The list is useful from the first change compared. The lab's timings are to be measured on a garden grown from zero.
