# Architecture

The engine builds a graph of an app's pages from its routes and its git history. Dev hosts serve that graph at `/vibegarden` and take a picture of each page while the app runs; the CLI saves the same graph as an offline page. The skill opens the first tree.

Tests as leaves, the test run and its crawl, clips and their replay, run history, a change before and after and the Claude Code hooks were set aside on 2026-12-12. They are in [stash/](../stash/README.md), with this document as it was (`stash/docs/architecture.md`). Nothing here imports from there.

## Pipeline

```
repo ──scan──▶ routes (by framework, else guessed) + journeys
                      │
       git ──last change──▶ when each page's code changed, and the code behind it
                      │
               build──▶ graph: every page in every journey                 → flow.json
                      │
            pictures──▶ a live garden only: each page at three sizes        → pictures.json, shots/
                      │
               render──▶ index.html, or snapshots to /vibegarden
```

`src/cli.mjs` runs the first three steps through the engine (`src/garden.mjs`), saying "Reading the code…" on stderr, writes `flow.json` and `index.html`, then prints a plain summary on stdout (or the run as JSON with `--json`, `runJson`) and, from an interactive terminal outside CI, opens `index.html` unless `--no-open` is given. Output goes to `~/.vibegarden/<repo-name>/` unless `--out` says otherwise, and never into the scanned repository. Each file is written whole under a temporary name and renamed.

The commands (`main`): a bare `vibegarden` reads the code, opens no browser, and lays the pictures a live garden already took over the pages (`applyPictures`). At a terminal (`wantsLive`: stdout a TTY, not CI, not `--json`) it hands over to the live garden when a dev server answers (`runningApp` in `src/host/proxy.mjs`: the port the app's Vite config or dev script names, else the usual ones), or always with `--live`: it starts the proxy on `--port` (5199) and stays until stopped; a busy port that already serves a garden is opened instead. `signin`, `init` and `traffic` are the other verbs; `test`, `before` and `after` are refused by name with a sentence saying they are set aside. A value in the app's settings that was left out is carried on the graph (`settingProblems`), and the summary and the footer say it. Every run's journeys are the role config's (`--config`) laid over the sign-ins `vibegarden signin` saved (`journeyRoles`, `src/signin.mjs`), so a config role keeps the session of a sign-in it names.

## Live hosts

Vite installs dev-only middleware and reuses its file watcher. Next.js App Router uses a route handler, loads Vibegarden as a server external package and runs its dev server on loopback. The proxy binds to loopback and forwards the app's other HTTP and websocket requests. Next and the proxy watch the app folder themselves.

An app builder's preview (Lovable, Bolt, Replit) is served from the builder's own domain, so the loopback check would refuse it. Preview mode, opted into in the app's code with `vibegarden({ preview: true })` or the `vibegarden/next/preview` route (`vibegarden init --preview` writes either), answers `GET` and `HEAD` from any host, never creates agent actions, takes no pictures, and keeps "Anyone with this preview link can see this garden." in the footer. A build still never contains it.

Every host serves HTML at `/vibegarden`, whole-graph snapshots at `/vibegarden/events` and pictures under `/vibegarden/media/shots/`. `/vibegarden/status.json` (`status` in `src/status.mjs`) is the small summary the bubble reads: how many pages the garden drew, or the live stage while there is no graph yet. `/vibegarden/bubble.js` serves `src/viewer/bubble.js`; the Vite plugin adds a deferred `<script>` for it to every page it serves (`transformIndexHtml`, off with `bubble: false`), and a build never runs the plugin. The bubble is a custom element in a shadow root, so the app's styles and its own can't meet; it reads the status when it loads, when its panel opens and every 2 s while the panel stays open, and hides itself under automation (`navigator.webdriver`, Cypress) unless `localStorage["vibegarden:bubble"]` is `show`. Next and the proxy serve both addresses but put no bubble on the app's pages. The viewer keeps its last tree through a disconnect and picks up the next snapshot when it reconnects. `#open=<node id>` in the garden's address opens that page once the graph has it (`openFromHash` in `headline.js`), and the open page stays there (`keepAddress`, replaced, never pushed), so a reload opens it again; back on the tree the address is cleared once that step is done, so a switch of journey on the way to a page never shows an address without it. A change's address (`/vibegarden/change/<id>`) answers "missing" since the stash.

Once the tree is drawn, a live garden takes its own pictures (`src/pictures.mjs`, see the [design](specs/2026-12-11-own-pictures-design.md)). While the app answers at a local address (the proxy's target, the Vite dev server's port once it listens, or for Next.js the address its first garden request came in on: `garden.appAt`), one background browser opens each Visitor page, and each page of an account journey with a saved sign-in, that has no picture or whose `lastChange` or `behind` is newer than its picture. It never clicks, sits behind the writes guard (`src/guard.mjs`), and never installs anything (`launchBrowser({ installs: false })`). Each page is pictured at desktop only; tablet and phone are the live frame's (`src/viewer/frame.js`). Every result is published as a snapshot as it arrives, with the progress line as the snapshot's stage once the engine's own stage is done, and `picturing: { page, done, total }` (the node being pictured, from `takePictures`' `onTaking`) while the pass runs, `null` after it ([spec](specs/2026-12-12-growing-tree-design.md)). Results go to `<out>/pictures.json` and `shots/live-*`; `applyPictures` lays them on each fresh graph. A pass runs after `start()` and one second after each code change; a change during a pass queues one more. Off in a builder's preview and with `VIBEGARDEN_PICTURES=0`.

## Screen sizes

The garden pictures each page at 1280 × 800; page evidence keeps `screenshot` and `profiles: { desktop }` with its `outcomes`. Tablet (768 px) and phone (390 px) are the live frame's: the app laid out at that width (`src/viewer/frame.js`, [design](specs/2026-12-12-desktop-pictures-design.md)). An older `pictures.json` may still carry `profiles.tablet` and `profiles.phone` with their outcomes; the viewer shows them at their size when there is no frame, and they go when the page is pictured again.

## The writes guard and settings

Opening a page can save (an analytics beacon, a visit counter), so every browser context that takes a picture sits behind `guardWrites` (`src/guard.mjs`). It drops any request that is not a GET, HEAD or OPTIONS to a local address, the app's or its API's on another port, and to the hosts in `settings.writeHosts`, unless `settings.reads` lists it (`readMatcher`). A dropped request never reaches the network. A request that could save to any other host goes through, and its host is collected (`uncovered`); nothing reports that set since the stash (see [known issues](known-issues.md)).

The settings are read by `src/settings.mjs` from `settings` in the app's `.vibegarden/tests.generated.json` and `.vibegarden/tests.json`, the second winning field by field: `timezone`, `locale`, `reads`, `writeHosts`. A bad value is dropped, so the default stands in, and said in the summary and the footer ("Setting not used: …"). Everything else in those files is ignored, not rejected: they are the stashed suite's files, and an app that has them keeps them untouched.

## Traffic

`vibegarden traffic` validates a versioned event or aggregate file against the selected app's scanned routes. It prefers exact paths, then accepts a single matching route pattern. A route tie or a gap in session ordering breaks the transition chain. A per-app file outside the checkout caches derived counts, route patterns and the import's provenance. The live host watches the cache and sends the measurement through its existing event stream. An explicit preview inlines the same summary.

The Traffic overlay reads route positions from the current tree. Its counts and paths stay separate from the graph and its evidence.

## Modules

| Path | Role |
|---|---|
| `bin/vibegarden.mjs` | Entry point; calls `src/cli.mjs` |
| `bin/hook.mjs` | Answers nothing and exits 0: the old Claude Code hooks run it until `init` takes them out |
| `src/cli.mjs` | The commands (`main`), argument parsing (`parseArgs`), the run (`run`), the printed summary (`summaryLines`) and its JSON (`runJson`), opening the viewer (`shouldOpen`) and handing over to the live garden (`wantsLive`, `goLive`) |
| `src/garden.mjs` | The engine (`createGarden`): one app's garden, published as snapshots of the whole graph to subscribers, at most four a second with the last always sent. `start()` reads the pages and their last changes; `changed(paths)` keeps it current: a settings file reads the settings again, anything else reads the app again. Once drawn, it takes the app's pictures in the background (`appUrl`, `appAt`, see Live hosts). `reset` and `retakePictures` are the Dev panel's. The CLI and the hosts are built around it |
| `src/scan.mjs` | Pages and journeys from source. Pages come from `src/routes/`; when no framework is recognised, from route strings and route regexes in the code (`guessed: true`). Guesses journeys from names in the code (`ownerId`, `isOwner`, `collaborators`), never from text people read; only files that mention an owner or collaborator are parsed |
| `src/routes/index.mjs` | `readRoutes`: picks the app (`detect.mjs`), runs each matching adapter, merges routes by path in code-unit order. Each route has its evidence (file, line, kind) and its page component `files` |
| `src/routes/detect.mjs` | The app and its frameworks from `package.json`: the repository root, else the first workspace (sorted) with a router dependency, else the first with a web bundler; `--app` overrides |
| `src/routes/file-routers.mjs` | Next.js (app and pages), SvelteKit, Nuxt, Astro: routes from page file paths, no parsing |
| `src/routes/code-routers.mjs` | React Router and Vue Router trees (`<Route>` elements and route objects, with the component each renders), React Router framework mode and Remix (`app/routes.ts`, flat routes), TanStack file routes |
| `src/routes/files.mjs`, `paths.mjs`, `imports.mjs` | The sorted walk, the cached read/parse context, and a string literal's text (`literalText`); path spelling (`[id]` → `:id`, `[...x]` → `:x*`) and pattern matching; import resolution with tsconfig `paths` |
| `src/graph.mjs` | Builds `flow.json`: every page in every journey, found in the code, with its last change and the change behind it. A page's name from its path (`title`), and `routeResolver` for a concrete address |
| `src/journeys.mjs` | Journey names in the words people read: `roleUser` (who: Visitor, Member, or the role's `user`), `roleState` (Signed out, Signed in, Owner, Collaborator, or the role's `label`), `roleLabel` joining them, `journeyOrder`. Imports nothing, since the viewer inlines it |
| `src/last-change.mjs` | When each page's code last changed, from git, with no tokens or network (`readChanges`: `pages`, and `behind` for the code behind each page; `readLastChanges` for the pages alone): a page's files are its page component files plus every file only it reaches through imports (shared files belong to no page); a file with changes not committed takes its modified time, any other its last commit, found by one streamed `git log --relative --name-only` over those files that stops once each has one (5,000 commits, 3 s). `--literal-pathspecs`, so `[id]` is a name. Who made a commit (`whoMade`): Lovable, Claude Code, Cursor, Copilot, Codex, Replit and Bolt by their marks, else the author. A commit's web address (`commitUrl`) from the origin remote on GitHub, GitLab or Bitbucket, with any credentials in it dropped. Outside git, or on any failure, no times. See the [Last change design](specs/2026-12-10-last-change-design.md) |
| `src/behind.mjs` | The code behind each page, from the code alone (`backendParts`, `pageParts`): API routes (Next.js `app/**/route.*` and `pages/api/**`, Vercel `api/`, routes on an Express, Hono or Fastify app or router, matched at the end of a path when mounted under a prefix), Supabase edge functions, and tables and database functions in `supabase/migrations`. A part's files are its own plus what only it imports, never a file another part or any page reaches; the import walk stops at another part's own file. A page uses a part when its own files spell it: `"/api/plans"`, `` `/api/plans/${id}` ``, `functions.invoke("name")`, `.from("table")` (not `storage.from`), `.rpc("name")`. Only inside the app's folder. See the [Code behind a page design](specs/2026-12-10-code-behind-design.md) |
| `src/pictures.mjs` | The live garden's own pictures (see Live hosts): which pages want one (`wantedPictures`), the pass in one background browser (`takePictures`, saying each page it opens through `onTaking`), laying them on a graph (`applyPictures`), and `pictures.json` |
| `src/screen.mjs` | What a browser's screen showed (`snapshot`: heading, text, a sign-in gate), the last HTTP status each address answered with (`watchAnswers`), and whether it counts as the page opened (`failureOf`) |
| `src/guard.mjs`, `src/settings.mjs` | The writes guard and the settings it runs with (see The writes guard and settings) |
| `src/elements.mjs` | The parts of a page picture (`recordElements`), read in the page right after each picture: boxes, kinds, names, and where each is in the code from a tagger's `data-lov-id`/`data-component-*` attributes, lovable-tagger's `Symbol.for("__jsxSource__")`, React 18's `_debugSource`, or React 19's `_debugStack` mapped through the dev server's inline source map (Node's `SourceMap`). A part that is a whole component (the outermost element its owner renders) also gets `use`, where that component is used, from the owner fiber's own source. `codePath` makes paths relative to the repository and drops a library's. At most 120 parts a picture. See the [Point and ask design](specs/2026-12-10-point-and-ask-design.md) |
| `src/notes.mjs` | Point and ask's shared rules: `cleanElements`, `cleanPart` and `cleanNote` (what the viewer and the host accept), the words a part is shown with (`partLabel`, `codePlace`), `notesPrompt`, the one request built from notes, and `promptContext`, what a request needs to know about the garden. Inlined in the viewer, imported by the host's agent actions |
| `src/signin.mjs` | `vibegarden signin [who]`: opens headed Chrome on the running app, waits for sign-in, saves Playwright storage state (0600) to `~/.vibegarden/.sessions/<repo>/<who>.json` (`VIBEGARDEN_SESSIONS` overrides the root, for tests); `savedRoles` and `journeyRoles` turn saved sign-ins into journeys |
| `src/init.mjs` | Installs the dev integration with a conservative config edit or prints manual setup; `--preview` for a builder's preview. When the app lacks the package, or has an older version than the one running (`installedVersion`, `olderVersion`), it says what it will do, then installs it with the app's package manager (`packageManager`, `installCommand`) on Enter or `--yes`, and stops if the install leaves the old version. A newer installed copy is left alone. It edits the package, the dev config and the Next route, and takes out what 0.5.0's `init` wrote for before and after (`retiredWrites`: the marked note in `AGENTS.md` and `CLAUDE.md`, and the hooks in the repository's `.claude/settings.json` that run `node_modules/vibegarden/bin/hook.mjs`), leaving the person's own words and hooks; nothing else. `bin/hook.mjs` stays as a hook that answers nothing, so an app that still has those hooks keeps working until then. Last it gets the picture browser ready (`launchBrowser`, once; a failure is said and never fails `init`) and, for Vite, opens the running app at a terminal (`shouldOpen`, `--no-open`) or says to start it. The `browser`, `open` and `running` options let tests stand in for each |
| `src/agents/` | Reviewable requests from a selected page or from Point and ask's notes (`prepare` with `notes`), Claude CLI and MCP provider calls, and temporary job state |
| `src/host/agent-http.mjs` | Opt-in agent requests with same-origin and page-token checks, plus OAuth callbacks |
| `src/host/core.mjs` | Shared request routing, localhost checks, snapshot streaming, file watching and media responses, `status.json` and `bubble.js` |
| `src/host/vite.mjs`, `next.mjs`, `next-preview.mjs`, `proxy.mjs` | Dev entry points for Vite, Next App Router (local and builder preview) and the localhost HTTP/websocket proxy a bare `vibegarden` keeps open; `runningApp` finds the app's dev server for every command |
| `src/host/frame.mjs`, `src/frame-seed.js` | The live frame ([spec](specs/2026-12-12-live-frame-design.md)): a proxy on its own loopback port, started at the first `GET /vibegarden/frame` (`{ port, journeys }`), never in a builder's preview. Each journey is a host name, `<journey>.localhost:<port>`, with its own cookies and storage; anything else gets a 421. Requests go to the app with its own Host, Origin and Referer, websockets through `forwardUpgrade` (`src/host/forward.mjs`, shared with `proxy.mjs`); a `Location` to the app comes back to the journey's host and `Set-Cookie` loses its `Domain`. A journey's saved sign-in goes in on its first page: cookies by `Set-Cookie` (with the `__vibegarden_seeded` mark), localStorage by `frame-seed.js`, put first in every page's `<head>`, which also sends a changed key back to `POST /__vibegarden/seed` (`updateSaved` in `src/signin.mjs`) and posts `started` (once the page has loaded and drawn, or 2.5 s after its HTML if it is still loading) and each move to the garden's origin. The page also carries `collectParts` (`src/elements.mjs`): asked by the garden (`parts`), it answers with the parts on screen, which `POST /vibegarden/parts` (JSON only) places in the code through the app's source maps (`resolveParts`), reading a module only at the app's own address (`appUrlOf`). A sign-in kept only in IndexedDB is `usable: false` |
| `src/host/dev-tools.mjs` | Working on Vibegarden (`VIBEGARDEN_DEVTOOLS=1` from a checkout: `devToolsOn` in `src/host/dev.mjs`, off by default, never in a builder's preview): the Dev panel's requests under `/vibegarden/dev/`, each with the page's token in `x-vibegarden-dev` (also sent on the event stream, so a page outlives a restarted host): `state` (what the output folder holds), `zero` (the output folder removed, only directly in `~/.vibegarden`, then `garden.reset`), `restart`, `pictures` (`garden.retakePictures`), and with `VIBEGARDEN_LAB` the lab's `history` index and `lab` reset. The garden's `timeline` (`newTimeline`, `timelineStep` in `src/garden.mjs`: each stage's start and end, a new one per reset, `timings: true` publishing each step) rides on the snapshots in dev mode only |
| `src/status.mjs` | `status`: what the bubble reads, the page count or the live stage |
| `src/traffic/` | File validation, route matching, aggregation, the import command and the live cache |
| `src/source-files.mjs` | What counts as the app's source (`isSource`, and the patterns it is built from: `SOURCE`, `TEST_FILE`, `GENERATED`) and the folders never walked (`SKIP_DIRS`) |
| `src/suite-paths.mjs` | Where an app's files are: its `.vibegarden/` folder (`suitePaths`, with the old names), the output folder outside the repository (`defaultOut`, `oldOut`), the repository root and the app's place in it (`appLocation`), and the names a Vite config and each package manager's lockfile go by (`VITE_CONFIGS`, `LOCKFILES`) |
| `src/optional.mjs` | `optionalImport`: Playwright and the MCP SDK are devDependencies, not dependencies, so `npx vibegarden` fetches two packages. Loaded from vibegarden's own resolution, else from `~/.vibegarden/.runtime`, installed there with npm the first time a command needs them |
| `src/render.mjs` | Inlines the viewer, its stylesheet and the graph into `index.html`, with `journeys.mjs` and `notes.mjs` in their own scope. Their `import` lines are dropped there, so those two keep their own small helpers rather than importing them |
| `src/browser.mjs` | Launches Playwright's Chromium, or installed Chrome when that is missing, or installs Chromium once when neither is there; `contextOptions`, the pinned browser every picture uses |
| `src/util.mjs` | Small helpers shared by the CLI's modules: `isLocalUrl`, `firstLine`, `stderr`, `exists`, `hasFile`, `shortHash`, `alive`, `freePort`, `timeOf`, `shortDate`, `quote`, `listed`, `physicalPath`. Only `node:` imports |
| `src/viewer/` | The viewer: `index.html` shell, `viewer.css`, and the script parts listed below |

## Journeys

A journey is one role's walk through the app. The scan proposes them, and the role config (`--config`) and saved sign-ins add to them.

| Kind | Example | Pictured when |
|---|---|---|
| `account` | guest, member | guest: always. Others: with a saved sign-in |
| `context` | owner, collaborator | Not yet: the same account in a different relation to a record. Its pages are listed and stay pending |

People pick a journey by who is using the app, then the state they are in. Each role in `flow.json` carries `user` and `state` for that: an account is its own user (guest is Visitor, member is Member), and a context belongs to Member unless the role config's `user` names another. `label` joins the two for sentences.

## Evidence and status

Every page in every journey has one status:

- **observed**: the garden's browser rendered it, or it redirected somewhere that rendered
- **source-only**: found in code, never opened
- **blocked**: the journey was stopped at sign-in there; `reason` says why

Source evidence is a file and line; browser evidence is a URL and a picture. Nothing is observed until `applyPictures` lays a picture's result on the page. The engine writes no edges since the crawl was set aside, so the viewer draws the tree from the pages' paths alone; `model.js` still draws an observed link between two branches as a cross-link when a graph carries one.

## Output files

| File | Contents |
|---|---|
| `index.html` | The viewer, fully offline |
| `flow.json` | The graph, described below |
| `shots/` | The live garden's own pictures, as `live-<journey>-<hash>-<stamp>-<size>.png` |
| `pictures.json` | The live garden's own pictures: `{ version: 1, pages: [{ role, path, status: captured \| gate \| redirected \| failed, at, url?, screenshot?, profiles?, outcomes?, elements?, heading?, summary?, landed?, reason? }] }` |

An output folder from before the stash may also hold `COVERAGE.md`, `crawl.json`, `clips/`, `history/` and `pairs/`. Nothing reads, writes or removes them.

### flow.json

```js
{
  version: 1, name, generatedAt, baseUrl, out,
  source: { root, app, frameworks, guessed, filesScanned },
  roles: [{ name, kind: "account" | "context", user, state, label, status, reason }],
  nodes: [/* page nodes */],
  edges: []
}
```

- `out` is the output folder's absolute path (its real path, so `/var` on macOS reads `/private/var`). A role's `label` is the name people see (`roleLabel`).
- **page**: `{ id: "route:<role>:<hash>", type: "page", role, path, label, status, reason, evidence }`. A page git dated adds `lastChange: { at, file, files, commit?, subject?, by?, url?, uncommitted? }` (`src/last-change.mjs`): `file` the newest changed file (a repository path), `files` how many of the page's files that commit, or the work not committed, touched. A page whose own code calls backend code adds `behind`, the same shape plus `through: { kind: "api" | "function" | "table", name }`, the part whose change is newest (`src/behind.mjs`). Browser evidence from the garden's pictures carries `live: true`, `at`, `screenshot`, `profiles: { desktop, tablet, phone }` (picture paths, only for files that exist), `outcomes: { <size>: { status, reason? } }` and `elements: { <size>: { viewport: [w, h], from, more, items: [{ box, parent?, tag, role?, name?, file?, line?, component?, use?: { file, line?, component? } }] } }`, the parts of each picture (`src/elements.mjs`).

## Viewer

The viewer is plain browser JavaScript with no build step and no dependencies. Its script is split into parts that `src/render.mjs` joins, in its `PARTS` order, inside one function scope, then inlines into `index.html`. The parts share state through that scope, the way one file would: `core.js` declares the shared state and every other part reads and writes it. `render.mjs` also inlines `src/journeys.mjs` and `src/notes.mjs` in a scope of their own and exposes only the names in `SHARED_NAMES`, so the viewer and the CLI name a journey, and write a request, the same way.

| Part | Owns |
|---|---|
| `core.js` | Graph data, constants, math helpers, shared state (mode, camera, selection), the opening journey (the one chosen last time, kept in `localStorage`, else the first), `el`, `selectedPage` |
| `theme.js` | Day and night: every colour the canvas draws as a `[day, night]` pair; `col(name, alpha)` blends the pair at `nightK` (0 day, 1 night), eased over 0.5 s on a switch in step with `viewer.css`, whose colours are `@property`-registered custom properties that `:root` transitions. Wood colour is worked out when drawn (`woodColour`, `woodFill` in `model.js`), so it blends too. The footer toggle, the choice in `localStorage` (`vibegarden:theme`, for every report), and the system setting followed until a choice is made; `index.html` sets `data-theme` before first paint. `ROUTE_COLORS` (blues, plum, violet, ochre) stay clear of the result colours, which the palette keeps for the stashed leaves |
| `model.js` | One journey's pages as a tree: display parents, pipe-model girth, placement, limbs (wood-only forks shared by sibling pages), roots; a segment's `colour` is a getter and its fork gradient (`grad`) is rebuilt by `woodFill` when the palette moves |
| `geometry.js` | Cubic stem curves, girth along a stem (with the trunk's flare), tapered stem outlines, partial curves |
| `sections.js` | A page as its stretch of wood: which page owns each stem and limb, hit testing (the drawn collar-to-collar shape, flat at each seam; inside wood the nearest centre line wins, off it the nearest bark within 32 px; the lit page holds until another is 5 px nearer, but never across an edge or seam), collars, the collar-to-collar shape drawn for a section, the mute and the round, shaded, shining stem with its cut face drawn while a section is hovered, and the selected, focus and search marks drawn on it |
| `camera.js` | World and screen transforms, fitting the whole tree (`fitView`), distance-scaled flights |
| `traffic.js` | Traffic controls, accessible counts, page measurements and the directional overlay |
| `draw-tree.js` | The frame loop and the tree: ground, shadow, roots, wood and its pending marks, the selected path, and the hovered page's path, grown up from the ground as the hover arrives, going in through the centre of the section's cut face and on, faint, inside the wood to a node at its top; now and then a comet of light with a soft tail glides up it, and the node ripples once as each comet lands (no comet or ripple under reduced motion). Going back to the tree clears the selection, so it rests with no path, tag or lit section. A page whose picture came in fills dark from its collar to its tip, any other change of status cross-fades (`statusFx`, `noteStatusChanges`), and the page being pictured breathes in the accent colour (`drawTaking`) |
| `reshape.js` | Moving one tree into another when a live garden's snapshot changes it: each frame is `buildModel(role, keep, shape)` with every page's place, weight and angle blended between the two trees (a page in only one sits at its nearest ancestor in the other); forks split as in the old tree until halfway, then as in the new; the camera moves in step; the labels ride on the moving wood (`followPoints`), and pages new to the tree show theirs once it lands. Moves ease in and out on a cubic |
| `points.js` | Invisible page buttons at the middle of each stem, carrying keyboard focus, aria labels and the collision-avoiding labels: each label tries both sides at a few points along its own stem (then a little further out), keeps a gap from other labels, prefers spots off other pages' wood, and may move one shown label aside to fit. A new snapshot keeps each page's button (`syncPoints`): new ones fade in after the move, gone ones fade out. The page being pictured shows its label where it sits at rest, with "Taking its picture… 4 of 27" and a bar under it over its neighbours, so no other label moves (`markTaking`) |
| `when.js` | A page's last change in words (`agoText`: "5 min ago", "yesterday", "2 weeks ago"), against the viewer's clock, every shown time refreshed each 30 s; a dot in the accent for the last day, pulsing for the last hour, grey after, never green or red. `whenBlock` under a page's heading in Details, `peekWhenFill` for the peek |
| `behind.js` | The code behind a page (`behind`): a vein of warm light inside the page's own stretch, collar to tip, drawn over the wood (`drawBehindVeins`) for a change in the last day, brighter with a bead rising on each page's own beat in the first hour, never on a pending page, dimmed while another page is hovered; hovered, the lifted section draws it in place of the trail's inside line (`liftBehindVein`). Its words: `behindPart` in the change card in Details, `peekBehindFill` in the peek, `behindChangeEvent` on **What changed** |
| `peek.js` | A small picture of the page a click opens, under or over the hovered label, at the chosen screen size, with when its code last changed under it (`when.js`). Only for a pointer that hovers, after 220 ms, once the picture has loaded; a page with a change and no picture shows the change alone, anything with neither shows nothing. No pointer events, `aria-hidden` (Details says the same); hidden while a page is open. `positionPoints` keeps it with its label |
| `motion.js` | View-transition morphs, sliding list highlights |
| `copy.js` | A button that copies words for the agent, and a read-only box with the text selected when the clipboard is refused |
| `page.js` | The open page: its picture at the chosen screen size, or a plain note saying why there is none, with **Desktop**, **Tablet** and **Phone** icons flush right in the address bar. The open page is held as `replay`, a walk of one step, the shape the stashed replay used, so notes and Details read it the same way when that comes back |
| `frame.js` | The live frame over an open page's picture (`withLiveFrame`, called by `frameFor`): asks `LIVE.frame` for the port and journeys, loads `http://<journey>.localhost:<port><address>` laid out at the frame's width for Desktop, and at 768 or 390 px for Tablet and Phone while they fit (the frame's width when not), never shrunk, so the app's own breakpoints decide a narrow window, fades it in on the app's `started` message and drops it after 5 s without one. The same page at another size keeps its frame (moving an iframe reloads it); opening a page again starts fresh. **Edit page** holds the frame still (`holdLiveFrame`: the app inert under a layer), asks it for the parts on screen once per address and size, has the host place them in the code, and draws them as a notes view over the frame; a frame that doesn't answer within 3 s gives way to the picture ([spec](specs/2026-12-12-live-edit-page-design.md)). **Live** in the address bar, whose text follows the frame's moves |
| `notes.js` | Point and ask: **Edit page** in an open page's address bar makes its picture pickable over the picture's parts (`partsFor`: the evidence holding the shown picture), or the live frame over the parts it read (a view is a picture's or the frame's: `mountParts` with its `rect()`; a live note keeps `live`, the time it was picked, in place of `shot`); hover outlines and names the smallest part, a click or a part's button pins a numbered note with a card (its part, **Wider part** up the map's parents, "What should change here?", **Done**, **Remove**). Notes keep a copy of their part and live in `localStorage` (`vibegarden:<name>:notes`). The notes strip under the address bar, shown from the moment the mode is on so the picture never moves under the pointer, lists them and offers **Copy request** (`notesPrompt`), **Ask an agent** in a live garden with agent actions, and **Clear notes** |
| `agent-actions.js` | **Ask an agent** for a page or for notes, in a live garden with actions enabled: the agent, what should change, **Review request**, sending, and the task's progress |
| `details.js` | The Details panel for the open page: its name, whether the browser opened it, one **Next:** line under a pending reason (`nextStep`), its last change and the change behind it, its traffic, **Ask an agent**, and the box for the agent: **Address**, **Where it is in the code** as a card per file (name, line, folder, **Copy**) and per page the browser opened (**Open the page**, **See the picture**), and **What changed** as a timeline, newest first, with **See the commit** |
| `panels.js` | Panels (the Sitemap always open on a wide screen's tree, a drawer below that and beside every open page; `go` folds it on the way into a page and `setMode` opens it again back on a wide tree), the free area the camera frames, the two modes, the tree button as the transition target. Details starts closed over an open page; **Details** in the title bar (`openDetails`) opens it and the choice holds from page to page (`detailsWanted`). `data-details` on the app marks it open for the CSS |
| `selection.js` | Choosing a page (`choose`), switching journeys, the journey dropdowns (who, then state) |
| `outline.js` | The Sitemap's outline of pages, with dots in the tree's route colours; a new snapshot keeps each row, rewriting it only when its words change and moving it only when the order did |
| `search.js` | The centered search field, the expandable search control beside an open page, and the result list |
| `headline.js` | The footer: the live stage while the garden grows (beside an open page; on the tree the page being pictured says so under its label, `markTaking` in `points.js`, and otherwise a chip at the foot of the tree, `renderGrowing`, placed by `placeGrowing`), then the page count, and "Pages guessed from paths in the code". What it counts is worked out again for each new graph (`deriveHeadline`). `openFromHash` opens `#open=<node id>`; `keepAddress` keeps the open page there |
| `live.js` | A live page: snapshots from the event stream (`LIVE.events`, set by `renderHtml(graph, { live })`), `applyGraph` moving the tree into each new graph in place (`refreshRole`: labels, Sitemap rows, the open page, its frame and Details kept, the selection kept and the camera fitting until the user moves it), and the picture pass under way (`setTaking`); reconnects with a growing wait when refused. A saved file has no stream |
| `dev.js` | The Dev panel (`LIVE.devTools`, only with `VIBEGARDEN_DEVTOOLS=1`; see [development](development.md#the-lab)), a terminal dark over the day theme and bright over night, grown out of a bubble at the bottom right by a clip-path transition: the timeline as a waterfall, then the output folder and the actions as icon buttons, the ones that wipe filled in amber. Its state is one `dev` object; the panel is built once, its status line and actions update in place and the timings redraw. A new fresh timeline blanks the tree (`dev-blank`) and its first graph is drawn as a first visit draws it (`devFreshGraph`) |
| `input.js` | Pointer, pinch, wheel, buttons and keyboard; a click on the wood opens its page, as its label does; `/` searches, `f` fits the tree, Esc goes back |
| `main.js` | Start |

`src/viewer/bubble.js` is not a part: it runs on the app's own pages, served alone at `/vibegarden/bubble.js`, and shares nothing with the viewer but its colours.

A part may call any function in any other part. Top-level statements run in `PARTS` order, so a part must not use another part's `const` or `let` at load time unless that part comes earlier.

### Modes

- **tree**: the tree fills the stage. Clicking a section or its label opens the page, as the Sitemap's outline and search do.
- **replay** (the name kept from the stashed replay): a page is open. The tree shrinks into the tree button, and the Sitemap folds into a drawer at every width, so the page takes the window's width; its **Sitemap** button opens it over the page, and picking a page folds it again. The main view shows the page's picture at the chosen size, and Details describes it.

## Decisions

Lasting choices from design records that have since been built and removed. Git history keeps the records. Decisions about tests, leaves, behaviours, clips and repeatable runs are with the code they describe, in `stash/docs/architecture.md`.

- **The tree is a view of the pages.** The viewer picks one display parent per page from its path. Redirects are never duplicate pages. Observed links between pages, which made the graph a directed one with loops drawn as cross-links, went with the crawl; the viewer can still draw them.
- **Source and browser are both read, and labelled apart.** The code names every route; a browser shows what a page looks like. Nothing inferred is drawn as observed.
- **A small skill around a deterministic CLI.** No model is called to read routes, date pages or name them, so runs repeat.
- **One skill, with one reference file for app builders** (2026-12-09). `SKILL.md` opens with where the agent is, and an agent that can't run commands, or works in a builder's preview, reads `builders.md`. Two skills were not chosen, because their descriptions would compete for the same requests, nor instructions in the app's `AGENTS.md`, because a builder caps its length.
- **The first garden grows from the code alone** (2026-12-08). Pages come from the framework's routes: nothing is run and no agent is needed, so it appears in seconds and the same way every time.
- **A page is named from its path.** `/` is Home, `/settings/billing` is Billing and `/projects/:id` is Project; a short segment says less than its parameter, so `/r/:roomId/f/:folderId` is Folder (`title` in `src/graph.mjs`).
- **The hosts answer this computer only.** A live garden is served to a loopback address under a loopback `Host` name, so a page on another site that points its own name at 127.0.0.1 (DNS rebinding) gets nothing. An app builder's preview is the one exception, opted into in the app's code (see Live hosts).
- **Nothing in the app's repository tells Vibegarden to run a command.** Role configs and saved sign-ins stay outside the repository too: they hold or point at credentials.
- **A picture should repeat.** The browser is pinned (viewport, timezone, locale, color scheme, motion) and can't save. The same commit gives the same `flow.json` apart from `generatedAt`: folder walks are sorted, and nothing depends on the time or on the order the file system returns.
- **A page opens in one click** (2026-12-10). A click on the wood or a label opens the page.
- **Girth follows a pipe model.** A page weighs one plus its children, and its radius grows with the square root of that weight.
- **Set aside, not deleted** (2026-12-12). When the focus moved to historical changes, the test and replay work moved to `stash/` whole, with an index and the seams it was cut at, so it can be ported back without archaeology. The viewer kept the stashed replay's names for an open page.

## Testing

| Test | Covers |
|---|---|
| `test/cli.test.mjs` | Argument parsing, the stashed flags refused, the summary, the help and the run as JSON |
| `test/scan.test.mjs`, `test/routes.test.mjs` | Route discovery in each framework, skipped sources, journeys guessed from code names only |
| `test/graph.test.mjs` | Every page in every journey, role config names, last changes carried, page names, `routeResolver` |
| `test/journeys.test.mjs` | Journey names and order, settings merged and checked, `readMatcher`, `failureOf` |
| `test/garden.test.mjs` | The engine: its one stage, the same garden whatever order the file system returns, one snapshot per change, a settings change, the throttle |
| `test/hosts.test.mjs` | The Vite, Next and proxy hosts: loopback checks, preview mode, the event stream, media, `status.json`, and `init` on throwaway apps |
| `test/render.test.mjs` | The viewer in a real browser on `test/fixtures/sample-graph.mjs`: the tree, opening a page from the Sitemap, the tree and search, journeys, `#open` (kept in the address, never cleared on the way to a page), a phone, hit testing, night mode, a live garden growing in place (buttons, rows and the open page's frame kept), a page's last change and the code behind it, the peek, and that nothing a person reads names a test, a leaf, a result or a recording |
| `test/dev-tools.test.mjs` | The garden's timeline, a reset growing it from nothing on a new timeline, retaking the pictures, the Dev panel's actions and token, the output folder guard, and the host serving the panel only with `VIBEGARDEN_DEVTOOLS=1` from a checkout |
| `test/pictures.test.mjs` | The live garden's own pictures: which pages want one, how a picture, gate, redirect or failure changes its page, the pass in the garden with a stand-in browser (streamed, kept, retaken after an edit, never without a local app), and the pass in a real browser on a small app (three sizes, a pattern page by its link, the writes guard, a hosted save never sent) |
| `test/sizes.test.mjs` | Screen sizes without a live frame: an older tablet or phone picture shown at its size with its reasons, "Start your app to see it at tablet and phone sizes." otherwise, and no sizes over a page with only its desktop picture |
| `test/frame.test.mjs` | The live frame's proxy without a browser: journeys as host names and the 421, the saved sign-in put in place and written back, an IndexedDB-only sign-in refused, websockets, the collector in each page, and `POST /vibegarden/parts` placing parts through a source map read only at the app's address |
| `test/live-frame.test.mjs` | The live frame in a real browser: Visitor signed out and Member signed in, sizes, a narrow window, the address following the frame, a refreshed sign-in saved, Edit page on the held app (a part named, a note pinned, the request, the app answering again once off), and the picture when the app is gone |
| `test/notes.test.mjs` | Point and ask without a browser: cleaning parts, maps and notes, a part's words, code paths made relative, the request, and the host's notes request for a local and a hosted agent |
| `test/point.test.mjs` | Point and ask in a real browser: parts from tagger attributes, lovable-tagger, React 18 and React 19 (a stack mapped through an inline source map), what is left out and the cap; the viewer on a real picture by pointer and keyboard, Wider part, Esc, the copied request, a reload, a picture without parts, clearing; Ask an agent sending notes in a live garden |
| `test/agent-actions.test.mjs` | Ask an agent for a page: the request, the review, sending, the task's summary |
| `test/bubble.test.mjs` | The bubble on a Vite fixture in a real browser: hidden under automation, shown on opt-in, the page count following the garden, the panel by mouse and keyboard, Hide, a phone width, the live stage |
| `test/last-change.test.mjs` | Last change on throwaway git repositories: a page's own file, a file only it uses, a shared file belonging to none, work not committed, a Next.js `[id]` folder read literally in a monorepo app, no times outside git, the engine carrying them onto every journey, and who made a commit; the code behind a page (an Express router mounted under `/api`, an edge function, a table's own migration, Next.js route handlers with parameters), with shared server files, shared migrations and an API client every page imports belonging to none |
| `test/traffic.test.mjs` | The traffic import and its overlay |
| `test/skill.test.mjs`, `test/install.test.mjs`, `test/optional.test.mjs` | The skill's format and what it pre-approves, the local install, packages loaded on first use |

`npm run test:unit` runs the CLI, scan, routes, engine, graph, journeys, skill, install, optional, notes and last change tests in a few seconds. `npm test` runs everything. `npm run preview` writes `out/preview/sample.html` for checking viewer changes by eye. The tests of the stashed work are in `stash/test/` and don't run.

### Gotchas

- Playwright's default locator timeout is 30 s. Looking for something that may be absent (a heading, a dialog) needs a short explicit timeout, or every page waits out the full 30 s.
- `backdrop-filter`, `filter` and `transform` make an element the containing block for its `position: fixed` descendants. Keep the phone dock and other fixed parts outside any filtered or transformed ancestor.
- Selection and journey switches run inside view transitions, so they are asynchronous. Tests poll for the Details heading rather than reading it right after a click.
- With reduced motion nothing transitions: `viewer.css` sets every transition's duration and delay to zero. A tiny duration on every element (the usual `.01ms`) is not the same: an inherited change, such as an open page turning visible, then arrives a frame later at each level of nesting, and until it arrives its buttons can't take keyboard focus.
- A closed panel stays in the page, out of sight. Beside an open page the Sitemap is folded away, so a test there waits for its parts to be attached, not visible, and clicks them with `dispatchEvent`.
- With the whole suite running, a new `node` process can take several seconds to print its first line. A test that needs a started command's output within a short limit prints it from the shell (`echo … && node …`).
- The sliding highlight measures with `getBoundingClientRect`, not `offsetTop`, because the lists are positioned.
- The skill validator needs PyYAML. Run it in a throwaway virtual environment, not the host Python.
- Installing a packed tarball with `npm install --prefix` needs the tarball's absolute path.
- The output folder is resolved to its real path. Tests that compare it must `realpath` their temp folder first, because macOS's `/var` is a link to `/private/var`.
