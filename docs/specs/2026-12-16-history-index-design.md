# Before and after, ready in the background

Status: built 16 December 2026 (unreleased).

The aim: **Open the page** in Changes shows Before and After at once. Until now each comparison started two versions of the app when it was opened, some five seconds. The garden takes them all beforehand, once the tree and its pictures are in, and keeps them.

## What is kept

In the output folder's `compare/` (`src/change-store.mjs`), each file named for what it holds:

| File | What it is |
|---|---|
| `captures/<key>.json` | One page of one version: its HTML's hash, or why it didn't open, and how it was opened (`as`). The key is made of the version (its commit and the files laid over it), the address, the user, the clock and the way it was opened |
| `html/<hash>.gz` | The frozen page. Its pictures and fonts are references, and the version's port is taken out |
| `assets/<hash>` | A picture or font, once however many pages show it |
| `boxes/<key>.json` | The areas to outline between two frozen pages. Two with the same hash have none, and no browser is asked |

A comparison is put together from these when it is opened. So is one that isn't ready: `compare` takes what is missing, then answers. Both go through the same code, so an entry is the same whoever asked for it.

## Order

`createChangeHtml` (`src/change-html.mjs`) starts once the garden has pictured what it can (`garden.leafed`) and has its history. The comparisons are every change's pages in every journey that has them, newest change first, then by journey and path. A context (owner) opens as its user does, so it shares that user's captures. A page whose path is a pattern (`/blog/:slug`) opens at an address the garden has for it in any journey, its own first (`addressOf`).

They are taken a version at a time: one start of the version serves every page wanted of it, as the Before of one change and the After of another. Four tabs open at once. The next version is the first one still wanted by the newest comparison that isn't ready.

It gives way: to a comparison the person opens, which starts at once on its own copy while the index waits between pages, and to a picture pass. The version's dev server runs at a lower priority. One process indexes an app at a time (`compare/index.lock`).

A new commit or prompt adds its own comparisons. A sign-in saved opens the ones that stopped at one, those the person had opened first. What no comparison uses any more is removed when the index is complete.

## The same every time

Two runs from nothing give the same files. Each page is opened with a fixed clock (the change's), a seeded `Math.random`, reduced motion and no service worker, and is frozen once the network and the document are quiet and its pictures are decoded. A timer longer than a page takes to settle (an interval of a second, a timeout of three) never fires, so a carousel is always on its first slide and a countdown on its first figure. A shape a script moves without end (for a second and a half or more) is laid at rest, without the style properties that kept changing, and doesn't hold up the wait. The ids React makes (`useId`) are numbered again in the order they stand in the page, and two pages are compared with their images decoded with the page, since one decoded apart from it may miss a screenshot. What an app reads from outside (its backend's data) may still change between runs.

## What didn't open

- For good (the version's dependencies aren't those installed, it drew a blank page): kept with a print of the lockfiles and of the `.env` files' names, sizes and times, and tried again once either changes.
- For a passing reason (a slow start, a browser that couldn't finish): tried twice, never kept on disk.
- With a sign-in that doesn't get in: tried once for each sign-in, never kept.

**Try again** on an open comparison takes the sides that failed once more.

## Stopping

A dev server stopped with Ctrl-C ends at once, with no time to tidy. Each version is started under a small parent that watches the garden's process and ends the version with it. A worktree left behind is named for the process that made it and removed by the next garden.

## What a person sees

A line at the head of Changes while it runs: “Getting before and after ready: 120 of 860”. The outlines, words and actions of an open comparison don't change. `VIBEGARDEN_COMPARE=0` turns the index off; a comparison is then taken when it is opened, and kept.

A comparison holds what the page showed, the person's own data where a sign-in opened it, as the garden's pictures do. The files are readable by the person alone and never leave the computer.
