# A tree that shows it is growing

Status: built 12 December 2026, released in 0.6.0.

Since then: the tree is solid wood for every page and comes into leaf as pages are opened ([leafy tree](2026-12-12-leafy-tree-design.md)): the glow on the page being pictured and its branch filling dark gave way to its leaves showing in outline and then growing in. Its label's line stays.

Since then: the browser no longer takes one page at a time. Every journey is pictured at once, each in its own browser context, and so are its branches, a tab a page, up to four pages open at once across the pass. `picturing` adds `pages`, the page in progress in each tab (`page` is the latest of them); the shown tree marks each of its own, every one with its leaves in outline and its label's line, and each page keeps the number it started with. `takePictures` says when a tab is done with `onTaking({ role, path: null, tab })`.

Since then (14 December 2026): the line under the label of the page being pictured is gone, with its bar and its number: the leaves in outline say it on the branch, and the footer says how far the pass has got. `picturing` keeps `done` and `total`.

Since then (14 December 2026): the chip at the foot of the tree is gone. A stage with no page to point at is said in the footer, on the tree as beside an open page, and nothing floats over the tree or the garden.

Since then (14 December 2026): the open page's address is pushed, not replaced: every move the person makes is a step Back and Forward retrace, and a tree in the garden has an address of its own, `#tree=<journey>` (`address.js`, see [architecture](../architecture.md)).

Since then (14 December 2026): there is no Sitemap panel. The tree is the sitemap, its pages buttons and found by search, and a journey is picked by its tree in the garden and named in the trail of where you are.

Since then (18 December 2026): journeys are no longer pictured at once. They take their turn one at a time, Visitor's first, and only a journey's own branches are taken at once, up to four tabs ("One journey at a time, Visitor's first" in [architecture](../architecture.md#decisions)). The line above on every journey at once no longer holds.

## Why

While a live garden reads the code and takes its pictures, the only sign was a line in the footer. Each snapshot also redrew the tree: labels blinked, the Sitemap rows unfolded again, an open page and its live frame were drawn afresh, and a page's wood went from pale to dark at once. A person watching the garden grow saw flicker, not progress.

## What it does

- **A new snapshot changes the tree in place.** The same journey is refreshed, not switched to: each page keeps its label and its Sitemap row, the open page keeps its frame and Details (drawn again only when its own picture or words changed), and the tree moves into its new shape with its labels riding on it. A snapshot that changes no shape moves nothing.
- **The page being pictured says so on its branch.** The browser takes one page at a time; that page's wood breathes in the accent colour, and its label shows (even where it rests hidden) with a line under it: a pulsing dot, "Taking its picture… 4 of 27" and a thin bar for the whole pass. The line sits on a paper backdrop over its neighbours rather than moving them, so the other labels stay still from one page to the next; it hangs the other way where it would leave the screen. The page stays named until the next one starts, so nothing blinks between them.
- **Before there is a page to point at**, "Reading the code…" (and the moment before the first picture) shows in a small chip at the foot of the tree, its bar moving while there is no count. It stays through a gap of under 0.4 s. On the tree the footer no longer repeats the stage; beside an open page, where neither shows, the footer still says it.
- **A picture coming in fills its branch.** The page's wood grows dark from its collar to its tip, over 0.9 s, instead of switching.

## Fixed on the way

The same pass smoothed what moved around the tree:

- **The open page stays in the address** (`#open=<id>`, replaced, never pushed), so a reload opens it again; going to a page in another journey never clears it for a moment on the way.
- **A page opened from the Sitemap drawer** waits for the drawer to close (0.2 s), so the page's view transition doesn't cut it in two.
- **Back to the tree**, the tree's crop opens only at the end of its flight, not across it.
- **Night mode**: text colours switch in one step halfway, so labels never fade into a ground of the same grey.
- **Details** fades in once the page has made room for it.
- **The live frame** fades in once the app's page has loaded (images too), not as soon as its scripts ran, so its own loading state doesn't flash; a page still loading after 2.5 s is shown as it is.
- **A page with a parameter never opened** (`/projects/:id`) has no live address: no frame on a 404, and no Edit page or sizes.

## Decisions

- The snapshot carries `picturing: { page, done, total }` while a pass runs (`page` is the node id being pictured, or null between pages) and `null` after it. `takePictures` says which page it opens (`onTaking`).
- The words are the live stages' own, and one more for the branch: "Taking its picture… 4 of 27" (the number is that page's place in the pass, fixed when it starts).
- The glow and the fill are the tree's only motion for pictures: no label, no count on the branch.
- Easing: moves use an in-out cubic. The circular in-out used before has a vertical tangent halfway, which read as a jump.

## Built from

- `src/pictures.mjs` (`onTaking`), `src/garden.mjs` (`picturing` on each snapshot), `src/host/core.mjs` (sent on the stream).
- `src/viewer/live.js` (`refreshRole`, `setTaking`), `points.js` (`syncPoints`, `followPoints`), `outline.js` (rows kept), `reshape.js`, `draw-tree.js` (`statusFx`, the fill and the glow), `headline.js` (the chip), `points.js` (`markTaking`).
