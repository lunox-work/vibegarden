# A sign-in that holds

Status: partly built. A to D built 18 December 2026 and E 19 December, released in 0.6.9; F built 19 and 20 December, released in 0.6.10. E8's first run was the score ([run](../runs/2026-12-19-sign-in-corpus-loop.md)); its aims are not met yet. F's final run is the score ([run](../runs/2026-12-20-sign-in-almost-always.md)). The aim for a person who signed in is met on the two stacks held; with nobody signed in, the aims are not met yet.

Since then (28 December 2026): D2's database has a few sample rows too ([sample rows in a copy's database](2026-12-28-copy-rows-design.md)).

Since then (19 December 2026): merged with main's [one node per page](2026-12-18-one-node-per-page-design.md) and its history compared ahead in every journey ([only what has loaded, again](2026-12-18-loaded-again-design.md)). D4 is folded into that window: every journey is compared beforehand, as main does, a signed-in one with its sign-in or a demo login in the browser, on every page of a change, not only those its demo login opened. D4's rule now bounds only the copies: a page compared beforehand runs in a copy of the app on either side only for a user the person asked a copy for (`copiesAhead`, the garden's `comparedAhead`), and that user's pages are looked at again once one is. `signedInAhead` is gone.

The aim: a garden gets into an app's signed-in pages without a person wherever that can be done honestly, says truthfully when it didn't, and leaves a record of why. Today each way in exists ([sign-in rules](../sign-in-rules.md), [demo login](2026-12-17-demo-login-design.md), [lunox tab](2026-12-17-lunox-tab-design.md)), but nothing measures how often they work on real apps, a failure leaves no trace, and one check was found saying "got in" for a browser that held no sign-in.

This plan has six parts, in the order they are built:

- **A. An honest answer.** One rule for "stopped at a sign-in", and a sign-in counts only when it shows something a visitor wasn't shown.
- **B. A record.** Every try at getting in is written down, with its reason, whether the dev tools are on or not.
- **C. A corpus.** The sign-in parts alone, run against many open-source apps, cheaply, with the outcomes kept and compared from run to run.
- **D. The gaps.** The ways in that are missing or fragile, built in the order the corpus says they matter.
- **E. A loop that raises the rate.** The corpus made into a loop: reasons a program can read, a score kept from run to run, the honesty faults the first run found, then the fixes its reasons rank highest. Added 19 December after [the first run](../runs/2026-12-18-sign-in-corpus.md).
- **F. A sign-in that gets in almost every time.** Every app started, a copy that holds without spending the person's session, and the copies and tiers the 61-app run found missing. Added 19 December after [that run](../runs/2026-12-19-sign-in-corpus-loop.md).

A and B come first because C is worthless while "got in" can be false and a failure has no reason. D waits for C's first numbers: its order below is a guess to be corrected by them.

## For whoever builds this

- Read [AGENTS.md](../../AGENTS.md) and [the sign-in rules](../sign-in-rules.md) first. Each part below is its own branch in its own worktree under `.claude/worktrees/`, and its own pull request. Parts A and B are small and local; C and D are sizeable.
- **Never edit `LUNOX.md`.** Where a finding belongs on it, tell the person and write it in `docs/runs/`.
- **Nothing about the lab's app or a corpus app goes into a tracked file or a commit message**: no name, owner, route, table, page text or picture. Say "the lab's app", or describe a corpus app by its stack alone ("a Next.js 15 app with Auth.js and Prisma").
- **Evidence stays honest.** No change here may turn a page from pending to observed without a real sign-in's browser having seen it. A demo login's page is a `sketch`, whatever opens it.
- A change to which pages each journey opens in the app suite (`npm run test:apps`) is reviewed page by page and named in its commit.
- New words a person sees go in [Words people see](../words.md).
- When a part is built, set this record's Status, and add `Since then:` lines to the specs it changes (named in each part).

## Decided

18 December 2026, by the person:

1. **The garden makes no sign-in on a backend that runs on this machine.** No account is created, as [the sign-in rules](../sign-in-rules.md) say. D3 builds only the `devSignin` the person sets, decided on 17 December.
2. **The corpus's list of repositories is not tracked.** It is at the path in `VIBEGARDEN_CORPUS`, else `~/.vibegarden-corpus/repos.json`, with a tracked example of made-up addresses (`test/corpus/repos.example.json`).
3. **Corpus apps run on the person's own machine by default**, all three tiers, with the precautions under [Running other people's code](#running-other-peoples-code).

## What was seen

On the lab's app on 18 December 2026, the garden reported its signed-in user as "22 of 22 pages as they are, signed in", got in by this browser's sign-in. The saved sign-in held no cookie and four entries of another app's cache. The app has no sign-in at all: a visitor opens all its pages but one, and that one is a page of fixed words.

How it happened:

1. The picture pass calls a page stopped at a sign-in by a wide rule: `snapshot().gate`, or `asksSignin` (one password field and the words), or `prompted` (a short main part that asks to sign in), in `takePictures` (`src/pictures.mjs`, about lines 743 to 870) and `inItsPlace` (line 619).
2. The check a copied sign-in is judged by, `opensWith` (`src/signin.mjs`, line 373), uses a narrow one: `s.gate || a visible password field` (line 399).
3. So a page the first rule calls a gate and the second doesn't is "opened" by any browser state at all, and `take` (`src/host/take.mjs`) keeps that state as the user's sign-in. `take` refuses only a state with nothing in it (line 101).
4. The same screen was then pictured as `captured` for the signed-in user and `gate` for the visitor, seven seconds apart. Why the wide rule didn't hold for the signed-in user's picture is not known yet (A1 finds out).

The same split is already a known issue for a version of a page before or after a change (`src/change-capture.mjs` tests the provider's line alone).

Why failures on other apps can't be explained today: the log of each way tried (`createSigninLog` in `src/signin-report.mjs`) is kept in memory, and only with the dev tools on. Everywhere else it is `NO_SIGNIN_LOG`.

## A. An honest answer

Changes [the sign-in tape](2026-12-13-sign-in-tape-design.md) and [fewer clicks](2026-12-14-fewer-clicks-design.md).

### A1. One rule for "stopped at a sign-in"

- Move the whole judgement into `src/screen.mjs` as one exported function, `stoppedAt(page, path, no = null)`, returning `null` or a short reason (`"asked to sign in on the page"`, `"said this user may not open it"`, `"said this account is on hold"`). It holds what `look`, `asksSignin` and `inItsPlace` hold now; `src/pictures.mjs` keeps importing from it (`src/signin.mjs` can't import `src/pictures.mjs` without a cycle, which is why the rule split).
- Use it in all four places: the picture pass, `opensWith`, the sign-in window's check (which calls `opensWith`), and `src/change-capture.mjs`.
- First write the failing check: a page whose main part is a few fixed words asking to sign in, with no password field and no provider's button. A visitor's picture of it is `gate`. A signed-in user's picture of it must be `gate` too, and `opensWith` on it with any state must answer `false`. Then find why the signed-in user's picture came out `captured` and fix that at its cause.

*As built:* the cause was that the picture pass read a screen's words (`look`) for a visitor alone; every journey's are read now. The rule is `stoppedOn(s, screen, path)`, with `stoppedAt` reading a page for it and `inItsPlace` built on it. Words asking to sign in don't count at a door of the app's own (`SIGNIN_PATH`, `OTHER_DOOR`), as a sign-in form already didn't, for every caller; a visitor at Home keeps its picture as before. In the pictures, only a sign-in asked for makes a signed-in user's page a `gate`: one that says this user may not open it, or that the account is on hold, stays as it was, so trees don't change beyond the case found. `opensWith` keeps its own check of a visible password field beside the rule, and a version before or after a change its visitor's one password field, so neither judges more loosely than before.

### A2. A sign-in must show something a visitor wasn't shown

One rule can still be fooled by words it doesn't know. This one needs no words.

- `snapshot` already gives each screen a `key` (heading, dialog, selected and the first 500 characters of text, hashed). Keep it on a picture that is `gate` or `redirected` (`key`, and for one sent on, the key of the screen it landed on), in `pictures.json`.
- `borrowAim` (`src/pictures.mjs`, line 468) hands those keys over with its `paths` (`seen: { [path]: key }`).
- `opensWith` counts a page as opened only when it wasn't stopped (A1) **and** its screen's key differs from the visitor's for that page. The same screen is `"shows what a visitor is shown"`.
- A page whose text changes by itself (a clock) can still differ. That is accepted: A1 and A3 stand beside it.
- An aim with no key (pictures taken before this) is judged by A1 alone, and its pictures are taken again when the garden next grows.

*As built:* the key is kept as the picture's `screen`, the field a visitor's sign-in form already kept its key in. A visitor's keyless pictures are taken again once as the garden starts (`keyless`), not by `wantedPictures`, which would ask for them again for ever where a picture never gets one. `seen` goes to this browser's sign-in alone: a sign-in the person makes in the window is judged by A1 alone.

### A3. Nothing that looks like a session, nothing to try

- `take` refuses, before any browser opens, a state with no HttpOnly cookie (a cookie in the request whose name is not in `seen`), no cookie or key named for a session, and no value shaped like a token. The log says `none here: nothing this browser keeps for the app looks like a sign-in`.
- The names and shapes are `SESSION_NAME`, `NOT_SESSION` and `SESSION_VALUE` in `src/viewer/borrow.js` (lines 52 to 55). The viewer has no build step and can't import, so the same three go into `src/signin-words.mjs`, and a unit check reads `borrow.js` and fails when the two differ.
- This is a saving, not the safeguard: A2 is. Keep it wide.

*As built:* `looksLikeSession` in `src/signin-words.mjs`. `src/viewer/bubble.js` holds copies of the three too, and the unit check reads both.

### A4. What was kept wrongly is let go

- When a garden starts, each saved sign-in marked `.borrowed` is judged again by A1 to A3 before its pictures are laid on the tree. One that fails is dropped as `dropBorrowed` does, its pages go back to pending, and the log says `forgotten: it never held a sign-in`.
- A sign-in made in the window is left alone: a person made it.

*As built:* the tree is drawn at once; until a copy is judged none of its pictures is laid and no page is opened with it. It is judged when its lane's turn comes, after Visitor's, which has by then taken again what the aim reads. One that can't be judged now (the check ran out, or there is no page to judge it by) is laid as before. The garden hears the sign-in log through a `signinLog` option the host passes.

### Checks

- Unit: `stoppedAt` on each kind of screen; `take` with an empty state, a cache-only state, a visitor's own state, and a real one.
- `test/e2e.test.mjs` and the app suite must keep every tree. An app whose signed-in pages now fall back to pending is a find: each is named in the commit, with whether the old answer was false.
- The lab, grown from zero with no sign-in in the browser: its signed-in user asks for a sign-in or shows a demo login, and no page of theirs is observed.

## B. A record

Changes [the lunox tab](2026-12-17-lunox-tab-design.md), section 6.

- The log is always on. `createSigninLog` keeps its ring in memory as now and also appends each finished row to `<out>/signin/log.jsonl` (file `0600`, folder `0700`). `NO_SIGNIN_LOG` stays only for a caller with no output folder.
- A row: `{ at, ms, who, way, outcome, why, pages: [{ path, why }], app: { framework, renders, library, checked, database } }`. `app` is `readAppProfile`'s names, read once per garden. `way` gains the demo login's own ways (`answers`, `inside`, `hook`, `soft`, `declared`, `fuller`, `server`, `copy`) beside `saved`, `browser`, `window`.
- **Names only, as now**: never a cookie's, a key's or a token's value, never page text. The check in the lunox tab's tests (marked values in cookies, storage and the environment, then a search) runs over the file too.
- It is capped: at 1 MB the oldest half is dropped. The Dev panel's **auth** and **all** remove it.
- The same answer again is counted on its row (`n`) and written once more only when `n` doubles, since a browser offers its sign-in every few seconds.
- Cost: one append per finished try. Measure a garden grown from zero on the lab before and after; it must not move.
- The lunox tab reads the ring as today. Nothing new is shown to a person, so no new words.

This file is what a person sends, or a later session reads, when a sign-in didn't work on a real app. It is also what the corpus reads.

As built (18 December 2026): as above, with these departures. A row also carries `state` (`in`, `no`, `off`, or `demo` for a demo login that opened pages) and `n`. `pages` keeps a try's last eight, by path without a query. A demo login is written once its pictures are in, a row for each way that opened pages, or one with way `demo` for the pages it opened none of; those rows go into the file alone, so the lunox tab shows nothing new. `app` is read when the first row is written, from the same reading the tab uses, and never waited for by a try; a row written before the code is read has `app: null`. The count `n` is per user and way: a different answer between two of the same starts it again. Nothing is written in a builder's preview, where nothing is tried. The lab was not grown before and after: appending 2,000 rows took about 3 µs a try on the caller's side and about 50 µs a row in all, off the caller's path, and following the snapshots about 0.2 µs each.

## C. A corpus

A new command for working on Vibegarden, outside `npm test` and the package: `npm run corpus`. It answers one question per app: **for each signed-in user, which way got in, and if none did, why?**

### What keeps it light

It runs the sign-in parts alone. No history, no changes, no before and after, no viewer, no traffic, no live frame, no agents.

| Tier | What runs | Needs | Budget for one app |
|---|---|---|---|
| 0, **read** | `scan`, `readAppProfile`, `readDemo`, `planStandIn` on the files | a shallow clone | 5 s, no install, no browser |
| 1, **open** | the app's dev server on made-up settings against a backend that knows nobody; Visitor's pictures; each demo login way | packages, one shared browser | 3 min |
| 2, **sign in** | tier 1, with a backend that signs in a made-up person; the window, this browser's sign-in, a saved one, one that ran out | tier 1, and a stand-in the app's library accepts | 5 min |

- Tier 0 runs on every app in the list, and is also the filter: an app goes on to tier 1 only when a sign-in library and at least one page behind a check were read.
- Tier 1 is `tryApp(app, { root })` in `test/demo/run.mjs`, which already runs an app on disk through `createGarden({ history: false })`. Move it to `test/corpus/open.mjs` and have `test/demo/run.mjs` import it. It gains: a dev server that isn't Vite (start the app's own `dev` script as `startCopy` in `src/demo/copy.mjs` does, with `serverOf` and `madeUp` for the command and the settings), a limit on pages pictured for each journey (a `pictureLimit` option on `createGarden`, 12 here, unset everywhere else), and a deadline.
- Clones are shallow and without blobs until read (`git clone --depth 1 --filter=blob:none`, then the pin fetched by its hash), kept in `out/corpus/apps/<id>`. Packages install once per lockfile hash with `--ignore-scripts`, in the package manager the lockfile names, into `out/corpus/installs/<hash>` and linked, as the lab does (`scripts/lab.mjs`, `ensureInstall`).
- Two apps at a time, one browser between them (`keptBrowser`), a context per app.
- An app that fails to install or start is an outcome (`didn't install`, `didn't start: <first line>`), never a crash of the run.

### The list

`repos.json` (where: decision 2):

```json
{ "version": 1, "apps": [
  { "id": "a01", "repo": "https://github.com/<owner>/<repo>.git", "pin": "<full commit hash>", "app": "apps/web", "license": "MIT", "tiers": [0, 1], "expect": { "member": "demo" } }
] }
```

- `id` is the only name that appears in results and reports. `expect` is filled in after a run is reviewed, and makes a later run a regression check.
- Aim for 40 apps at tier 0 and 15 at tier 1 before reading anything into the numbers, spread over this grid, at least two in each cell that exists in the wild:

| | Supabase | Firebase | Clerk | Auth.js | Better Auth | Lucia or own sessions | Own API with a token |
|---|---|---|---|---|---|---|---|
| Vite app, checked in the browser | | | | | | | |
| Next.js, checked on the server | | | | | | | |
| SvelteKit, Nuxt, React Router, TanStack Start | | | | | | | |

  and across where the data is: hosted, a database on this machine (Prisma, Drizzle), none.
- Finding them: `gh search code` for the library's import in `package.json` and a routes folder, permissive licence, a commit in the last year, a `dev` script, no monorepo of more than three apps. `npm run corpus -- find <library>` prints candidates; a person or the builder picks and pins. Apps made in a builder (Lovable, Bolt) and pushed to GitHub count double: they are whom Vibegarden is for.
- Never an app that needs a paid key to start. An app whose pages are all open to a visitor is kept as a control: no user of it may ever be reported signed in.

### What one run records

`out/corpus/runs/<time>/<id>.json`, and one line of it in `results.jsonl`:

```json
{ "id": "a01", "pin": "…", "vibegarden": "<commit>", "tier": 1, "ms": 84210,
  "app": { "framework": "next", "renders": "server", "library": "authjs", "checked": "server", "database": "postgres, local" },
  "read": { "pages": 31, "behindACheck": 14, "people": ["member", "admin"], "plan": "server" },
  "visitor": { "opened": 17, "stopped": 14, "failed": 0 },
  "users": [ { "who": "member", "got": "demo", "way": "server", "opened": 11, "of": 14,
               "tried": [ { "way": "answers", "outcome": "didn't get in", "why": "sent to /login", "ms": 4100 } ] } ],
  "controls": { "emptyState": "refused", "visitorState": "refused" },
  "sent": { "writes": 0, "demoToken": 0 },
  "outcome": "demo" }
```

- `tried` is part B's log, as written. `outcome` is one of: `in` (a real sign-in, tier 2 only), `demo`, `some` (a demo login opened part), `none`, `nothing behind a check`, `didn't install`, `didn't start`, `ran out of time`.
- **Controls run on every app at tier 1 and up**, and a control that isn't `refused` fails the run whatever else happened: a state with nothing in it, and the visitor's own state after its pictures, each offered to `createTake().respond` as this browser's sign-in. This is the measure of part A on real apps.
- `sent` is what the made-up backend heard: any write, or the made-up token, fails the run (the demo suite's rule).

### Tier 2: a real sign-in, with nobody's account

A demo login tells nothing about the ways a real sign-in travels, and those are the ones that fail in use. Tier 2 gives the app a backend that signs a made-up person in, so the app's own library holds a session it believes.

- `test/corpus/backends/supabase.mjs`: answers the sign-in service as a local server: sign up and sign in by password, the user, a refresh, a sign-out, with tokens signed by a made-up secret, and rows as `answerSupabase` in `src/demo/supabase.mjs` gives them. The app's public settings point at it. Start from the lab's stand-in (`scripts/lab/backend.mjs`), which does this for one app.
- Then `firebase.mjs` (the same for its sign-in service, whose session the library keeps in IndexedDB), then one for Auth.js with a credentials provider where the app already has one. An app with no stand-in for its library stays at tier 1.
- The harness is the person: in a browser context of its own it opens the app's sign-in page and types into the app's own form, as `test/apps/run.mjs` does. That context is "the person's browser".
- What is tried, each a row:
  1. **This browser's sign-in**: that context's storage and cookies offered to `take`. Expect kept, and the signed-in pages observed.
  2. **The window**: `openSignin` headless. Expect the same.
  3. **Saved**: a second garden on the same output folder. Expect it to get in with no try.
  4. **Ran out**: the backend gives access tokens that last 30 seconds. After a minute, expect the garden to say the sign-in ran out, never to renew it itself (the backend must hear no refresh from the garden's browser), and to take a fresh one when the person's context offers it.
  5. **Signed out** in the person's context: expect the copy to stop getting in and be said so.
  6. **Someone else's**: sign in as the admin where the app has one; expect it kept for the admin, not the member.

### Running other people's code

A dev server runs the app's own config and code.

- Tier 0 reads files and runs nothing of the app's.
- Tiers 1 and 2 run on this machine (decided). Packages are installed with `--ignore-scripts`; the app is started with an environment of only what a program needs (`PATH`, a `HOME` in a temporary folder) and the made-up settings; `VIBEGARDEN_SESSIONS` is in a temporary folder; the app's hosted backend is never called (its address is the stand-in's, and anything else it asks for is recorded in `sent.elsewhere`). None of this is a sandbox: the list holds only repositories the person chose.

### The report, and learning from it

`npm run corpus -- report [run] [--against <run>]` prints, and writes `report.md` beside the run:

- how many users got in, by way, for each cell of the grid;
- each reason nothing got in, most frequent first, with the ids it happened on;
- controls that failed;
- what changed against the earlier run: users that got in and no longer do, and the reverse.

Every reason is then handled the same way, and nothing is fixed on a corpus app's word alone:

1. Find it in [known issues](../known-issues.md), or add it, without naming the app.
2. Write the smallest app that shows it: a new entry in `test/demo/apps.mjs` for a demo login, in `test/apps/` for a real sign-in, or a unit check. It must fail for the same reason.
3. Fix it. The small app passes.
4. Run that cell of the corpus again. Set `expect` on the apps that now get in.
5. A first run of the corpus, and each run that changes what Vibegarden does, gets a note in `docs/runs/`, by stack and count alone. What belongs on the product page is told to the person.

### Commands

```sh
npm run corpus -- read [id…]        # tier 0 on all, or those named
npm run corpus -- open [id…]        # tier 1 (CI, or with --local)
npm run corpus -- signin [id…]      # tier 2
npm run corpus -- report [run] [--against <run>]
npm run corpus -- find <library>    # candidates to add, never added by itself
```

Written in `scripts/corpus.mjs` and `test/corpus/`, documented under Tests in [development](../development.md). Its own unit checks (the list's format, the report's sums, the outcome of a run that didn't install) are in `npm run test:unit`; the corpus itself is in no suite.

## D. The gaps

In the order to build them unless the corpus says otherwise. Each starts with the corpus's number for it, and ends with that number again.

### D1. This browser's sign-in, where it is fragile

- **A session kept in IndexedDB isn't read** (Firebase). `borrow.js` and the bubble hand over localStorage and cookie names only. Read the sign-in library's own database too (`firebaseLocalStorageDb`), hand it over as `indexedDB`, and save it as Playwright's `storageState` holds it (the window already saves with `indexedDB: true`). Then the live frame: `frame-seed.js` puts it in place before the app's scripts run (known issue: "A sign-in kept only in IndexedDB can't be used in the frame").
- **`vibegarden signin` and a session in localStorage.** Known issues say it times out. The window's wait in `openSignin` now also settles on storage that changed after a form was seen (`settled`, `src/signin.mjs` about line 530). Tier 2 says which is true; fix or strike the known issue, and tell the person if the line on the product page is out of date.
- **A second account** takes this browser's sign-in only in the Chrome window. Build the proposed **Use this browser's sign-in** and **Sign in as someone else** on a second account's tape, the person saying whose it is.
- **A sign-in that ran out with no tab open** stays out until a tab opens; the garden never renews. That rule stays. What changes: while it is out, that user's tree shows its demo login where one is ready, said as such, in place of a tree under tape.

*As built* (built before C's numbers, so not measured against the corpus): the garden's page and the bubble read IndexedDB databases whose names look like a session's (`readSessionDbs` in `src/signin-words.mjs`, copied in `borrow.js` and the bubble: four at most, plain values, 512 KB in all, so a request stays under `TAKE_MAX`) and hand them over as `indexedDB`; `take` checks their shape, saves them in Playwright's storageState shape and logs their names alone. The sign-in window's fingerprint counts them too, so a Firebase sign-in made there settles. In the live frame `frame-seed.js` stops the page, writes the databases and loads it again, so the app's scripts never run before them; changes made there aren't written back (a known issue). `vibegarden signin` already saved a session kept only in localStorage: a test now drives it, and the known issue is gone. A second account's tape leads with **Use this browser’s sign-in**, and its window button is **Sign in as someone else**; taken that way the person has said whose it is (`.browser-is`, `graph.browserIs`), the first user's copy of the same sign-in goes, and the first takes it with no click no more until the person says so on its own tape. A journey whose sign-in ran out is shown with its demo login where one is ready, as `demoOf` already did for one with none, now said (`role.ranOut`); its pages stay sketches, and the app is still opened out of sight for a copy so the person's browser renews it.

### D2. A database for the copy of the app

Closes "a copy of the app gets nobody into one whose server looks the person up among its own users" and "a session the app's server looks up in its own database" ([demo login](2026-12-17-demo-login-design.md), What it can't do).

- Where the app's data is Postgres through `pg`, `postgres`, Drizzle or Prisma, or SQLite, the copy gets a database of its own: Postgres in the process (PGlite, served on a local port so the app's own driver connects; spike this first, with Prisma and with Drizzle), or a new SQLite file. An optional package, loaded as `src/optional.mjs` loads Playwright, and asked for only when a copy is.
- Its tables come from what that version of the code declares, best first: its migrations run in order, else Prisma's or Drizzle's own push run inside the copy.
- Its rows: the made-up person (`demoPerson`, `demoRow` in `src/demo/account.mjs`), one for each journey, and for a library that keeps sessions as rows (Auth.js or Better Auth with a database, Lucia) a session row for each, with the cookie that names it. Lists stay empty unless they are about the person, as now.
- This is the copy's database alone: made in the private folder, deleted with it. It changes none of "what it may never do": no account anywhere real, no real session, none of the person's data.
- Then the words over such a page can say "none of your data" again, where the dev server's way says "over the data your app is running on".

*As built (18 December 2026):* the spike: PGlite 0.6.3 served by `@electric-sql/pglite-socket` 0.3.4 took `pg` 8, `postgres` 3, Prisma 6.19 (`db push` and its client) and Prisma 7.10 (`db push --url`, its client through `@prisma/adapter-pg`), and Drizzle 0.45 with `drizzle-kit` 0.31 (`push`, node-postgres and postgres.js), all with no change to the app. `src/demo/database.mjs` (`makeDatabase`), called from `furnish` in `src/demo/copy.mjs`, so a copy and a version in Changes each get one. Postgres is PGlite in the garden's process and in memory, not in a folder: nothing of it is written to disk (a folder was 38 MB a side), and it ends with the copy; SQLite is a new file in the copy's private folder through `node:sqlite` (Node 22.13 or later). Its tables: Prisma's migrations, Drizzle's journal, or plain SQL (a `migrations` folder's up files, dbmate's up half, else one schema file; never Supabase's), each file whole and else statement by statement, what PGlite can't run left out and counted; else Prisma's or Drizzle's own push from the copy's own packages, with the made-up settings, after the version's `.env` files are taken away (`clear`, before anything of the app's runs). Extensions PGlite carries are loaded where a migration or the schema names them. The rows are read off the tables the database ends with, not off the code: a person for each journey (the first who runs nothing has the demo login's own id and address, each other one of their own, ids counted where the table counts them), in the tables of people (an `account` only where it has an address) and those with one row for each person (a unique user column); a session row for Auth.js with an adapter and not told `strategy: "jwt"`, Better Auth (its cookie signed as `better-call` signs it, with the copy's secret) and Lucia 3 (`auth_session`). Every address-like setting that said nowhere names it, and `PGHOST` and the like. The words needed no change: a copy's pages never said `appData`, and "none of your data" is now true of a database too. PGlite is an optional package (`src/optional.mjs`, pinned, as its socket server asks for that very PGlite), installed on first use like Playwright, not in `optionalDependencies`, which would fetch 27 MB for every `npx vibegarden`. The Dev panel's copy step and a version's row say which database it ran on, or why none. Checked by `test/copy-database.test.mjs` and `node test/demo/database.mjs`: a Next.js 15 app with Auth.js 5 and Prisma 6, and one with Better Auth and Drizzle on node-postgres, both pushed by their own tools, open their dashboard for Member in a copy and send a visitor to sign in. Not tried on a real app or the lab.

### D3. The app signs in by itself

Phase 4 of [the lunox tab](2026-12-17-lunox-tab-design.md), decided there and not built. It is the only way to real evidence with no person at all.

- `devSignin` on a person in the app's Vibegarden settings: `{ "open": "/dev/sign-in?as=…" }` (a GET on the app's own local address) or `{ "cookie": "…", "value": "…" }`. Never a password, never a form filled in, never found and used without being set.
- It is tried second, after a saved sign-in, and judged like any other (A1, A2, and whose it is). Its pages are evidence.
- `readAppProfile` already finds such a door in the code (`door`, `src/app-profile.mjs`). The lunox tab names it; for an app with none, the garden's ask offers words for the person's coding agent to add one that exists only in development.
- [The sign-in rules](../sign-in-rules.md) gain "or the app does, through a dev sign-in the person set".
- *Only if decision 1 is yes:* with no setting, where the app's sign-in service answers on this machine (a local Supabase, a Firebase emulator), the garden makes one user there for each journey and signs in as them. Never where the service is hosted. This needs its own spec first.

*As built (18 December 2026):* the last bullet isn't built (decision 1). The setting is `devSignin` in the app's `.vibegarden/tests.json` alone, keyed by the journey's name: `{ "member": { "open": "/dev/sign-in?as=member" }, "admin": { "cookie": "dev_user", "value": "admin@example.test" } }`. `open` is a path only (a full address, `//host`, the garden's own `/vibegarden/` or a query naming a password is refused), `cookie` and `value` are a cookie's name and value as RFC 6265 has them, and nothing else is taken; a bad one is said as any setting is and left out. It is tried before a journey's lane, for a journey the garden draws, when no other sign-in is saved for it (`src/dev-signin.mjs`, called from `src/garden.mjs`): `open` in a fresh context of the garden's kept browser, behind the writes guard with renewals dropped and every request to another site refused, keeping what the app set for its own address; `cookie` set on the app's own origin, HttpOnly. It is then judged by `opensWith` on `borrowAim`'s pages and screens, and by `someoneElse`: one that is another user's is not kept for anyone. One that gets in is saved as `<who>.json` with `<who>.dev` holding a print of its setting, its pages taken by the lane that follows as a saved sign-in's are (renewals kept, as for one made in the window), and the log's row has way `dev`. One that doesn't leaves `<who>.dev-no` with the same print and isn't tried again until the setting changes (or **auth** forgets it); one that ran out is let go and tried once more in a run; one whose setting changes or goes is let go. Nothing is tried with no page to judge it by: the log says so, and it is tried again on the next pass. The lunox tab has a **dev sign-in** block: the door `readAppProfile` found, each user's by path without its query or cookie name, and where none is set the setting to copy, with words for a coding agent where the code shows no door. Not done: a setting for a user the garden doesn't draw is shown in the tab as such and not tried; the garden's ask outside the tab says nothing of it yet.

### D4. Before and after, behind a sign-in

Closes "the newest five are compared only for pages Visitor's browser opened" and, with D2, the product page's missing historical pictures for signed-in pages.

- A change whose pages a signed-in user opens is compared for that user, each side opened with the demo login made from that side's own code, as `src/change-demo.mjs` does today when asked.
- With D2, each side runs on a database built from that side's own tables, with the same made-up rows. So an old version never meets today's data or today's tables, and what differs between the sides is the change.
- A side whose requests for data failed isn't kept as a comparison (the known issue "a page that can't show its data compares as it stood").
- A real sign-in still comes last and only when a side stops all the same, in the garden's own browser, which there drops everything but reads.
- Cost is the risk: a copy for each side of each change. It runs only once the person has asked for a copy for that journey, one change at a time, newest first, inside the 90 seconds a comparison has. Measure on the lab before going further.

*As built (18 December 2026):* a version opened with a copy already ran with a demo login made from its own code (`furnishWith`); with D2 it runs on a database made from its own declarations, so each side has its own tables and the same made-up rows. The newest changes compared beforehand (`prefetch`) go on, after Visitor's, to each journey the garden's `comparedAhead` names: its demo login on, and a copy asked for it (**Open those pages too**, or a copy that opened its pages), in the tree's order, on the pages its demo login opened, five at most, one change at a time, newest first, each within the 90 s and the first that runs out ending that journey's; a journey asked for changes the host's key, so it is asked again. A real sign-in stays last, as `attempts` had it. Any side whose requests for data failed, an answer of 500 or more or none at all, signed in or not, isn't kept: it says "This version couldn’t load this page’s data, so it isn’t compared as it stood." and is tried again (`NO_DATA`); a 401 or 403 is the app's own answer and is kept. Not measured on the lab: the cost of a copy for each side, which is why nothing runs unasked.

## E. A loop that raises the rate

[The first corpus run](../runs/2026-12-18-sign-in-corpus.md) got a signed-in user in on 4 of 23 apps that opened, none at all on Auth.js, Better Auth, Clerk or an app's own session, and it found two places where "got in" outlived the sign-in. It ran before D2 and D3 were merged. E turns the corpus from a run into a loop, makes its numbers honest, then works down its reasons, biggest first. Each part below is its own sub-branch and worktree, merged into this branch.

The aim, per cell of the grid (stack × sign-in library), with every control still `refused`:

| Cell | First run | Aim |
|---|---|---|
| Vite × Supabase | 8 of 10 users | 9 of 10 |
| Next.js × Supabase | 1 of 1 | every user |
| Next.js × Auth.js, Better Auth | 0 | at least half the users, in a copy |
| Next.js × Clerk | 0 | at least half the users, in a copy |
| an app's own session or token | 0 | at least a third |
| didn't start, install or finish | 6 of 23 apps | 2 at most |

A user counts only where a page it opened shows something a visitor wasn't shown (A2). A demo login's or a copy's page stays a `sketch`.

### E1. Reasons a program can read

Every outcome of a try, in the corpus's record and in the sign-in log (B), carries a `reason` from a fixed list, kept in one module (`src/signin-reasons.mjs`) with a line of plain words for each. At least: `in`, `no-start`, `no-install`, `timed-out`, `needs-dev-server` (only the garden inside the dev server could answer), `secret-unknown`, `session-not-in-db`, `refused-by-server`, `sign-in-page`, `blank`, `not-found`, `no-session-here`, `ran-out`, `signed-out`, `control-got-in`. A reason not on the list is `other` with its words kept, and the report lists those first, as the list's next entries.

Also, from the first run:

- a failed try's `why` is filled, not left in `got` alone;
- a user that opened none of its pages is `none`, never `in` (two admins were counted in with 0 of 9);
- each write the backend hears after a sign-in is kept as method and path (never a body), so the report says whether the app or the garden made it.

Checks: unit checks on the list and on a record of each outcome; the report's sums.

*As built (19 December 2026):* `src/signin-reasons.mjs` holds the list (`REASONS`, each with its words) and `reasonFor`, which gives a finished try its reason from what the garden already says of it (state, outcome, why), so no caller had to change: every row of the sign-in log has one, in the ring and the file. Beside the plan's, the list has `renewed`, `demo`, `no-clone`, `nothing-behind-a-check`, `needs-copy`, `sent-away` (sent to a page that isn't a sign-in), `same-as-visitor`, `app-error`, `none-saved`, `no-page`, `no-sign-in`, `no-form` (the corpus's person found no form), `no-stand-in`, `someone-else` and `off`. In the corpus's record each app that stopped, each user and each try has a `reason`, and a user that didn't get in its words in `why`: the pages it missed first, then its demo login's answer, then its last try's. A user that opened none of its pages is `none` (the report says so of older records too). Each write a backend heard is kept as its method and path, and whether a browser or the app's server sent it (`sent.written`, from the request's own headers). The report groups by reason, `other` first, with the words each came with. Nothing new is shown in the garden: the reason is in the file for a program; the lunox tab shows the outcome and why, as before, with the new `signed out` and the new page whys in [Words people see](../words.md).

### E2. A score kept from run to run

- `npm run corpus -- report` adds a table by cell: users that got in, by way, and the aim above.
- A tracked `test/corpus/score.json` keeps the last accepted numbers by cell and by reason, with no app id, name or page. `report --check` fails when a cell got fewer users in than its score, when a control got in, or when a run is missing a cell the score has. `report --accept` writes the new numbers, and is run only in a commit that says why they changed.
- `open` and `signin` take `--cell <stack>:<library>` (for example `next:authjs`) and `--reason <reason>`, to run again only the apps a fix is for. A fix's commit names the cells it ran.

The loop for every fix, as in [The report](#the-report-and-learning-from-it): the reason ranked highest, a small app that shows it, the fix, its cells run again, `--check`, `--accept`.

*As built (19 December 2026):* `test/corpus/score.mjs`. The score has, by cell, the apps, users, users that got in and by which way, and by reason how often; how many apps didn't start, install or finish, and how many controls got in. `report` prints a table by cell beside the score and the aim above (a share of the cell's users, rounded up), and the apps that stopped against the aim of 2. A run of some apps alone (ids, `--cell`, `--reason`) writes what it was asked for in `asked.json`: `--check` then doesn't count the cells it left out as missing, and `--accept` refuses it. `--reason` reads each app's newest record over every run kept, and matches an app's, a user's or a try's reason. The first score is the first run's tier 1 (23 apps), read again by E1's rules: it was taken before A to D were merged into the corpus's runs, so the first full run after E's parts are merged replaces it, with its note in `docs/runs/`.

### E3. Honest about a sign-in that ended

In the first run every app that signed in still got in after its session ran out and after the person signed out, and never said so. Find which first, and write it in the commit:

1. whether the Supabase stand-in (`test/corpus/backends/`) enforces a token's expiry and ends a session on sign-out; if not, it is fixed there, since it must behave as Supabase does;
2. whether the app's own Supabase client renewed the session from its refresh token, which is right and is then recorded as `renewed`, not as `in` after `ran-out`;
3. whether the garden counts a saved sign-in as in without opening a page it guards; that is a fault in the garden, fixed in `src/`, and a small app in `test/apps/` shows it.

Done when the two tries in tier 2 give `ran-out` or `renewed`, and `signed-out`, on every app that signs in.

*As built (19 December 2026):* found by running tier 2 again on two Vite × Supabase apps with what the stand-in heard and the garden's pictures kept at each step.

- **The stand-in was right** on both counts, as Supabase is: a token past its time is turned away (`/auth/v1/user` and rows), a sign-out ends the session (its refresh is refused and `/auth/v1/user` answers 403), and an access token still reads rows until it runs out. Nothing changed there.
- **The app's own client renewed nothing in the garden's browser**: the stand-in heard no refresh from it. The person's own page renewed theirs, as it should.
- **Ran out: the garden counted a page it never saw.** With the copy's token near its end, Supabase's client asks to renew it, the garden's browser drops that, and the client tries again for about 30 s while the app shows a spinner. The pictures took the spinner as the page (`captured`) and the journey stayed in. Now a signed-in page still waiting when it went quiet is watched 6 s more (`SESSION_WAIT_MS`, `stillWaiting` in `src/screen.mjs`); one still waiting is kept with `waiting`, drawn pending ("Was still loading") and is no page got into (`signinOf`, and the check `opensWith`, which answers "was still loading"). A journey that got in nowhere but showed a wait is `out`. On another app the page drew its whole frame while its client was still trying, and only then sent the browser to sign in: so a picture taken once its journey's browser dropped a renewal (`renewal`) is no page got into either, whatever it showed, the journey is `out`, and the log says `ran out`, "the app asked to renew its session", reason `ran-out`; the check answers the same ("its session ran out"). Such pictures are drawn pending ("Was still loading", "Its sign-in ran out") and taken again with a newer sign-in (`notInWith`).
- **Signed out: nothing told the garden.** The app never asks its server while the access token lasts, so a copy kept opening the pages for up to an hour after the person signed out, as it would on Supabase itself. The person's browser does know: the garden's page and the bubble now say, with an offer, when they held a sign-in at the last one and hold none now (`ended`), and `take` lets the copy go (`dropBorrowed`), logs `signed out` (reason `signed-out`) and has its pages taken again. A browser that never held it (another one opening the garden) says no such thing, and a sign-in made in the window is never let go so.
- The corpus's ran-out try gives three-minute tokens, longer than the 90 s before its end at which Supabase's client renews one, so the copy is taken while still good (with two-minute ones a take that waited its turn found it already due and was refused), and is looked at again once they are up. Its signed-out try offers the person's emptied browser with `ended`, as their page would. The users recorded are those once the saved sign-in got in, before these two tries end it.

Tier 2 run again on the six apps that sign in (five Vite × Supabase, one framework × Supabase rendered on its server): on all six the ran-out try gives `ran-out` and the signed-out try `signed-out`, and the person's fresh sign-in is kept after. The garden's browser renewed nothing on any; the app rendered on its server asked to renew the copy four times and was refused, the person's page having renewed it first (see [known issues](../known-issues.md)). One Vite app still fails its run on a write: it calls a Supabase function by POST on opening a page, to a hosted host the writes guard doesn't know (a known gap).

### E4. Starting more apps

From the first run's `no-start`, `no-install` and `timed-out`:

- run the package manager the app names in `packageManager`, through corepack, at that version; pass `npm_config_engine_strict=false` for pnpm's engine check, and record that it was passed;
- give the port as `PORT` and the host's own way (`next dev -p`, `vite --port`) only where the script runs that tool directly; never add an option to a script that runs something else;
- run a script that names a `.ts` file with `tsx`, from the corpus's own cache;
- warm a Next.js app before the clock: open its home page once, then start the 180 s for its users; record the warm-up time apart.

These are the corpus's own, in `test/corpus/`; whatever of them `vibegarden` itself needs to start a copy (`src/demo/copy.mjs`) is moved there with a unit check.

As built (19 December):

- **The manager the app names.** `namedManager` reads `packageManager` (the app's folder's, else the repository's); the install runs `corepack <manager>@<version>`, and the dev script is run by the same. Yarn 2 and on gets its own options (`--mode=skip-build`, the `node-modules` linker). The record keeps `install.version` and `install.corepack`.
- **pnpm's engine check.** `npm_config_engine_strict=false` alone didn't reach it: the app that didn't install turns it on in its `pnpm-workspace.yaml`, which wins over the environment. So pnpm also gets `--config.engine-strict=false`, and since a dev script's own `pnpm` calls (through `run-p`, which runs them by `npm_execpath`) read the workspace again, the clone's `engineStrict: true` is set to false for the run and put back (`relaxEngine`). Each is said in `install.passed`.
- **The port.** `devCommand` moved to `src/demo/copy.mjs`: the tool's own option only where the dev script runs Next, Vite or Create React App itself; any other script is run as it is, with `PORT` alone, and where it doesn't take `PORT` the address it prints is used (`announced`). Of the two that "refused an option", one did (`run-p`, given `--port`); the other was the app's own: a checker in its Vite config that crashes on the ESLint its lockfile installs, whatever the corpus passes. A server that stops by itself during a run is now `didn't start`, with its line (`it stopped: …`), where before it ran out of time.
- **`.ts` scripts.** A `dev` or `dev:…` script that runs `node <file>.ts` gets `NODE_OPTIONS=--import=<tsx's loader>`, tsx installed once in `out/corpus/cache/tools` (`runsTs`, `tsxLoader`).
- **Warm-up.** The deadline now starts once the app answers, where before the dev server's start counted against it. A Next.js app is then asked for its home page and each page with an address of its own that tier 0 read (12 at most), before the clock; `start.ms`, `start.warmMs` and `start.warmed` keep that apart. `warmUp` is in `src/demo/copy.mjs`, and `startCopy` asks a Next copy for its home page before its pictures, within the copy's 90 s.
- **A setting from a list.** `madeUp` gives a `…LOG_LEVEL` setting `info`, which the settings check of a Next.js × Clerk app took for real once its `--port` was no longer passed.

Unit checks: `test/corpus.test.mjs` (the manager, the engine check, `runsTs`, `announced`), `test/demo-login.test.mjs` (`devCommand`, `warmUp`, `madeUp`).

### E5. The garden inside the copy's dev server

The most frequent reason in the first run (5 apps) was that the demo login waited on what only the garden inside the app's dev server can answer: the `server` way, which `vibegarden init` sets up. A corpus app is a throwaway clone, so tier 1 runs `vibegarden init` in it before starting it (`--init`, on by default; `--no-init` measures without), and records which ways got in with it. The person's own app is never changed this way: for them, the ask where `needs-dev-server` is the reason says so and names `vibegarden init`, in [Words people see](../words.md).

As built (19 December):

- **In the clone.** `test/corpus/inside.mjs`: `initClone` copies this checkout into the clone's `node_modules/vibegarden` (its `files`, with its own packages linked: a link to the checkout itself is outside `node_modules`, so Next bundles it as the app's code and it fails), runs `init` there with nothing installed, no browser readied and nothing opened, records `init.changed` (or `init.said`, why it changed nothing: a Nuxt app, a pages-only Next app), and puts every file back afterwards.
- **The garden measured is the one inside the dev server**, read as the viewer reads it: its page for the tokens, its snapshots, `/vibegarden/mend/demo` to turn a ready demo login on (or ask for a copy), its pictures and sign-in log from its output folder in the dev server's own `HOME`, and the controls offered to `/vibegarden/signin/take`. Its browser is launched in the dev server, so the corpus's fence can't reach it: `test/corpus/fence.mjs`, preloaded there, gives every browser it launches a resolver that looks up no name but this machine's. A Vite app is given the local backend's address for Supabase there, not the made-up one on `supabase.co`, which that browser can no longer reach. The ways that got in are in each user's `way` (`server` among them), as before.
- **The same page limit as the corpus's own gardens.** The garden inside takes 12 pages a journey from `VIBEGARDEN_PICTURE_LIMIT`, which the corpus puts in the dev server's environment (`insideEnv`): it had none, and two apps ran out of time picturing every page.
- **A demo login still `trying` once its journey's pictures ended is idle**, not work under way: the first runs waited for it until the deadline.
- **The person's own app.** `planStandIn` says `inside` where a garden beside a Vite or Next.js app whose server draws its pages could only be answered from inside its dev server; a demo login that then got into none of a journey's pages is marked `role.demo.init`, and its ask reads "A demo login couldn’t get into Member’s pages from beside your app. Run vibegarden init in your app’s folder to put the garden in your app, where it can try again." ([Words people see](../words.md)). Nothing else changes for them.
- **Found on the way:** `withVibegarden` gave Next 15.6 (its canaries before 16) Next 15's Turbopack rules, which it refuses ("rule.loaders is not iterable"): 15.6 now gets 16's's. One rule (`nextLikeSixteen` in `src/util.mjs`) says which Next is like 16 for both that and E6's `--webpack` for a copy, which also still reads the option off an earlier canary's command line.
- **Reasons.** A server that stopped by itself is `didn't start`, so its reason is `no-start`; a clone init couldn't set up has `init.reason`, `no-init`, which `--reason no-init` finds.

### E6. Sessions the copy can sign itself

A copy runs on made-up settings, so the copy chose every secret the app signs its sessions with. Where the app keeps its session in a signed or sealed cookie rather than a database, the copy makes that cookie for each made-up person, with the secret it gave the app:

- Auth.js and NextAuth with JWT sessions (the default without an adapter): the session cookie sealed as the library seals it, with the copy's `AUTH_SECRET` or `NEXTAUTH_SECRET` and the cookie's name as salt; checked against the library's own `decode` in a unit check;
- iron-session and a plain JWT cookie (`jsonwebtoken` or `jose`, HS256) where the code names the secret's variable and the cookie;
- express-session and similar where the store is the copy's database (D2).

Clerk checks a session against its own service, so made-up keys can't pass. In a copy only, its server helpers (`auth()`, `currentUser()`, `clerkMiddleware`) resolve to a stand-in that answers with the made-up person, as the `inside` and `hook` ways do in the browser. Its pages are sketches, and the words say the sign-in is stood in for.

Each is a new demo way named in [the demo login spec](2026-12-17-demo-login-design.md) with a `Since then:` line, with a small app in `test/demo/apps.mjs`, and its cells run again.

*As built (19 December 2026):* most of it was there already and worked: a copy already sealed Auth.js 5's and NextAuth 4's JWT session (checked now against `@auth/core`'s own `decode` and next-auth 4's), signed a jose or jsonwebtoken token under the cookie the code reads, and, for Clerk, made a key pair of its own, gave the public half to the app as `CLERK_JWT_KEY`, signed `__session` with the other and answered Clerk's API (`CLERK_API_URL`) itself. Run as a copy is run, on small Next.js 15 apps (`node test/demo/sessions.mjs`), Auth.js 5 and NextAuth 4 with no adapter, a jose token and Clerk 6 each sent a visitor to sign in and opened the dashboard for Member. So what kept the corpus's apps shut was elsewhere, and this part fixed what probing each copy found:

- **iron-session**, new (`src/demo/sealed.mjs`): the cookie its options name (`cookieName`, a string or a constant), sealed as iron-session 7 to 9 seal it (`Fe26.2`, version 2, no time of ending) with the copy's secret, holding the made-up person under the names apps read (`sessionPayload`: the person, `user`, `userId`, `isLoggedIn`, an end far off). Checked against iron-session's own `unsealData`.
- **Secrets by what the code does, not by their names**: every setting the code signs or checks a session with (`new TextEncoder().encode(process.env.X)`, `jwt.verify(t, process.env.X)`, `createSecretKey`, `password:` or `secret:` from a setting) is given the copy's secret, whatever it is called. A secret written in the code is left alone: it may be the app's real one, and a copy signs only with secrets it chose. Auth.js's session cookie under the app's own name (`cookies.sessionToken.name`, its salt from 5).
- **Clerk: its real library, not a stand-in of its helpers.** Decided over the module alias the plan named: the copy's own key already lets `clerkMiddleware`, `auth()` and `currentUser()` run unchanged, which is truer to the app and needs nothing kept in step with Clerk's exports. What was missing was a key for its pages where the app commits none (a clone has none): Clerk refuses to start without one, so the copy makes one up naming `clerk.example.test` (`CLERK_KEY`, which the corpus shares). The pages stay sketches, said as any demo login's; the Dev panel's copy step names what was made up (next point).
- **The Dev panel says which sessions a copy made** (`furnish(…).sessions`: "Auth.js’s sealed token", "iron-session’s sealed cookie", "Clerk’s token, signed with a key of the copy’s own" and the rest, [Words](../words.md)).
- **Neon's serverless driver** (`src/demo/neon.mjs`), not in the plan: three of the twelve Auth.js, Better Auth and Clerk apps reach Postgres through it, over HTTP or a WebSocket, which the copy's PGlite on a port never answers. Where the app depends on it, the copy's database also answers an endpoint of its own (`serveNeon`: values as the text Postgres sends), and the copy's `node_modules/@neondatabase/serverless`, a link to the app's, is replaced by a package of the same names (`neon`, `Pool`, `Client`, `neonConfig`, `types`) that sends each query there with `fetch`, so it runs on the edge (Auth.js middleware) too. Only a folder of the copy's own is written to, never through a link. This is the module alias the plan had for Clerk, used where it was needed.
- **Starting more copies**: the server is also found in a `dev:*` script that `dev` runs (`run-p dev:*`), and Next is given `--webpack` wherever the installed Next offers it (a 15.6 canary already served with Turbopack, which refuses linked packages).
- **express-session**: not done. What its store holds is the app's own shape of a session (Passport's `passport.user` or a key of the app's), and its table is usually made by the store as it starts, so a row can't be read off the code cheaply. Listed in [known issues](../known-issues.md).

Checked by `test/copy-sessions.test.mjs` (in `npm run test:unit`; `@auth/core` and `iron-session` are devDependencies for it) and `node test/demo/sessions.mjs` (five small Next.js 15 apps, in a sibling of `test/demo/database.mjs` rather than `test/demo/apps.mjs`, whose apps are Vite pages served in the test's own process with no server to check a cookie). Three of them, with secrets named so only reading the code finds them and Auth.js under a cookie name of its own, fail without this part.

Measured by starting each corpus app's copy as the garden does and asking for its pages with each user's cookies (probes, not corpus rows): a Next.js 16 × Clerk × Drizzle app, member and owner open the dashboard and profile (the copy didn't start before: its server is in `dev:next`); a Next.js 15 canary app with its own jose session on Drizzle, member and owner open the dashboard pages (it didn't start: Turbopack); a Next.js 14 × Auth.js 5 app with Drizzle's adapter on Neon's HTTP driver, member opens the dashboard and billing (sent to sign in before: the session row was unreachable); a Next.js 16 × Better Auth app on Neon's WebSocket driver, every user is signed in and sent on to set up an organization, the rows a membership stands on not being made (an error page before). A Better Auth client whose sign-in server is in another repository still gets nobody in.

The corpus, tier 1 on those 12 apps ([run](../runs/2026-12-19-copy-sessions.md), on a machine loaded about ten times over by other runs): 1 user of 12 in before E6 (D2 alone gained none there), 1 after at 180 s, 3 with a 480 s deadline and the warm-up below: the own-session app's member by a copy, 4 of 4 pages; an Auth.js app's member, 1 of 29 pages, in the browser. Its "done when" is met by the probes above for Auth.js and Clerk, and not for Better Auth, and not in the corpus for any of the three: there the Clerk app's own dev server didn't start for Visitor (E4), the Auth.js app on Neon signs its member in and then shows a blank dashboard in the garden's browser, and the Better Auth app's Visitor got an error on every page, so no copy was asked for. The load also showed that a copy's pages, compiled by Next on first visit, outlast a picture's 15 s: the garden now asks the copy for each of a journey's pages once, as that journey, before picturing them (`warmCopy` in `src/garden.mjs`, a minute and a half at most).

### E7. Learning from the person's own runs

- **Last time's way first.** The way that last got each user in is kept beside the sign-ins in the output folder, and tried first next time, before the order in [the lunox tab](2026-12-17-lunox-tab-design.md#5-getting-in). It changes the order, never what counts as in.
- **What the logs say.** `npm run signin-report -- [out…]` reads the sign-in logs of the given output folders and prints, by way and by stack, how often each got in, its reasons and its median time. It prints no path, account or page. It is a development script, not a CLI command.

As built (19 December 2026):

- The garden walks an order of its own only for a demo login's ways (`waysOf`), so that is what is remembered: the way that last opened each user's pages, in `<out>/signin/ways.json` beside the sign-in log (0600, folder 0700; the Dev panel's auth and all remove it), never in the app's folder. The pictures' probe tries it alone first (`probeWays` in `src/signin-ways.mjs`); if it still opens every page probed, the others aren't tried, and if not, it is forgotten and the usual order is walked from its start, deciding exactly as if nothing were remembered. Each way is judged as before, and its pages stay sketches. A real sign-in has no order of the garden's to change: a saved one is always used and is itself the copy of the way that got in, this browser's waits for the page or the bubble to hand it over, and the window for the person; so nothing of it is kept. A copy of the app's lane keeps its own short order and no memory.
- `npm run signin-report -- [out…]` (`scripts/signin-report.mjs`) reads every `~/.vibegarden/<name>` with no folder given. A row's reason is its `reason` where it has one from E1's list (`REASON_NAMES` in `src/signin-reasons.mjs`, where a dev sign-in's door that left nothing for the app is `no-session-here`), else its `outcome` as one of a fixed list (with the user or the page counts some of them name left out), else `other`; the stack is the profile's framework and sign-in library by the profile's own names alone. A demo login's opened pages are counted apart and never as in. A row repeated for the same answer counts the tries since the one before it.
- The corpus's gardens are given no memory (`NO_LAST_WAYS`), each in a fresh output folder, so a run is never steered by the one before.
- Run on the person's machine on 19 December, it found no sign-in log under the home folder, so there are no counts by way yet.

### E8. A list that stands for the apps people make

The list grows from 26 to about 60 apps, weighted to what app builders and coding agents make: Vite × Supabase, Next.js × Supabase, Next.js × Clerk, Firebase, Next.js × Auth.js, Better Auth. Candidates come from `npm run corpus -- find`, are read, and added to the untracked list by hand or by the agent doing E, with `expect` left unset. The first run on it is the new score.

*As built (19 December 2026):* 61 apps, 35 added: Vite × Supabase 7, Next.js × Supabase 7, Next.js × Clerk 6, Firebase 4, Next.js × Auth.js 4, Better Auth 4, from `find` (now only a `package.json` itself, from 100 hits) and GitHub's repository search, each pinned, with `expect` unset. Tier 2 on the 25 Supabase apps, tier 1 on the rest. Its run is the score: 14 apps stopped and no cell meets its aim but Next.js × its own session ([the run](../runs/2026-12-19-sign-in-corpus-loop.md)). The garden inside a Next.js dev server that the app's middleware answers first stopped 11 of the 14.

### Order for E

| | Part | Done when |
|---|---|---|
| 1 | E1, E3 | every outcome has a reason on the list; the two tries after a sign-in ended give `ran-out`, `renewed` or `signed-out` |
| 2 | E2 | `report --check` and `--accept`; a first score, taken with A to D merged, in `docs/runs/` |
| 3 | E4, E5 | `no-start`, `no-install` and `timed-out` at 2 apps at most; the `needs-dev-server` apps run again with `--init` |
| 4 | E6 | at least one Auth.js, one Better Auth and one Clerk app has a user in, in a copy |
| 5 | E7, E8 | a report from the lab's logs, by way, with nothing that names it; the list at about 60 and its first run |

After each step the full corpus runs once, the score is accepted or the drop explained, and a note goes in `docs/runs/`, by stack and count alone.

## F. A sign-in that gets in almost every time

Added 19 December 2026, after [the 61-app run](../runs/2026-12-19-sign-in-corpus-loop.md). E made the loop and its score; F works down what that score says, toward two aims:

- **The person signed in once:** 95 in 100 users stay in across restarts of the garden and sessions that run out.
- **Nobody signed in:** 8 in 10 users get in on the four main stacks (Vite × Supabase, Next.js × Supabase, Next.js × Auth.js, Next.js × Better Auth), by a copy or a demo login said as such, and at most 2 of the 61 apps don't start.

Apps that sign in only through Google, GitHub or another provider, Clerk's hosted sign-in, and a hosted Supabase stay with "the person signs in once, and it holds": F measures that they hold, not that they get in alone.

One branch, one draft pull request; each phase a sub-branch built by its own session and merged in. Phases 1 and 2 first, then the whole corpus and its score; phases 3, 4 and 5 then in parallel, then the whole corpus again. Each run's note says which cells moved.

Decided, 19 December 2026, by the person:

1. **`/vibegarden` gets in ahead of a Next.js app's middleware through the dev config alone.** `withVibegarden` answers it in the dev server's process before Next routes the request. The app's middleware is never edited, and what `init` may change ([AGENTS.md](../../AGENTS.md)) stays as it is. Where it still doesn't answer, the garden runs beside the app.
2. **F is done when its five phases are built and measured**, the corpus run after phases 1 and 2 and after 3 to 5, its score accepted or its drop explained. An aim not met is said, with why, in the run's note; it doesn't hold the branch.
3. **The Firebase Auth emulator comes from the corpus's own cache** (`out/corpus/cache/tools`, as tsx does), never from `package.json`.

### F1. Start every app

From the run: 14 apps stopped, 11 of them Next.js apps whose garden inside the dev server didn't answer.

- **Ahead of the middleware.** `withVibegarden` (the Next host, `src/host/next.mjs` and `next-config.cjs`) answers `/vibegarden` and what is under it in the dev server's own process, before Next's router, so neither the app's middleware nor a locale prefix nor an error in a page behind it sees the request. Only in development, only from this machine, as the route answers now.
- **Else beside.** Where the garden inside still doesn't answer (the corpus asks it within a deadline), the corpus and the person's own `vibegarden` run the garden beside the app, and say so.
- **`prisma generate`** after an install with no scripts, where the app has a Prisma schema, from its own packages: Prisma's client is otherwise missing and the app stops on its first query.
- **A database for a dev script that starts its own** (a `docker compose up`, `supabase start` or a local Postgres in the script): the corpus gives the app the copy's kind of database (D2's) on a local port, and runs the rest of the script.
- Target: at most 3 of 61 apps don't start.

*As built (19 December 2026):*

- **Ahead of the middleware.** `withVibegarden` installs `answerAhead` (`src/host/ahead.mjs`) before anything else it does in `next dev`: it wraps `emit` on Node's `http.Server` and `https.Server`, so a `request` event whose path is `/vibegarden` or under it is handed to `answerNode` (`src/host/next.mjs`), the route's own host on `globalThis` calling `handleNode`, and Next's router never hears it. That covers everything the garden serves there (its page, the event stream, status, the bubble, mend, take, seen, its pictures) with the socket's own address for the loopback check, and nothing else: a websocket upgrade (Next's HMR) is another event, the app's own pages go on to Next with its middleware, `NODE_ENV` other than `development` lets the route answer as before, and the garden's own servers in the same process (the frame proxy) are marked (`ownServer`) and skipped. It is installed once a process (Next loads its config more than once) and before the stand-in's own wrapper (`watchRequests`), which so goes round it and takes its cookie off first. The route init writes stays, for an app whose config init couldn't go round. Checked by `test/ahead.test.mjs` on servers of a class of its own, and by `node test/next-ahead.mjs` on a real app `init` set up, whose middleware (Next 16: proxy) sends everything to `/login`: on Next 14, 15 with webpack and with Turbopack, and 16 (Turbopack), the garden's page, status, bubble, stream and a missing file answer from the garden, another Host is refused, the app's home still goes to `/login`, and HMR's websocket still upgrades (Next 16 moved it to `/_next/hmr`); with `answerAhead` taken out, the same check fails on 15 and 16 (Next sends `/vibegarden/` to `/vibegarden`, then the middleware to `/login`).
- **Else beside.** The corpus: where the app starts and the garden inside doesn't answer within its two minutes, `tryInside` says so (`noGarden`), the clone is put back and the app is run again with the garden beside it, the record keeping why (`init.fallback`) and the report counting such apps. The person's own run already went beside when the app's server didn't answer at `/vibegarden` (`servesGarden`); it now says so first where init set the app up (`setUpInside`: the Next route or the Vite plugin in its config): "Your app’s dev server didn’t answer at /vibegarden, so the garden runs beside your app instead." ([Words people see](../words.md)).
- **`prisma generate`** (`prismaGenerate` in `test/corpus/fetch.mjs`): on every open, in each package of the clone with a `.prisma` file (the app's, a workspace's `packages/db`), by the nearest `node_modules/.bin/prisma`, with each setting its datasource names given an address of its kind that nothing answers; the schema where Prisma's own rules find it, else the file found. Recorded as `install.prisma`. A copy (`src/demo/copy.mjs`) installs nothing (it runs on the person's own packages), so it has nothing to add.
- **A database for a dev script that starts its own** (`test/corpus/database.mjs`): `withoutDatabase` reads the dev script, and the scripts it runs by name, for `docker compose up`, `supabase start`, `pglite-server`, `pg_ctl … start`, `postgres -D`, `prisma dev` and `turso dev`, beside the rest (`run-p`, `npm-run-all`, `concurrently`, a glob such as `dev:*` read against the scripts) or before it (`&&`, `;`), and gives the script without that part; `databaseFor` makes D2's database (`makeDatabase`: PGlite on a free port, tables from the app's migrations or its ORM's push) and its settings, which go over the made-up ones, and `devServer` runs the rest by the shell with the packages' commands on `PATH` (`script`). Of the 61 apps one dev script starts its own database (a Next.js × Clerk app with Drizzle, a PGlite server beside `next dev` by `run-p`). Recorded as `start.database`.
- **A native package left out** ("Cannot find native binding", a Vite 8 × Firebase app): the lockfile had been made on Linux and named only Linux's builds of the bundler's native packages, so npm installed none for this machine. After an install (and on one kept from an earlier run), `nativeMissing` lists the optional dependencies of the packages at the top of `node_modules` named for this machine (`darwin-arm64`; on Linux glibc's, not musl's) that aren't found from that package, and `addNative` installs them alone in a folder of the cache and copies them in, so nothing else of the install changes (`install.native`).
- **Measured** on the 14 apps that stopped in the 61-app run (`open --lean`, init on): the garden inside answered on all 11 Next.js apps, and none fell back to beside. 9 started and finished (Next.js × Clerk 4, × Better Auth 2, × Auth.js 1; the Vite × Firebase app whose native package was missing, now with its demo login's sketches; and the app whose dev script starts its own database, on PGlite in its place). 1 still doesn't start: a Vite × Firebase app whose own checker crashes on the ESLint its lockfile installs. 4 run out of time with the garden inside answering, at the 180 s deadline, run one at a time: a Next.js 15 × Firebase app still picturing its journeys, two Next.js 16 × Better Auth apps whose demo logins were still making a private copy or trying by the server, and a React Router 7 app with its own token whose visitor pictures all failed and whose last never ended ([known issues](../known-issues.md)). So 5 of these 14 still stop, against 14, and 1 doesn't start; the aim of 3 at most across 61 is met for starting and not for finishing in time. The machine was loaded throughout (load average 15 to 200, with another session's corpus beside it): on the first try 6 of the Next.js apps' dev servers didn't answer their home page within 120 s, and each started on the second.
- **Found on the way:** Next's `.next` folder from an earlier run, which `git clean` leaves, holds Turbopack's cache under the path that run found the clone at (another checkout's `out/corpus`), and the dev server then fails on the app's instrumentation file. The corpus removes it before each open.

### F2. Hold, safely

From the run: on a Next.js × Supabase app the app's server renewed the copy from the person's refresh token, and on another it used that token up before the person's page could.

- **No refresh token in any copy.** `take` keeps the access token and drops the refresh token from every copy it saves, in storage, in cookies (Supabase's split and base64 cookies too) and in IndexedDB, before it is saved or handed to any browser. A copy then can only run out, never be renewed by anything but the person's own browser.
- **Renewed through the person's open page.** When the person's page (the garden's own at the app's address, or the bubble on the app's pages) holds a newer session than the copy, it hands it over as it already hands over a first one, and before the copy's runs out where a page is open. With no page open the copy runs out and is said so, as now.
- **The app's own Supabase host guarded.** The writes guard (`src/guard.mjs`) treats the Supabase host the app's code names as the app's own, as `writeHosts` would, with no setting.
- **Measured over hours.** A tier 2 try that holds a sign-in for several hours with tokens that run out every few minutes, the person's page open part of the time: every page opened with a live copy, every one opened after it ran out said so, a signed-out copy let go, and the person's own sign-in never refused.

*As built (19 December 2026):* `src/no-refresh.mjs`. `withoutRefresh` empties a refresh token (`refresh_token`, `refreshToken`, `provider_refresh_token`, at any depth up to six) rather than deleting its key, since Supabase's client takes a session with no such key for none at all; it reads JSON in storage, in a cookie whole, URI encoded or `base64-` prefixed, Supabase's split `.0`/`.1` cookies put together and split again at its own 3180 characters, the older array cookie, and IndexedDB records (Firebase's `stsTokenManager`); a key or cookie named for a refresh token alone goes. An opaque session cookie (Auth.js, Better Auth) is the session itself: kept, and it can't be renewed by anyone but its server. It runs in `borrowedState`, so every copy `take` saves, and so every browser it is handed to, holds none; nothing in the viewer strips anything. A sign-in made in the window, a dev sign-in and a demo login keep theirs: they are the garden's own, not a copy of the person's. A copy can then only run out: `copyEnds` reads its end (`expires_at`, `expirationTime` or `expiresAt` beside an access token, else a JWT's `exp`), and once it is within `DUE_MS` (90 s, Supabase's own margin) `take` answers ran out without opening a browser and logs "ran out" for a journey that wants it, the pictures mark what they take `expired` (counted as not in, said "its session ran out"), and a garden starting again doesn't call a due copy "never held a sign-in". `take` keeps the newest: an older copy of the same session (`sameSession`: the same `sub` and `session_id` in its access token) is answered as already held, and a newer one is saved with no browser check, as the person's page renewed it. The garden's page (`borrowTick` in `borrow.js`) looks every 3 s and the bubble on its interval, visible or not, at what the app keeps here, readable cookie values included, and hands over any change; the garden's page opens the app out of sight 88 s before this browser's own session ends (three times at most for each end, 30 s apart), so the app renews it then. A library renews only within its margin, so the person's own session is renewed only once the copy is due too, never before: a journey whose copy is due and not yet ended waits up to 30 s for a newer one before taking its pages (`DUE_WAIT_MS` in `src/pictures.mjs`), found when the hold's checks landed in that gap. The writes guard covers the app's own Supabase with no setting (`guardOf`): any `<20 letters>.supabase.co`/`.in` address, and the hosts `readSupabaseHosts` finds in its `.env` files (never an example's) or code where its packages name `@supabase/`; a renewal there goes through for the garden's own sign-ins, and a copy's is dropped by `dropRenewals` as before. Corpus: `--hold <duration>` (`test/corpus/hold.mjs`) holds one sign-in in one garden for that long, with tokens of a few minutes, the person's page open, closed, open again, the garden started again while it is closed and a sign-out and in, a check every hundredth of the hold; its record is `hold` and its summary "users stayed in N of M checks" (since F7, a check within 30 s of the person signing in, a page opening or the garden starting again is said and not counted: the garden is still hearing of it). The Supabase stand-in now renews as Supabase does: the same session across a refresh, a token's reuse allowed for 10 s and a later one ending the session.

Measured on five Supabase apps (two Vite, three Next.js), tier 2 before and after, on a machine shared with other runs. Next.js × Supabase, where the app's server renewed the copy from the person's refresh token before (6 renewals; on another app 7, and the person's fresh sign-in was then refused): renewed by the app's server 0 times, said to have run out, the fresh sign-in kept. Vite × Supabase, and the other Next.js app: as before, every try right. One Next.js app couldn't be measured: its sign-in form wasn't found before or after, then its dev server didn't answer within 120 s (it got in on an earlier, quieter run). A Next.js app's tries failed once under load and all passed run again, and a Vite app's run stopped once on an unrelated error (fixed: a demo hook's answer read after its browser closed). A 10-minute hold (`--hold 10m`, tokens of 150 s, a check a minute), on one app of each: Vite × Supabase stayed in 8 of 8 checks, said it ran out 3 of 3, let go once signed out 2 of 2; Next.js × Supabase stayed in 6 of 7, 4 of 4, 2 of 2. Neither refused the person's sign-in, and neither renewed anything with a copy. The one miss was a check whose pages were taken just as the copy fell due: with tokens of 150 s the 90 s margin is most of a token's life, with Supabase's hour it is 2 %. The several-hour hold is still to run.

### F3. The person's session where the app reads it

For server-session apps (Next.js with Supabase, Auth.js, Better Auth, the app's own cookies), the garden inside the dev server is on the app's own origin. Find what it can already get of the person's session there (the cookies the person's browser sends with the garden's own page and the bubble's requests, HttpOnly included), write it down, then close the gap so a copy of those cookies is taken with no click, under the same checks (A1 to A3, whose it is).

*As built (19 December 2026):* found first, on four small Next.js 15 apps with the garden inside the dev server (`node test/demo/inside-sessions.mjs`: Supabase SSR, Auth.js 5 with credentials and a JWT session, Better Auth with email and password, iron-session 8), the person signed in in a Playwright context by a `fetch` and `router.push`, so nothing loaded again, then signed out the same way. Every request the person's browser sends the garden at the app's address (the bubble's `bubble.js`, its `status.json`, its take, and the garden's own page) carries every cookie the app set, HttpOnly ones included, and `take` already saved them all, those the page's script didn't say it reads marked HttpOnly. What was missing was knowing when: the bubble offers only as a page of the app loads, and its script sees no HttpOnly cookie change. Before, on the branch's base: iron-session and Better Auth were taken only once a page of the app loaded again, and their copies stayed after the person signed out, reload or not; Auth.js wasn't taken at all, as the one offer that page load made ran out under the machine's load and nothing offered it again; Supabase SSR, whose cookie a script reads, was taken 5 s after signing in and let go 3 s after signing out.

Built: the garden inside the dev server hears the Cookie header of the requests the person's browser sends it on the app's own origin (`heard` in `src/host/take.mjs`, called from `src/host/core.mjs`): the garden's page, its event stream, the bubble's `status.json`, and a ping both send to `/vibegarden/signin/heard` with the take token (the garden's page each 3 s while it borrows; the bubble a second after the page's own requests to the app, seen by a `PerformanceObserver`, so a sign-in by `fetch` is heard). Only a request with `sec-fetch-site` `same-origin` or `none` (a browser's, never Node's or another site's) on the app's own address counts, so a garden beside the app, a proxy's, the matrix's and the corpus's tier 2 hear nothing; `bubble.js` doesn't count, as the garden's own browsers ask for it. A print of the cookies a sign-in may be in (named for a session, or never said to be readable by the page) is kept; when it changes and no page offers within 3 s (`HEARD_SETTLE_MS`), the garden offers it as the page would, through the same `take`: A1 to A3, whose it is, the deadline, the refused memory, F2's refresh tokens taken out, `VIBEGARDEN_BORROW=0`, never in a builder's preview. A busy or late check is heard again on the next request. A page's own offer within the 3 s wins and its readable names fix the HttpOnly marks. A copy whose session is in its storage (Supabase's, Firebase's) is left to the page. Signed out: a cookie of the copy that was HttpOnly or named for a session is no longer sent, with none of its name (or a chunk of it, `.0`, `.1`) set in its place, and what is sent now opens none of the pages; then the copy goes and the log says "signed out", as E3's does. Auth.js sets new callback and CSRF cookies as it signs out, which a first rule (no session-named cookie changed) missed. Cookies are read by name and value only for the take; the log names nothing new, and nothing is sent to a page. Nothing new is shown: the words are the take's own.

After: iron-session, Auth.js and Better Auth were each taken with no click about 8 s after signing in, from the requests' cookies, HttpOnly kept, the dashboard captured for Member, and let go 5, 19 and 7 s after signing out; Supabase SSR as before (6 s by its page, 9 s to let go). Checked by `test/heard.test.mjs` (parsing, who counts, the print, sign-out by stem, and the host's offer: settled, cancelled by the page, busy, borrowing off) and a host test with one server serving both. The sign-in matrix, which runs the garden beside its apps and so checks only what changed in `take`, kept its 11 cells of cookie sessions (Supabase SSR, Auth.js, Better Auth, Clerk, an own cookie readable or HttpOnly behind each gate) `in`, and its 7 controls on them `refused`. Not done: a garden beside the app (`vibegarden` alone, the proxy) still sees no HttpOnly change, and the garden hears one browser at a time ([known issue](../known-issues.md)).

### F4. Copies where nobody signed in

- **Neon's serverless driver** pointed at the copy's local database wherever the app reaches it (E6 built it for the copy; the corpus's apps on it still stopped).
- **The rows a signed-in page needs**, such as an organisation and the person's membership in it, from the app's seed script where it has one (run in the copy, against the copy's database), else from its schema: a table that refers to the person's table and one other is filled with one row joining the person to a row made in that other.
- **A Better Auth server in another repository** stood in for in the copy: the client's base address answered by the copy with the made-up person's session, as Clerk's API is.

*As built (19 December 2026):*

- **Neon.** The stand-in for Neon's driver was right: the two tier-1 Next.js × Auth.js apps on it stopped for other reasons, read from their code and records. One checks its settings with `@t3-oss/env` and needs a public payment key that isn't empty, which the copy gave as `""`, so every page was a 500: a public setting that the code's schema requires (`NAME: z.…` on its line with no `optional`, `default` and the like, `settingsOf`'s `required`) is now given a made-up value, and a publishable payment key one shaped like Stripe's test keys. The other's dashboard asks a payment service's API as it opens, with the copy's made-up key, and shows the error (a known issue, not the copy's to fix). The stand-in is now put in by `makeDatabase` itself, only for a copy (`copy: true`), so a Better Auth app that loads the driver through Drizzle's `neon-serverless` gets it too. Small apps: `authjs-neon-http` and `better-auth-neon-org` in `node test/demo/database.mjs`.
- **Rows a signed-in page needs.** `src/demo/database.mjs` reads foreign keys off the tables the database ends with (Postgres' `pg_constraint`, SQLite's `foreign_key_list`). A membership (`membershipsOf`) is a table with one key to the person's table, exactly one to a table of groups and no other required key; a group is a table named for organisations, teams, workspaces, tenants and the like, or for projects, boards, clubs and the like only where the joining table is named for members. Each made-up person joins one group: its first row where the database has one (a seed's), else one made with made-up values, its own required keys filled in the same way two levels deep. A session's or a person's `active_<group>_id` (or `current_`, `selected_`, `default_`, `last_`) is set to it. A seed (`seedOf`) is the app's `db:seed`/`seed` script or Prisma's seed, run in the copy against its own database, with the copy's settings, `npm_config_offline` and 45 seconds, before the people are made; not one that names Docker, Supabase, `psql`, a request, or writes a database address in its code. Kept narrow on purpose: a table that joins two groups, or a group named otherwise, gets nothing, so a page wanting it still sends the person on. The Dev panel says the seed it ran and the groups it joined. Found on a corpus app: where at least half the tables share a prefix that a table of people has before its name (Drizzle's `pgTableCreator`: `app_user`, `app_session`), every rule reads the names without it (`unprefixed`), else the session table went unfound and the member was sent to sign in. Unit checks in `test/copy-database.test.mjs` on Drizzle's SQL, plain SQL on SQLite, an existing row reused and the seed.
- **Better Auth elsewhere.** `src/demo/better-auth.mjs`: an app with `better-auth` and no `betterAuth(` of its own, whose `createAuthClient` base address, or a request to `get-session`, is read from a setting, gets that setting pointed at the copy's own answering server (`answering` in `src/demo/copy.mjs`, also on `::1`), which answers `get-session` with the made-up person's session and user (or `null`), `sign-out`, and the organisations as for Clerk, with CORS for this machine's origins. Its cookie (`better-auth.session_token`, or the code's `cookiePrefix`) is a token signed with the copy's secret, so `getSessionCookie` in a middleware sees one. A copy is now offered to an app with Better Auth and no database package. The app's other requests to that server (its data) aren't answered. Small app: `better-auth-elsewhere`.
- **Next.js × Auth.js at 0 of 7.** Besides the two above: three on Prisma had a 500 for want of `prisma generate` (F1 fixed it), one is a pages-only app `init` can't enter, and two keep their session in a JWT with nothing behind a check, so no copy was asked for. None of those is a copy's fault.
- **Measured** on tier 1's 16 Next.js × Auth.js, Better Auth and own-session apps, `open --lean`, at a load of 20 to 40 with two other phases measuring beside it. Users in, before (`f12-full`, with F1, F2, F3 and F6, also under load) → after: Next.js × Auth.js 1 of 8 → 0 of 7; Next.js × Better Auth 3 of 11 → 0 of 9 (1 of 9 with the prefixed app run again, below); framework × Better Auth 0 of 1 → 0 of 1; Next.js × own session 0 of 1 → 1 of 1. The users the run counted differ (a user a garden never reached isn't counted), and most that weren't in ended at the 180 s deadline "waiting for the app and its pictures" or while "a private copy of the app is running to make it", before any copy was judged; an app's way in also varied from one run to the next. So the copies were checked apart from the garden, each started by `startCopy` as the garden starts one, on the corpus's own clones: a Next.js 16 app with Auth.js on Neon's HTTP driver now shows the member signed in (before, every page was a 500); a Next.js 16 app with Better Auth's organizations on Neon's WebSocket driver opens its dashboard for Member, a member of one organization and one team (before, sent to make one); a Next.js app with Better Auth and Drizzle tables under a prefix opens its account page (before, sent to sign in: the prefix fix above); and the Better Auth client whose server is elsewhere lets Member past its middleware, where its pages fail on data asked of that other server. Three apps run again at a load of 8 to 22: the prefixed Better Auth app got in by the server way, as before; the Auth.js app on Neon was signed in by its copy, but its one page sends everyone from `/` to `/en`, which the garden counts as sent away; the organizations app ran out of time before a copy was asked for.

### F5. Measure what the person would see

- **A "signed in once" tier beyond Supabase** in the corpus's tier 2: Firebase's local Auth emulator, an email and password for Auth.js and Better Auth on the copy's database where the app has that provider, and a local mailbox for magic links. The harness is the person, as for Supabase; nothing of this is in the garden.
- **More sign-in forms found by tier 2**: sign-up first, other paths than `/login`, a form behind a button.
- **"Still trying"** gets its own reason (`still-trying`) in place of `other`.

*As built (19 December 2026):* the harness is still the person, and nothing of this is in the garden. `standInFor` in `test/corpus/signin.mjs` gives each app the stand-in for its library behind one shape (its address, what it heard, how long a session lasts where it can say, a sign-out, what counts as a write):
- **Supabase**, as before, now also sending a magic link and a six-digit code (PKCE's too).
- **Firebase:** the Auth emulator from firebase-tools 16, installed on first use into the corpus's cache and never in `package.json`. It needs no Java and starts in about 9 s on a quiet machine, over a minute on a loaded one. It sits behind a proxy that keeps what it heard and can make a session short, with the app's web config made up where the app reads it from settings.
- **Auth.js Credentials and Better Auth's email and password:** the app's own server on the copy's kind of database (D2), the person signing up through the app's own form first.

A local mailbox takes SMTP and Resend's API, the latter by `RESEND_BASE_URL` or a preload that sends a fetch to `api.resend.com` there.

Forms are looked for:
- where the app landed a visitor,
- at its routes named for signing in,
- at `/login`, `/signin`, `/sign-in`, `/auth` and `/account` paths,
- at the home page's links that say sign in, log in or get started,
- behind a button or tab that shows the form.

An app whose code signs in through providers alone is `no-form`, "provider only". With no sign-in the other five tries are skipped, saying why. Ran out is skipped where the stand-in can't shorten a session (Auth.js, Better Auth), and someone else's where it can't make an admin. `heldBy` reads a session kept in IndexedDB as the garden's page sends it.

`still-trying` is in `src/signin-reasons.mjs`: a demo login still being tried, or its copy made, when the garden settled. Shown nowhere, so [Words people see](../words.md) is unchanged.

Measuring found two bugs:
- **IndexedDB key paths:** `borrowedState` passed IndexedDB key paths as the page reads them (null, or a list). Playwright's `newContext` refuses those, so no Firebase copy with its heartbeat or App Check databases could be judged. It now writes Playwright's shape, and the frame's seed reads either. The matrix's Firebase cell stays `in`.
- **Ran-out tokens:** the corpus's ran-out try had stopped making tokens short, a bug of this refactor alone.
- **A stalled control:** reading a context's IndexedDB stalled one app's control for over half an hour. `heldBy` now gives up on the databases after 15 s.

Measured with `--lean` on a machine other sessions kept at a load of 10 to 80 and nearly out of memory, so several apps didn't start that start alone. Before is the full run's records, after is this part's newest. A user "in" is by the person's own sign-in.

| Stack (ids measured) | Before | After |
|---|---|---|
| Vite or Next.js × Firebase (7) | Tier 1 only: nobody signed in. | The person signed in through the app's own form on 4. The garden got a user in from it on 2 (on one, someone else's try passed too). |
| Vite × Supabase (11) | In on 6. | In on 7: the 6, and one whose form is now found. No try fails on the 4 run after the ran-out fix. |
| Next.js × Auth.js (1) | Tier 1. | Provider only. |
| Next.js × Better Auth (2) | Tier 1. | One didn't start. On the other, its schema push failed and no form took the person. |

On every app both controls were refused, but one Auth.js app's visitor control answered busy. No write and no demo token reached a backend.

What still stops these apps:
- **Judging, not signing in:**
  - Three Firebase apps and one Supabase app have no page that stops a visitor, so `take` refuses the copy handed over from the page.
  - On another Supabase app the copy still sees a sign-in asked for on one page.
  - On one Firebase app the aim's pages include its service worker's script ([F8](#f8-pages-where-the-app-says-they-are)).
- **A username form** that makes the address itself.
- **A Firebase app that reads its people's rows from Firestore**, which isn't emulated.
- **A Vite app served under a `base` path** ([F8](#f8-pages-where-the-app-says-they-are)).
- **An app whose sign-in page is another library's.**
- **A dev server showing its own error.**
- **Magic links** were checked by the harness's own tests alone: no measured app signs in by mail.

### F6. No worse than before, on most sites

Added 19 December 2026, when the person said the sign-in the garden takes with no click had got worse than it was. Before part A (18 December morning, `c4b036d`) the check a copy is judged by was looser: a page counted as opened unless it showed a sign-in form or a gate by the narrow rule, and anything a browser held was tried. A to E made it honest. F6 finds what that cost, by measure, and wins it back without a false "got in".

- **A matrix of the ways most sites keep a session** (`test/signin-matrix.mjs`, `test/fixtures/signin-matrix.mjs`): a small app for each, where the person signs in in their own browser, opens the garden beside it and does nothing else; and the ways an app stops a visitor at a page behind its check. Each cell says whether the sign-in was taken with no click, which pages behind the check Member opened (each must say what only a signed-in browser is shown), whether it is kept when the garden starts again (A4), and any page counted in that a visitor is shown too. The controls, which must be refused: nothing held, a cache, a visitor's own state (an HttpOnly cookie of the app's own and an id in storage) on each gate, and a store emptied at sign-out. Run at `c4b036d`, at `92f9de4` (part F planned) and after the fixes, with `--src` for the older checkouts.
- **Fix every cell that got in before and doesn't now**, at its cause; then the cells that never did, where the fix is small.
- **The "opened 19 of 2 pages" line** of a demo login, seen in a real log: found and fixed.

*As built (19 December 2026):* the matrix has 22 cells where the person signed in and 10 controls, each a small app on this machine with the garden beside it. It was run at the three commits on a machine other sessions kept busy (a load of 30 to 90), so a check that ran past its 20 s is part of what it saw.

| Cell (how the session is kept; how a visitor is stopped) | 18 Dec morning (`c4b036d`) | 19 Dec, before F6 (`92f9de4`) | After F6 |
|---|---|---|---|
| Supabase in localStorage, hosted and local; sent to `/login` | in | in | in |
| Supabase's SSR cookies, chunked, base64; sent to `/login` | in | in | in |
| Firebase in IndexedDB; sent to `/login` | out: IndexedDB not read | in | in |
| Auth.js's JWT, HttpOnly cookie | in | in | in |
| Better Auth's session cookie | in | in | in |
| The app's own JWT in localStorage, sent as a Bearer token | in | in | in |
| The app's own HttpOnly session cookie | in | in | in |
| The app's own session cookie a script can read (`PHPSESSID`) | in | **out**: "nothing looks like a sign-in" (A3) | in |
| A store kept whole in localStorage (an opaque `accessToken`) | in | **out**: the same (A3) | in |
| A token in sessionStorage | out | out | in (handed over with the rest, below) |
| Clerk in development (`__session`, `__client_uat`) | in | in | in |
| A panel that asks to sign in, no form (2 kinds) | out: the check ran past 20 s and wasn't asked again | in | in |
| A spinner, then sent to `/login` (2 kinds) | in once, out once: the visitor's page was pictured while it was still a spinner, so there was nothing to judge by | out, the same | in |
| Sent to a `/401` that asks everyone to log in (2 kinds) | in, by a check that called `/401` opened | **out**: judged by `/401` alone, which asks a signed-in browser too | in |
| Every page open but one (2 kinds) | in | in | in |
| A page 5 s slow to answer (2 kinds) | out: the check ran past 20 s and wasn't asked again | in | in |
| Controls: nothing held, a cache, a visitor's own state (`/login`), a store emptied at sign-out | refused | refused | refused |
| Control: a visitor's own state where pages show a spinner or `/401` | **false in** | refused | refused |

What made it worse, and what changed:

- **A page that asks everyone.** A visitor sent from `/dashboard` to a `/401` page that says "Please log in" to anyone was stopped by the wider rule only at `/401` itself, so the check was given `/401` alone, which says the same to a signed-in browser. Before A1 the check called `/401` opened, which let the person in and, the controls show, a visitor's own state too. Now `borrowAim` also gives the check each page a visitor was sent from to one whose own picture asks to sign in (kept, as the other pages are, for a signed-in browser sent on between them), and a page named for an error (`ERROR_PAGE`: `/401`, `/403`, `/unauthorized`, `/forbidden`, …) goes last. A copy that opens `/dashboard` is in; a visitor's state there is sent to `/401` and judged by what it shows.
- **Sessions under names A3 didn't know.** `looksLikeSession` refused a cookie named as servers name theirs (`PHPSESSID`, `connect.sid`, `sid`, `sess`) and a store kept whole in localStorage whose token is under a camelCase key or escaped in a string (Zustand's persist, Redux Persist). The three patterns, kept in `src/signin-words.mjs` and copied in `borrow.js` and the bubble, now take those, and a JWT anywhere in a value; a token must be a string of some length, so a store emptied at sign-out still holds none, and the person signing out is still heard (E3).
- **A visitor's spinner.** A page that shows a spinner while the app checks the session and then sends a visitor to sign in was pictured, for a visitor, while it still spun (800 ms), so it wasn't a page a visitor was stopped at. A visitor's page that says only that it is loading is now watched up to `SESSION_WAIT_MS` (6 s) more, as a signed-in user's is; one that never moves stays `waiting`, no page to judge by.
- **A check that ran past its 20 s.** On a busy machine, or with pages slow to answer, the check ran out and nothing asked again until something changed. A no-click hand-over whose check ran out is handed over again by the garden's page (after `LIVE.waits.late`, 10 s, `busyTries` times at most) and by the bubble (three times at most). One the person asked for still says "That took too long. Try again."
- **A page named for an error, opened at its own address.** An app whose sign-in is only for show (every page open to a visitor) has a `/401` page of its own saying "please log in". A visitor's picture of it was a gate, so the app looked as if it had a page behind a check, the sign-in sheet opened `/401`, and no copy could ever open it. A page named for an error (`ERROR_PAGE`, now in `src/signin-words.mjs`), opened at its own address and with no password field, is the page itself (`errorPageItself` in `src/screen.mjs`, in `stoppedOn` and before the picture passes' own gate). A visitor sent there from another page is still stopped at that one: a redirect that lands on such a page asking to sign in is marked `signin`, so `/dashboard` sent to `/401` stays the page a copy is judged by.
- **"Opened 19 of 2 pages".** A demo login's line in the sign-in log counted every sketch of the journey against the pages a visitor can't open (`role.demo.of`); it counts the sketches of those pages alone.

The corpus's tier 2 on seven apps that sign in (six Vite × Supabase, one framework × Supabase rendered on its server), after F6: every member got in by the saved sign-in with the same pages as in [the 61-app run](../runs/2026-12-19-sign-in-corpus-loop.md) (E8's, after A to E), all six tries gave what they gave there, and every control was refused. Tier 2 didn't exist at `c4b036d`, so there is no older side; a run at `92f9de4` on a machine other sessions kept busy stalled on its first two apps and was stopped. Two of the seven still fail their run on writes the backend heard from a browser, as they did in E8 (a hosted Supabase the writes guard doesn't know, F2's).

Not changed: A1's rule, A2, A4 (every copy that got in was kept when the garden started again), E3's wait and the 20 s deadline. A session kept only in sessionStorage stayed out then; it is in since (below). The changed functions: `borrowAim` and `visitorSaw` (exported) and the picture pass's wait in `src/pictures.mjs`, `SESSION_NAME` and `SESSION_VALUE` in `src/signin-words.mjs`, `src/viewer/borrow.js` and `src/viewer/bubble.js`, `borrowOffer` in `borrow.js`, the bubble's `offer`, and `followSaved`'s `sayDemo` in `src/signin-report.mjs`; `take.mjs` and `signin.mjs` are as they were; `screen.mjs` has `errorPageItself`.

**A session kept only in sessionStorage** (built after the table's third column was run). An app that keeps its token for the tab alone, sent as a Bearer token, was the one cell still `out`: Playwright's saved state has no place for sessionStorage, and the garden's page and the bubble didn't read it. Now both hand over, beside the localStorage, the keys of the tab's sessionStorage whose names or values look like a session's (`sessionNamed`, A3's own rule), never the garden's own: at most 50 keys of 64 KB each, 256 KB in all, a quarter of what `take` takes in one request as IndexedDB's databases have half (`borrowSession` in `borrow.js`, the bubble's `tab`; `take` refuses more than 50 keys or a value that isn't a string, and `borrowedState` keeps only what looks like a session within those sizes). Only the app's own tab holds it, so the bubble hands it over always, and the garden's page where the person came to it in that tab, as the matrix's person does; a garden opened in another tab holds none and hands none over. The copy keeps it in its origin's own entry (`sessionStorage: [{ name, value }]`, which Playwright passes over), saved 0600 with the rest, F2's refresh tokens taken out of it as out of localStorage (`withoutRefresh`; `copyEnds` and `sameSession` read it too), its print and its names in the log (names only) with the rest, and judged exactly as the others are: A3's `looksLikeSession` reads it, A1 and A2 by what a browser holding it opens, `whose` reads its values, a renewal or a sign-out in the person's tab changes what the page offers (`sessionKept`) and so a newer copy or E3's "signed out". Every browser that uses the copy puts it in place before the app's scripts with a script of its own (`holdSessionStorage` in `src/session-storage.mjs`: once for each tab, with a mark beside it, so what the app then does in that tab stands): the check (`opensWith`, so the sign-in window's check and A4's judging again too), the pictures, an earlier version from Changes (`holdSignin` in `src/change-capture.mjs`, at the version's own port); the live frame by `src/frame-seed.js`, once for each tab with its own mark in sessionStorage, as the copy changes. The sign-in window saves its tab's sessionStorage beside the rest too (`windowState`, `withSessionStorage`), and a renewal the pictures write back keeps it. The cookies the garden hears (F3) leave a copy whose sign-in is in its storage to the page, sessionStorage included. A dev sign-in still saves cookies and localStorage alone. Checked by `test/signin-session-storage.test.mjs` (the hand-over's shape from the garden's page and the bubble, and none from another tab; the saving, the caps, the refresh token, a sign-out; the seeding script; the check, the pictures, the frame and the window with an app that reads its token from sessionStorage), and by the matrix: `session-storage/redirect` is `in` (3 of 3 pages, kept when the garden starts again). The whole matrix after it, on F8's base too: all 24 cells where the person signed in `in` (F8's two cells at a base path among them), all 11 controls refused, no page counted in that shows what a visitor is shown. A first whole run on a machine other sessions kept busy (a load of 20 to 50) had four cells `out` that were `in` before (the store kept whole, an own cookie sent to `/401`, both of every page open but one): one check ran past its 20 s and found the host busy at each retry, and three gardens drew no graph within the cell's minutes. Run again alone, quiet, each was `in` in 6 to 12 s, and so in the whole run after.

### F7. Holds every check, on most sites

Added 19 December 2026, after F2's three-hour hold and F4. The hold (Vite × Supabase, tokens of 300 s, a check every 1.8 minutes) gave: users stayed in 62 of 75 checks; said it ran out 14 of 20; let go once signed out 5 of 5; the person's sign-in refused 0 times; renewed by the garden's browser 0. The Next.js × Supabase app didn't start under load, so it had no hold. Three kinds of wrong check, and one kind of page F4 found:

- **"In" with no page observed** (13 checks): the copy live, the person's page open, the state "ok", and none of the user's pages captured. Each renewal (a newer copy of the same session, every three and a half minutes) went through `signedIn()` as a new sign-in: the journey's epoch moved, the lane under way was cut and what it had taken thrown away, and it began again. Under load a lane cut that often ran past its minute and stopped, leaving the pages pending; and `signinOf` calls a journey with no pictures at all "ok".
- **"In" while the copy had run out** (6 checks, the page closed): the same state "ok" with no pictures, while they were being taken again, though the copy had been due for minutes.
- **"In" expected seconds after signing in again**, before any handover could have come: the judge's.
- **A page that sends everyone on to its language** (`/dashboard` to `/en/dashboard`, next-intl's middleware): the garden counted the move as being sent away, so a copy that signed the person in showed nothing.

*As built (19 December 2026):*

- **A renewal keeps what was pictured.** `take` already kept a newer copy of the same person's same session with no check (`sameSession`); it now tells the garden so (`signedIn({ renewed })`). That journey's epoch stays, so its lane under way goes on and its pictures stay; only its pages that the copy before didn't get into (`notInWith`: stopped, a wait, a renewal or `expired`) are taken again, and the visual history isn't asked to look again. A picture taken with a copy that later ran out stays as it is judged (E3, F2): one taken once it was due is `expired` and taken again.
- **A page observed stays so while it is taken again.** `retakePages` (Try again, the hold's checks, a change) no longer throws away a picture the journey got into (captured, not `notInWith`): it is wanted again (`stale`, `first`) and stays on the tree until its new picture comes, so a lane cut short or run out of time leaves what was seen, not pending pages. A lane cut by a new sign-in or the app stopping asks for those pages again. A page stopped, waiting or failed is let go at once, as before.
- **The state follows a copy that runs out.** The garden reads each copy's end as it reads the saved sign-ins (`readCopies`), and a copy no newer one came for is out at `ranOutAt`: 45 s after it falls due (`DUE_SAID_MS`; Supabase's client renews within its 30 s tick of that, and the person's page hands the renewal over within a few seconds), never past its end. A timer turns the state as it does, with no page taken again: `signinOf` marks the journey `out` and `due`, a demo login stands in as for any sign-in that ran out (`ranOut`), what was pictured while it held stays, and the log says "ran out" (`followSaved` says so with no pictures). A newer copy of the same session handed over makes it "ok" again at once, with no check, as a renewal of a live one does: found in the first 45-minute hold, where under load the person's page renewed a little after the 45 s and the full check that followed left a check in between saying the user was out while the page was open.
- **A copy that falls due while its pages are taken.** A lane about to start already waited up to 30 s for the person's renewal of a copy that was due (`DUE_WAIT_MS`); a page that began before the copy fell due and ended after was `expired` at once, though the person's page renewed it seconds later, and the hold's check landed between that and the page taken again. Such a page now waits the same way, from when the copy fell due and never past its end (`renewedSince` in `takePictures`): renewed, it is the user's page as it showed, taken with a token that hadn't ended; not, it ran out as before.
- **A check that never ends** holds the next off no longer than its 20 s and 30 s more (`leaveMs`): it is left behind and what it finds goes. Two of the short holds below had the person's handovers busy for good after a check that never ended; it didn't happen again with tracing on, so its cause isn't known.
- **The judge's grace.** A check within 30 s of the person signing in, their page opening or the garden starting again expects nothing yet and isn't counted (`settling`, `SETTLE_MS` in `test/corpus/hold.mjs`). The record keeps the sign-in log's rows for the user (`hold.said`), each handover with how it was answered and each reload of the person's page among its events, the copy's end at each check, and the renewals the backend heard (`hold.renewals`); a handover the garden didn't keep is said as it happens, and the person's page is opened again if it never reached the app.
- **The page itself under its language** (`src/locale.mjs`). A page that lands on its own path with a language put in front or taken off (`/dashboard` at `/en/dashboard`, `/` at `/en`, `/en/dashboard` at `/dashboard` where the default language has none) is the page itself, for the pictures (`itself` in `takePictures`, a demo login's sketches too), the check (`opensWith`) and the visitor's pictures alike. A language is a first part that is a known language's two-letter tag, with a script or region (`en`, `en-US`, `pt_BR`, `zh-Hant`), or a locale the app's code lists (`localesInCode`: next.config's `i18n`, next-intl's `defineRouting` or `createMiddleware`, an i18n config's `locales`); `my` only where the code lists it. A visitor sent from `/dashboard` to `/en/login` is still stopped at sign-in, by SIGNIN_PATH as before. A pattern page under a locale folder (`/:locale/dashboard`, next-intl's `app/[locale]`) is given an address in the first language the code lists, else English (`addressesInCode`). The code's locales go to every check through `borrowAim`'s aim (`aimOf` in the garden).

Measured. The sign-in matrix has a locale gate (every page sent on to `/en`, then a visitor to `/en/login`) on Supabase in localStorage (local) and the app's own HttpOnly cookie, and a visitor's own state on it as a control. At F7's base (`f2363b8`): out, out, refused; after: in, in, refused, each copy kept when the garden starts again. The whole matrix after F7, run beside a corpus hold (a load of 6 to 8): every cell that was in after F6 is in, all 12 controls refused, no false in; except Supabase local with a page 5 s slow, whose first check ran past its 20 s and whose handovers were then answered busy until the garden's page stopped offering, and which was in when run again alone (18 s). sessionStorage stays out, a known issue.

Short holds while finding it (Vite × Supabase, 12 minutes, tokens of 150 s): in two of the first three, a check of a handover never ended after the person signed in again, so every check after it was wrong and the run never ended; with the fixes, 9 of 9 checks in, said it ran out 2 of 2, let go 2 of 2. Then 45 minutes each, one at a time, on a machine other sessions kept busy:

| Stack | Hold | Users stayed in | Said it ran out | Let go once signed out | The person refused | Renewed by the garden |
|---|---|---|---|---|---|---|
| Vite × Supabase | 3 hours, before F7 | 62 of 75 | 14 of 20 | 5 of 5 | 0 | 0 |
| Vite × Supabase | 45 minutes, F7's first commit | 33 of 34 | 6 of 6 | 2 of 2 | 0 | 0 |
| Vite × Supabase | 45 minutes, F7 | 35 of 35 | 6 of 6 | 3 of 3 | 0 | 0 |
| Next.js × Supabase | 45 minutes, F7's first commit | 30 of 34 | 7 of 7 | 3 of 3 | 0 | 0 |
| Next.js × Supabase | 45 minutes, F7's first commit and the hold's new records | 34 of 34 | 7 of 7 | 3 of 3 | 0 | 0 |

The Next.js × Supabase app had no hold before F7, and its second ran before the wait for a copy that falls due while its pages are taken; the last Vite hold had it. Each hold also checked that no renewal reached the backend from the garden's browser or with a copy's token (0 each). The one wrong check of the first Vite hold was a user said to be out while the copy was live and the page open, most likely pages whose copy fell due while they were taken, with the person's renewal seconds later: a 15-minute Next.js hold with the new records showed just that (8 of 9), and such a page now waits for it. The four of the first Next.js hold came together after the person's page was opened again: it opened in under half a second and handed nothing over for four and a half minutes, while no renewal reached the backend from it, until they signed out. Its cause isn't known: the harness then recorded no more than that, and the next hold, which records where the page landed and each handover, and opens a page that never reached the app again, didn't show it.

### F8. Pages where the app says they are

Added 19 December 2026, from measuring F5 on the corpus. Two faults in the product, each found on one app:

- **A Vite app served under a base path** (a Vite × Supabase app: `base` in its Vite config, and a hash router under it): every page was opened at the root, which Vite answers with 404 outside the base, so no picture was taken, no page stopped a visitor, and no sign-in could be judged (`f12-full` and every run before: 7 of 7 visitor pages "Answered HTTP 404").
- **A service worker's script judged as a page** (a Vite × Firebase app): the scan, with no router it knew, guessed pages from strings in the code and took `/sw.js` (the script `navigator.serviceWorker.register` names), `/manifest.webmanifest` and a source file's path (`/src/…/X.tsx`) for pages. A visitor's picture of the script read as asking to sign in, so `borrowAim` gave the check `/sw.js`, and a copy "got in" by opening it.

*As built (19 December 2026):*

- **The base** (`src/app-base.mjs`): `readAppBase` reads, where the code writes it out as a string, Vite's `base` (`vite.config.*`), Next's `basePath` (`next.config.*`), a router's `basename` (`<BrowserRouter basename="/x">`, `createBrowserRouter(routes, { basename })`) or Vue Router's `createWebHistory("/x/")`, and a hash router (`HashRouter`, `createHashRouter`, `createWebHashHistory`, `createHashHistory`); never a setting's value, a comment or a test. One string carries it: `/app/` (Vite's, Home at `/app/`, since Vite answers `/app` with its own 404), `/docs` (Next's or a router's), `/app/#` (a hash router, pages at `/app/#/login`). A router's basename the same as Vite's base is Vite's; one under it wins. The scan keeps it as `base`, and the graph too, so the viewer has it. `pageHref(path, app, base)` is the address a browser opens for a route, and `appPath(url, base)` reads an address back to the route (under a hash router, the path in its hash; outside the base, its own path). Routes stay drawn as the app names them: only the address changes. Opened under it: every picture and sketch (`takePictures`'s `base`, with `snapshot`, `watchAnswers`, `notFoundProbe`, the links a page gives a pattern page, the wait for a redirect, a demo login's move from inside), a pattern page's address read back from a picture (`wantedPictures`, `sketchTargets`), the check (`opensWith`'s `base`; `borrowAim` carries the graph's, so `judgeBorrowed`, `take`, a dev sign-in and the sign-in window open its pages under it), a copy's warm-up (`warmCopy`), the address the bubble reports (`seenPath`), and in the viewer the live frame, the sign-in sheet, the address's tooltip and the page that renews the person's session (`underBase` in `src/viewer/page.js`). The corpus's person (the form's paths, the home page's links), its controls and its Next.js warm-ups open pages there too.
- **Files are no pages** (`notAPage` in `src/routes/paths.mjs`): a path whose last part names a file no person opens as a page (a script, `.json`, `.webmanifest`, `.xml`, `.txt`, `.md`, a picture, a font, a style, a download) is none, from the scan's guesses (which already left out pictures and styles) and from a framework's routes (Next's `pages/sitemap.xml.tsx`); a page's own extension (`.html`, `.php`), a dot inside a name (`/v1.2/notes`) and a name a parameter makes (TanStack's `{$name}.txt`) still are. `borrowAim` leaves them out too, so a picture of one kept from before judges nothing. Of the 61 apps, three had such paths among their pages before: the Firebase app's three, a Vite app's three `.md` files and another's `/site.webmanifest`.
- **Checked** by `test/app-base.test.mjs` (in `npm run test:unit`): where the base is read and where it isn't, each kind's addresses there and back, files and pages, the scan, `borrowAim`, a pattern page's address and a screen read under a base; and by three new cells of the sign-in matrix, an app served under `/app/` (its links, its form and where it sends a visitor all there): Supabase in localStorage and an HttpOnly cookie of the app's own, `in`, each with 3 of 3 pages and kept when the garden starts again, and a visitor's own state there `refused`. The garden before this was `out` on both, every visitor page failed. The whole matrix after: the 21 cells that were `in` stayed `in`, the sessionStorage one stayed `out` (a known issue), and its 10 controls stayed `refused`. On the corpus's Vite app, with its own dev server and made-up settings in a local file, the visitor's pictures went from Home sent to the base and the other 7 pages answering 404, to its sign-in page and one other taken at their addresses after the hash, and the 6 behind its check sent to sign in, as the app sends a visitor. Run by the corpus (`signin --lean`), it shows a blank page instead: its dev script takes away the Supabase settings it is given, so with no settings file of its own its code throws before it draws; the visitor's pictures and the sign-in can't be judged there, and that is the app's, not the garden's. The Firebase app (`signin --lean`): its pages are now its three own, none of which stops a visitor, so this browser's sign-in is now refused as having no page to judge it by, where before it "got in" by opening `/sw.js`; Member is in by the sign-in window, Admin by its demo login, and both controls were refused. It joins the Firebase apps with no page that stops a visitor (F5).
- **Not done**: a base the code doesn't write out, an earlier version opened from Changes, a session endpoint under Next's `basePath`, and the bubble's address under a hash router are still at the root ([known issues](../known-issues.md#scan)). A dev sign-in's `open` is used as written. Changed functions: `snapshot`, `watchAnswers`, `notFoundProbe` (`src/screen.mjs`); `opensWith`, `judgeBorrowed`, `openSignin` (`src/signin.mjs`, a `base` option each, nothing of the hold); `wantedPictures`, `sketchTargets`, `borrowAim`, `takePictures` and `movesBefore` (`src/pictures.mjs`); `scanRepository` and `routeValue` (`src/scan.mjs`); the graph's `base`; `warmCopy` and `seenPath` (`src/garden.mjs`); `take`'s check, `tryDevSignin`, the sign-in window (`mend`); `liveAddress`, the sheet, `urlOf` and `borrowRenew` in the viewer.

### Order for F

| | Part | Done when |
|---|---|---|
| 1 | F1, F2 | both built; the whole corpus run, its score accepted or the drop explained; a several-hour hold run measured |
| 2 | F3, F4, F5 | built, in parallel; the whole corpus run again; its note says which cells moved and which aims are met |
| 3 | F7 | built; a 45-minute hold on Vite × Supabase and on Next.js × Supabase each with users in at 95 in 100 checks or more, every copy that ran out said, every sign-out let go, the person never refused; the matrix no worse |

## Order, and when each is done

| | Part | Done when |
|---|---|---|
| 1 | A | the failing check passes; the lab's signed-in user is no longer observed without a sign-in; the suites keep their trees or each change is named |
| 2 | B | a garden grown with the dev tools off leaves `signin/log.jsonl`; the marked-value search finds nothing in it |
| 3 | C, tier 0 and 1 | 40 apps read, 15 opened, a report, every control `refused` |
| 4 | first round of fixes | the three most frequent reasons each have a small app that shows them |
| 5 | C, tier 2 | Supabase's stand-in; the six tries run on at least three apps |
| 6 | D1 | tier 2's rows for it are as expected |
| 7 | D2 | a server-checked app with Prisma and one with Drizzle open for their member in a copy |
| 8 | D3 | an app with a dev sign-in set is observed with no person |
| 9 | D4 | a change to a signed-in page has its before and after on the lab |

Steps 6 to 9 are reordered by step 3's report.

## Not known yet

- Whether PGlite can stand in for the databases real apps declare (extensions, row security, triggers). D2's spike answers it; where it can't, that app keeps needing a sign-in and says so.
- How many apps start at all on made-up settings. The copy already does this for the server-checked ones; tier 1 does it for every kind, and `didn't start` may be the most frequent outcome at first.
- How much of tier 2 one stand-in buys. If most apps in the grid need a stand-in of their own, tier 2 stays small and D1 leans on the small apps in `test/apps/`.
