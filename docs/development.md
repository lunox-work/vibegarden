# Development

Working on Vibegarden itself. [AGENTS.md](../AGENTS.md) has the rules and the words people see.

## Install from this checkout

```sh
npm install
npm run install:local     # npm link, and the skill linked into ~/.claude/skills and Codex's skills folder
```

The skill is linked, not copied, so edits to `skills/vibegarden/` reach both agents at once. `--force` replaces a skill folder already there; `--skills-only` leaves the command alone. If you previously linked this checkout under the package name `vibegarden-flow-tree`, run `npm unlink --global vibegarden-flow-tree` first.

## Release

1. Bump the version (`npm version <x.y.z> --no-git-tag-version`), the `"vibegarden": "^x.y.z"` line in `skills/vibegarden/builders.md`, and `version` in `.claude-plugin/plugin.json` and `.codex-plugin/plugin.json`; `test/skill.test.mjs` checks they match.
2. `npm run test:unit`, `npm test`, then review `npm pack --dry-run`.
3. `npm publish`. npm asks for the maintainer's security key in the browser.
4. Push `main`. Lovable and Bolt import the skill from this repository on GitHub, `npx skills add lunox-work/vibegarden` reads it too, and the Claude Code and Codex plugins install from it (`.claude-plugin/`, `.codex-plugin/`, `.agents/plugins/`), so the published skill is whatever `main` holds.
5. Try the release as a newcomer would: `npm run try -- --published` (see Trying it as a newcomer below), and tell the person what you tried, for the product page they keep (`LUNOX.md`).

## The lab

`npm run lab` runs a real app built in Lovable, with its full git history, against this checkout's Vibegarden. The app is fetched into the ignored `lab/` folder and never committed; its address and pinned commit are in `lab/lab.json`. The design and what it showed: [the lab spec](specs/2026-12-11-lab-design.md).

```sh
npm run lab -- --repo <address>   # the first time: mirror, clone at the pin, install, start, open the garden
npm run lab                       # after that; add --no-open to leave the browser alone. Already running: prints its addresses
npm run lab -- stop               # stop it from another terminal (or Ctrl-C where it runs)
npm run lab -- where              # the commit the app is at, and its addresses
npm run lab -- reset              # the app back to the pin, its Vibegarden output and saved sign-ins removed (under 1 s)
npm run lab -- at <commit|n|date> # the app at that commit, still running (n counts first-parent commits)
npm run lab -- step [n]           # forward n commits, back with a negative n
npm run lab -- play --from 1 --to 30 --pace 1   # walk the history on a timer
npm run lab -- init               # the newcomer setup from this checkout, linked, with try's checks
npm run lab -- history [--accept] # the history index, checked byte for byte against its expected answer
```

The app is on `http://127.0.0.1:5240` and its garden at `/vibegarden/`. A stand-in on `:5241` answers the app's backend reads from `scripts/lab/seed/` and signs no one in, so only Visitor pages open; the app's hosted backend is never called. An edit under `src/viewer/` reloads the open garden in place; an edit anywhere else in `src/` restarts the app in about a second. Only the running lab installs packages, once per lockfile; `at`, `step` and `reset` wait for it. `reset` discards the clone's changes and lists them; `--keep` stashes them first. `reset --deps` (lab stopped) reinstalls, `--runtime` also clears `~/.vibegarden/.runtime`.

The lab's garden has a **Dev** button in its footer (and Shift+D), for debugging the whole experience from the page: a terminal, dark over the day theme and bright at night. Its actions: **start from zero** removes `~/.vibegarden/lovable-app` (pictures, runs, history, recorded changes; sign-ins stay) and grows the garden from the code as on a first run, the tree blanking and growing from the ground; **restart** does the same keeping the output, as a dev server restart; **retake pictures** removes the garden's own pictures and takes them again; **rebuild history** removes `lab/history-tree` and the index and runs `scripts/lab/history.mjs` again, checked against the expected answer; **reset lab** runs `npm run lab -- reset`, which restarts the app (the page picks it up again). **timings** draws every stage as a live waterfall (the routes, test reports, git history, test files, tests placed, results, the moments the tree and its leaves are drawn, waiting for the app, starting the browser, the pictures at desktop and at tablet and phone with each page's time and the slowest, any file change), with **copy timings** for a note in `docs/runs/`. **log** lists what the engine did: stages, file events, each picture's outcome and why one failed. **inspect** gives the graph's counts, the viewer's state, the snapshots received and their size, the open page or test as JSON, **copy graph**, **download graph**, **forget this browser** (first-visit behaviour again: the bubble's greeting, the theme, notes) and a switch that shows the bubble under automation. `npm run lab` turns the panel on (it sets `VIBEGARDEN_DEVTOOLS=1` unless the variable is already set); `VIBEGARDEN_DEVTOOLS=0 npm run lab` leaves it off, and the lab's last startup line says which. Anywhere else it is off unless `VIBEGARDEN_DEVTOOLS=1`. It also needs this code to run from a checkout (a `.git` beside `src/`), so an installed Vibegarden never offers it whatever its environment says, and it is never in a builder's preview. Its requests carry a per-process token (`src/host/dev-tools.mjs`). A cold start of the lab's app measured on 2026-12-11: the tree in 0.14 s, the 14 Visitor pages at desktop in 17.8 s (1.3 s each), tablet and phone in 13.3 s, every picture in 33 s; the history index from nothing in 35.6 s (284 commits).

## Trying it as a newcomer

`npm run try` sets Vibegarden up the way a newcomer would, from a clean start, and checks that it worked: on a throwaway clone of the lab's app at its pin, outside this folder (so packages can't resolve from this checkout), with the app's own `npm run dev` against the stand-in. It runs `npx vibegarden init --yes` and checks what init wrote, the version installed, the garden, the bubble and its status, then removes the clone. It needs the lab fetched once.

```sh
npm run try                 # this checkout, without publishing
npm run try -- --published  # what is on npm now, after a release
npm run try -- --agent      # also one real Claude Code session with the bubble's prompt (costs tokens)
npm run try -- --open       # leave the app running at the end and open it
```

Without `--published` the checkout is packed under a one-off version (`0.5.1-try.<time>`) and served by a local npm registry ([Verdaccio](https://verdaccio.org), run through npx for the length of the try, in a temporary folder), so npx and init's own `npm install` take the same path as after a real release: only the registry differs. Nothing reaches npmjs.com. A try takes under a minute, a few more with `--agent`.

## Tests

```sh
npm test            # everything, including real-browser tests (about 38 s)
npm run test:unit   # CLI, graph, rubric, prompts and captions (about 1 s)
npm run preview     # the sample graph as out/preview/sample.html, for checking by eye the states a real app can't give
```

Test files that need a throwaway folder of files make it with `tempFolder` from `test/fixtures/folder.mjs`.

`VIBEGARDEN_PICTURES=0` stops the live garden taking its own pictures; test files that start hosts set it, and `test/pictures.test.mjs` covers the pictures.

Tests need Playwright's Chromium (`npx playwright install chromium`) or an installed Chrome. Playwright and the MCP SDK are devDependencies here; published copies load them through `src/optional.mjs`, which installs them into `~/.vibegarden/.runtime` on first use (`VIBEGARDEN_RUNTIME` points it elsewhere). When you add a package only some commands need, load it the same way and add it to `OPTIONAL` with the devDependency's range.

Changes to the scan, the crawl and the runner are tried on the lab's app: with `npm run lab` running, `node ../../bin/vibegarden.mjs test --url http://127.0.0.1:5240` in `lab/lovable-app` (about 2 min). The viewer's sample, `test/fixtures/sample-graph.mjs`, stays under the automated viewer tests: it holds states a real app can't give on demand. To see whether two runs drew the same garden, `node scripts/compare-runs.mjs <a/flow.json> <b/flow.json>` compares their journeys, pages, tests, edges, sizes and display parents, and exits 1 on a difference.

## Documents

| Document | For |
|---|---|
| [Product](../LUNOX.md) | What Vibegarden is, the ideal user journey, what is built, what is missing and the technical limits. Kept by hand: agents read it, never edit it |
| [Architecture](architecture.md) | The pipeline, the modules, `flow.json`, the viewer's parts, lasting decisions, testing and gotchas |
| [Writing tests](../skills/vibegarden/tests.md) | The test and behaviour file format |
| [Skill](../skills/vibegarden/SKILL.md) | The agent workflow |
| [Specs](specs/) | Dated design records, one per feature, each with a Status line and, where the code has moved on, a Since then line. A record whose design was replaced is removed, and what still holds from it is under Decisions in the architecture |
| [Research](research.md) | Prior work and the approach taken |
| [Runs](runs/) | Notes from real-app runs that found open issues |
| [Known issues](known-issues.md) | Open problems and proposed fixes |

