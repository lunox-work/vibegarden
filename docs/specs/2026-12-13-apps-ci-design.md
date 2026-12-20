# Five apps in continuous integration

Status: built 13 December 2026, in the checkout, not the package. Adds to [a whole run in CI](2026-12-13-e2e-ci-design.md).
Since then: the apps run on every push to `main` only, not on a pull request (2026-12-18, see [a whole run in CI](2026-12-13-e2e-ci-design.md)). There are six apps now, not the five of the title: a sixth, rendered on its server with three kinds of user ([lunox tab](2026-12-17-lunox-tab-design.md), section 8), is `test/apps/server.mjs`.

## Why

The end-to-end run checks one small app. Real apps differ in what breaks the garden: how their routes are written (file routes, routes in code, a monorepo), where the garden is served (the proxy, the app's own Vite server), how a session is kept (a cookie, a session endpoint, the browser's storage) and how the app moves the browser (a server redirect, a client router's `replaceState`, a provider sign-in on the page itself). One app can't hold all of that, and the result of a change to the rules (what falls, what stands in a pot) shows only across several.

## What it does

### The apps (`test/apps/`)

Five apps, simplest first. Each is a file that writes its code into a throwaway folder, commits it, serves it, and says what each journey should end up as. As in the end-to-end run, the code is what the scan reads and a small server (`test/apps/site.mjs`) answers its pages from the same list of routes. No framework is installed.

| App | Routes | Garden | Session | What it holds |
|---|---|---|---|---|
| Brochure site | Astro, `src/pages` | proxy | none | a post by its slug, a page no link leads to, the site's own `/404` |
| Starter SaaS | React Router in code | proxy | cookie | the end-to-end run's app: a dashboard behind sign-in, HTTP 500, a page no link leads to |
| App-builder SPA | React Router in code, Vite | the Vite plugin | the browser's storage, as Supabase keeps it | client redirects to `/auth` and away from it, a redirect to another page, the app's own not-found screen, an admin area signed in as an admin |
| Next.js SaaS | App Router: route groups, `[id]`, `[...slug]`, API routes | proxy | cookie and a session endpoint | a provider sign-in on the page, owner and collaborator in the code |
| Monorepo product | TanStack file routes in `apps/web` of a pnpm workspace | proxy | cookie | two dozen pages four deep, a page no link leads to with a page under it, HTTP 404, a staff area |

### The run (`test/apps/run.mjs`)

For each app, every check is a rule in its report:

1. **The command**: `vibegarden --json` reads the routes (not a guess), lists every page, and finds the journeys the code holds.
2. **The pictures**: the live garden, followed through `/vibegarden/events`, takes the Visitor's pictures.
3. **The tree**: the garden's page in a browser draws the tree, with a label for every page and no errors.
4. **Each sign-in**: the same request the card's **Sign in** sends (`/vibegarden/mend/signin`), with the real sign-in window, headless, typed into by the run. It counts when the garden saves it, the page it was asked from opens with it, and that page is pictured as that journey.
5. **The pictures are there**: every opened page's picture is served.
6. **Each journey as the tree draws it**: the final graph is drawn by the viewer with its test hooks, and each page is sorted by what the viewer's model says: on the ground (fallen, or in a pot, with everything under it), or on the tree, opened or pending. That must match what the app expects.

The report (`out/apps/<app>/report.json`, or under `VIBEGARDEN_APPS_OUT`) is written whether the run passes or not, with why each page is pending ("For Admin only", "Went to /auth instead") or fallen ("Answered HTTP 404"). Beside it is the garden's output with a saved `garden.html` to open. `scripts/apps-report.mjs` turns the reports into one Markdown table.

### Continuous integration

`npm run test:apps` runs the five apps, outside `npm test` so a push isn't held up by them. A second job in `.github/workflows/ci.yml` runs it on every pull request and push to `main`, beside the suite. It always adds the Markdown report to the job's summary, and uploads the reports and gardens as an artifact, so a change in what falls or stands in a pot can be seen in the gardens themselves.

## Decisions

- **What each journey ends up as is part of the test.** A change that moves a page between opened, pending, fallen and in a pot fails the run until the app's expectation is changed with it, so a change to the rules is seen on five apps and said in the commit.
- **Sorted by the viewer, not by a copy of its rules.** What falls and what stands in a pot is decided in `src/viewer/model.js`. The run reads it from there, so the report is what a person sees.
- **Signed in by request, not by clicking the card.** The end-to-end run already clicks **Sign in** on the card. Here an admin's sign-in has no card to click (its pages are pending, not fallen), so every sign-in goes through the request the button sends.
- **The Vite plugin takes `openSignin`**, as the proxy does, so the run can open the window headless. Nothing changes for a person.
- **Made apps, not other projects' code.** As in the end-to-end run: this repository carries no other project's code, and CI can't depend on a repository changing upstream.
- **One job for the five, one after another.** Each app takes from half a minute to about three. Running them at once in one process would share the sign-in folder setting and the machine's cores. Five jobs would each install Chromium.

## Built from

- `test/apps/apps.test.mjs`, `run.mjs`, `site.mjs` and an app file each (new).
- `scripts/apps-report.mjs` (new); `npm run test:apps`.
- `src/host/vite.mjs`: `vibegarden({ openSignin })`, passed to `createHost`.
- `.github/workflows/ci.yml`: the `apps` job.
