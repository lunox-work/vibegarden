# Time machine: click a date in Changes to see the app as it was

Status: designed 21 December 2026; phases 1 and 2 built (the day is a button; the tree, the pictures and the bar follow it; an old version's packages are installed as for a comparison). Phase 3's held live updates and paler later changes are in too. Merged 23 December 2026 and released in 0.6.11, with closing the garden or starting it again ending the versions under way, no day offered where the garden takes no pictures, and tests (`test/time-machine.test.mjs`).

Since then: which version a day opens, the order versions are made in and how many are kept changed on 23 December 2026 ([below](#the-right-version-and-limits-23-december-2026)).
Since then (23 December 2026, later): the reel and the list go by change in place of day, five of them, only those are made ready ahead of a click, a scroll zooms the tree again and no longer leads, and the reel stands still with every date in view ([five stops](2026-12-23-five-stops-design.md)).

Since then: a scroll over the tree zooms it again and no longer scrolls Changes (24 December 2026); with the five stops, one over the reel zooms as well.

## What a person sees

In the Changes list each day's header already names its maker and the day ("Oct 10"). Every date is a button. The newest change carries **Live**, highlighted.

Clicking a date puts the whole garden at the end of that day, the app as that day's last commit left it:

- **The tree** is the tree of that commit: the pages its routes had then, so a page added later is not there and a page since removed is.
- **The pictures** (the leaves, the hover peek, an open page's frame) are that version's pages, taken as they come. A page not yet taken is a bare branch with the plain words "Opening this version…", not a leaf: nothing is drawn as observed that a browser did not see ([evidence rule](../../AGENTS.md#rules)).
- **The top bar** shows the date in place of the **Live** mark ("Oct 10 /pricing"), with **Live** beside it to go back. The path is the open page's path at that date.
- **The list** marks the date chosen, and the changes after it are drawn as not yet made (grey, as `coming` rows are). Clicking **Live**, or the newest date, returns.
- **Looking only.** No restore, no edit: the garden never writes to the app. A live update while looking at the past is held and applied when the person comes back.

No setting, no step: a click is the whole of it.

## How

**The version.** A date is the newest commit of that local day on the first-parent line (the day grain's own rule, `dayEntries` in `src/change-days.mjs`, whether or not `VIBEGARDEN_DAYS` is on). Uncommitted work belongs to Live alone.

**The tree.** `withChangeTree` lays the version's files out with nothing started, `scanRepository` reads its routes, `buildGraph` makes the same shape of graph the live garden has (journeys from the garden's own, pictures none yet). The host keeps each version's graph in `<out>/compare/` beside what a version showed (`createStore`), so a date is read once. It is served at `/vibegarden/time?at=<commit>` as a graph and then as a stream of pictures.

**The pictures.** The walk's machinery (`src/change-walk.mjs`, `src/change-copy.mjs`, `src/change-capture.mjs`) opens a version once and takes pages from it. A time view asks it for every page of that version's tree, the open page first, then the others by their place on the tree, one version running, the pages in a few tabs. What a version already showed for a comparison is reused (a page another version shows from the same files isn't opened again: `change-files.mjs`).

**The viewer.** One state, `timeView = { commit, day }`, beside `role`. Entering it swaps `graph` for the date's graph (`applyGraph` with a held `liveGraph`), refits the camera as a journey switch does and grows the tree quickly (the revisit growth). Leaving swaps the held graph back. The stream's graphs and changes are applied to the held live state while looking at the past.

## What it costs

On click: the tree in about a second (a checkout and a scan, no browser); the pictures at what the walk measured, 1 to 2 s a version once its server is up and 28 to 45 s when its packages are to be installed ([walk history](2026-12-19-walk-history-design.md)). The first click on an old date can therefore show a bare tree for up to a minute. Nothing ran until the person clicked, as first built; days are made ahead now ([kept](#kept-and-built-from-neighbours-21-december-2026-later)).

## Phases

1. Dates are buttons, **Live** is highlighted, the top bar says the date, the tree is the date's tree, its pages bare until taken. Measure the tree's time on the lab's app.
2. The pictures of a version: the open page's frame, then the leaves.
3. Held live updates, the list's later changes drawn as not yet made, the way back by **Live**.

## Not here

- Restoring a version, or running one as the app.
- A date by the hour, or a click on a single change (a change's row still opens its before and after).
- Pages that exist only from the data (the scan's own limit: [known issues](../known-issues.md)).

## Open

- A day with no commit that touches a page: the date still opens, with the tree of the nearest earlier version.
- Whether `VIBEGARDEN_OLD_PACKAGES=0` apps (no old packages) can show pictures at all: the tree is always possible, the pictures are not.

## Built

On the lab's app: the tree of a day in about 0.4 s; the pictures of its pages, taken in a version run beside the garden, 25 of 26 pages in about 30 s for one day and 18 of 21 in about 50 s for a much older one, on a machine with other sessions running. A version's pictures are kept under `<out>/time/<commit>/` and served as `media/time/<commit>/shots/…`; the viewer asks again every 1.5 s while the garden is still taking them. An open page in the past is that version's picture (no frame, no Edit page, no Ask an agent). The bar over it names the day in Live's place. Not looked at: other sizes than 1440 px, a version that can't be run (its bare tree says why in the footer line), a signed-in journey in the past.

## Kept, and built from neighbours (21 December 2026, later)

What a day needs is kept in `<out>/time/<commit>/`, never made twice, and survives a restart of the garden:

- `tree.json`, the routes the commit had. Read for **every commit in the history in the background** (newest first, about 2.6 a second on the lab's app, 339 commits in about two minutes, 21 MB for 180 of them with pictures of two versions): a checkout and a scan, no browser. A day asked for before its turn is read at once.
- `version.json` and `shots/`, the pictures of the commit's pages: when a day is first asked for, and since 22 December in the background too, once every commit's routes are read: each day's last commit, newest day first, two versions at a time (`warmPictures` in `src/garden.mjs`; `VIBEGARDEN_WARM_PICTURES=0` turns it off). Never a version for every commit. All of it, the routes too, waits until the newest changes are compared (`readDaysAhead`, asked by the host): begun with the history, it put the first before and after of the lab's app off from 62 to 86 s. None is made ahead in a builder's preview, whose machine is small, or where the garden takes no pictures of its own.
- **Built from a neighbour.** A version is started only for the pages its change put in another state. The commit before or the one after, if its pictures are kept, stands for every page the change left alone (the change's own `pages` and `pagesBehind`); a change to code shared by pages, or to a file no page owns (not a lockfile, note, test or CI file), counts as every page. On the lab's app a commit that changed two pages took 2 pictures and reused 24, in about 7 s; one that changed shared code took all 26, in about 15 s. The first day asked for has no neighbour and takes them all.

What the comparisons could take from this, and what they could not: the route lists are the same in kind as the ones they keep in `compare/` (`change-routes.mjs`), which are cheap already. Their pictures are frozen pages for before and after, not the JPEG of a page the tree wears, so the two are not shared; the neighbour rule above is the part that would carry over to them (open a version only for the pages a change reached), and they already do it through the change's pages.

## Reuse, checked (2026-12-22)

A version borrows the pictures of the nearest stored version for every page its files left alone. Which pages those are comes from `git diff` between the two commits and each commit's own page-to-file map (`pageFileMap` in `src/garden.mjs`, kept with its tree): a page is retaken when a changed file is among the files it shows in either version, or when a changed file no page shows (the build's config, an entry) may change them all. Lockfiles, notes, tests and lint config change no look. Before this the map was today's, read from the changes listed (visible ones only), and 57% of the lab app's commits forced every page; now 13% do, and on average 61% of an adjacent commit's pages are borrowed.

Checked by retaking six versions whole and borrowing them again: 89 borrowed pictures against a fresh retake, none stale. 33 identical; 51 differ in the top six rows only (a navigation loading bar, in or out of a capture); 5 differ because the app's own data is random or because the retake itself was blank. A blank capture (a page with no text) is now taken again once, never borrowed, and a version with timeouts or blanks is not kept as whole.

## Since then (2026-12-22): the slider

Under the tree, on a screen wider than a phone and where there are two or more days, a reel runs over the days that changed the app, the newest being Live: the node stays in the middle under the tree and the days slide past it, fading towards the sides. A day can be dragged, clicked or stepped to with the arrows. A scroll over the reel scrolls Changes, up into the past; over the tree a scroll or a pinch zooms, and a sideways scroll pans. It goes to a day once everything has stopped, by the same path as the day's button, so a day being built says so and offers **Show** when it is ready. At the oldest day in hand, older history is asked for.

Changes leads. A scroll over the reel scrolls the list itself, by the same distance. The day at the middle of the list is the day picked (over the last half screen the line slides to the foot, so the newest days and Live can be reached): the reel snaps to it, one green line runs beside all its cards, with light streaming down it while the day loads (the node and the day’s button say loading for as long), and the tree goes to it a moment after (40 ms where the version is in hand, else 120 ms), so days passed in a fast scroll aren't each drawn. The days each side of it are asked for ahead, which also starts the pictures of one that has none, and up to 40 whole versions are kept in the page. Between two days the line fills green out from the node, to the right towards the newer day and to the left towards the older, as far as the scroll (or a drag) has come (`timeTrail`): when it reaches that day the reel moves on, and the stretch behind stays green until the scroll is well into the day. At rest on a day there is none. The list draws only the newest few of the changes still being compared, so it can end before the reel does: a scroll on past its head goes through the days before, 120 px each, and back (`timePast`). A click, a drag or an arrow key picks a day and brings the list to it. A day left before the tree got to it is never gone to.

## The right version, and limits (23 December 2026)

**A day opens the newest commit made by its end.** A prompt's row stands on the day it was typed, and the viewer took the commit its work landed in as that day's, though it could be made days later: in this repository 10 of 13 days opened another day's version. A commit whose files were all prompts' has no row to say its time, so the history now gives every step's (`commits` in `buildChanges`, sent with the list as `[sha, ms]`, 4 KB for 77 commits). A day that left the app as the day before it did is no stop on the reel, and its button goes to the day its version is from. A commit made on a day with no row in the list at all (typed before midnight, committed after, and nothing else that day) is reached through the next day listed.

**The day a person is on is built first.** Versions wait in one line for two lanes: the day picked now (`want` on the request, said again with each ask), then the others asked for, the last first, then those made ahead. The page says **Building** for as long as the garden does, where it used to give up after three minutes, and says so when the garden has no answer.

**Limits.** Made ahead: the routes and pictures of the last commit of each of the newest 60 days, where every commit's routes were read before. Kept: 90 versions with pictures, some 1.5 MB each on the lab's app. Beyond that the longest unused go, except one used in the last day, a day made ahead, or one a page of this run was given. A version's pictures may be borrowed from another's folder, so a picture still named by a kept version stays when the rest of its folder goes.
