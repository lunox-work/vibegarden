# Details panel: out of the way, in plain words

Status: built 10 December 2026, released in 0.6.0. Checked on the sample preview at 1440, 1000 and 390 px.

Since then: the CLI's summary names tests by the same sentence (`shownTest`, the name the viewer gets through `SHARED_NAMES`); only `COVERAGE.md` and the prompts keep the names from the test files.

Since then (12 December 2026): tests, behaviours and the end-on view were set aside ([the stash](../../stash/README.md)). Details shows a page alone, without tabs: its name, whether the browser opened it, what to do next, its last change, and one box for the agent (**Address**, **Where it is in the code**, **What changed**).

Since then (17 December 2026): the Details panel was removed, and what changed became the page's [History](2026-12-16-page-history-design.md).

## Problem

Details sat open beside every replay and spoke a tester's language: tests by the names written in test files, a **Behaviours** tab most people never opened, and an **Agent** tab of raw facts ("Page type: static", "Needs tests for: happy", "Code src/routes/pricing.tsx:12"). A vibecoder wants to watch the page, see whether it works, and hand anything technical to their coding agent.

## What a person sees

- **Details starts closed in a replay**, and the replay takes its room. **Details** at the right of the replay's title bar opens it (the dock's button on a phone), × closes it, and the choice holds from one replay to the next. Beside a zoomed-in section Details still opens, since it lists the section's tests.
- **Tests are named by what they check**, in one sentence built from the recorded steps and checks: "When a visitor clicks “Annual”, they see “$5/mo”". Who comes from the journey, places from the page names. The step that opens the test's own page and the check that it stayed there go without saying; a request made to fail sets the scene ("…while the app can’t reach its server"); a masked value is never repeated. A test with no recorded lines keeps its name, tidied. The name in the test file moves to **Its name** on the Agent tab.
- **No Behaviours tab.** Behaviours stay rings in the end-on view, which is now headed **Layers of your page**; a ring opens its behaviour in Details, and the innermost "N more" ring steps through the rest.
- **Leaves say they are tests.** Hovering a lone leaf shows "Test · Works" and its sentence, over its last picture or alone; a leaf's aria label starts "Test:". The note under the leaf toggles already says "Each leaf is a test."
- **The Agent tab** opens with a line on what it is for, then the facts in plain words ("Kind of page: A form people fill in", "Tests it needs: The main thing works · Wrong input"), **Where it is in the code** as cards (file name, line, folder, **Copy**; a page the browser opened with **Open the page** and **See the picture**) and **What changed** as a timeline, newest first, with links: this run's result, a test's change since the last run, **Play that recording** for when it last worked, **Open this test** for a page's tests that changed, and the page's code change with **See the commit**.

## Decisions

- **The sentence is built from what the run recorded, not from the test file.** The recorded lines (`stepText`, `plainExpect`) are in every graph, saved reports included, and are already plain. `plainTest` lives in `src/tests/plain.mjs` beside the other sentence builders and reaches the viewer through `SHARED_NAMES`.
- **Commit links come from the origin remote**, only for GitHub, GitLab and Bitbucket, and never carry credentials from an HTTPS remote. Another host gets no link rather than a guessed one.
- **Closed is the default, and the person's choice holds.** It is kept in memory for the open garden only.

## Not done

- Two tests with the same steps and checks read the same; their names on the Agent tab tell them apart.
- The CLI summary and `COVERAGE.md` keep the names from the test files.
