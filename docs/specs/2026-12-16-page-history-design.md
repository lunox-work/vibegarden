# A page's history, from its first commit to now

Status: built 16 December 2026, released in 0.6.2.
Since then (17 December 2026): an old version's own packages are installed with nothing to click, as [everywhere else](2026-12-16-named-changes-design.md#old-packages-by-default) (An old version with other packages, below).

Since then: an open page's history looks as Changes does and is called that, in the same place, unfolded, with the timeline below as a view of it: [one list](2026-12-17-one-list-design.md).
Since then (24 December 2026): in a live garden the list has only those of the changes listed in Changes that show something on the page, not its whole history ([fixed five](2026-12-24-fixed-five-design.md)).

Changes tells the app's story, newest at its foot. An open page had no story of its own. **History**, down the left of an open page, is that page's timeline: when it was created, every change since, and the page as it is now. A click on any of them shows the page before and after it.

## What is in it

- **Created**: the commit that first added the page's own file (the route's component). A change to something the page uses (a button, a colour) from before the page was there isn't on the timeline.
- **The changes**: every prompt and commit that changed what is on the page, as [Changes](2026-12-14-changes-design.md) decides it: its own files, or a component or style it shares. The code behind it too.
- **Live**: the page as it is now.

Changes follows the main line, where a merge is one change. A page's history looks inside a merge: on an app whose builder's history was merged in once, the merge alone would say every page was created that day. The merge itself is listed only where nothing inside it accounts for the page. A file that was renamed keeps its history from before the rename, while git sees the two as one file.

Where git's history here doesn't go back to the page's first commit (a shallow clone, or more than 5,000 commits), the first is called "Oldest change here", not "Created". A page no file of the app makes (an address that only sends people elsewhere) says it has no history.

## How it looks

Oldest at the top, as a stem growing down. It opens closed: Created, one button with the number of changes folded under it ("46 changes"), and Live. The button opens them in place, under the month each was made, scrolling between Created and Live, which stay. The panel is as tall as what it holds.

The one shown is marked. It says its commit, its lines and **See the commit**. A page opened from Changes opens on that change, its place on the timeline in view. Arrow keys move along it.

It is open beside the page on a wide screen until the person closes it, closed at first on a medium one, and a sheet on a phone.

The Details panel went (17 December 2026): an open page has its History and its own frame, and nothing to its right. History says what changed, the footer's **Counts** has each page's traffic, and why a page is pending is in its frame, with its Note, **Next:** and what mends it. **Ask an agent** is over the page beside **Edit page**, where agents are on. Gone with it: a page's address, files and lines as cards, and **Reached**, which the tree's veins say.

## Kept light

- The history isn't on the graph. The page asks the host for one page's when it opens (`GET /vibegarden/history?path=`), and keeps it until the app's history changes. A saved file has no host, so it carries them all (`pageHistories`).
- git is read once for all the pages, the first time one is asked for, and again only after a commit or a prompt (`src/page-history.mjs`).
- The folded changes are drawn when they are first opened.
- The index (since replaced: [only what has loaded, again](2026-12-18-loaded-again-design.md)) doesn't take the changes inside a merge beforehand: that could be many times the work for pages nobody opens. They are taken when opened, and kept. It takes the open page's own first.
- Moving quickly along the timeline opens only where the person stops. The host opens two comparisons at a time, the last asked for first, and drops one nobody waits for any more before it starts.

## An old version with other packages

Most of a long history ran with packages that aren't installed now. Such a side gets its own ([old packages](2026-12-16-old-packages-design.md)) as it is opened, without being asked for, and the page says “Installing that version’s packages, then opening it. The first time can take a few minutes…”. They are removed a quarter of an hour after the last one opened. With `VIBEGARDEN_OLD_PACKAGES=0` the side says the version used other dependencies, and ends there.
