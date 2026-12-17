# A garden that grows in the open

Status: built 18 December 2026 (unreleased).

One command, one tree at once, the latest changes right after it, everything else arriving in the background, and no wait without an end. Before this, a bare `vibegarden` read the code, the dates and the whole history before it opened the browser, the list of changes waited for a background index of every comparison, every journey was pictured in one pass, so one slow sign-in held them all, and several waits had no end. What was measured before is in [the run note](../runs/2026-12-18-incremental-garden.md).

It changes parts of three earlier records, each with a `Since then:` line: [only what has loaded](2026-12-16-loaded-only-design.md), [before and after, ready in the background](2026-12-16-history-index-design.md) and [an old version's own packages](2026-12-16-old-packages-design.md).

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
| `comparisons` | where the garden has a visual history | `{ going, pages, why, words, rules, logic? }` |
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
- A page is not named after a heading that an address that doesn't exist shows too.
- The proxy follows the app to another port, and `init` sets up a `next.config` whose export is wrapped.

## Left out

- A piped or CI run going live by itself: a command that doesn't return would hang an agent's shell. `--live` asks for it.
- A not-found screen with no English words still counts as the page opened.
- Installs in the background, and a prefetch wider than five or for another journey.
- Paging the history in the engine: it is still read whole, and only the viewer pages it.
- Lanes in parallel.
- The whole graph is still sent with each picture; without the changes it is small.

The open ends are in [known issues](../known-issues.md).
