# Five stops: the latest change, the first, and three between

Status: built 23 December 2026, released in 0.6.15. Measured in [the run note](../runs/2026-12-23-five-stops.md).

Since then: made faster the same day, after a run was timed step by step. Four things below read differently from what was first agreed: a stop's comparison goes before its tree, which is drawn beside the next stop's comparison; a neighbour is chosen by how much its code changed what is drawn; a change that shows only once somebody touches the page is passed over unopened; and a page's own older changes are compared when they are opened, not ahead. After a review: two picks never put the same neighbour in their place; a page nobody managed to open says nothing of whether its change looks the same; a stop that couldn't be built is tried again when it is clicked; and one whose comparison came late or failed has its pages as buttons, never "No visible changes". On 24 December, after runs on other apps: one between that changed next to nothing of what is drawn gives its place to a far bigger change close by, and a change none of whose first few pages opens leaves the rest for a click. The latest is looked at again each time a page of it gets an address, and is said to be ready once that look has ended ([run](../runs/2026-12-24-other-apps.md)).

Since then (24 December 2026): the rows show no number; each still has its own (`data-n` on its mark), for the order they are built in.

Since then (24 December 2026): code behind the pages counts as touching one, also where no page is known to use it (a webhook, a new setting, the check before pages open), since [every backend change says something](2026-12-23-backend-changes-design.md).

Since then (24 December 2026, later): an open page's list is those of the changes shown that touched it, no longer its whole history ([fixed five](2026-12-24-fixed-five-design.md), which also says what is still to build). The five are fixed once all are ready and never picked again, and a change made since is added in place of taking row 1: **They hold still** below reads differently now.

Since then (24 December 2026): a click on a change opens every page it changed before and after in the tree's place, where it put the tree at that change; the reel under the tree still does. One still being built goes next all the same.

Since then (30 December 2026): **Choosing other stops, or more than five** is no longer left out: a person can have any change between the five built ([build between](2026-12-30-build-between-design.md)).

## Why

On a new install the garden works through a history nobody asked for: the newest 20 changes compared in every journey, back to 200 while few show something, then the trees and pictures of up to 60 days. The list down the left grows and shifts for minutes while that runs. A person wants to see two things at once, the app as it is and what was just done to it, and after that a sense of how it got here. Five changes give that.

## What a person sees

**Changes** has five rows, oldest at the top and newest at the foot, as now:

| Row | Which change |
|---|---|
| 5, **First** | the first one that touched a page |
| 4 | the middle between 5 and 3 |
| 3 | the middle between 5 and 1 |
| 2 | the middle between 3 and 1 |
| 1, **Latest** | the newest one that touched a page |

- A row is one change, a prompt or a commit, drawn as its card is today: who, the words, the date, a button for each page it changed.
- **Clicking a row** puts the tree at that change, the app as that change left it, and opens its card. It takes over from the day's button. Row 1 is **Live**.
- **Clicking a page** on a row opens it before and after, as now.
- **A row not ready** is listed with its words from the moment the five are picked, and says **Building**. Clicking it moves it to the front of the queue; what is on screen stays until it is ready. One that can't be built says why.
- **The reel under the tree** has the same five stops in place of days, all in view, each in a place of its own. It stands still: a date is clicked, the node moves to it, and nothing is dragged.
- **A scroll never changes the tree** (decided while it was built, in place of a scroll that went from stop to stop). Over the tree it zooms, and over the list it scrolls the list.
- With fewer than five changes there are fewer rows, numbered from 1, the oldest still **First**. With one there is no reel.

Gone: reading back through older changes, "Loading history…", "Comparing older changes…", the day headers as buttons, and the rows between the stops. Those changes are still found on the pages they changed: an open page's own list keeps its full history and compares as it does today.

No new button, step or setting.

## Picking the five

A new module, `src/change-stops.mjs`, with no I/O: `pickStops(changes, { held, alike, weight })` takes the history newest first and gives the stops.

- **What counts.** A change with a page (`pages` or `pagesBehind`), or to the code of a named [behaviour example](../guide/behaviour.md), which may be on no page's own list, and two versions to compare. Not one whose files draw nothing (`undrawn`), nor one that only reformats code (`formattingOnly`), which the garden already knows without a browser. The app's first commit counts: its pages are **New**.
- **The middle is by place, not date.** Of `n` changes counted, newest at 0, the stops are at 0, (n-1)/4, (n-1)/2, 3(n-1)/4 and n-1, rounded. 41 changes give #41, #31, #21, #11 and #1.
- **One that turns out to look the same** before and after in every journey, with no rule or behaviour changed, gives its place to a neighbour not yet tried, of the six on each side: the one whose code changed most of what is drawn (elements, classes, text) first, and one that changed the app's packages last, since two sets of them have to be installed. Where two are alike in that, the nearer goes first, and of those the older. The code only says which to open first, never that one shows nothing. Latest gives way to the next newest instead, whatever it changed. At most two tries a stop (three for Latest) and never past the next stop, then the first pick stays and says it looks the same. One whose version couldn't be opened keeps its place and says why: nothing of it was seen, so nothing says it looks the same. A prompt always keeps its place, as the person's own words.
- **One between that changed next to nothing of what is drawn** gives its place away without being opened, where one close by changed far more: under 20 elements, classes and pieces of text against 60 or more (`SLIGHT`, `PLENTY`). Close by is a quarter of the way to the next stop, and six places at most, so in a history of fewer than 17 changes the picks stay where they are. How much each changed is read from the code in one go, once the whole history is in. Never Latest or First, a prompt, or one a behaviour example is of. If none close by is that much bigger, or the two tried look the same, it is compared itself.
- **One whose code shows only once somebody touches the page** (a colour under the pointer, a transition) gives its place away without being opened. If no neighbour takes it, it is compared after all.
- **They hold still.** The picks are kept in `<out>/stops.json` (`{ version: 1, of: n, base, alike, weights }`: the picks, those that turned out to look the same, and how much of what is drawn they and those close by changed). A new change becomes row 1 at once and the old row 1 leaves. Rows 2 to 4 are picked again only when the history has grown by a quarter since (`n >= 1.25 * of`), when one of them is no longer in the history, or while there are fewer than five. So a commit builds one stop, not four.

Row 1 can be picked from the newest 20 changes, before the whole history is read. The other four wait for all of it. A newest change that is a prompt also waits, since a prompt's versions are only to be trusted once the history is whole.

## The order of work

| Step | What is built | Starts when |
|---|---|---|
| 1a | the latest tree and its pictures | at once, as today |
| 1b | stop 1 before and after | the tree is out, the app answers and stop 1 is picked, no longer once Visitor's pictures are in |
| 2 | stop 2: its before and after, then its tree and pictures | 1a and 1b are done |
| 3 to 5 | stops 3, 4, 5, each the same way | the stop before has been compared: its tree is drawn meanwhile |

- Within a stop the comparison goes first, so no tree is drawn for a pick that gives its place away, and the tree's pictures are taken in the copy of the app the comparison left running. One tree at a time, and no comparison further ahead than the next. A stop somebody clicked has its tree first.
- A stop is ready when its tree has pictures and its first pages have been compared, or all of them where those showed nothing. Where none of the first few opened at all, the rest are left for a click: the version is as shut to them. The rest of its pages are compared when they are opened.
- Journeys keep their order, Visitor first. Stop 1 says Building until it shows something or every journey's pictures are in, since the journey that can open its pages may still be on its way. Stop 1 is looked at again when a sign-in or a demo login gets a user in, as now.
- A row clicked goes next. A comparison somebody opened still goes before everything.
- What is kept on disk (`compare/`, `time/<commit>/`) is used as it is, so a restart builds only what is missing.
- A stop that can't be built doesn't hold up the next.

**In code.** `src/host/core.mjs` runs the steps in place of `prefetchDue` then `readDaysAhead`. The visual history is handed the stops and compares those, in `src/host/stops.mjs`, so `WINDOW`, `SHOWN`, `FURTHER` and `further()` go; a page's own history is compared as its changes are opened. `warmDays` in `src/garden.mjs` becomes a call that builds one version, and `PAST_DAYS_AHEAD` goes. Behaviour examples run for the five and for a page's own history. `daysOf` leaves the host with `VIBEGARDEN_DAYS`; `dayEntries` stays for the bench. The stops travel with the list of changes on its own channel, which then carries five rows and each one's state (`building`, `ready`, or why not).

**In the viewer.** `changes.js` loses its paging. `time.js` goes by commit in place of day: `timeStops` are the stops sent. The Timeline (`shell.js`) shows the five.

`VIBEGARDEN_WARM_PICTURES=0` still means no old trees ahead of a click.

## Where it differs

- **A builder's preview** compares the five, and builds an old tree only when its row is clicked, as today: its machine is small.
- **A garden that takes no pictures** lists the five and compares a page as it is opened, as today.
- **A saved file** lists the five picked by place alone, with no old trees.

## Risk: step 1 side by side

The first before and after waits for Visitor's pictures today so that the two don't fight for the machine. Work begun beside the comparisons has cost before: reading old versions with the history put the first before and after from 62 to 86 s ([time machine](2026-12-21-time-machine-design.md#kept-and-built-from-neighbours-21-december-2026-later)).

So it is measured, old code and new in turn, on the made-up app and the real one: when the tree's pictures are all in, when the first before and after shows, and when all five stops are ready. If the tree's pictures come in clearly later, they get priority: both still start at once, and stop 1 opens one page at a time until Visitor's pictures are in.

Measured ([run note](../runs/2026-12-23-five-stops.md)): the pictures come somewhat later and the first before and after sooner. The one page at a time was built, made no clear difference to either, and was taken out again.

## Done when

- A fresh install shows the tree and the latest change's before and after without either waiting for the other, then stops 2, 3, 4 and 5 in that order.
- Nothing else is compared or built until a person opens it.
- A restart builds nothing that was ready. A new commit builds row 1 alone.
- Tests: `test/change-stops.test.mjs` for the picking (0, 1, 2, 4, 5 and 41 changes, a neighbour taking a place, picks held and picked again); the order of work and the click that jumps the queue; the five rows, their states and the reel in a real browser. Those for paging, the window and days are changed or removed, each named in the commit.
- Looked at on the sample preview and the lab at 1440, 1000 and 390 px, and the lab's garden grown from zero with its timings in `docs/runs/`.
- README, the skill, [words](../words.md) and [architecture](../architecture.md) say the same.

## Beside the work that was in hand on `uiux`

The branch held changes to the reel, in `time.js`, `viewer.css` and `test/time-machine.test.mjs`. The trunk's "ago" and the new carving stay; the green trail towards the next stop goes with the scroll it followed. The part that tied the reel to the list's scroll (`timePast`, `listStop`, `dayRest`) is replaced, since the list no longer leads. That work was committed first, then `main` merged in for the [sooner first result](https://github.com/lunox-work/vibegarden/pull/126), and this is built on top.

## Not here

- One running copy for both a stop's tree and its after side. It would save a start per stop, and can follow once the timings say what a start costs here.
- Choosing other stops, or more than five.
