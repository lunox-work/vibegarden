# A version's routes from git, and three apps end to end (2026-12-24)

A first run measured on 23 December (a newcomer's `init` on a real app of 339 commits, on a Mac busy with other sessions' tests) showed its first before and after 307 s after the dev server started, and its fifth change 497 s after. 150 of those seconds were the git work before the first version is opened: 28 s picking the changes worth comparing, 122 s reading which pages each of the newest 20 brought or took away. The same two steps take under 0.1 s and 2 to 6 s on a quiet machine. Nothing in them is slow; they start many git processes, and on a busy machine every process takes seconds. Reading two versions' routes checked each version out: `git worktree add` and `git worktree remove`, one at a time for the repository, with `git ls-files` and `git check-ignore` between.

## What changed

- **A commit's routes are read from git, with nothing checked out** (`src/change-tree.mjs`, `listFromGit`): the same route readers, given the commit's own files. One `git ls-tree` for the list, and every text from one `git cat-file --batch` kept for the repository. A version with files of its own laid over its commit, or one git doesn't answer for, is checked out as before.
- **The changes are picked a few at a time**, not one after another (`PICKING`).
- **The same kept process answers for a version's `package.json` and lockfiles** (they were 468 of about 1,050 git processes in the first 150 s of a run), and for the files the reformat check and the rules reader ask for.

## The same routes, read both ways

Every first-parent version of seven apps, read from git and from a checkout. No version differed.

| App | Versions | From git, each | From a checkout, each |
|---|---|---|---|
| TanStack Router, Vite (a real app) | 339 | 32 ms | 178 ms |
| React Router, Vite (a real app) | 105 | 43 ms | 152 ms |
| React Router, Vite (a real app) | 490 | 42 ms | 151 ms |
| Next.js, app router | 96 | 12 ms | 76 ms |
| SvelteKit | 180 | 13 ms | 59 ms |
| Next.js in a monorepo | 250 | 11 ms | 62 ms |
| Astro, 11,000 files | 60 | 88 ms | 5,014 ms |

## The git work before the first version is opened

The newest 20 changes of two of the real apps: picking, then the routes of their 21 versions, four changes at a time as the garden plans them.

| Load average | App | Before: pick, routes | After: pick, routes |
|---|---|---|---|
| 7 | 339 commits | 0.10 s, 4.4 s | 0.04 s, 0.3 s |
| 7 | 939 commits | 0.40 s, 3.9 s | 0.15 s, 1.9 s |
| 12 to 17 | 339 commits | 0.09 to 0.14 s, 4.2 to 6.7 s | 0.05 to 0.10 s, 0.5 to 1.6 s |
| 15 to 18 | 939 commits | 0.6 to 2.2 s, 4.5 to 29 s | 0.07 to 0.13 s, 2.3 to 4.6 s |

What is left on the second app is the route readers' own work: its routes are in code, so every source file is read.

## Three real apps, end to end

Each app's own dev server with this checkout's garden, from an empty output folder, on a machine at a load of 8 to 28 with other sessions' work. Seconds from the garden's first message. One run each, and a run's times vary by tens of seconds with the load, so only the large differences mean something.

| App | Before | After |
|---|---|---|
| 339 commits, 22 pages, pnpm | Five changes showing at 248 s, four with a before and after | The same five at 183 s |
| 121 commits, 14 pages, three kinds of user | "The app's history couldn't be read." No change listed | First before and after at 146 s, three at 269 s, 16 changes showing |
| 939 commits, 29 pages, its own server | The eighth change answered at 379 s | At 220 s (204 s in a second run) |

The second app could not be read at all: a page of it imports a stylesheet, the code reader behind Changes read the stylesheet as code, and a line of it that starts `var(--…` is a statement that declares nothing, which the reader fell over. A stylesheet is no longer read as code, and a statement cut short as it is typed no longer stops the list.

## What this did not fix

- **The third app's newest five changes all answer "unsure".** They change a page that counts time, which never holds still between two looks.
- **One page of the same app gave two answers for the same change.** On the same code, one run said two changes to it showed a before and after and another said one was unsure and the other only changed a rule. What the page shows depends on what its server says at that moment. Not looked into ([known issues](../known-issues.md#history-of-changes)).
- **How long five changes take is set by the history.** On the first app the newest 20 commits gave two changes that show something, the next 40 none (69 s), and the next 20 the other three.
- **Nothing is prepared while Visitor's pictures are taken** (11 to 18 s here). Planning now costs too little to be worth moving there; a first version's packages (6 to 16 s) could still be installed then.
