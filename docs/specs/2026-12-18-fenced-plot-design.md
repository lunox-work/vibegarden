# An open plot's saplings in a fenced grid

Status: built 18 December 2026, released in 0.6.2. It changes the [paved nursery](2026-12-15-paved-nursery-design.md): the grown saplings no longer stand in one row across the stone's front.
Since then (18 December 2026): the young trees no longer grow up their wood in their cells but push up out of them, soil thrown up: see [the burrow](2026-12-18-burrow-design.md).

## Why

A stone with many saplings opened into one long line of young trees, so the camera pulled far out and every tree came out small. The garden once stood its trees in square cells seen from above at an angle, with fences and stepping-stone paths between them (`fence.js` before 4aa194b), and that reads as a place you can walk round.

## What a person sees

- Opening a stone grows its saplings in a grid of square cells turned 45° to the view, as the old garden was: `ceil(√n)` cells to a row, as many rows as that takes, in the order they stood on the stone, back to front. A last row that isn't full leaves its cells out, and the fence follows the cells that are there.
- Each tree stands in the middle of its own square of tilled earth, the same earth as the bed's plots, with furrows and crumbs.
- Between two cells the grass is a shade lighter, and stepping stones run along the join: the walk between the trees.
- A post-and-rail fence of weathered wood runs round the cells' outer edge, lit on the side facing right, its shadow on the grass to its left. Its back is drawn behind the trees and its front over their feet, so the trees stand inside it.
- As the stone opens, its earth rounds out under the grid as before and then fades as the cells, stones and fence come in; the fence rises last. Closing runs it back.

## Sizes

A cell is wider than the widest tree's spread, so trees side by side never overlap. Where a tree stands straight in front of another (a row and a column on), it stands a whole cell down the picture, so there a cell is also as tall as the tallest tree. A plot without such a pair keeps its cells only as deep as the width needs, so one tree or two stay close up. All trees grow by the same share as before, no bigger than their own size, and the plot no wider than the lawn allows.

The camera frames the cells and the trees, down to the grass's front edge, with the caption under it.

## Unchanged

The bed at rest, which stone opens and how, what takes a click (the stone's outline, which now encloses the grid), the trail, the labels and the caption's words.
