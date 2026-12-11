# Recorded leaves and history

Date: 2026-12-06
Status: built 2026-12-06, apart from "Later" below. The independent first-sight look by a non-coder was waived; it is still worth doing.

Builds on [branch sections](2026-12-06-branch-sections-design.md). Covers steps 2 and 3 of the [concept](../PRODUCT.md)'s build order: visual replay, and history.

## Why

The tree answers "where can a user go, and is every page covered?" It does not yet answer the two questions a vibecoder asks after every agent change: **what does my app actually do**, and **did this change break anything**.

- A leaf today is a list of steps with a screenshot after each. Screenshots miss what happened in between: the spinner that never stopped, the toast that flashed an error, the redirect that bounced twice. A short video with plain captions shows it, and needs no reading.
- Each run replaces the last. Nothing says that a test passed yesterday and fails today, or that the agent rewrote its steps, or that it "fixed" a test by changing what it checks.
- The viewer speaks a tester's language: "Test · Happy", "Expectations", "Saw: Nothing matched", "Evidence: src/…:32", raw CLI flags. A first-time viewer has no headline and no obvious first move.

So the pages stay the shape of the tree, each leaf gains a clip and a history, and the viewer opens on one plain sentence and one button.

## The goal

**Understood on first sight.** Someone who built the app by prompting an agent opens the tree and, without explanation, knows what is broken, what changed, and what to do next. Everything below serves that.

A first-time viewer needs six ideas, and no more:

1. A branch is a **page**.
2. A leaf is a **test**.
3. A test **works**, is **broken**, or is **pending**.
4. **What changed** since the agent's last change (four words: Broke, Fixed, Check changed, Edited).
5. **Watch it**: every test that ran is a clip.
6. **Copy for your agent**: every finding comes with the words to give the agent.

Everything else (journeys, background behaviors, search, the key, evidence) is either a plain control with a self-explaining label or sits one click deeper. Rings leave the first screen, the card is only a map, and pending leaves are muted at rest (see "Decided").

## Headline

One line over the tree, in plain words, visible on load at every width, including a phone's first screen.

- After a compared run: "**2 broke** since your last change · 5 broken · 41 pending". Each count is a button that opens a short list; each row opens its test.
- First run: "52 tests · 38 work · 2 broken · 12 pending".
- Nothing changed: "Nothing changed since your last change · 5 broken · 41 pending".
- Partial run: "Only part of the app ran, so nothing was compared · …" with the reason one click away.
- "Check changed" is never folded into a count: when present, it leads the line in amber ("1 passes only because its check changed").
- **Watch what broke** opens the first broken test's clip. When nothing is broken it is not shown.
- **Copy for your agent** copies the whole line's findings as one prompt.

On load, the broken leaves pulse once (skipped with reduced motion), so the eye finds them.

## Clips

Each test that runs is recorded as one video, in the same browser context it already runs in.

- **Recording.** The test's context gets `recordVideo` at the viewport size (1280×800). The video starts when the page is created, so every step's start time is measured from `context.newPage()`. Expect about 120 KB per second of clip.
- **Timing.** Each step and each expectation gets `at` (ms from the clip's start) and `ms`. The step text already exists (`stepText`, `expectText`).
- **Captions.** Written as `<out>/clips/<file>.vtt` beside a clean `<file>.webm`. Values typed into fields named like passwords, tokens, keys, PINs or one-time codes are masked in the captions (`••••`). They are not masked in the picture: the README and the skill say so.
- **Short clips.** The viewer plays the clip at normal speed, then rests on the last frame while the remaining captions step by. Recording is never slowed by default; `--pace <ms>` waits after each action for a recording that reads well elsewhere.
- **Pages passed through.** Main-frame navigations are noted as `visits: [{ path, at }]`. They are data only: a visited page counts as browser evidence (fixing the known issue "a pattern route can be source-only while its tests pass"). Nothing is drawn for them.
- **Screenshots stay**, one per step: the fallback, the poster, and what the card shows without playing.
- **Retry.** A failing test is run once more. Passing the second time makes it **flaky**: it shows as works, Details says "failed once, then passed", and history does not count it as a change. `--no-retry` turns this off.

No external tools are needed.

## History

Kept in the output folder, never in the scanned repository:

```
<out>/history/history.json
<out>/history/clips/<test key>.<run>.webm   (and .vtt)
```

### What is compared

A test's **script** is its step and expectation texts in order, one line each, plus its result. Its **key** is `<role>:<id>`; ids are stable by rule (`<page>.<kind>.<case>`). A renamed id shows as one removed and one new test; no pairing.

### Change kinds

Each full run is compared with the previous full run. A test gets at most one change per run. The data and the agent's report keep every kind; the viewer shows only the first four.

| Change | Shown in the viewer as | When |
|---|---|---|
| check-changed | **Check changed** | Broken last run, works now, and one of its expectations changed. Always listed first: it usually means a check was loosened, not the app repaired |
| broke | **Broke** | Worked last run, broken now |
| fixed | **Fixed** | Broken last run, works now, and its checks unchanged or put back as they were when it last worked (`checkRestored`, said as "check put back as it was") |
| edited | **Edited** | Same result, different steps or checks |
| new | (agent's report only) | First seen. Nothing is reported on the baseline run |
| written | (agent's report only) | A pending leaf became a real test |
| removed | (agent's report only) | Gone from the test files |

Not changes: flaky, a test that did not run this time (it keeps its last result; Details says when it last ran), a waived kind.

### Full and partial runs

Only full runs enter history. A run is partial when it was limited by `--only <text>` (runs only tests whose id or page contains the text), or when a journey that ran in the previous full run could not run now (its session file is missing or expired). A partial run still writes the tree and COVERAGE.md and says it was not compared.

### Clips over time

The current clip lives in `<out>/clips/`. When a test's result changes from works to broken, or its checks change, the last clip in which it worked is kept in `history/clips/`. Clips of removed tests are dropped after 10 runs.

### history.json

```js
{
  version: 1,
  runs: [{ n, at, commit, full, tests, changed }],
  tests: {
    "<role>:<id>": {
      page, label,
      versions: [{ n, change, status, lines, clip }]   // newest last
    }
  }
}
```

`commit` is the scanned repo's `HEAD` short sha, with `+dirty` when its working tree has changes, or null outside git. Read with `git`, never written.

## Graph and report

- Test nodes gain `clip: { video, captions, poster } | null`, `steps[].at`, `steps[].ms`, `expect[].at`, `visits`, `flaky`, `broken.raw`, and `change: { kind, run, worked } | null`, where `worked` is the clip and lines of the last version that worked.
- `flow.json` gains `out` and `run: { n, full, commit, comparedWith }`.
- **COVERAGE.md** opens with **Since the last run**, every change kind, check-changed first. Each failure line gives the plain sentence, then the raw error.
- **`vibegarden changes [<repo> | --out DIR] [--json]`** prints the same, for the agent.

## Viewer

- **Headline**, as above.
- **Replay** plays the clip. The step list is the caption track: the current step lights as the clip passes its `at`, clicking a step seeks. Play and pause control the video. After the clip, the verdict shows on the last frame. A test starts on its own first step. The map shows the way to its page.
- **Verdict card**: the label, the result, "What we checked" with ticks, the plain error sentence, and **Copy for your agent** as its main button.
- **Changed tests** show their change word on the verdict card and in Details. A broken or check-changed test whose last working clip exists offers **Last time it worked**: that clip, in the same player, with one sentence on what changed ("Step 3 used to click Save, now clicks Publish"). The line diff is in the agent's prompt, not on screen.
- **Details** for a test: label and result; the plain reason; Steps; What we checked; change word and Last time it worked when relevant; What it does in the background (the behaviors it shows, as a plain list); then a closed **For your agent** section with kind, source, saves data, the rule, the raw error, the test id and evidence.
- **Cluster badges** say what they count: "14 tests · 2 broken · 3 pending", shortened to "2 broken · 3 pending" when space is tight, never bare numbers.
- **The card is only a map** of the whole tree, with the open page marked. The end-on view, its mode switch and its foot line go; `[` and `]` still step through the open page's tests.
- **Pending leaves are muted at rest**, and stay counted. See "Decided".
- **Rings are not drawn anywhere.** A page's behaviors are a plain list in Details, "What it does in the background", each with works / broken / pending from the tests that show it.
- **Journeys** are labelled by who is using the app: Visitor, Signed in, As the owner, or a `label` from the role config. The viewer opens on the journey with the most broken tests, and keeps that choice from run to run unless it disappears.
- No new filter tab, no trail, no change marks on the tree.

## Speaking to vibecoders

- **Tests, not tests.** The viewer, replay and the skill's report call leaves tests and show their labels alone. Kinds, the rubric, page types, waivers, evidence and raw errors stay in the data and COVERAGE.md, and fold into **For your agent** in the viewer.
- **Plain errors.** "Couldn't find the Save button after 10 s", built by rule from the failed step and the error. A test that didn't run says why the same way: "no saved sign-in for this journey".
- **Copy for your agent** on the headline, the pending list, every broken, pending or changed test, and every untested behavior: the page, the test, its steps, what was checked and seen, the clip and screenshot paths, and one closing instruction. The broken-test prompt says to fix the app, not the check.
- **The agent's report** leads with changes, never says "all tests pass" while anything is pending, and always reports check-changed.
- **The CLI** prints progress in plain words, ends with works / broken / pending and the changes, and opens the tree when run from an interactive terminal.

The vocabulary is in AGENTS.md's "Words people see". Error and not-run sentences are built in `src/tests/plain.mjs`.

## Not changing

- The tree's shape, the rubric, the test file format, and the leaf look.
- Pending leaves keep their place and shape on the tree, only quieter. They have no clip.
- Local only: recording and test writes still target localhost only.
- No model is called to write captions or compare runs.

## Later, in their own plans

- **Importing an existing Playwright suite** (`--tests`): run the app's own tests with video, rule-based captions from Playwright's step titles, placement on the page of the last check. Needs a spike on placement accuracy first.
- **Behavior in git** (`--track <dir>`): each test's steps as text files committed with the app. It would be the one option that writes into the scanned repository.

## Decided

The outside review proposed three changes that overturn earlier decisions. The owner adopted all three on 2026-12-06. They replaced the earlier behavior rings and end-on card, and softened the rule that gaps never hide to: gaps never disappear.

1. **Pending leaves are muted at rest.** On the tree, a pending leaf is drawn at lower contrast and slightly smaller, in its usual place and shape, so broken and working leaves carry the picture. It returns to full strength when its page is open, when it is hovered or focused, when it matches a search, and when the Pending filter is on. Gaps still never disappear: the headline's "41 pending" is a button that lists them with one **Copy for your agent** for all, cluster badges keep their pending counts, and the Pages panel keeps its Pending filter.
2. **Rings are off the first screen.** The key no longer mentions them, and nothing on the tree or the card draws them. Behaviors stay in the data, the test file, COVERAGE.md and the skill. In the viewer they are a plain list in a page's Details, "What it does in the background", and a behavior's own detail opens from that list.
3. **The card is only a map.** The end-on view (leaves around rings), the "Tests · Map" switch and the card's foot line are removed. The card shows the whole tree with the open page marked, as its Pages mode does today; clicking a page in it opens that page.

Still open: if changed tests prove hard to find on the tree, a small mark on the stem (never the leaf).
