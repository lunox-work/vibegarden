# Build a change in between, on demand

Status: built 30 December 2026, not released.

Since then (1 January 2027): the code of each change in a gap is read for its logic once the five are ready, and the row and its lines say what was found ([logic for all](2027-01-01-logic-for-all-design.md)). "No card, count or picture" and "Nothing until a click" below read differently now: still no card and no picture, and nothing is built. Since 2 January each of those with logic is a card between the gaps, the lines of a gap are cards too, a click on one opens it, and buttons build one, a day or all of a gap ([logic cards](2027-01-02-logic-cards-design.md)).

Adds to [fixed five](2026-12-24-fixed-five-design.md): the five still come by themselves, and once they are ready a person can have any change between them built too. [Five stops](2026-12-23-five-stops-design.md) left "choosing other stops, or more than five" out; this is that.

## Why

The five show what Vibegarden can do on the person's own app. Having seen that, a person wants the change they remember, and it is most often not one of the five. Today there is no way to ask for it.

Unbuilt changes were taken out of the list on 24 December because a button that opened in a second and one that took a minute looked the same. So here an unbuilt change never looks like a built one, and what a click costs is said before it.

## What a person sees

- **A gap has a row.** Once the five are ready, a quiet row stands between two listed changes that have others between them: "12 changes between" ("1 change between"). No row where there are none.
- **A click opens the gap** in its place: a line for each change, oldest at the top, with its words, who made it and its day. No card, count or picture. Over them: "Click one to build its before and after. It can take a minute or more." Another click on the row folds it.
- **A click on a line builds that change.** It leaves the gap at once and stands in the list as a card that says **Building**, as one of the five does. The gap is split around it, each part with its own count.
- **Once ready it is a change like the others**: every page before and after, its logic, the tree at its date, a place on the line under the tree, and a row in the list of each page it touched.
- **Several clicked are built one at a time**, in the order they were clicked. A click on a card that says Building puts it next, as now.
- **It stays**, also after a restart. None of the five gives its place away for it.
- **One that looks the same, or can't be built, stays and says so.** The person asked for it, so it doesn't leave without a word.

## What isn't in a gap

- A change that doesn't count (`counts` in `src/change-stops.mjs`): tests, docs or tooling alone.
- One the garden already compared and found the same before and after (`alike`).
- Anything older than **First** or newer than **Live**.

No gaps are shown:

- before the five are fixed;
- in an open page's own list, or while the list is filtered by behaviour;
- in a saved file, which has no garden to build with.

A garden that takes no pictures compares nothing ahead. There a line clicked joins the list at once, and its pages are compared as they are opened, as the five's are.

## How

**The pick** (`src/change-stops.mjs`, no I/O). `fixedStops` also takes `added`, the ids a person asked for, and gives them in their places by the history's order. An added id gone from the history (a rebase) drops out. A new `gapsOf(changes, ids, alike)` gives, for each two neighbours in the list, the changes between them that count.

**What is kept.** `<out>/stops.json` gains `added`, in the order asked for. The file stays `version: 1`: one without it has none. Picking the five afresh, or the Dev panel's reset, empties it.

**The host** (`src/host/stops.mjs`).

- `add(id)` takes only a change that is in a gap now, saves it and starts the work. Asked twice, the second does nothing.
- The queue takes added stops in the order asked for, after one a person clicked to go next. Adding one never pushes out the comparison under way.
- `passes` leaves an added stop in its place whatever it shows, as it does one of the five.
- `list()` gains `gaps`: `{ older, newer, n }` for each, no rows. A history can hold thousands of changes, and the list goes out on every stream message.

**The addresses** (`src/host/core.mjs`).

- `GET /vibegarden/changes?older=<id>&newer=<id>` answers with that gap's rows: id, kind, words, maker, time. Read when a gap is opened.
- `POST /vibegarden/changes?add=<id>` with the visual history's token header (`x-vibegarden-visual`) adds one. Without the token it is refused, so no other page the browser has open can start work on the machine. The answer is the whole list with it in its place. An id in no gap is answered 404.

**The viewer** (`src/viewer/gaps.js`). `changesHeld` in `ready.js` holds `gaps`. `renderChanges` puts a gap's row between two cards, and its lines while it is open. The parts of one that was split are cut from the lines in hand. Which gaps are open is held in the page alone. The list keeps its place as a gap opens or splits (`keepChangesPlace`). The gap is a button with `aria-expanded`, and each line is a button. The cards, the line under the tree and the pages' own lists need no code of their own: they go by the stops. Only a card nobody could open a version for says something new, "There is no before and after of this change.", where the garden's own say nothing (`added` on its stop).

A request that fails leaves the line where it was, with "Couldn’t start. Try again."

**Words** go into [Words people see](../words.md). The [guide](../guide/changes.md) and the skill are brought in step.

## Cost

Nothing until a click: the gaps are counted from the history already in hand. In the [last timed run](../runs/2026-12-24-fixed-five.md), the second to fifth changes each took 38 to 80 seconds on a busy machine, one run. An added change was timed once on a real app of 22 pages (`npm run fresh -- --between`, load average 4 to 15): 88 s from the click to ready, one page before and after, where the five took 295 s from the dev server's start. About 40 changes stood in each gap. Its versions' packages, copies and pictures are kept and cleared by the rules the five have.

## Checks

- `test/change-stops.test.mjs`: added ids stand in the history's order, one gone from the history drops out, and the gaps hold only what counts and isn't known to look the same.
- `test/stops.test.mjs`: no gaps before the five are fixed; one added is built after what is under way; several go in the order asked for; one that looks the same stays; `added` is read again at the next start; an id in no gap is refused.
- A host test: the gap's rows, and a `POST` with no token refused.
- A viewer test in a real browser: a gap opens and folds, a line clicked becomes a card that says Building, the gap splits, a failed request says so, and there are no gaps in a saved file or in an open page's list.
- The sample preview at 1440, 1000 and 390 px, and `npm run fresh -- --between`, which has one built once the five are ready and times it.

## Not here

- One before and after across a whole gap, from one listed change to the next.
- Building a whole gap at once.
- Taking an added change out of the list again.
