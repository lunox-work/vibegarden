# Known issues

Open problems found on real-app runs ([first run](runs/2026-12-05-first-real-run.md)) and on test apps, each with a proposed fix. Fixed issues leave this list; git history keeps them.

## Scan

- **Unknown routing frameworks still use path guesses.** Their dynamic routes may be missed, and an endpoint can appear as a pending page. The footer says when the tree used guesses.

- **No Signed-in journey for Supabase sign-in.** The scan's sign-in evidence is session hooks (`useSession`, `authClient`, `signInWithGoogle`), so an app that signs in with `supabase.auth` gets no Signed-in journey until a role config or a saved sign-in names one. The lab's app gets one only because its own auth context happens to name a function `signInWithGoogle`. *Proposed:* count `supabase.auth`, `signInWithPassword`, `onAuthStateChange` and protected-route components as sign-in evidence.

## Auth

- **`vibegarden signin` can't save a localStorage session.** It waits for a cookie session endpoint to answer with a user id. Supabase and Firebase keep the session in localStorage and answer that endpoint with nothing, so it times out. A test app has to sign in through its own form in a script instead. *Proposed:* also treat a new `*-auth-token` localStorage entry, or a `--signed-in-text` seen on the page, as signed in.

## Live host

- **A dev server bound to `::1` alone may not be found on Linux.** The host looks for the app and forwards to it at `localhost`. Where `localhost` resolves to `::1` first, a server started on `localhost` (Vite's default) listens on `::1`, but in a Debian container (`node:22-bookworm`) a connection to `localhost` tried only `127.0.0.1` and was refused. Seen in Vibegarden's own test on 2026-12-13; the test's servers now listen on `127.0.0.1`. *Proposed:* probe and forward to `127.0.0.1` and `[::1]` both, and keep the one that answers.

## Writes guard

- **The writes guard covers only hosts it knows, and no longer says which it missed.** Local addresses and `settings.writeHosts` are guarded; a save to any other host still goes through while a picture is taken. The guard collects those hosts (`uncovered` in `src/guard.mjs`), but the summary line and `COVERAGE.md` that named them were set aside with the test run ([the stash](../stash/README.md)). *Proposed:* log them, and say so in the footer of a live garden.

## Vibegarden's own tests

- **A viewer check that samples an animation halfway misses on a very busy machine.** "night mode … blends the tree and panels on a switch" (the trunk had already reached its night colour) failed once on 2026-12-11, in a full run that took 230–250 s because other work was using the processor. It doesn't run with reduced motion. *Proposed:* poll for the halfway state instead of sampling after a fixed wait.

## Last change

- **A commit alone doesn't refresh a live garden.** The hosts ignore `.git`, so after an agent commits, a page keeps "Not committed yet" until the next file change reads git again. *Proposed:* watch `.git/logs/HEAD` in the hosts and read git again on its change.
- **Guessed pages have no last change.** A page guessed from a path in the code has no page file, so nothing dates it.
- **Calls in shared code count for no page.** An API client every page imports (`lib/api.ts` with `getPlans()`) names its addresses in a file no page owns, so the code behind them dates no page. *Proposed:* follow a page's named imports into a shared file and read only the functions it imports; or record the requests the browser saw each page make while it was pictured and match those too.
- **One server file declaring every route belongs to none.** Its edits would light every page that calls any route, so they light none. A table made in the same migration as the others is the same: it is dated only by migrations of its own.
- **Backends outside the app's folder aren't read.** A monorepo's `apps/api` beside `apps/web`, or a `supabase/` folder at the repository root, is outside what the scan reads.
- **Lovable's own history without GitHub isn't read.** It needs Lovable's MCP server (`list_edits`), a sign-in and the network. A project synced to GitHub is read like any other repository, its commits "by Lovable".

## Pictures

- **The live garden's pictures miss changes to shared code.** A page is pictured again when its own code, or the code behind it, changes; a component every page uses (a header, a layout) belongs to no page, so its change retakes none. A page's own change brings its picture up to date. *Proposed:* retake every page, throttled, after a change to shared code.
- **The live garden pictures pattern pages only by a link.** `/events/:id` gets a picture only when a pictured page links to an event, or an earlier picture or run has its address. Otherwise it stays pending. Context journeys (owner, collaborator) are listed and never pictured: nothing opens a page as an owner since the crawl was set aside.
- **The live garden pictures an error page as captured.** While every page of the lab's app answered 500 (its CSS config not found), the pictures pass recorded each as captured, with no heading, and kept them until the code changed. *Proposed:* a page whose main document answered 4xx or 5xx, or showed Vite's error overlay, is pending with that reason, and is pictured again on the next pass.
- **The live garden pictures a page before its sign-in redirect.** On the lab's first app, `/friends`, `/host-game` and `/my-games` check the session after the first render and then send a visitor to `/auth`; they are pictured as captured for Visitor, showing the page before it leaves, while `/auth` itself is a gate. *Proposed:* wait a moment for a client-side redirect before the picture.

## Bubble

- **The bubble is Vite only.** Next and the proxy serve `/vibegarden/bubble.js` and `status.json`, but nothing puts the bubble on the app's pages there. *Proposed:* a one-line `<Script>` init could add to the Next layout, kept out of production by `NODE_ENV`.
- **The CLI and the live hosts name the output folder differently in a monorepo.** The CLI uses the app folder's name (`~/.vibegarden/web`), the hosts the repository root's (`~/.vibegarden/<repo>`), so in an app below the root a bare `vibegarden`'s saved tree doesn't carry the pictures the app's own dev server took. A single-app repository is unaffected. *Proposed:* both take `defaultOut` of the app folder.

## Live frame

- **Safari may not open `*.localhost`.** The live frame gives each journey a host name under `.localhost`, which Chrome and Firefox send to this machine. Where a browser doesn't, the frame never says it started, and the page keeps to its picture after 5 s. *Proposed:* a port per journey instead of a name, which keeps storage apart but not cookies.
- **A sign-in kept only in IndexedDB (Firebase) can't be used in the frame.** That journey shows its picture, and says so. *Proposed:* put IndexedDB in place from `frame-seed.js` before the app's scripts load, holding them back until it is done.
- **Signing out in the frame signs the saved sign-in out too.** The frame writes its session back so the pictures stay on it, and Supabase's sign-out ends the session everywhere. Sign in again with `vibegarden signin member`.
