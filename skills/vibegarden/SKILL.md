---
name: vibegarden
description: Open a live Vibegarden at /vibegarden or make a static map of a web app's pages and existing tests, on a computer or in an app builder (Lovable, Bolt, Replit). Use when asked to explore a web app's routes or test coverage, draw its user flow from code, set up Vibegarden in a project, or use a Vibegarden replay to investigate a test. Also use whenever you change, add or fix a feature people see in an app that has a .vibegarden folder: record it before and after the edit, without being asked, so the user can watch what changed.
argument-hint: "[app-folder]"
allowed-tools:
  - Bash(npx vibegarden)
  - Bash(npx vibegarden --open)
  - Bash(npx vibegarden --no-open)
  - Bash(npx vibegarden --json)
  - Bash(npx vibegarden --live --open)
  - Bash(npx vibegarden --live --no-open)
  - Bash(npx vibegarden test)
  - Bash(npx vibegarden test --json)
  - Bash(npx vibegarden --help)
  - Bash(npx vibegarden --version)
---

# Vibegarden

Vibegarden draws pages as branches and tests as leaves. The first tree comes from framework routes and the app's own tests. Existing reports give tests their results. Tests without a report are pending, and pages without tests have no leaves. The first tree requires no crawl or test execution.

## Where you are

- **A checkout with a terminal** (Claude Code, Codex, Cursor and the like): follow the sections below. Run every command as `npx vibegarden …` from the web app's folder (the one with its `package.json`): it uses the app's own copy when one is installed and fetches the package otherwise. The commands below say `vibegarden` for short.
- **An app builder** (Lovable, Bolt, Replit, Emergent), or you can't run commands: follow [builders.md](builders.md) instead. A builder's preview is served from its own domain, which the setup below refuses.

## First tree

Do this first, without asking: it changes nothing in the repository.

1. Run `npx vibegarden --open`. It reads the routes, the app's own tests and their existing reports, writes the tree to `~/.vibegarden/<repo>/`, opens it in the user's browser, prints a summary and exits, in a few seconds. Run from your shell it never stays running: only a person's terminal keeps it live. In a monorepo add `--app <dir>`. Use `--no-open` when the user doesn't want a window or can't see this machine's screen. If `/vibegarden` is already set up in the app, open that page instead.
2. Report the tree's path, how many pages and tests were found, how many tests were placed, and which results came from reports, from the summary (see Report). For exact discovery details, read the **Tests in your code** section of `COVERAGE.md`. A test without a matching report is Pending.
3. From then on, record every feature change you make before and after (see Every feature change). End by offering, in one line, a live garden: the same tree at `/vibegarden`, updating as they save. Two ways, on their answer:
   - **No edits to the app:** start `npx vibegarden --live --open` in the background, beside the running dev server. It finds the dev server from the app's Vite config or dev script, else on the usual ports, opens `http://localhost:5199/vibegarden/` and runs until stopped. Or tell the user to run `npx vibegarden` in their own terminal: there it stays live by itself.
   - **In the app's own dev server (the whole setup):** `npx vibegarden init --yes` installs vibegarden with the app's package manager, adds the Vite plugin or the Next route, writes a marked note in the app's `AGENTS.md` (pointing `CLAUDE.md` at it), and adds Claude Code hooks to `.claude/settings.json`, so that every coding agent working on the app, in any later session and without this skill loaded, records each change before and after, and Claude Code runs the two recording commands without asking the user each time. It also installs the recording browser, once (about a minute on a machine that has never had it). Ask before running it, since it changes `package.json`, the dev config and those three files. On Vite it also puts a small bubble on every page of the dev server that announces each recorded change, says when one is being recorded, and opens the garden. At a terminal it opens the running app; `--no-open` keeps it closed. Then give the user the addresses init printed. Recommend this one when the user wants changes shown without asking each time: after it, they only prompt.

## Optional browser and test pass

Use this workflow when the user asks for browser evidence, new tests, or a full local test run. The app's existing tests and the agent's suite appear on the same pages.

1. Read the target repository's instructions and startup docs. Check its Git status before and after: the generated suite belongs in the app's `.vibegarden/` folder. Change the app itself only when asked. Inspect environment file **keys and URL hosts only**; do not print secrets. Never direct a test run at a production database or site.
2. Make sure the app's dev server is running locally, or find a safe command to start it. Do not create accounts, bypass auth, or invent role coverage.
   For signed-in journeys, ask the user to sign in: run `vibegarden signin` (a member) or `vibegarden signin <role>` (another account, such as `admin`) and ask them to sign in in the opened browser. It waits for a valid local session and saves it privately, outside the output folder; every later run walks that journey. Never inspect or print the saved state. A journey that starts on a record (owner, collaborator) also needs a role config outside the repository, with `startPaths` and `verifyText` (see Role config); pass it with `--config`.
3. Run `vibegarden test`. It opens the app at the address the dev server answers on (`--url <local-url>` names another) and stops with "Your app isn't running" when nothing answers; then run plain `vibegarden` for a source-backed partial tree. The CLI prints progress on stderr and a summary on stdout (see Report below); `--json` prints the same as JSON. Add `--open` to put the tree in front of the user when it is done; without it the tree opens only from an interactive terminal outside CI. The first test run on a machine installs Playwright, and Chromium when there is no Chrome, by itself (once, about a minute): tell the user that is what the wait is. The browser pass maps pages and writes `crawl.json` (routes, pages, interface states and controls the browser found). Each page picture there carries its parts (`elements`): each control, heading and section on screen with its name and, in a development build that says so, its file and line (for a part that is a whole shared component, `use` is the file and line that use it, the place that changes that part alone), which makes good targets for steps.
4. Write tests. For each page, read its code and `crawl.json`, then set the page's `type` (`form`, `list`, `detail`, `static`) and `gated`. Write tests for every kind the page requires, using the code's real validation rules, limits, error branches and API calls, and cite them in `evidence`. Add the page's behaviors (autosave, retries, polling, session expiry and the like) where the code shows them, and link the tests that exercise each. Follow [tests.md](tests.md) for the rubric, file shape, steps and expectations.
   The suite lives with the app, in `<app>/.vibegarden/tests.generated.json`, so it is reviewed in a diff and runs the same on every machine and in CI. **Edit it in place; never regenerate it from scratch.** Keep every existing id. Add tests, fix a test the code shows is wrong, and remove a test only when its page or behavior is gone from the code. A renamed id counts as one removed test and one new one, and loses the test's history. Mark every test that saves data `writes: true`: any other test that tries to save data fails. If the app has an older suite in `<out>/tests.generated.json` and none in the repository, move it there first. The user's own tests go in `<app>/.vibegarden/tests.json`, which the CLI reads by itself; never write to it.
5. Run `vibegarden test` again with the same arguments. Add `--tests <file>` only when the user keeps their own test file somewhere else. Tests that save data run only with the user's agreement: when the app has a command that puts its local data back (a seed or reset script), pass it as `--reset "<command>"`, which also lets those tests run, so every test starts from the same data; ask the user before running one you found yourself. Without a reset command, `--allow-writes` lets them run.
6. Read `COVERAGE.md` and inspect the generated page. Follow source locations for surprising nodes. If a role lacks auth or seed data, ask for that specific setup and rerun when supplied.
7. Report in the shape below. Never rewrite or loosen an expectation to make a test pass: the next run compares with this one and reports it as **Check changed**, first in every report. Change a test only when the code shows the test itself was wrong, and say so in the report. Call a journey complete only when its required tests ran.

Runs are pinned so they repeat: the browser uses UTC, en-US, a light color scheme and reduced motion. Set `settings` in the suite when the app needs another timezone or locale, a fixed date (`now`), or reads through POST (`reads`); see [tests.md](tests.md). For a build, `--strict` exits 1 when a test is broken, failed once and then passed, had its checks changed, the test file has problems, a journey couldn't get in, or the run was partial; pending tests don't fail it.

A completed test records a clip and a caption file in `<out>/clips/`. Typed values are visible in the picture even when the caption masks them. Use local test values and review clips before sharing. By default a failed test retries once in a fresh context. Use `--no-retry` when repeating an action would alter the local data or hide the first failed attempt. Use `--pace <ms>` to give actions more time on screen and `--only <text>` to run a subset by test id or page. Report a filtered run as partial.

The default output is under `~/.vibegarden/<repo-name>` and does not edit the scanned repository. `--out <dir>` chooses another location. `--max-pages` and `--max-states` bound exploration; reaching either limit appears in coverage.

## Every feature change, before and after

When you are about to change, add or fix something a person sees in an app that has a `.vibegarden` folder, or whose `AGENTS.md` carries the Vibegarden note, record it on both sides of your edit. Do it as part of the change, without asking: it changes nothing in the repository or the app's data, takes a few seconds a side, and is how the user sees what you did. Skip it for changes no page shows (a refactor, a backend job, tooling), and say in one line why when you can't do it (no local dev server, no browser).

1. Pick the one test in `.vibegarden/` that walks the feature and checks what must not change (for a pricing change: the prices). If none fits, write it first (step 4 of the test pass, format in [tests.md](tests.md)): it is the check your change is held to, and it belongs in the suite anyway. For a change to something that exists, check what must keep holding, so both sides read Works and the clips show the difference. For something that isn't there yet (a new button, a new page), write the test of the new thing: its Before reads Broken, because the thing doesn't exist, and its After reads Works. Either way the test is written before the edit and not touched after it.
2. Before any edit: `vibegarden before <test id> --name "<the change in three to five words>"`, a short name like "Most popular badge" (the bubble shows it in a line). It records the test on the running app as the journey the test names, and prints **Before: Works** (or Broken, or incomplete). When no dev server answers, it starts the app with its own `dev` script for the recording and stops it again (`after` does the same); with no `dev` script it says the app isn't running. Add `--seed "<what data>"` when the app has seed data, and the same `--config`/`--reset` a test run uses. Incomplete means there is nothing to compare against: fix that or say so, then carry on with the change.
   Edit already made and committed? Record the before side from the commit before it: add `--at <commit>`. In a Vite or Next app that is all; elsewhere add `--start "<the app's dev command, with {port} where the port goes>"`, and it says so when it needs one. It runs that commit from a separate copy and never touches the checkout. Add `--install "<install command>"` only when it says the dependencies differ. Visitor tests only.
3. Make the change, and check it the way you normally would. Don't commit for this: `after` reads uncommitted edits. Wait until the dev server, when one runs, serves the finished change.
4. `vibegarden after` when the change is done. It runs the test exactly as `before` kept it. Never edit that test between the two to make the after side pass; a check that fails after the change is the finding, and you report it as such. If you then change the app again (you fix what it found, or the user asks for another pass), run `vibegarden after --again`: it records the after side once more for the same change, and the same address shows the new result.
5. End your reply on the change with both lines (Before, After) in the CLI's words, a sentence on what the clips show changed, and the `See it:` line exactly as printed: that address opens the change in the garden, side by side, with nothing for the user to find or choose. When the line says to run `vibegarden` first, no live garden is running: start `npx vibegarden --live --no-open` in the background and give the address, or pass the line on. Away from this computer the one file on the `File:` line does the same through **Open a change** in the garden's footer. In a builder, the change runs on a computer instead: see [builders.md](builders.md).

In Claude Code, after `vibegarden init`, hooks hold you to this: your first edit to the app's source in a turn is stopped once with a reminder to run `before` (make the edit again if no person will see it), and a turn that changed the app without a recording is sent back once, with the `before --at HEAD` command to record it from the last commit. Their messages are reminders, not errors: follow them or say in one line why the change has nothing to show. Another hook lets `npx vibegarden before <test id>` (with `--name` and `--at`) and `npx vibegarden after` (with `--again` and `--id`) run without asking the user, in exactly those shapes, optionally ending in ` 2>&1`: run them as written, from the app's folder, one command at a time. Any other flag or a second command in the same line goes to Claude Code's usual prompt.

## Report

The CLI's summary is the report's skeleton:

```
Vibegarden: <out>/index.html
Coverage: <out>/COVERAGE.md
Since your last prompt:
  - <Check changed | Broke | Fixed | Edited | New | Written | Removed> · <test> · <path> · <journey>
Journeys: Visitor · Member: Signed in, Owner (couldn't get in: <reason>)
Tests: 40 work · 2 broken · 12 pending
Broken:
  - <page> (<path> · <journey>): <test> — <what went wrong, in plain words>
```

`<test>` in the summary is the test as the garden names it, a sentence on what it checks ("When a visitor clicks “Annual”, they see “$5/mo”"): use it when you name a test to the user, so your report and the garden say the same thing. `--json` carries it as `name`, beside the test's `id` and its title in the test file (`test`). `COVERAGE.md` has the detail, by title. A failure line reads ``- <role> · `<path>` · <kind> · <test> — <step or expectation>: <plain sentence> (raw: <error>) · <screenshot>``; a not-run line reads `- <reason> — <count>: <ids>. To run: <what would let them run>`.

1. What changed since the last full run, in the CLI's order: checks that changed first (say what the check was and is, and whether the app is really fixed), then broke, fixed, edited, and new, written and removed tests. `vibegarden test --json` gives the same list as `changes`, with each test's before and after. On the first run say it is the baseline; on a partial run say nothing was compared and why.
2. Broken tests, as likely bugs: one plain line each, naming the page, the test, what went wrong and the clip or screenshot. If a test failed once and then passed, report that alongside the works result.
3. Then pending: how many, split into never written, didn't run (with what would let them run), existing tests awaiting a report, and behaviours no test shows. Never say "all tests pass" while anything is pending.
4. Then observed pages and transitions, source-only candidates, journeys that couldn't get in, and remaining limits.
5. End with the path to the tree.

## Acting on a prompt

The user may paste a **Copy for your agent** prompt from the tree. It names the page and path, the test and its id, its steps, what was checked, what went wrong (plain and raw) and the absolute paths of the clip and screenshot when available, and ends with one instruction:

- **Broken test** ("Fix the app so this test works"): watch the clip or open the screenshot, find the cause in the app's code and fix the app. Don't touch the expectation; if the code shows the test itself is wrong, fix the test and say why.
- **Pending, never written** ("Write this test in the test file"): write a test of the named kind for that page and role in `<app>/.vibegarden/tests.generated.json`, from the page's code, then run the CLI again.
- **Pending, didn't run** ("Make this test run"): do what its "To let it run" line says. A missing session needs the user to sign in with `vibegarden signin <role>`; `--reset` or `--allow-writes` needs their agreement; a `:param` left in a `goto` needs a real id from `crawl.json` or seed data.
- **Behaviour no test has shown yet** ("Write a test that shows this happening"): write a test that makes the behaviour happen and link it with `"behaviors": ["<id>"]`.
- **Pending list**: write the listed tests, the most-used pages first, then run the CLI once.
- **Check changed** ("Show what the check was, what it is now"): compare the two checks in the prompt, then make the app pass the original one. If the original check was wrong, say why in the report.
- **Edited** ("Explain why this test changed"): say what changed in the test and whether its old version would still pass.
- **Fixed** ("Verify that the app works with the original check"): confirm the fix in the app's code and rerun.
- **Headline**: changed checks first, then broken tests, as above, then the pending ones.

Run the CLI again after each round and report the result in the shape above.

## Words

Talk to the user as the viewer does. A test is a **test**, named by its label alone, never a "scenario"; results are **works**, **broken** and **pending** (never written, or didn't run). An expectation is **what we checked**. A journey is named by who is using the app, then the state they are in: **Visitor**, **Member · Signed in**, **Member · Owner**, **Member · Collaborator**; the role's `user` names who and its `label` names the state. Behaviors are **behaviours** (British spelling when you talk to the user; `behaviors` stays in the file format). Kinds, ids, raw errors and file locations are for you and for `COVERAGE.md`; give them to the user only when they ask, or beside the plain words when a fix needs them.

## Role config

Saved sign-ins (`vibegarden signin`) are journeys by themselves. A role config, passed with `--config`, adds what a sign-in can't say: a journey that starts on a record, or a different name for who or the state. It can reuse a saved sign-in by naming the same role or pointing at its file (`signin` prints where it kept it).

```json
{
  "roles": [
    { "name": "member", "user": "Editor" },
    { "name": "owner", "storageState": "/absolute/path/to/.vibegarden/.sessions/my-app/member.json", "startPaths": ["/articles/example-id"], "verifyText": "Publish" }
  ]
}
```

`user` and `label` are optional. `user` names who is using the app instead of Visitor, Member or the role's name; owner and collaborator belong to Member unless it says otherwise. `label` names the state instead of Signed out, Signed in, Owner or Collaborator. The viewer picks a journey by who, then by state.
Keep auth state files outside generated output. They can contain session credentials. The generated artifacts never embed them.
Ownership and collaboration are contexts, not account types: the `owner` and `collaborator` journeys need a real article path and visible verification text, otherwise the skill leaves them blocked. (These journeys are separate from page tests.)
