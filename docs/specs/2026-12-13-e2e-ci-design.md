# A whole run, end to end, in continuous integration

Status: built 13 December 2026, in the checkout, not the package.
Since then: a pull request runs only the fast checks (`npm run test:unit`, and the logic tests); `npm test`, with this run in it, runs on every push to `main`, before anything is published (2026-12-18, so that CI stops holding work up).
Since then: `npm test` runs on every pull request again, in eight parts at once (2026-12-27), since breaks kept reaching `main`.
Since then: a visitor sent to sign in is the app as built, so Dashboard and Team stay on Visitor's tree, pending; Member joins as a journey that needs a sign-in, its tree taped, and the test signs in from the tape's **Sign in**, through **Use a separate window**, then goes into Member's tree, where Dashboard is opened. Two more runs sign in with no window: a browser already signed in to the app, and one typing into the app's own sign-in over the garden ([sign-in tape](2026-12-13-sign-in-tape-design.md), 2026-12-13).

## Why

The suite tests each part on its own: the scan, the graph, the pictures with a fake browser, the host's endpoints with a fake sign-in, the viewer on a sample graph. Nothing ran the path a person takes, from a running app to a tree in leaf, through a sign-in, and nothing ran the suite on any machine but a developer's. A change could pass every test and still break the garden on a real app, or on Linux.

## What it does

### The app

`test/fixtures/e2e-app.mjs` writes a small app into a throwaway folder and serves it. This repository carries no other project's code, so the app is made by the test:

- `src/App.tsx` routes with React Router: Home, Pricing, Blog, Dashboard, Team, Changelog, Broken and Log in. It is committed to git, so each page has a last change.
- A Node server answers each route with plain HTML. Home links to Pricing, Blog and Log in; Pricing links to Blog.
- `/dashboard` and `/dashboard/team` send a visitor without a session cookie to `/login?redirect=…`.
- `/login` is a form with an email and a password field. Posting it sets the session cookie and sends the browser back where it was going.
- `/changelog` opens, and no page links to it.
- `/broken` answers HTTP 500.

### The run (`test/e2e.test.mjs`)

1. **The command**: `vibegarden --json` in the app's folder lists its pages and its journeys.
2. **The live garden**: the same proxy a bare `vibegarden` keeps live (`startProxy`), on the app. Sign-ins and output go to throwaway folders (`VIBEGARDEN_SESSIONS`, `out`).
3. **The tree**, once the pictures are taken, as the Visitor:
   - Home, Pricing, Blog and Log in are opened, and reached by links.
   - Dashboard, with Team, couldn't get in: it went to `/login`, so it falls, why `signin`.
   - Broken has no picture: it falls, why `failed`.
   - Changelog is pictured but nothing links to it: it stands in a pot.
4. **The garden in a browser**: the page lists the pages; focusing Dashboard's label opens its card with **Sign in**.
5. **Sign in**: pressing it asks the host for the sign-in window. The real window opens, headless, on `/dashboard`; the test types the email and password where a person would. The garden sees the sign-in, checks that `/dashboard` opens with it, saves it readable only by its owner, takes the pictures again, and Who moves to Member, where Dashboard and Team are opened and back on the tree.

### Continuous integration

`.github/workflows/ci.yml` runs `npm test`, the whole suite with this run in it, on Ubuntu with Node 22, on every pull request and every push to `main`. It installs Chromium with its system libraries (`npx playwright install --with-deps chromium`), and caches it between runs.

## Decisions

- **The real sign-in window, typed by the test.** Faking the window would leave the detection, the check that the page opens and the saving untested, which is where sign-ins broke on real apps. The test stands in for the person only: it types into the window the garden opened.
- **`startProxy` takes `openSignin`.** The host already took one; the proxy passes it on, so the test can open the window headless and type. Nothing changes for a person.
- **Linux only, one Node.** macOS runners cost about ten times the minutes; Linux catches what CI is for. The lab and `npm run try` stay the checks on a real app on a Mac.
- **A made app, not the lab's.** The lab's app is another project's code and is fetched, not committed; CI can't depend on it.

## Built from

- `src/host/proxy.mjs`: `startProxy({ openSignin })`, passed to `createHost`.
- `test/fixtures/e2e-app.mjs` (new), `test/e2e.test.mjs` (new).
- `.github/workflows/ci.yml` (new).
- `docs/development.md`: the run and CI.
