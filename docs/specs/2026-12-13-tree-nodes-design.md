# Nodes on the tree: one circle per page, with its name beside it

Status: built 13 December 2026, released in 0.6.0. Changes [routes on the tree](2026-12-12-tree-routes-design.md) (stops, interchanges, leaders, entry rings), [tree marks](2026-12-12-tree-marks-design.md) (stops for reachable pages only) and [branch sections](2026-12-06-branch-sections-design.md) (what is hovered and clicked).
Since then: in the view of everyone round the one tree, the tree draws no nodes; in a person's view they are as here ([one tree](2026-12-14-one-tree-design.md), 2026-12-14).
Since then (14 December 2026): there is no Sitemap panel. The tree is the sitemap, its pages buttons and found by search, and a journey is picked by its person round the tree and named in the trail of where you are. A search result's dot now says what the Sitemap's did: filled or a ring, in its line's colour.

Since then: the pointer also finds route lines. Nodes and labels keep priority ([edge hover](2026-12-15-route-edge-hover-design.md), 2026-12-15).

## Why

A page was hard to point at and hard to name. The tree drew a stop only for a page a person can click to: a dot, or where other lines started, a pill as long as its lines. A page without a vein had no mark at all, and a page reached from elsewhere had a second ring partway up its stem. Each label went wherever it found room along its stem, a little way out from it, and a hairline leader ran back to the stop. With several labels in one part of the crown it wasn't plain which label went with which branch. What a pointer lit was the wood, within 32 px of any bark, so the pointer lit a page while nowhere near its name.

## What it does

- **One node per page, all the same.** Every page on the tree, reachable or not, on the ground or in a pot, ends in one circle at the end of its own stem, where its children leave (`drawStops` in `routes.js`). Every node is the same size: a radius of 4.4 px at full size, a little smaller on a tree drawn small (`nodeR`), with a paper rim. It says what the page's dot in the Sitemap panel says: filled for a page the browser opened and a hollow ring for a pending one, in its line's colour for a page a person can click to and in muted ink for one without a vein. The interchange pill and the entry ring are gone: the lines leaving a fork already show in their colours, and a page reached from elsewhere still starts its vein a short way up its own stem.
- **The node is what you point at.** A pointer within 14 px of a node's centre lights its page (`nodeAt` in `sections.js`), the nearest node winning. The lit node keeps the pointer until another is 4 px nearer, so a pointer between two doesn't flicker. A shown label lights its page too. The bare wood lights nothing, and a click on it opens nothing. A press and release under 3 px on a node opens its page, and a drag from a node pans.
- **Hovered, it swells.** The node in hand (hovered, focused or selected) grows by a third inside an ink ring and is drawn over its neighbours. While a page is hovered the other nodes stay, faint, so the next is easy to find. Under a search, nodes that don't match fade.
- **Its name sits beside it.** Every label sits level with its node, its box 10 px from the node's centre, to the right or the left (`LABEL_OFF` in `points.js`, `.pt .tag` in `viewer.css`). A label tries the side away from the branch it hangs off first, then the other. It may not cover another page's node, which would read as that page's, and it avoids other labels and, where it can, other wood. A label that fits neither side shows on hover. Nothing ties a label to its node but where it sits: no leader. The page's button sits on its node, so the label rides with it in the wind and while the tree reshapes.
- **A taller crown.** Pages are placed a third taller than round (`TALL` in `model.js`), and the fitted view keeps 70 screen pixels either side for the outermost labels in place of 160 world units. Labels run across, so pages spread up the crown have room for their names side by side. On the sample at 1440 × 900, 26 of 28 labels show at rest, against 22 before.
- **The peek clears the address.** The small picture under a hovered label now sits under the status and address line too, which it used to cover.

## Decisions

- **Back to a mark you point at, with a bigger target.** Branch sections moved the hover off a 5 px dot because the dot was hard to hit. The node is drawn about as small, but its target is 28 px across, so it is as easy to find as the wood was, and it is always where the name is.
- **The Sitemap's dot, on the tree.** The node copies the Sitemap panel's dot rather than adding a code of its own, so the two read the same way: fill for opened, colour for reachable. A hollow ring is a pending page, so the entry ring, a hollow ring in a line's colour, had to go: it would have read as a page.
- **One place for every label.** A label further along its stem, or further out, can always find more room, but it then needs a leader to say whose it is. Keeping it level with the node and a fixed way from it was chosen over showing more labels at rest.
- **Taller rather than larger.** The tree already filled the width it was fitted to, so a bigger crown would only be drawn smaller. Spreading the pages up the crown uses the height a wide screen leaves spare.
