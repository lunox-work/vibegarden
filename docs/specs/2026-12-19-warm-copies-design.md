# Warm copies: a before and after in the time its pages take

Status: built 19 December 2026, on top of the 2026-12-18 loaded-again work, released in 0.6.9.

Since then: the warm-up also builds the app's modules in the copies it starts and installs the packages of every version in the window ahead ([faster history](2026-12-19-faster-history-design.md)). Comparisons ahead walk the versions in one copy kept running, and a switch across a `package.json` whose difference the dev server doesn't read (its dependencies among it) no longer starts the server again ([walk the history](2026-12-19-walk-history-design.md)). On 26 December a Next app got a warm copy too: one at most, ended after 2 minutes, since its dev server holds about 2 GB. Next serves no source file at its own path, so the copy holds a page and a route of the garden's own (`vibegarden-seen`), each with a mark written anew after a version's files: once both answer with it, the files are built. A version that changes `next.config`, the middleware or which routes there are starts the server again, and an app that doesn't answer the two is opened as before. Three pairs went from 13.4, 10.4 and 15.1 s to 12.1, 5.0 and 6.0 s ([run](../runs/2026-12-26-judged-changes.md)).

## Why

A before and after started each version from nothing: a worktree checked out, its packages linked or installed, its dev server started, its first page built, then the pages, then all of it removed. Measured on the lab's app, four changes opened one after another took 3.7 to 9.3 s each. Over 7 versions, 11.5 s went on packages and 10.4 s on starting dev servers. The capture's own waits (opening, the network going quiet, the page standing still, freezing it) came to about 2.3 s a page.

The aim: a change opened from the list shows its before and after in 1 to 3 s, made then, with nothing built for it beforehand.

## What

**A warm copy** (`createWarmCopies` in `src/change-copy.mjs`) is one worktree of the app with its packages linked in and its dev server kept running. A version is shown in it by switching the worktree in place: `git checkout --force --detach <rev>`, `git clean` (the `node_modules` links and `.env*` stay), and the version's saved files laid over it. Vite's own watcher sees the files that changed and rebuilds only those modules.

- **When the switch counts as seen.** Before the switch, each changed source file the dev server serves (`.js`, `.ts`, `.jsx`, `.tsx`, `.css`, `.vue`, `.svelte`…) is asked for under a query of its own (`?vibegarden-seen`), so it is never the page's own request. After the switch it is asked again until the answer differs, for up to 3 s. A page is opened only then, so a page never shows the version before.
- **Started again.** A version that changes what the dev server reads as it starts (`vite.config.*`, `tsconfig*.json`, PostCSS, Tailwind config, `.env*`, `package.json`, `index.html`) restarts the server in the same copy.
- **Packages.** A copy keeps the packages it started with, and takes a version whose lockfile is the same (`samePackages`). Other packages get another copy, up to two. When both are taken, the one used longest ago is ended for it.
- **Never waited for.** When every copy is busy, or the version is not a Vite app, or it is opened with made-up settings (a demo login run in a copy), or anything in the copy goes wrong, the version runs as before, in a folder of its own (`withChangeCopy`). The Dev panel says why a copy was given up, with the dev server's first error line where it stopped.
- **Vite alone.** A dev script that is `vite`, with only flags of its own, is run straight from the copy's packages (`node_modules/vite/bin/vite.js`) without its package manager. That saves the manager's start, and an app whose `packageManager` names a version that can't be had still starts. Any other script runs through its manager as before.
- **Started ahead.** A garden that takes no pictures starts copies at the two sides of the newest change that has them (`warmUp`), as soon as the list of changes is known. A garden that takes pictures compares its newest changes beforehand, which leaves copies running anyway.
- **Ending.** A copy unused for 30 minutes is ended. All of them end when the garden closes or its folder is cleared. A dead garden's copies (`warm-<pid>-<n>`) are removed at the next start (`sweepCopies`), and this process's own copies are removed as it exits.

## What it gave

On the lab's app, with copies started ahead (`node scripts/bench-compare.mjs --app <copy> --n 6 --warm`):

| | before | with warm copies |
|---|---|---|
| a change whose packages a running copy has | 3.7–4.0 s | 2.7–2.9 s |
| a change with other packages | 8.7–9.3 s | 8.0–9.0 s (a new copy: its packages 2.6 s, its server 1.7 s) |
| switching a copy to a version | — | 0.07–0.12 s, seen by the server within 0.03–0.12 s |
| the same change again | 0.0 s | 0.0 s |

What is left in 2.7 s is the capture: opening 0.14 s, the network going quiet 0.7 s, the page standing still twice (0.3 and 0.8 s), freezing it 0.4 s. Those waits are what make a picture the same from one run to the next, so they are kept as they are. Notes: [docs/runs/2026-12-19-warm-copies.md](../runs/2026-12-19-warm-copies.md).

Behaviour comparisons were timed too. One example set, two versions, on the same app, took 0.4 s (each checkout 0.05–0.12 s; each example run twice, 0.1 s). They were left as they are.

## Not done

- Reusing a copy across different packages. Its pictures would be of other packages than the version ran with, which the page can't say.
- Shorter capture waits.
