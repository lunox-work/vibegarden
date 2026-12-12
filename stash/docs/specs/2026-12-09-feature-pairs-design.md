# Feature pairs, portable evidence and responsive captures

Status — Built 9 December 2026, verified locally on a test app and a disposable copy of it. Not yet opened in a real Lovable preview. It covers the pair, the three screen sizes, and the five additions made the same day: one file, side by side, new page errors, the guard for hosted saves (`settings.writeHosts`; its contract is in [architecture](../architecture.md) and [tests.md](../../skills/vibegarden/tests.md)) and before from a copy.

Since then: set aside on 2026-12-12 ([the stash](../../README.md)), except the three screen sizes, which the live garden's own pictures still take (`src/profiles.mjs`, `src/pictures.mjs`), and the guard for hosted saves (`src/guard.mjs`).

Since then: the commands were renamed the same week ([one command, seven verbs](2026-12-09-one-command-design.md)). `vibegarden change begin` is `vibegarden before <test>` and `change finish` is `vibegarden after`, both run in the app's folder: the journey comes from the test, and `--url` and `--id` are optional. A finished change is recorded again with `after --again`, which is also where the two revision conflicts below now point. Begin prints the Change, Test, Before, File and Next lines. `vibegarden pages` is gone: every `vibegarden test` writes the pages file. `--start` is needed only for an app that isn't Vite or Next. The commands below are as first built; the README has today's. On 12 December **Open a change**, the drop, the `File:` line and the pages file were removed: vibecoders don't think in files. A change opens from its `See it:` address and **Changes** only, and a builder's preview no longer shows one.

## What a person sees

A vibecoder about to ask a builder for a change records one saved test first (`vibegarden change begin`), makes the change, then records the same test again (`vibegarden change finish`). Each command prints one file. In the garden (a saved report or a live page, including a builder's preview) **Open a change** takes that file, or it can be dropped on the garden. ("Evidence" names the files in code and data only; people never see the word.) The test's replay then has **Before** and **After** above the clip, both playing the same steps with the same checks. A page opened in the replay offers **Desktop**, **Tablet** and **Phone** when the run captured them.

## Commands

```sh
vibegarden change begin <repo> --url <local> --role <role> --test <id> --name "<feature>" [--out DIR] [--app DIR] [--tests FILE] [--config roles.json] [--reset CMD] [--seed TEXT] [--allow-writes] [--at REV --start "<command with {port}>" [--install "<command>"]]
vibegarden change finish <repo> --url <local> --id <change id> [--out DIR] [--config roles.json] [--reset CMD]
```

- **Begin** loads the suite the way a run does, finds exactly one test by id for that role, and freezes its definition, the suite settings, both fingerprints and the seed text. It runs only that test, with retries off, into a staging folder under `pairs/`, then publishes `pairs/<id>/before/` and `pairs/<id>/pair.json` under the output lock. It prints the change id, the result, whether the clip was recorded, the evidence folder and the finish command. An incomplete side (no clip, a step screenshot missing, the test didn't run) exits 1.
- **Finish** runs the frozen definition against whatever the app now serves and publishes `after/` the same way. It never reads the current suite's steps, but it compares their fingerprints with the frozen ones and says so when they drifted. A failed check is a valid after side; a missing file is an incomplete one.
- **Revisions.** The app's revision is `git rev-parse --short HEAD`, with `+dirty` for uncommitted edits, or none outside git. A clean revision is reliable. Finish refuses to run when the app is still at begin's reliable revision. A repeated finish at the after side's reliable revision returns the saved result. Another reliable revision is a conflict: start a new pair. With no reliable revision, a finished pair returns its saved result and asks for a new begin.
- **Crash safety.** The staged side is renamed into place and `pair.json` is replaced by rename, both while holding the output lock, after re-reading `pair.json`. An `after/` folder that `pair.json` does not name is left over from an interrupted finish and is removed before the next one. Pair commands never touch `flow.json`, `history/`, `shots/` or `clips/`, and the full-run sweep only reads `shots/` and `clips/`.

## Portable evidence

`pairs/<id>/evidence/` holds one manifest, `<id>.vibegarden.json`, and flat files named `<id>.<side>.webm`, `.vtt` and `.step-<n>.png`. The manifest:

```js
{ vibegarden: "evidence", version: 1, kind: "change",
  id, name, role, page, test: { id, label }, steps: [text], checks: [text], seed, drift,
  capture: { profile: "desktop", viewport: { width, height }, deviceScaleFactor, touch, mobile, browser },
  before: side, after: side | null }
side = { revision, at, ms, status, complete, incomplete: [sentence],
         steps: [{ text, at, ms, screenshot }], checks: [{ text, held, saw, at, ms }], broken: { step, expect, saw } | null,
         clip: { video, captions, poster } | null }
```

It names no absolute path, URL, storage state, environment value or reset command; raw errors stay in `pair.json`. A `kind: "pages"` manifest carries responsive captures (`pages: [{ role, path, profiles: { desktop, tablet, phone }, outcomes }]`) without a pair.

**One file to open** (added 9 December 2026, MVP addition 1). Beside the folder, `pairs/<id>/<id>.vibegarden.json` is the same manifest plus `files: { "<flat name>": { type, data } }`, each file's bytes in base64 and its type from its extension (`image/png`, `video/webm`, `text/vtt`). It is written to a temporary name and renamed, so an interrupted write leaves the previous one readable; a pair finished before the one file existed gets it on its next finish. `vibegarden pages` writes `pages/<id>.vibegarden.json` beside `pages/evidence/` and stages the whole `pages/` folder. The CLI prints `File: <path> (498 KB; choose it with Open a change in the garden, or drop it there)`. Measured on the test app: the Pricing pair 498 KB, a full run's 87 page pictures 4.9 MB (about 57 KB a picture). The viewer refuses a file over 150 MB in a sentence.

## In the viewer

`evidence.js` reads the chosen or dropped files in the browser: no upload, and the host stays read-only. Only file names a version 1 manifest lists, with a safe name and bytes inside the one file or a picked file behind them, become object URLs (the type comes from the safe name, never from the file); bytes that won't decode are named ("<file> is damaged: <name> couldn't be read."); the same change picked as its one file and as its folder opens once, from the one file. Dragging files over the garden shows **Drop the change here**; the button stays the keyboard's way in; an unknown version or kind is refused with a sentence. Imports live outside the graph, so a live snapshot keeps them, and choosing new files revokes the old URLs. A change attaches to `test:<role>:<test id>`; a test the garden doesn't have is named, not dropped. The replay's strip switches between Before, After and this run, reusing the player that plays Last time it worked.

## New page errors

Added 9 December 2026, MVP addition 3. Every test result carries `problems`: from the test's first page, uncaught page errors (`kind: "error"`), console messages of type error (`"console"`), and requests other than main navigations that fail or answer 400 or more (`"request"`, with `method`, `host`, `path` without its query, and `status`, 0 when nothing answered). Left out: requests the guard dropped or a `fail` step faked (both marked as they are routed), requests cancelled by leaving the page (`net::ERR_ABORTED`), and Chromium's own "Failed to load resource" console line, which repeats a request. Each keeps the first line (300 characters at most) and `at`; repeats fold into `count`; the list stops at 20. The graph never reads it, so `flow.json` is unchanged.

Finish compares the sides (`newProblems`): a problem is new when its key (kind plus text with digits and local addresses normalised; for a request, method, path with digits normalised and status) is absent from the Before side. An incomplete Before side, or one recorded before problems were kept, means new can't be told. The CLI adds one part to the After line ("1 new error in the page", "1 request now fails (POST /rest/v1/plans)", "no new errors in the page", "can't tell what's new: the before side is incomplete"); the strip says it on After and Side by side. Works, Broken and the exit code don't change. The shared manifest carries per side `problems: { errors, requests: ["METHOD /path (status)"] }` and `newProblems: { known, errors, requests }`; console text stays in `pair.json`.

Verified on a copy of the test app: an edit that throws after the Yearly click, prices unchanged, gave "After: Works · 1 new error in the page"; reverting it gave "After: Works · no new errors in the page". With the suite's pinned clock, an error thrown in a timer reaches the page as a console error, so it is counted once.

## Side by side

Added 9 December 2026, MVP addition 2. A fourth choice in the pair strip, **Side by side**, between After and This run, enabled when both sides exist. Each step of the frozen definition shows its picture from each side under **Before** and **After** with the app's revision; steps match by position, and a side that stopped earlier says "No picture for this step before the change." The last step shows both verdicts. Below 680 px the pictures stack, Before on top. Clips still play one side at a time.

**Show what changed** is a pressed button, on at first. Both pictures are object URLs this page made, so they decode to untainted canvases. The comparison runs after paint and is cached per pair of pictures: 8 px blocks; a pixel differs when any channel moves by more than 48; a block differs when more than 4 of its pixels do; blocks up to 5 apart merge, and overlapping rectangles merge. The same outlines go over both pictures, with "2 areas look different at this step.", "Nothing looks different at this step." or "The two pictures are different sizes, so they can't be compared." The outline only says where to look: it never changes Works or Broken and isn't stored or exported.

Tuning, on the test app: five recordings of the unchanged guest Pricing page are pixel-identical step for step (nothing outlined even at channel 16, pixels 0). In the annual savings pair the Monthly step outlines nothing and the Yearly step outlines 2 areas, one per paid card: its new savings label and the button it pushed down. Moved content is kept on purpose: hiding it would let a reordered list read as "Nothing looks different". At channel 24 the faint card borders that moved join everything into one area. Each comparison of two 1280 × 800 pictures takes 3–15 ms.

## Before from a copy

Added 9 December 2026, MVP addition 5. For a change that is already made, `change begin --at <rev> --start "<command with {port}>" [--install "<command>"]` records the before side from the app at `<rev>`. Final flag names: `--at`, `--start`, `--install`; `--start` and `--install` only go with `--at`, and `--at` only with begin.

- **The copy.** `git worktree add --detach <out>/worktrees/<id> <sha>`: outside the scanned repository, no branch, the checkout's HEAD, index and files untouched. Untracked or ignored `.env*` files in the app folder are copied in (they never reach the pair or its files). When the lockfile at `<rev>` matches the checkout's (the app folder's, else the repository root's), the copy links the checkout's `node_modules`; when it differs, `--install` runs in the copy, and without it begin stops: "The app's dependencies differ at 8d637e4. Add --install with the command that installs them."
- **Starting it.** `--start` runs through the shell in the copy's app folder, in its own process group, with `{port}` replaced by a free loopback port and `PORT` set. Begin polls `http://127.0.0.1:<port>` until anything answers (60 s); an exit or a timeout stops begin with the command's last five lines.
- **Recording.** Only the base URL changes. The frozen test, settings and fingerprints come from the checkout, as for any begin, so both sides run the same steps and checks. The side keeps `revision: <short sha>` (clean, since the copy is a fresh checkout) and `fromCopy: true`; the CLI says "Before: Works · app at 8d637e4, started from a copy · recorded in 1.8 s" and "Next: when your app shows the change, run: …". Finish runs against the app as it runs now.
- **Always removed.** A `finally` kills the process group, removes the worktree and prunes. On SIGINT, SIGTERM or SIGHUP a synchronous stop does the same and exits with 128 + the signal: Playwright's handler exits as soon as its browser closes, which cut off an asynchronous stop in the first real test (the folder went, its record stayed). A record beside each copy names the owning process; every change command first removes copies whose owner is gone, and their servers.
- **Scope.** Visitor tests. A saved sign-in belongs to the app's own origin, and a session kept in localStorage won't apply on another port, so a signed-in role stops with "--at records Visitor tests only for now: a saved sign-in belongs to the app's own address." Rewriting the saved origins to the copy's address is the next step to try, on a signed-in role in a test app.

Verified on a copy of the test app: `--at 8d637e4` (the commit before the savings) with `--start "node_modules/.bin/vite --port {port} --strictPort"` recorded Before in 1.8 s (2.9 s with the copy's start and removal) without the savings labels; finish against the running checkout showed them, with steps, checks and fingerprints identical to a pair begun by hand. Ctrl-C during the recording exited 130 and left no copy, record, Vite or browser process, and the checkout's status and HEAD unchanged.

## Responsive captures

Profiles are Chromium viewports at scale 1, no touch or mobile emulation: desktop 1280 × 800 (the crawl's own screenshot), tablet 768 × 1024, phone 390 × 844. After a journey's crawl, each observed page is opened again at the concrete address the crawl saw, in a fresh context per profile on one browser, three at a time. It waits for the load, the fonts and the crawl's heading (bounded) and saves `shots/<role>-<hash>-<profile>.png`. Every slot gets an outcome: `captured`, `redirected`, `timeout` (with the missing condition) or `failed`. A screenshot is referenced only once the file exists. Page evidence keeps `screenshot` as the desktop image, so older reports read the same, and adds `profiles` and `outcomes`.
