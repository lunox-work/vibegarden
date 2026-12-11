# Lovable Version Control — implementation handoff for Opus 5.5

Status — In progress, 9 December 2026. Built and on main at `20c1244`: the pair, Open a change, three screen sizes and the saved-journey replay arm with its regression ([design](2026-12-09-feature-pairs-design.md)). Built on 9 December, in the working tree for the owner's review: the five MVP additions decided that day from the capability matrix. Open: the real Lovable preview; the synced-demo pair; rehearsal and release. After the MVP: the record-once and discovery arms, recorded responses and the agent integrations.

## Assignment for Opus 5.5

> Work in the Vibegarden checkout. Read its AGENTS.md, architecture, the feature-pairs design and this plan, then take the milestones below in order. The five MVP additions are built; what is left proves them in Lovable and prepares the release. Keep the same frozen steps and checks on both sides, keep every claim honest, and add each shown word to the AGENTS.md table before the string that uses it. At each milestone run its checks, keep the evidence and proceed. Gates that need the owner's Lovable project run beside the local work: ask once, keep them pending and carry on. Leave the finished work in the working tree for review. The owner reviews it, then commits, pushes and publishes.

Read the [working agreement](../../AGENTS.md) for product language and repo rules, the [architecture](../architecture.md) for the data flow, the [feature-pairs design](2026-12-09-feature-pairs-design.md) for the contract these additions extend, and the [suite reference](../../skills/vibegarden/tests.md) for supported actions and checks. Recheck the checkout before changing it.

**The launch demo starts and ends in Lovable preview.** Open the garden, select Pricing and see the page at desktop, tablet and phone sizes. Ask Lovable to show annual savings on the paid plan cards when Yearly is selected, keeping the prices fixed. Open one file, and see the Yearly step before and after next to each other with the new savings outlined. Both runs pass the same price checks, and the page reports no new errors. A viewer should be able to say what changed without reading a commit or a test log.

## Delivered and removed from this plan

The code, its tests and the linked documents are the record for these. Their sections left this plan.

- **The pair.** `vibegarden change begin|finish`, frozen steps and checks, pair storage, crash safety, the portable folder. [Design](2026-12-09-feature-pairs-design.md) · [src/change.mjs](../../src/change.mjs) · `test/change.test.mjs`
- **Open a change.** Before, After and This run over a test's replay, in a saved report, a live garden and a preview-mode host. [src/viewer/evidence.js](../../src/viewer/evidence.js) · `test/evidence.test.mjs`
- **Three screen sizes.** Tablet and phone pictures with explicit outcomes, and `vibegarden pages`. [src/profiles.mjs](../../src/profiles.mjs) · `test/profiles.test.mjs` · [Architecture: Screen sizes](../architecture.md)
- **Saved-journey replay (arm A).** 5 of 5 first attempts on guest Pricing, no model calls, about 1.5 s per scoped run, and the $120 → $121 regression caught and restored.
- **Local stand-in for the preview.** A pair opened inside a sandboxed cross-origin frame on a preview-mode host. A real file picker inside Lovable's editor is still unproven.
- **The five MVP additions** (milestones 1–5, 9 December, uncommitted). One file to open and drop, Side by side with Show what changed, new page errors, the guard for hosted saves (`settings.writeHosts`), and the Before side from an earlier commit (`change begin --at <rev> --start`). Contracts, final names, tuning values and the evidence for each: [feature-pairs design](2026-12-09-feature-pairs-design.md) and [architecture](../architecture.md); `test/change.test.mjs`, `test/evidence.test.mjs`, `test/tests-run.test.mjs`, `test/flow.test.mjs`. The full run on the test app still matched its expectations.

## Before changing code

Run these from the directory containing Vibegarden's own `package.json`. The outer Lunox workspace and the synced Lovable demo are different directories. Record the starting branch, SHA, dirty files, Node version and unit result. Preserve work already present.

```sh
git status --short --branch
git rev-parse --show-toplevel HEAD
node --version
npm run test:unit
```

Test apps live outside this repository. Make demo edits only in a copy with its own git history, never in this repository.

| Resolve with the owner | What is needed | If missing |
|---|---|---|
| Which Lovable project and synced checkout? | Project and preview location, active sync branch, matching local revision, the route, guest action and expected result. | Ask once. Build and qualify everything on a local test app meanwhile. Keep milestone 6 pending. [GitHub sync](https://docs.lovable.dev/integrations/github) |
| What may be edited, and where may tests write? | A named demo copy, permission to spend builder credits and push to its synced branch, and whether its backend is hosted. | Run the read-only guest flow. Change nothing in that project. |
| Who releases, and as which version? | The owner reviews the finished work and publishes it. 0.1.1 is already on npm and these are new features, so the candidate needs a new version, which the owner picks. | Prepare the tested tarball under a placeholder version and the exact release steps. |

## Milestones and acceptance evidence

| Order | Deliverable | Evidence required to move on |
|---|---|---|
| 6. Prove it in Lovable | In the real preview, open the one file by picker and by drop, embedded and standalone. Then record the pair on the synced demo. | Play, seek and side by side all work. Record which surface and which way in worked, the candidate version and the builder credits used. If embedded fails, the standalone preview is the fallback. Starts as soon as the owner has named the project. |
| 7. Rehearse and deliver | A clean project or copy, the candidate package and its matching skill, the written user steps only. | A viewer names the changed feature without reading source or logs. Record who rehearsed, where, the revisions and the time. The production build excludes the garden. Deliver with the tested scope stated. |
| 8. Release checks | Docs, known issues, version, pack, clean install. | The handoff records which claims passed, failed or await outside verification. A release owner can reproduce the candidate from the recorded revisions and checksum. The owner publishes after reviewing the work. |


## Operator rehearsal in Lovable

1. Open the demo preview on Pricing and confirm the active branch, build and Monthly state. In the synced checkout use the same guest and data for both sides. Use a fresh output folder for this demo.
2. Begin the named pair and play the Before side through Yearly. Then ask Lovable: "When Yearly is selected, show annual savings on the paid plan cards. Keep monthly and annual prices unchanged." If the edit was already made, record the Before side with `--at` and the commit before it instead.
3. Wait until the preview and the synced checkout show the same change. Finish with the printed id. If the two disagree, resolve the sync or keep hosted parity pending.
4. In the preview, open the garden and open the one file, by the picker and by dropping it. Choose **Side by side** on the Yearly step. Have a viewer say what changed before showing them the prompt. Check the line about new errors.
5. Select guest Pricing at desktop, tablet and phone sizes from the pages file. Refresh, open the file again and play the pair once more. Record whether each step worked inside the editor or only on the standalone preview. [Local file selection](https://developer.mozilla.org/en-US/docs/Web/API/File_API/Using_files_from_web_applications)

## Verification, delivery and resuming work

1. **Check the candidate.** After source changes run `npm run test:unit`. Before delivery run `npm test` with Chromium and localhost access. For changes to the runner, the crawl or the guard, also do a full run on a local test app. If a browser test flakes, keep the first failure, isolate the test, fix any regression and rerun the full suite. [Known issues](../known-issues.md)
2. **Rehearse exactly what ships.** Set the version the owner chose in `package.json` and in `builders.md`, inspect `npm pack --dry-run`, pack once, record the checksum and install that file in a clean app. Verify the map, the pair from one file, Side by side, the pages file and `--at`, through their documented entry points. After the owner's review, the owner follows the [release procedure](../development.md) and smoke-tests the published versions.
3. **Leave a usable checkpoint.** After each milestone record the implementation SHA or dirty status, the demo's before and after SHAs, the command, the actual result, where the evidence is and the next open gate in the working progress log. Keep generated files outside the scanned app. For a hosted blocker record the surface tried, the symptom, the input needed and the local work still available.
4. **Report what the viewer can reproduce.** Where to open the demo, which file to choose, what to click, the expected prices and savings, and whether it was viewed embedded or standalone. Give test totals, the first-attempt replay count and the exact outstanding check for anything that waits on someone else.
5. **Update the records.** When an addition is built, move its contract into the feature-pairs design and the architecture, take its fixed entries out of known issues, and trim it from this plan.

**Starting evidence.** At `20c1244`, `npm test` passed 164 of 164 and the full run on the test app matched its expectations. npm latest is 0.1.1; recheck at release. [Package](https://www.npmjs.com/package/vibegarden)

**Candidate record, 9 December 2026.** The working tree on `20c1244` with the five additions, uncommitted. `npm test` 172 of 172 (three full runs); the full run on the test app (since removed from this repository) matched its expectations after the guard change.

| Claim | Result | Where |
|---|---|---|
| One file opens by picker and by drop; both sides play and seek; folder picks still work | Passed locally | `test/evidence.test.mjs`; a Pricing pair 498 KB, 87 page pictures 4.9 MB |
| Side by side outlines the savings and nothing on an unchanged page | Passed locally, checked by eye at 1440, 1000 and 390 px | design, Side by side |
| New page errors named on After; Works and Broken unchanged | Passed on the disposable copy | design, New page errors |
| Hosted saves never leave the browser; uncovered hosts named | Passed with `*.localhost` standing in for a hosted backend; not tried against a real Supabase project | `test/tests-run.test.mjs`, `test/flow.test.mjs` |
| `--at` records the earlier commit and leaves no copy, process or change to the checkout, even when stopped | Passed on the disposable copy and in tests; Visitor tests only | design, Before from a copy |
| The packed candidate installs and works from its documented entry points | Passed in a clean copy (begin `--at`, finish, full run, pages, live garden drop and Side by side, production build without the garden) under the placeholder `0.2.0-candidate.0` | `out/release/candidate/SHA256SUMS` |
| Opening a change inside Lovable's editor and its standalone preview | Waiting for the owner's project (milestone 6) | |
| A viewer names the change without reading source (milestone 7) | Waiting for a rehearsal with a person | |
| Reproducible from a revision | Waiting: the candidate was packed from uncommitted work; repack after the owner commits and picks the version | |
| Known flake | `test/evidence.test.mjs`, Enter on After right after opening a change, missed about 1 in 20 runs under load; its failure now prints the page's state | |

## After the MVP

Local work on these can continue while owner gates are pending. None of them blocks the demo.

**Replay arms still untested.** Freeze expected outcomes before each arm, use fixed inputs and a resettable local backend for any write, and measure flows completed, authoring minutes, model calls, browser seconds and wall time per arm over five fresh attempts, on a local test app.

| Arm | Trial | What the result buys |
|---|---|---|
| B. Human records once | Use Playwright codegen, translate supported actions into the suite format, review the checks. Count operator and translation time. | A way to teach one journey without model-written steps. [Codegen](https://playwright.dev/docs/codegen) |
| C. Bounded automatic discovery | List visible labelled fields, tabs and buttons in stable order, with unique role or label targets and a limit of six actions or 30 seconds. Persist the steps, rerun them, mark ambiguous controls pending. | Which classes of flow can be authored automatically. An observed click alone can't prove a price or a save. [Locators](https://playwright.dev/docs/locators) |

**Later borrowings from the matrix.**

| Idea | Note |
|---|---|
| Recorded responses replayed on the After side | The next step for hosted data that can't be reset. Playwright can record and replay a HAR; a request the change added falls through to the app. |
| Two clips playing in step | Side by side for the clips, not only the step pictures. |
| A clip that plays anywhere | One MP4 to post. Playwright's bundled encoder writes WebM only, so this needs another encoder. |
| Import a recorded flow | Could remove the transcription from arm B. |
| Visitor-session replay | Deferred. It serves a different question: what a visitor saw. |

**Agent integrations.** `change begin --at` lowers the need for an automatic begin, since a pair can be made after the fact. In this order once the contract is stable:

| Environment | Proof required |
|---|---|
| Lovable | The skill imported, the synced local runner and playback inside the real preview. Lovable's own agent-driven browser testing can check parity; account for its credits separately. [Skills](https://docs.lovable.dev/features/skills) · [Browser testing](https://docs.lovable.dev/features/browser-testing) |
| Claude Code | The same two operations in an opt-in skill. Trial hooks on a marked prompt and on stop for a single-turn feature. The baseline must precede the first edit and a resume must never overwrite it. [Hooks](https://code.claude.com/docs/en/hooks) |
| Codex | Reuse the command contract, check hook availability on the installed client, then one marked prompt, one edit and one pair. [Codex hooks](https://developers.openai.com/codex/hooks/) |
| Replit | Two shell-backed Workflows in a real workspace. Verify localhost, Chromium and file retention across restarts. [Replit Workflows](https://docs.replit.com/features/workspace-tools/workflows) |
