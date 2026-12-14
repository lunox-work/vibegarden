# Known issues

Open problems found on real-app runs ([first run](runs/2026-12-05-first-real-run.md)) and on test apps, each with a proposed fix. Fixed issues leave this list; git history keeps them.

## Scan

- **Unknown routing frameworks still use path guesses.** Their dynamic routes may be missed, and an endpoint can appear as a pending page. The footer says when the tree used guesses.

- **No Signed-in journey from the code for Supabase sign-in.** The scan's sign-in evidence is session hooks (`useSession`, `authClient`, `signInWithGoogle`), so an app that signs in with `supabase.auth` gets no Signed-in journey from the code. A live garden adds Member once its browser sees a visitor sent to sign in ([sign-in tape](specs/2026-12-13-sign-in-tape-design.md)), so the gap is a static run before any picture, and an app none of whose pages turns a visitor away. *Proposed:* count `supabase.auth`, `signInWithPassword`, `onAuthStateChange` and protected-route components as sign-in evidence.

## History of changes

- **Edits made through the shell aren't seen turn by turn.** Claude Code records hunks and backups for its own edit tools only, so a turn that edited with `sed` or a heredoc shows only in the next commit, which then stands as the change and takes the turns' prompts. On this repository, whose sessions edit mostly through the shell, every step is a commit change. *Proposed:* none in the transcript; a hook that notes the working tree's state at each prompt would see them.
- **A session started in a parent folder is missed.** Prompts are read from the project folder of the folder Claude Code started in; a session started above the app that later works inside it is in its parent's folder. *Proposed:* also read the parent folders' project folders, keeping prompts whose `cwd` is inside the app.
- **A prompt with no `origin` counts, even when an agent wrote it.** Claude Code marks the person's own prompts `origin.kind: "human"`; a headless `claude -p` (Vibegarden's own Send to Claude Code among them) and an older Claude Code mark none, and nor do agent-written prompts of some orchestrations. *Proposed:* tell them apart by `promptSource` once its values are known.
- **Pages come from today's scan.** A change's pages are matched with the current routes, so a page since renamed or removed names no page, and a layout file shared by every page (a footer) names none. *Proposed:* the scan at each change's own commit, as the lab's history index does, cached by commit.
- **Work not committed that no turn explains isn't a change.** A hand edit not yet committed shows nowhere until its commit. *Proposed:* a "not committed yet" change from `git diff HEAD` for files no turn explains.
- A branch merged by hand is labelled by its merge commit's subject ("Merge branch 'feat/…'"); only a pull request merged on GitHub has a title to use. The commits it folds aren't listed under it.
- The list of changes is opened or closed by width when the garden loads (open on a wide screen); resizing across a width doesn't open or close it again.
- A page that reaches its backend through a layer of its own (the lab's app does) isn't tied to the functions and tables it uses, so a change to one says "In the code: supabase/functions/…" with no page, and Code behind it never shows there.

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
- **The live garden pictures a page before its sign-in redirect.** On the lab's first app, `/friends`, `/host-game` and `/my-games` check the session after the first render and then send a visitor to `/auth`; they are pictured as captured for Visitor, showing the page before it leaves, while `/auth` itself is a gate. *Proposed:* wait a moment for a client-side redirect before the picture.

## Bubble

- **The bubble is Vite only.** Next and the proxy serve `/vibegarden/bubble.js` and `status.json`, but nothing puts the bubble on the app's pages there. *Proposed:* a one-line `<Script>` init could add to the Next layout, kept out of production by `NODE_ENV`.
- **The CLI and the live hosts name the output folder differently in a monorepo.** The CLI uses the app folder's name (`~/.vibegarden/web`), the hosts the repository root's (`~/.vibegarden/<repo>`), so in an app below the root a bare `vibegarden`'s saved tree doesn't carry the pictures the app's own dev server took. A single-app repository is unaffected. *Proposed:* both take `defaultOut` of the app folder.

## Live frame

- **Safari may not open `*.localhost`.** The live frame gives each journey a host name under `.localhost`, which Chrome and Firefox send to this machine. Where a browser doesn't, the frame never says it started, and the page keeps to its picture after 5 s. *Proposed:* a port per journey instead of a name, which keeps storage apart but not cookies.
- **A sign-in kept only in IndexedDB (Firebase) can't be used in the frame.** That journey shows its picture, and says so. *Proposed:* put IndexedDB in place from `frame-seed.js` before the app's scripts load, holding them back until it is done.
- **A sign-in taken from the browser is followed, not kept fresh.** The garden never renews it, so with no tab of the app or the garden open its copy runs out with the access token (an hour on Supabase). Pages changed meanwhile are stopped at sign-in, tape goes round the tree ("Member’s sign-in ran out."), and the next garden page or app page with the bubble to open hands a fresh one over (the garden's page renews it out of sight first). On Next and behind the proxy, which have no bubble, only a garden page does.
- **A sign-in taken from the browser is the first signed-in user's.** The garden can't tell whose account the browser holds, so it goes to the first account journey (Member) and other accounts ask for a window. A renewal the garden doesn't know by its shape (not an OAuth refresh grant) is not dropped. A sign-in kept only in IndexedDB (Firebase) isn't read.
- **A sign-in that leaves the app opens a tab.** Google and other providers refuse a frame, and some apps refuse one for their own sign-in page, so the sign-in over the garden says "This sign-in can’t be shown here." and one button opens the page in a tab, which closes by itself once signed in. On a garden at the proxy's port that button is the Chrome window, since the sign-in comes back to the app's own port, where the garden can't read it. The spec's trip in the same tab, there and back through the bubble, isn't built. *Proposed:* the bubble shows "Sign in, and you’ll be back in the garden." on the app's pages while a sign-in was asked for, and returns the tab.
- **A second account signs in in a Chrome window.** Only the first signed-in user (Member) signs in over the garden or from the browser's own sign-in; Admin's **Sign in** opens the separate window, since the garden can't tell whose account the browser holds. *Proposed:* **Use this browser’s sign-in** and **Sign in as someone else** on a second account's tape, the person saying whose it is.
- **`vibegarden signin` doesn't wait when it opens the garden.** It says "Opened the garden in your browser to sign in." and ends; whether the sign-in got in is on the garden, not in the terminal. An agent that needs the answer uses `--window`, which waits.
- **A person's own session hasn't been watched for a day beside a garden.** The spec asks for it on the lab's app; the lab held a window sign-in, which the garden leaves alone, so only the tests stand for it: no renewal leaves the picture browser, the check or the frame.
- **Signing out in the frame signs the saved sign-in out too.** The frame writes its session back so the pictures stay on it, and Supabase's sign-out ends the session everywhere. Sign in again with `vibegarden signin member`. With a sign-in taken from the person's own browser it is their own session that ends, in their app's tab too: the frame is their app, live.
