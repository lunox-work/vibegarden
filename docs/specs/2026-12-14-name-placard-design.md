# The app's name on a placard beside the tree

Status: built 14 December 2026 (unreleased).

## Why

The garden names the app only in the browser tab's title: since the Sitemap panel went, nothing on the page itself says whose garden it is. A garden names a tree with a small wooden board in the ground beside it. The tree is the app's sitemap, so its board carries the app's name and its icon, the favicon the person already knows their app by.

## What it does

- **A wooden placard on two stakes in the ground beside the tree,** drawn on the canvas with the rest of the garden: a pale board of weathered wood with its grain and a knot, lit from the right, a darker edge under it, a nail at each end, a soft shadow on the ground to its left. A little askew, as a board pushed in by hand is. Wood and iron colours, day and night (`placard*` in `theme.js`), never green or red.
- **On it, the app's icon and its name.** The icon sits in a cream roundel set into the wood at the board's left; the name follows, burnt into the wood, as the browser tab's title gives it (`graph.name`, the app's folder). A long name is set smaller, then cut short with an ellipsis. With no icon, the board carries the name alone.
- **Decoration, nothing else.** No pointer, no button, no hover, no words of its own, no aria label: the canvas's label is unchanged and the name is already the tab's title. It is on the ground, never on the tree, and means no page, journey or state, so the tree's marks keep one meaning each.

## Where it stands

- **One tree alone:** beside the trunk, on the side with fewer pieces on the ground (the right when even). With that side clear, it stands on the horizon; with something lying or potted there, it stands in front of it, its top just under the horizon, because the labels of pieces on the ground sit level with them in screen pixels and would otherwise meet it. The tree's bounds take it in, so the camera frames it.
- **In a garden:** on the lawn as near the trunk as it can stand, in front of it, the nearer a little right of straight in front the better. Its board, as drawn, keeps clear of the trunk and the leaves of the tree; of every piece on the ground, a pot with its sprout's leaves, and the label beside each of their pages in a person's view; of everyone on the ring and the plank under them as the garden is seen whole on this screen (a plank keeps its size in pixels, so on a phone it covers more of the lawn); and of the spot the person in front walks in to in their view. The search runs outwards from the trunk to just inside the trodden ring; with nothing that near clear, it stands past the ring by the lawn's rim. Its spot is worked out again when the tree, the people or the screen change, never while the camera moves, and it glides to a new one. It is drawn among the people by how near each stands.
- **Growing and going:** it rises out of the ground as the wood reaches the crown, with the first people in a garden, and sinks with the people when a page opens and the tree goes into the home button.

## The icon

`readIcon` (`src/icon.mjs`) reads it from the app's code, never from the network, when the garden reads the code, and the graph carries it as `icon`, a data address, so a saved garden shows it too:

1. What `index.html` (or SvelteKit's `src/app.html`, or `public/index.html`) links with `rel="icon"` or `apple-touch-icon`: a drawing first, then the largest picture, an `.ico` last. An address from the site's root is looked for in `public/`, then `static/`, then the app's folder; a data address in the page is taken as it is.
2. Else what frameworks serve by name: Next.js's `app/icon.*` and `app/favicon.ico`, then `public/favicon.*`, `static/favicon.*`, `public/icon.*`, the apple icons.

A file over 40 KB, or outside the app's folder, is passed over, so a snapshot stays small.
