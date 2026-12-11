# A live garden at /vibegarden, grown from the code in seconds

Status: built 2026-12-08.

## Problem

A first run is slow and needs an agent before it shows anything worth seeing:

1. **Pages are guessed.** The scan treats any string that looks like a path as a page. Next.js folder routes are missed, API and auth endpoints get in, and pages are named after whatever heading the crawl saw.
2. **Leaves wait for the agent.** Every page sprouts pending "missing" leaves from the rubric. Real leaves appear only after the agent has read every page and written `tests.generated.json`, which takes minutes, and the app's own tests are ignored.
3. **The output is a file you reopen.** Each run writes `index.html` and opens it. Nothing moves while the run works, and the page is stale as soon as the code changes.

The goal: the first time someone installs it, the garden appears in seconds, from the code alone, the same way every time, and it stays live while they work.

## Decisions

- **The first output is deterministic and needs no agent.** Pages come from the framework's routes. Leaves come from the repo's own tests: a page with no tests has no leaves. Rubric "missing" leaves do not appear until the agent's pass writes its suite. The agent's pass stays, as an optional second step.
- **Leaves are the repo's e2e tests and page component tests.** Unit tests that reach no page are counted, not drawn.
- **Nothing is executed for the first output.** Results come from test reports already on disk; a test without one is pending.
- **It lives in the app's dev server, at `/vibegarden`.** A dev-only plugin where the framework allows it, a proxy in front of the app where it does not.
- **Updates are whole-graph snapshots.** The viewer grows the old tree into the new one with the reshape it already uses for the filter.
- **The product is called vibegarden** everywhere: CLI, package, skill, folders and the words people see.
- **Vibecoding from the garden is the next spec.** This one leaves room for it: an action channel in the engine, unused here.

## Design

### 1. Rename to vibegarden

| Before | After |
|---|---|
| `flow-tree` command, `vibegarden-flow-tree` package | `vibegarden` command and package; `flow-tree` stays as an alias for now |
| `flow-tree-auth` | `vibegarden auth` |
| skill `flow-tree` | skill `vibegarden` |
| `<repo>/.flow-tree/` | `<repo>/.vibegarden/` |
| `~/.flow-tree/<repo>` | `~/.vibegarden/<repo>` |
| "Flow Tree" in shown text and docs | "Vibegarden" |

The old folders are still read when the new ones do not exist, the way the old `scenarios*.json` names are. A run writes only to the new output folder; history is carried over by reading the old folder's `history/` when the new one has none.

### 2. Pages, read by framework

`src/routes/` holds one adapter per framework. An adapter is a pure function from the repo's files to a sorted list of routes, each with the file and line it came from.

| Framework | Read from |
|---|---|
| Next.js App Router | `app/**/page.{js,jsx,ts,tsx,mdx}`; `(group)`, `@slot` and `_private` folders add nothing; `[x]` is `:x`, `[...x]` and `[[...x]]` are `:x*`; `route.ts` and `app/api/**` are skipped |
| Next.js Pages Router | `pages/**`, without `pages/api/**`, `_app`, `_document`, `_error`; `index` is the folder's path |
| React Router (SPA), Vue Router | `<Route path>` elements and `{ path, children }` route objects (`createBrowserRouter`, `useRoutes`, `createRouter`), nested paths joined, read with the TypeScript parser |
| React Router v7 framework mode, Remix | `app/routes.ts` (`route`, `index`, `layout`, `prefix`), else flat route file names (`projects.$id.tsx`, `_index.tsx`) |
| TanStack Router | file routes, read as today |
| SvelteKit | `src/routes/**/+page.svelte` |
| Nuxt | `pages/**/*.vue` |
| Astro | `src/pages/**/*.{astro,md,mdx}` |

- **Which app.** The framework comes from `package.json` dependencies. In a monorepo the app is the first workspace, in sorted path order, with a framework dependency, else the first with a web bundler (Vite, webpack, Parcel); `--app <dir>` picks another. Several frameworks in one app run several adapters and merge their routes.
- **Fallback.** When no adapter matches, today's path-string scan runs, and the footer and summary say "Pages guessed from paths in the code".
- **Names.** A page is named from its path: `/` is Home, `/projects/:id` is Project, `/settings/billing` is Billing. A plain page takes the heading the crawl saw. A pattern page takes one only when two or more of its concrete pages were seen and all share it: one record's title would name every record after it. Home keeps its name. A short segment says less than its parameter, so `/r/:roomId/f/:folderId` is Folder. This closes the two naming issues in known-issues.md.
- **Same input, same output.** Directory walks are sorted, nothing depends on time or on the order the file system returns, and every list in `flow.json` has a defined order. The same commit gives the same `flow.json` apart from `generatedAt`.
- **Fast.** File-system routers need no parsing. Only router config files and test files go through the TypeScript parser.

### 3. Leaves, from the repo's own tests

`src/found/` finds the repo's tests, places each on a page, and reads their last results.

**Finding.**

- Playwright: `testDir` and `testMatch` from `playwright.config.*`, else `**/*.{spec,test}.*` under `tests/`, `e2e/`.
- Cypress: `specPattern` from `cypress.config.*`, else `cypress/e2e/**/*.cy.*`.
- Vitest and Jest: `include`/`testMatch` from their config, else `**/*.{test,spec}.*` outside the e2e folders.
- Each `test()`/`it()` call is a test, titled by its `describe` path: "Projects › creates a project". `skip`, `fixme` and `todo` tests are pending, with the sentence "Skipped in your code". Tests built in a loop or with a computed title are counted as problems, not drawn.

**Placing.**

- **E2E tests** go on the page of the first `page.goto` or `cy.visit` in the test, else in its `beforeEach`. The address can be a literal, a constant in the same file, or a template with a literal start. A concrete path (`/projects/42`) matches its pattern page (`/projects/:id`). Pages the test visits after that are its visits, not its page.
- **Component tests** follow the test file's imports, relative and through tsconfig `paths` aliases, breadth first, to route files. The test goes on a page only when exactly one page is nearest. A tie, or no page within the import graph, leaves it unplaced.
- **Journey.** A test that loads a saved sign-in (`storageState` in its Playwright project or `test.use`, `cy.session`) goes on Member · Signed in. All others go on Visitor.
- **Unplaced tests** are counted, never drawn: "38 tests aren't tied to a page" in the summary and footer, and listed by file in `COVERAGE.md`.

**Results.** Only reports already on disk are read, matched by file and full title:

- Playwright JSON (the json reporter's `outputFile`) and JUnit XML from its junit reporter,
- Vitest JSON and Jest `--json` output,
- any other JUnit XML the test configs name.

A matched test shows Works or Broken, and Details says when that run happened ("From your test run on 2 Dec"). The rest are Pending · "Not run yet". A report that cannot be read or matched is noted in `COVERAGE.md` and otherwise ignored.

**Leaf data.** `id` is `repo:<file>:<title path>`, so history follows a test while its file and title stay. `source` is `repo`, shown as "Written in your code" on the Agent tab with its file and line. There is no `kind`, and no steps or clip until a later run records them.

### 4. The engine and live snapshots

`createGarden({ repo, out })` in `src/garden.mjs` owns the graph. Everything else, the CLI, the plugin, the Next route and the proxy, is a host around it.

- `start()` reads routes, then tests, then reports, publishing a snapshot after each stage, so pages appear before leaves.
- `changed(paths)` takes file events. A router file runs its adapter again; a test file is read again; a report file reads results again; anything else that a component test's import graph reaches re-places those tests. Each change publishes one snapshot.
- `subscribe(fn)` receives snapshots: the whole graph, at most four a second, the last one always sent. A late subscriber gets the current graph at once.
- `act(name, args)` is the action channel for the next spec. It refuses everything in this one.

**The viewer.** `graph` stops being a constant. `applyGraph(next)` rebuilds what the viewer parts derive from the graph (the headline's lists, the outline, search), then grows the current tree into the new one with `reshape`: a new page grows out of its parent's stem, a new leaf unfolds on its branch. The selection stays when its id is still there. The camera fits the growing tree until the user pans or zooms, and then stays where they put it. While a stage runs, the footer says it ("Reading the code…", "Finding tests… 12 files"). In a live page, `/vibegarden/events` is an `EventSource`; when it drops, the page keeps its tree and reconnects with backoff. A saved `index.html` has no stream and behaves as today.

### 5. At /vibegarden in the app's dev server

| Host | How it is added | Covers |
|---|---|---|
| Vite plugin, `vibegarden/vite` | one line in `vite.config.*`; `apply: "serve"` so builds never include it | Vite apps, React Router, TanStack, SvelteKit, Astro, Nuxt, Vue |
| Next.js route, `vibegarden/next` | `app/vibegarden/[[...path]]/route.ts` loading the handler in development, `serverExternalPackages: ["vibegarden"]` and a loopback-bound dev server; the route answers 404 outside development | Next.js |
| Proxy, `vibegarden dev` | nothing in the repo; it starts on its own port in front of the running app, passes every other path through (HMR websockets too) and serves `/vibegarden` | anything else |

- **Pages.** `/vibegarden` serves the viewer (`renderHtml(graph, { live: true })`), `/vibegarden/events` the snapshot stream, `/vibegarden/media/*` screenshots and clips from the output folder.
- **File events.** The Vite plugin passes the dev server's watcher to `changed`. The Next route and the proxy watch the app's folder themselves (`fs.watch`, recursive, ignoring `node_modules`, `.git` and build output).
- **Install: `vibegarden init`.** It finds the framework, adds the devDependency, and adds the plugin to `vite.config.*` or writes the Next route file and adds the external package to Next's config, then prints the address to open. It edits a config only when the change is one import and one entry in a plugins array it can read; otherwise it prints the lines to add, changes nothing, and exits 0. Run again, it changes nothing.
- **Safety.** Dev only. Requests to `/vibegarden/*` are answered only from a loopback address with a Host header of `localhost`, `127.0.0.1` or `[::1]` (against DNS rebinding). Vite checks the socket address even with `--host`. The proxy binds to loopback. For Next, the route checks Host and the address supplied by Next, and the dev server must bind to loopback. The action channel will also require a same-origin `Origin` header and a per-page token; it is closed in this spec.
- **What goes in the repo.** The devDependency, the plugin line or route file, and `.vibegarden/` (the suites). Screenshots, clips, history and `flow.json` stay in `~/.vibegarden/<repo>`. The AGENTS.md rule "Output never goes into the scanned repository" is rewritten to say exactly this.

The CLI stays: `vibegarden <repo>` writes the static `index.html` to share, runs the crawl and the agent's suite, and `--strict` fails a build. It runs the same engine, so its first stage is the same deterministic output.

### 6. The skill

1. Ask before `vibegarden init`, since it edits the dev config, then run it and give the user the `/vibegarden` address. When the app is not running, run `vibegarden <repo>` and give the static file instead.
2. Report what the first output shows: pages, tests found, how many are placed, results read.
3. The agent's pass (crawl, writing `.vibegarden/tests.generated.json`, running it) happens only when the user asks for it. Its leaves and the rubric's pending leaves then join the repo's tests on the same pages.

## Words people see

Added to the AGENTS.md table before they are used:

| In the data | Shown as |
|---|---|
| source `repo` | "Written in your code" (Agent tab) |
| repo test, no report | Pending · "Not run yet" |
| repo test, skipped | Pending · "Skipped in your code" |
| result from a report | Works / Broken · "From your test run on 2 Dec" |
| unplaced tests | "38 tests aren't tied to a page" |
| fallback pages | "Pages guessed from paths in the code" |
| live stages | "Reading the code…", "Finding tests… 12 files", "Reading test results…" |
| app not running (proxy) | "Your app isn't running at :5173" |

## Errors

- A file that does not parse is skipped and listed under "Files we couldn't read" in `COVERAGE.md`; the footer counts them.
- No framework found: the fallback scan, said in the footer.
- A report that cannot be read or matched: noted in `COVERAGE.md`, ignored.
- Proxy with the app down: `/vibegarden` still works and says so; other paths get a plain 502 page naming the address it tried.
- `init` on a config it cannot edit safely: prints the lines, changes nothing, exits 0.
- Dev server restart: the page keeps its tree and reconnects.

## Testing

- **Adapters**: a tiny app per framework, written to a temp folder by `test/routes.test.mjs`, with its expected routes and component files.
- **Determinism**: the engine twice on each fixture, once with directory listings shuffled, gives identical `flow.json` apart from `generatedAt`.
- **Discovery**: fixtures for every `goto`/`visit` form, `beforeEach`, import chains, ties, skipped tests, sign-in tests, loop-built tests, and Playwright JSON, Vitest JSON, Jest JSON and JUnit reports.
- **Engine**: `changed` on router, test, report and component files publishes the expected snapshots; throttling keeps the last one.
- **Hosts**: a real Vite dev server on a fixture serves `/vibegarden` and `/vibegarden/events`, a route file edit brings a new snapshot, and `vite build` output contains no trace of the plugin. The Next handler answers 404 outside development. The proxy passes pages and an HMR websocket through. All three refuse a non-loopback Host.
- **init**: edits a plain `vite.config.ts`, leaves an unusual one untouched and prints the lines, and a second run changes nothing.
- **Viewer**: `applyGraph` grows a new page and leaf, keeps the selection, and stops fitting the camera after the user moves it.
- **Test app** (then `reference-app/`, since removed): it gains a few Playwright and Vitest tests, placed as `expected.json` says (`repoTests`), including a unit test whose subject two pages share (a tie), an API test that opens no page, a `fixme` test and one that fails on a planted bug. `ref.sh` runs them before Vibegarden so their reports are on disk. A loose timing check there: first snapshot within 1 s, the whole first output within 3 s.

## Phases

Each phase ships on its own and leaves the suite green.

1. **Rename** to vibegarden, with the fallbacks.
2. **Pages**: the adapters, names from paths, determinism. The CLI's static output improves at once.
3. **Leaves**: discovery, placement, reports; the first output drops rubric leaves.
4. **Live**: the engine, snapshots, `applyGraph`.
5. **At /vibegarden**: the Vite plugin, the Next route, `vibegarden dev`, `vibegarden init`.
6. **The skill** follows the new first run.

## Not in this change

- Vibecoding from the garden: asking an agent to change the app from a page or leaf. The next spec.
- Buttons on `/vibegarden` that run the crawl or the repo's tests.
- Running the repo's tests to get results; only reports on disk are read.
- Plugins for webpack-only apps without Next, and for Angular.
- Tests that name several journeys.
