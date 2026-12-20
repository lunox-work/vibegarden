# Saplings by the trunk, and a sapling up close

Status: built 14 December 2026, released in 0.6.0. Replaces the pot of the [ground](2026-12-12-ground-design.md) spec: a page no link leads to now grows by the trunk as a sapling.

Since then: the [paved bed](2026-12-15-paved-nursery-design.md) replaces the nursery in front of the trunk and the furrow rows, and a sapling up close gives way to its stone opening in place, its saplings growing where they stand.
The [app tag](2026-12-15-trunk-app-tag-design.md) replaces the wooden placard and stays out of the stone's view.
A sapling's card calls it a [helper page](2026-12-15-names-on-grass-design.md) and says why in plain words.

## Why

A page pictured but with no link to it stood in a slate pot on the ground, out past the fallen branches. It said the right thing (in leaf, so it has a picture; not planted, so no one can click there), but:

- **It was noise far from the tree.** A pot stood as far out as the leaves of its sprout needed, often the furthest thing on the ground, and drew the eye away from the tree.
- **It didn't grow.** A pot held one shoot with a clump of leaves. A sapling with pages under it (`/changelog`, `/changelog/2024`, `/changelog/archive`) kept their stems from the crown, so a bigger one stood in its pot with branches as long as the main tree's.
- **There was nothing to look at.** Its pages were tiny and crowded at the foot of the tree; a person had to hover each one.

## What it does

### A sapling by the trunk

- **A young tree of its own.** A page no link leads to (`reach` null, pictured, nothing reachable under it), with every page under it, is grown as a tree of its own: its first page is the trunk, the pages under it its crown, laid out, girthed and leafed as the main tree is (`buildTree` with `only`). That young tree is drawn small beside the trunk (`plantSapling`): every stem, limb, twig and leaf where the young tree has it, times its scale. One page is a slim stem with a crown; five are a small tree with forks.
- **Its size.** About 0.6 of the trunk's height for one page, taller with more (0.13 of the trunk for each doubling), never past the first fork and never wider than 1.25 trunks (`saplingScale`). It stands under the crown, so it never meets the main tree's leaves.
- **Close by the trunk.** On one tree alone, saplings stand on the horizon nearest the trunk, either side in turn, starting on the side with fewer fallen pieces, each as near as its own trunk clear of the tree's and its crown clear of the tree's wood and most of its leaves; the fallen pieces lie beyond them. In a garden they grow on the lawn in front of the trunk, ring by ring out from its foot and round each ring from the trunk's side towards the front (12° to 86° towards the viewer), either side in turn, never behind it, where the trunk would hide them; the fallen pieces are fanned out as before, moved further out while they would lie over a sapling.
- **Many saplings are a nursery, not a forest.** An app can have tens of pages no link leads to. They keep to the ground in front of the trunk, inside the crown's spread (0.8 of its widest tip), so the tree never shrinks to make room for them: each is drawn smaller the more there are (any number take about the room of 12 at their own size, `SAPLING_ROOM`), and smaller again, by steps, while they don't all fit, down to a third of their own size (`SAPLING_LEAST`). No two stand over each other. In a garden they fill the front of the lawn as a bed of young trees; on one tree's horizon, once they are half their size and still don't fit, they stand in rows in front of it, under the horizon, each row set half a place along from the last and standing in a furrow, a faint line of ground fading at its ends as the horizon does (`drawFurrows`); the placard stood under them at the time.
- **A crowd is quiet.** Past 8 saplings (`SAPLING_QUIET`) a sapling's first page has no node and no label at rest (`quietSapling`): thirty dots and names at the trunk's foot would bury it. The pointer on one, or the keyboard on its button, brings its label, its node and its card, and the grass under it glows; a click brings it up close as any sapling.
- **Earth, not a pot.** A low mound of brown earth round its foot, lit on the right, a soft shadow under its crown. No terracotta, which would read as red.
- **One button.** On the tree the sapling's first page stands for it: only that page has a node and a label; the pages under it have neither (`hushed`), and no pointer finds them. Anywhere on the young tree's box lights its first page (`saplingHit`), as a person's figure lights them: the grass under it glows and the rest of the tree stays as it is, with no veil. Its card says what a pot's did: "No link here yet", "Opens only by its address", **Ask an agent**.
- **It sways** from its own foot, as the pot's shoot did.

### Up close

A click on a sapling, or on its label's button, in a view where the tree's pages take clicks (a person's view, or the one tree of a single journey; never everyone's view, where a click goes into the view of the person in front), brings it up close (`openSapling`):

- **The sapling takes the tree's place.** The model becomes the sapling's own young tree (`buildModel` while `saplingAt` is set), the whole tree kept on it as `model.main`. The camera starts where the sapling stands on screen (`saplingCam`) and flies over a second to the young tree fitted to the view (`fitView`, allowed up to 3 times), so it grows from its place by the trunk into a tree. Because the small sapling *is* its young tree drawn smaller, nothing changes shape on the way.
- **The tree steps back.** The tree as it rested, without the sapling, is drawn once to a layer of its own (`paintBack`), with the garden's lawn, people and placard. As the view goes in, it shrinks about the trunk's foot to about 0.62 of the young tree's height, moves to the far side from where the sapling stood, half behind it, and up until its ground is just above the young tree's horizon; it pales to 0.4 and goes soft (a 2.4 px blur, where the canvas can). Far things look this way, so the sapling reads as near and the tree as behind it.
- **The sapling's own ground** (its horizon, shadow and roots) comes in as it comes near.
- **A tree like any other.** Up close its pages have nodes and labels, which come in once the view lands; a click opens one; search finds them; each page's card says it has no link yet. The trail reads **Everyone** › **Member · Signed in** › **Changelog** in a garden, the house › **Changelog** with one journey; the canvas reads "Changelog and the pages under it, drawn as a young tree: each page on it is a button".
- **Back the way it came** (`closeSapling`): **Esc**, **f**, the journey's crumb or the house in the trail, a wheel or pinch out past the fitted view, or a click on the tree behind, which comes forward a little under the pointer (cursor `zoom-out`). The sapling shrinks back to where it stands and the tree comes forward, sharp and whole again. **Everyone** goes back to the tree first and then out. An open page's Esc goes back to the sapling up close.
- **What ends it at once** (`dropSapling`): another journey, a page off the sapling opened from elsewhere, or a live snapshot in which the sapling has been planted on the tree.
- **Reduced motion**: no flight and no fade; the view changes at once.

## Decisions

- **The sapling is its young tree, drawn small.** The other way round (a mini shoot on the ground, a different tree up close) would morph or cross-fade on the way in. Copying the young tree's geometry and leaves keeps the two the same tree, and up close every part of the viewer that works on a tree (labels, hit testing, sway, search, Details, an open page's dock) works on it unchanged.
- **The tree behind is a picture.** It is the scene as it was, drawn once, then moved, scaled, paled and blurred. Drawing it live behind the sapling every frame would double the cost of the tree for a view that doesn't move.
- **One button for a sapling on the tree.** Every page of a sapling labelled at the trunk's foot crowded it. The pages under the first are a click away, up close.
- **A click on the tree's foot is no longer the only way in to a page.** A sapling's page opens up close, never from the tree; search still opens it at once.

## Words

Added to the table in AGENTS.md: the sapling's button's aria label "Changelog, /changelog, no link here yet: see it up close" and tooltip "See it up close"; up close, the canvas's label, and the trail. The words "sapling", "pot" and "young tree" are not shown.

## Built from

- `src/viewer/model.js`: `buildModel` and `buildTree` (`only`), `saplingNow`, `hushed`, `treeModel`.
- `src/viewer/ground.js`: `saplingScale`, `settleGround`, `plantSapling`, `youngCrown`, `drawSaplingFoot`, `saplingOf`.
- `src/viewer/sapling.js`: `openSapling`, `closeSapling`, `dropSapling`, `saplingTick`, the tree behind (`drawSaplingBack`, `paintBack`, `backGoal`, `backAt`).
- `src/viewer/reshape.js`: a move carries each sapling's young tree.
- `test/render.test.mjs`: the sapling by the trunk, drawn as its young tree; up close and back in a garden and with one journey.
