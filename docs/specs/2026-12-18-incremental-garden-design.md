# A garden that grows in the open

Status: built 18 December 2026, released in 0.6.2.

Since then: re-measured the same day on four other real apps and the app suite, and changed where they showed it wrong; see [After the re-measure](#after-the-re-measure). Those changes were then run on the same apps, and what that found was changed too; see [After the runs on real apps](#after-the-runs-on-real-apps), which changes when the prefetch waits.
Since then (18 December 2026): Changes lists a change once it has something to show again, grey while the garden still means to look at it, and a changed page opens only once it is compared; the garden compares the newest 20 changes in every journey, and older ones as they are read back ([only what has loaded, again](2026-12-18-loaded-again-design.md)). “Every change is listed”, “no grey rows” and the prefetch of five below are how it was.
Since then (19 December 2026): a version of a Vite app is shown in a warm copy, one dev server kept running and switched from version to version, where its packages fit one; a folder of its own for each version, as below, is the fallback ([warm copies](2026-12-19-warm-copies-design.md)).
Since then (23 December 2026): the channel for changes carries the five shown; `changesPage` and reading back through older ones are gone ([five stops](2026-12-23-five-stops-design.md)).
Since then (24 December 2026): a page with no before and after isn't shown on its change's card at all, and the card says nothing of it, at rest or opened; it was its name with no button, and why. The page's own list leaves the change out too.

Since then: a comparison made beforehand has 180 s for each version, in place of 90 (24 December); one somebody asked for still has 90 s to its answer. After Visitor's newest changes, those of each signed-in journey the person asked a copy for are compared beforehand too, on the pages its demo login opened, one change at a time within the same 90 s ([D4](2026-12-18-sign-in-that-holds-design.md#d4-before-and-after-behind-a-sign-in)).

One command, one tree at once, the latest changes right after it, everything else arriving in the background, and no wait without an end. Before this, a bare `vibegarden` read the code, the dates and the whole history before it opened the browser, the list of changes waited for a background index of every comparison, every journey was pictured in one pass, so one slow sign-in held them all, and several waits had no end. What was measured before is in [the run note](../runs/2026-12-18-incremental-garden.md).

It changes parts of three earlier records, each with a `Since then:` line: [only what has loaded](2026-12-16-loaded-only-design.md), before and after, ready in the background (since deleted; its lasting decisions are in [architecture](../architecture.md#decisions)) and [an old version's own packages](2026-12-16-old-packages-design.md).

## What the person sees, in order

| When | What |
|---|---|
| At once | `vibegarden` at a terminal finds the running app, starts the proxy, prints the garden's address and opens the browser. Nothing is read first. |
| Under a second | The page paints from a graph with no pages (`garden.shell`): the app's folder name, Visitor, "Reading the code…" in the footer. The stream's first message arrives at once. |
| After the route scan | The first real graph: every journey's tree from the code, every page with its name, node and search result, open to a click. Saved sign-ins and saved pictures are already on it, so no journey is wrongly said to need a sign-in. The viewer opens on the journey chosen last time if it has pages to show now, else on the first that has. |
| A moment later | **Changes** lists the newest 20 changes, from one short read of git. Every change is listed, a question and a change no page shows among them. The list is never emptied or hidden while the garden runs; older changes come in pages of 100 as the list is scrolled back. |
| Next | What else the code says lands on the same graph, each by itself: the app's name, its icon, when each page last changed, the settings, which pages can't redirect, addresses spelled in the code. The whole history is read in the background. In the terminal the summary follows, and `flow.json` and `index.html` are saved once the history is read. |
| Then | Visitor's pictures, first and alone, with all four tabs. Then each other journey by itself, saying where it is: waiting its turn, being pictured, stopped (with why, and **Try again**), or in need of a sign-in. A slow or failing sign-in holds only its own journey. |
| After Visitor's pictures | Before and after for the newest five changes of Visitor's journey, one change at a time. Every other comparison is made when the person opens it, within 90 seconds, and ends in the two pages or in a sentence with **Try again**. |

## Stages of the engine

`createGarden` in `src/garden.mjs`:

1. **Shell.** `garden.shell`: no I/O, the same `name` as every later graph, `shell: true`.
2. **Tree.** The scan, beside the saved sign-ins, the saved pictures and the addresses seen while browsing; built and published (`treeDone()`). No git process and no browser before it.
3. **Facts** (`readFacts`), all at once, each published when it changes what the graph says: name, icon, `redirectFree`, addresses in the code, settings, dates from git, the first commit's date. `start()` resolves here, as it always has: everything read from the code is on the graph. One that fails is logged and the rest go on.
4. **The newest changes** (`readHead`), started with the tree: `buildChanges` with `limit: 20`.
5. **The whole history** (`readHistory`): the archive of prompts, then `buildChanges`, within 120 s.
6. **Picture lanes** (below), once the facts are in and the app answers.
7. **The prefetch of five**, started by the host once Visitor's lane has ended (`garden.firstLeafed`).

A code change publishes the tree again first, then what changed in the rest. The history is read again only when git's HEAD log, a Claude Code session or the route paths changed.

## Changes off the graph

The history was most of what a graph weighed, and it was sent with every picture. A live graph now carries no `changes`. The garden has:

- `garden.changes`: `{ key, list, more, reading, failed }`. `list` is the newest 20 in the viewer's shape (no recipes, a prompt's words cut, `logic` where `settings.behavior` matches). `reading` is true while nothing is listed yet and something will be (git has a commit), and while a failed read is tried again. `more`: older changes exist, or the whole read is still going. `failed`: "The app’s history couldn’t be read." or null. `key` changes whenever any of that does, and when the whole history lands or reads differently.
- `garden.changesPage({ before, n })`: the changes older than the one with id `before`, `n` of them (1 to 100). `{ list: [], more: true, reading: true }` while the whole read is still running; null for an id it doesn't know.
- `garden.changesList()`, the whole list, for a saved file; `garden.changesAgain()`, a failed read started again; `garden.historySoFar()`, `{ changes, full }` with recipes and never waited for (the newest 20 alone are `full: false`: their prompt recipes aren't to be trusted).

`buildChanges` reads every commit's parents in one `git rev-list --parents --timestamp HEAD` and walks merges in memory, where it had run one git process per merge. A commit's recipe carries its first parent (`recipe.parent`), so `comparisonVersions` asks git nothing for it. Page dates come from one `git log --name-only` with no pathspecs, matched in memory.

The saved `flow.json` and `index.html` still carry `graph.changes`, the whole list: the CLI adds it when it saves.

### In the viewer

The list is held by id in `src/viewer/ready.js` (`allChanges()`), seeded from `LIVE.changes`, or from `graph.changes` in a saved file. A new head replaces rows with the same id and adds new ones; every other row in hand stays. When the head moves while older pages are held, those are read again quietly and swapped in, so a change the history lost goes then and not before. The panel closes itself only when the history turned out empty.

A changed page is a button unless the host has said otherwise: one it hasn't looked at opens and is compared then. A page that looks the same is left out of the card, as before. One with no before and after is its name with no button, and the open card says "No before and after for Pricing: <reason>". There are no grey rows and no grey bars.

## The stream and the endpoints

Every message on `/vibegarden/events` carries `stage` and `notice`.

| Key | When | Shape |
|---|---|---|
| `graph` | the stream doesn't have this graph yet | the graph, without changes |
| `changes` | on connect, and whenever `garden.changes.key` is new to this stream | `{ key, list, more, reading, failed }` |
| `picturing` | with every snapshot | `{ role, page, pages, done, total }` for the lane in hand, null between passes |
| `comparisons` | where the garden has a visual history | `{ going, pages, why, whole?, prefetch?, words, rules, logic? }` |
| `beat` | every 5 s | a counter |

- On connect one message is written at once, even with no graph.
- `GET /vibegarden/` answers at once with the garden's graph, else its shell. The page's `LIVE` carries `changes` and `changesUrl`.
- `GET /vibegarden/changes`, under the same checks as a page's history: with no query, `garden.changes` (and a failed read starts again); with `?before=<id>&n=<1..100>`, `{ list, more, reading }`; 404 for an id the garden doesn't know.
- `comparisons.pages[change][journey][path]` is `ready`, `rule`, `same`, `unsure`, `new`, `gone`, `none` or `signin`. **Absent means not looked at yet.** `comparisons.why[change][journey][path]` is the sentence for a `none`. `going` is true only while the prefetch runs.
- `POST /vibegarden/mend/retry` with `{ role }` and no `paths` starts that journey's lane again.
- `host.close()` returns a promise: the visual history, the logic history and the garden closed, worktrees removed.

A failed start is the notice while there is no graph: "Vibegarden couldn't read the app: <first line>. Save a file in the app or reload this page to try again."

## Picture lanes

A pass goes journey by journey, each a lane of its own in the garden's one kept browser (`keptBrowser` in `src/browser.mjs`, launched on first use, never installing), with all four tabs. Visitor's is first, and nothing about a sign-in or a demo login is read before it; then the journeys with a saved sign-in, then those a demo login may open. What is to be tried again (a page that failed, a lane that did, a copy of the app) comes after every lane has had its first go.

Each account journey says where its lane is, as `role.filling` on the graph: `{ state, done, of, why? }`, with `state` one of `queued`, `taking`, `done`, `stopped`, `needs-signin`. It is absent for a context (Owner), where pictures are off, with no browser, and while the app isn't answering. A change of state or of `why` is a new graph object, so every stream hears of it.

A lane has a deadline: a minute, or eight seconds a page where that is more (`LANE_MS`, `LANE_PAGE_MS`), and what it reads before its first page is on it too. Past it the lane is stopped with "It took too long, so the garden stopped.", and the next journey has its turn. A lane whose pass fails with the same first line three times running (`LANE_FAILS`) stops with that line. A stopped lane's pages stay pending. It begins again on **Try again** (`retryJourney`), a sign-in saved for it, `retakePages` naming it, or a change to the code.

`garden.firstLeafed` turns true once Visitor's lane has ended; `garden.leafed` once every lane has.

## Before and after, on demand

The background index of every comparison is gone. `src/visual-history.mjs` makes a comparison when it is asked for (`compare`), with one deadline of 90 s (`COMPARE_MS`) from the request to the answer: the lookup, the versions, an install, both sides. On the deadline the job is stopped, its worktree and dev server are given up to five seconds to end, and both sides answer "Opening both versions took too long, so the garden stopped." with `retry: true`. A comparison that failed for what may pass is not recorded, so its page keeps its button.

By itself the garden makes only the newest five changes (`PREFETCH`) that have a usable recipe and a page of Visitor's journey, once Visitor's pictures are in: one change at a time, all of that change's pages in one start of each version, each change under the same 90 s, and never one whose version needs packages of its own installed. The host asks for it on each new `garden.changes.key` (the newest 20, then the whole history). `compare/index.lock` now guards the prefetch alone.

An old version's own packages are installed only when a person opens a comparison that needs them. An install that can't succeed however often it is tried (a lockfile that doesn't match its `package.json`, one that leaves no packages) is remembered for a day in `<out>/packages-failed.json`.

## Every wait and its end

| Wait | Deadline | End |
|---|---|---|
| The first page | none needed | the shell, at once |
| Dates from git | 3 s, then one read of 30 s | the tree stays; dates land late or not at all |
| The whole history | 120 s | "The app’s history couldn’t be read." with **Try again** |
| A page of older changes | 20 s | "That took too long. Try again." (a button) |
| An open page's changes | 20 s | "That took too long. Try again." |
| A journey's lane | 60 s, or 8 s a page; the same failure three times | "Stopped: <why>" with **Try again**, and **Sign in** where it applies |
| A sign-in check | 20 s on the host, 30 s in the viewer | "That took too long. Try again." The sign-in is neither kept nor held against |
| A mend request | 30 s in the viewer | "That took too long. Try again." |
| Before and after | 90 s on the host; 100 s with no part in the viewer | "Opening both versions took too long, so the garden stopped." with **Try again** |
| The stream | 15 s of silence | "Lost touch with the garden. Trying again…", gone with the next message |
| The app not answering | three missed checks, 2 s apart (the first, for one that never answered) | "Your app isn't running at :PORT", cleared by one answer; the app is looked for again meanwhile |
| Closing | 3 s | the command exits |

In the viewer each deadline reads `LIVE.waits.<name>` with a default (`changes`, `pageHistory`, `mend`, `take`, `first`, `compare`, `silent`, `busy`, `busyTries`), so a test hands shorter ones to `renderHtml` through `live: { waits }`.

## Also fixed

- React Router's descendant routes sit under their `/*` parent, and a parameter may share its segment with fixed text (`/profile/@:user`).
- A `pnpm-workspace.yaml` with an empty `packages:` list is no workspace.
- Worktrees of old versions are removed when the process exits, however it ends.
- A sign-in provider's button is a gate only on a page that says little, and never at a sign-in or sign-up address.
- A heading that an address that doesn't exist shows too is not kept as a page's (and since the re-measure no heading names a page at all).
- The proxy follows the app to another port, and `init` sets up a `next.config` whose export is wrapped.

## Left out

- A piped or CI run going live by itself: a command that doesn't return would hang an agent's shell. `--live` asks for it.
- A not-found screen with no English words still counts as the page opened.
- Installs in the background, and a prefetch wider than five or for another journey.
- Paging the history in the engine: it is still read whole, and only the viewer pages it.
- Lanes in parallel.
- The whole graph is still sent with each picture; without the changes it is small.

## After the re-measure

Three more runs on 2026-12-18, on two Vite apps, a Next and a SvelteKit app and the app suite ([the run note](../runs/2026-12-18-incremental-garden.md#the-re-measure)), found the list and the first tree as designed and these wrong. What changed:

**The app going away.** A page the app never answered for (a refused or reset connection: `noAnswer` in `src/pictures.mjs`) is no try: it is not kept, counts for nothing a demo login is judged by, and is wanted again. A lane it happens in ends as `"down"`: its journey waits its turn again, the garden marks the app down (no `role.filling` meanwhile) and asks again after `pictureRetryMs`. A host that watches the app says so sooner: `garden.appGone()` and `garden.appBack()`, which the proxy calls from its health check (back at every answer). In the viewer an open page then shows its saved picture and says so, with no live frame and no **Edit page**.

**Lanes.** Visitor's pages that failed for what may pass are taken once more straight after its lane, before any other journey; `firstLeafed` turns true after that. `filling.done` counts the pages that answered. A journey whose demo login is `stuck` gets no new sketches until its code changes or a sign-in is saved. A demo login isn't judged by a page Visitor's browser is still trying, and a sketch that didn't load never replaces one with a picture.

**Names.** `page.label` is always the code's; the heading a picture showed is `page.heading`, shown in the card under the pointer.

**The stream.** Every message but a beat carries `app`, the app's origin as its host has it (`host.setApp`, from the proxy at its start and each move, and from the Vite plugin; absent in the Next route), also `LIVE.app` on the page. `changes.reading` is true from the first message until git has been asked for a commit. `comparisons` gains `whole[change]`, the sentence for a change whose version can't be opened at all, in place of one `why` for each journey's page, and `prefetch[change] = { state, why }` (`done`, `left` for want of packages, `late`, `failed`); both are there only when they say something. `status.json` carries `garden`, a fingerprint of the repository's folder and the app's place in it.

**Before and after.** The prefetch picks only changes with a page Visitor's browser opened at an address, waits while any journey's pictures are being taken (`busy`, ten minutes at most), and ends at the first change that takes too long. A page with no address that its journey is sent away from says so ("Visitors are sent to /login, so there is no before and after for Visitor."). A version's dev server counts as started when its port takes a connection; the page being compared is then asked for once and waited for, and what Next compiled is kept for the lane beside Vite's (`.next/cache`, `.next/dev/cache`), through a failed try too. A dev server that stopped says its first error line. Fonts are waited for a little longer, an asset is matched by its decoded path, what wasn't kept is never asked for from the frozen page, and "font changed" is not said of a page frozen without its fonts (store version 9: every kept comparison is taken once more).

**An old version's packages.** A lockfile out of step with its `package.json` no longer ends the comparison: the packages are installed from `package.json` into the kept set and the page says they may differ. Sets are kept across gardens under `<out>/packages/<key>`, installed and removed under a lock file: at most three not in use, none of them unused for 14 days. A version is compared with the lockfile HEAD has, so `init`'s uncommitted edit doesn't make every version another. A failed install says the installer's last error line. More in [an old version's own packages](2026-12-16-old-packages-design.md).

**The scan.** A component is followed through files that only re-export it, and a route file named only from inside a mount stays under that mount: on one of the apps 16 pages that don't exist went and 18 real ones came, an improvement.

**The command.** A port holding another app's garden is no longer reported as "(already open)": this garden takes the next free port. The app is asked at the address its listener is bound to where another process shares its port. The summary says "needs a sign-in", "Stopped" or "Waiting its turn" where that is so, and the saved file is named once it is written, then written again as the journeys end and as the command stops. `init` writes a `next.config.ts` line that passes a strict type-check, and the garden's own requests are kept out of `next dev`'s request log (Next 15.2 on; the cutoff is from memory).

**The viewer.** The newest change's picture stands over its row of buttons, and only once a comparison is known. "Loading history…" shows only while a page is fetched. A failed side says why once, over both pages; five lines come first and the rest behind one button; nothing is outlined until a line is pointed at. A journey's ask stands in a clear corner, its pages open pending with the same buttons, and a stopped lane's pages say so with **Try again**. Page names are there on the first paint. "Lost touch" also comes after two refused reconnects. A reload during a comparison comes back to it. An automatic offer of this browser's sign-in is made once a load, not once a page.

Each cross-file handover above (the loose packages, `whole`, `page.heading`, `app`, the app gone and back) has a test with both ends real in `test/contracts.test.mjs`.

The open ends are in [known issues](../known-issues.md).

## After the runs on real apps

The changes above were run on the two Vite apps, the Next app, the SvelteKit app and the app suite's apps ([the run](../runs/2026-12-18-incremental-garden.md#confirmed-on-real-apps)). Most held. What didn't, and what was decided:

**An app that isn't answering is asked once a hold.** A lane cut by an outage left sketches wanted, and the pass that found the app down scheduled another at once, some 400 asks a second for as long as it was away. A pass that ends with the app down now leaves the next ask to the hold it set (`pictureRetryMs`), or to the host's `appBack`.

**When the prefetch waits.** `busy` is `garden.lanesPending`: a pass under way or about to begin, or lanes put off while the app isn't answering (it was `garden.picturing`, false through an outage, so the five began then and ran beside the lanes taken up again). `away` is `garden.appAway`, the app not answering. The newest change of the five waits for `away` alone and is compared once Visitor's pictures are in, beside the next journey's, since it is the one a person looks at first; the other four wait for `busy`. This replaces "waits while any journey's pictures are being taken" above for the newest one.

**A change with dozens of pages no tree has today.** Beforehand at most four of them are opened (`ASIDE`), the rest when they are opened: on one app an older version's scan named 42 pages that never existed, and opening each took the change's whole 90 seconds.

**The proxy's check.** A refusal is the app's own word that it is gone, three in a row as before. No word at all, neither a connection nor a refusal, counts only after five checks in a row (`SILENT`), a timer that ran out while the process was held up gives the loop one more turn before it is believed, and `localhost` is asked at `127.0.0.1` and `::1` both. The look at `--port` asks the same way, so a dev server on `::1` alone is "Port … is busy".

**A comparison out of time keeps the side that is in.** The answer says `shown` for it and "This version took too long to open, so the garden stopped." for the other (`LATE_ONE`).

**Smaller.** A one-page change left for its packages ends "left", not "failed". The ask for a sign-in is never under the last change's message. A reload on a change the list doesn't hold gets its head once the page's own history knows the change. A run that finds the app's garden already open prints its journeys without where their pictures are. With `VIBEGARDEN_DEBUG=1` an opened comparison says when each side is in and how it ended.

The open ends are in [known issues](../known-issues.md).
