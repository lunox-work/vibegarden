# Each person's own tree

Status: built 14 December 2026 (unreleased). Changes [one tree](2026-12-14-one-tree-design.md): the tree keeps one shape round the lawn, not in a person's view.
Since then (15 December): the viewer always shows the active journey’s own shape. The combined model supplies branch order and lawn dimensions.

## Why

One shape in every view made the views look alike: going into someone's view changed leaves and pale wood, and little else. The garden of 13 December, a tree per journey, showed each user a tree of their own, and that was missed.

## What it does

- **Everyone** is as before: one tree of every journey's pages, what the journey in front doesn't have drawn pale.
- **A person's view** is that journey's own tree: its pages alone, no pale wood, placed and bent its own way (the little turns are seeded by the journey and the path). Its forks keep the whole tree's order left to right (`wholeSides`), so a page is on the same side in every view and a change of view never swings the crown across like a mirror. What falls or stands in a pot goes by that journey's pages alone, as with one journey.
- **Changing view moves the tree** from one shape into the other (`reshape.js`, as a live snapshot does): wood slides to its new place, a page the new view hasn't draws back into the page it hung from, one it gains grows out. Matched by path, since each journey has its own id for a page. Under reduced motion it changes at once.
- With one journey nothing changes.

## How it is built

`buildModel(role, shape, whole)` builds the whole tree when `gardenView`, else the journey's own; `model.whole` and `model.salt` say which. A move blends the two salts (`turnsOf`, `shape.mix`), so bends don't jump at its first frame. `setGardenView` and `enterTree` start the move (`changeShape`). The people and the lawn are sized by the whole tree in both.
