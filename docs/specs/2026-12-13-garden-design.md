# The garden: every journey's tree at once

Status: built 13 December 2026 (unreleased).
Since then: the garden's ground went from one row on a horizon to a grid seen from above at an angle, with no nodes in the garden view (13 December 2026, on review of the first build). Then the same day, on review of the grid: the beds of earth became one platform of lawn with tufts of grass, one fence between two users with no gap, each tree's sign naming its user over its state in place of a plank per plot, and no route veins in the garden view. Then the lawn, the fences and the stones were drawn again with more care, meaning what they meant: a thicker slab with turf over its edge and a shadow on the paper, short blades and fuller tufts, flagstones bedded in the lawn, square posts and plank rails that throw a shadow, the fence at the platform's edge set a little in from it.
Since then: round a tree, tape in ochre and ink marks a journey that needs a sign-in, with one **Sign in** on it in the garden's view; when a second journey joins a live garden the view goes out to the whole garden ([sign-in tape](2026-12-13-sign-in-tape-design.md), 2026-12-13).
Since then: the platform is only as big as the trees on it: a grid that isn't full leaves no empty cell of lawn, its edge turns in where the trees end, and the garden view fits that shape (13 December 2026).
Since then: the ground was drawn again with more care, meaning the same (14 December 2026): faint mown stripes on the lawn; fuller tufts that bend, their tips lit, some in clumps and some at each post's foot; flagstones worn round at the corners, each its own tone, with a lit rim and a shaded one, flecks, a crack on some and pebbles beside; posts each a height of their own with a darker foot, planks weathered unevenly, and a softer shadow.
Since then: a tree pointed at in the garden view grows a sixteenth larger from its foot, on a spring (14 December 2026).
Since then: a tree flown into is a step in the browser's history, its address `#tree=<journey>`, and the whole garden the address with no hash: Back flies out again, Forward back in, and a copied address opens on that tree (14 December 2026).
Since then: a search typed in the garden's view shows, in every tree, the way up from the ground to each page it finds, as a hovered page shows its own inside a tree (14 December 2026).
Since then: the way out is always on screen. Inside a tree, **Whole garden** and the journey's name sit beside Sitemap; over an open page the house goes to the whole garden and the journey's name back to its tree. Esc and `f` still go out (14 December 2026).
Since then: there is no Sitemap drawer and no Who and State: a journey is picked by its tree in the garden, and the trail of where you are names it (14 December 2026).

## Why

An app with more than one journey has a tree for each, and the viewer shows one at a time: Who and State swap the tree in place. Nothing on screen says how many trees there are, how big each is next to the others, or that Admin's area is its own. A person learns the shape of their app's journeys only by working the dropdowns.

## What it does

With two journeys or more the viewer opens on a **garden**: every journey's tree standing in a garden seen from above at an angle, a grid of fenced beds, one tree to a cell. A click flies into one tree, which then works exactly as the tree does today. With one journey there is no garden, and nothing changes.

### Layout

- **A plot per user.** Journeys are grouped by who (`roleUser`), in `journeyOrder`: Visitor, then Member, then other accounts. Each user's journeys share one plot.
- **A grid seen from above at an angle.** Every journey has a square cell, on a grid `ceil(√n)` cells wide: four journeys make a 2×2 grid, three fill three of its cells, five make 3×2 with one cell left out. The ground is drawn in a 2:1 isometric view (`isoAt`): a step along a row goes right and back, a step down a column left and forward. One user's trees come one after another and are laid back and forth along the rows (left to right, then right to left), so each cell touches the one before it and a user's cells always touch.
- **Same scale everywhere.** Every tree is built by `buildModel` as it is today and stands upright at its cell's centre (`ox`, `oy`), as a tree stands in a picture of a garden. A cell's side is a little more than the widest tree's half-width either side, so neighbours' crowns meet at most at their rims, and more than the tallest tree with what lies round its foot, so the crown of the tree in front stays clear of the foot and sign of the one behind; trees, like fences, are drawn from the back to the front, the nearer over the farther. In the garden the ground is seen from above, so no roots show under it, and a tree's shadow on it is round.
- **One platform.** Every tree's cell is on one raised platform, and no other: a cell of the grid with no tree is not drawn, so the platform's edge turns in where the trees end, its sides showing soil wherever they face the viewer. The platform is a slab of turf lit from the right. Its top is a lawn, a little lighter at the back, with soft patches of light and shade, short blades all over and tufts of longer ones, softer and yellower than the leaves; the tufts are thicker along the fences and against the stepping stones, and none stands at a trunk's foot. Soil shows on the two sides facing the viewer (the one facing right lit, the one facing left in shade, both darker low down), the turf's uneven edge hanging over it; a pale lip runs round the top, and the slab throws a soft shadow on the paper to its left. Grass is the one green off the tree, and only on this ground.
- **A fence means another user.** One post-and-rail fence runs along every edge of a user's cells that meets another user's cell or the platform's edge, so each user's cells are a fenced pen. Two users' pens share the fence between them: an edge has one fence, never two. A fence is square posts with pointed caps and two rails of planks, in weathered wood, the faces that look right lit and those that look left in shade, as the slab's sides are; it throws a shadow on the lawn to its left. A fence on the platform's edge stands a little way in from it, grass on both sides; where the edge turns in, the two fences along it reach on to meet.
- **A stone trail means another state of the same user.** Where two of one user's cells meet, stepping stones run along the join, a little to either side of it as footsteps fall: flat flagstones a shade off the paper, each its own uneven shape, bedded in the lawn with its edge showing towards the viewer and a tuft or two against its front.
- **Signs.** Each tree carries a sign under its foot, in front of any fallen branch or pot round it ([on the ground](2026-12-12-ground-design.md)): its user's name on a small plank ("MEMBER") over its state's name ("Signed in"). A sign is a button, so it takes focus and is read aloud ("Member · Signed in: open its tree"), and a click flies into that tree. A journey that couldn't get in keeps the picker's words, "Collaborator (couldn’t get in)".
- **An empty journey** (no pages) has its cell and its sign over bare lawn.
- The platform, fences, trails and signs are the garden's only marks. Nothing else is drawn between trees, and neither a fence nor a trail ever stands for anything else.

### Two views

The `tree` and `replay` modes stay. Inside `tree`, `gardenView` says which of two views is shown.

- **The garden view** fits every plot (`gardenFit`). Page labels are hidden and no tree draws its nodes; no node or label takes a hover. The route veins are left out too: each tree reads by its shape and its leaves, and a route is followed inside one tree. Hovering a tree (its crown, or anywhere on its cell) or its sign fades the others back a little, grows it a little from its foot (on a spring, just past its size and back, and down the same way when the pointer leaves), and darkens its sign. A click flies into it. Nothing sways in the garden view, so several trees stay still and cheap.
- **The tree view** is today's tree, fitted to its own bounds (`fitView`), with labels, nodes, hover, cards and sway. Neighbouring trees show round it, faded to under a third and without nodes, a little stronger under the pointer, and a click on one flies to it. The bed under it stays, and the fences step back to under half. Each faded tree is drawn whole on a layer and laid over at its strength, so its own leaves and wood don't show through each other.

### Getting about

- **Esc** goes from an open page to its tree (as today), then from the tree to the garden.
- **The garden view doesn't zoom**: a wheel or a pinch there does nothing, and a click on a tree is the way into it.
- **f** fits the whole garden. So does a wheel turned outwards once the tree is already whole on screen, or a pinch well past it, which is the way out on a phone besides **Whole garden** in the Sitemap drawer.
- **Whole garden**, a button beside Who and State (tooltip "See every journey's tree"), flies out to the garden.
- **Who and State**, a Sitemap row, search and `#open=` fly into the tree the page or journey belongs to first, then do what they do today.
- **Opening:** the garden view. The journey chosen last time (`localStorage`) is still the one the Sitemap lists, and the one the garden's camera is anchored on.

### A live garden

When a snapshot arrives, the tree in view reshapes as today (`reshape.js`). The others are rebuilt in place without a reshape; their leaves still grow in, since leaf state is kept by page id, and page ids carry their journey. Plots are laid out again; the camera moves by the change in the anchored tree's offset, so it doesn't jump, and the garden view refits unless the person moved the camera. On a first draw every tree grows in together from one `growStart`.

## How it is built

The camera always works in the **anchored** tree's coordinates: the journey in `role`, whose foot (`ox`, `oy`) is the origin. So `cam`, hit testing (`nodeAt`), labels (`points.js`), selection, sway, reshape and the ground's cards go on working on one `model` without change. Another tree is drawn by swapping its model in and moving the camera by the difference in places, then putting both back, the way `draw()` already swaps in a reshape frame. Changing the anchored tree moves the camera by the same difference, so nothing on screen moves until the camera flies.

- `garden.js` (new part, after `reshape.js`): the plots, the grid and each cell's sides (`layoutGarden`, from every role's model and `journeyOrder`; `isoAt` the ground's projection), `gardenFit`, `withTree(t, now, fn)` (the swap), `drawGarden` (the ground, then fences and trees from back to front; every tree but the anchored one in the tree view, each faded one through a layer canvas), `treeAt` for the garden's hover and click (a cell back from the picture to the ground, or a crown), and `enterTree(role)` / `leaveTree()` flights.
- `fence.js` (new part, after `garden.js`): the platform, its grass, the trails and fences in the world's transform moved by the anchor (`gardenTransform`), and the signs (`renderSigns`, `positionSigns`), in a layer of their own beside the points.
- `core.js`: `ctx` can be pointed at the layer for a moment.
- `draw-tree.js`: `draw()` draws the garden first when there is one; `drawTree(now, { quiet, ground, roots })` leaves out nodes, hover, selection, traffic and sections for a tree of the garden's, and the horizon and roots on the garden's ground; a shadow there is round. Nothing draws on a stage with no size.
- `leaves.js`: leaf growth moves on once a frame, however many trees are drawn in it.
- `selection.js`: `setRole(name, { keep })` lays the garden out, keeps the growth and moves the camera by the offset difference instead of refitting; **Whole garden**; picking a journey in a garden flies into its tree; opening a page leaves the garden view.
- `input.js`: the garden view's hover and click, a neighbour's click in the tree view, Esc to the garden, f to fit it, a wheel out past a whole tree.
- `live.js`: lays the garden out again on each snapshot and keeps the anchored tree in place on screen; the garden view refits while untouched.
- `sway.js`: still while `gardenView`.

## Decisions

- **The camera in the anchored tree's coordinates.** Making every part take a model and an offset would rewrite most of the viewer, and every single-tree behaviour with it. Drawing the others as cached pictures would blur on zoom and miss the day and night blend and the live growth. Moving the camera per tree keeps the one-tree code as it is.
- **A grid seen from above, not a row.** The first build stood the trees in a row on one horizon, the fences running towards the viewer between them. It read as a strip, and a long one drawn small; a grid fits the screen's shape, and the angle makes each plot a place, as a garden is seen. Trees stay upright, drawn as they are alone, so going into one changes nothing about it.
- **Back and forth along the rows.** Filled row by row the same way, a user's cells can end one row and start the next on the other side, and their bed would be in two pieces. Back and forth, each cell touches the one before.
- **No lawn without a tree.** A full grid's rectangle left a bare fenced cell when the journeys didn't fill it, which read as a journey with nothing in it. The platform is cut to the trees' cells, and the garden view fits that shape, so it sits centred.
- **One platform, one fence an edge.** Beds of earth with a gap of paper between them drew two fences side by side where two users met, and read as separate boxes. One platform with a single shared fence reads as one garden divided.
- **The user on every tree's sign.** A plank per plot hung on its front fence stood at a corner, away from some of the plot's trees and beside another user's; matching a tree to its user by where a plank stood was a puzzle. A sign that names both needs no matching.
- **Fences for who, trails for state.** They follow the two pickers, so a fence crossed is a different person and a trail crossed is the same person in another state.
- **Overview, then into one tree.** Labels from several trees at once crowd each other, and a page's card, its Details and its live frame belong to one journey. The garden is for the shape of the whole app; work happens inside a tree.

## Words

Added to the table in `AGENTS.md` as "the garden": **Whole garden** with its tooltip; the canvas's aria label in the garden view, "Every journey's sitemap, drawn as a tree in a garden: a fenced plot for each user, a stone path between their states"; a tree sign's aria label, "Member · Signed in: open its tree". The signs use the user and state names already in the table. A fence and a trail are not named in words. `AGENTS.md` also gains a rule for the garden's marks beside the tree's.

## Testing

- Tests of one tree on a sample with two journeys go into the open tree first (`grown` in `test/render.test.mjs`), as a click on its sign does, and `f` in the node test now goes out to the garden and back.
- `test/render.test.mjs` on the sample graph with a third journey, Member · Owner (`sampleGraph({ roles: ["guest", "member", "owner"] })`, so there is both a fence and a trail; the default two journeys give a fence alone): the viewer opens on the garden; one fence per plot boundary and one trail per state boundary; a sign's click flies into its tree and labels show; Esc goes back to the garden; a Sitemap row on the other journey flies into its tree and opens the page; a one-journey graph has no garden, no signs and no **Whole garden** button. Also: a node is no page in the garden view, a click on a tree in the garden flies into it, and a page opened from the garden comes back to its tree.
- By eye at 1440, 1000 and 390 px in `npm run preview`, and in the lab's garden (`npm run lab`), with **timings** for the cost of drawing every tree.
