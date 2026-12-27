# Shared packages in a monorepo

Status: built 27 December 2026. Step 0 came first, on its own. Three things came out otherwise than planned; each is said below where it belongs: a bare run reads all of the app from the repository's top, before and after did need something new, and the history from before an app moved into its folder is kept.

## Why

In a monorepo an app takes much of what it shows from packages beside it: `apps/web` draws the buttons of `packages/ui`. The garden reads the app's folder alone, so a change to `packages/ui` names no page, and has no before and after.

A prototype followed those packages in 11 open-source monorepos, over up to 300 of each one's newest commits:

| | Today | With packages followed |
|---|---|---|
| Commits that name a page | 508 | 586 (78 more, in 10 of the 11) |
| Commits that name more of the pages they changed | | 53 of the 508 |
| Package imports that lead to a file | none | all but 1 |
| Time to read what each page reaches | 12 to 370 ms | 16 to 440 ms |

A twelfth, with 110 pages, wasn't counted: today's code doesn't finish on it either (step 0).

## What the person sees

No new button, setting or word. A change in a package is listed like any other: the pages it shows on, their before and after, and its file by its path from the repository's top (`packages/ui/src/button.tsx`). A page's date, its history and its picture follow the package's files too.

In a repository with no such package everything stays the same, to the byte.

## Which files join

A file outside the app's folder joins when a page reaches it by imports, through any number of packages. Three ways lead out of the folder:

1. **By a package's name** (`@acme/ui`, `@acme/ui/button`): any `package.json` in the repository with that name, the app's own aside. `besideContext` lists these today; the list moves to a module both use.
2. **By a path in the app's tsconfig or Vite config** that leads out of the folder.
3. **By a relative import** (`../../packages/ui/src/button`).

What a name leads to is read from the package's `exports` (patterns such as `./*` too), else `source`, `module`, `main`, `types`, else `src/index` or `index`. Where that names a built file (`dist/button.js`) that isn't in the repository, its source is looked for under `src/` and beside it.

Only files a page reaches join. The rest of a package, and packages the app never imports, are not in it.

## What doesn't change

- **Pages and journeys come from the app's folder alone.** A package's code never adds a page, a user or a sign-in.
- **A package's index file is not looked through by name.** `export * from "./button"` leads to every file it names. The prototype also followed only the names imported: it named the same commits, with the same number of pages, on all 11 apps.
- **The rule for what counts as a change to a page** (`whatChanged`) stays: a component or a style counts wherever it shows, a helper only for the page that owns it.

## How

**Paths.** Inside a scan a package's file is named from the app's folder: `../../packages/ui/src/button.tsx`. Reading, resolving and relative imports already work with such a path. Changes, and everything a person sees, name it from the repository's top. One function each way, in one module, used wherever the app's prefix is added or taken off today.

**Where it is read from:**

| What | Today | Then |
|---|---|---|
| The code | the app's folder | and the packages' files, when an import leads out of it |
| An old version, from git | its whole tree is listed, then cut to the app's folder | cut to the app and its packages |
| Changes, dates, page history | `git log --relative`; the whole repository when the garden is in the dev server | the app and its packages, both ways of running |
| What isn't committed | the app's folder | and the packages |
| Live edits | the app's folder; a path outside is dropped | a package's folder is watched too, and its files are let through |

**The two ways of running.** In the dev server (`init`) the garden knows the repository's top and the app's place in it. A bare `vibegarden` started in `apps/web` knows only that folder. It takes the repository's top as well, and reads the app from there as the dev server does: one way of naming a file, not two. The output folder, the name and the sign-ins stay the folder's own.

**Before the app was in its folder.** A repository often begins as one app and becomes a monorepo later. Today's list names those older commits by paths that git gives relative to the folder, and a list cut to `apps/web` would lose them (one app went from 336 commits to 36). A path whose top folder is no longer there counts as the app's (`beforeMove`).

**Servers beside the app.** `beside-app.mjs` tells what a change did in a server or data package. A package a page or an API route imports is now in the app's own reading, so `beside-app.mjs` leaves those files out and nothing is said twice.

**Before and after.** An old version is a checkout of the whole repository, its packages included, but its installed packages are links to today's, and among those is `node_modules/@acme/ui`, itself a link to today's `packages/ui`. Both sides showed today's button. In a version's copy those links now lead to the copy's own folder (`placeAll`), each with the packages installed for it (pnpm), and are put right again when a kept copy switches to another version. What git ignores in a package (built code, a generated client) isn't in a checkout, so today's is lent; its `.env` files and databases are not.

**What was kept before** is read again once: which pages a change is on is part of what the saved comparisons go by.

## Steps

0. **Make a large app finish.** On an app of 110 pages, working out which backend parts each page uses takes over 50 s. The app imports its translations (`messages.po`), and `src/code-reach.mjs` reads any file it doesn't know as code: that one became 19,004 pieces, compared with each other for each use. Reading only scripts and components as code takes it to 2.2 s. Tried on a copy: the answers are the same on the other 75 apps. Its own pull request, before the rest.
1. The package list and what a name leads to, with tests of each shape of `package.json`.
2. The scan and old versions from git.
3. Changes, dates, page history and uncommitted work, both ways of running.
4. Live edits, and `beside-app.mjs`.

Steps 1 to 4 are one pull request: half of it would list changes whose pages don't show.

## Done when

- A made-up monorepo shows it from end to end: an edit in `packages/ui` names the pages that use it and no other, before and after a commit, both ways of running.
- On the 11 monorepos the commits that name a page are those of the prototype, and each one that differs is explained.
- On every corpus app with no such package the scan, the pages and Changes are the same bytes as before.
- The lab's garden from zero takes as long as before, and the timings are in the commit.
- The known issue is gone, and `docs/architecture.md` says what is read.

## What was found

- On 76 real apps against the code before: 60 of the 61 with no package beside them read to the same bytes. The other differs in one import, `from "./src/"`, which now leads to its index file.
- On 12 monorepos, over the newest 300 commits of each: 796 commits name a page today, 89 more now do, and 84 name more of theirs. 5 no longer do, all in one app: a hook for the signed-in person, kept in a package, makes one address asked by more than half of the pages, and such an address is said on none.
- Commits of another app, or of the repository's own docs, are no longer listed.
- Reading a monorepo's pages takes 40 to 170 ms longer. The lab's app, which has no packages, reads in the same time and to the same bytes. Its garden wasn't grown from zero for this.
- On a made-up monorepo served by Vite, with npm's links and with pnpm's, an edit in `packages/ui` was listed within 4 s and its commit had its before and after.

## Left out

- **What a Claude Code turn says as it ends** (`src/turn-end.mjs`) is still of the app's own files.
- **A package served from built code** that git ignores looks the same before and after: only today's build is there.
- **A backend that no page or API route imports** (`apps/api` called over HTTP) is still told by `beside-app.mjs` alone, on no page. That stays a known issue.
- **A package in another repository**, or one installed from a registry.
- **Another app's folder** in the same repository, unless this one imports from it.
