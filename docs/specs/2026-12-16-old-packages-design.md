# An old version's own packages

Status: built 16 December 2026, released in 0.6.0.
Since then: it is on unless `VIBEGARDEN_OLD_PACKAGES=0`, and versions that run with the packages here are taken first ([named changes](2026-12-16-named-changes-design.md#old-packages-by-default)). "Why it is asked for" below is what it was before.

Since then (17 December 2026): a version the index doesn't take, opened from [a page's history](2026-12-16-page-history-design.md), gets its own as it is opened, with nothing to click. They go a quarter of an hour after the last one opened.

Since then (18 December 2026): packages are installed only for a comparison a person opens; what the garden compares beforehand never installs any. An install that can’t succeed however often it is tried (a lockfile that doesn’t match its `package.json`, an install that leaves no packages) is remembered for a day in `packages-failed.json` in the output folder, by the same key as the set, so the next garden doesn’t pay for it again; one that may pass is never written there. A `pnpm-workspace.yaml` whose `packages:` list is empty or missing is no workspace ([a garden that grows in the open](2026-12-18-incremental-garden-design.md)).

Since then (18 December 2026, after the re-measure): a lockfile out of step with its `package.json` is no longer refused. The packages are then installed from `package.json` in the kept folder alone (`loose`), and the page says "This version’s packages may differ from the ones it ran with."; only an install that also fails ends in "This version’s packages couldn’t be installed.", with the installer's last error line. A set is kept across gardens in `<out>/packages/<key>` (no process id in its name), under a lock file, and goes when it is beyond the newest three not in use or unused for 14 days; the quarter-hour clear and the clear on close keep those too. A version is compared with the lockfile HEAD has as well as the working folder's. The sentences say "version", not "revision".

Since then (20 December 2026): sets are also cleared past 2 GB of their own bytes, the one used longest ago first and never one in use, beside the limits on their number; a file pnpm links from its store isn't counted. The summary's last line says how much they take ("Old versions’ packages: 1.2 GB, cleared past 2 GB").

Since then (20 December 2026): where the pnpm or yarn on PATH stops before it begins (corepack's shim can't start pnpm 12), the set is installed by the version its `package.json` pins, through npx, as `vibegarden init` does; where that won't start either, it fails with what was tried, never the manager's stack. Since 23 December 2026 the version's dev server is started the same way (`pinnedStart` in `src/change-copy.mjs`).

Before and after ([only what has loaded, again](2026-12-18-loaded-again-design.md)) starts an old version of the app with the packages installed now. Where that version had others, it didn't open: “This revision uses different dependencies.” With `VIBEGARDEN_OLD_PACKAGES=1` the garden installs the ones it had.

## Which versions can use what is installed

The lockfile of the package manager that installed the app has to be the same. One of another manager beside it may differ while the app asks for the same packages: an app builder keeps `bun.lock` and `package-lock.json` side by side, and only one of them was installed from. This holds with or without the switch (`samePackages` in `src/change-packages.mjs`).

## Why it is asked for

It downloads from the app's registry, takes disk space while it runs, and the old version then runs with old packages, as it did then. So nothing is installed unless the person sets the switch.

## How

- **To the letter.** Only from the version's own lockfile, with the manager's strict install (`npm ci`, `--frozen-lockfile`, `--immutable`), so the same version gets the same packages each time. A version with no lockfile, or whose lockfile doesn't match its `package.json`, says so. Where it has several lockfiles, the ones this computer has a manager for are tried in turn.
- **No install scripts.** No package's script, nor the app's own, runs. A package that needs one to work doesn't, and the version says why it didn't open.
- **Apart from the app.** Into `packages/` in the output folder, never the app's `node_modules`. The folder's own name never gets into a kept page. The worktree links to it as it links to the installed ones.
- **Once for each set.** Versions with the same lockfile share one. At most three stand unused at a time, beside those in use by the versions running, and all go once the index is whole, since the pages are kept. The manager keeps its own download cache as always.
- **It ends with the garden**, however that ends, and a set left behind goes at the next start. Under 2 GB of free disk, nothing is installed.
- An install that failed for a passing reason (no network) is tried again at the next start, and at once by **Try again**. Meanwhile other versions with the same packages don't each wait for it: the index leaves that set alone for five minutes.

A workspace is installed whole, from its lockfile and the `package.json` of each of its folders; its own packages lead to that version's code. That can be gigabytes, so it is done only for a comparison somebody opens, never beforehand (`whole` in `src/change-fit.mjs`). Not installed: a version that names a folder by its path (`file:`, `portal:`), or a folder of its own outside a workspace, which can't be had apart from the rest of it.
