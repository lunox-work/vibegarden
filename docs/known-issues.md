# Known issues

Open problems found on real-app runs ([first run](runs/2026-12-05-first-real-run.md)) and on test apps, each with a proposed fix. Fixed issues leave this list; git history keeps them.

## Scan

- **Unknown routing frameworks still use path guesses.** Their dynamic routes may be missed, and an endpoint can appear as a pending page. The footer says when the tree used guesses.

- **No Signed-in journey for Supabase sign-in.** The scan's sign-in evidence is session hooks (`useSession`, `authClient`, `signInWithGoogle`), so an app that signs in with `supabase.auth` gets no Signed-in journey until a role config or a saved sign-in names one. The lab's app gets one only because its own auth context happens to name a function `signInWithGoogle`. *Proposed:* count `supabase.auth`, `signInWithPassword`, `onAuthStateChange` and protected-route components as sign-in evidence.

## Auth

- **`vibegarden signin` can't save a localStorage session.** It waits for a cookie session endpoint to answer with a user id. Supabase and Firebase keep the session in localStorage and answer that endpoint with nothing, so it times out. A test app has to sign in through its own form in a script instead. *Proposed:* also treat a new `*-auth-token` localStorage entry, or a `--signed-in-text` seen on the page, as signed in.

## Tests

- **The writes guard covers only hosts it knows.** Local addresses and `settings.writeHosts` are guarded; a save to any other host still goes through, and the run names that host in its summary and `COVERAGE.md`. The skill reads the backend's host from the app's environment file, but a host it misses is covered only once someone lists it.
- **A broken test shows its first failed check, not what was on screen.** When a create fails, the report says "Ended up on /projects instead of /projects/:id" while the screen shows "Couldn't create the project. Try again." The second is the finding. *Proposed:* when a check fails, also record visible alerts and toasts (`[role=alert]`, `[role=status]`) and show them under what we saw.
- **Context roles copy the whole rubric.** Owner and collaborator differ from member only on article pages, yet every page needs the full rubric from each of them. On the first real run, most tests had to be written three times: 90 tests for about 32 distinct cases. *Proposed:* let a test name several roles.

## Skill

- **Creating test accounts.** The skill says "do not create accounts", but the first real run created two in a throwaway copy's local database to reach the signed-in journeys. Whether the skill may do this, and under what conditions (a local throwaway database only), is undecided.

## Tests

- **`flow.test.mjs` failed once under load** on 2026-12-05, while two other browser tests and a dev server were running. It passed alone and in later full runs, and the failure output was not kept. If it happens again, keep the output: the explorer's short timeouts (1.5–2.5 s for link and control clicks) are the likely cause.
- **The saved-clip browser check times out after replay.** After opening the flaky test, it finds the test's heading in a closed Details panel. Reproduced on the engine-only commit and after the live hosts were added.
- **`change.test` "begin --at says plainly what stops it" times out under load.** Its 3 s limit missed in two full runs on 2026-12-11 with the lab running beside them; alone it passed 20 of 20. *Proposed:* a longer limit for the tests that start a copy.
- **The replay map can fail the phone layout check.** At 390 px the pager and tree button sometimes measure as overlapping after resizing the replay. The check has passed on reruns of the engine-only commit.

## Last change

- **A commit alone doesn't refresh a live garden.** The hosts ignore `.git`, so after an agent commits, a page keeps "Not committed yet" until the next file change reads git again. *Proposed:* watch `.git/logs/HEAD` in the hosts and read git again on its change.
- **Guessed pages have no last change.** A page guessed from a path in the code has no page file, so nothing dates it.
- **Calls in shared code count for no page.** An API client every page imports (`lib/api.ts` with `getPlans()`) names its addresses in a file no page owns, so the code behind them dates no page. *Proposed:* follow a page's named imports into a shared file and read only the functions it imports; or record the requests the browser saw each page make during the crawl and match those too.
- **One server file declaring every route belongs to none.** Its edits would light every page that calls any route, so they light none. A table made in the same migration as the others is the same: it is dated only by migrations of its own.
- **Backends outside the app's folder aren't read.** A monorepo's `apps/api` beside `apps/web`, or a `supabase/` folder at the repository root, is outside what the scan reads.
- **Lovable's own history without GitHub isn't read.** It needs Lovable's MCP server (`list_edits`), a sign-in and the network. A project synced to GitHub is read like any other repository, its commits "by Lovable".

## Changes and sizes

- **A change hasn't been opened in a real Lovable preview yet.** Open a change reads files in the browser, which works in a saved report, a live garden on localhost and a local preview-mode host. Lovable's embedded editor frame may restrict file pickers; the standalone preview link is the fallback to try. Record which worked when it is first tried.
- **`--only` still crawls** (and so there is no quick way to try one newly written test that isn't the one a change records; an agent doing that on a test app waited 3 min 23 s for two Pricing tests). A filtered run opens every page (and now every page's sizes) before its few tests: 29 s for one Pricing test on a 29-page test app, against 1.5 s for `vibegarden before`. *Proposed:* let `--only` skip the crawl and the sizes when the selected tests name their pages, as begin does.
- **A killed command leaves the output lock.** `.vibegarden-publish` stays behind when a run or a pair command is killed while publishing (a fraction of a second), and later runs refuse with "already being published". *Proposed:* write the process id into the lock and take over a lock whose process is gone.
- **`before --at` records Visitor tests only.** A signed-in role's saved storage state belongs to the app's own origin, so the copy on another port wouldn't be signed in; begin stops with a sentence. *Proposed:* rewrite the saved origins to the copy's address and try it on a signed-in role in a test app. A copy also shares the app's local database and backend with the checkout, so a test that saves data would save it there too, as any begin does.
- **The live garden's pictures miss changes to shared code.** A page is pictured again when its own code, or the code behind it, changes; a component every page uses (a header, a layout) belongs to no page, so its change retakes none. The next test run, or a page's own change, brings them up to date. *Proposed:* retake every page, throttled, after a change to shared code.
- **The live garden pictures pattern pages only by a link.** `/events/:id` gets a picture only when a pictured page links to an event, or an earlier picture or run has its address. Otherwise it stays pending until a test run. Context journeys (owner, collaborator) get no pictures until a test run.
- **The live garden pictures an error page as captured.** While every page of the lab's app answered 500 (its CSS config not found), the pictures pass recorded each as captured, with no heading, and kept them until the code changed. *Proposed:* a page whose main document answered 4xx or 5xx, or showed Vite's error overlay, is pending with that reason, and is pictured again on the next pass.
- **The live garden pictures a page before its sign-in redirect.** On the lab's app, `/friends`, `/host-game` and `/my-games` check the session after the first render and then send a visitor to `/auth`; they are pictured as captured for Visitor, showing the page before it leaves, while `/auth` itself is a gate. *Proposed:* wait a moment for a client-side redirect before the picture, as the crawl does for links.
- **The crawl's screenshot is the desktop size.** Tablet and phone pictures are taken in a second pass, so a page that only one crawl visit reached (an address that changes on each load) can differ between sizes. The second pass reopens the exact address the crawl saw and says when it went elsewhere.

## Bubble and hooks

- **The bubble is Vite only.** Next and the proxy serve `/vibegarden/bubble.js` and `status.json`, but nothing puts the bubble on the app's pages there. *Proposed:* a one-line `<Script>` init could add to the Next layout, kept out of production by `NODE_ENV`.
- **The CLI and the live hosts name the output folder differently in a monorepo.** The CLI uses the app folder's name (`~/.vibegarden/web`), the hosts the repository root's (`~/.vibegarden/<repo>`), so in an app below the root the bubble, the garden's Changes and See it don't find changes `vibegarden before` recorded there. A single-app repository is unaffected. The hooks follow the CLI. *Proposed:* both take `defaultOut` of the app folder.
- **The hooks live in the repository root's `.claude/settings.json`.** In a monorepo init writes them where Claude Code reads project settings, the root, with `--app` naming the app; a second app's init replaces the first's entries. *Proposed:* one entry per app, matched by `--app`.
- **The hooks are Claude Code only.** Codex, Cursor and others read the `AGENTS.md` note and nothing holds them to it.
- **The end-of-turn fallback records Visitor tests only, from a git commit.** It sends the agent to `before --at HEAD`, so it has the limits of `--at` (see Changes and sizes), and an app outside git gets the reminder without a way to follow it; the agent is told to say so.
- **Edits made outside the edit tools pass the gate.** A `sed` or a script run through Bash isn't a tool edit, so the first-edit gate doesn't see it; the end-of-turn check still does, by file times.
- **Claude Code labels the first-edit refusal a hook error.** It reaches the agent as "PreToolUse:Edit hook error: …", though it did what it was meant to. Only the agent reads it, and in the 2026-12-10 checks agents read it correctly. (The end-of-turn reminder no longer looks like a failure: it answers with `additionalContext`, and the second 2026-12-10 check showed the turn continuing with no hook error.)
- **`before --at` copies only what git tracks** (and the untracked `.env` files). An app that needs an ignored source file fails in the copy, and the Before side reads Broken with the page's symptom ("Didn't see the “Pricing” heading"), not the cause. Seen on a test app whose `.gitignore` line `data` also ignores `src/data/`. *Proposed:* say in the Before line when the copy's dev server logged a failed import.
