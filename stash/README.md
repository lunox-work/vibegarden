# The stash

Work set aside on 12 December 2026, not removed. Vibegarden's focus moved to tracking an app's historical changes, so everything built for tests as leaves and for replaying sessions left `src/` and `test/` and waits here.

Nothing in this folder runs. It is outside `npm test` (`test/*.test.mjs`), outside the published package (`files` in `package.json`) and nothing in `src/` imports it. The last commit with all of it in place and passing is `869f89c`.

## What stayed and what is here

| Stayed in `src/` | Set aside here |
|---|---|
| The sitemap tree, drawn from the app's routes | Tests as leaves, folding into clusters, the Works, Broken and Pending toggles |
| The live garden's own pictures of each page, at desktop, tablet and phone | The crawl (`vibegarden test`), its clicks, interface states and `crawl.json` |
| A page's last change and the code behind it, from git | The test runner, clips, captions and the replay player |
| The bubble, as a way back to the garden | Run history: Check changed, Broke, Fixed, Edited, Last time it worked |
| The live hosts (Vite, Next, the proxy), `init`, `signin`, `traffic` | The repository's own tests placed on pages, with results from reports |
| Point and ask (notes on a page's parts), Ask an agent for a page | The rubric, pending "missing" leaves, behaviours and the end-on view |
| The Dev panel and the lab | The tube map card in a replay |
| | A change before and after (`vibegarden before`, `after`), Side by side, Show what changed |
| | The Claude Code hooks and the note `init` wrote for agents |
| | `COVERAGE.md`, Copy for your agent, `--strict`, `--reset`, `--only` |

## How it is kept

- **Whole files** sit under the path they had: `stash/src/history.mjs` was `src/history.mjs`. They were moved with `git mv`, so `git log --follow` reaches their history.
- **Seams**: a file that stayed but lost its stashed parts has a patch in `stash/seams/<its path>.patch`, the difference between `869f89c` and the trimmed file. Read it to see exactly where a feature plugged in. `git apply -R stash/seams/src/garden.mjs.patch` puts one file back as it was, as long as the file hasn't moved on since. A patch is the whole difference on the day of the stash, so in the files someone else was also changing that day it carries that work too: the Dev panel's (`src/viewer/dev.js`, `src/host/dev-tools.mjs`, and a few lines of `src/garden.mjs`, `src/host/core.mjs`, `src/render.mjs`, `src/viewer/live.js`, `src/viewer/viewer.css` and `test/dev-tools.test.mjs`). The lab's scripts (`scripts/lab.mjs`) were changing too and have no patch: the stash's part there is one check in `labInit`, that `init` leaves `AGENTS.md` and `.claude/settings.json` alone.
- **Whole originals** of files rewritten too far for a patch to read well: the tests `bubble`, `garden`, `graph`, `profiles`, `render` and `skill` in `stash/test/`, the skill's `SKILL.md` and `builders.md` in `stash/skills/vibegarden/`, and `stash/docs/architecture.md` and `stash/docs/root-README.md` (the repository's `README.md`), each as it was at `869f89c`.
- **Words**: `stash/words.md` holds the rules and the rows of the "Words people see" table that left `AGENTS.md`.

Links inside the stashed documents are as they were written, so some point at paths that have moved here.

## Bringing something back

This is a port, not a switch. The code here stops at 12 December 2026 and the tree it left keeps changing.

1. Find the feature in the index below and read its spec in `stash/docs/specs/` and its section in `stash/docs/architecture.md`.
2. Move its files back with `git mv`, and put its viewer parts back in `PARTS` in `src/render.mjs` at the place the old order shows (in `stash/seams/src/render.mjs.patch`).
3. Read the seam patches of the files it touched and put those parts back by hand. Applying a patch in reverse brings back every stashed feature in that file at once, which is rarely what you want.
4. Bring its tests back from `stash/test/`, and its words back from `stash/words.md` into `AGENTS.md` before any string is shown.
5. `npm run test:unit`, `npm test`, then `npm run preview` and the lab.

Names the trimmed viewer kept so that step 3 is short: the mode is still called `"replay"`, the open page is still the `replay` object (`{ target, steps: [{ node, page }], i }`, a walk of one step), and the page still has `#replay`, `#back`, `.timeline`, `.controls` and `.history-button`. `src/viewer/page.js` is what is left of `replay.js`: the page's picture and its screen sizes.

## Worth knowing for historical changes

- **`stash/src/copy.mjs`** runs the app at an earlier commit: a detached `git worktree` under the output folder, the checkout's `node_modules` and `.env` files, a free port, always removed (`startCopy`, `resolveCommit`, `sweepCopies`), and `startApp` for the app's own `dev` script. This is the base for taking pictures of the app as it was.
- **`stash/src/viewer/compare.js`** compares two pictures in the browser and outlines the areas that differ (**Show what changed**), with nothing stored. It works on any two pictures, not only a test's steps.
- **`stash/src/pairs.mjs` and `stash/src/viewer/evidence.js`** store and open one change by its address (`/vibegarden/change/<id>`). The hosts still answer that address with "missing".
- **`captureOne` in `src/profiles.mjs`** and **`src/pictures.mjs`** stayed, and already take one page's picture at three sizes behind the writes guard.

## What went quiet with it

- **Saves to a host the guard doesn't cover are no longer reported.** `guardWrites` in `src/guard.mjs` still collects them (`uncovered`), but the summary line and `COVERAGE.md` that named them are here.
- **Apps set up with 0.5.0** keep its note in `AGENTS.md` and its four hooks until `vibegarden init` runs again and takes them out (`retiredWrites` in `src/init.mjs`); meanwhile `bin/hook.mjs` is a hook that answers nothing, so they do no harm. Bringing before and after back means putting `withClaudeHooks` and `AGENT_NOTE` back in `init` (their seam patch) and the real hook back in `bin/`.
- **`npm run try -- --agent`**, the one real Claude Code session, is gone from `scripts/try.mjs`; its patch is in `stash/seams/`. `try` and `npm run lab -- init` now check that `init` leaves `AGENTS.md` and `.claude/settings.json` alone, so `npm run try -- --published` fails against 0.5.0 until the next release.
- **The CLI** takes only `vibegarden`, `signin`, `init` and `traffic`. `test`, `before` and `after` are refused by name ("vibegarden test is set aside for now. Run vibegarden to draw the tree."); the flags `--url`, `--tests`, `--reset`, `--allow-writes`, `--strict`, `--only`, `--pace`, `--no-retry`, `--max-pages` and `--max-states`, are refused as unknown arguments. A bad setting, once a "test file problem", is now "Setting not used: …" in the summary and the footer.
- **`.vibegarden/tests.json` and `tests.generated.json`** are read for their `settings` alone (`src/settings.mjs`: `timezone`, `locale`, `reads`, `writeHosts`). Tests, behaviours and page settings in them are ignored, not rejected, so an app's suite survives untouched.
- **Output a run no longer writes**: `COVERAGE.md`, `crawl.json`, `clips/`, `history/`, `pairs/`. Files already in `~/.vibegarden/<repo>/` are left alone, and no longer swept.
- **`package.json`**: the description and `test:unit` changed; the old `test:unit` list is in `git show 869f89c:package.json`.

## Index

### Engine and CLI

| File | What it did | Where it plugged in |
|---|---|---|
| `src/tests/rubric.mjs` | Test kinds, page types, the kinds each requires, the pending sentences | `src/graph.mjs` (missing leaves), `src/render.mjs` (`KINDS`, `RESULTS` for the viewer) |
| `src/tests/validate.mjs`, `load.mjs`, `index.mjs` | Checked and merged the two test files | `src/garden.mjs`, `src/cli.mjs`. `src/settings.mjs` now reads the `settings` part alone |
| `src/tests/run.mjs` | Ran tests in a browser: guard, clock, reset, clips, retries | `src/cli.mjs`. Its `guardWrites` and `readMatcher` live on in `src/guard.mjs` |
| `src/tests/plain.mjs` | Plain sentences for errors, not-run reasons and a test's shown name | Everywhere a test was named. Its journey names live on in `src/journeys.mjs` |
| `src/captions.mjs` | WebVTT captions for a clip, with typed secrets masked | `src/tests/run.mjs` |
| `src/explore.mjs` | The bounded crawl of one journey | `src/cli.mjs`. `snapshot`, `watchAnswers` and `failureOf` live on in `src/screen.mjs` |
| `src/found/` | The repository's own tests: found, placed on pages, results from reports | Stages in `src/garden.mjs` between the pages and the snapshot |
| `src/history.mjs` | Run comparison (`advance`) and archived clips | `src/cli.mjs` after a full run |
| `src/last-run.mjs` | Carried the last browser run's results and pages into a live garden | `src/garden.mjs` (`carryBrowser`), ahead of `applyPictures` |
| `src/output.mjs` | Staged publishing, the output lock, the media sweep | `src/cli.mjs`. `physicalPath` moved to `src/util.mjs` |
| `src/coverage.mjs` | `COVERAGE.md` and the summary's change lines | `src/cli.mjs` |
| `src/prompts.mjs` | Copy for your agent: every prompt | `src/render.mjs` (inlined), `src/agents/actions.mjs`. `promptContext` moved to `src/notes.mjs` |
| `src/change.mjs` | `vibegarden before` and `after` | `main` in `src/cli.mjs` |
| `src/copy.mjs` | The app at an earlier commit, and the app started for one recording | `src/change.mjs` |
| `src/pairs.mjs` | Reading recorded changes and the recording marker | `src/status.mjs`, `src/host/core.mjs`, `src/hooks.mjs` |
| `src/hooks.mjs`, `bin/hook.mjs` | The four Claude Code hooks. `bin/hook.mjs` in place is now a hook that answers nothing | Written into the app by `src/init.mjs` (`withClaudeHooks`, and `AGENT_NOTE`) |
| `scripts/compare-runs.mjs` | Whether two runs drew the same garden | Run by hand |

### Viewer parts

| File | What it did | Where it plugged in |
|---|---|---|
| `src/viewer/leaves.js` | One leaf per test, sprays, clusters, badges | After `draw-tree.js`; called from the frame loop, `points.js`, `input.js`, `reshape.js` |
| `src/viewer/replay.js` | The clip player, steps, seeking, the verdict | After `evidence.js`. `page.js` keeps its page frame and sizes |
| `src/viewer/tube.js` | The replay card as a tube map | After `notes.js`; drawn from `panels.js` |
| `src/viewer/cross-section.js` | The page end-on at the foot of Details, behaviours as rings | After `details.js` |
| `src/viewer/history.js` | Change words, Last time it worked | After `prompts.js`; used by `details.js` and `headline.js` |
| `src/viewer/evidence.js` | A change opened by its address, Before and After over the clip | After `history.js`; `live.js` and `main.js` called `openLinkedChange` |
| `src/viewer/compare.js` | Side by side and Show what changed | After `replay.js` |
| `src/viewer/prompts.js` | The Copy for your agent button | After `motion.js`. `copy.js` keeps the button and the clipboard |

### Tests

`stash/test/` holds each stashed module's tests under their old names, the whole originals listed above, and `fixtures/sample-clip.mjs`. The sample graph (`test/fixtures/sample-graph.mjs`) lost its tests, behaviours and history; its patch is in `stash/seams/`.

### Documents

| File | What it is |
|---|---|
| `docs/specs/2026-12-07-tube-map-card-design.md` | The replay card as a tube map |
| `docs/specs/2026-12-09-feature-pairs-design.md` | A change before and after, one file, side by side. Its three screen sizes stayed, in `src/profiles.mjs` and `src/pictures.mjs` |
| `docs/specs/2026-12-10-bubble-and-hooks-design.md` | The bubble's announcements and the hooks. The bubble stayed as a button that opens the garden |
| `docs/specs/2026-12-10-hassle-free-setup-design.md` | The fourth hook, recording lines, starting the app for a recording. `init` installing the package and getting the browser ready stayed |
| `docs/architecture.md`, `docs/root-README.md` | The architecture and the README at `869f89c` |
| `docs/known-issues.md` | The open problems of the stashed work, moved from `docs/known-issues.md` |
| `docs/images/` | The README's pictures of leaves, a broken test's replay and the bubble announcing a change |
| `skills/vibegarden/tests.md` | The test file format |
| `skills/vibegarden/SKILL.md`, `builders.md` | The skill at `869f89c`, with the test pass and the before-and-after workflow |
| `words.md` | The rules and words that left `AGENTS.md` |
