# A tree with weight: gravity, and a sway at rest

Status: built 12 December 2026, released in 0.6.0.

## Why

The tree in leaf, with its lines, reads as a tree but sits like a drawing of one: every branch rises evenly towards the light, every leaf points out and up, and nothing moves once it has grown. A little weight and a little air make it read as a living thing, without changing what it says about the app.

## What it does

- **Branches bend under their weight.** A stem that reaches sideways leaves a little above its chord and arrives a little below it, so it arches over; an upright one barely does. Thin wood bends more than thick, and a page with no children most. Shared limbs bend only slightly. The pages stay where the layout puts them: only the curve between them changes.
- **The crown sags at its sides.** A page far out to the side sits a little lower, by up to 7% of the crown's size, so the crown is a dome with weight in it rather than a fan.
- **Twigs and leaves hang.** Twigs still turn up towards the light, then bend down a little under their leaves, and each leaf swings down on its stalk, most on a clump's underside.
- **A light wind moves the tree at rest.** While the tree sits untouched in the tree view, air blows across it from the left, and never evenly: it comes in gusts, patches about half the crown wide that take some four seconds to cross it, with lulls between them and breezier and calmer spells. So one side of the crown is moving while the other is not yet, or no longer, and in a lull the tree is close to still.
- **Wood is sprung.** Nothing follows the wind exactly: the air pushes a piece, it gives, overshoots and settles at its own pace, and lags when the wood it grows from speeds up. Each page's wood turns about the foot of its stem, carried by its parent's turn, so the tips move most: thin wood more and quicker than thick, wood high in the crown more than wood sheltered low inside it, a page in leaf more than a bare one, the trunk barely at all. Which way a piece points decides how the air turns it: upright wood leans downwind and springs back, wood that reaches sideways bobs. Everything on a page's wood turns with it: its limbs, twigs, leaves, line, stop and label. The outermost labels move 2 or 3 px downwind in a gust, and next to nothing between gusts.
- **Twigs move with their leaves.** Each twig, with what grows on it, turns about its own foot, several degrees in a gust and quicker than the wood under it, and shakes while the gust is on it, each at its own pace. Its sprigs and leaves lean and shake with it, so a twig is seen to move with its leaves, not with the wood.
- **Sprigs bend, and their leaves go with them.** Each sprig bends a little more from its foot, most at its tip, towards where the air is going. The sprigs on a page's own tip grow from its wood, with no twig to carry them, so they lean and shake by themselves. A leaf sits on its sprig wherever the sprig is, and turns a little more on its own stalk, so a sprig and its leaves move as one thing and no leaf ever leaves the wood.
- **Touching the tree stills it.** A hover, keyboard focus, a selection, a search, Traffic, the camera or the tree moving, or an open page brings it to rest within a quarter of a second, and the sway comes back slowly, as a breeze gets up, once the tree is left alone. What is drawn for those (the hover's trail and lifted wood, the selection's and search's edges) and hit testing stay on the tree at rest, so nothing moves under the pointer.

## Decisions

- **One turn a page, for its wood.** A page's stem and the limbs its children share are its section, so they turn as one piece about the foot of its stem, and a child's foot moves with the wood it grows from. The joints stay closed with no change to the geometry, and the cached paths of wood, lines and stops are reused as they are: each is drawn under its page's turn instead of rebuilt.
- **Wind and springs, not waves.** The first sway turned every page on the same few sine waves, a little out of step, and slid each page's leaves about in three sheets: it read as uniform and fake, the whole tree rocking like a pendulum with its leaves loose in the air. What reads as a tree is the opposite of each of those: wind that pushes one way and comes and goes, a response that depends on the piece (its girth, length, heading and place in the crown) and has weight in it, and three sizes of movement, each carried by the one before, down to a leaf that stays on its sprig.
- **Twigs, sprigs and leaves are placed every frame.** Swaying, a page's twigs are added to one path under each twig's own turn, its sprigs drawn where they are bent, and every leaf laid along its sprig; pages in full leaf are filled together, a green at a time, as on a still tree, so nothing changes order as the sway starts or stops.
- **The trunk stands.** Home turns a tenth as much as a twig, about the ground, and the roots and shadow don't move.
- **Calm when touched.** Swaying under the pointer would make a label harder to read and click, and the hover's overlays would need turning too. A tree at rest is the only one that sways.
- **A cost limit.** At rest a tree's leaves are drawn from paths kept across frames; swaying, the paths are built again every frame, with the same number of fills. A tree whose frames take more than 12 ms on average while swaying stops swaying until it changes. The sample (28 pages, some 4,000 leaves on 870 sprigs) draws at the same frame rate swaying as still.
- **Reduced motion** keeps the weight and drops the sway.
- **Left out:** gravity on the positions of inner pages (only the crown's far reach sags), leaves that drop, and wind that follows the pointer.

## Built from

- `src/viewer/model.js` (a stem's droop in `curve`, the crown's sag, `SAG`), `leaves.js` (twigs bend down, leaves hang, `TWIG_DROOP`, `LEAF_HANG`; twigs in groups and leaves on sprigs, drawn posed while the tree sways: `groupPaths`, `sprigPath`, the `pose` of `leafPaths` and `leafLines`), `sway.js` (new: the wind, `windAt`; the springs, `swaySpring`; a gust's shake, `shakeOf`; each page's turn in `n.sway`, each twig's in its group, each sprig's bend, each leaf's place, `leafPose`; its label riding with it; the cost limit), `draw-tree.js`, `sections.js`, `behind.js` and `routes.js` (wood, collars, the code-behind vein, lines and stops drawn under their page's turn), `render.mjs` (the part, after `routes.js`).
