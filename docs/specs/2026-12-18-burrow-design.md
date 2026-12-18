# The tree burrows as a plot opens, the young trees push up

Status: built 18 December 2026 (unreleased).
Since then: on 19 December the trees also grow back down and up as they go under and come out (below).

## What changes

Opening a plot of the bed ([paved nursery](2026-12-15-paved-nursery-design.md), [fenced plot](2026-12-18-fenced-plot-design.md)) used to shrink the main tree as it slid to the back of the lawn, while the plot's seedlings grew up their wood into young trees. Now the move reads as one thing going down and others coming up:

- **The main tree burrows where it stands.** It trembles, then sinks straight down into the lawn, gathering speed as if pulled under, and as it goes it grows backwards into a smaller tree: its leaves go and its branches draw back from the tips to the trunk, the way it grew, through a hole of dark earth at its foot, and soil is thrown up round the hole: clods flung out and up that fall back, and a puff of dust. The lawn, the people and the other plots shrink round the trunk's foot as the lawn contracts, rather than sliding back, and are gone before the plot's ground comes in.
- **The plot's seedlings sink.** Each trembles and goes down into its stone, drawing in its leaves, in a little burst of soil, as the bed turns.
- **The young trees push up.** Under the ground the seedlings move to their cells, and once the plot's ground and fence are in, the young trees come up one after another, back to front, each out of its cell through its own hole, crown first, soil thrown up as it breaks the ground; each grows out of a stub as it comes up, the way the tree grew, and comes up a little past the ground and settles. Then their pages get nodes and labels, as before.
- **Closing plays it backwards**: the young trees draw back into stubs as they burrow back into their cells, the seedlings come up on the bed and the main tree pushes back up out of the lawn, growing out again into its whole crown, soil thrown up again as each breaks the ground.

The bed's turn and the camera's flight onto the plot are as they were. The move takes 1.3 s (it was 0.72 s), so the soil can be seen; with reduced motion it happens at once, with no soil.

## How

In `src/viewer/nursery.js`, on the move's one timeline (`bedProgress`):

| Part of the move | What |
|---|---|
| 0–0.5 | the main tree burrows (`BURROW.tree`) |
| 0.18–0.52 | the rest of the garden shrinks away round the trunk's foot |
| 0.1–0.34 | the seedlings sink (`BURROW.seed`) |
| 0.12–0.62 | the plot's ground, then its fence, come in (`bedGrowth`) |
| 0.34–0.5 | the seedlings move to their cells, out of sight (`bedSeat`) |
| 0.5–0.94 | the young trees push up, in turn (`BURROW.rise`, each in its own part of it: `riseWindow`) |

`burrowAt` says how far under the ground something is (going down it gathers speed; coming up it overshoots and settles, `riseEase`) and how long since it began to move, whichever way the move goes, so soil is thrown up as a tree starts down and as one breaks the ground coming up. `sunk` draws a tree moved down and cut off at the ground's line through its foot; `drawBurrowHole` and `drawSoilSpray` draw the hole and the soil. Each young tree is its own part of the model (`treeLayers`: `each`), so it rises at its own foot; once all are up, the open stone's trees are drawn as one again, with their marks. `grownTo` runs a tree's growth front (`drawTree`'s `growth`) back down its wood to g of the way: the wood is drawn as far as the front, and each page's leaves go as the front passes back under its twigs; `burrowGrown` and `riseGrown` say how much of a tree is left as it burrows and how far a young tree has grown as it comes up. Growth only changes what is drawn, never a page's own leaves, so a tree grown out again looks as it did. The growth of a young tree up its own wood (`plotGrowth`) is gone.

Decoration only: nothing in the burrow takes a pointer, and nothing is said.
