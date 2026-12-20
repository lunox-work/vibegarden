# Before and after, ready in the background

Status: built 16 December 2026, released in 0.6.0.
Since then: the index is always on, and `VIBEGARDEN_COMPARE=0` no longer turns it off ([only what has loaded](2026-12-16-loaded-only-design.md)).
Since then (17 December 2026): the code calls this the visual history, beside the [logic history](2026-12-16-behavior-history-design.md); the Dev panel resets the two together. The folder is still `compare/`. Signed-in pages open with a [demo login](2026-12-17-demo-login-design.md#before-and-after-a-change), and those that stopped open again once a copy of the app has been used for one, as after a sign-in.
Since then: a page is compared and shown from top to end, not its first screen alone, and one with nothing to outline has no before and after ([only what has loaded](2026-12-16-loaded-only-design.md)). Requests in `settings.reads` pass, and are part of a capture's key.
Since then (18 December 2026): a version's dev server counts as started once its port takes a connection, and the page being compared is asked for once and waited for; what Next compiled (`.next/cache`, `.next/dev/cache`) is kept for the lane beside Vite's, after a failed try too; the store's version is 9, so every kept page is frozen once more ([a garden that grows in the open](2026-12-18-incremental-garden-design.md#after-the-re-measure)).
Since then: Changes shows a change once it can be opened, and the count at its head is gone ([only what has loaded](2026-12-16-loaded-only-design.md)).
Since then: only changes with something to show are listed, only comparisons whose two versions can be opened are taken, and the newest are taken beside the tree's pictures ([only what has loaded](2026-12-16-loaded-only-design.md)).
Since then: a version that ran with other packages has its own installed by default, after everything that opens without them, and a page the change added or removed is opened in the version that has it ([named changes](2026-12-16-named-changes-design.md)).
Since then: each page's parts are kept beside it, and each comparison keeps what changed in lines ([named changes](2026-12-16-named-changes-design.md)), so every page is taken once more.
Since then (18 December 2026): the background index is gone. A comparison is made when it is opened, within 90 seconds, and the garden makes beforehand only the newest five changes of Visitor’s journey, one change at a time, once Visitor’s pictures are in, and none that needs an install. “Order” below is how it was; `compare/index.lock` guards those five alone, several versions no longer run at once, and what no comparison uses any more is no longer removed. What is kept, what isn’t opened twice, the same every time and what didn’t open still hold ([a garden that grows in the open](2026-12-18-incremental-garden-design.md)).
Since then (18 December 2026, later): the garden compares a window of the newest 20 changes beforehand, in every journey and every page of each, and older ones as the list is read back or a page's own history is opened ([only what has loaded, again](2026-12-18-loaded-again-design.md)).

The aim: **Open the page** in Changes shows Before and After at once. Until now each comparison started two versions of the app when it was opened, some five seconds. The garden takes them all beforehand, once the tree and its pictures are in, and keeps them.

## What is kept

In the output folder's `compare/` (`src/change-store.mjs`), each file named for what it holds:

| File | What it is |
|---|---|
| `captures/<key>.json` | One page of one version: its HTML's hash, or why it didn't open, how it was opened (`as`), and a print of the files it was made from. The key is made of the version (its commit and the files laid over it), the address, the user, the clock and the way it was opened |
| `html/<hash>.gz` | The frozen page. Its pictures and fonts are references, and the version's port is taken out |
| `parts/<hash>.gz` | What a person sees on that page, part by part (`src/change-elements.mjs`), under the same name as its HTML |
| `assets/<hash>` | A picture or font, once however many pages show it |
| `files/<hash>.json` | Which files a page was made from, once for all the pages made from the same ones |
| `routes/<key>.json` | The pages one version of the app had, from its routes |
| `rules/<key>.json` | The rules a change made another, from the code of its two versions |
| `boxes/<key>.json` | The areas that differ between two frozen pages, and what changed in lines (`src/change-match.mjs`). Two with the same hash have none, and no browser is asked |

A comparison is put together from these when it is opened. So is one that isn't ready: `compare` takes what is missing, then answers. Both go through the same code, so an entry is the same whoever asked for it.

## Order

`createVisualHistory` (`src/visual-history.mjs`) starts once the garden has pictured what it can (`garden.leafed`) and has its history. The comparisons are every change's pages in every journey that has them, newest change first, then by journey and path. A context (owner) opens as its user does, so it shares that user's captures. A page whose path is a pattern (`/blog/:slug`) opens at an address the garden has for it in any journey, its own first (`addressOf`).

One start of a version serves every page wanted of it, as the Before of one change and the After of another, and those a sign-in is needed for before it stops. Several versions run at once: for every three cores and four gigabytes of the computer, two versions with five pages open between them, so one is got ready while others are looked at. The next version is the first one still wanted by the newest comparison that isn't ready. The changes on the person's screen, in the journey they are in, come before all others, then the rest of that journey: the viewer names them as the index moves on (`first` on the comparison's address). Outlines are worked out alongside, from one picture of each page however many comparisons it is in (`src/change-shot.mjs`, 64 MB of them at most); two pages whose pictures are the same have none.

Vite prepares an app's packages at its first start. What it made is kept in `prepared/` in the output folder for the next version with the same lockfile and packages, until the index is whole. Vite goes by the folder it runs in too, so each place a version runs in (a lane) keeps one path.

It gives way: to a comparison the person opens, which starts at once on its own copy while the index waits between pages, and to a picture pass. The version's dev server runs at a lower priority. One process indexes an app at a time (`compare/index.lock`).

A new commit or prompt adds its own comparisons. A sign-in saved opens the ones that stopped at one, those the person had opened first. What no comparison uses any more is removed when the index is complete.

A comparison opened before the index has it comes in parts ([how](2026-12-16-behavior-history-design.md#ready-and-as-it-comes)): each side as soon as its page is kept, a side kept already at once, then the outlines. A side that didn't open is told at the end, since a sign-in may yet open it. The versions a person opens run in places of their own, so what Vite prepared for one serves the next until the index is whole.

## What isn't opened twice

What one change left is what the next began with, so the same page is wanted of version after version. It is opened once for all those made from the same files (`src/change-files.mjs`). For that, each capture keeps which files its dev server sent the browser, and which it was asked for and didn't have. Another version shows the same page where all of these are the same:

- those files, each by its content, and the missing ones still missing
- every style file, where the page has any, since one may take in others on the server
- everything at the root of the app and of the repository but its documents, lint and test settings: the lockfile, `package.json`, `index.html`, the configs
- the packages installed here and the `.env` files

The whole app folder has to be the same where a page's files can't all be told: a module a plugin makes up, `import.meta.glob`, a Vue, Svelte or Markdown file, a config that imports a file of the app's. Every version is opened all the same where a config reads the commit, the time or files of its own choosing, where a server draws the page (Next), and where the app has no `index.html`. A page that didn't open is tried in every version.

The change's side names its own revision, whichever version the page was opened in. A class that only the app's data names, and only a file the page doesn't load makes a style for, would be missed.

How much this saves depends on the changes. One that touches a shared layout, a style or a package changes the print of every page, though they may look the same.

## The same every time

Two runs from nothing give the same files, but for a text's width now and then a 64th of a pixel off. Each page is opened with a fixed date (the first of the change's month, so that changes near each other share it, and never ahead of the change, when a saved sign-in may have run out), a seeded `Math.random`, reduced motion and no service worker, and is frozen once the network and the document are quiet and its pictures are decoded. A timer longer than a page takes to settle (an interval of a second, a timeout of three) never fires, so a carousel is always on its first slide and a countdown on its first figure. The date alone stands still: with the page's other timers held too, an animation library leaves out the frame its entrance ends on. Every animation that ends is brought to its end, and what the page does then awaited. A shape a script moves without end (for a second and a half or more) is laid at rest, without the style properties that kept changing, and doesn't hold up the wait. The ids React makes (`useId`) are numbered again in the order they stand in the page, and two pages are compared with their images decoded with the page, since one decoded apart from it may miss a screenshot. What an app reads from outside (its backend's data) may still change between runs.

Ads and trackers, told by their host, never load in a historical page (`src/change-outside.mjs`): opening one is nobody's visit, and an ad is another one each time. A picture, font, style or script of another site is fetched once for every page that asks (64 MB kept at most, while the garden runs), and a site that doesn't answer in eight seconds isn't asked again for a minute, so it holds up one page and not all.

## What didn't open

- For good (the version's dependencies aren't those installed, it drew a blank page): kept with a print of the lockfiles and of the `.env` files' names, sizes and times, and tried again once either changes.
- For a passing reason (a slow start, a browser that couldn't finish): tried twice, never kept on disk.
- With a sign-in that doesn't get in: tried once for each sign-in, never kept.

**Try again** on an open comparison takes the sides that failed once more.

## Stopping

A dev server stopped with Ctrl-C ends at once, with no time to tidy. Each version is started under a small parent that watches the garden's process and ends the version with it. A worktree left behind is named for the process that made it and removed by the next garden.

## What a person sees

A change in the list once a page of it can be opened, the newest first, and “Loading history…” over them while older ones are coming ([how](2026-12-16-loaded-only-design.md)). The outlines, words and actions of an open comparison don't change. `VIBEGARDEN_COMPARE=0` turns the index off; a comparison is then taken when it is opened, and kept.

A comparison holds what the page showed, the person's own data where a sign-in opened it, as the garden's pictures do. The files are readable by the person alone and never leave the computer.
