# Vibegarden

**Watch every change your coding agent makes, before and after.** And see your web app's pages and tests as a tree.

In your web app's folder:

```sh
npx vibegarden init
```

- It sets the app up once: the garden at `/vibegarden` on your dev server, a small bubble on every page, and a note and hooks for your coding agent. It also gets the recording browser ready.
- Then you only prompt. For every change you ask for, your agent records the app before it edits and again after (in Claude Code, without asking you each time).
- The bubble in the corner of your app says when a change is recorded. **Watch before and after** plays the two side by side.

![The Vibegarden bubble announces a recorded change on the app's page; a click opens the change side by side, before and after](docs/images/bubble-change.webp)

Or paste this into your coding agent:

> Set up Vibegarden in this app: run `npx vibegarden init --yes` in the app's folder, then tell me the addresses it printed.

## Just look first

**Pages are branches, tests are leaves:** green works, red broken, pale pending. To see the tree without changing anything in your app, run this in its folder:

```sh
npx vibegarden
```

![A Vibegarden tree: pages as branches, tests as leaves, with works, broken and pending counts](docs/images/sample-tree.webp)

A few seconds later the tree opens in your browser. It comes from your routes, your own tests (Playwright, Cypress, Vitest, Jest) and their last reports, with no model involved and nothing changed in your repository. Pages with no tests have no leaves, and tests with no report are pending.

If your dev server is running, the tree stays live at `http://localhost:5199/vibegarden/`, updating as you save, until you press Ctrl-C. If it isn't, Vibegarden saves the tree and exits.

You get:

| | |
|---|---|
| `index.html` | The tree, as one page that works offline. Click a page or a test for its details |
| `COVERAGE.md` | What broke, in plain words, then coverage per page and what never ran |
| A live garden | The same tree at `/vibegarden` beside your dev server, while it runs |

All of it goes to `~/.vibegarden/<repo>/`. `npx vibegarden test` opens the app in a browser for screenshots, clips and the journeys a visitor can take, and your agent can write the tests your pages are missing.

Every command, run in your app's folder:

| Command | What it does |
|---|---|
| `vibegarden` | Draw the tree. At a terminal it stays live while your dev server runs |
| `vibegarden test` | Open the app in a browser and run the tests |
| `vibegarden signin [who]` | Sign in once; every later run walks that journey too |
| `vibegarden before <test>` | Record one test before a change |
| `vibegarden after` | Record it again after the change, and print the address that shows both |
| `vibegarden init` | Set the app up: `/vibegarden` on its own dev server with a bubble on every page, and a note and hooks that have your agent record every change |
| `vibegarden traffic <file>` | Show measured traffic on the garden |

## Set up once, then just ask

```sh
npx vibegarden init
```

That is the whole setup. It installs Vibegarden in the app, puts the garden at `/vibegarden` on your own dev server, leaves a short note for your coding agent in `AGENTS.md` (and points `CLAUDE.md` at it), and adds Claude Code hooks to `.claude/settings.json` that hold the agent to the note. Last, it gets the browser that records changes ready (Playwright, and Chromium when you have no Chrome: about a minute, once per computer), and when your dev server is running it opens your app, where the bubble greets you. From then on you only prompt. Ask for a change the way you always do ("show annual savings on the pricing page") and your agent records the app before it edits, records it again after, and ends its reply with where to watch the two:

```
Before: Works · app at 8d637e4 · recorded in 1.7 s
After: Works · app at 8d637e4+dirty · recorded in 1.2 s
See it: http://localhost:5173/vibegarden/change/pricing-annual-savings-3f9a
```

Open that address and the change plays **Side by side**: the same steps before and after, with the areas that differ outlined. Nothing else to run, and no file to find. [Show a change before and after](#show-a-change-before-and-after) has the details.

You don't have to keep the address. On a Vite app a small Vibegarden bubble sits in the bottom right corner of every page while the dev server runs. When a change is recorded it says so, with **Watch before and after**; click it for the latest changes, what is broken, and **Open the garden**. The bubble shows only to you, on your dev server: never in a build, and not in automated browsers.

- **Turn the bubble off** with `vibegarden({ bubble: false })` in `vite.config.*`, or **Hide** it in one tab from its panel.
- **The hooks**, for Claude Code: before the agent's first edit in a turn, they stop it once and ask it to record the before side; at the end of a turn that changed the app without a recording, they send it back to record one from the last commit (`before --at HEAD`) and the after side. A change nobody sees (a refactor, a typo) they let through once the agent says so. A fourth hook lets the agent run the two recording commands without Claude Code asking you each time. Delete the four Vibegarden entries under `hooks` in `.claude/settings.json` to switch them off; other agents read the note only.
- **What the fourth hook trusts.** It approves a command only when the whole command is `npx vibegarden before <test id>` (optionally with `--name "<text>"` and `--at <commit>`) or `npx vibegarden after` (optionally with `--again` and `--id <change id>`), or asks for their help, and nothing else: no other flag, no second command, no `$`, backtick or backslash in the name. Anything else gets Claude Code's usual question, and your own deny rules still win. No permission rule is added: `--reset`, `--start` and `--install` take shell commands, so a rule allowing every `npx vibegarden` command would let any command through. An approved command runs the app's tests in a browser and, when your dev server isn't running, starts the app with its own `dev` script and stops it again: your app's own code, which the agent can already edit.
- **No dev server running?** The agent's recordings start your app with its `dev` script (through your package manager), record, and stop it again, so nothing is left holding the port. The **See it** line then says to start your dev server and open the address.

## Let your agent do it

Add the skill, then ask your agent to "show this app as a Vibegarden". It draws the tree first, then offers the live garden and new tests, and runs the setup above for you. The skill also carries the whole guide for writing tests, and it is the way in for app builders, where there is no terminal.

| Where you build | How |
|---|---|
| Claude Code | `/plugin install vibegarden --marketplace lunox-work/vibegarden`, or in a terminal: `claude plugin marketplace add lunox-work/vibegarden` then `claude plugin install vibegarden@vibegarden` |
| Codex | **Plugins** → **Add a marketplace** → `lunox-work/vibegarden`, then install Vibegarden |
| Cursor, Gemini CLI and other local agents | `npx skills add lunox-work/vibegarden` |
| Replit | In the project's shell: `npx skills add lunox-work/vibegarden` |
| Lovable | **Skills** → **Import from GitHub**: `https://github.com/lunox-work/vibegarden` |
| Bolt | **Skills** → **Add skill** → **From GitHub**: `https://github.com/lunox-work/vibegarden`. Import it again to update |
| Emergent | No skill support yet. Paste into the chat: *Set up Vibegarden in this project by following https://github.com/lunox-work/vibegarden/blob/main/skills/vibegarden/builders.md* |

The skill runs `npx vibegarden` and the other read-only commands without asking. It asks before anything that changes your app.

## Open a live garden

Start your app's dev server, then, in its folder, run `npx vibegarden`. It finds the dev server on the port your Vite config or dev script names, else on the usual ports, and keeps the tree live at `http://localhost:5199/vibegarden/`. The garden forwards app pages and development websockets, so the app works through the same address. `--port` chooses another port, `--no-open` keeps the browser closed, and `--live` keeps the garden running even when no dev server answers (an agent starting it in the background uses this; the garden says when the app is down). Run from a script, a pipe or CI, `vibegarden` always saves the tree and exits.

The tree appears at once, drawn from the code. Then, while your app runs, the garden opens each page in a browser in the background and takes its picture at desktop, tablet and phone sizes. Each picture appears in the tree as soon as it's taken, and the footer counts them ("Taking pictures of the pages… 3 of 13"). Hover a page to see it, and click it to open its picture. It only looks: it clicks nothing and can't save data. Visitor pages are pictured, and so are a signed-in user's pages once `vibegarden signin` has saved a sign-in. When a page's code changes, its picture is taken again. A page that sends visitors to sign in stays without a picture until you pick a signed-in user who can open it. The pictures stay in the output folder, so a restarted dev server shows them at once.

To have `/vibegarden` on the app's own dev server instead:

```sh
npx vibegarden init
```

It says what it will do, then on Enter installs vibegarden with your package manager (npm, pnpm, yarn or bun), adds the plugin to `vite.config.*` or the route to Next.js, and writes the note for your coding agent: a marked block in `AGENTS.md` that it adds to what is there and replaces on a later run, never touching your own words. `CLAUDE.md` is written to import `AGENTS.md` when there is none; one that already imports it is left alone, and one that stands alone gets the same block. Delete the block to stop the recording. The Claude Code hooks go into `.claude/settings.json` beside any you have; a later run updates its own entries and leaves the rest alone, and a settings file it can't read as plain JSON it leaves untouched and says so. When the app has an older vibegarden than the one you ran, it updates it the same way first, since the hooks point at the installed copy. `--yes` skips the question, for scripts and agents; without a terminal and without `--yes` it changes nothing. It never edits a config it can't read safely: it prints the lines to add instead. A copy linked from a checkout (`npm link vibegarden`) stays out of `package.json`. Last, it gets the recording browser ready; if that fails it says why and changes nothing else, and the first recording tries again. For Vite, when your dev server is running and you ran `init` at a terminal, it opens your app (`--no-open` keeps it closed); otherwise it says where the bubble will be. The garden is at the Vibegarden address in the dev server's startup output. For Next.js App Router, start `next dev --hostname 127.0.0.1` and open `http://localhost:3000/vibegarden` using the port that Next prints.

## In an app builder

Lovable, Bolt and Replit serve the app's preview from their own domains, and the live garden normally answers only on `localhost`. Preview mode lets the builder's preview show it:

```ts
// vite.config.ts
import vibegarden from "vibegarden/vite";
export default defineConfig({ plugins: [react(), vibegarden({ preview: true })] });
```

For Next.js App Router, the route file `app/vibegarden/[[...path]]/route.ts` loads `vibegarden/next/preview` instead of `vibegarden/next`. With a shell, `npx vibegarden init --preview` makes either edit. Without one, the skill's agent makes it ([builders.md](skills/vibegarden/builders.md)).

Preview mode is read-only. It answers `GET` from any host, never accepts agent requests, and its footer says "Anyone with this preview link can see this garden." It still never runs in a build. Tests need a browser on the same machine as the app, so tests written in Lovable or Bolt stay pending until the project is synced to a computer and run there. Replit can run them when Playwright's Chromium installs.

## Ask an agent from the garden

Start your app's dev server with `VIBEGARDEN_AGENTS=1`. For example, run `VIBEGARDEN_AGENTS=1 npm run dev`, or `VIBEGARDEN_AGENTS=1 npx vibegarden` beside your dev server. For an existing Next.js setup, rerun `vibegarden init` to update a route it generated, then restart the loopback-bound dev server.

Open a page or test in `/vibegarden`, choose **Ask an agent**, and describe the change. **Review request** shows the exact text and destination. Use this on a development checkout you trust.

| Agent | Setup and result |
|---|---|
| Claude Code | Sign in through the installed Claude CLI, then start the dev server from a terminal that can run `claude`. The agent edits the current checkout. **View changes** shows its working-tree diff, which can include edits already in that checkout. |
| Lovable | Connect your Lovable account and enter the existing Lovable project URL or ID. The request runs in that project's chat. The garden shows its response and a diff when Lovable supplies one. |
| Replit | Connect your Replit account and enter the existing editor URL or app ID. Replit Agent accepts the request and the project shows its progress. |
| Bolt | Paste the existing Bolt editor URL. Copy the reviewed request and open the project to send it in Bolt. |

For a Claude Code edit started on a signed-out Vibegarden test that does not save data, the garden reruns the original test against the local app and updates its leaf. Use the app's established test runner for repository-native tests and tests that require sign-in or save data. Hosted provider edits are reviewed in the provider's preview. Sync the matching checkout and use its normal test run to bring those results back into Vibegarden.

## Point at a part and ask

Every page picture a test run saves also records the parts on it: what each part is, where it is on the screen, and, when the app says so, where it is in the code. Open a page in the garden and press **Edit page** beside the **Desktop**, **Tablet** and **Phone** icons. Move over the picture to see each part named, click one, and write what should change there. **Wider part** picks the part around it, such as the whole card around a button. Add as many notes as you like, on one page or several, at any size.

The notes strip under the address bar turns all of them into one request, numbered in the order you made them, with each part's page, its name, its file and line, and what should change:

- **Copy request** puts it on the clipboard, to paste into Lovable's chat, Bolt, Replit or any coding agent. This works in a saved report and in a builder's preview.
- **Ask an agent**, in a live garden with agent actions on, sends it to Claude Code, Lovable or Replit after the same review as any other request.

Where a part is in the code comes from the app's development build: React 18's development source, React 19's element stacks mapped through the dev server's source maps, `lovable-tagger`, or `data-lov-id` and `data-component-*` attributes. A part that is a whole shared component, such as a `Button` from a UI kit, names the file and line that use it first and the component's own file second, so a change to one button doesn't land on all of them. Other frameworks get each part's kind, name and place on the screen, which an agent can search for. The request says which run its pictures came from, since the code may have moved since. Notes stay in your browser until you clear them.

## Show measured traffic

Import a version 1 traffic JSON file into the app's garden.

```sh
vibegarden traffic traffic.json
vibegarden traffic traffic.json --preview
```

Open **Traffic** on the local dev garden to show measured links and sources. The Counts panel names the provider, date window and measure. Pass `--app` to select a workspace and `--out` if its live host uses a custom output directory. The explicit `--preview` also writes `traffic.html` for offline review.

The file manifest names the provider, domain, time zone, kind and metric, plus an inclusive start and exclusive end with explicit time offsets. Event files contain timestamped page views with session IDs and an optional event ID, sequence, and recorded entry source. Aggregate files supply page totals, source counts, or measured links.

The live garden loads one snapshot for the selected app. Its cache contains derived route counts and provenance. Traffic describes the whole app and appears alongside the selected test journey.

## Run the tests

The examples below call `vibegarden`. Where it isn't installed in the app or globally, run `npx vibegarden` with the same arguments.

With the dev server running, in the app's folder:

```sh
vibegarden test
```

It opens the app at the address the live garden finds (`--url` names another; local addresses only), walks each journey, and runs the tests. With no app answering it stops and says so. While it works it says what it is doing ("Reading the code…", "Opening pages · Visitor (12)…", "Opening pages at tablet and phone sizes (12)…", "Running tests 14/52…"), then prints a summary in the viewer's words:

```
Vibegarden: /home/me/.vibegarden/my-app/index.html
Coverage: /home/me/.vibegarden/my-app/COVERAGE.md
Tests from: .vibegarden/tests.generated.json · .vibegarden/tests.json
Since your last prompt:
  - Broke · When a visitor types a long text into “Email” and clicks “Create account”, they see “That email is too long” · /signup · Visitor
  - Edited · When a visitor opens Pricing, they see “Simple plans” · /pricing · Visitor
Journeys: Visitor · Signed in
Tests: 40 work · 2 broken · 12 pending
Broken:
  - Signup (/signup · Visitor): When a visitor types a long text into “Email” and clicks “Create account”, they see “That email is too long” — Couldn't find the “Create account” button after 10 s
Pages: /home/me/.vibegarden/my-app/pages/pages-8d637e4.vibegarden.json (1.2 MB; for a builder's preview, choose it with Open a change)
```

Progress goes to stderr and the summary to stdout, so piping the summary keeps it clean. A test is named as the garden names it, by what it checks. `--json` prints the run as JSON instead (paths, counts, broken tests with their id, their name in the test file and that sentence, the run and what changed), for an agent. Run from a terminal, it then opens the tree in your browser; it doesn't when output is piped, in CI, or with `--no-open` or `--json`, unless you pass `--open`.

The first `vibegarden test` on a machine installs Playwright, and Chromium when there is no Chrome, into `~/.vibegarden/.runtime` (once, about a minute). Agent requests to Lovable and Replit install their client the same way. Where `vibegarden init` installed vibegarden in the app, it uses the app's Playwright instead.

Vibegarden writes reports and recordings to `~/.vibegarden/<repo-name>/` by default:

| File | What it is |
|---|---|
| `index.html` | The tree, as one offline page |
| `COVERAGE.md` | Failures first, each in plain words with the raw error beside it, then coverage per journey, then what did not run, why, and what would let it run |
| `flow.json` | The graph behind the tree |
| `crawl.json` | What the browser found, interface states included |
| `shots/` | Screenshots from the crawl and from each test step |
| `clips/` | A WebM clip and a WebVTT caption file for each test that recorded |
| `history/history.json` | One line per full run and every version of every test, for comparing runs |
| `history/clips/` | The last clip in which a test worked, kept when it broke or its checks changed |
| `pairs/<id>/` | One change before and after (`vibegarden before`, `vibegarden after`): each side's clip and screenshots, `<id>.vibegarden.json` to open in the garden, and `evidence/` with the same files apart |
| `pages/` | The last test run's pictures at each size, as one file to open in a builder's preview |

After a full run, screenshots and clips that no test or page uses any more are deleted.

| Option | Effect |
|---|---|
| `--url <local-url>` | The app's address, when Vibegarden doesn't find it. Local addresses only |
| `--config <roles.json>` | Journeys that start on a record, see below |
| `--tests <file>` | Your own test file, see below |
| `--reset <command>` | Put the app's data back before the tests and after every attempt of a test that saves data, by running this command in the app's folder (2-minute limit), and let those tests run, against localhost only. A failing reset stops the run |
| `--allow-writes` | Let tests that save data run when the app has no reset command, against localhost only |
| `--strict` | Exit 1 when the run shouldn't pass a build; see [In CI](#in-ci). Never opens a browser |
| `--only <text>` | Run tests whose id or page contains the text, ignoring case. Other tests remain pending and the run is marked partial |
| `--pace <ms>` | Add a delay in milliseconds after each action for a slower recording. Default 0 |
| `--no-retry` | Run each test once. By default a broken test gets one retry |
| `--out <dir>` | Write somewhere else |
| `--app <dir>` | In a monorepo, the app to read. By default, the first workspace with a router (Next.js, React Router, Remix, TanStack, SvelteKit, Nuxt, Astro, Vue Router) |
| `--max-pages N`, `--max-states N` | Bound the crawl (defaults 30 and 80). Reaching a limit shows in coverage |
| `--json` | Print the run as JSON instead of the summary. Opens nothing |
| `--open` | Open the tree when the run ends, even when output is piped (as an agent runs it) |
| `--no-open` | Don't open the tree, even from a terminal |

`vibegarden` without `test` takes `--config`, `--tests`, `--out`, `--app`, `--json`, `--open` and `--no-open` too, plus `--live` and `--port` for the live garden.

### Signed-in journeys

Sign in yourself, once per account, with the dev server running:

```sh
vibegarden signin            # a member
vibegarden signin admin      # another account, by its role name
```

A Chrome window opens on the app. Sign in there; Vibegarden waits up to five minutes for a session, saves it, and every later `vibegarden`, `vibegarden test`, `before` and `after` walks that journey too. A journey that starts on a record (owner, collaborator) also needs a role config, which can reuse a saved sign-in by naming it:

```sh
vibegarden test --config /private/path/roles.json
```

```json
{
  "roles": [
    { "name": "owner", "storageState": "/home/me/.vibegarden/.sessions/my-app/member.json", "startPaths": ["/articles/42"], "verifyText": "Publish" }
  ]
}
```

Journeys are chosen with two dropdowns: **who** is using the app, then the **state** they are in. `guest` is Visitor · Signed out; `member` is Member · Signed in; owner and collaborator are Member · Owner and Member · Collaborator; another account keeps its name (`admin` is Admin · Signed in). Give a role a `"user"` to name who it is (`{ "name": "newcomer", "user": "New account" }`) and a `"label"` to name its state.

A saved sign-in holds credentials. `signin` keeps it in `~/.vibegarden/.sessions/<repo>/<who>.json`, readable only by you and outside the output folder; the generated files never include it. Delete the file to stop walking that journey. `signin` treats a session endpoint answering with a user id as signed in. It uses `/api/auth/get-session` unless you pass `--session-path`, and the address the live garden finds unless you pass `--url`.

Owner and collaborator are **contexts**: the same account in a different relation to a record. A context journey needs a real `startPaths` entry and `verifyText` that shows on it. Until that text is seen, the journey stays blocked.

### Tests

The tests live with the app, in its `.vibegarden/` folder, so they are reviewed in diffs and run the same on every machine and in CI:

| File | Written by | Read by the CLI |
|---|---|---|
| `.vibegarden/tests.generated.json` | your agent, through the skill. It edits the file in place and keeps test ids stable, so each test keeps its history | yes |
| `.vibegarden/tests.json` | you. Neither the CLI nor the skill writes to it | yes, unless `--tests` names another file |

The CLI only reads them; its output still goes to `~/.vibegarden/<repo-name>/`. An app without `.vibegarden/tests.generated.json` falls back to `tests.generated.json` in the output folder, and the summary suggests moving it.

The skill reads each page's code and writes its tests. Each page type requires certain kinds: a form needs happy, invalid, boundary, failure and recovery tests, for example. A required kind that nothing covers shows as a missing leaf. The skill also records **behaviours**, what a page does even when nobody is looking (autosave, retries, session expiry). Each is drawn as a ring, never a leaf, inside the page's end-on view at the foot of Details (**Layers of your page**), marked works, broken or pending by the tests that show them; a ring opens its behaviour in Details.

Keep your own tests in `.vibegarden/tests.json`, or pass another file with `--tests`. A test there replaces a generated one with the same `id`.

Your file can also correct a page's `type` or `gated`, and waive a kind the page does not need, with the reason on record:

```json
{ "version": 1, "pages": { "/articles/new": { "waive": { "boundary": "no limits on this form" } } }, "tests": [] }
```

Tests that create or change data (`"writes": true`) run only with `--reset` or `--allow-writes`, and only against localhost. Any other test that tries to save data fails: see [Repeatable runs](#repeatable-runs). Failure cases can use `fail` steps to fake the response in the browser. A retry uses a fresh browser session and can repeat changes to the local app's data.

The file format, the rubric and the step and expectation reference: [writing tests](skills/vibegarden/tests.md).

### Repeatable runs

A test should give the same result on every run, on every machine:

- **The browser is pinned.** Every test and the crawl run at 1280×800 in UTC, en-US, light color scheme, with reduced motion. Set `settings` in a test file to change the timezone or locale, to fix the date the app sees (`now`, for apps that show dates), or to let reads through POST pass the writes guard (`reads`). See [writing tests](skills/vibegarden/tests.md#settings).
- **Only tests marked `writes: true` save data.** Any other test that sends anything but a GET, HEAD or OPTIONS request to a local address (the app, or its API on another port), except one a `fail` step fakes or `reads` allows, has that request stopped and fails with "Tried to save data (POST /api/articles), but this test isn't marked as saving data".
- **`--reset` puts the data back.** Give it the app's own seed or reset command: `vibegarden test --reset "npm run db:reset"`. That also lets tests that save data run. It runs before the tests and after every attempt of a test that saves data, so each test starts from the same data. It is a command-line flag only: a file in the repository can never make the CLI run a command.
- **Flaky tests are named.** A test that failed once and then passed shows as works, with "Failed once, then passed". The summary and `COVERAGE.md` list it, and `--strict` fails on it. Use `--no-retry` to see first attempts only.

### In CI

`--strict` makes the exit code mean something. It exits 1, and the summary's last line says why, when:

- a test is broken,
- a test failed once, then passed,
- a test's check changed after it broke (only when there is an earlier run to compare with),
- a test file has problems,
- a journey the browser tried couldn't get in, or was stopped at sign-in where it starts,
- the run was partial: the app couldn't be opened, `--only`, or a journey that ran last time couldn't get in.

Pending tests never fail it. Without `--strict` the exit code is 0 unless the tool itself failed.

A GitHub Actions job, for an app that serves itself on port 5175. Vibegarden installs Playwright on its first run and drives the runner's own Chrome.

```yaml
# .github/workflows/vibegarden.yml
jobs:
  vibegarden:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: npm ci
      - run: npm run dev &               # the app, on localhost
      - run: npx wait-on http://localhost:5175
      - run: npx vibegarden test --strict --out "$RUNNER_TEMP/vibegarden" --reset "npm run db:reset"
      - uses: actions/upload-artifact@v4
        if: always()
        with: { name: vibegarden, path: "${{ runner.temp }}/vibegarden" }
```

The uploaded folder holds the tree, `COVERAGE.md` and every clip. A fresh runner has no history, so a CI run judges results, not changes; keep the history on your machine, or restore `history/` from a cache to compare across builds. Signed-in journeys need a saved session in CI as well: write it from a secret to a file outside the checkout and point a role config at it with `--config`.

### What changed

Each full run is compared with the last full run, test by test, by its steps, its checks and its result. The summary, the top of `COVERAGE.md` and the tree's footer show what changed since your last prompt.

| Change | When |
|---|---|
| **Check changed** | Broken last time, works now, and what it checks changed. Always listed first: it usually means a check was loosened, not that the app was fixed |
| **Broke** | Worked last time, broken now |
| **Fixed** | Broken last time, works now, with the same checks. If the checks went back to how they were when the test last worked, it says "check put back as it was" |
| **Edited** | Same result, different steps or checks |

`COVERAGE.md` and the `changes` in `--json` also list new, newly written and removed tests. A renamed test id counts as one removed and one new test. A test that passed on retry, or did not run this time, is not a change: it keeps its last result.

A run limited by `--only`, or one where a journey that ran last time could not get in, is partial: it still writes the tree and the report, says it was not compared, and leaves the history as it was. The first full run is the baseline and reports nothing. A run where nothing changed adds one line to `history.json` and no files.

When a test breaks or its checks change, the last clip in which it worked moves to `history/clips/`, and **Last time it worked** plays it in the same player with one sentence on what differs. Clips of removed tests are deleted after 10 runs.

`vibegarden test --json` gives the run and every change, with each test's before and after, for an agent.

The run records the scanned repository's commit (`+dirty` with uncommitted changes) by reading `git`; it never writes to the repository.

### Reading the tree

The first screen is the app's **Sitemap**: the tree draws it, and the panel on the left lists the same pages as text, with the journey pickers and the Works, Broken and Pending toggles. The toggles count the open journey ("this journey"); the footer counts every journey. In a replay the Sitemap folds into a drawer so the recording takes the width; its **Sitemap** button opens it again.

The footer summarizes the whole app, such as "52 tests · 38 work · 2 broken · 12 pending". The broken and pending counts open lists where you can pick a test to replay. Search is centered above the tree. During replay, the search icon on the right expands the field across the space between the panels. After a compared run it adds what changed, such as "1 broke · 1 check changed since your last prompt · 2 broken · 12 pending in 2 journeys", and each of those opens its list too. A changed test says so beside its result on its verdict and in Details: "Broken · new since your last prompt". It opens on the journey you looked at last, or else the one with the most broken tests. Pending leaves are muted until you open their page, hover them, search for them or filter on Pending; they are still drawn and counted. The filters reshape the tree to only those tests, on their pages and the branches leading to them: shared branches move into place, the rest draw back or grow out. The counts on the filters stay the whole journey's. A folded cluster's fan shows its mix: one red blade for each share of broken tests, never a red fan for one broken test. While a replay plays, the tree in the bottom-left card becomes a tube map of the page: the ways in from the root below (the heavier line is the way being replayed), the pages it leads to above, and a dot with a "You are here" tag for where you are. Route colours never use the green, red or pale of a result. Click a station to replay the way to it. Click a leaf to play its recording. The timeline follows the actions and checks, and clicking a caption seeks to that point. The verdict appears after playback, beside the last picture so what the page showed stays in view. Anything pending says why, then what to do next ("Next: Sign in once with vibegarden signin member, then run vibegarden test."). Reports with screenshots alone still have a step-by-step replay. A test that passed on retry shows **Works** and says “Failed once, then passed” in Details. Details starts closed during a replay so the page gets the room; **Details** in the replay's title bar opens it, and it stays open until you close it. Tests are named by what they check, in a sentence such as "When a visitor clicks “Annual”, they see “$5/mo”"; hovering a leaf says the same, with "Test · Works". The **Agent** tab in Details, after a page's **Tests** or a test's **Steps**, holds what your coding agent needs, in plain words: the test's own name, kinds, raw errors and ids, where it is in the code as cards you can copy, and what changed as a timeline with links to the commit, the test, or the recording from when it last worked. Hovering a page on the tree shows when its code last changed beside its picture ("Changed 5 min ago", by Claude Code, Lovable or whoever committed it, or "Not committed yet"), and Details repeats it with the commit's message and the file. The times come from the repository's git history, read when the garden starts; a file only one page uses counts for that page, a shared one for none. When the code behind a page changes (an API route it calls, a Supabase edge function, a table it reads), a thin vein of warm light runs inside that page's branch for a day, and the hover card and Details say "Code behind it changed 12 min ago", what the page uses, and the file. The sun/moon button at the right end of the footer switches to night mode, the same garden after dark; the viewer follows your system setting until you choose, and remembers the choice for every report in this browser.

**Copy for your agent** sits on the pending list, every broken, pending or changed test, and every behaviour not yet shown working. It copies a prompt to hand your coding agent: the page and its path, the test and its id, its steps, what was checked, what went wrong in plain words and raw, and the absolute paths of the screenshot and clip when available. Each prompt ends with one instruction:

| For | Ends with |
|---|---|
| A broken test | Fix the app so this test works. Don't change what the test checks unless the test is wrong; if it is, say why. |
| A test never written | Write this test in the test file and run vibegarden again. |
| A test that didn't run | Make this test run, then run vibegarden again. (It also says what would let it run.) |
| A behaviour no test shows | Write a test that shows this happening. |
| The pending list | Write these tests in the test file, the ones on the most-used pages first, and run vibegarden again. |
| A check that changed | This test passed after its check changed. Show what the check was, what it is now, and whether the app is actually fixed. |
| An edited test | Explain why this test changed and whether its old version would still pass. |
| A fixed test | Verify that the app works with the original check. |

When the browser refuses the clipboard, the prompt opens in a box, selected, to copy by hand.

Captions mask values typed into fields named like passwords, tokens, keys, PINs and one-time codes. The recorded picture can still show typed values and anything else visible in the app. Use local test data and review the clips before sharing them.

![A broken test's replay shows what was checked and offers Copy for your agent](docs/images/sample-broken-replay.webp)

## Show a change before and after

Ask your agent for a change ("show annual savings on the pricing page") and, after `vibegarden init` or with the skill, it records one saved test on the app as it is, makes the change, and records the same test again. When no test walks what you asked for, it writes one first; a test of something that doesn't exist yet reads Broken before and Works after. Both sides run the same steps with the same checks, so the clips show what changed and the checks show what still holds. Its reply ends with both results and the address of the change.

The agent runs two commands, which you can also run yourself around any edit:

```sh
vibegarden before pricing.custom.yearly --name "Pricing annual savings"
# make the change and let the dev server reload, then:
vibegarden after
```

```
Change: pricing-annual-savings-3f9a · Pricing annual savings
Test: Yearly billing shows yearly prices · Visitor · /pricing
Before: Works · app at 8d637e4 · recorded in 1.7 s
After: Works · app at b8529aa · recorded in 1.2 s
File: /home/me/.vibegarden/web-app/pairs/pricing-annual-savings-3f9a/pricing-annual-savings-3f9a.vibegarden.json (498 KB; choose it with Open a change in the garden, or drop it there)
See it: http://localhost:5173/vibegarden/change/pricing-annual-savings-3f9a
```

Every change recorded for the app is listed under **Changes** in a live garden's footer and in the bubble's panel, newest first, with both sides' results: "Before: Works · After: Broken", or "waiting for its after side".

**See it** is the change's own page in a live garden: `/vibegarden/change/<id>` opens the garden on that test with **Side by side** showing. It names your dev server when `vibegarden init` put the garden there, else the live garden at `:5199` when one is running, else it says to run `vibegarden` first. The address works for as long as the change is in the output folder, on this computer only.

- **No dev server running?** `before` and `after` start the app with its `dev` script through your package manager ("Your app isn't running, so starting it with npm run dev…"), wait up to 60 s for the port your Vite config or dev script names (else Vite's 5173 or Next's 3000), record, and stop it again. With no `dev` script they say the app isn't running.
- **`before <test>`** runs only that test, once, on the running app, as the journey the test names, and keeps its steps, checks and the suite's settings as they are now. The change is named after the test's title unless `--name` says otherwise. `--seed <text>` notes which data it ran on. `--url`, `--config`, `--reset` and `--allow-writes` work as in `vibegarden test`.
- **`after`** runs what `before` kept, even if the test file changed since (it says so). A check that fails after the change is a result, not an error. It reads uncommitted edits; it refuses only when the checkout is clean and still at the commit `before` saw. With several changes waiting it lists them; name one with `--id`. Asked again it gives the saved result. **`after --again`** records the after side once more, for when the app changed again after the first recording (a fix, a second pass): the before side and the test stay as they were, and the same address shows the new result. Without `--id` it takes the change begun last.
- A side with a missing clip or screenshot, or a test that didn't run, is **incomplete** and exits 1.
- **Already made the change?** Record the before side from an earlier commit: `--at <commit>`. In a Vite or Next app Vibegarden knows how to start it; elsewhere add `--start "<command that runs the app, with {port}>"`. Vibegarden checks that commit out into a separate folder under the output folder (a git worktree), starts it there on a free port and records against it; your checkout, branch and files stay as they are, and the copy is removed afterwards, even when the command is stopped. The copy uses your `node_modules` and your untracked `.env` files; when the lockfile differs at that commit, add `--install "<command>"` (for example `--install "npm ci"`). Then run `after` as usual against your running app. Visitor tests only for now: a saved sign-in belongs to the app's own address.

  ```sh
  vibegarden before pricing.custom.yearly --at HEAD~1
  ```
- The After line also says what the page reported after the change that it didn't before: errors in the page and requests that now fail (`After: Works · 1 new error in the page`), or `no new errors in the page`. This never turns Works into Broken. The garden says the same on **After** and **Side by side**; the file you share carries counts and `METHOD /path (status)` only, never the error text.

Away from that address (a saved report, another computer, a builder's preview), **Open a change** in the garden's footer takes the one file on the `File:` line, or drop it anywhere on the garden. The test's replay then has **Before**, **After**, **Side by side** and **This run** above the clip. **Side by side** shows each step's picture from both sides next to each other, and **Show what changed** outlines the areas that differ. The outline only shows where to look: Works and Broken come from the checks. The file is read in your browser and never uploaded, so this works in a saved report, a live garden and a builder's preview alike. The `evidence/` folder beside it holds the same clips and pictures as separate files, for looking at directly.

### Pages at three sizes

`vibegarden test` opens every page it reached again at tablet (768 × 1024) and phone (390 × 844) sizes, beside the desktop picture (1280 × 800). These are Chromium windows of those sizes, not phone emulation: the page's own breakpoints decide the layout. A page's replay offers **Desktop**, **Tablet** and **Phone** icons at the right of its address bar; a size with no picture says why (the page went elsewhere, or its heading never showed).

A builder's preview can't read your output folder, so every test run also writes its pictures into one file under `<out>/pages/`, named on the summary's `Pages:` line, for **Open a change** (about 57 KB a picture).

## Limits

The CLI reads framework routes, with a path-string fallback for unknown frameworks. With `vibegarden test` it follows links and safe UI-only controls and runs the Vibegarden suite. It does not write tests itself (the skill does), create accounts, record real user sessions, or prove that every code path is reachable. Pictures at tablet and phone sizes are Chromium windows, not real devices, and clips are recorded at desktop size only. Edit page works on page pictures, not on clips or a change's before and after, and ties parts to code only in development builds that say where each element is written. Tests and the crawl can't save to local addresses or to the hosts in `settings.writeHosts` (an app's hosted backend, such as Supabase); a save to any other host still goes through, and the summary names that host. `COVERAGE.md` keeps these limits visible.

## License

[Apache-2.0](LICENSE), copyright 2026 The Vibegarden authors. You may use, change and redistribute Vibegarden, including the skill on its own and in commercial work. If you redistribute it or build on it, keep the [LICENSE](LICENSE) and [NOTICE](NOTICE) files with your copy and mark the files you changed. The skill folder carries its own copies of both, so they travel with it when it is installed or shared.
