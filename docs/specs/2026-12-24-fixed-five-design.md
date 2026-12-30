# Five from the past, then only what is made from here

Status: built 24 December 2026, released in 0.6.15. Measured in [the run note](../runs/2026-12-24-fixed-five.md): all five ready about half as late again on a first run, one run each on a busy machine.
Since then (24 December 2026): a page that couldn't be compared isn't shown on the change's card, and nothing is said of it, where it was named with why; an open page's list has only the changes with something to show on that page, and has the change that removed a page, which the page's own history doesn't.
Since then (24 December 2026): the line under the tree has every change listed, those made since the five too, since a click on a change no longer puts the tree at it and only a date does.

Since then (30 December 2026): once the five are ready a person can have any change between them built too, from a row that says how many there are ([build between](2026-12-30-build-between-design.md)). An unbuilt change is offered again, but as a line that says what a click costs, never as a card.

Changes part of [five stops](2026-12-23-five-stops-design.md): the five are picked once and stay, a new change is added and none leaves, every page of a listed change is compared ahead, and an open page's list is no longer its whole history.

## Why

On an app with a history, Changes offered far more than the garden had compared. With a page open the list was every commit that ever touched it, each a button with nothing behind it: a click started a version from a year ago, installed its packages and stood at "Opening both versions…" for up to a minute and a half. The same wait was behind a change's pages past its first four, and behind one of the five whose comparison came late. A button that opens in a second and one that takes a minute looked the same.

A person who installs the garden wants a sense of how the app got here, and then what is done to it from now on. Five changes give the first. The second is every prompt and commit made after that.

## What a person sees

- **Five changes from the past, picked once.** First, three between and the latest, picked as [five stops](2026-12-23-five-stops-design.md#picking-the-five) picks them. Once all five are ready they are never picked again: none gives its place away, and the history growing changes nothing.
- **Every change made since is added.** A prompt or a commit that lands after the five were picked and counts (`counts` in `src/change-stops.mjs`) is a new row at the foot. It says **Building** until it is ready. Nothing leaves the list. One that looks the same before and after in every journey, with no rule or behaviour changed, is left out, as now; a prompt always stays.
- **A page is a button only once its before and after is kept.** Every page of a listed change is compared ahead, in every journey the garden compares in, not its first four. Until a page is in, its place is the grey shape. A click on a button opens what is kept, with no "Opening both versions…".
- **A page that couldn't be compared is named without a button**, with why in the open card, as one whose version can't be opened is now. The garden tries it again by itself: twice more after the rest of the list is ready, and again the next time it starts.
- **An open page's list is those of the listed changes that touched it**, oldest at the top, with **Live** at the foot. Where none did, it says "No changes to this page among the ones shown." When the page was made and the commits between are no longer listed.
- **The line under the tree** has the five and **Live**. A change made since is reached from the list.

No new button, step or setting.

## What is left compared on a click

- **A signed-in user's pages where the garden doesn't compare in that journey**: no demo login, or no copy of the app asked for that user ([sign-in rules](../sign-in-rules.md)). They stay buttons that ask for a sign-in, as now.
- **A garden that takes no pictures**, and **a second garden on the same app**: they compare nothing ahead, so every page is a button compared as it is opened, as now.
- **A saved file** has no host: it lists the five picked by place, as now.

## How

**The pick is kept and frozen.** `<out>/stops.json` gains `fixed`, the five ids in the list's order, and `since`, when the newest of them was made, written once every one of the five is ready or says why it can't be built. The file stays `version: 1`: one without `fixed` is read as not yet fixed. While `fixed` is unset the pick runs as today, stand-ins and all. Once set, `pickStops` isn't called: the stops are `fixed`, then every counted change newer than the newest of `fixed`, in the history's order. A fixed id that is gone from the history (a rebase) drops out and isn't replaced. Where the newest of the five is the one gone (its commit amended), only what is as new as it was (`since`) counts as made since, so the changes that stood between it and the next aren't added. Removing the output folder picks five afresh.

**The host** (`src/host/stops.mjs`) keeps the queue it has: the latest change first, then the others, one comparison at a time and one tree beside it. A change made since joins the end; where many arrive at once (a pull), the newest goes first. Each still gets its tree, so clicking its row shows the app as it left it. A late or failed stop goes to the end of the queue twice, then says why.

**Every page ahead** (`src/visual-history.mjs`). A change's pages are still taken the first few first, the likeliest (`FIRST_PAGES`), and the rest now follow in a pass of their own whether one of the first showed something or not. `comparisons.later` stays for one case: where none of the first few opened at all the version is as shut to the rest, and they are left for a click. The pages no tree has today stay limited (`ASIDE`), named without a button past it. A version is opened once with all the pages wanted of it, so the cost is pages, not versions: about 1.4 s each on a quiet machine, four at a time.

**A page's own history goes from the viewer.** The host's `/history` answers with the listed changes that touched the page; the page's own history (`src/page-history.mjs`) still says its file and whether the oldest listed is the change that made it, and still fills a saved file. Behaviour examples run for the listed changes alone. The host no longer looks up a commit inside a merge for a comparison (`find`). `compare` still answers for any change in the app's history when asked directly, as a garden that compares nothing ahead needs; no list offers one that isn't shown.

**The viewer.** `comparedState` (`src/viewer/ready.js`) gives "open" only where the host has a kept result or the host compares nothing ahead (`asOpened`); a stop still building or due another try is "coming", one given up on is "none". `storyChanges` (`src/viewer/page-history.js`) filters the listed rows by the open page in place of reading the page's own changes. The line under the tree (`src/viewer/time.js`) takes the five and Live.

**Words.** New: "No changes to this page among the ones shown." The rows of [Words people see](../words.md) for an open page's list and for a page opened from Changes are brought in step, as are [the guide](../guide/changes.md), the README and the skill.

## Cost

All five took about 200 s from zero on a real app with the first four pages of each. Its changes had up to 19 pages more; at 1.4 s a page, four at a time, in two versions, that is some 15 s a change and journey on a quiet machine, more where a version serves each page slowly. Measured on the lab's garden from zero before this is called built.

## Checks

- `test/change-stops.test.mjs`: fixed picks stay when the history grows by a quarter and when one looks the same; changes since are appended; a fixed id gone from the history drops out.
- The host's stops test: a pull of several is compared newest first; a late stop is tried twice more, then says why.
- `test/change-index.test.mjs`: every page of a change is compared ahead, the rest after the first few.
- `test/time-machine.test.mjs`: the line under the tree keeps the five and Live with changes made since.
- A viewer test: an open page lists only the listed changes that touched it, and no page is a button without a kept result.
- The app suite, the lab's garden from zero with its timings, and the preview at 1440, 1000 and 390 px.
