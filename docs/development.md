# Development

Working on Vibegarden itself. [AGENTS.md](../AGENTS.md) covers the editing workflow and project rules. [Words people see](words.md) records wording for the viewer, CLI and skill.

## Install from this checkout

```sh
npm install
npm run install:local     # npm link, and the skill linked into ~/.claude/skills and Codex's skills folder
```

The skill is linked, not copied, so edits to `skills/vibegarden/` reach both agents at once. `--force` replaces a skill folder already there; `--skills-only` leaves the command alone. If you previously linked this checkout under the package name `vibegarden-flow-tree`, run `npm unlink --global vibegarden-flow-tree` first.

## Release

1. Bump the version (`npm version <x.y.z> --no-git-tag-version`), the `"vibegarden": "^x.y.z"` line in `skills/vibegarden/builders.md`, and `version` in `.claude-plugin/plugin.json` and `.codex-plugin/plugin.json`; `test/skill.test.mjs` checks they match.
2. `npm run test:unit`, `npm test`, then review `npm pack --dry-run`.
3. Merge it to `main`. That is the release: `.github/workflows/release.yml` runs CI on every push to `main`, then publishes to npm if `package.json` holds a version npm doesn't have yet. A merge that leaves the version alone publishes nothing. If CI fails, nothing is published, and the next push to `main` that passes publishes it. A published version can't be replaced: a mistake in one is fixed by the next. Lovable and Bolt import the skill from this repository on GitHub, `npx skills add lunox-work/vibegarden` reads it too, and the Claude Code and Codex plugins install from it (`.claude-plugin/`, `.codex-plugin/`, `.agents/plugins/`), so the published skill is whatever `main` holds.
4. Try the release as a newcomer would: `npm run try -- --published` (see Trying it as a newcomer below), and tell the person what you tried, for the product page they keep (`LUNOX.md`).

npm trusts that workflow by its file name in this repository ([trusted publishing](https://docs.npmjs.com/trusted-publishers)), so no token is stored and no security key is asked for at each release. A maintainer of the npm package with two-factor authentication sets this up once, and again if the file is renamed. npm drops a new setup that hasn't published within two days, so do it just before a release:

```sh
npm login
npx npm@11.21.3 trust github vibegarden --repo lunox-work/vibegarden --file release.yml --allow-publish
```

## The lab

`npm run lab` runs a real app built in Lovable, with its full git history, against this checkout's Vibegarden. The app is fetched into the ignored `lab/` folder and never committed; its address and pinned commit are in `lab/lab.json`. The design and what it showed: [the lab spec](specs/2026-12-11-lab-design.md).

```sh
npm run lab -- --repo <address>   # the first time: mirror, clone at the pin, install, start, open the garden.
                                  # Later, another app: stops the lab, removes lab/ and ~/.vibegarden/lovable-app, starts over
npm run lab                       # after that; add --no-open to leave the browser alone. Already running: stops it and starts again
npm run lab -- stop               # stop it from another terminal (or Ctrl-C where it runs)
npm run lab -- where              # the commit the app is at, and its addresses
npm run lab -- reset              # the app back to the pin, its Vibegarden output and saved sign-ins removed (under 1 s)
npm run lab -- at <commit|n|date> # the app at that commit, still running (n counts first-parent commits)
npm run lab -- step [n]           # forward n commits, back with a negative n
npm run lab -- play --from 1 --to 30 --pace 1   # walk the history on a timer
npm run lab -- init               # the newcomer setup from this checkout, linked, with try's checks
npm run lab -- history [--accept] # the history index, checked byte for byte against its expected answer
npm run lab -- changes [--accept] # the changes of the pin and each recorded Claude Code session, rebuilt from nothing and checked the same way
npm run lab -- session [name]     # the app where a recorded Claude Code session left it, its prompts in the garden's Changes (from lab/claude/, read through VIBEGARDEN_CLAUDE_HOMES); reset or at goes back
```

The app is on `http://127.0.0.1:5240` and its garden at `/vibegarden/`. A stand-in on `:5241` answers the app's backend reads, read-only functions and edge functions read by GET from `lab/seed/`; the app's hosted backend is never called. It signs in a made-up user, so the garden's **Sign in** can be tried: in the window it opens, any email with any password, or Continue with Google (as `member@lab.local`); `admin@lab.local` is an admin. Until then only Visitor pages open. An edit to `scripts/lab/backend.mjs` restarts the stand-in. An edit under `src/viewer/` reloads the open garden in place; an edit anywhere else in `src/` restarts the app in about a second. Only the running lab installs packages, once per lockfile; `at`, `step` and `reset` wait for it. `reset` discards the clone's changes and lists them; `--keep` stashes them first. `reset --deps` (lab stopped) reinstalls, `--runtime` also clears `~/.vibegarden/.runtime`.

The lab's garden has a **Dev** bubble at its bottom right (and Shift+D), which grows into the panel, for debugging the whole experience from the page: a terminal, dark over the day theme and bright at night. At its foot, **reset vibegarden**: **all** removes `~/.vibegarden/lovable-app` and grows everything again, as if Vibegarden had never run on the app, the saved sign-ins forgotten too: the tree and the list of changes blank, the tree grows from the ground, and the list comes back once it is read again from git and the prompts. **tree** removes the garden's own pictures and grows the tree from the code, taking every page again; the history stays. **history** removes the visual history (pages before and after) and the logic history (the behaviour examples' answers), then has the newest comparisons made and the logic history built again; one button for both. **auth**, at the right, forgets the app's saved sign-ins and the sign-in window's Chrome profile, with every picture and sketch but the Visitor's, and tries again from none; the tree, the Visitor's pictures and the history stay. While you are signed in to the app in this browser, the garden may take that sign-in again at once: sign out there first to see it with none. **tree** and **history** keep what can't be made again: the copy of the prompts, the addresses seen while browsing, the outcomes you kept. The lab's own app and history index are reset from the terminal (`npm run lab -- reset`, `-- history`). The panel itself is what took the time, in two tabs, with **copy** for a note in `docs/runs/`, and a third, **lunox**, at the right. **tree**: every stage as a live waterfall (the saved pictures, the routes, git history, the settings, the moment the tree is drawn, waiting for the app, starting the browser, any file change), and under the pictures, one step for each journey in its turn, each page with its phases: opening (how many requests, the slowest), going quiet (what it was still loading when it never did), the watch for a redirect, the picture itself. **history**, in two parts. **visual**: each version started for the newest changes of Visitor's journey or for a comparison you opened (its files, its packages, its dev server, each page) and each pair outlined. **logic**: each example compared, its two versions and each run. Both say what they are at, or why they haven't begun. **lunox**: what the person building the app has in front of them as each user (the real pages, pages drawn as someone made up, or bare branches and a padlock), with each way the garden tried to get in, the pages that show nothing and why, and those short of data; what the app is built on, where it checks the sign-in, its database and backend, each with the file that says so; and the kinds of people and roles its code tells apart ([spec](specs/2026-12-17-lunox-tab-design.md)). It never shows a cookie, a token, an email or an environment variable's value, nor does its copy. Click a row for its phases. A phase is coloured by whose time it was: the app answering, held on purpose, or Vibegarden's own work; "where the time went" adds them up, so work done side by side counts more than the clock did. What the engine did (stages, file events, each picture's outcome and why one failed) goes to stderr with `VIBEGARDEN_DEBUG=1`. `npm run lab` always turns the panel on (it sets `VIBEGARDEN_DEVTOOLS=1`): only the person working on Vibegarden runs the lab. Anywhere else it is off unless `VIBEGARDEN_DEVTOOLS=1`. It also needs this code to run from a checkout (a `.git` beside `src/`), so an installed Vibegarden never offers it whatever its environment says, and it is never in a builder's preview. Its requests carry a per-process token (`src/host/dev-tools.mjs`). A cold start of the lab's first app measured on 2026-12-11: the tree in 0.14 s, the 14 Visitor pages at desktop in 17.8 s (1.3 s each), tablet and phone in 13.3 s, every picture in 33 s (tablet and phone pictures are no longer taken since 2026-12-12: the live frame shows those sizes); the history index from nothing in 35.6 s (284 commits).

## Trying it as a newcomer

`npm run try` sets Vibegarden up the way a newcomer would, from a clean start, and checks that it worked: on a throwaway clone of the lab's app at its pin, outside this folder (so packages can't resolve from this checkout), with the app's own `npm run dev` against the stand-in. It runs `npx vibegarden init --yes` (`init` asks nothing now; `--yes` is kept for `--published`, whose version may still ask) and checks what init wrote (and that it left `AGENTS.md` and `.claude/settings.json` alone), the version installed, the garden, the bubble and its status, then removes the clone. It needs the lab fetched once.

```sh
npm run try                 # this checkout, without publishing
npm run try -- --published  # what is on npm now, after a release
npm run try -- --open       # leave the app running at the end and open it
```

Without `--published` the checkout is packed under a one-off version (`0.5.1-try.<time>`) and served by a local npm registry ([Verdaccio](https://verdaccio.org), run through npx for the length of the try, in a temporary folder), so npx and init's own `npm install` take the same path as after a real release: only the registry differs. Nothing reaches npmjs.com. A try takes under a minute. (`--agent`, one real Claude Code session, was set aside with the hooks: see [the stash](../stash/README.md).)

## Tests

```sh
npm test            # everything, including real-browser tests (CI on main, and a push to main)
npm run test:unit   # CLI, scan, routes, engine, graph, journeys and last change (pre-commit)
node --test test/e2e.test.mjs   # a whole run on a small app, sign-in included (about 25 s)
npm run test:demo   # demo logins on twenty small apps, one per sign-in service and pattern (needs their packages once, in out/demo/packages)
npm run test:apps   # the whole run on six apps, then their report (a few minutes); -- spa monorepo for some
npm run preview     # the sample graph as out/preview/sample.html, for checking by eye the states a real app can't give
```

Test files that need a throwaway folder of files make it with `tempFolder` from `test/fixtures/folder.mjs`.

During a small edit, review the diff and check the affected behavior directly when needed. Run a relevant test file with `node --test test/<name>.test.mjs` or open the sample preview for the affected viewer states. The npm scripts load `test/fixtures/own-sessions.mjs` first, as does any test file that imports `test/fixtures/folder.mjs`, so saved sign-ins and the owner files of `homeName` go to a temporary folder; for another file alone, add `--import ./test/fixtures/own-sessions.mjs`. The Git hooks and CI handle the routine suite runs.

`npm test` takes three test files at a time, as CI's machines do: more at once only crowds the browsers, and takes as long. It fails any test, or test file, that runs over six minutes, so a wait that never ends shows up as that test failing rather than a run that never finishes. `test/render.test.mjs`, by far the longest file, runs four of its tests at once (each has its own browser); more starve each other's animations past their waits. A check that something is gone uses `page.evaluate` or `.count()`: a locator's `evaluate` waits Playwright's 30 seconds for an element that isn't there.

`test/e2e.test.mjs` runs the path a person takes, on a small app it writes and serves itself (`test/fixtures/e2e-app.mjs`): `vibegarden --json`, then the live garden through `startProxy`, its pictures, the tree as the Visitor sees it (pages in leaf, Dashboard fallen for want of a sign-in, a page with no picture fallen, a page no link leads to growing as a sapling), Member greyed out under a padlock, and **Sign in** from it, through **Use a separate window**. The sign-in window is the real one, headless, and the test types the email and password where a person would; then the pictures are taken again and Dashboard is opened on Member's tree. Two more runs sign in without it: a browser already signed in to the app, whose sign-in the garden takes with no click, and one that isn't, typing into the app's own sign-in over the garden. Sign-ins and output go to throwaway folders. A change to the scan, the pictures, sign-in, the host or the card that breaks a person's path fails here ([spec](specs/2026-12-13-e2e-ci-design.md)).

`npm run test:apps` runs the same path on six apps of growing size, each written and served by its own file in `test/apps/` (`site.mjs` answers their pages): an Astro brochure site with no sign-in, the starter above, an app builder's single-page app on Vite with its session in the browser's storage and the garden in the app, a Next.js App Router SaaS, a TanStack monorepo of two dozen pages, and a hiring app rendered on its server, with three kinds of user and its sign-in checked in a hook, a layout and a page. That one's own server code runs through Vite (`server.mjs` answers for the framework), so it also checks that each user's pages are drawn before anyone signs in, that a read through POST named in the settings gets its answer, and that a recruiter's account typed into the client's window is kept for the recruiter. Each run checks the rules (the command lists every page, the tree is drawn, pictures are taken and served, each sign-in gets in and its page is pictured; on the single-page app, whose garden is in the app, Member's sign-in is taken from a browser already signed in, with no click, and then, told not to use it, made in the app's own sign-in over the garden, with no window) and sorts each journey's pages as the viewer's model draws them: opened, pending, fallen or a sapling. Each app says what it expects of each journey, so a change that moves a page between them fails until its expectation changes with it: say which in the commit, as for the lab. Every app's `report.json`, with why each page is pending or fallen, and its garden (`garden/garden.html` beside the pictures) are written to `out/apps` (or `VIBEGARDEN_APPS_OUT`) whether the run passes or not; `node scripts/apps-report.mjs` prints them as one table. Each report also has `timings`, in milliseconds from the start of the app's garden: the first page answering (`shell`, with `shellPage` saying whether it was the shell or already the tree), the first tree with pages on the stream (`tree`), the first changes listed (`changes`), Visitor's pictures done (`visitor`) and the garden settled (`settled`: no stage, no picture under way, and every journey's `filling` done, stopped or in need of a sign-in); the report script prints them under Timings. Two rules hold them: "The garden settles, every journey's pictures ended" and "The first page, the tree, the changes, Visitor's pictures and the settled garden are timed", which names what never came. The run is outside `npm test` and the git hooks, since it takes minutes ([spec](specs/2026-12-13-apps-ci-design.md)).

`node scripts/bench-compare.mjs --app <a copy of an app's repository>` times the visual history's before and after on a real app: the newest changes with a Visitor page (`--n`, 5), each opened as a person opens one, then again, and where the time went, from the work log the Dev panel shows (`--json <file>` for every row). `--warm` starts warm copies first, as a garden that takes no pictures does. `--stable <earlier --json>` checks each side is copied exactly as in that run, `--as-opened` compares nothing beforehand, and `--read <ms>` pauses after each comparison as a person reading it would. It adds worktrees to the repository it is given, so give it a copy (`cp -cR` on macOS). Its runs are in [docs/runs/2026-12-19-warm-copies.md](runs/2026-12-19-warm-copies.md) and [docs/runs/2026-12-19-faster-history.md](runs/2026-12-19-faster-history.md).

CI (`.github/workflows/ci.yml`) keeps a pull request light: its `test` job runs `npm run test:unit`, beside the logic tests, about a minute in all. On every push to `main` (there as part of `release.yml`, before anything is published) the same job runs `npm test`, with Playwright's Chromium and its system libraries, and the six apps run in a second job, which adds their report to the job's summary and uploads `out/apps` as the `vibegarden-apps` artifact. So the real-browser tests and the app suite find a break just after its merge, not before: a red `main` gets a pull request that fixes it, and nothing is published from it. Run a file of them yourself before merging when a change is likely to break them (the viewer's layout, the scan, sign-in), as the [working rules](../AGENTS.md) say. To try a Linux run before pushing, run the suite in a `node:22-bookworm` container after `npm ci` and `npx playwright install --with-deps chromium`.

The logic tests (behaviour before and after) run separately in CI on Node 26, which supports network permissions for the isolated handler process. `node --test test/logic.test.mjs test/logic-view.test.mjs` exercises a backend-only commit in a synthetic Git history and verifies Changes at desktop, tablet and phone sizes. Set `VIBEGARDEN_LOGIC_PREVIEW=out/logic-previews` to save those views.

Git checks before CI does. `npm install` in a checkout points git at `.githooks/` (`scripts/hooks.mjs`, the `prepare` script): a commit runs `npm run test:unit` first and a push to `main` runs `npm test`, and either stops if a check fails, with the output in `.git/vibegarden-pre-commit.log` or `.git/vibegarden-pre-push.log`. They test the working tree, so changes left out of a commit are tested too. Any other push runs nothing: a branch for a pull request is left to CI's fast checks, and a merge waits for them; a push that only deletes branches has nothing to test. A push to `main` whose commits all have a tree that already passed `npm test` here runs nothing either (`.git/vibegarden-green-trees`, written after a run from a clean worktree). A clone made before the hooks came turns them on with `npm install` or `node scripts/hooks.mjs`.

A wait of the viewer's is tested with a short deadline of its own: every one reads `LIVE.waits.<name>` with a default (`src/viewer/live.js` lists them), and a test hands others to `renderHtml` through `live: { waits: { … } }`, as `test/viewer-waits.test.mjs` does. The engine and the hosts take theirs as options (`laneMs`, `historyMs`, `compareMs`, `opensMs`, `beatMs`, `healthMs`). A test that puts a script on the path in place of `git` runs it once before anything is timed (`firstRun` in `test/last-change.test.mjs`): the first run of a script just written can stall for tens of seconds on a busy machine.

`VIBEGARDEN_BORROW=0` stops a live garden taking the sign-in its page's browser holds for the app (`src/host/take.mjs`). `VIBEGARDEN_PICTURES=0` stops the live garden taking its own pictures; test files that start hosts set it, and `test/pictures.test.mjs` covers the pictures.

Tests need Playwright's Chromium (`npx playwright install chromium`) or an installed Chrome. Playwright and the MCP SDK are devDependencies here; published copies load them through `src/optional.mjs`, which installs them into `~/.vibegarden/.runtime` on first use (`VIBEGARDEN_RUNTIME` points it elsewhere). The first use is `init`, while it installs vibegarden in the app, or a bare `vibegarden` going live, in the background; Chromium comes as its headless shell where Playwright has one (`runInstaller` in `src/browser.mjs`). Every install runs through `runQuietly`, which stops it after five minutes and says "Still installing…" every ten seconds. When you add a package only some commands need, load it the same way and add it to `OPTIONAL` with the devDependency's range.

Changes to the scan, the graph and the pictures are tried on the lab's app: **all** under **reset vibegarden** in its Dev panel grows the garden as a first run does, and the timings say what each stage took. What a person waits for, in order: the browser opening, the page painting from the graph with no pages, the first tree, the newest 20 changes, Visitor's pictures, and every journey ended. The app suite's report has the same for each of its apps, under Timings. Numbers from the lab go into a note in `docs/runs/` as from "a real app", with its size and nothing that names it ([the last such note](runs/2026-12-18-incremental-garden.md)). The viewer's sample, `test/fixtures/sample-graph.mjs` with `sample-pictures.mjs`, stays under the automated viewer tests: it holds states a real app can't give on demand.

The tests in `stash/test/` belong to the work set aside on 2026-12-12 and don't run: `npm test` takes `test/*.test.mjs` only.

## Documents

| Document | For |
|---|---|
| [Product](../LUNOX.md) | What Vibegarden is, the ideal user journey, what is built, what is missing and the technical limits. Kept by hand: agents read it, never edit it |
| [Architecture](architecture.md) | The pipeline, the modules, `flow.json`, the viewer's parts, lasting decisions, testing and gotchas |
| [Viewer rules](viewer-rules.md) | Tree marks, journeys, page states and the nursery |
| [Sign-in rules](sign-in-rules.md) | Sign-in, session copying and demo logins |
| [Words people see](words.md) | Viewer, CLI and skill wording |
| [The stash](../stash/README.md) | Work set aside on 2026-12-12 (tests as leaves, the replay, run history, a change before and after, the hooks): what is there, where each part plugged in, and how to bring one back |
| [Skill](../skills/vibegarden/SKILL.md) | The agent workflow |
| [Specs](specs/) | Dated design records, one per feature, each with a Status line and, where the code has moved on, a Since then line. A record whose design was replaced is removed, and what still holds from it is under Decisions in the architecture |
| [Research](research.md) | Prior work and the approach taken |
| [Runs](runs/) | Notes from real-app runs that found open issues |
| [Known issues](known-issues.md) | Open problems and proposed fixes |

