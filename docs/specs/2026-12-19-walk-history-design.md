# Walk the history: comparisons ahead by version, not by change

Status: built 20 December 2026, released in 0.6.10, on top of [warm copies](2026-12-19-warm-copies-design.md), [faster history](2026-12-19-faster-history-design.md) and [faster to ten](2026-12-19-faster-to-ten-design.md). Measured in [the run note](../runs/2026-12-20-walk-history.md). On the lab's app from zero, ten changes worth opening came in 772 s, where they had taken 1,468 s, and none came in late. That is short of the 8 minutes aimed at, because the walk waits on installs. Where the build differs from the design below, and what "Measure, then decide" came to, is under [Built](#built).

Since then (23 December 2026, later): the changes compared beforehand are the five shown, one after another, so there is no window to fill and no `SHOWN` to reach ([five stops](2026-12-23-five-stops-design.md)). The walk by version stands.

Since then (23 December 2026): a page is compared as soon as both its sides are in, not once its version's last page is, and where every version left needs packages of its own, a version's are installed only once the one before it is up ([timed](../runs/2026-12-23-first-result-sooner.md)).

## Why

On the lab's app, a garden grown from zero lists its tenth change worth opening after 24.5 minutes. Over that whole run, comparing ahead took 1,476 s for 37 changes, about 40 s a change: 22 of them took 30 s or less, the slowest 180 s, and 25 of the 37 showed nothing.

A prototype shows what the same work can cost. It keeps one Vite dev server running in one worktree, linked to a package set already installed, and for each version runs `git checkout --force --detach`, opens four pages in four tabs of one browser context, waits for the network to go quiet and takes a picture.

| | prototype | the garden now |
|---|---|---|
| dev server listening | 0.7–1.6 s | 1.7–1.9 s on a set used before; 28–45 s on one just installed |
| first version, four pages | 1.7–2.4 s | — |
| each later version, four pages | 1.1–1.6 s (switch 0.03 s) | 4–30 s for most changes (one to seven pages), up to 180 s |
| ten versions (six changes), four pages each | 13.2 s | not run on the same six; at the run’s 40 s a change, about 4 min |

So neither Vite nor the browser is the slow part. The time goes on how the garden gets a version running and how it orders the work.

## Compared: the fast way, the careful way, and both

The prototype is fast and the garden's capture is careful. Each was run on the 34 changes the garden's last run compared for Visitor (126 pages, 238 page sides over 57 versions and 8 package sets), where the garden's own answer is known: 22 pages "ready" and 104 "same". Every side was taken twice, to see whether a second look at one version gives the same page.

| | the garden at `854e458` | the prototype: a picture once the network is quiet | the same, pictures taken until two in a row match | the prototype's walk with the garden's capture |
|---|---|---|---|---|
| time for the 238 sides, four tabs | 1,176 s (with its installs and outlines) | 158 s, and 18 s for 8 server starts | 171 s, and 46 s for 8 starts | 338 s, and 8 s for 8 starts |
| pages that changed between two looks at one version | — | 72 of 126 | 61 of 126 | 1 of 126 |
| of the 22 pages that differ, found to differ | 22 | 22 | 21 | 22 |
| of the 104 pages that are the same, called different | 0 | 54 | 50 | 59 have other HTML and need an outline to say; 45 are the same byte for byte |
| of the 22 changes that show nothing, cleared with no outline | — | not counted | 1 | 12 |
| load on the machine | — | 12 | 11–16 | 4–10 |

What this says:

- **The picture can't be trusted, and waiting doesn't mend it.** The app draws sample data anew on every load, so two pictures of one version differ on half its pages. As a first look to pick which pages deserve a careful copy it clears one change in 22, and once it missed a page that does differ. It is not adopted, not even to order the work.
- **The garden's capture is what makes two versions comparable.** It pins the clock and freezes the page, and its copy of a version is the same from one look to the next. It is kept whole, with its waits.
- **The speed is in the walk, not in the picture.** The same capture inside the walk took 346 s where the garden took 1,176 s for the same pages: 3.4 times faster, before anything else in this spec. The walk's time does not include the outlines (81 pairs here, about a second each, two at a time beside the walk) or any install (every set was already kept).
- **The capture is now the largest part.** In the walk a careful side costs about 5.7 s of a tab's time against 2.7 s for the picture. What is left to gain is in running more of them at once and in the "new tab" before each, which is why those two are in "Measure, then decide".

So this spec takes the walk from the prototype (versions in commit order, a server that stays up, a visit that takes every page wanted of a version, one browser) and the capture, the outlines and every rule of evidence from the garden.

The harness for these runs is `out/walk/look.mjs` in this worktree (untracked scratch): `node out/walk/look.mjs <app repo> <folder of kept sets> <the run's debug log>`, with `CAREFUL=1` for the garden's capture and `SETTLE=<ms>` for the matching pictures. It is the model for `--ahead` below.

## What the time goes on now

Measured with `scripts/bench-compare.mjs` on eight changes (221 s in all), and read from the code. The bench opens changes as a person does, so the first four rows are measured there and the rest are read from the code path comparisons ahead take (`aheadAll` → `aheadOf` → `open` → `takeVersion` in `src/visual-history.mjs`). Measure each on that path before changing it (see [Compare](#compare)).

1. **Dev servers started again and again.** 12 starts for 8 changes, 171 s. A switch restarts the server when the diff between the copy's version and the next has any file in `STARTS_WITH` (`switchTo` in `src/change-copy.mjs`), and `package.json` is one. Comparisons ahead go by likelihood inside a block of 20, not by commit, so nearly every switch crosses a dependency bump and restarts.
2. **Cold starts beside installs.** The four slowest starts (45, 45, 28 and 28 s) were on sets just installed, two copies starting at once while another install ran. The same start on a set used before takes under 2 s. Vite's own dependency build is not the cause: forced (`--force`), the first page still came in 1.9 s.
3. **Installs inside a change's turn.** 77 s. A change waits for its own versions' packages inside its deadline, and only the next change's are installed ahead (`installAhead`).
4. **One page side at a time costs 3.4–7.5 s.** A new browser context for each page ("a new tab", 0.5–4.3 s under load), the network going quiet (about 1.2 s), the page standing still (0.7 s) and freezing it (0.8 s).
5. **A browser for every `open()`.** Each call launches one and closes it, so each part of each change of each journey does.
6. **Outlines one after another.** `open()` outlines its pairs in a loop, about 1–1.5 s each, before the change is said.
7. **A version shared by two changes is visited twice,** once as the newer change's before and once as the older one's after. Its pages aren't taken twice (the store and `taking` see to that), but the copy is switched to it twice, far apart.
8. **Waiting for the pictures.** The walk of the last run waited 166 s for a journey's pictures before its second change (`lanesRest`).

## What changes

Comparisons ahead stop going change by change. Per block of the window they collect the versions the block's changes need, and walk them in commit order in a copy that stays up. A change is settled once both of its versions are in. A person opening a change is answered as now (`open`), and goes first.

### 1. The plan of a block

For each picked change of the block and each journey, the jobs are made as `aheadOf` makes them now: the same pages, `jobOf`, `tried`, `noCopy`, the lost ones said at once, the weight order and `FIRST_PAGES`. What changes is what is done with them. Every side still needed (`look(job).need`) becomes a want of its version, so the plan is a map from version key to the wants of every change and journey that needs it. A want two changes share (same capture key) is in it once.

Only versions a warm copy can show are walked (`warm.fits`, and no demo login that needs a copy of its own, `copied`). Any other job goes through `aheadOf` as now, after the walk of its block.

### 2. The order

- Versions are put in groups by the packages they run on: those installed for the app (same or near enough), a kept set that is near enough, or a set of their own still to install. `change-fit.mjs` and `suits` already answer this; the plan asks them once per version.
- Groups that need no install are walked first. A group whose set is being installed is walked when the set is whole (see 5).
- Inside a group, versions go in commit order, newest first. Each switch then crosses one change's diff, and the newest changes settle first.
- `likelihood` no longer orders changes inside a block. It still orders which set is installed first: the one the likeliest unsettled changes need.
- Blocks stay as they are: 20 changes of the window, newest block first, and `further()` still goes back until `SHOWN` changes show something.

### 3. A visit

One visit to a version takes every want the plan has for it, across changes and journeys, in one `warm.with`: up to `TABS` pages at a time, each kept as now (`keep`, `madeAlike`, `loose`). `takeVersion` already does this for one change's wants and needs little more than to be given the plan's.

After a visit, every job whose two sides are now in goes to the outlines (see 6) and is then noted (`note`) and said (`say`). A change with nothing left in the plan is finished.

**First pages, then the rest.** The walk has two passes over a block. The first takes each change's first pages (the lost ones and `FIRST_PAGES`, as now). After it, a change with a page that shows something has its other pages put in `later`, as now. The second pass takes the other pages of the changes where nothing showed. A block's second pass runs before the next block's first.

### 4. A server that isn't started again for nothing

`switchTo` restarts for `package.json` only where the dev server would read the difference. With the copy's packages already judged to suit the version (`suits`), a difference in these top-level keys alone is passed over: `dependencies`, `devDependencies`, `peerDependencies`, `optionalDependencies`, `version`, `packageManager`, `engines`, `name`, `description`, `license`, `author`, `repository`, `keywords`, `homepage`, `bugs`, `private`, and `scripts` where `dev` and `predev` are the same on both sides. Any other key that differs restarts, as does every other file in `STARTS_WITH`.

This holds only if the pages copied are the same as with a restart. Check it with `--stable` (see [Compare](#compare)) on changes that cross a dependency bump. If a version's page reloads as Vite finds a dependency it hadn't built ("new dependencies optimized"), the capture must wait that out or the rule goes back to restarting; say which in the spec once known.

### 5. Installs on their own track

When a block is planned, the sets its groups need are installed in the background, one at a time, in the order of 2 (`warm.ahead` already installs a version's set from its package files alone). This replaces `installAhead` and the second round of `aheadAll`: there is no round "with installs" any more, and no change waits for an install inside a deadline.

- A group is walked once its set is whole. Until then the walker takes other groups, then the next block's groups that need none.
- A set that can't be installed gives its changes the state they get now (`left` with `NEEDS_PACKAGES` where it was never tried, `failed` with the installer's first line where it was), said once for the change (`whole`).
- **One heavy thing at a time.** An install and a copy's first start on a set don't run together: the installer waits while a copy is being raised, and a copy isn't raised while an install runs unless a person is waiting for it. The first start on a new set also asks the app's modules ahead (`buildAhead`), so its first page doesn't pay for that.

### 6. One browser, and outlines beside the walk

- The walk launches one browser and keeps it until it ends or is stopped. `takeVersion` and `outline` are given it. `open()` for a person keeps launching its own, as now.
- Outlines leave the walker's path: a pair whose sides are in is queued, and up to two are outlined at a time in the walk's browser while the walker switches to the next version. A change is said when its outlines are done, so `settled` is never ahead of `store.boxes`.

### 7. Deadlines

- A visit has `compareMs` (90 s). One that runs out marks the wants it didn't take as today (`LATE_ONE`), and the changes waiting on them `late`.
- `LATE_RUN` counts visits in a row that ran out, and ends the walk as now, leaving the list as it is.
- Installs have no part in a visit's deadline. The doubled deadline for installs goes.

### 8. What stays as it is

- **Evidence.** Every page is loaded fresh in a context of its own after the switch is seen by the dev server (`?vibegarden-seen`), never patched in place. A version on packages that are only near enough stays `loose` and says "This version’s packages may differ from the ones it ran with." A version that can't be opened says why. Nothing is called the same without both sides copied.
- **The capture, whole.** Shorter waits were measured and dropped in [faster history](2026-12-19-faster-history-design.md), and the prototype's picture was measured and dropped here (see "Compared"). `capture` and `freeze` in `src/change-capture.mjs` are not changed.
- **Who goes first.** A comparison a person waits for (`answering`) stops the walk between visits. `lanesRest`, `ready()`, `wanted` and `away` are checked between visits as they are between changes now.
- **What the page is told.** `comparisons` keeps its shape (`settled`, `why`, `whole`, `ahead`, `words`, `rules`, `later`, `asVisitor`). The viewer needs no change. `rulesAhead` stays.
- **Two copies at most.** The walker uses one and leaves the other for a person. A second walker on another group is in "Measure, then decide".

## Built

What differs from the design below:

- **The order** (2): in each part of a pass, the likeliest change's visits go first, and then the history's order, newest first. A visit is as likely as the likeliest change it serves, so a change's two sides stay one after the other. Strictly newest first, the bench's first change showing something came at 103–107 s, after a run of upkeep changes that show nothing. With the likeliest first it came at 46–60 s, and the totals stayed within the runs' spread. The installs go in the same order.
- **Every job is walked** (1): `aheadOf` is gone. A version that runs in a folder of its own (a demo login that needs a copy of its own, an app warm copies can't take) is a visit like any other, with its start counted as a heavy thing.
- **The capture changed in one place** (8): `--stable` found a dashboard whose chart drew its bars from `Math.random`, and a side whose bars had moved over by one. With one run of random numbers for the whole page, a module that ran a moment sooner or later took another's number. Each of the app's files now draws its own numbers, keyed by its path without a dev server's query or a build's hash, and the store's version went up. The waits and the freeze are as they were.
- **Installs after the copy** (5): in the first run of the lab from zero, a pass started its installs as soon as it was planned, and the walk's first copy waited behind one. The installs now begin once the walk has a copy running, or once only versions that need an install are left.
- **The `package.json` rule** (4): across the bench's 37 switches the dev server was started again twice, and every side was copied byte for byte as in the run before. No page was seen reloaded by Vite finding a new dependency.

Measure, then decide:

- **A second walker: dropped.** 300 s against 275 and 295 s with one. The two walkers kept taking each other's copy, so dev servers started 13 times against 2.
- **More tabs: not built.** A visit averaged 3.5 pages, under its 4 tabs.
- **Contexts made ahead: not built.** "A new tab" came to 34–92 s over 140 sides opened four at a time, so it could save at most about 20 s of a 275 s run.
- **Walking beside the pictures: not built.** The lab run waited 7.7 s for pictures in all.

## Measure, then decide

Each of these is built only if its own measure says so, and kept only if `--stable` holds. Say in this spec which were kept and which dropped, with the numbers, as [faster history](2026-12-19-faster-history-design.md) does.

- **Walking beside the pictures.** The walk now takes one copy and a few tabs. Measure the pictures' own time with the walk running against waiting for them (`lanesRest`), on the lab from zero.
- **A second walker** in the other copy on another group, while nobody is answering.
- **Contexts made ahead.** The next page's browser context made while the current one settles, so "a new tab" isn't waited for. The context is still used for one page only.
- **More tabs** (`TABS` 4 → 6 or 8) inside a walk's visit.

## Compare

The same checks before and after, on the same machine, with the load said (`uptime`). The machine is shared, so judge each step by its own phases and run each side at least twice.

1. **A bench of comparisons ahead.** `scripts/bench-compare.mjs` opens changes as a person does. Add `--ahead`: the newest `--n` changes with a page are compared beforehand from an empty folder (`prefetch`), and it prints the time to each change settled, the phases from the work log (starts, switches, installs, tabs, waits, outlines), and how many dev-server starts, restarts and visits there were. `--json` keeps each side's copy as now, so `--stable <earlier run>` checks that every side is copied exactly as before. Run it at `8020a20` first: that is the baseline.
2. **The same states.** For the same changes and journeys, `settled`, `why`, `whole`, `later` and `rules` after the walk are what they were before it. Every difference is listed and explained in the run note as an improvement or a regression. An unexplained one is a bug.
3. **The lab from zero.** `npm run lab -- reset --keep`, then `VIBEGARDEN_DEBUG=1 npm run lab`, recorded as the earlier runs were (the recorder reads the garden's event stream and prints the time to the tree, the first change listed, and each change that shows something). The run to beat, at `854e458`:

| | at `854e458` | with the walk |
|---|---|---|
| tree drawn | 4.3 s | |
| first change listed (a rule) | 49.5 s | |
| first page that opens | 449 s | |
| five changes | 1084 s | |
| ten changes | 1468 s | |
| changes compared, and time comparing (whole run) | 37 in 1,476 s | |
| late | 1 | |
| dev-server starts and restarts | not counted | |

The aim, from the run in "Compared": comparing ahead at least three times faster for the same changes (the 34 above in under 7 minutes with their outlines, where they took 19.6), ten changes worth opening in under 8 minutes from zero on that app, none late, and the same states. Say what was reached, whatever it is.

4. **The suites the repo asks for** after changes to the scan, graph or pictures: the app suite, and the lab grown from zero with its timings ([development](../development.md#tests)).

## Tests

In `test/visual-history.test.mjs`, `test/change-index.test.mjs` and `test/change-copy.test.mjs`, with the fixtures those files already have:

- Two changes that share a version: the copy is switched to it once, and both changes settle.
- A block's versions are visited in commit order, newest first, whatever the changes' likelihood.
- A version whose set isn't installed is walked after the ones that need none, once its set is whole, and nothing waits for the install inside a deadline.
- A set that fails to install leaves its changes `failed` with the installer's line, and the walk goes on.
- A switch across a dependency bump the copy's packages suit doesn't restart the server; one across a changed `type`, `dev` script or `vite.config` does.
- The first pass takes each change's first pages; the others are in `later` where one showed something, and are taken in the second pass where none did.
- A visit that runs out is `late` for the changes waiting on it; three in a row end the walk and the list stays.
- A person's comparison is answered between two visits, not after the walk.
- Outlines run beside the walk, and no change is said before its outlines are done.
- The existing tests of `aheadOf`'s outcomes keep passing, or change only where this spec changes the behaviour; say which in the commit.

## Where it goes

- `src/visual-history.mjs`: the plan and the walk beside `aheadOf`, called from `aheadAll` per block; `takeVersion` given wants across changes and a browser; the outline queue; `installAhead` and the installs round removed. The file is 1,227 lines, so the plan and the walk's order go in a module of their own (`src/change-walk.mjs`: pure functions from jobs and fits to groups and an order, tested without a browser).
- `src/change-copy.mjs`: the `package.json` rule in `switchTo`; the install track and "one heavy thing at a time" in `createWarmCopies`.
- `scripts/bench-compare.mjs`: `--ahead`.
- Docs: the rows for these modules in [architecture](../architecture.md), the README's line on comparisons and the skill where they describe the order or the installs, a note in `docs/runs/` with the tables above filled in, and `Since then:` lines in the three specs this builds on. No word a person sees changes; if one does, [Words people see](../words.md) first.

## Not in this

- Shorter capture waits or a page context shared by several pages.
- A quick picture before the careful copy, to pick or order pages. Measured and dropped: see "Compared".
- A walk for an app that isn't Vite, or for a demo login that needs a copy of its own. Those go through `aheadOf` as now.
- Comparisons a person opens (`open`), beyond being given the walk's results.
- Starting the dev server without its package manager where the script isn't Vite alone.
